# 📖 SarsatSDR application guide

[![Drapeau français](images/flag-fr.svg) Version française](README.fr.md)

Receive, inspect, map, and replay COSPAS-SARSAT 406 MHz beacon signals.
This guide covers the Android tablet interface, one screen at a time.
The Windows browser interface shares the same tabs; USB permissions, file
pickers, sharing, and recording differ where noted.

The screenshots were taken on a real Android tablet. They show test/system
traffic and bundled recordings, not confirmed distress events. Their settings
are examples, not necessarily the factory defaults. Yellow numbers identify
the controls described alongside each image. Click an image to open it at full
size. The GIFs are real screen captures; they have no sound.

[Project overview and installation](../README.md) |
[Developer guide and build instructions](../DEVELOPER_README.md)

## 🧭 Contents

- [First steps](#first-steps)
- [Detection and shared controls](#detection-and-shared-controls)
- [Frames](#frames)
- [Map](#map)
- [Detail](#detail)
- [Signal](#signal)
- [Receiver](#receiver)
- [Player](#player)
- [Settings](#settings)
- [Restoring defaults](#restoring-defaults)
- [Troubleshooting](#troubleshooting)

<a id="first-steps"></a>

## 🚀 First steps

### ▶️ Try the app without a receiver

1. Open **Player** and choose a bundled WAV capture.
2. Leave **Validated capture profile** checked.
3. Tap **PLAY**, then open **Detection** to watch messages arrive.
4. Select a message in **Frames** to inspect it in the other tabs.

The bundled recordings can be decoded offline. Map tiles and the external
decoder in Detail require Internet access.

### 📡 Start live reception

1. Connect a compatible RTL-SDR receiver and 406 MHz antenna through USB OTG.
2. Grant Android USB access when prompted.
3. In **Receiver**, check the center frequency and desired decoder modes.
   The default center is **406.050 MHz**, displaying 406.000 to 406.100 MHz.
4. Tap the green triangle in the top-right corner to start.
5. Tap the red square to stop when finished.

Use **Settings > RTL-SDR > USB** if more than one receiver is connected.
The selected connected device is detected afresh at startup; its USB address
is not a saved preference. Decoder and hardware controls are generally locked
during an active session. Display, filtering, and audio controls have their own
availability rules; a dimmed control is currently unavailable.

<a id="detection-and-shared-controls"></a>

## 📡 Detection and shared controls

Detection is the main monitoring dashboard. It keeps the signal, received
messages, selected frame, and map visible together.

<table>
<tr>
<td width="60%" valign="top"><a href="images/detection-guide.png"><img src="images/detection-guide.png" alt="Detection dashboard with nine numbered areas and a latched red FGB CLP indicator" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Connection and session status.</strong> ONLINE identifies the Android connection to the native service; it is not proof that a beacon is being received. RECEIVING means a session is running. STOPPED and RETRYING indicate an idle session or a receiver restart. Between these indicators and the spinner, a badge shows WAV playback speed and progress, with a single arrow at normal speed and a double arrow when accelerated; a red recording icon with a small moving bar identifies active I/Q recording on every tab.</li>
<li><strong>Acquisition indicator and timer.</strong> The cyan arc rotates while processing runs. With FGB countdown enabled, the number is either the remaining countdown or the elapsed count.</li>
<li><strong>Start/stop reception.</strong> The green triangle starts the RTL-SDR receiver; the red square stops the active session. An active recording is finalized when reception stops.</li>
<li><strong>Spectrum and detection indicators.</strong> Frequency runs horizontally; level runs vertically. Yellow FGB candidate markers show acquisition attempts, not confirmed decodes. The FGB/SGB meters report new detections. Their red <strong>CLP</strong> indicators latch independently: FGB when an extra eligible candidate cannot get a free decoder and its spectral peak stands at least 15 dB above the surrounding local power floor, SGB when more than ten candidate decoding windows overlap within one second (without limiting SGB decoding). Weak or diffuse rejected FGB candidates do not light CLP; their normal acquisition sensitivity is unchanged. New capacity events are ignored during the first three seconds of each acquisition while AGC settles, and are not replayed afterward. Reaching the FGB candidate limit alone does not light CLP. Each new capacity event restarts a two-minute hold; the indicator blinks rapidly during the final ten seconds, then turns off automatically. Long-press a CLP indicator to clear it immediately with the same confirmation beep as a countdown reset, at Notification volume. Indicators survive tab changes and new acquisitions while their timers run.</li>
<li><strong>Waterfall.</strong> The newest signal history appears at the top and moves down. Brighter colors indicate stronger levels relative to the selected display settings.</li>
<li><strong>Received frames.</strong> Tap a row to select it. The highlight identifies the active message. The list includes generation, type, mode, frequency, locator when available, and BCH status.</li>
<li><strong>Current frame.</strong> The compact summary includes beacon identification, mode, country, reported position, and error-correction status. When a position exists, the copy button opens the <a href="#copy-coordinates">coordinate copy/QR popup</a> with decimal, degrees/minutes/seconds, and locator formats.</li>
<li><strong>Map.</strong> Shows the selected message's position, or the most recent available position when the selection has none. Navigation buttons sit on its right edge.</li>
<li><strong>Bottom navigation.</strong> Switch tabs without stopping acquisition. Arrows beside Frames select the previous/next visible message; Frames (x/y) gives the selected position within the visible list.</li>
</ol>
</td>
</tr>
</table>

Each new unfiltered frame becomes the active selection. When filters hide some
messages, the frame-list heading can display visible/total counts.
Filtering does not delete stored messages.

<a id="copy-coordinates"></a>

### 📲 Copy coordinates or scan a QR code

Tap the **copy icon** beside the reported position in Detection's current-frame
summary. The popup lets you copy coordinates locally or transfer them to another
device by scanning the QR code.

<table>
<tr>
<td width="60%" valign="top"><a href="images/coordinates-actions-guide.png"><img src="images/coordinates-actions-guide.png" alt="Coordinate popup with three copy buttons, three aligned radio buttons grouped next to the QR code, decimal selected, and four numbered controls" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Copy a format.</strong> The three buttons copy decimal coordinates, degrees/minutes/seconds, or the Maidenhead locator, then close the popup. Each copies its own displayed text, independently of the QR selection.</li>
<li><strong>Choose the QR format.</strong> The radio buttons sit closer to the QR code, with extra space separating them from the copy buttons. Each stays aligned with its corresponding format. Selecting one updates only the QR code, without copying or closing the popup. Decimal is selected whenever the popup opens.</li>
<li><strong>Scan coordinates.</strong> The QR code contains the exact text of the selected format. Point another device's camera or QR reader at it to retrieve that text.</li>
<li><strong>Close.</strong> Dismisses the popup without copying coordinates.</li>
</ol>
</td>
</tr>
</table>

Coordinate QR codes contain text, not a navigation link. To transfer a link that
opens a map application, use the [map-link popup](#copy-or-share-a-map-link) below.
QR codes are generated locally, without Internet access.

### 🌊 Watch the waterfall

![Real-time reception with moving waterfall, fading FFT peaks, and new decoded messages](images/waterfall.gif)

The spectrum attacks quickly and lets peaks decay toward the noise floor over
about three seconds. Its initial vertical range is **-150 to -110 dB**.
**FFT Auto**, enabled by default beside **WF Auto** in Receiver, changes the upper
limit by one 10 dB step after more than three seconds with a majority of the
available spectrum above the range's midpoint. It lowers the limit after more
than three seconds when at least half the spectrum would remain at or below the
next smaller range's midpoint, avoiding oscillation between adjacent steps.
The limits remain **-110 to -40 dB**, with a fixed **-150 dB** floor.

Disable **FFT Auto** to show the stacked **+ / -** buttons at the FFT's upper-right
corner and adjust the scale manually. The scale is shared between Detection and
Receiver while the app remains open, and resets to its initial range on app restart.
The FFT Auto preference is saved. The horizontal grid becomes coarser as the range
increases, with at most eleven lines and a line at every numeric marker.
Every automatic or manual scale change also recalibrates WF Auto against the latest
noise estimate, without erasing waterfall history. Receiver gain and decoder
thresholds are unchanged. Peaks above the selected limit remain clipped.
Clipping at the top of this graph is **not** the same as saturation of the
receiver's analog-to-digital converter.

<a id="understand-the-fgb-timer"></a>

### ⏱️ Understand the FGB timer

![Close-up of the live acquisition indicator and FGB timer changing during reception](images/countdown.gif)

- With countdown enabled, each **valid, unfiltered, non-orbitographic FGB frame** restarts the timer.
  The default duration is **50 seconds**; SGB frames do not restart it.
- **Orbito countdown**, off by default, also allows unfiltered FGB ORB frames
  to restart it.
- **Invalid frames countdown**, off by default, also allows unfiltered FGB frames
  with failed BCH checks, applicable correction-limit failures, or an **UNK** country
  to restart it. Invalid ORB frames require both options.
  Filtered frames never trigger a countdown, regardless of either option.
- Before the first qualifying frame, the timer counts up. After the countdown
  expires, it counts up again unless **Auto reload countdown** is enabled.
  The elapsed counter wraps after 999.
- With **Countdown beep** enabled, low beeps sound at 5, 4, 3, and 2 seconds,
  followed by a higher beep at 1 second.
- Long-press the timer to reset it to zero in count-up mode, with a double beep.
  This does not change the auto-reload preference. The next qualifying FGB frame
  restarts the countdown.
- Turning off **FGB countdown** removes the numeric timer, not the rotating
  acquisition indicator.

Configure these options in [Settings](#settings). A countdown estimates a
repetition interval; it does not guarantee when another beacon burst will arrive.

<a id="frames"></a>

## 📋 Frames

Use Frames to browse the reception history and inspect a message in more detail.

<table>
<tr>
<td width="60%" valign="top"><a href="images/frames-guide.png"><img src="images/frames-guide.png" alt="Frames screen with eight numbered controls and information groups" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Frame table.</strong> Tap a row to select a message. The Country column shows the short country identifier and decoded code, such as FRA(228), with a centered blue map pin below when coordinates are available. Unknown countries (UNK) have a red badge here and in frame details. Scroll vertically for older messages and horizontally when columns extend beyond the pane.</li>
<li><strong>Clear frames.</strong> Opens a confirmation dialog. Confirming removes all frames in today's loaded session, including currently filtered messages. It is disabled for a historical session; other days remain untouched.</li>
<li><strong>Export JSON.</strong> Exports the loaded session's messages, including hidden ones. On Android, choose a destination folder in the system file picker; the browser downloads a JSON file. Cancelling leaves the session unchanged.</li>
<li><strong>Reception metadata.</strong> Identifies the generation, source, mode, frequency, reception timestamp, source-relative time, and frequency offset. It also shows applicable correction limits and header errors.</li>
<li><strong>BCH badges.</strong> Green means no corrections were required; amber indicates corrections; red indicates failure or a configured limit exceeded. FGB can have separate BCH-1 and BCH-2 badges.</li>
<li><strong>Raw and corrected data.</strong> The original hexadecimal word and the word after BCH processing are shown separately. Text can be selected for copying.</li>
<li><strong>Decoded information groups.</strong> Identification, location, status, emergency information, and generation-specific fields are grouped by section. Scroll this pane independently of the table.</li>
<li><strong>Saved sessions.</strong> Opens the daily session manager. Available only when no live reception or WAV playback is active.</li>
</ol>
</td>
</tr>
</table>

The main information to look for is the beacon ID, beacon type, country,
reported coordinates, and correction status. Not every frame contains a
position or every possible field. "Not available" is different from a valid
zero value.

Each daily session holds up to **200 frames**. Dates throughout the app use
**DD/MM/YYYY**, including saved sessions and confirmation dialogs. Reception
timestamps use local time, with milliseconds; source-relative times are available in the details. New messages select
automatically, and selecting a row updates Map, Detail, and Signal.

The Mode column uses a compact **Hn** badge when an FGB header has mismatched
bits, where **n** is their count. Column spacing adapts to the pane width without
shrinking the text. The Frames table omits Locator to leave more room; Detection
retains it. The Country column keeps its blue coordinate pin in both tables.
The full header-error description remains available in the frame details.

An FGB short or orbitography frame may legitimately have no BCH-2 badge.
A corrected frame is not automatically invalid. Conversely, a BCH failure
means its decoded fields should not be treated as reliable.
The decoder suppresses an invalid FGB ghost only when a simultaneous valid
neighbor and a coherent off-frequency carrier confirm it is a spurious lock.
A nearby valid frame alone never hides a genuinely centered invalid frame.

### 🗂️ Saved sessions

The **folder-clock** button beside Clear frames opens the session manager.
Stop live reception or WAV playback first: session management is unavailable
during an acquisition.

<table>
<tr>
<td width="60%" valign="top"><a href="images/session-manager-guide.png"><img src="images/session-manager-guide.png" alt="Saved sessions with four numbered information and action groups" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Date and frame count.</strong> Saved days are listed newest first, including messages hidden by display filters.</li>
<li><strong>Load.</strong> Opens this day's frames for browsing in Frames, Map, Detail, and Signal.</li>
<li><strong>Download.</strong> Exports this day's complete frame entries as a JSON file without changing the displayed session.</li>
<li><strong>Delete.</strong> Removes this day's internal history after confirmation. Cancel to leave it untouched.</li>
</ol>
</td>
</tr>
</table>

Sessions are saved automatically in the application's internal storage on
Android, or in this browser's local IndexedDB storage on Windows. The current
day is restored when the app opens. Both RTL-SDR reception and WAV playback
contribute to the same daily history, including frames hidden by display filters.
Complete decoded data and signal traces are retained.

- A session uses the device's **local calendar date when acquisition starts**.
  An acquisition continuing after midnight still belongs to its original day.
- Starting another acquisition on a different day loads or creates that day's
  session. Starting again on the same day appends to it, retaining its latest
  200 frames across stops and app restarts.
- A loaded historical day is identified by a small folder-clock icon and its
  date in the Frames header and beside FRAMES on Detection. Frame selection also updates Map, Detail, and Signal.
  Clear frames is disabled for historical days.
- Starting reception or playback automatically returns to today's session.
  Deleting the loaded session returns to today's history; deleting another
  session does not change the displayed frames.

Exports are named `sarsat-decodes-DD-MM-YYYY.json` and contain an array of complete
frame entries, with reception timestamps, source, center frequency, decoded data,
and traces. JSON timestamps retain machine-readable ISO 8601 format. Export does not remove frames. Uninstalling the app or clearing its
storage removes local sessions, so export anything you want to keep. In a browser,
clearing site data has the same effect; sessions belong to that browser and site
address.

<a id="map"></a>

## 🗺️ Map

Map gives the selected reported position more screen space.

<table>
<tr>
<td width="60%" valign="top"><a href="images/map-guide.png"><img src="images/map-guide.png" alt="Map screen with six numbered controls" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Position header.</strong> Shows decimal coordinates and identifies the message used for the map. Check this when browsing frames.</li>
<li><strong>Map and marker.</strong> The red marker is the position encoded by the beacon, not the tablet's GPS location. Drag to pan and pinch to zoom.</li>
<li><strong>Zoom buttons.</strong> Use + and - when you prefer buttons to pinch gestures.</li>
<li><strong>Google Maps.</strong> Opens the reported coordinates through a Google Maps link.</li>
<li><strong>Waze.</strong> Opens a Waze link for those coordinates.</li>
<li><strong>Geo.</strong> Opens a standard geo:latitude,longitude URI in a compatible installed application. Android may ask which application to use.</li>
</ol>
</td>
</tr>
</table>

If the selected frame has no position, the app may retain the most recent
position from another frame. If no decoded position exists, it displays
**No decoded beacon position**. The map uses OpenStreetMap tiles and needs
Internet access to load them.

<a id="copy-or-share-a-map-link"></a>

### 🔗 Copy or share a map link

Long-press **any** of the three navigation buttons instead of tapping it.
This opens the same action menu for that button's URL.
The QR code to the right of Copy URL and Share URL contains that exact link,
ready to scan on another device. QR codes are generated locally and need no Internet access.

<table>
<tr>
<td width="60%" valign="top"><a href="images/map-actions-guide.png"><img src="images/map-actions-guide.png" alt="Geo long-press popup with Copy URL and Share URL on the left, its QR code on the right, and four numbered controls" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Copy URL.</strong> Copies the selected navigation link to the clipboard.</li>
<li><strong>Share URL.</strong> Opens Android sharing for that link.</li>
<li><strong>Close.</strong> Dismisses the menu without opening or sharing the link.</li>
<li><strong>Scan the link.</strong> The QR code contains the same URL as Copy URL and Share URL. Scan it on another device to retrieve or open that navigation link. It also works for the Google Maps and Waze buttons.</li>
</ol>
</td>
</tr>
</table>

For example, the screenshot's Geo QR code contains `geo:43.603333,1.457778`.
Link availability depends on the installed applications. Opening a scanned web
link may still require Internet access.

<a id="detail"></a>

## 🔎 Detail

Detail opens the selected frame in an **external** COSPAS-SARSAT decoder.
It is separate from the built-in decoded fields in Frames.

<table>
<tr>
<td width="60%" valign="top"><a href="images/detail-guide.png"><img src="images/detail-guide.png" alt="Detail tab with three numbered areas for the external decoder and sharing" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>External decoder page.</strong> Receives the selected frame's corrected hexadecimal data and displays its interpretation. Scroll inside the page to read more. Its appearance and availability depend on the external service.</li>
<li><strong>Open in browser.</strong> Opens the same message URL in the device's browser.</li>
<li><strong>Share.</strong> Offers Copy Data, Copy URL, Share Data, and Share URL. Data means the corrected hexadecimal frame; URL means its external decoder link. A locally generated QR code to the right of the buttons contains that same URL, ready to scan on another device.</li>
</ol>
</td>
</tr>
</table>

**Privacy and connectivity:** opening this tab sends the selected message's
corrected hexadecimal data to `decoder2.herokuapp.com`. It requires Internet
access. Stay in Frames to inspect locally decoded information without using
that service.

Select another frame with the bottom arrows or in Frames to change the message.
An external website failing to load does not mean local decoding failed.

<a id="signal"></a>

## 📈 Signal

Signal is the engineering view for the selected message, useful when checking
modulation, synchronization, or suspect bits.

<table>
<tr>
<td width="60%" valign="top"><a href="images/signal-sgb-guide.png"><img src="images/signal-sgb-guide.png" alt="Signal tab showing an SGB trace with five numbered areas" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Selected-message summary.</strong> Shows generation, source, received time, hexadecimal data, frequency, source time, frequency offset, and BCH status.</li>
<li><strong>Zoom controls.</strong> Use - / + to zoom out/in, or pinch a trace. The initial view starts at the beginning of the frame.</li>
<li><strong>Recovered SGB I/Q.</strong> I is green and Q is red. Both components share the same horizontal time window. This plot is specific to SGB.</li>
<li><strong>Bits, hexadecimal data, and time scale.</strong> At sufficient zoom, inspect raw bits and their hexadecimal grouping. Drag horizontally to move along the message. Yellow identifies corrected bits, including accepted FGB header mismatches. Only BCH check bits show green for OK or red for FAIL; a BCH with corrections has no background except its corrected bits remain yellow. Other bits stay uncolored.</li>
<li><strong>Recovered phase / PLL error.</strong> Shows the tracked phase. For FGB this is the main trace, with the bit display beneath it; for SGB it sits below the I/Q plot.</li>
</ol>
</td>
</tr>
</table>

Scroll down if a lower plot extends beyond the screen. SGB plots remain aligned
while zooming and panning. A message without retained engineering trace data
can show its summary without a graph.

### Corrected-bit example

<table>
<tr>
<td width="60%" valign="top"><a href="images/signal-corrected-bits.png"><img src="images/signal-corrected-bits.png" alt="Tablet Signal view showing an FGB frame with two yellow corrected bits, BCH-1 corrected 2 bits and one header mismatch" width="100%"></a></td>
<td valign="top">
<ul>
<li><strong>Yellow bits.</strong> The two highlighted raw bits in this tablet capture were changed by BCH-1 correction, matching the <strong>BCH1 corrected 2 bits</strong> badge.</li>
<li><strong>Header correction.</strong> <strong>HEADER 1 bit mismatch</strong> indicates one accepted header error. Its bit is also yellow when visible; pan left to return to the header, outside this screenshot's horizontal window.</li>
<li><strong>BCH check bits only.</strong> Uncorrected BCH check codes are green for OK or red for FAIL. Because BCH-1 required corrections here, its check-code region has no background except any individually corrected bits remain yellow.</li>
<li><strong>Other bits.</strong> Unchanged data and unprotected bits keep their normal appearance. Bit colors do not change the retained raw or corrected hexadecimal words.</li>
</ul>
</td>
</tr>
</table>

<a id="receiver"></a>

## 📻 Receiver

Receiver controls tuning, generation/mode selection, and spectrum presentation.
Its main controls fit beside the spectrum; scroll the page down for diagnostics.

<table>
<tr>
<td width="60%" valign="top"><a href="images/receiver-guide.png"><img src="images/receiver-guide.png" alt="Receiver screen with nine numbered control groups, FFT Auto beside WF Auto, and CLP indicators" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Spectrum and waterfall.</strong> Monitor the band while adjusting display settings. These controls affect presentation, not BCH correction capacity.</li>
<li><strong>Center frequency.</strong> Tap the MHz input directly or use the pencil to focus it. Enter 100 to 999 MHz and finish editing to apply. Retuning during live reception restarts acquisition cleanly; stored frames keep their original frequency.</li>
<li><strong>Decoders.</strong> Enable FGB and/or SGB, then their Normal/Self Test options. SGB uses separate Normal PRN/Self Test PRN choices. Mode controls dim when their generation is disabled. Leaving both modes unchecked also disables that generation's detection.</li>
<li><strong>FFT Average.</strong> Adjusts spectrum averaging. Peak attack and the slow decay remain display behavior, not additional received bursts.</li>
<li><strong>FFT Auto / WF Auto.</strong> Independent controls, both enabled by default. FFT Auto adjusts the FFT range and hides its manual + / - buttons. WF Auto estimates the noise background and adjusts waterfall contrast; Base and Range are then unavailable.</li>
<li><strong>WF Base.</strong> Manual background-level adjustment. Increasing it darkens the background.</li>
<li><strong>WF Range.</strong> Manual contrast adjustment. Increasing it reduces contrast.</li>
<li><strong>WF Speed.</strong> Sets scrolling from 0.25x to 4x. WF Duration below shows the resulting visible history: 28 to 1.75 seconds, with 7 seconds at the default 1x.</li>
<li><strong>Default Settings.</strong> Opens a confirmation before resetting receiver frequency, generation/mode selections, and display controls. It does not reset the separate advanced RTL-SDR settings.</li>
</ol>
</td>
</tr>
</table>

Decoder settings are locked while a session is active. During playback with a
validated profile, the displayed decoder configuration comes from that profile.
Both generations may be disabled if you only want the spectrum and waterfall.

### 🩺 Receiver diagnostics

Swipe upward on the Receiver page to reveal the status and acquisition panels.

<table>
<tr>
<td width="60%" valign="top"><a href="images/receiver-metrics-guide.png"><img src="images/receiver-metrics-guide.png" alt="Receiver diagnostics with four numbered groups and FFT Auto visible above" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Session readouts.</strong> Status, source, I/Q rate, processed sample count, source time, and stored-frame count summarize the active or most recent session.</li>
<li><strong>FGB acquisition.</strong> Peak/mean level, candidate count, and synchronization votes help distinguish signal detection from successful frame decoding.</li>
<li><strong>SGB acquisition.</strong> Maximum detection level, candidate count, and quality/BCH rejection counts show where candidates are being rejected.</li>
<li><strong>RF frontend.</strong> Active gain preset, clipped I samples, Full BW power estimate, and calibration help diagnose reception conditions. The active preset may differ from the initial preset when AGC is enabled.</li>
</ol>
</td>
</tr>
</table>

Counters describe the session; they are not a count of valid distress messages.
Clipped samples can indicate excessive input level. Full BW is an estimated
integrated receiver-band power in RTL mode, not the height of a spectrum peak.
WAV levels are relative and do not provide this RF power measurement.

<a id="player"></a>

## ⏯️ Player

Player replays captures at their original pace or faster. During live RTL-SDR reception,
the same screen provides recording controls.

### ▶️ Play a WAV

<table>
<tr>
<td width="60%" valign="top"><a href="images/player-guide.png"><img src="images/player-guide.png" alt="Player screen with eight numbered controls and FGB/SGB CLP indicators" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>WAV capture.</strong> Select one of the bundled files. Stop the active session before changing sources.</li>
<li><strong>OPEN WAV.</strong> On Android, choose a compatible file through the system picker. A recording made by the app carries its center frequency for playback.</li>
<li><strong>Validated capture profile.</strong> Uses the tested decoder, DC-removal, and preroll settings for a known capture, without overwriting live radio settings. If no profile exists, use manual mode.</li>
<li><strong>Explicit DC removal.</strong> Removes the mean I/Q offset before decoding. It is editable in manual mode; a validated profile determines it otherwise.</li>
<li><strong>Noise preroll.</strong> Prepares decoder state before processing the capture. The engine repeats an initial portion of the WAV; reported frame times exclude this prefix. A profile controls the configured value when enabled. During playback this field counts down the remaining preroll milliseconds from the engine's processed samples, then stays at zero. The configured value returns when playback stops.</li>
<li><strong>PLAY / STOP.</strong> PLAY starts playback at normal speed and becomes PREROLL while the prefix is processed, then PLAYING when the capture begins. Press it again during playback to cycle through <strong>×2, ×4, ×6, MAX</strong>, then normal speed. Faster modes display a double arrow and the speed on the button and in the header. STOP preserves the position and speed for the next PLAY; press STOP again while stopped to return to the beginning and normal speed. Loading another capture also resets speed. After reaching the end, PLAY restarts from the beginning with the configured preroll.</li>
<li><strong>Active profile summary.</strong> Shows which generations and relevant FGB parameters the selected profile will use. Manual mode instead uses the decoder settings from Settings.</li>
<li><strong>Progress bar.</strong> Drag the cursor to change playback position, whether stopped or playing. Seeking during playback restarts the decoder at the selected position.</li>
</ol>
</td>
</tr>
</table>

The timestamp previews the cursor position while dragging; playback continues
until release. Resuming away from zero or seeking skips noise preroll.
Starting again from zero uses the configured preroll.
Speed changes do not restart the decoder or skip I/Q samples. Frame timestamps
remain source-relative. Decoder, FFT, and waterfall stay active. FFT and waterfall
retain ten lines per second of capture at every playback speed: the waterfall
scrolls faster without reducing its line density or source-time span. At ×2,
×4, and ×6, FFT updates reach 20, 40, and 60 Hz respectively when processing
capacity permits. Acquisition indicators and metrics remain limited to ten
updates per wall-clock second; FM audio is muted in faster modes.
MAX removes real-time pacing; actual speed depends on the device's processing capacity.

Supported files contain **stereo I/Q**, not ordinary microphone audio:
8-bit PCM, 16-bit PCM, or 32-bit floating-point WAV. Playback reads bounded blocks,
including captures near the 4 GiB limit. Android opens the selected file directly
without copying it into the app cache. Explicit DC removal makes a bounded-memory
preparation pass over the file on its first playback, so preparing a large
capture can take longer. The exact mean is cached for the most recently prepared,
unchanged file while the native engine process remains alive; resumes and seeks
reuse it. Changing that file or preparing another file requires a new pass.
A burst already underway at the selected position may
not decode; seek earlier to include its preamble.

The compact cyan dot-matrix display below PLAY/STOP shows source time as
**HH:MM:SS.mmm**, excluding noise preroll. During recording it counts the I/Q
samples written to the WAV, starting at zero when RECORD is pressed.
During noise preroll, this display counts down with a minus sign and pale-yellow
digits, then switches to cyan source time at zero.
The progress bar shows current time on its left and capture duration on its right
as **mm:ss**, with total minutes continuing beyond one hour. An unknown duration,
including live recording, is shown as **--:--**.

![A real bundled WAV playing, with spectrum, scrolling history, PLAYING state, and advancing progress](images/playback.gif)

You can switch to Detection, Frames, Map, Detail, or Signal during playback.
Received messages remain in the history after playback finishes.

### ⏺️ Record live I/Q

<table>
<tr>
<td width="60%" valign="top"><a href="images/player-record-guide.png"><img src="images/player-record-guide.png" alt="Player during live RTL-SDR reception with CLP indicators and three numbered recording controls" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>RECORD.</strong> Available during live RTL-SDR reception on supported Android devices. Tap to begin saving I/Q; the button becomes RECORDING and the bottom bar turns red with a continuous scrolling animation.</li>
<li><strong>STOP.</strong> While recording, the first press finalizes the WAV without stopping reception. Once recording has stopped, pressing STOP ends reception.</li>
<li><strong>Recording information.</strong> Shows the destination, current capture, or most recently saved file. Source selection and playback controls remain unavailable during live reception.</li>
</ol>
</td>
</tr>
</table>

- Recording requires **Android 10 or later** and writes stereo **16-bit PCM I/Q**
  at **921600 complex samples/s**.
- Files appear under **Download/SarsatSDR**, named
  `capture-DD-MM-YYYY_HH-mm-ss.wav`.
- Stopping the receiver, retuning, or reconnecting also finalizes the current
  recording. Use **OPEN WAV** later to replay a saved file.
- RIFF/WAV size is limited to **4 GiB**, approximately **19 minutes**.
  At this limit the WAV is finalized and saved automatically; **reception continues**.
  A new recording can be started without restarting reception.
  Keep sufficient free storage. A write failure is reported and an incomplete
  capture is not published as a successful recording.
- Native I/Q recording is not available in the Windows browser interface.

<a id="settings"></a>

## ⚙️ Settings

Scroll vertically to reach the three main groups: **Filtering**, **Audio**,
and **RTL-SDR**. Each has its own confirmed reset action. Settings are saved
locally and restored on the next launch, except for USB device selection.
When editing a number, the app keeps the input above the on-screen keyboard.

### ℹ️ Version

The single-line **Version** strip at the top of Settings, before Filtering,
shows the installed application version. Include it when reporting a problem
or comparing builds. On the right, the **circled question-mark** button opens About SarsatSDR, with author credits,
links to this detailed guide and the full license, and the warranty and liability
disclaimer. **Support the project**, marked with a coffee-cup icon, opens F4JRX's PayPal page in your
browser; supporting the project is optional and the application is free to use.

![The single-line Version strip at the beginning of Settings](images/settings-version.png)

### 🔊 Filtering and audio

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-audio-guide.png"><img src="images/settings-audio-guide.png" alt="Filtering and Audio settings with eight numbered groups, six frequency filters, an amber PRE badge, and three notification checkboxes" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Filter invalid frames.</strong> Hides frames with failed BCH checks, applicable correction-limit failures, or an unknown country (UNK). The stored messages remain available when the filter is disabled and are still exported. Separately, the FGB decoder discards BCH-invalid or over-limit results without a stable unmodulated preamble, or within 750 ms and 6 kHz of a valid FGB result. These discarded results are not stored; remaining invalid FGB results can be delayed by up to two seconds while nearby valid frames are checked.</li>
<li><strong>Filter system frames.</strong> Hides FGB ORB and SGB SYSTM messages when enabled.</li>
<li><strong>Filtering defaults.</strong> Restores both display filters and all six FGB frequency filters after confirmation. Stop acquisition first.</li>
<li><strong>FGB FM demodulation.</strong> Enables audio for the next acquisition/playback start. The independent FM volume defaults to 50%. Hearing FM does not imply successful synchronization or BCH decoding.</li>
<li><strong>Notifications.</strong> Independent <strong>Valid frames</strong>, <strong>Invalid frames</strong>, <strong>Filtered frames</strong> and <strong>Error message</strong> checkboxes, enabled by default, select sounds. Unknown countries (UNK) count as invalid. Filtered takes precedence over valid/invalid; disabling its sound does not play another category instead. Notification volume also controls error sounds and countdown beeps.</li>
<li><strong>Audio defaults.</strong> Resets FM audio, notifications, and countdown preferences together after confirmation, without resetting filters or RF settings.</li>
<li><strong>FGB frequency filters.</strong> Enable or disable individual frequency bands. The amber <strong>PRE</strong> badge, styled like corrected BCH badges, identifies pre-decoder mode even when that band is unchecked.</li>
<li><strong>Edit frequency filters.</strong> The right-aligned pencil opens the six-band editor below. Stop acquisition before editing band parameters.</li>
</ol>
</td>
</tr>
</table>

The invalid frame filter is **enabled by default**; the system frame filter is **disabled by default**.
The screenshots show both disabled to display system/test traffic and invalid frames.
The invalid/system filters affect presentation, not RF acquisition. FGB FM audio is muted for
the first two seconds of live acquisition while the frontend settles.

#### 🎛️ FGB frequency filter editor

Open the **pencil** button to configure all six bands. The outer frequency
checkboxes enable filtering; the popup's **PRE** checkboxes choose where it happens.
Seeing an amber badge alone does not mean that filtering is enabled.

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-frequency-filters-guide.png"><img src="images/settings-frequency-filters-guide.png" alt="FGB frequency filter editor with six center frequencies and deviations, amber PRE checkboxes, Default Settings, Cancel, and Save; five numbered controls" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Frequency centers.</strong> Enter each absolute frequency in MHz. The stored value remains relative to the acquisition center.</li>
<li><strong>Deviation.</strong> Enter the half-width in kHz: 1 means the center plus or minus 1 kHz, including both edges.</li>
<li><strong>PRE checkboxes.</strong> Each uses the same amber badge as the Filtering row. Checked means pre-decoder candidate exclusion; unchecked means application-side filtering after decoding. Only band 6 uses PRE by default.</li>
<li><strong>Default Settings.</strong> Restores all six editable centers, deviations, and PRE choices relative to the current acquisition center. It does not change which outer frequency checkboxes are enabled, and does not apply changes until Save.</li>
<li><strong>Save.</strong> Validates and stores the changes. Cancel or the close button discards edits, including a pending reset.</li>
</ol>
</td>
</tr>
</table>

Default bands at the default **406.050 MHz** acquisition center:

| Frequency at 406.050 MHz acquisition center | Deviation | Enabled | pre-decoder |
|---|---|---|---|
| 406.022 MHz | +/-1 kHz | No | No |
| 406.031 MHz | +/-1 kHz | No | No |
| 406.034 MHz | +/-1 kHz | No | No |
| 406.049 MHz | +/-1 kHz | No | No |
| 406.052 MHz | +/-1 kHz | No | No |
| 406.061 MHz | +/-2 kHz | Yes | Yes |

Band edges are included. These filters only apply to FGB, not SGB. Offsets are
stored relative to the acquisition center, while labels show absolute frequencies.
Moving the center from 406.050 to 406.200 MHz therefore moves the first filter
from 406.022 to 406.172 MHz (and the others by the same +150 kHz).

Without **pre-decoder**, frequency filters hide decoded frames like the invalid/system
filters: stored messages remain available and exported. With **pre-decoder**, enabled
bands are excluded from FGB candidate selection before a detector slot is allocated;
excluded signals produce no decoded frame, notification, or history entry.
Stop acquisition before editing band parameters or toggling pre-decoder bands;
application-only checkboxes can still change while receiving.

Defaults help suppress system traffic that can disrupt beacon searches near
COSPAS/SARSAT LUTs. At certain times of day, bursts around **406.061 MHz** may
send one frame every second. Filtering that band **pre-decoder** prevents these
bursts from saturating the candidate detectors rather than merely hiding their frames.

### ⏱️ Countdown

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-countdown-guide.png"><img src="images/settings-countdown-guide.png" alt="Countdown settings and the start of RTL-SDR settings with three numbered groups" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Countdown controls.</strong> Enable FGB countdown, set its duration in seconds, toggle the final beeps, and choose whether it automatically reloads after expiry. <strong>Orbito countdown</strong>, to the right of auto-reload, allows unfiltered orbitographic FGB frames to restart it. <strong>Invalid frames countdown</strong> allows unfiltered invalid FGB frames (BCH failures, applicable correction-limit failures, or UNK countries). Both options are off by default. Filtered frames never trigger it.</li>
<li><strong>RTL-SDR defaults.</strong> This separate reset restores USB gain/AGC/calibration and advanced FGB/SGB parameters, after confirmation. It is not the Audio reset.</li>
<li><strong>Fixed acquisition configuration.</strong> RTL-SDR reception uses 921600 complex samples/s with Bias-T off. Scroll down for USB and decoder parameters.</li>
</ol>
</td>
</tr>
</table>

Countdown duration accepts **1 to 3600 seconds**, default **50**.
Countdown and its beeps are enabled by default; auto-reload, **Orbito countdown**,
and **Invalid frames countdown** are off. Orbitographic and invalid frames only
trigger countdown when their respective options are enabled and the frame is
unfiltered; no filtered frame ever starts it.
See the [timer behavior](#understand-the-fgb-timer) above for count-up mode and
long-press reset.

### 🔌 RTL-SDR: USB and gain

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-usb-guide.png"><img src="images/settings-usb-guide.png" alt="USB settings with six numbered controls" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>USB device.</strong> Select a detected receiver by USB ID, bus, and address. The list also refreshes on Android connect/disconnect events.</li>
<li><strong>REFRESH USB.</strong> Requests a fresh device list. If the receiver is absent, check the OTG connection and Android permission.</li>
<li><strong>Initial gain preset.</strong> Selects preset 0 through 11, default 8. This is a preset index, not a gain value in dB.</li>
<li><strong>Front-End AGC.</strong> Enables automatic frontend gain control. If enabled, the receiver may move away from the initial preset. Default: on.</li>
<li><strong>RTL calibration.</strong> Adds a display correction in dB, default 0. It affects spectrum, candidate levels, and Full BW readouts, not decoder sensitivity or input samples.</li>
<li><strong>RTL-SDR defaults.</strong> Resets this group's gain, AGC, calibration, and advanced decoder settings. Stop acquisition before changing hardware and decoder parameters.</li>
</ol>
</td>
</tr>
</table>

To calibrate the RF display, use a known source and enter its known level minus
the displayed level. Without a reference measurement, treat dBm values as
estimates. Raising calibration does not improve the received signal.

### 📡 RTL-SDR: FGB

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-fgb-guide.png"><img src="images/settings-fgb-guide.png" alt="Advanced FGB settings with four numbered groups" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Detection and candidate lifetime (first row).</strong> OverPeak sets the detection peak-above-average threshold; Detection Average controls detection averaging; RunTime is the processing lifetime of a candidate in milliseconds.</li>
<li><strong>PLL tracking (second row).</strong> Alpha and Beta control phase/frequency tracking during initial acquisition. Zeta controls subsequent phase tracking.</li>
<li><strong>Max corrections.</strong> BCH-1 and BCH-2 limits control accepted corrections; the header setting controls tolerated header mismatches. They do not increase the BCH code's mathematical correction capacity.</li>
<li><strong>Max candidates.</strong> Limits simultaneous FGB candidates from 1 to 20, default 10. It applies to reception and playback, including validated profiles. The FGB meter scales its ten LEDs to this limit: with 5 candidates maximum, 1 lights 2 LEDs, 2 light 4, and 5 light all 10. Fractional LED counts round up; the SGB meter is unchanged. Reducing the limit can leave fewer slots available in a busy band. When incoming candidates would fill the budget, the engine favors resolved narrow carriers and limits ambiguous trials on each broad spectral lobe, helping against urban broadband bursts and strong SGB signals. Those exploratory trials favor nominal FGB channels from 406.022 to 406.076 MHz when the RF reference is known, without hard-excluding off-channel signals or stopping active decodes. Uncongested acquisition keeps its existing sensitivity settings. This does not prevent every overload or recover signals lost to RF clipping.</li>
</ol>
</td>
</tr>
</table>

| FGB setting | Default |
|---|---|
| OverPeak | 15 dB |
| PLL Alpha / Beta / Zeta | 0.1 / 0.01 / 0.01 |
| Detection Average | 0.045 |
| RunTime | 550 ms |
| BCH-1 / BCH-2 / header max corrections | 3 / 2 / 2 |
| Max candidates | 10 |

These are advanced controls. Start with defaults and compare the same recording
when testing a change. Raising allowed errors is not a substitute for a clean
signal.

Strong FGB candidates that fail normal synchronization or BCH can use a bounded
Manchester differential retry, followed if necessary by complete-header timing
and a local coherent carrier estimate from nearby Manchester symbols.
This tolerates some PLL tracking failures and fading without
changing the default PLL values, PRE filters, candidate budget, or correction
limits. Successful normal decodes remain unchanged; the phase graph still shows
the original PLL error.
One exception: strong candidates needing all three BCH-1 corrections are checked
for an exact Manchester word confirmed at two nearby timings. This can replace
a BCH miscorrection without lowering the configured correction limit or using
a known payload. If no exact confirmation exists, the normal result is retained.

### 🛰️ RTL-SDR: SGB

<table>
<tr>
<td width="60%" valign="top"><a href="images/settings-sgb-guide.png"><img src="images/settings-sgb-guide.png" alt="Advanced SGB settings with seven numbered groups" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Detection and initial PLL controls.</strong> Detection sets the acquisition threshold. PLL Alpha and Beta control phase/frequency tracking.</li>
<li><strong>PLL TC, PLL FB, and Search Depth.</strong> Adjust tracking filter/feedback behavior and the searched frequency-offset range. These are decoder parameters, not waterfall controls.</li>
<li><strong>SGB BCH max corrections.</strong> Sets the permitted correction count, default 6, matching the SGB BCH code's guaranteed correction capacity of six bit errors. This acceptance limit may be lowered.</li>
<li><strong>PRN alignment.</strong> Selects Early, Norm, or Late alignment, default Late. It is separate from the Normal PRN/Self Test PRN checkboxes in Receiver.</li>
<li><strong>SGB Quality Check.</strong> Enables the candidate quality check before accepting a decode. Enabled by default.</li>
<li><strong>Show invalid / over-limit SGB BCH.</strong> Allows otherwise rejected BCH failures or over-limit results to reach the interface for inspection. Filter invalid frames may still hide them.</li>
<li><strong>Search range readout.</strong> Displays the frequency span corresponding to Search Depth. The default 9 corresponds to approximately +/-1.200 kHz.</li>
</ol>
</td>
</tr>
</table>

| SGB setting | Default |
|---|---|
| Detection | 35 |
| PLL Alpha / Beta | 0.83 / 3.81 |
| PLL TC / FB | 0.5 / 4 |
| Search Depth | 9 |
| SGB BCH max corrections | 6 |
| PRN alignment | Late |
| Quality Check | Enabled |
| Show invalid / over-limit SGB BCH | Disabled |

Strong, quality-accepted SGB candidates with failed BCH can try three alternate
PLL passes. If necessary, bounded joint I/Q polarity reconstruction uses measured
PLL stress, preceding-symbol signal strength and exact BCH parity, accepting
**zero corrections only**. Strong candidates rejected by quality or still
failing BCH can also retry with a slower frequency loop; those retries retain
the configured quality check and require exact BCH parity. Neither
the quality gate nor normal BCH limits are relaxed. Severe fading and complex
slips can still prevent decoding. The investigated burst at 459 s now decodes
without BCH corrections; the small FGB bursts near 8 s and 35 s are also covered
by bundled regression samples.

<a id="restoring-defaults"></a>

## ↩️ Restoring defaults

Receiver, Filtering, Audio, and RTL-SDR have separate reset buttons.
Always check the group named in the dialog before confirming.

<table>
<tr>
<td width="60%" valign="top"><a href="images/restore-defaults-guide.png"><img src="images/restore-defaults-guide.png" alt="Default-settings confirmation with three numbered controls" width="100%"></a></td>
<td valign="top">
<ol>
<li><strong>Dialog title and close button.</strong> Identifies the group about to be reset. Close dismisses the dialog without changing settings.</li>
<li><strong>Cancel.</strong> Keeps the current settings.</li>
<li><strong>Restore default settings.</strong> The red action applies defaults to the named group. It does not clear stored frames; clearing history has its own confirmation.</li>
</ol>
</td>
</tr>
</table>

<a id="troubleshooting"></a>

## 🩺 Troubleshooting

| Observation | What to check |
|---|---|
| No receiver listed | USB host/OTG support, cable, Android permission, and REFRESH USB. On Windows, check the WinUSB driver as described in the developer guide. |
| A signal is visible but no message appears | Correct center frequency; enabled FGB/SGB modes; system/invalid display filters; candidate and rejection diagnostics. A visible carrier does not guarantee decodable modulation. |
| FGB audio is audible but BCH fails | Audio and decoding have different acceptance requirements. Inspect signal quality, gain, clipping, and BCH/header results. |
| Many failures in a noisy location | Inspect clipped samples and active gain. Try a lower fixed gain with Front-End AGC off; compare the same captured I/Q before changing advanced decoder parameters. |
| FFT trace is clipped at its upper edge | Enable FFT Auto in Receiver, or disable it and use the FFT's + button to raise its upper display limit, up to -40 dB. This does not fix ADC clipping or change receiver gain. |
| USB overflow or tuner PLL lock failures only through a hub | Compare direct connection, a short data cable, and a powered high-speed USB 2.0 hub with other peripherals disconnected. Hub power, cabling, and USB compatibility are possible causes, not a confirmed diagnosis. Lost I/Q cannot be repaired by changing the FFT scale; tuner PLL lock is also unrelated to decoder PLL Alpha/Beta settings. |
| I/Q acquisition queue full or a transient USB transport error | The app displays and logs the error and attempts acquisition recovery up to five times, waiting 2, 4, 8, 8 and 8 seconds. A successful acquisition start resets this budget and dismisses its recovery message. STOP cancels recovery. An active Android capture resumes in the same WAV, without resetting recorded time; stopping or exhausting retries saves the recorded prefix. Samples lost during interruption cannot be recovered: no artificial I/Q is inserted, and capture duration excludes the gap. Permission and storage errors require user intervention rather than automatic retries. |
| Bundled example produces no visible frames | Use its validated profile and check Filter system frames; several examples contain ORB or SYSTM traffic. |
| Message has no map position | The message may not encode a usable position. Check which frame supplied the currently displayed map coordinates. |
| Detail is blank or reports a network error | The external service needs Internet access. Use locally decoded fields in Frames meanwhile. |
| Playback controls are disabled | Stop the active live/playback session first. DC removal and preroll are controlled by the validated profile while it is enabled. |
| No FM audio | Check FGB FM audio, its independent volume, and the next-start requirement. The initial live mute lasts two seconds; audio also requires a suitable acquired FGB carrier. |
| Recording is unavailable or stops | Use the Android app on Android 10+, start live reception, check free storage, and observe the 4 GiB file limit. |

For command-line decoding, C API integration, builds, and regression tests, see
the [developer guide](../DEVELOPER_README.md).
