//! Windows : clé ANT+ restée sur son pilote d'origine, libusb-win32 (`libusb0.sys`).
//!
//! C'est le pilote que Windows installe seul quand on branche une clé Garmin, Tacx ou Dynastream, et
//! celui qu'utilisent les autres applications d'entraînement. `nusb` ne parle qu'à WinUSB : sans ce
//! module, il fallait changer de pilote avec Zadig.
//!
//! On charge à l'exécution la `libusb0.dll` de `System32`, installée avec le pilote (jamais fournie
//! par le jeu), et on n'utilise que son API 0.1 : recherche des appareils, ouverture, transferts bulk.
//!
//! Disposition mémoire des structures `usb_bus` / `usb_device` de libusb-win32 (`LIBUSB_PATH_MAX`
//! = 512) : seuls les champs du début sont lus, et le descripteur d'appareil est vérifié (longueur 18,
//! type 1) avant d'en lire les identifiants.

use std::ffi::{c_char, c_int, c_void, CStr};
use std::io;
use std::sync::OnceLock;

const LIBUSB_PATH_MAX: usize = 512;
const PTR: usize = std::mem::size_of::<usize>();
/// `usb_bus.devices` : après `next`, `prev` et `dirname`.
const BUS_DEVICES: usize = 2 * PTR + LIBUSB_PATH_MAX;
/// `usb_device.descriptor` : après `next`, `prev`, `filename` et `bus`.
const DEVICE_DESCRIPTOR: usize = 3 * PTR + LIBUSB_PATH_MAX;
/// `usb_bulk_read` renvoie `-ETIMEDOUT` (116) quand rien n'est arrivé dans le délai.
const ETIMEDOUT: c_int = 116;
const LOAD_LIBRARY_SEARCH_SYSTEM32: u32 = 0x0000_0800;

#[link(name = "kernel32")]
extern "system" {
    fn LoadLibraryExW(name: *const u16, file: *mut c_void, flags: u32) -> *mut c_void;
    fn GetProcAddress(module: *mut c_void, name: *const c_char) -> *mut c_void;
}

type Handle = *mut c_void;

struct Api {
    init: unsafe extern "C" fn(),
    find_busses: unsafe extern "C" fn() -> c_int,
    find_devices: unsafe extern "C" fn() -> c_int,
    get_busses: unsafe extern "C" fn() -> *mut u8,
    open: unsafe extern "C" fn(*mut u8) -> Handle,
    close: unsafe extern "C" fn(Handle) -> c_int,
    set_configuration: unsafe extern "C" fn(Handle, c_int) -> c_int,
    claim_interface: unsafe extern "C" fn(Handle, c_int) -> c_int,
    release_interface: unsafe extern "C" fn(Handle, c_int) -> c_int,
    bulk_write: unsafe extern "C" fn(Handle, c_int, *const c_char, c_int, c_int) -> c_int,
    bulk_read: unsafe extern "C" fn(Handle, c_int, *mut c_char, c_int, c_int) -> c_int,
    strerror: unsafe extern "C" fn() -> *const c_char,
}

// Les types des fonctions sont ceux des champs de `Api`.
#[allow(clippy::missing_transmute_annotations)]
fn load_api() -> Result<Api, String> {
    let name: Vec<u16> = "libusb0.dll".encode_utf16().chain(Some(0)).collect();
    // SAFETY : chaîne terminée par un zéro ; recherche limitée à System32.
    let module = unsafe { LoadLibraryExW(name.as_ptr(), std::ptr::null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32) };
    if module.is_null() {
        return Err("pilote libusb-win32 absent (libusb0.dll introuvable dans System32)".into());
    }
    macro_rules! sym {
        ($name:literal) => {{
            // SAFETY : nom terminé par un zéro ; la signature est celle de l'API libusb 0.1.
            let p = unsafe { GetProcAddress(module, concat!($name, "\0").as_ptr().cast()) };
            if p.is_null() {
                return Err(format!("libusb0.dll : fonction {} absente", $name));
            }
            unsafe { std::mem::transmute::<*mut c_void, _>(p) }
        }};
    }
    Ok(Api {
        init: sym!("usb_init"),
        find_busses: sym!("usb_find_busses"),
        find_devices: sym!("usb_find_devices"),
        get_busses: sym!("usb_get_busses"),
        open: sym!("usb_open"),
        close: sym!("usb_close"),
        set_configuration: sym!("usb_set_configuration"),
        claim_interface: sym!("usb_claim_interface"),
        release_interface: sym!("usb_release_interface"),
        bulk_write: sym!("usb_bulk_write"),
        bulk_read: sym!("usb_bulk_read"),
        strerror: sym!("usb_strerror"),
    })
}

fn api() -> Result<&'static Api, String> {
    static API: OnceLock<Result<Api, String>> = OnceLock::new();
    API.get_or_init(load_api).as_ref().map_err(Clone::clone)
}

fn last_error(api: &Api) -> String {
    // SAFETY : usb_strerror renvoie une chaîne statique de la DLL, éventuellement nulle.
    let p = unsafe { (api.strerror)() };
    if p.is_null() {
        return "erreur inconnue".into();
    }
    unsafe { CStr::from_ptr(p) }.to_string_lossy().trim().to_owned()
}

/// Appareils `vendor:product` vus par libusb-win32, dans l'ordre de ses bus.
fn find(api: &Api, vendor: u16, product: u16) -> Vec<*mut u8> {
    let mut out = Vec::new();
    // SAFETY : parcours des listes chaînées construites par usb_find_devices ; chaque descripteur
    // est vérifié avant lecture des identifiants.
    unsafe {
        (api.init)();
        (api.find_busses)();
        (api.find_devices)();
        let mut bus = (api.get_busses)();
        while !bus.is_null() {
            let mut dev = *(bus.add(BUS_DEVICES) as *const *mut u8);
            while !dev.is_null() {
                let d = dev.add(DEVICE_DESCRIPTOR);
                let valid = *d == 18 && *d.add(1) == 1;
                let vid = u16::from_le_bytes([*d.add(8), *d.add(9)]);
                let pid = u16::from_le_bytes([*d.add(10), *d.add(11)]);
                if valid && vid == vendor && pid == product {
                    out.push(dev);
                }
                dev = *(dev as *const *mut u8);
            }
            bus = *(bus as *const *mut u8);
        }
    }
    out
}

/// Clé ANT+ ouverte par libusb-win32. Lecture et écriture sont bloquantes : à appeler hors du
/// runtime asynchrone (thread dédié, `spawn_blocking`). libusb-win32 accepte une lecture et une
/// écriture simultanées sur deux points de terminaison différents.
pub struct Libusb0Stick {
    api: &'static Api,
    handle: Handle,
    ep_in: u8,
    ep_out: u8,
}

// SAFETY : le handle libusb-win32 peut servir depuis plusieurs threads (un transfert par appel).
unsafe impl Send for Libusb0Stick {}
unsafe impl Sync for Libusb0Stick {}

impl Libusb0Stick {
    /// Ouvre la `index`-ième clé `vendor:product` et réclame l'interface 0.
    pub fn open(vendor: u16, product: u16, index: usize, ep_in: u8, ep_out: u8) -> Result<Self, String> {
        let api = api()?;
        let devices = find(api, vendor, product);
        let dev = *devices
            .get(index)
            .or_else(|| devices.first())
            .ok_or_else(|| format!("clé {vendor:04x}:{product:04x} absente de libusb-win32"))?;
        // SAFETY : `dev` vient de la liste de libusb-win32, valable jusqu'au prochain usb_find_devices.
        let handle = unsafe { (api.open)(dev) };
        if handle.is_null() {
            return Err(format!("usb_open : {}", last_error(api)));
        }
        // libusb-win32 demande de choisir la configuration avant de réclamer l'interface ; une clé
        // déjà configurée peut refuser sans gêne.
        unsafe { (api.set_configuration)(handle, 1) };
        if unsafe { (api.claim_interface)(handle, 0) } < 0 {
            let e = last_error(api);
            unsafe { (api.close)(handle) };
            return Err(format!("usb_claim_interface : {e}"));
        }
        Ok(Self { api, handle, ep_in, ep_out })
    }

    pub fn write(&self, data: &[u8], timeout_ms: u32) -> io::Result<()> {
        // SAFETY : tampon valide pendant l'appel bloquant.
        let n = unsafe {
            (self.api.bulk_write)(self.handle, self.ep_out as c_int, data.as_ptr().cast(), data.len() as c_int, timeout_ms as c_int)
        };
        if n < 0 {
            Err(io::Error::other(format!("usb_bulk_write : {}", last_error(self.api))))
        } else if (n as usize) < data.len() {
            Err(io::Error::other(format!("usb_bulk_write : {n} octets sur {}", data.len())))
        } else {
            Ok(())
        }
    }

    /// Lit au plus `buf.len()` octets ; `Ok(0)` si rien n'est arrivé dans le délai.
    pub fn read(&self, buf: &mut [u8], timeout_ms: u32) -> io::Result<usize> {
        // SAFETY : tampon valide pendant l'appel bloquant.
        let n = unsafe {
            (self.api.bulk_read)(self.handle, self.ep_in as c_int, buf.as_mut_ptr().cast(), buf.len() as c_int, timeout_ms as c_int)
        };
        match n {
            n if n >= 0 => Ok(n as usize),
            n if n == -ETIMEDOUT => Ok(0),
            _ => Err(io::Error::other(format!("usb_bulk_read : {}", last_error(self.api)))),
        }
    }
}

impl Drop for Libusb0Stick {
    fn drop(&mut self) {
        // SAFETY : handle ouvert par `open`, fermé une seule fois.
        unsafe {
            (self.api.release_interface)(self.handle, 0);
            (self.api.close)(self.handle);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Essai sur une vraie clé restée sous libusb-win32 :
    /// `cargo test --lib ant_libusb0 -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn cle_branchee() {
        let pid = [0x1008u16, 0x1009]
            .into_iter()
            .find(|&pid| api().map(|a| !find(a, 0x0fcf, pid).is_empty()).unwrap_or(false))
            .expect("aucune clé ANT sous libusb-win32");
        let stick = Libusb0Stick::open(0x0fcf, pid, 0, 0x81, 0x01).expect("ouverture");
        let frame = |id: u8, data: &[u8]| {
            let mut f = vec![0xA4, data.len() as u8, id];
            f.extend_from_slice(data);
            f.push(f.iter().fold(0, |a, b| a ^ b));
            f
        };
        stick.write(&frame(0x4A, &[0]), 1000).expect("réinitialisation");
        std::thread::sleep(std::time::Duration::from_millis(600));
        stick.write(&frame(0x4D, &[0, 0x54]), 1000).expect("demande des capacités");
        let mut got = Vec::new();
        let mut buf = [0u8; 64];
        for _ in 0..10 {
            let n = stick.read(&mut buf, 200).expect("lecture");
            got.extend_from_slice(&buf[..n]);
            if got.windows(3).any(|w| w[0] == 0xA4 && w[2] == 0x54) {
                break;
            }
        }
        println!("octets reçus : {got:02X?}");
        assert!(got.windows(3).any(|w| w[0] == 0xA4 && w[2] == 0x54), "pas de réponse « capacités »");

        // Clé réseau intégrée (si fournie à la compilation) : la clé doit l'accepter (code 0).
        if let Some(key) = crate::ant::embedded_network_key() {
            let mut payload = vec![0u8];
            payload.extend_from_slice(&key);
            stick.write(&frame(0x46, &payload), 1000).expect("envoi de la clé réseau");
            let mut got = Vec::new();
            for _ in 0..10 {
                let n = stick.read(&mut buf, 200).expect("lecture");
                got.extend_from_slice(&buf[..n]);
                if got.windows(6).any(|w| w[0] == 0xA4 && w[2] == 0x40 && w[4] == 0x46) {
                    break;
                }
            }
            let ok = got.windows(6).any(|w| w[0] == 0xA4 && w[2] == 0x40 && w[4] == 0x46 && w[5] == 0);
            println!("clé réseau intégrée acceptée : {ok}");
            assert!(ok, "clé réseau refusée par la clé USB");
        } else {
            println!("pas de clé réseau intégrée : étape sautée");
        }
    }
}
