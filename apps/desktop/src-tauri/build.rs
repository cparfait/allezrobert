fn main() {
    embed_ant_plus_network_key();
    tauri_build::build()
}

/// Masque appliqué à la clé intégrée, pour qu'elle n'apparaisse pas en clair dans l'exécutable.
/// Même valeur que `EMBEDDED_KEY_MASK` dans `src/ant.rs`.
const EMBEDDED_KEY_MASK: [u8; 8] = [0x5A, 0xC3, 0x17, 0x8E, 0x2B, 0xF0, 0x64, 0x9D];

/// Clé réseau ANT+ intégrée au programme, pour que les joueurs n'aient rien à saisir. Elle est sous
/// licence (ANT+ Adopter Agreement) et ne va jamais dans le dépôt, qui est public.
///
/// Source, au moment de compiler : la variable d'environnement `ANT_PLUS_NETWORK_KEY`, sinon le
/// fichier `secrets/ant-plus-network-key.txt` (dossier ignoré par Git). Sans clé, l'app compile quand
/// même et se rabat sur la clé saisie dans le jeu ou sur sa configuration.
fn embed_ant_plus_network_key() {
    println!("cargo:rerun-if-env-changed=ANT_PLUS_NETWORK_KEY");
    println!("cargo:rerun-if-changed=secrets");
    let raw = std::env::var("ANT_PLUS_NETWORK_KEY")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .or_else(|| std::fs::read_to_string("secrets/ant-plus-network-key.txt").ok());
    let Some(raw) = raw else {
        println!("cargo:warning=Clé réseau ANT+ non intégrée (ni ANT_PLUS_NETWORK_KEY ni secrets/ant-plus-network-key.txt)");
        return;
    };
    // Accepte « B9A521…», « B9 A5 21 … » ou « 0xB9, 0xA5, … ».
    let hex: String = raw
        .replace("0x", "")
        .replace("0X", "")
        .chars()
        .filter(|c| c.is_ascii_hexdigit())
        .collect();
    if hex.len() != 16 {
        println!("cargo:warning=Clé réseau ANT+ ignorée : 8 octets (16 caractères hexadécimaux) attendus");
        return;
    }
    let masked: String = (0..8)
        .map(|i| u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).unwrap() ^ EMBEDDED_KEY_MASK[i])
        .map(|b| format!("{b:02x}"))
        .collect();
    println!("cargo:rustc-env=AR_ANT_PLUS_KEY_MASKED={masked}");
}
