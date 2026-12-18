# 📲 Autoriser l'installation d'APK sur Android

[![British flag](images/flag-gb.svg) English version](ANDROID_INSTALL.md)

[Retour au README du projet](../README.fr.md)

SarsatSDR est distribué sous forme d'APK sur les
[versions GitHub](https://github.com/fredzo/SarsatSDR/releases), et non par
Google Play. Android exige donc une autorisation pour installer des applications
provenant de **sources externes**, également appelées **sources inconnues**.

Sur Android 8.0 et ultérieur, cette autorisation concerne **l'application qui
ouvre l'APK**, et non l'ensemble de l'appareil. Par exemple, autorisez Chrome si
vous ouvrez le téléchargement dans Chrome, ou Fichiers / Gestionnaire de fichiers
si vous l'ouvrez depuis cette application. Si vous téléchargez avec Chrome puis
ouvrez l'APK dans Fichiers, c'est **Fichiers** qu'il faut autoriser.
Cette autorisation n'est pas accordée à SarsatSDR lui-même.

## 🔓 Autoriser l'installation lorsque demandé

1. Téléchargez l'APK SarsatSDR depuis la page des versions GitHub du projet.
2. Ouvrez l'APK téléchargé. Si Android indique que cette source ne peut pas
   installer d'applications inconnues, appuyez sur **Paramètres** dans ce message.
3. Vérifiez que la page de paramètres nomme bien le navigateur ou le
   gestionnaire de fichiers utilisé, puis activez **Autoriser depuis cette
   source**. Selon l'appareil, le libellé peut aussi être **Autoriser
   l'installation d'applications**.
4. Revenez en **arrière** vers le programme d'installation ou rouvrez l'APK
   téléchargé. Appuyez sur **Installer**, attendez la fin de l'installation,
   puis appuyez sur **Ouvrir**.

Vous n'avez besoin ni d'un accès root, ni des options développeur, ni du
débogage USB.

## ⚙️ Trouver l'autorisation manuellement

Si Android ne propose pas de raccourci vers les paramètres :

1. Ouvrez l'application **Paramètres** de l'appareil.
2. Recherchez **Installer des applications inconnues**. Un chemin courant est
   **Applications > Accès spécial des applications > Installer des applications
   inconnues**. Certains appareils utilisent **Applications et notifications >
   Accès spécial** ou placent l'option dans **Sécurité**.
3. Sélectionnez l'application qui ouvre l'APK, par exemple **Chrome** ou
   **Gestionnaire de fichiers**.
4. Activez **Autoriser depuis cette source**, puis revenez à l'APK et installez-le.

![Liste Android des applications pouvant installer des applications inconnues, avec une autorisation distincte pour chaque navigateur ou gestionnaire de fichiers](images/android-install-unknown-apps.png)

*Exemple : écran de sélection des applications sur un LG G7 sous Android 8
(Oreo). Choisissez l'application réellement utilisée ; n'activez pas toutes
les entrées. Touchez sa ligne pour accéder à l'interrupteur d'autorisation.
Les noms des menus et leur apparence varient selon la version d'Android et le
fabricant.*

Capture de [Bruce Dimon](https://android.stackexchange.com/users/270310/bruce-dimon),
tirée de [« Why would I enable ‘Install Unknown Apps?’ »](https://android.stackexchange.com/questions/201491/why-would-i-enable-install-unknown-apps)
sur Android Enthusiasts Stack Exchange, sous licence
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
Reproduite sans modification ; cette licence s'applique à la capture.

## 🔒 Après l'installation

- Désactivez à nouveau **Autoriser depuis cette source** pour le navigateur ou
  gestionnaire de fichiers lorsque vous n'en avez plus besoin. SarsatSDR
  continuera de fonctionner.
- Pour installer une mise à jour APK ultérieure, autorisez temporairement à
  nouveau la même source.
- Téléchargez les APK uniquement depuis des sources fiables. Laissez
  **Google Play Protect** activé ; cette autorisation n'exige pas de le désactiver.

## 🧩 Si l'installation reste bloquée

- **Le programme d'installation redemande l'autorisation :** vérifiez quelle
  application a ouvert l'APK. Autoriser le navigateur n'autorise pas aussi le
  gestionnaire de fichiers.
- **L'interrupteur est absent ou grisé :** un appareil géré, un profil
  professionnel, un contrôle parental ou une politique de sécurité peut
  interdire les installations externes. Demandez à l'administrateur de
  l'appareil ou consultez les instructions du fabricant ; ne cherchez pas à
  contourner une politique imposée.
- **Android signale une application dangereuse :** arrêtez-vous et vérifiez le
  téléchargement et l'avertissement. Ne désactivez pas la protection de
  l'appareil simplement pour l'ignorer.

Consultez les recommandations de Google sur le
[téléchargement d'applications depuis d'autres sources](https://support.google.com/android/answer/9457058?hl=fr)
et [Google Play Protect](https://support.google.com/android/answer/2812853?hl=fr)
pour les contrôles de sécurité associés.
