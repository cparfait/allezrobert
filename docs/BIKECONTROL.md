# Piloter Allez Robert avec BikeControl (Zwift Play, Click, Ride…)

Trois façons d'utiliser les manettes Zwift :

1. **Par OpenBikeControl (conseillé)** : dans BikeControl, choisir Allez Robert comme appli cible en mode
   **OpenBikeControl Bluetooth** (BikeControl se fait passer pour une manette). Dans le jeu, Matériel →
   rechercher une commande de vitesses : l'appareil BikeControl apparaît, le jeu le prend comme commande de
   vitesses sans rien régler. Les boutons arrivent avec des numéros standard, même quand la fenêtre du jeu
   n'est pas au premier plan. Marche aussi avec toute manette compatible OpenBikeControl, sans BikeControl.
   Rien à activer : c'est un protocole ouvert et documenté, pas un adaptateur expérimental.
   **Sur le Wi-Fi** (mode « OpenBikeControl Direct Connect » / mDNS de BikeControl) : seulement dans
   l'application de bureau (Windows, Mac), qui cherche aussi les manettes du réseau local en même temps que
   les home trainers Direct Connect. Le navigateur ne peut pas ouvrir de connexion réseau : il faut le Bluetooth.
2. **En direct (sans BikeControl)** : Réglages → Matériel → adaptateurs expérimentaux → « Zwift Click v1 / v2,
   Play, Ride ». Le jeu se connecte lui-même en Bluetooth aux manettes (boutons uniquement ; le Click v2
   gauche et le Ride v2 doivent avoir été déverrouillés une fois par l'appli Zwift).
3. **Par BikeControl en touches du clavier** : BikeControl se connecte aux manettes et envoie des touches du clavier à la fenêtre
   active. Créer un profil « Allez Robert » avec la table ci-dessous. Garder l'adaptateur Zwift du jeu
   **coupé** dans ce cas : une manette Bluetooth ne se connecte qu'à une appli à la fois.

| Action dans le jeu | Touche à envoyer | Bouton conseillé (Zwift Play) |
| --- | --- | --- |
| Pignon plus dur | Flèche haut | droite : + |
| Pignon plus facile | Flèche bas | droite : − |
| Plateau plus grand / plus petit | Page haut / Page bas | droite : Y / gauche : Y |
| Se décaler à gauche / à droite (maintenir) | Flèche gauche / Flèche droite | gauche : ◀ / ▶ |
| Choisir la route au carrefour (monde ouvert) | Flèche gauche / Flèche droite | gauche : ◀ / ▶ |
| Faire demi-tour | U | gauche : B |
| Groupe : allure + / − | ] / [ | droite : A / gauche : A |
| Groupe : « ralentissez » / « attendez-moi » | R / K | gauche : ↑ / ↓ |
| Changer de formation du groupe | F | droite : B |
| Changer de caméra | C | droite : Z |
| Regarder derrière (maintenir) | X | gauche : Z |
| Photo | P | — |
| Masquer l'interface | H | — |
| Pause / menu | Échap ou Espace | gauche : bouton de côté |
| Musique lecture / suivante | B / N | — |
| Couper le son | M | — |

Les touches du jeu sont lues sur toute la fenêtre (pas besoin de cliquer dans la vue 3D), sauf quand un
champ de saisie a le curseur. Dans l'application Windows, la fenêtre d'Allez Robert doit être au premier
plan : c'est elle qui reçoit les touches envoyées par BikeControl.

## Boutons OpenBikeControl compris par le jeu

| Bouton (numéro standard) | Effet dans le jeu |
| --- | --- |
| Shift Up / Shift Down (0x01 / 0x02) | Pignon plus dur / plus facile ; en pause, haut / bas dans le menu |
| Gear Set (0x03) | Braquet choisi directement (1er = le plus facile) |
| Up / Down / Left / Right (0x10 à 0x13) | En pause : déplacer le cadre ; en roulant, gauche / droite choisissent la route au carrefour |
| Select / Back / Menu (0x14 / 0x15 / 0x16) | Valider / revenir / pause |
| Steer Left / Steer Right (0x18 / 0x19) | Se décaler sur la route tant que le bouton est tenu ; à l'appui, choisir la route au carrefour (monde ouvert) ; en pause, gauche / droite dans le menu |
| Brake (0x1A) | Freiner, selon la force du levier (à fond : environ 0,5 g) |
| Steering Angle (0x1B) | Se décaler selon l'angle du cintre : rien sous 3°, à fond dès 25° ; l'angle remplace alors les boutons gauche / droite tenus |
| Emote (0x20) | Ride On au coureur le plus proche (30 m), en sortie à plusieurs |
| Screenshot (0x24) | Photo |
| Increase / Decrease Difficulty (0x30 / 0x31) | Séance : intensité ± 5 % (80 à 120 %) ; sinon difficulté du home trainer ± 10 % |
| Skip Interval (0x32) | Séance : passer le bloc |
| Pause / Resume (0x33 / 0x34) | Pause / reprise |
| U-Turn (0x37) | Demi-tour |
| Camera View (0x40) | Caméra suivante |
| HUD Toggle (0x44) | Masquer / montrer l'interface |

Une touche qui envoie plusieurs actions à la fois (« vitesse + », « difficulté + », « valider ») ne change que
la vitesse : la difficulté et les actions de menu du même message sont ignorées.

**Retour haptique** (manettes qui ont un vibreur) : petite vibration à chaque changement de vitesse ou de
difficulté, vibration d'alerte en butée (plus de pignon, intensité au maximum), double vibration à la pause, à la
reprise et en passant un bloc, motif « réussi » après un Ride On.

Manette perdue en tenant la direction ou le frein : les deux sont relâchés. Le frein agit sur la vitesse calculée
par le jeu ; en sortie à plusieurs, le serveur reste maître des positions.
