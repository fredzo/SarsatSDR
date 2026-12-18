# 📡 SarsatSDR

[![British flag](docs/images/flag-gb.svg) English version](README.md)

[![Build](https://github.com/fredzo/SarsatSDR/actions/workflows/build.yml/badge.svg)](https://github.com/fredzo/SarsatSDR/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/fredzo/SarsatSDR)](https://github.com/fredzo/SarsatSDR/releases/latest)
[![License: GPL v3+](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
[![Platform: Android](https://img.shields.io/badge/platform-Android-3DDC84?logo=android&logoColor=white)](https://github.com/fredzo/SarsatSDR/releases)

**Recevez et décodez les balises de détresse COSPAS-SARSAT 406 MHz avec une clé RTL-SDR.**

SarsatSDR transforme votre tablette Android et votre récepteur RTL-SDR en station
de décodage COSPAS-SARSAT 406 MHz en direct. Son tableau de bord en mode paysage
réunit spectre radio, messages décodés, détails des balises et carte.

Les balises de première génération (FGB) et de seconde génération (SGB) sont
prises en charge. Pas de récepteur sous la main ? Découvrez l'application avec
les enregistrements fournis.

[Versions Android](https://github.com/fredzo/SarsatSDR/releases)

![Tableau de bord Detection pendant la réception, avec spectre, waterfall, trames décodées et carte](docs/images/waterfall.gif)

*Réception en direct dans le tableau de bord Detection sur une tablette Android.*

## ✨ Fonctionnalités

- **Visualisez les salves en direct.** Le spectre et le waterfall défilant
  révèlent les signaux reçus ; les pics restent visibles assez longtemps pour être examinés.
- **Décodez les deux générations de balises.** Consultez leur identification,
  leur position lorsqu'elle est disponible, l'heure de réception, la fréquence
  et l'état de correction des erreurs. Les modes normal et autotest sont indépendants.
- **Gardez une vue d'ensemble.** Le tableau de bord Detection réunit signal,
  liste des trames, message sélectionné et carte sur un seul écran.
- **Explorez les positions transmises.** Affichez-les sur OpenStreetMap, puis
  ouvrez Google Maps, Waze ou une application compatible avec le lien Geo.
- **Écoutez et suivez la prochaine salve.** L'audio FM FGB, les notifications
  distinctes et un compte à rebours réglable facilitent le suivi.
- **Enregistrez et relisez.** Enregistrez le flux I/Q sur Android, relisez les
  exemples fournis ou ouvrez vos propres captures WAV compatibles.
- **Conservez vos sessions de réception.** Sauvegardez automatiquement les
  200 dernières trames par jour d'acquisition, rouvrez les sessions précédentes
  et téléchargez-les en JSON.
- **Inspectez et partagez.** Examinez les traces des signaux ou copiez et
  partagez les données hexadécimales décodées et les liens.

Pour une présentation écran par écran, des captures numérotées et des exemples
animés, consultez le [guide détaillé de l'application](docs/README.fr.md).

## 🔌 Matériel nécessaire

![SarsatSDR sur une tablette Android renforcée reliée à un récepteur RTL-SDR et à une antenne](docs/images/tablet-rtl-sdr.jpg)

### 📡 Pour la réception en direct

- Un appareil **Android 8.0 ou ultérieur**, compatible USB hôte/OTG. L'interface
  est conçue pour les tablettes en mode paysage.
- Un **[récepteur USB RTL-SDR](https://www.aliexpress.com/item/1005009176860935.html)** compatible : R820T, R820T2, R828D ou RTL-SDR Blog V4.
- Une antenne adaptée à **406 MHz** et, si nécessaire, un adaptateur ou câble USB OTG.
- *Facultatif :* la clé RTL-SDR peut consommer beaucoup d'énergie sur la tablette.
  Un [répartiteur USB](https://www.amazon.fr/gp/product/B0CQY65B3H) permet
  d'alimenter la tablette tout en gardant la clé connectée.

Les versions Android prennent en charge `arm64-v8a` et `x86_64`.
L'enregistrement I/Q en direct nécessite **Android 10 ou ultérieur**.

SarsatSDR fonctionne aussi sous Windows via une interface de navigateur locale.
L'installation sous Windows est décrite dans le guide développeur ci-dessous.

### ▶️ Essayer sans récepteur

Installez l'application Android et utilisez les enregistrements fournis.
La réception, le décodage local et la lecture des exemples fonctionnent hors ligne.
Les tuiles cartographiques et services externes nécessitent un accès Internet.

## 🚀 Premiers pas

### 📲 Installer sur Android

1. Consultez les [versions GitHub](https://github.com/fredzo/SarsatSDR/releases)
   et téléchargez l'APK souhaité.
2. Ouvrez l'APK sur votre appareil. Android demande l'autorisation
   **d'installer des applications provenant de sources externes** pour le
   navigateur ou le gestionnaire de fichiers utilisé. Suivez le
   [guide d'autorisation illustré](docs/ANDROID_INSTALL.fr.md), puis revenez à
   l'APK et appuyez sur **Installer**.
3. Lancez **SarsatSDR** et utilisez l'appareil en mode paysage.

Les APK actuels utilisent une clé de signature de débogage et sont destinés aux tests.

### ▶️ Essayer d'abord un enregistrement

1. Ouvrez **Player**.
2. Sélectionnez une capture fournie, par exemple `fgb.wav`, et laissez le profil
   de lecture validé activé.
3. Appuyez sur **PLAY**. Observez le spectre et l'arrivée des trames décodées en direct.
4. Ouvrez **Detection**, **Frames** ou **Map** pour explorer les résultats.

Sur Android, utilisez **OPEN WAV** pour relire vos propres enregistrements I/Q
stéréo. Les formats acceptés sont WAV PCM 8 bits, PCM 16 bits et flottant 32 bits.

![Onglet Player avec un enregistrement fourni sélectionné](docs/images/player.png)

### 📡 Recevoir des signaux en direct

1. Branchez le récepteur RTL-SDR et l'antenne à votre appareil Android.
2. Autorisez l'accès USB lorsque demandé.
3. Dans **Receiver**, conservez la fréquence centrale par défaut de
   **406.050 MHz** ou choisissez la fréquence à surveiller.
4. Appuyez sur le bouton vert de démarrage dans l'en-tête.
5. Surveillez **Detection** pour voir les salves et messages décodés. Appuyez
   sur le bouton rouge pour arrêter.

Si plusieurs récepteurs sont connectés, sélectionnez l'appareil dans **Settings**.

## 🧭 Les onglets

| Onglet | Utilisation |
|---|---|
| **Detection** | Tableau de bord en direct : spectre, waterfall, messages, détails et carte. |
| **Frames** | Parcourir les messages reçus et examiner leurs champs décodés. |
| **Map** | Explorer les positions transmises par les balises et ouvrir les liens de navigation. |
| **Detail** | Ouvrir le message sélectionné dans un décodeur COSPAS-SARSAT externe. |
| **Signal** | Agrandir les traces de phase FGB ou I/Q SGB et examiner les bits. |
| **Receiver** | Régler fréquence, modes de décodage, spectre et waterfall. |
| **Player** | Relire des captures WAV ou enregistrer le flux I/Q en direct sur Android. |
| **Settings** | Configurer filtrage, audio, compte à rebours et paramètres RTL-SDR. |

Les trames invalides et système sont masquées par défaut. Modifiez **Filtering**
dans Settings pour les afficher ; le filtrage ne supprime pas les trames reçues.
Les réglages sont conservés entre les lancements, mais le récepteur USB connecté
est sélectionné à nouveau au démarrage.

![Onglet Map avec la position transmise par la balise et les liens de navigation](docs/images/map.png)

## ⏺️ Conserver un enregistrement

Pendant la réception RTL-SDR en direct, le bouton du Player passe de **PLAY** à
**RECORD**. Appuyez dessus pour démarrer un enregistrement WAV ; **RECORDING**
et une barre de progression rouge défilante confirment l'enregistrement.

Les captures sont enregistrées dans `Download/SarsatSDR` sous le nom
`capture-DD-MM-YYYY_HH-mm-ss.wav`. Appuyez une fois sur **STOP** pour terminer
l'enregistrement sans arrêter la réception, puis à nouveau pour arrêter aussi
la réception.

Ouvrez ensuite le fichier avec **OPEN WAV** pour le relire.
Chaque enregistrement est limité à 4 Gio, soit environ 19 minutes.

![Démarrage de l'enregistrement I/Q, barre rouge animée et sauvegarde du WAV sans arrêter la réception](docs/images/recorder.gif)

## 🛠️ Pour les développeurs

Consultez [DEVELOPER_README.md](DEVELOPER_README.md) pour la description
technique, l'organisation du projet, les prérequis, les instructions de
compilation Windows et Android, le décodage sans interface, l'API C, les tests
et les workflows GitHub de compilation et de publication.

## ⚠️ Limites et distribution

La pause et le positionnement dans les fichiers, les intégrations iOS et les
sources réseau/SigMF restent à finaliser. Les fichiers WAV sont encore chargés
en totalité ; la réception USB utilise des files de taille limitée. Les tests
de régression sur captures ne remplacent pas les mesures RF de sensibilité,
de faux positifs et d'endurance.

## 📄 Licence

Ce projet est distribué sous la licence GNU General Public License version 3.0
ou ultérieure (`GPL-3.0-or-later`).

L'application Android lie FFTW statiquement et constitue donc une œuvre
combinée distribuée sous GNU GPL version 3 ou ultérieure.

Les composants tiers restent soumis à leurs licences respectives, notamment
libusb sous LGPL-2.1-or-later, Lucide sous ISC/MIT et Leaflet sous BSD-2-Clause.

Consultez [LICENSE](LICENSE) pour le texte complet et
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) pour les composants tiers.
