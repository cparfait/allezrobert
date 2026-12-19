//! ANT+ via clé USB Garmin/Dynastream (USB2 0fcf:1008, USB-m 0fcf:1009), en Rust pur avec `nusb`.
//!
//! Sous Windows, deux pilotes sont acceptés : celui que Windows installe seul (libusb-win32, le même
//! que pour les autres applications d'entraînement, voir `ant_libusb0.rs`) et WinUSB (`nusb`).
//! - `ant_list_sticks`, `ant_open`, `ant_open_channel`, `ant_send`, `ant_close`.
//! - Événement : `ant://message` `{ channel, data }` (8 octets, diffusion / acquitté / rafale).
//! - Événement : `ant://channel-event` `{ channel, kind }` : `closed` (canal fermé sans qu'on l'ait
//!   demandé : fin de recherche…) ou `lost` (capteur perdu, le canal repart en recherche).
//! - Événement : `ant://closed` : lecture USB interrompue (clé retirée).
//!
//! Messages acquittés : un seul transfert à la fois par canal. `ant_send` attend la fin du transfert
//! (TX_COMPLETED) et réessaie quelques fois sur TX_FAILED : sans cela, un second message envoyé pendant
//! le premier est refusé par la clé (« transfert en cours »), par exemple la page pente FE-C (51) qui
//! suit la page vent (50).
//!
//! La clé réseau ANT+ n'est jamais stockée dans le dépôt. Elle est intégrée au programme à la
//! compilation (`build.rs`), et peut être remplacée par la clé saisie dans le jeu, la variable
//! d'environnement `ANT_PLUS_NETWORK_KEY`, ou le fichier `ant-plus-network-key.txt` du dossier de
//! configuration de l'application (`%APPDATA%\fr.cparfait.allezrobert\`).

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU16, AtomicU8, Ordering};
use std::sync::Arc;
use std::time::Duration;

use nusb::descriptors::TransferType;
use nusb::transfer::{Bulk, Direction, In, Out};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{broadcast, Mutex};
use tokio::task::JoinHandle;

use crate::ant_protocol::{self as proto, AntDecoder, AntMessage};
use crate::error::{io_error, AppError, AppResult};

pub const EVENT_MESSAGE: &str = "ant://message";
pub const EVENT_CHANNEL: &str = "ant://channel-event";
pub const EVENT_CLOSED: &str = "ant://closed";
pub const NETWORK_KEY_ENV: &str = "ANT_PLUS_NETWORK_KEY";
pub const NETWORK_KEY_FILE: &str = "ant-plus-network-key.txt";

const GARMIN_VENDOR_ID: u16 = 0x0fcf;
const SHIMANO_NETWORK: u8 = 1;
const SUPPORTED_PRODUCTS: [(u16, &str); 2] = [
    (0x1008, "Clé ANT USB2 (Garmin/Dynastream)"),
    (0x1009, "Clé ANT USB-m (Garmin/Dynastream)"),
];
const NO_STICK: &str = "Aucune clé ANT+ détectée";
const RESPONSE_TIMEOUT: Duration = Duration::from_millis(1000);
const MAX_CHANNELS: u8 = 15;
/// Attente de la fin d'un transfert acquitté : la clé répond en une période de canal (250 ms en FE-C,
/// 1 s au plus pour les profils lents) ; au-delà, on rend la main sans erreur, comme avant.
const ACK_TIMEOUT: Duration = Duration::from_millis(1500);
/// Essais d'un message acquitté (TX_FAILED ou « transfert en cours »).
const ACK_ATTEMPTS: usize = 3;
const RESPONSE_TRANSFER_IN_PROGRESS: u8 = 0x1F;
/// Messages acquittés en attente au plus par canal : au-delà (capteur hors de portée), les nouveaux
/// sont abandonnés plutôt qu'empilés sans fin.
const ACK_MAX_WAITING: u8 = 8;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeAntStick {
    pub id: String,
    pub name: String,
    pub vendor_id: u16,
    pub product_id: u16,
}

#[derive(Debug, Clone, Serialize)]
struct MessagePayload {
    channel: u8,
    data: Vec<u8>,
}

#[derive(Debug, Clone, Serialize)]
struct ChannelEventPayload {
    channel: u8,
    kind: &'static str,
}

/// Issue d'un transfert acquitté, lue dans les messages 0x40 du canal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AckOutcome {
    Completed,
    Failed,
    /// La clé a refusé le message : un transfert est déjà en cours sur ce canal.
    Busy,
    /// Refus pour une autre raison (canal fermé, message invalide…) : code de réponse.
    Refused(u8),
}

/// Interprète un message de la clé comme l'issue du transfert acquitté en cours sur `channel`.
fn ack_outcome(message: &AntMessage, channel: u8) -> Option<AckOutcome> {
    let (ch, msg_id, code) = message.channel_event()?;
    if ch != channel {
        return None;
    }
    match (msg_id, code) {
        (0x01, proto::EVENT_TRANSFER_TX_COMPLETED) => Some(AckOutcome::Completed),
        (0x01, proto::EVENT_TRANSFER_TX_FAILED) => Some(AckOutcome::Failed),
        (proto::MSG_ACKNOWLEDGED_DATA, RESPONSE_TRANSFER_IN_PROGRESS) => Some(AckOutcome::Busy),
        (proto::MSG_ACKNOWLEDGED_DATA, proto::EVENT_CODE_RESPONSE_NO_ERROR) => None,
        (proto::MSG_ACKNOWLEDGED_DATA, other) => Some(AckOutcome::Refused(other)),
        _ => None,
    }
}

/// Écriture vers la clé, selon le pilote.
enum StickWriter {
    Nusb(nusb::io::EndpointWrite<Bulk>),
    #[cfg(windows)]
    Libusb0(Arc<crate::ant_libusb0::Libusb0Stick>),
}

/// Lecture depuis la clé, selon le pilote. Pour libusb-win32, un thread lit la clé et passe les
/// octets par un canal.
enum StickReader {
    Nusb(nusb::io::EndpointRead<Bulk>),
    #[cfg(windows)]
    Libusb0(tokio::sync::mpsc::Receiver<std::io::Result<Vec<u8>>>),
}

impl StickReader {
    async fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        match self {
            StickReader::Nusb(reader) => reader.read(buf).await,
            #[cfg(windows)]
            StickReader::Libusb0(rx) => match rx.recv().await {
                Some(Ok(bytes)) => {
                    let n = bytes.len().min(buf.len());
                    buf[..n].copy_from_slice(&bytes[..n]);
                    Ok(n)
                }
                Some(Err(e)) => Err(e),
                None => Err(std::io::Error::other("lecture libusb-win32 arrêtée")),
            },
        }
    }
}

/// Thread de lecture libusb-win32 : s'arrête dès que la boucle de lecture est abandonnée (canal
/// fermé) ou sur erreur (clé retirée).
#[cfg(windows)]
fn spawn_libusb0_reader(
    stick: Arc<crate::ant_libusb0::Libusb0Stick>,
) -> tokio::sync::mpsc::Receiver<std::io::Result<Vec<u8>>> {
    let (tx, rx) = tokio::sync::mpsc::channel(64);
    std::thread::Builder::new()
        .name("ant-libusb0".into())
        .spawn(move || {
            let mut buf = [0u8; 64];
            while !tx.is_closed() {
                match stick.read(&mut buf, 200) {
                    Ok(0) => continue,
                    Ok(n) => {
                        if tx.blocking_send(Ok(buf[..n].to_vec())).is_err() {
                            break;
                        }
                    }
                    Err(e) => {
                        let _ = tx.blocking_send(Err(e));
                        break;
                    }
                }
            }
        })
        .expect("thread de lecture ANT+");
    rx
}

struct OpenStick {
    id: String,
    writer: StickWriter,
    reader_task: JoinHandle<()>,
    incoming: broadcast::Sender<AntMessage>,
    open_channels: BTreeSet<u8>,
    /// Canaux que l'on est en train de fermer soi-même (un bit par canal) : leur événement « canal
    /// fermé » n'est pas remonté à la page.
    closing: Arc<AtomicU16>,
    ant_plus_configured: bool,
    shimano_configured: bool,
    _interface: Option<nusb::Interface>,
}

impl OpenStick {
    async fn write(&mut self, message: &AntMessage) -> AppResult<()> {
        let frame = message.encode();
        if message.id != proto::MSG_NETWORK_KEY {
            log::trace!("ANT → {:02X?}", frame);
        }
        let result = match &mut self.writer {
            StickWriter::Nusb(writer) => {
                tokio::time::timeout(RESPONSE_TIMEOUT, async {
                    writer.write_all(&frame).await?;
                    writer.flush().await
                })
                .await
            }
            #[cfg(windows)]
            StickWriter::Libusb0(stick) => {
                let stick = stick.clone();
                let timeout_ms = RESPONSE_TIMEOUT.as_millis() as u32;
                Ok(tokio::task::spawn_blocking(move || stick.write(&frame, timeout_ms))
                    .await
                    .unwrap_or_else(|e| Err(std::io::Error::other(e.to_string()))))
            }
        };
        match result {
            Ok(Ok(())) => Ok(()),
            Ok(Err(e)) => Err(io_error("Écriture vers la clé ANT+", e)),
            Err(_) => Err(AppError::new("Écriture vers la clé ANT+ : délai dépassé")),
        }
    }

    /// Envoie une commande et attend la réponse 0x40 correspondante (code 0 = succès).
    async fn command(&mut self, channel: u8, message: AntMessage) -> AppResult<()> {
        let mut rx = self.incoming.subscribe();
        let id = message.id;
        self.write(&message).await?;
        let wait = async {
            loop {
                match rx.recv().await {
                    Ok(msg) => {
                        if let Some((ch, msg_id, code)) = msg.channel_event() {
                            if msg_id == id && (ch == channel || (id == proto::MSG_NETWORK_KEY && ch == 0)) {
                                return Ok(code);
                            }
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => {
                        return Err(AppError::new("Clé ANT+ déconnectée"))
                    }
                }
            }
        };
        let code = tokio::time::timeout(RESPONSE_TIMEOUT, wait)
            .await
            .map_err(|_| AppError(format!("Clé ANT+ : pas de réponse à la commande 0x{id:02X}")))??;
        if code == proto::EVENT_CODE_RESPONSE_NO_ERROR {
            Ok(())
        } else {
            Err(AppError(format!(
                "Clé ANT+ : commande 0x{id:02X} refusée sur le canal {channel} ({}, code 0x{code:02X})",
                proto::response_code_label(code)
            )))
        }
    }

    /// Attend un message précis (ou expiration silencieuse).
    async fn wait_for(
        rx: &mut broadcast::Receiver<AntMessage>,
        timeout: Duration,
        predicate: impl Fn(&AntMessage) -> bool,
    ) -> bool {
        tokio::time::timeout(timeout, async {
            loop {
                match rx.recv().await {
                    Ok(msg) if predicate(&msg) => return true,
                    Ok(_) | Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => return false,
                }
            }
        })
        .await
        .unwrap_or(false)
    }

    async fn reset(&mut self) -> AppResult<()> {
        let mut rx = self.incoming.subscribe();
        self.write(&AntMessage::new(proto::MSG_RESET_SYSTEM, vec![0x00]))
            .await?;
        // Certaines clés n'envoient pas le message de démarrage : délai toléré.
        Self::wait_for(&mut rx, Duration::from_millis(1000), |m| {
            m.id == proto::MSG_STARTUP
        })
        .await;
        tokio::time::sleep(Duration::from_millis(50)).await;
        Ok(())
    }

    async fn close_channel(&mut self, channel: u8) {
        let bit = 1u16 << (channel & 0x0F);
        self.closing.fetch_or(bit, Ordering::SeqCst);
        self.close_channel_inner(channel).await;
        self.closing.fetch_and(!bit, Ordering::SeqCst);
    }

    async fn close_channel_inner(&mut self, channel: u8) {
        let mut rx = self.incoming.subscribe();
        if self
            .command(channel, AntMessage::new(proto::MSG_CLOSE_CHANNEL, vec![channel]))
            .await
            .is_ok()
        {
            Self::wait_for(&mut rx, Duration::from_millis(500), |m| {
                m.channel_event() == Some((channel, 0x01, proto::EVENT_CHANNEL_CLOSED))
            })
            .await;
        }
        let _ = self
            .command(channel, AntMessage::new(proto::MSG_UNASSIGN_CHANNEL, vec![channel]))
            .await;
        self.open_channels.remove(&channel);
    }
}

#[derive(Default)]
struct Inner {
    stick: Mutex<Option<OpenStick>>,
    /// Un transfert acquitté à la fois par canal (0 à MAX_CHANNELS). Verrou distinct de `stick` : les
    /// autres canaux et les autres commandes ne sont pas retenus pendant l'attente.
    ack: [Mutex<()>; MAX_CHANNELS as usize + 1],
    /// Messages acquittés en cours ou en attente, par canal.
    ack_waiting: [AtomicU8; MAX_CHANNELS as usize + 1],
}

/// Décompte un message acquitté en attente, quelle que soit la sortie de `ant_send`.
struct AckSlot<'a>(&'a AtomicU8);

impl Drop for AckSlot<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

#[derive(Default, Clone)]
pub struct AntState(Arc<Inner>);

// ---------------------------------------------------------------------------
// Énumération USB.
// ---------------------------------------------------------------------------

fn stick_id(info: &nusb::DeviceInfo) -> String {
    #[cfg(windows)]
    {
        info.instance_id().to_string_lossy().into_owned()
    }
    #[cfg(target_os = "linux")]
    {
        format!("{}-{}", info.busnum(), info.device_address())
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        format!(
            "{:04x}:{:04x}:{}",
            info.vendor_id(),
            info.product_id(),
            info.serial_number().unwrap_or("0")
        )
    }
}

fn product_name(product_id: u16) -> Option<&'static str> {
    SUPPORTED_PRODUCTS
        .iter()
        .find(|(pid, _)| *pid == product_id)
        .map(|(_, name)| *name)
}

async fn find_sticks() -> AppResult<Vec<(NativeAntStick, nusb::DeviceInfo)>> {
    let devices = nusb::list_devices()
        .await
        .map_err(|e| io_error("Énumération USB", e))?;
    Ok(devices
        .filter(|d| d.vendor_id() == GARMIN_VENDOR_ID)
        .filter_map(|d| {
            let base = product_name(d.product_id())?;
            // Certaines clés (Tacx, Dynastream) suivent leur numéro de série de caractères parasites.
            let serial: String = d
                .serial_number()
                .unwrap_or("")
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric())
                .collect();
            let name = if serial.is_empty() { base.to_owned() } else { format!("{base} n° {serial}") };
            Some((
                NativeAntStick {
                    id: stick_id(&d),
                    name,
                    vendor_id: d.vendor_id(),
                    product_id: d.product_id(),
                },
                d,
            ))
        })
        .collect())
}

/// Même valeur que `EMBEDDED_KEY_MASK` dans `build.rs`.
const EMBEDDED_KEY_MASK: [u8; 8] = [0x5A, 0xC3, 0x17, 0x8E, 0x2B, 0xF0, 0x64, 0x9D];

/// Clé réseau ANT+ intégrée à la compilation (voir `build.rs`), si elle a été fournie.
pub(crate) fn embedded_network_key() -> Option<[u8; 8]> {
    let masked = option_env!("AR_ANT_PLUS_KEY_MASKED")?;
    let mut key = [0u8; 8];
    for (i, byte) in key.iter_mut().enumerate() {
        *byte = u8::from_str_radix(masked.get(2 * i..2 * i + 2)?, 16).ok()? ^ EMBEDDED_KEY_MASK[i];
    }
    Some(key)
}

/// Clé réseau ANT+ : variable d'environnement, fichier de configuration de l'application, puis clé
/// intégrée au programme. La clé saisie dans le jeu passe avant tout (voir `ant_open`).
fn load_network_key(app: &AppHandle, required: bool) -> AppResult<Option<[u8; 8]>> {
    let mut sources: Vec<(String, String)> = Vec::new();
    if let Ok(value) = std::env::var(NETWORK_KEY_ENV) {
        sources.push((format!("variable d'environnement {NETWORK_KEY_ENV}"), value));
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(dir) = app.path().app_config_dir() {
        candidates.push(dir.join(NETWORK_KEY_FILE));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(NETWORK_KEY_FILE));
        }
    }
    for path in &candidates {
        if let Ok(content) = std::fs::read_to_string(path) {
            sources.push((path.display().to_string(), content));
        }
    }
    let Some((origin, raw)) = sources.into_iter().next() else {
        if let Some(key) = embedded_network_key() {
            return Ok(Some(key));
        }
        if !required {
            return Ok(None);
        }
        let hint = candidates
            .first()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| NETWORK_KEY_FILE.to_owned());
        return Err(AppError(format!(
            "Clé réseau ANT+ absente : définissez la variable d'environnement {NETWORK_KEY_ENV} \
             (16 caractères hexadécimaux) ou créez le fichier {hint}"
        )));
    };
    proto::parse_network_key(&raw).map(Some).ok_or_else(|| {
        AppError(format!(
            "Clé réseau ANT+ invalide ({origin}) : 8 octets attendus en hexadécimal, ex. « 0011223344556677 »"
        ))
    })
}

// ---------------------------------------------------------------------------
// Commandes.
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn ant_list_sticks() -> AppResult<Vec<NativeAntStick>> {
    Ok(find_sticks().await?.into_iter().map(|(s, _)| s).collect())
}

#[tauri::command]
pub async fn ant_open(
    app: AppHandle,
    state: State<'_, AntState>,
    stick_id: Option<String>,
    network_key: Option<Vec<u8>>,
    shimano_network_key: Option<Vec<u8>>,
) -> AppResult<()> {
    let wanted = stick_id.filter(|s| !s.trim().is_empty());
    let mut guard = state.0.stick.lock().await;
    if let Some(open) = guard.as_ref() {
        if wanted.as_deref().is_none_or(|w| w == open.id) && !open.reader_task.is_finished() {
            return Ok(()); // déjà ouverte
        }
    }
    if let Some(previous) = guard.take() {
        close_stick(previous).await;
    }

    // Clé saisie dans le jeu (onglet Capteurs) en priorité, sinon variable d'environnement ou fichier.
    let shimano_key = shimano_network_key
        .map(|bytes| {
            proto::network_key_from_bytes(&bytes)
                .ok_or_else(|| AppError::new("Clé réseau Shimano Di2 invalide : 8 octets attendus"))
        })
        .transpose()?;
    let key = match network_key {
        Some(bytes) => Some(proto::network_key_from_bytes(&bytes).ok_or_else(|| {
            AppError(format!(
                "Clé réseau ANT+ invalide : 8 octets attendus, {} reçus",
                bytes.len()
            ))
        })?),
        None => load_network_key(&app, shimano_key.is_none())?,
    };
    let sticks = find_sticks().await?;
    if sticks.is_empty() {
        return Err(AppError::new(NO_STICK));
    }
    let pick = match &wanted {
        Some(id) => sticks
            .iter()
            .find(|(s, _)| &s.id == id)
            .cloned()
            .ok_or_else(|| AppError(format!("Clé ANT+ introuvable : {id}")))?,
        None => sticks.first().cloned().ok_or_else(|| AppError::new(NO_STICK))?,
    };
    // Rang de la clé parmi celles du même modèle (libusb-win32 les numérote à sa façon).
    let sticks_same_model = sticks
        .iter()
        .filter(|(s, _)| s.product_id == pick.0.product_id)
        .position(|(s, _)| s.id == pick.0.id)
        .unwrap_or(0);
    let (info, device_info) = pick;

    let (reader, writer, interface) = open_transport(&info, &device_info, &sticks_same_model).await?;
    let (incoming, _) = broadcast::channel(256);
    let closing = Arc::new(AtomicU16::new(0));
    let reader_task = tokio::spawn(read_loop(app.clone(), reader, incoming.clone(), closing.clone()));
    let mut stick = OpenStick {
        id: info.id.clone(),
        writer,
        reader_task,
        incoming,
        open_channels: BTreeSet::new(),
        closing,
        ant_plus_configured: key.is_some(),
        shimano_configured: shimano_key.is_some(),
        _interface: interface,
    };

    let setup = async {
        stick.reset().await?;
        for (network, key) in [(proto::ANT_PLUS_NETWORK, key), (SHIMANO_NETWORK, shimano_key)] {
            if let Some(key) = key {
                let mut payload = vec![network];
                payload.extend_from_slice(&key);
                stick
                    .command(network, AntMessage::new(proto::MSG_NETWORK_KEY, payload))
                    .await?;
            }
        }
        Ok::<(), AppError>(())
    };
    if let Err(e) = setup.await {
        stick.reader_task.abort();
        return Err(e);
    }
    log::info!("Clé ANT+ ouverte : {} ({})", info.name, info.id);
    *guard = Some(stick);
    Ok(())
}

/// Ouvre la clé avec le pilote installé : WinUSB par `nusb`, ou (Windows) libusb-win32, le pilote
/// que Windows met tout seul.
async fn open_transport(
    info: &NativeAntStick,
    device_info: &nusb::DeviceInfo,
    rank: &usize,
) -> AppResult<(StickReader, StickWriter, Option<nusb::Interface>)> {
    #[cfg(windows)]
    {
        let driver = device_info.driver().unwrap_or("").to_ascii_lowercase();
        if driver != "winusb" && driver != "usbccgp" {
            let (vid, pid, rank) = (info.vendor_id, info.product_id, *rank);
            let stick = tokio::task::spawn_blocking(move || {
                crate::ant_libusb0::Libusb0Stick::open(vid, pid, rank, 0x81, 0x01)
            })
            .await
            .map_err(|e| AppError(e.to_string()))?
            .map_err(|e| {
                AppError(format!(
                    "Ouverture de la clé ANT+ impossible ({e}). Pilote installé : « {driver} ». \
                     Fermez les autres applications qui l'utilisent (Garmin Express, Zwift…), puis \
                     débranchez et rebranchez la clé"
                ))
            })?;
            log::info!("Clé ANT+ par le pilote libusb-win32 ({})", info.name);
            let stick = Arc::new(stick);
            let reader = StickReader::Libusb0(spawn_libusb0_reader(stick.clone()));
            return Ok((reader, StickWriter::Libusb0(stick), None));
        }
    }
    #[cfg(not(windows))]
    let _ = (info, rank);

    let driver_hint = "vérifiez qu'aucune autre application (Garmin Express, Zwift…) n'utilise la clé";
    let device = device_info
        .open()
        .await
        .map_err(|e| AppError(format!("Ouverture de la clé ANT+ impossible ({e}) : {driver_hint}")))?;
    let interface = device
        .claim_interface(0)
        .await
        .map_err(|e| AppError(format!("Accès à la clé ANT+ impossible ({e}) : {driver_hint}")))?;

    // Points de terminaison bulk (0x01 / 0x81 sur les clés Garmin).
    let (mut ep_in, mut ep_out) = (0x81u8, 0x01u8);
    if let Some(desc) = interface.descriptor() {
        for ep in desc.endpoints() {
            if ep.transfer_type() == TransferType::Bulk {
                match ep.direction() {
                    Direction::In => ep_in = ep.address(),
                    Direction::Out => ep_out = ep.address(),
                }
            }
        }
    }
    let reader = interface
        .endpoint::<Bulk, In>(ep_in)
        .map_err(|e| io_error("Clé ANT+ : point de terminaison d'entrée", e))?
        .reader(64)
        .with_num_transfers(4);
    let writer = interface
        .endpoint::<Bulk, Out>(ep_out)
        .map_err(|e| io_error("Clé ANT+ : point de terminaison de sortie", e))?
        .writer(64)
        .with_num_transfers(2);
    Ok((StickReader::Nusb(reader), StickWriter::Nusb(writer), Some(interface)))
}

async fn read_loop(
    app: AppHandle,
    mut reader: StickReader,
    incoming: broadcast::Sender<AntMessage>,
    closing: Arc<AtomicU16>,
) {
    let mut decoder = AntDecoder::new();
    let mut buf = [0u8; 256];
    loop {
        let n = match reader.read(&mut buf).await {
            Ok(0) => continue,
            Ok(n) => n,
            Err(e) => {
                log::warn!("Clé ANT+ : lecture interrompue ({e}) — clé retirée ?");
                // La page libère ses canaux et pourra rouvrir la clé quand elle sera rebranchée.
                let _ = app.emit(EVENT_CLOSED, ());
                break;
            }
        };
        for message in decoder.push(&buf[..n]) {
            if let Some((channel, data)) = message.data_payload() {
                let _ = app.emit(
                    EVENT_MESSAGE,
                    MessagePayload {
                        channel,
                        data: data.to_vec(),
                    },
                );
            } else if let Some((channel, 0x01, code)) = message.channel_event() {
                match code {
                    proto::EVENT_RX_SEARCH_TIMEOUT => {
                        log::info!("ANT+ canal {channel} : délai de recherche écoulé")
                    }
                    proto::EVENT_CHANNEL_CLOSED => {
                        log::info!("ANT+ canal {channel} fermé");
                        if closing.load(Ordering::SeqCst) & (1u16 << (channel & 0x0F)) == 0 {
                            let _ = app.emit(EVENT_CHANNEL, ChannelEventPayload { channel, kind: "closed" });
                        }
                    }
                    proto::EVENT_RX_FAIL_GO_TO_SEARCH => {
                        log::info!("ANT+ canal {channel} : capteur perdu, nouvelle recherche");
                        let _ = app.emit(EVENT_CHANNEL, ChannelEventPayload { channel, kind: "lost" });
                    }
                    proto::EVENT_RX_FAIL
                    | proto::EVENT_TRANSFER_TX_COMPLETED
                    | proto::EVENT_TRANSFER_TX_FAILED => {}
                    other => log::debug!("ANT+ canal {channel} : événement 0x{other:02X}"),
                }
            }
            let _ = incoming.send(message);
        }
    }
}

async fn close_stick(mut stick: OpenStick) {
    let channels: Vec<u8> = stick.open_channels.iter().copied().collect();
    for channel in channels {
        stick.close_channel(channel).await;
    }
    let _ = stick
        .write(&AntMessage::new(proto::MSG_RESET_SYSTEM, vec![0x00]))
        .await;
    stick.reader_task.abort();
    log::info!("Clé ANT+ fermée : {}", stick.id);
}

async fn with_stick<'a>(
    guard: &'a mut tokio::sync::MutexGuard<'_, Option<OpenStick>>,
) -> AppResult<&'a mut OpenStick> {
    let alive = guard.as_ref().is_some_and(|s| !s.reader_task.is_finished());
    if !alive {
        if let Some(dead) = guard.take() {
            dead.reader_task.abort();
        }
        return Err(AppError(format!("{NO_STICK} (ou clé non ouverte : appelez ant_open)")));
    }
    Ok(guard.as_mut().expect("clé vérifiée ci-dessus"))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn ant_open_channel(
    state: State<'_, AntState>,
    channel: u8,
    device_type: u8,
    device_number: u16,
    transmission_type: u8,
    period: u16,
    rf_freq: u8,
    shimano_di2: Option<bool>,
) -> AppResult<()> {
    if channel > MAX_CHANNELS {
        return Err(AppError(format!("Canal ANT+ invalide : {channel}")));
    }
    let mut guard = state.0.stick.lock().await;
    let stick = with_stick(&mut guard).await?;
    let network = if shimano_di2 == Some(true) {
        if !stick.shimano_configured {
            return Err(AppError::new("Clé réseau Shimano Di2 absente"));
        }
        SHIMANO_NETWORK
    } else {
        if !stick.ant_plus_configured {
            return Err(AppError::new("Clé réseau ANT+ absente"));
        }
        proto::ANT_PLUS_NETWORK
    };
    if stick.open_channels.contains(&channel) {
        stick.close_channel(channel).await;
    }
    let [num_lo, num_hi] = device_number.to_le_bytes();
    let [period_lo, period_hi] = period.to_le_bytes();
    stick
        .command(
            channel,
            AntMessage::new(
                proto::MSG_ASSIGN_CHANNEL,
                vec![channel, proto::CHANNEL_TYPE_SLAVE, network],
            ),
        )
        .await?;
    stick
        .command(
            channel,
            AntMessage::new(
                proto::MSG_CHANNEL_ID,
                vec![channel, num_lo, num_hi, device_type, transmission_type],
            ),
        )
        .await?;
    stick
        .command(
            channel,
            AntMessage::new(proto::MSG_CHANNEL_PERIOD, vec![channel, period_lo, period_hi]),
        )
        .await?;
    stick
        .command(channel, AntMessage::new(proto::MSG_RF_FREQUENCY, vec![channel, rf_freq]))
        .await?;
    // Recherche infinie en basse priorité (ne perturbe pas les autres canaux) ; à défaut,
    // recherche infinie en haute priorité.
    let low_priority = stick
        .command(
            channel,
            AntMessage::new(proto::MSG_LOW_PRIORITY_SEARCH_TIMEOUT, vec![channel, 0xFF]),
        )
        .await;
    let high_priority_timeout = if low_priority.is_ok() { 0x00 } else { 0xFF };
    let _ = stick
        .command(
            channel,
            AntMessage::new(proto::MSG_SEARCH_TIMEOUT, vec![channel, high_priority_timeout]),
        )
        .await;
    stick
        .command(channel, AntMessage::new(proto::MSG_OPEN_CHANNEL, vec![channel]))
        .await?;
    stick.open_channels.insert(channel);
    log::info!(
        "ANT+ canal {channel} ouvert : type 0x{device_type:02X}, n° {device_number}, \
         transmission {transmission_type}, période {period}, fréquence 2400+{rf_freq} MHz"
    );
    Ok(())
}

#[tauri::command]
pub async fn ant_send(
    state: State<'_, AntState>,
    channel: u8,
    data: Vec<u8>,
    acknowledged: Option<bool>,
) -> AppResult<()> {
    if data.len() != 8 {
        return Err(AppError(format!(
            "Message ANT+ : 8 octets attendus, {} reçus",
            data.len()
        )));
    }
    if channel > MAX_CHANNELS {
        return Err(AppError(format!("Canal ANT+ invalide : {channel}")));
    }
    let acknowledged = acknowledged.unwrap_or(false);
    let id = if acknowledged {
        proto::MSG_ACKNOWLEDGED_DATA
    } else {
        proto::MSG_BROADCAST_DATA
    };
    let mut payload = Vec::with_capacity(9);
    payload.push(channel);
    payload.extend_from_slice(&data);
    let message = AntMessage::new(id, payload);
    if !acknowledged {
        let mut guard = state.0.stick.lock().await;
        let stick = with_stick(&mut guard).await?;
        if !stick.open_channels.contains(&channel) {
            return Err(AppError(format!("Canal ANT+ {channel} non ouvert")));
        }
        return stick.write(&message).await;
    }

    // Acquitté : un transfert à la fois sur ce canal ; les envois suivants attendent leur tour ici.
    let waiting = &state.0.ack_waiting[channel as usize];
    if waiting.fetch_add(1, Ordering::SeqCst) >= ACK_MAX_WAITING {
        waiting.fetch_sub(1, Ordering::SeqCst);
        log::debug!("ANT+ canal {channel} : trop de messages acquittés en attente, message abandonné");
        return Ok(());
    }
    let _slot = AckSlot(waiting);
    let _turn = state.0.ack[channel as usize].lock().await;
    for attempt in 1..=ACK_ATTEMPTS {
        // Le verrou de la clé n'est tenu que le temps d'écrire : l'attente ne retient ni les autres
        // canaux ni la boucle de lecture.
        let mut rx = {
            let mut guard = state.0.stick.lock().await;
            let stick = with_stick(&mut guard).await?;
            if !stick.open_channels.contains(&channel) {
                return Err(AppError(format!("Canal ANT+ {channel} non ouvert")));
            }
            let rx = stick.incoming.subscribe();
            stick.write(&message).await?;
            rx
        };
        let outcome = tokio::time::timeout(ACK_TIMEOUT, async {
            loop {
                match rx.recv().await {
                    Ok(msg) => {
                        if let Some(outcome) = ack_outcome(&msg, channel) {
                            return Some(outcome);
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => return None,
                }
            }
        })
        .await;
        match outcome {
            Ok(Some(AckOutcome::Completed)) => return Ok(()),
            Ok(Some(AckOutcome::Failed)) => {
                log::debug!("ANT+ canal {channel} : message non acquitté (essai {attempt}/{ACK_ATTEMPTS})");
                // Un message plus récent attend déjà son tour : il remplace celui-ci, inutile d'insister.
                if waiting.load(Ordering::SeqCst) > 1 {
                    return Ok(());
                }
            }
            Ok(Some(AckOutcome::Busy)) => {
                log::debug!("ANT+ canal {channel} : transfert en cours (essai {attempt}/{ACK_ATTEMPTS})");
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            Ok(Some(AckOutcome::Refused(code))) => {
                return Err(AppError(format!(
                    "Clé ANT+ : message acquitté refusé sur le canal {channel} ({}, code 0x{code:02X})",
                    proto::response_code_label(code)
                )));
            }
            Ok(None) => return Err(AppError::new("Clé ANT+ déconnectée")),
            // Aucune issue reçue (clé qui ne remonte pas l'événement) : le message est parti, on rend la
            // main sans erreur, comme avant ce contrôle.
            Err(_) => {
                log::debug!("ANT+ canal {channel} : pas d'issue du transfert acquitté");
                return Ok(());
            }
        }
    }
    // Capteur hors de portée ou occupé : la page renvoie ses consignes d'elle-même (pente toutes les
    // quelques secondes), on ne remonte donc pas d'erreur.
    log::warn!("ANT+ canal {channel} : message non acquitté après {ACK_ATTEMPTS} essais");
    Ok(())
}

/// Libère un canal (recherche abandonnée, appareil oublié). Sans effet si le canal est déjà fermé.
#[tauri::command]
pub async fn ant_close_channel(state: State<'_, AntState>, channel: u8) -> AppResult<()> {
    let mut guard = state.0.stick.lock().await;
    let stick = with_stick(&mut guard).await?;
    if stick.open_channels.contains(&channel) {
        stick.close_channel(channel).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn ant_close(state: State<'_, AntState>) -> AppResult<()> {
    let stick = state.0.stick.lock().await.take();
    if let Some(stick) = stick {
        close_stick(stick).await;
    }
    Ok(())
}

pub async fn shutdown(state: &AntState) {
    let stick = state.0.stick.lock().await.take();
    if let Some(stick) = stick {
        close_stick(stick).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(channel: u8, msg_id: u8, code: u8) -> AntMessage {
        AntMessage::new(proto::MSG_CHANNEL_EVENT, vec![channel, msg_id, code])
    }

    #[test]
    fn issue_du_transfert_acquitte() {
        assert_eq!(ack_outcome(&event(2, 0x01, proto::EVENT_TRANSFER_TX_COMPLETED), 2), Some(AckOutcome::Completed));
        assert_eq!(ack_outcome(&event(2, 0x01, proto::EVENT_TRANSFER_TX_FAILED), 2), Some(AckOutcome::Failed));
        assert_eq!(ack_outcome(&event(2, proto::MSG_ACKNOWLEDGED_DATA, 0x1F), 2), Some(AckOutcome::Busy));
        assert_eq!(ack_outcome(&event(2, proto::MSG_ACKNOWLEDGED_DATA, 0x16), 2), Some(AckOutcome::Refused(0x16)));
        // Autre canal, autre événement radio, réponse à une autre commande, donnée reçue : rien.
        assert_eq!(ack_outcome(&event(3, 0x01, proto::EVENT_TRANSFER_TX_COMPLETED), 2), None);
        assert_eq!(ack_outcome(&event(2, 0x01, proto::EVENT_RX_FAIL), 2), None);
        assert_eq!(ack_outcome(&event(2, proto::MSG_OPEN_CHANNEL, 0x15), 2), None);
        assert_eq!(ack_outcome(&event(2, proto::MSG_ACKNOWLEDGED_DATA, 0x00), 2), None);
        assert_eq!(ack_outcome(&AntMessage::new(proto::MSG_BROADCAST_DATA, vec![2, 0, 0, 0, 0, 0, 0, 0, 0]), 2), None);
    }

    #[test]
    fn un_verrou_par_canal() {
        let inner = Inner::default();
        assert_eq!(inner.ack.len(), MAX_CHANNELS as usize + 1);
    }

    /// Essai sur une vraie clé : elle doit être listée quel que soit son pilote.
    /// `cargo test --lib ant::tests::cle_listee -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn cle_listee() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        let sticks = rt.block_on(find_sticks()).expect("énumération");
        for (s, d) in &sticks {
            #[cfg(windows)]
            println!("{} ({}) : pilote {:?}", s.name, s.id, d.driver());
            #[cfg(not(windows))]
            let _ = (s, d);
        }
        assert!(!sticks.is_empty(), "aucune clé ANT+ listée");
    }

    #[test]
    fn cle_integree_lisible() {
        // Sans clé à la compilation : rien. Avec une clé passée par ANT_PLUS_NETWORK_KEY (aussi
        // présente au lancement des tests) : la même, démasquée.
        match option_env!("AR_ANT_PLUS_KEY_MASKED") {
            None => assert!(embedded_network_key().is_none()),
            Some(_) => {
                let key = embedded_network_key().expect("clé intégrée illisible");
                if let Ok(raw) = std::env::var(NETWORK_KEY_ENV) {
                    let hex: String = raw.replace("0x", "").chars().filter(|c| c.is_ascii_hexdigit()).collect();
                    assert_eq!(proto::parse_network_key(&hex), Some(key));
                }
            }
        }
    }
}
