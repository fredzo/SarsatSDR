# 📖 Guide de l'application SarsatSDR

[![British flag](images/flag-gb.svg) English version](README.md)

Recevez, inspectez, cartographiez et relisez les signaux des balises
COSPAS-SARSAT 406 MHz. Ce guide présente l'interface Android sur tablette,
écran par écran. L'interface Windows dans le navigateur utilise les mêmes
onglets ; les autorisations USB, sélecteurs de fichiers, partage et
enregistrement diffèrent lorsque cela est indiqué.

Les captures d'écran proviennent d'une tablette Android réelle. Elles montrent
du trafic de test ou système et des enregistrements fournis, pas des événements
de détresse confirmés. Leurs réglages sont des exemples et ne correspondent
pas nécessairement aux valeurs d'usine. Les numéros jaunes identifient les
commandes décrites à côté de chaque image. Cliquez sur une image pour l'ouvrir
en taille réelle. Les GIF sont des captures d'écran réelles, sans son.

[Présentation et installation](../README.fr.md) |
[Guide développeur et compilation](../DEVELOPER_README.md)

## 🧭 Sommaire

- [Premiers pas](#first-steps)
- [Detection et commandes communes](#detection-and-shared-controls)
- [Frames](#frames)
- [Map](#map)
- [Detail](#detail)
- [Signal](#signal)
- [Receiver](#receiver)
- [Player](#player)
- [Settings](#settings)
- [Rétablir les valeurs par défaut](#restoring-defaults)
- [Dépannage](#troubleshooting)

<a id="first-steps"></a>

## 🚀 Premiers pas

### ▶️ Essayer sans récepteur

1. Ouvrez **Player** et choisissez une capture WAV fournie.
2. Laissez **Validated capture profile** coché.
3. Appuyez sur **PLAY**, puis ouvrez **Detection** pour voir arriver les messages.
4. Sélectionnez un message dans **Frames** pour l'examiner dans les autres onglets.

Les enregistrements fournis peuvent être décodés hors ligne. Les tuiles
cartographiques et le décodeur externe de Detail nécessitent Internet.

### 📡 Démarrer la réception en direct

1. Connectez un récepteur RTL-SDR compatible et une antenne 406 MHz par USB OTG.
2. Autorisez l'accès USB Android lorsque demandé.
3. Dans **Receiver**, vérifiez la fréquence centrale et les modes de décodage
   souhaités. La fréquence centrale par défaut est **406.050 MHz**, ce qui
   affiche la plage de 406.000 à 406.100 MHz.
4. Appuyez sur le triangle vert en haut à droite pour démarrer.
5. Appuyez sur le carré rouge pour arrêter.

Utilisez **Settings > RTL-SDR > USB** si plusieurs récepteurs sont connectés.
L'appareil connecté est détecté à nouveau au démarrage ; son adresse USB n'est
pas un réglage sauvegardé. Les commandes du décodeur et du matériel sont
généralement verrouillées pendant une session. Les commandes d'affichage, de
filtrage et d'audio ont leurs propres règles de disponibilité ; une commande
grisée n'est pas disponible à cet instant.

<a id="detection-and-shared-controls"></a>

## 📡 Detection et commandes communes

Detection est le tableau de bord principal. Il affiche simultanément le signal,
les messages reçus, la trame sélectionnée et la carte.

<table>
<tr>
<td width="60%" valign="top"><a href="images/detection-guide.png"><img src="images/detection-guide.png" alt="Tableau Detection avec neuf zones numérotées et indicateur FGB CLP rouge mémorisé" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Connexion et état de session.</strong> ONLINE indique la connexion Android au service natif ; cela ne prouve pas la réception d'une balise. RECEIVING indique une session active. STOPPED et RETRYING indiquent une session arrêtée ou un redémarrage du récepteur. Entre ces indicateurs et l'animation, un badge affiche la vitesse et la progression WAV, avec une flèche à vitesse normale et deux en accéléré ; une icône rouge accompagnée d'une petite barre animée signale un enregistrement I/Q sur tous les onglets.</li>
<li><strong>Indicateur d'acquisition et chronomètre.</strong> L'arc cyan tourne pendant le traitement. Si le compte à rebours FGB est activé, le nombre indique le temps restant ou le temps écoulé.</li>
<li><strong>Démarrer/arrêter la réception.</strong> Le triangle vert démarre le récepteur RTL-SDR ; le carré rouge arrête la session. Tout enregistrement actif est finalisé à l'arrêt.</li>
<li><strong>Spectre et indicateurs de détection.</strong> La fréquence est horizontale et le niveau vertical. Les marqueurs jaunes de candidats FGB indiquent des tentatives d'acquisition, pas des décodages confirmés. Les vu-mètres FGB/SGB indiquent les nouvelles détections. Leurs indicateurs rouges <strong>CLP</strong> se mémorisent indépendamment : pour FGB lorsqu'un candidat admissible supplémentaire n'obtient pas de décodeur libre et que son pic spectral dépasse d'au moins 15 dB le bruit local environnant ; pour SGB lorsque plus de dix fenêtres de décodage candidates se chevauchent sur une seconde, sans limiter le décodage SGB. Les candidats FGB faibles ou diffus rejetés n'allument pas CLP et leur sensibilité d'acquisition habituelle reste inchangée. Les nouveaux événements de capacité sont ignorés pendant les trois premières secondes de chaque acquisition, le temps que l'AGC se stabilise, puis ne sont pas rejoués. Atteindre la limite de candidats FGB ne suffit pas à allumer CLP. Chaque événement relance un maintien de deux minutes ; l'indicateur clignote rapidement les dix dernières secondes, puis s'éteint. Un appui long l'efface immédiatement avec le même double bip de confirmation que la remise à zéro du compte à rebours, au volume Notification. Les indicateurs restent actifs lors des changements d'onglet et des nouvelles acquisitions tant que leur temporisation court.</li>
<li><strong>Waterfall.</strong> L'historique le plus récent apparaît en haut et descend. Les couleurs plus claires indiquent des niveaux plus forts selon les réglages d'affichage.</li>
<li><strong>Trames reçues.</strong> Touchez une ligne pour la sélectionner. La surbrillance indique le message actif. La liste comprend génération, type, mode, fréquence, locator lorsqu'il existe et état BCH.</li>
<li><strong>Trame courante.</strong> Le résumé compact présente l'identification, le mode, le pays, la position transmise et l'état de correction. Si une position existe, le bouton de copie ouvre la <a href="#copy-coordinates">fenêtre de copie et QR des coordonnées</a> aux formats décimal, degrés/minutes/secondes et locator.</li>
<li><strong>Carte.</strong> Affiche la position du message sélectionné ou la dernière position disponible s'il n'en contient pas. Les boutons de navigation sont à droite.</li>
<li><strong>Navigation inférieure.</strong> Changez d'onglet sans arrêter l'acquisition. Les flèches près de Frames sélectionnent le message visible précédent ou suivant ; Frames (x/y) indique sa position dans la liste visible.</li>
</ol>
</td>
</tr>
</table>

Chaque nouvelle trame non filtrée devient la sélection active. Lorsque des
filtres masquent des messages, l'en-tête peut afficher le nombre visible et le
total. Le filtrage ne supprime pas les messages enregistrés.

<a id="copy-coordinates"></a>

### 📲 Copier des coordonnées ou scanner un code QR

Touchez l'**icône de copie** à côté de la position dans le résumé de la trame
courante de Detection. La fenêtre permet de copier les coordonnées localement
ou de les transférer vers un autre appareil en scannant le code QR.

<table>
<tr>
<td width="60%" valign="top"><a href="images/coordinates-actions-guide.png"><img src="images/coordinates-actions-guide.png" alt="Fenêtre de coordonnées avec trois boutons de copie, trois boutons radio alignés près du code QR et quatre commandes numérotées" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Copier un format.</strong> Les trois boutons copient les coordonnées décimales, degrés/minutes/secondes ou le locator Maidenhead, puis ferment la fenêtre. Chaque bouton copie son propre texte, indépendamment du choix du QR.</li>
<li><strong>Choisir le format QR.</strong> Les boutons radio sont rapprochés du QR et séparés des boutons de copie. Chacun reste aligné avec son format. La sélection modifie seulement le QR, sans copier ni fermer. Le format décimal est sélectionné à chaque ouverture.</li>
<li><strong>Scanner les coordonnées.</strong> Le QR contient exactement le texte du format sélectionné. Utilisez l'appareil photo ou le lecteur QR d'un autre appareil.</li>
<li><strong>Fermer.</strong> Ferme la fenêtre sans copier les coordonnées.</li>
</ol>
</td>
</tr>
</table>

Les QR de coordonnées contiennent du texte, pas un lien de navigation. Pour
transférer un lien ouvrant une carte, utilisez la [fenêtre des liens de carte](#copy-or-share-a-map-link).
Les QR sont générés localement, sans Internet.

### 🌊 Observer le waterfall

![Réception en direct avec waterfall défilant, pics FFT décroissants et nouveaux messages décodés](images/waterfall.gif)

Le spectre réagit rapidement et laisse les pics décroître vers le bruit de fond
pendant environ trois secondes. Sa plage verticale initiale est de **-150 à
-110 dB**. **FFT Auto**, activé par défaut à côté de **WF Auto** dans Receiver,
augmente la limite supérieure par pas de 10 dB après plus de trois secondes
pendant lesquelles la majorité du spectre disponible dépasse le milieu de la
plage. Il la réduit après plus de trois secondes si au moins la moitié du spectre
reste sous le milieu de la plage inférieure, évitant les oscillations entre deux
pas. Les limites restent comprises entre **-110 et -40 dB**, avec un plancher
fixe à **-150 dB**.

Désactivez **FFT Auto** pour afficher les boutons **+ / -** superposés en haut à
droite de la FFT et régler l'échelle manuellement. L'échelle est commune à
Detection et Receiver tant que l'application reste ouverte et revient à sa plage
initiale au redémarrage. Le réglage FFT Auto est sauvegardé. La grille
horizontale s'espace lorsque la plage augmente, avec au plus onze lignes et une
ligne à chaque graduation numérique. Tout changement d'échelle automatique ou
manuel recalibre aussi WF Auto selon la dernière estimation du bruit, sans effacer
l'historique du waterfall. Le gain et les seuils du décodeur ne changent pas.
Les pics au-dessus de la limite sélectionnée restent écrêtés. L'écrêtage en haut
du graphique n'est **pas** la saturation du convertisseur analogique-numérique.

<a id="understand-the-fgb-timer"></a>

### ⏱️ Comprendre le chronomètre FGB

![Gros plan de l'indicateur d'acquisition et du chronomètre FGB pendant la réception](images/countdown.gif)

- Lorsque le compte à rebours est activé, chaque **trame FGB valide, non filtrée
  et non orbitographique** le relance. La durée par défaut est de **50 secondes** ;
  les trames SGB ne le relancent pas.
- **Orbito countdown**, désactivé par défaut, permet également aux trames FGB
  ORB non filtrées de le relancer.
- **Invalid frames countdown**, désactivé par défaut, permet également aux
  trames FGB non filtrées présentant un échec BCH, un dépassement de limite de
  correction applicable ou un pays **UNK** de le relancer. Les trames ORB
  invalides nécessitent les deux options. Les trames filtrées ne déclenchent
  jamais le compte à rebours, quelles que soient ces options.
- Avant la première trame admissible, le chronomètre compte en montant. Après
  expiration, il compte à nouveau en montant, sauf si **Auto reload countdown**
  est activé. Le compteur de temps écoulé revient à zéro après 999.
- Avec **Countdown beep**, des bips graves retentissent à 5, 4, 3 et 2 secondes,
  puis un bip plus aigu à 1 seconde.
- Un appui long remet le chronomètre à zéro en mode croissant, avec un double
  bip, sans changer l'option de rechargement. La prochaine trame FGB admissible
  relance le compte à rebours.
- Désactiver **FGB countdown** masque le chronomètre numérique, mais pas
  l'indicateur d'acquisition tournant.

Configurez ces options dans [Settings](#settings). Le compte à rebours estime un
intervalle de répétition ; il ne garantit pas l'arrivée d'une prochaine salve.

<a id="frames"></a>

## 📋 Frames

Utilisez Frames pour parcourir l'historique de réception et examiner un message.

<table>
<tr>
<td width="60%" valign="top"><a href="images/frames-guide.png"><img src="images/frames-guide.png" alt="Écran Frames avec huit commandes et groupes d'informations numérotés" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Tableau des trames.</strong> Touchez une ligne pour sélectionner un message. La colonne Country indique l'identifiant court et le code du pays, par exemple FRA(228), avec un repère bleu centré dessous lorsque les coordonnées existent. Les pays inconnus (UNK) ont un badge rouge ici et dans les détails. Faites défiler verticalement pour les anciens messages et horizontalement si nécessaire.</li>
<li><strong>Effacer les trames.</strong> Ouvre une confirmation. La validation supprime toutes les trames de la session du jour chargée, y compris les messages filtrés. L'action est désactivée pour une session historique ; les autres jours restent intacts.</li>
<li><strong>Exporter en JSON.</strong> Exporte les messages de la session chargée, y compris les messages masqués. Sur Android, choisissez un dossier dans le sélecteur système ; dans le navigateur, un fichier JSON est téléchargé. Annuler ne modifie pas la session.</li>
<li><strong>Métadonnées de réception.</strong> Génération, source, mode, fréquence, horodatage, temps relatif à la source, décalage fréquentiel, limites de correction applicables et erreurs d'en-tête.</li>
<li><strong>Badges BCH.</strong> Vert : aucune correction nécessaire ; ambre : corrections ; rouge : échec ou dépassement d'une limite configurée. FGB peut avoir des badges BCH-1 et BCH-2 distincts.</li>
<li><strong>Données brutes et corrigées.</strong> Le mot hexadécimal original et celui obtenu après traitement BCH sont affichés séparément. Le texte peut être sélectionné et copié.</li>
<li><strong>Groupes d'informations décodées.</strong> Identification, position, état, informations de détresse et champs propres à chaque génération sont regroupés par section. Ce panneau défile indépendamment du tableau.</li>
<li><strong>Sessions sauvegardées.</strong> Ouvre le gestionnaire des sessions quotidiennes. Disponible uniquement hors réception ou lecture WAV.</li>
</ol>
</td>
</tr>
</table>

Les principales informations à consulter sont l'identifiant et le type de
balise, le pays, les coordonnées transmises et l'état de correction. Toutes les
trames ne contiennent pas une position ou tous les champs possibles. « Non
disponible » est différent d'une valeur zéro valide.

Chaque session quotidienne conserve jusqu'à **200 trames**. Les dates de
l'application utilisent **JJ/MM/AAAA**, y compris dans les sessions et fenêtres
de confirmation. Les heures de réception sont locales, avec millisecondes ; les
temps relatifs à la source figurent dans les détails. Les nouveaux messages sont
sélectionnés automatiquement et la sélection d'une ligne met à jour Map, Detail
et Signal.

La colonne Mode utilise un badge compact **Hn** lorsqu'un en-tête FGB comporte
des bits différents, **n** étant leur nombre. L'espacement des colonnes s'adapte
à la largeur sans réduire le texte. Le tableau Frames omet Locator pour gagner
de la place ; Detection le conserve. La colonne Country conserve son repère bleu
de coordonnées dans les deux tableaux. La description complète des erreurs
d'en-tête reste disponible dans les détails.

Une trame FGB courte ou orbitographique peut légitimement ne pas avoir de badge
BCH-2. Une trame corrigée n'est pas automatiquement invalide ; inversement,
les champs d'une trame en échec BCH ne doivent pas être considérés comme fiables.
Le décodeur ne supprime une fausse trame FGB invalide que lorsqu'une trame
valide simultanée et une porteuse cohérente hors fréquence confirment un
accrochage parasite. Une trame valide proche ne masque jamais à elle seule une
trame invalide réellement centrée.

### 🗂️ Sessions sauvegardées

Le bouton **dossier-horloge** près d'effacement des trames ouvre le gestionnaire.
Arrêtez d'abord la réception ou la lecture WAV : la gestion des sessions est
indisponible pendant une acquisition.

<table>
<tr>
<td width="60%" valign="top"><a href="images/session-manager-guide.png"><img src="images/session-manager-guide.png" alt="Sessions sauvegardées avec quatre groupes d'informations et d'actions numérotés" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Date et nombre de trames.</strong> Les jours sauvegardés sont classés du plus récent au plus ancien, y compris les messages masqués par les filtres.</li>
<li><strong>Load.</strong> Ouvre les trames du jour dans Frames, Map, Detail et Signal.</li>
<li><strong>Download.</strong> Exporte toutes les trames de ce jour en JSON sans changer la session affichée.</li>
<li><strong>Delete.</strong> Supprime l'historique interne de ce jour après confirmation. Annulez pour le conserver.</li>
</ol>
</td>
</tr>
</table>

Les sessions sont sauvegardées automatiquement dans le stockage interne de
l'application sur Android ou dans IndexedDB du navigateur sous Windows. Le jour
courant est restauré à l'ouverture. Réception RTL-SDR et lecture WAV alimentent
le même historique quotidien, y compris les trames masquées. Les données
décodées complètes et les traces sont conservées.

- Une session utilise la **date locale de l'appareil au démarrage de
  l'acquisition**. Une acquisition poursuivie après minuit reste associée à son
  jour d'origine.
- Une acquisition démarrée un autre jour charge ou crée la session de ce jour.
  Une nouvelle acquisition le même jour s'y ajoute ; les 200 dernières trames
  sont conservées malgré les arrêts et redémarrages.
- Un jour historique chargé est identifié par une petite icône dossier-horloge
  et sa date dans l'en-tête de Frames et à côté de FRAMES dans Detection. La
  sélection met aussi à jour Map, Detail et Signal. L'effacement des trames est
  désactivé pour les jours historiques.
- Une réception ou lecture revient automatiquement à la session du jour. Supprimer
  la session chargée revient à l'historique du jour ; supprimer une autre session
  ne change pas les trames affichées.

Les exports `sarsat-decodes-DD-MM-YYYY.json` contiennent un tableau complet des
trames avec horodatages, source, fréquence centrale, données décodées et traces.
Les horodatages JSON restent au format ISO 8601 exploitable par machine.
L'export ne supprime pas les trames. La désinstallation ou l'effacement du
stockage supprime les sessions locales : exportez ce que vous souhaitez garder.
Dans un navigateur, l'effacement des données du site a le même effet ; les
sessions appartiennent à ce navigateur et à cette adresse.

<a id="map"></a>

## 🗺️ Map

Map donne davantage de place à la position transmise sélectionnée.

<table>
<tr>
<td width="60%" valign="top"><a href="images/map-guide.png"><img src="images/map-guide.png" alt="Écran Map avec six commandes numérotées" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>En-tête de position.</strong> Affiche les coordonnées décimales et identifie le message utilisé pour la carte. Vérifiez-le lorsque vous parcourez les trames.</li>
<li><strong>Carte et repère.</strong> Le repère rouge correspond à la position encodée par la balise, pas au GPS de la tablette. Faites glisser pour déplacer et pincez pour zoomer.</li>
<li><strong>Boutons de zoom.</strong> Utilisez + et - si vous les préférez au pincement.</li>
<li><strong>Google Maps.</strong> Ouvre les coordonnées transmises via un lien Google Maps.</li>
<li><strong>Waze.</strong> Ouvre un lien Waze vers ces coordonnées.</li>
<li><strong>Geo.</strong> Ouvre une URI standard geo:latitude,longitude dans une application compatible installée. Android peut demander quelle application utiliser.</li>
</ol>
</td>
</tr>
</table>

Si la trame sélectionnée n'a pas de position, l'application peut conserver la
dernière position d'une autre trame. Sans position décodée, elle affiche
**No decoded beacon position**. La carte utilise des tuiles OpenStreetMap et
nécessite Internet pour les charger.

<a id="copy-or-share-a-map-link"></a>

### 🔗 Copier ou partager un lien de carte

Effectuez un appui long sur **l'un quelconque** des trois boutons de navigation
au lieu d'un appui court. Le même menu d'actions s'ouvre pour l'URL de ce bouton.
Le QR à droite de Copy URL et Share URL contient exactement ce lien, prêt à être
scanné par un autre appareil. Les QR sont générés localement sans Internet.

<table>
<tr>
<td width="60%" valign="top"><a href="images/map-actions-guide.png"><img src="images/map-actions-guide.png" alt="Menu Geo après appui long, avec Copy URL, Share URL, code QR et quatre commandes numérotées" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Copy URL.</strong> Copie le lien de navigation sélectionné dans le presse-papiers.</li>
<li><strong>Share URL.</strong> Ouvre le partage Android pour ce lien.</li>
<li><strong>Fermer.</strong> Ferme le menu sans ouvrir ni partager le lien.</li>
<li><strong>Scanner le lien.</strong> Le QR contient la même URL que Copy URL et Share URL. Scannez-le avec un autre appareil pour récupérer ou ouvrir le lien. Cela fonctionne aussi avec Google Maps et Waze.</li>
</ol>
</td>
</tr>
</table>

Par exemple, le QR Geo de la capture contient `geo:43.603333,1.457778`. La
disponibilité des liens dépend des applications installées. L'ouverture d'un
lien Web scanné peut toujours nécessiter Internet.

<a id="detail"></a>

## 🔎 Detail

Detail ouvre la trame sélectionnée dans un décodeur COSPAS-SARSAT **externe**,
distinct des champs décodés localement dans Frames.

<table>
<tr>
<td width="60%" valign="top"><a href="images/detail-guide.png"><img src="images/detail-guide.png" alt="Onglet Detail avec trois zones numérotées pour le décodeur externe et le partage" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Page du décodeur externe.</strong> Reçoit les données hexadécimales corrigées de la trame et affiche leur interprétation. Faites défiler la page pour en lire davantage. Son apparence et sa disponibilité dépendent du service externe.</li>
<li><strong>Open in browser.</strong> Ouvre l'URL du message dans le navigateur de l'appareil.</li>
<li><strong>Share.</strong> Propose Copy Data, Copy URL, Share Data et Share URL. Data désigne la trame hexadécimale corrigée ; URL, son lien vers le décodeur externe. Un QR généré localement à droite des boutons contient cette même URL, prête à être scannée.</li>
</ol>
</td>
</tr>
</table>

**Confidentialité et connexion :** ouvrir cet onglet envoie les données
hexadécimales corrigées du message sélectionné à `decoder2.herokuapp.com`.
Internet est nécessaire. Restez dans Frames pour examiner les informations
décodées localement sans utiliser ce service.

Sélectionnez une autre trame avec les flèches inférieures ou dans Frames pour
changer de message. L'échec de chargement d'un site externe ne signifie pas que
le décodage local a échoué.

<a id="signal"></a>

## 📈 Signal

Signal est la vue technique du message sélectionné, utile pour vérifier
modulation, synchronisation ou bits suspects.

<table>
<tr>
<td width="60%" valign="top"><a href="images/signal-sgb-guide.png"><img src="images/signal-sgb-guide.png" alt="Onglet Signal montrant une trace SGB et cinq zones numérotées" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Résumé du message sélectionné.</strong> Génération, source, heure de réception, données hexadécimales, fréquence, temps source, décalage fréquentiel et état BCH.</li>
<li><strong>Zoom.</strong> Utilisez - / + ou pincez une trace pour zoomer. La vue initiale commence au début de la trame.</li>
<li><strong>I/Q SGB récupéré.</strong> I est vert et Q rouge. Les deux composantes partagent la même fenêtre temporelle horizontale. Ce graphe est propre à SGB.</li>
<li><strong>Bits, données hexadécimales et échelle de temps.</strong> Avec un zoom suffisant, examinez les bits bruts et leur regroupement hexadécimal. Faites glisser horizontalement pour parcourir le message. Le jaune indique les bits corrigés, y compris les différences d'en-tête FGB acceptées. Seuls les bits de contrôle BCH ont un fond vert pour OK ou rouge pour FAIL ; un BCH corrigé n'a pas de fond, mais ses bits corrigés restent jaunes. Les autres bits ne sont pas colorés.</li>
<li><strong>Phase récupérée / erreur PLL.</strong> Affiche la phase suivie. Pour FGB, c'est la trace principale, avec les bits dessous ; pour SGB, elle se trouve sous le graphe I/Q.</li>
</ol>
</td>
</tr>
</table>

Faites défiler vers le bas si un graphe dépasse de l'écran. Les graphes SGB
restent alignés pendant le zoom et le déplacement. Un message sans données de
trace conservées peut afficher son résumé sans graphe.

### Exemple de bits corrigés

<table>
<tr>
<td width="60%" valign="top"><a href="images/signal-corrected-bits.png"><img src="images/signal-corrected-bits.png" alt="Vue Signal d'une trame FGB avec deux bits jaunes corrigés, BCH-1 corrigé de deux bits et une différence d'en-tête" width="100%"></a></td>
<td valign="top">
<ul>
<li><strong>Bits jaunes.</strong> Les deux bits bruts surlignés ont été modifiés par BCH-1, comme l'indique le badge <strong>BCH1 corrected 2 bits</strong>.</li>
<li><strong>Correction d'en-tête.</strong> <strong>HEADER 1 bit mismatch</strong> indique une erreur d'en-tête acceptée. Son bit est aussi jaune lorsqu'il est visible ; déplacez la vue vers la gauche pour revenir à l'en-tête, hors de cette capture.</li>
<li><strong>Bits de contrôle BCH uniquement.</strong> Les codes de contrôle BCH non corrigés sont verts pour OK ou rouges pour FAIL. BCH-1 ayant nécessité des corrections ici, sa région de contrôle n'a pas de fond, sauf les éventuels bits corrigés individuellement qui restent jaunes.</li>
<li><strong>Autres bits.</strong> Les bits de données inchangés et non protégés conservent leur apparence habituelle. Les couleurs ne modifient pas les mots hexadécimaux bruts ou corrigés conservés.</li>
</ul>
</td>
</tr>
</table>

<a id="receiver"></a>

## 📻 Receiver

Receiver contrôle l'accord, les générations et modes ainsi que l'affichage du
spectre. Les commandes principales tiennent à côté du spectre ; faites défiler
la page pour les diagnostics.

<table>
<tr>
<td width="60%" valign="top"><a href="images/receiver-guide.png"><img src="images/receiver-guide.png" alt="Écran Receiver avec neuf groupes numérotés, FFT Auto près de WF Auto et indicateurs CLP" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Spectre et waterfall.</strong> Surveillez la bande tout en réglant l'affichage. Ces commandes affectent la présentation, pas la capacité de correction BCH.</li>
<li><strong>Fréquence centrale.</strong> Touchez le champ MHz ou utilisez le crayon pour lui donner le focus. Saisissez une valeur de 100 à 999 MHz et terminez l'édition pour l'appliquer. Un changement en direct redémarre proprement l'acquisition ; les trames enregistrées gardent leur fréquence d'origine.</li>
<li><strong>Décodeurs.</strong> Activez FGB et/ou SGB, puis leurs options Normal/Self Test. SGB dispose de choix Normal PRN/Self Test PRN séparés. Les modes sont grisés si leur génération est désactivée. Décocher les deux modes désactive aussi la détection de cette génération.</li>
<li><strong>FFT Average.</strong> Ajuste le moyennage du spectre. L'attaque des pics et leur lente décroissance ne sont qu'un comportement d'affichage, pas des salves supplémentaires.</li>
<li><strong>FFT Auto / WF Auto.</strong> Commandes indépendantes activées par défaut. FFT Auto règle la plage FFT et masque ses boutons + / - manuels. WF Auto estime le bruit de fond et ajuste le contraste du waterfall ; Base et Range sont alors indisponibles.</li>
<li><strong>WF Base.</strong> Réglage manuel du niveau de fond. L'augmenter assombrit le fond.</li>
<li><strong>WF Range.</strong> Réglage manuel du contraste. L'augmenter réduit le contraste.</li>
<li><strong>WF Speed.</strong> Règle le défilement de 0,25x à 4x. WF Duration indique l'historique visible correspondant : 28 à 1,75 seconde, avec 7 secondes à la vitesse par défaut 1x.</li>
<li><strong>Default Settings.</strong> Demande confirmation avant de réinitialiser fréquence, générations, modes et affichage. Ne réinitialise pas les réglages avancés RTL-SDR séparés.</li>
</ol>
</td>
</tr>
</table>

Les paramètres du décodeur sont verrouillés pendant une session. Lors de la
lecture avec un profil validé, la configuration affichée provient de ce profil.
Les deux générations peuvent être désactivées si seuls le spectre et le
waterfall vous intéressent.

### 🩺 Diagnostics du récepteur

Faites défiler Receiver vers le haut pour voir les panneaux d'état et d'acquisition.

<table>
<tr>
<td width="60%" valign="top"><a href="images/receiver-metrics-guide.png"><img src="images/receiver-metrics-guide.png" alt="Diagnostics du récepteur avec quatre groupes numérotés et FFT Auto visible au-dessus" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Mesures de session.</strong> État, source, débit I/Q, nombre d'échantillons traités, temps source et nombre de trames résument la session active ou la plus récente.</li>
<li><strong>Acquisition FGB.</strong> Niveau maximal/moyen, nombre de candidats et votes de synchronisation aident à distinguer détection et décodage réussi.</li>
<li><strong>Acquisition SGB.</strong> Niveau maximal de détection, nombre de candidats et rejets qualité/BCH indiquent où les candidats sont rejetés.</li>
<li><strong>Étage RF.</strong> Préréglage de gain actif, échantillons I écrêtés, puissance Full BW estimée et calibration facilitent le diagnostic. Le gain actif peut différer du gain initial si l'AGC est activé.</li>
</ol>
</td>
</tr>
</table>

Les compteurs décrivent la session, pas le nombre de messages de détresse valides.
Des échantillons écrêtés peuvent indiquer un niveau d'entrée excessif. Full BW
est une estimation de puissance intégrée sur la bande du récepteur en mode RTL,
pas la hauteur d'un pic spectral. Les niveaux WAV sont relatifs et ne fournissent
pas cette mesure de puissance RF.

<a id="player"></a>

## ⏯️ Player

Player relit les captures à leur rythme d'origine ou plus vite. En réception
RTL-SDR directe, le même écran propose les commandes d'enregistrement.

### ▶️ Lire un WAV

<table>
<tr>
<td width="60%" valign="top"><a href="images/player-guide.png"><img src="images/player-guide.png" alt="Écran Player avec huit commandes numérotées et indicateurs CLP FGB/SGB" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Capture WAV.</strong> Sélectionnez un fichier fourni. Arrêtez la session active avant de changer de source.</li>
<li><strong>OPEN WAV.</strong> Sur Android, choisissez un fichier compatible dans le sélecteur système. Un enregistrement réalisé par l'application conserve sa fréquence centrale pour la lecture.</li>
<li><strong>Validated capture profile.</strong> Utilise les paramètres testés de décodage, suppression du décalage DC et preroll pour une capture connue, sans écraser les réglages radio en direct. Sans profil, utilisez le mode manuel.</li>
<li><strong>Suppression explicite du DC.</strong> Retire le décalage moyen I/Q avant décodage. Modifiable en mode manuel ; sinon, le profil validé la détermine.</li>
<li><strong>Noise preroll.</strong> Prépare l'état du décodeur avant traitement de la capture. Le moteur répète une portion initiale du WAV ; les temps des trames excluent ce préfixe. Un profil détermine la valeur configurée lorsqu'il est activé. Pendant la lecture, le champ décompte les millisecondes de preroll restantes à partir des échantillons traités, puis reste à zéro. La valeur configurée revient à l'arrêt.</li>
<li><strong>PLAY / STOP.</strong> PLAY lance la lecture à vitesse normale et devient PREROLL pendant le traitement du préfixe, puis PLAYING au début de la capture. Appuyez à nouveau pendant la lecture pour passer par <strong>×2, ×4, ×6, MAX</strong>, puis revenir à la vitesse normale. Les modes accélérés affichent une double flèche et la vitesse sur le bouton et dans l'en-tête. STOP conserve position et vitesse pour le prochain PLAY ; appuyez encore sur STOP à l'arrêt pour revenir au début et à la vitesse normale. Charger une autre capture réinitialise aussi la vitesse. En fin de fichier, PLAY repart du début avec le preroll configuré.</li>
<li><strong>Résumé du profil actif.</strong> Indique les générations et les paramètres FGB pertinents du profil choisi. Le mode manuel utilise les réglages de décodeur de Settings.</li>
<li><strong>Barre de progression.</strong> Faites glisser le curseur pour changer de position, à l'arrêt ou en lecture. Un déplacement pendant la lecture redémarre le décodeur à la position choisie.</li>
</ol>
</td>
</tr>
</table>

L'horodatage prévisualise la position pendant le déplacement ; la lecture continue
jusqu'au relâchement. Reprendre ailleurs qu'à zéro ou se déplacer ignore le noise
preroll. Repartir de zéro utilise le preroll configuré. Les changements de vitesse
ne redémarrent pas le décodeur et ne sautent aucun échantillon I/Q. Les horodatages
des trames restent relatifs à la source. Décodeur, FFT et waterfall restent actifs.
La FFT et le waterfall conservent dix lignes par seconde de capture à toute vitesse :
le waterfall défile plus vite sans réduire sa densité ni sa durée en temps source.
À ×2, ×4 et ×6, les mises à jour FFT atteignent respectivement 20, 40 et 60 Hz
si la capacité de traitement le permet. Indicateurs et mesures d'acquisition
restent limités à dix mises à jour par seconde réelle ; l'audio FM est coupé en
mode accéléré. MAX supprime la limitation temps réel ; la vitesse dépend de la
capacité de l'appareil.

Les fichiers acceptés contiennent de l'**I/Q stéréo**, pas de l'audio microphone
ordinaire : WAV PCM 8 bits, PCM 16 bits ou flottant 32 bits. La lecture utilise
des blocs de taille limitée, y compris près de la limite de 4 Gio. Android ouvre
directement le fichier sans copie dans le cache de l'application. La suppression
explicite du DC effectue au premier passage une préparation à mémoire bornée ;
une grande capture peut donc prendre plus de temps à préparer. La moyenne exacte
du dernier fichier préparé inchangé est conservée en cache tant que le processus
natif reste actif ; reprises et déplacements la réutilisent. Modifier ce fichier
ou en préparer un autre nécessite un nouveau passage. Une salve déjà commencée
à la position choisie peut ne pas être décodée ; placez-vous plus tôt pour
inclure son préambule.

L'afficheur cyan compact à matrice de points sous PLAY/STOP indique le temps source
en **HH:MM:SS.mmm**, hors noise preroll. Pendant l'enregistrement, il compte les
échantillons I/Q écrits dans le WAV à partir de zéro lors de l'appui sur RECORD.
Pendant le preroll, il décompte avec un signe moins et des chiffres jaune pâle,
puis passe au temps source cyan à zéro. La barre de progression affiche le temps
courant à gauche et la durée de capture à droite au format **mm:ss**, le nombre
total de minutes continuant au-delà d'une heure. Une durée inconnue, notamment
pendant l'enregistrement en direct, est affichée **--:--**.

![Lecture d'un WAV fourni avec spectre, historique défilant, état PLAYING et progression](images/playback.gif)

Vous pouvez passer à Detection, Frames, Map, Detail ou Signal pendant la lecture.
Les messages reçus restent dans l'historique après la fin.

### ⏺️ Enregistrer l'I/Q en direct

<table>
<tr>
<td width="60%" valign="top"><a href="images/player-record-guide.png"><img src="images/player-record-guide.png" alt="Player pendant la réception RTL-SDR avec indicateurs CLP et trois commandes d'enregistrement numérotées" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>RECORD.</strong> Disponible pendant la réception RTL-SDR sur les appareils Android compatibles. Démarre la sauvegarde I/Q ; le bouton devient RECORDING et la barre inférieure devient rouge avec une animation continue.</li>
<li><strong>STOP.</strong> Pendant l'enregistrement, le premier appui finalise le WAV sans arrêter la réception. Une fois l'enregistrement arrêté, STOP met fin à la réception.</li>
<li><strong>Informations d'enregistrement.</strong> Affiche la destination, la capture en cours ou le dernier fichier sauvegardé. La sélection de source et les commandes de lecture restent indisponibles en réception directe.</li>
</ol>
</td>
</tr>
</table>

- L'enregistrement nécessite **Android 10 ou ultérieur** et écrit de l'I/Q
  stéréo **PCM 16 bits** à **921600 échantillons complexes/s**.
- Les fichiers sont placés dans **Download/SarsatSDR**, sous le nom
  `capture-DD-MM-YYYY_HH-mm-ss.wav`.
- Arrêter le récepteur, changer de fréquence ou reconnecter finalise aussi
  l'enregistrement en cours. Utilisez ensuite **OPEN WAV** pour le relire.
- La taille RIFF/WAV est limitée à **4 Gio**, soit environ **19 minutes**. À cette
  limite, le WAV est automatiquement finalisé et sauvegardé ; **la réception
  continue**. Un nouvel enregistrement peut commencer sans redémarrer la
  réception. Gardez suffisamment d'espace libre. Une erreur d'écriture est
  signalée et une capture incomplète n'est pas publiée comme enregistrement réussi.
- L'enregistrement I/Q natif n'est pas disponible dans l'interface Windows
  du navigateur.

<a id="settings"></a>

## ⚙️ Settings

Faites défiler verticalement pour atteindre les trois groupes principaux :
**Filtering**, **Audio** et **RTL-SDR**. Chacun possède sa propre action de
réinitialisation avec confirmation. Les réglages sont sauvegardés localement et
restaurés au prochain lancement, sauf la sélection du périphérique USB.
Lors de la saisie d'un nombre, l'application maintient le champ au-dessus du
clavier à l'écran.

### ℹ️ Version

La ligne **Version** en haut de Settings, avant Filtering, indique la version
installée. Mentionnez-la pour signaler un problème ou comparer des versions.
À droite, le bouton **point d'interrogation cerclé** ouvre About SarsatSDR, avec
les crédits, les liens vers ce guide et la licence complète, ainsi que les
clauses de garantie et de responsabilité. **Support the project**, représenté
par une tasse de café, ouvre la page PayPal de F4JRX dans le navigateur ; le
soutien est facultatif et l'application est gratuite.

![Ligne Version au début de Settings](images/settings-version.png)

### 🔊 Filtrage et audio

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-audio-guide.png"><img src="images/settings-audio-guide.png" alt="Réglages Filtering et Audio avec huit groupes numérotés, six filtres, un badge PRE ambre et trois cases de notification" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Filter invalid frames.</strong> Masque les trames présentant un échec BCH, un dépassement de limite de correction applicable ou un pays inconnu (UNK). Les messages restent disponibles lorsque le filtre est désactivé et sont exportés. Par ailleurs, le décodeur FGB rejette les résultats BCH invalides ou hors limite sans préambule stable non modulé, ou situés à moins de 750 ms et 6 kHz d'un résultat FGB valide. Ces résultats ne sont pas enregistrés ; les autres résultats FGB invalides peuvent être retardés jusqu'à deux secondes pendant la vérification des trames valides voisines.</li>
<li><strong>Filter system frames.</strong> Masque les messages FGB ORB et SGB SYSTM lorsque cette option est activée.</li>
<li><strong>Valeurs par défaut du filtrage.</strong> Rétablit les deux filtres d'affichage et les six filtres fréquentiels FGB après confirmation. Arrêtez d'abord l'acquisition.</li>
<li><strong>Démodulation FM FGB.</strong> Active l'audio au prochain démarrage d'acquisition ou de lecture. Son volume indépendant est de 50 % par défaut. Entendre la FM ne prouve pas une synchronisation ou un décodage BCH réussi.</li>
<li><strong>Notifications.</strong> Les cases indépendantes <strong>Valid frames</strong>, <strong>Invalid frames</strong>, <strong>Filtered frames</strong> et <strong>Error message</strong>, cochées par défaut, sélectionnent les sons. Les pays inconnus (UNK) sont considérés comme invalides. Le filtrage prime sur l'état valide/invalide ; désactiver son son ne joue pas une autre catégorie. Notification volume contrôle aussi les sons d'erreur et les bips du compte à rebours.</li>
<li><strong>Valeurs audio par défaut.</strong> Réinitialise ensemble les préférences FM, notifications et compte à rebours après confirmation, sans modifier les filtres ni les réglages RF.</li>
<li><strong>Filtres fréquentiels FGB.</strong> Active ou désactive chaque bande. Le badge ambre <strong>PRE</strong>, semblable aux badges BCH corrigés, indique le mode pré-décodeur même si la bande n'est pas cochée.</li>
<li><strong>Modifier les filtres fréquentiels.</strong> Le crayon aligné à droite ouvre l'éditeur des six bandes ci-dessous. Arrêtez l'acquisition avant de modifier leurs paramètres.</li>
</ol>
</td>
</tr>
</table>

Le filtre de trames invalides est **activé par défaut** ; celui des trames
système est **désactivé par défaut**. Les captures montrent les deux désactivés
pour afficher le trafic système/test et les trames invalides. Ces filtres
affectent l'affichage, pas l'acquisition RF. L'audio FM FGB est coupé pendant
les deux premières secondes de réception directe, le temps que l'étage RF se
stabilise.

#### 🎛️ Éditeur des filtres fréquentiels FGB

Utilisez le bouton **crayon** pour configurer les six bandes. Les cases
fréquentielles extérieures activent le filtrage ; les cases **PRE** de la fenêtre
choisissent où il s'effectue. Un badge ambre seul ne signifie pas que le filtre
est activé.

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-frequency-filters-guide.png"><img src="images/settings-frequency-filters-guide.png" alt="Éditeur des six filtres fréquentiels FGB avec fréquences, déviations, cases PRE et commandes Default Settings, Cancel et Save" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Fréquences centrales.</strong> Saisissez chaque fréquence absolue en MHz. La valeur enregistrée reste relative au centre d'acquisition.</li>
<li><strong>Déviation.</strong> Saisissez la demi-largeur en kHz : 1 signifie le centre plus ou moins 1 kHz, limites incluses.</li>
<li><strong>Cases PRE.</strong> Chacune utilise le même badge ambre que la ligne Filtering. Cochée : exclusion des candidats avant le décodeur ; décochée : filtrage dans l'application après décodage. Seule la bande 6 utilise PRE par défaut.</li>
<li><strong>Default Settings.</strong> Rétablit les six centres, déviations et choix PRE modifiables par rapport au centre d'acquisition courant. Ne change pas les cases fréquentielles extérieures et n'applique rien avant Save.</li>
<li><strong>Save.</strong> Valide et enregistre les changements. Cancel ou le bouton de fermeture abandonne les modifications, y compris une réinitialisation en attente.</li>
</ol>
</td>
</tr>
</table>

Bandes par défaut pour un centre d'acquisition de **406.050 MHz** :

| Fréquence avec un centre à 406.050 MHz | Déviation | Activée | Pré-décodeur |
|---|---|---|---|
| 406.022 MHz | +/-1 kHz | Non | Non |
| 406.031 MHz | +/-1 kHz | Non | Non |
| 406.034 MHz | +/-1 kHz | Non | Non |
| 406.049 MHz | +/-1 kHz | Non | Non |
| 406.052 MHz | +/-1 kHz | Non | Non |
| 406.061 MHz | +/-2 kHz | Oui | Oui |

Les limites des bandes sont incluses. Ces filtres ne concernent que FGB, pas SGB.
Les décalages sont stockés relativement au centre d'acquisition, tandis que les
libellés affichent les fréquences absolues. Passer de 406.050 à 406.200 MHz
déplace donc le premier filtre de 406.022 à 406.172 MHz, et les autres du même
décalage de +150 kHz.

Sans **pré-décodeur**, les filtres fréquentiels masquent les trames décodées
comme les filtres invalide/système : elles restent disponibles et exportées.
Avec **pré-décodeur**, les bandes actives sont exclues de la sélection des
candidats FGB avant attribution d'un emplacement de détection ; les signaux
exclus ne produisent ni trame décodée, ni notification, ni entrée d'historique.
Arrêtez l'acquisition avant de modifier les bandes ou les cases pré-décodeur ;
les cases de filtrage côté application restent modifiables en réception.

Les valeurs par défaut aident à supprimer le trafic système qui peut perturber
la recherche de balises près des LUT COSPAS/SARSAT. À certaines heures, des
salves autour de **406.061 MHz** peuvent transmettre une trame par seconde.
Filtrer cette bande en **pré-décodeur** évite la saturation des détecteurs de
candidats, plutôt que de seulement masquer les trames.

### ⏱️ Compte à rebours

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-countdown-guide.png"><img src="images/settings-countdown-guide.png" alt="Réglages du compte à rebours et début des réglages RTL-SDR avec trois groupes numérotés" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Compte à rebours.</strong> Activez le compte à rebours FGB, réglez sa durée en secondes et choisissez les bips finaux et le rechargement automatique. <strong>Orbito countdown</strong>, à droite du rechargement, permet aux trames FGB orbitographiques non filtrées de le relancer. <strong>Invalid frames countdown</strong> l'autorise pour les trames FGB invalides non filtrées : échecs BCH, dépassements des limites applicables ou pays UNK. Les deux options sont désactivées par défaut. Les trames filtrées ne le déclenchent jamais.</li>
<li><strong>Valeurs RTL-SDR par défaut.</strong> Cette réinitialisation distincte restaure gain USB, AGC, calibration et paramètres avancés FGB/SGB après confirmation. Ce n'est pas la réinitialisation Audio.</li>
<li><strong>Configuration d'acquisition fixe.</strong> La réception RTL-SDR utilise 921600 échantillons complexes/s et le Bias-T désactivé. Faites défiler pour les paramètres USB et décodeur.</li>
</ol>
</td>
</tr>
</table>

La durée accepte **1 à 3600 secondes**, avec **50** par défaut. Le compte à
rebours et ses bips sont activés par défaut ; le rechargement automatique,
**Orbito countdown** et **Invalid frames countdown** sont désactivés. Les
trames orbitographiques et invalides ne déclenchent le compte à rebours que si
leurs options respectives sont activées et que la trame n'est pas filtrée ;
aucune trame filtrée ne le démarre. Consultez le
[fonctionnement du chronomètre](#understand-the-fgb-timer) pour le comptage
croissant et la remise à zéro par appui long.

### 🔌 RTL-SDR : USB et gain

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-usb-guide.png"><img src="images/settings-usb-guide.png" alt="Réglages USB avec six commandes numérotées" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Périphérique USB.</strong> Sélectionnez un récepteur détecté par identifiant USB, bus et adresse. La liste est aussi actualisée lors des connexions et déconnexions Android.</li>
<li><strong>REFRESH USB.</strong> Actualise la liste. Si le récepteur est absent, vérifiez la connexion OTG et l'autorisation Android.</li>
<li><strong>Gain initial.</strong> Sélectionne un préréglage de 0 à 11, 8 par défaut. C'est un indice de préréglage, pas un gain en dB.</li>
<li><strong>Front-End AGC.</strong> Active le contrôle automatique du gain d'entrée. Le récepteur peut alors s'écarter du préréglage initial. Activé par défaut.</li>
<li><strong>RTL calibration.</strong> Ajoute une correction d'affichage en dB, 0 par défaut. Affecte le spectre, les niveaux des candidats et Full BW, pas la sensibilité du décodeur ni les échantillons d'entrée.</li>
<li><strong>Valeurs RTL-SDR par défaut.</strong> Réinitialise gain, AGC, calibration et réglages avancés du décodeur. Arrêtez l'acquisition avant de modifier matériel et décodeur.</li>
</ol>
</td>
</tr>
</table>

Pour calibrer l'affichage RF, utilisez une source connue et saisissez son niveau
connu moins le niveau affiché. Sans mesure de référence, considérez les valeurs
en dBm comme des estimations. Augmenter la calibration n'améliore pas le signal.

### 📡 RTL-SDR : FGB

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-fgb-guide.png"><img src="images/settings-fgb-guide.png" alt="Paramètres FGB avancés avec quatre groupes numérotés" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Détection et durée de vie des candidats (première ligne).</strong> OverPeak règle le seuil du pic au-dessus de la moyenne ; Detection Average contrôle le moyennage de détection ; RunTime est la durée de traitement d'un candidat en millisecondes.</li>
<li><strong>Suivi PLL (deuxième ligne).</strong> Alpha et Beta contrôlent le suivi de phase/fréquence pendant l'acquisition initiale. Zeta contrôle ensuite le suivi de phase.</li>
<li><strong>Corrections maximales.</strong> Les limites BCH-1 et BCH-2 contrôlent les corrections acceptées ; le réglage d'en-tête détermine les différences tolérées. Ils n'augmentent pas la capacité mathématique de correction du code BCH.</li>
<li><strong>Max candidates.</strong> Limite les candidats FGB simultanés de 1 à 20, 10 par défaut. S'applique à la réception et à la lecture, y compris aux profils validés. Le vu-mètre FGB adapte ses dix LED à cette limite : pour un maximum de 5, 1 candidat allume 2 LED, 2 en allument 4 et 5 allument les 10. Les fractions de LED sont arrondies au supérieur ; le vu-mètre SGB ne change pas. Réduire la limite laisse moins d'emplacements dans une bande chargée. Lorsque les candidats entrants rempliraient le budget, le moteur privilégie les porteuses étroites résolues et limite les essais ambigus sur chaque lobe spectral large, pour mieux résister aux salves urbaines à large bande et aux signaux SGB forts. Ces essais exploratoires privilégient les canaux FGB nominaux de 406.022 à 406.076 MHz lorsque la référence RF est connue, sans exclure strictement les signaux hors canal ni interrompre les décodages actifs. L'acquisition hors congestion conserve sa sensibilité. Cela ne prévient pas toutes les surcharges et ne récupère pas les signaux perdus par écrêtage RF.</li>
</ol>
</td>
</tr>
</table>

| Paramètre FGB | Valeur par défaut |
|---|---|
| OverPeak | 15 dB |
| PLL Alpha / Beta / Zeta | 0.1 / 0.01 / 0.01 |
| Detection Average | 0.045 |
| RunTime | 550 ms |
| Corrections maximales BCH-1 / BCH-2 / en-tête | 3 / 2 / 2 |
| Max candidates | 10 |

Ce sont des réglages avancés. Commencez par les valeurs par défaut et comparez
la même capture lorsque vous testez une modification. Autoriser davantage
d'erreurs ne remplace pas un signal propre.

Les candidats FGB forts qui échouent à la synchronisation normale ou au BCH
peuvent utiliser une nouvelle tentative différentielle Manchester bornée, suivie
si nécessaire d'un recalage temporel de l'en-tête complet et d'une estimation
locale cohérente de la porteuse à partir des symboles Manchester proches. Cela
tolère certains défauts de suivi PLL et évanouissements sans modifier les valeurs
PLL par défaut, filtres PRE, budget de candidats ou limites de correction. Les
décodages normaux réussis restent inchangés ; le graphe de phase montre toujours
l'erreur PLL d'origine.
Exception : les candidats forts nécessitant les trois corrections BCH-1 sont
vérifiés à la recherche d'un mot Manchester exact confirmé à deux instants proches.
Cela peut remplacer une mauvaise correction BCH sans réduire la limite configurée
ni utiliser une charge utile connue. Sans confirmation exacte, le résultat
normal est conservé.

### 🛰️ RTL-SDR : SGB

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-sgb-guide.png"><img src="images/settings-sgb-guide.png" alt="Paramètres SGB avancés avec sept groupes numérotés" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Détection et réglages PLL initiaux.</strong> Detection règle le seuil d'acquisition. PLL Alpha et Beta contrôlent le suivi de phase/fréquence.</li>
<li><strong>PLL TC, PLL FB et Search Depth.</strong> Ajustent le filtre, la rétroaction du suivi et la plage de décalage fréquentiel recherchée. Ce sont des paramètres du décodeur, pas du waterfall.</li>
<li><strong>SGB BCH max corrections.</strong> Nombre de corrections autorisées, 6 par défaut, correspondant à la capacité garantie du code BCH SGB de six erreurs de bits. Cette limite d'acceptation peut être abaissée.</li>
<li><strong>PRN alignment.</strong> Choisit l'alignement Early, Norm ou Late, Late par défaut. Il est distinct des cases Normal PRN/Self Test PRN de Receiver.</li>
<li><strong>SGB Quality Check.</strong> Active le contrôle qualité du candidat avant acceptation d'un décodage. Activé par défaut.</li>
<li><strong>Show invalid / over-limit SGB BCH.</strong> Permet aux échecs BCH ou résultats hors limite normalement rejetés d'atteindre l'interface pour examen. Filter invalid frames peut encore les masquer.</li>
<li><strong>Plage de recherche.</strong> Affiche la plage fréquentielle correspondant à Search Depth. La valeur par défaut 9 correspond à environ +/-1.200 kHz.</li>
</ol>
</td>
</tr>
</table>

| Paramètre SGB | Valeur par défaut |
|---|---|
| Detection | 35 |
| PLL Alpha / Beta | 0.83 / 3.81 |
| PLL TC / FB | 0.5 / 4 |
| Search Depth | 9 |
| SGB BCH max corrections | 6 |
| PRN alignment | Late |
| Quality Check | Activé |
| Show invalid / over-limit SGB BCH | Désactivé |

Les candidats SGB forts acceptés par le contrôle qualité mais en échec BCH peuvent
essayer trois passages PLL alternatifs. Si nécessaire, une reconstruction bornée
conjointe de polarité I/Q utilise la contrainte PLL mesurée, la force du signal
des symboles précédents et la parité BCH exacte ; **seules les trames sans
correction** sont acceptées. Les candidats forts rejetés par le contrôle qualité
ou toujours en échec BCH peuvent aussi être réessayés avec une boucle de fréquence
plus lente ; ces essais conservent le contrôle qualité configuré et exigent une
parité BCH exacte. Ni le contrôle qualité ni les limites BCH normales ne sont
assouplis. Un évanouissement sévère ou des glissements complexes peuvent toujours
empêcher le décodage. La salve étudiée à 459 s est désormais décodée sans
correction BCH ; les petites salves FGB vers 8 s et 35 s sont aussi couvertes par
des captures de régression fournies.

<a id="restoring-defaults"></a>

## ↩️ Rétablir les valeurs par défaut

Receiver, Filtering, Audio et RTL-SDR disposent de boutons distincts.
Vérifiez toujours le groupe indiqué dans la fenêtre avant de confirmer.

<table>
<tr>
<td width="60%" valign="top"><a href="images/restore-defaults-guide.png"><img src="images/restore-defaults-guide.png" alt="Confirmation de réinitialisation avec trois commandes numérotées" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Titre et fermeture.</strong> Identifie le groupe à réinitialiser. Fermer abandonne sans modifier les réglages.</li>
<li><strong>Cancel.</strong> Conserve les réglages actuels.</li>
<li><strong>Restore default settings.</strong> L'action rouge applique les valeurs par défaut au groupe indiqué. Elle n'efface pas les trames enregistrées ; l'effacement de l'historique a sa propre confirmation.</li>
</ol>
</td>
</tr>
</table>

<a id="troubleshooting"></a>

## 🩺 Dépannage

| Observation | Vérifications |
|---|---|
| Aucun récepteur dans la liste | Compatibilité USB hôte/OTG, câble, autorisation Android et REFRESH USB. Sous Windows, vérifiez le pilote WinUSB décrit dans le guide développeur. |
| Signal visible mais aucun message | Fréquence centrale, modes FGB/SGB activés, filtres d'affichage système/invalide, diagnostics de candidats et rejets. Une porteuse visible ne garantit pas une modulation décodable. |
| Audio FGB audible mais échec BCH | Audio et décodage ont des critères d'acceptation différents. Examinez qualité du signal, gain, écrêtage et résultats BCH/en-tête. |
| Nombreux échecs dans un lieu bruité | Vérifiez les échantillons écrêtés et le gain actif. Essayez un gain fixe inférieur avec Front-End AGC désactivé ; comparez la même capture I/Q avant de modifier les paramètres avancés. |
| Trace FFT écrêtée en haut | Activez FFT Auto dans Receiver, ou désactivez-le et utilisez le bouton + de la FFT pour relever la limite d'affichage jusqu'à -40 dB. Cela ne corrige pas l'écrêtage ADC et ne change pas le gain. |
| Débordement USB ou échec de verrouillage PLL du tuner uniquement via un hub | Comparez une connexion directe, un câble de données court et un hub USB 2.0 haut débit alimenté, sans autres périphériques. Alimentation du hub, câblage et compatibilité USB sont des causes possibles, pas un diagnostic confirmé. Modifier l'échelle FFT ne répare pas les I/Q perdus ; le verrouillage PLL du tuner est également sans rapport avec les paramètres PLL Alpha/Beta du décodeur. |
| File d'acquisition I/Q pleine ou erreur USB transitoire | L'application affiche et journalise l'erreur et tente de reprendre l'acquisition jusqu'à cinq fois, après 2, 4, 8, 8 et 8 secondes. Un démarrage réussi réinitialise ce budget et ferme le message de reprise. STOP annule la reprise. Une capture Android active reprend dans le même WAV sans remettre son temps à zéro ; un arrêt ou l'épuisement des tentatives sauvegarde la partie enregistrée. Les échantillons perdus ne peuvent pas être récupérés : aucun I/Q artificiel n'est inséré et la durée de capture exclut l'interruption. Les erreurs d'autorisation ou de stockage nécessitent une intervention, sans reprise automatique. |
| Exemple fourni sans trame visible | Utilisez son profil validé et vérifiez Filter system frames ; plusieurs exemples contiennent du trafic ORB ou SYSTM. |
| Message sans position sur la carte | Le message peut ne pas contenir de position exploitable. Vérifiez quelle trame a fourni les coordonnées actuellement affichées. |
| Detail vide ou erreur réseau | Le service externe nécessite Internet. Utilisez les champs décodés localement dans Frames en attendant. |
| Commandes de lecture désactivées | Arrêtez d'abord la réception ou lecture active. La suppression DC et le preroll sont contrôlés par le profil validé lorsqu'il est actif. |
| Aucun audio FM | Vérifiez FGB FM audio, son volume indépendant et la nécessité d'un nouveau démarrage. La coupure initiale en direct dure deux secondes ; l'audio nécessite aussi une porteuse FGB acquise adaptée. |
| Enregistrement indisponible ou interrompu | Utilisez l'application Android sur Android 10 ou ultérieur, démarrez la réception, vérifiez l'espace libre et la limite de 4 Gio. |

Pour le décodage en ligne de commande, l'API C, la compilation et les tests de
régression, consultez le [guide développeur](../DEVELOPER_README.md).
