# 🛠️ SarsatSDR

`sarsat-sdr` receives and decodes first-generation (FGB) and second-generation
(SGB) COSPAS-SARSAT 406 MHz beacons.

A shared C++20 engine for Windows and Android, a React Native / Web interface,
RTL-SDR USB acquisition, and WAV I/Q capture playback. The engine also runs
from the command line without a graphical interface.

## ✨ Features

- RTL-SDR reception at 921600 complex samples/s, supporting R820T/R820T2/R828D and
  RTL-SDR Blog V4, FE_AGC, and twelve gain presets. Bias-T is disabled.
- Asynchronous libusb acquisition, a DSP worker, and bounded queues; disconnects,
  overflows, and discontinuities are reported explicitly. The preallocated acquisition
  queue holds 512 blocks (6.25 MiB of I/Q, about 3.56 seconds at 921600 samples/s),
  absorbing transient consumer stalls without dropping samples. It does not compensate
  for sustained processing slower than acquisition; a full queue remains an explicit
  continuity error. USB transfer sizes and DSP blocks are unchanged. If the DSP queue is
  full, the block is retained and resubmitted. On a fatal overflow,
  the interface keeps the error visible and restarts RTL-SDR acquisition. Transient
  USB I/O, overflow, disconnect, pipe, timeout, interruption, and R820 PLL lock failures share a bounded
  recovery policy: five retries after 2, 4, 8, 8 and 8 seconds. Thirty seconds of
  healthy acquisition metrics restore the retry budget; STOP cancels pending retries.
  Permission, protocol, storage and WAV errors do not enter this recovery loop.
  Android keeps the recorder and foreground service alive across automatic retries.
  After USB re-enumeration, a relocated receiver must be the unique matching model
  and have the same previously authorized serial number; unidentified or ambiguous
  devices are not substituted.
  JNI pauses the recorder on engine exit; restarting the same rate/center appends
  to the existing WAV with its sample counter and mixer phase preserved. Final STOP,
  exhaustion, shutdown, or a different input/center publishes the recorded prefix.
  Missing I/Q during interruption is not synthesized; recorded time excludes the gap.
- FGB/SGB decoding, raw and corrected words, beacon identification and position,
  frequency, timestamps, acquisition diagnostics, and phase/I/Q traces.
  Independent FGB Normal / Self Test selection in the native engine
  (`--fgb-normal-only` / `--fgb-self-test-only`), matching the SGB PRN options.
  With no mode selected, detection for that generation is disabled; both
  generations can be disabled while keeping the spectrum and waterfall.
- BCH correction capacity: 3 bits for FGB BCH-1, 2 bits for BCH-2, and 6 bits for SGB.
  Configurable rejection limits, with corrections and header mismatches displayed.
  Short and orbitography FGB frames do not produce a BCH-2 status.
- English interface with bottom navigation: Detection, Frames, Map, Detail, Signal,
  Receiver, Player, and Settings. On Android, the RTL-SDR device list
  refreshes automatically when a device is connected or disconnected.
  Arrows around `Frames (x/y)` browse
  visible frames; each new unfiltered reception becomes the active selection.
  Detail sends the selected frame to the external COSPAS-SARSAT decoder
  when the tab is displayed; Share offers copying and sharing of corrected
  hexadecimal data or the URL.
- Detection: a fixed four-pane dashboard (spectrum/waterfall,
  frame list, essential details, and map), designed for landscape tablets.
  FGB details include Data, the corrected hexadecimal frame.
  Frames: a table on the left and full details on the right, with independent
  scrolling when needed. Map: a map without
  page scrolling, with zoom and pan gestures.
- Center frequency adjustable from 100 to 999 MHz (406.050 MHz by default).
  Spectrum covering 100 kHz around the center, 1024 bins, 10 spectra/s; cyan trace,
  red fill for strong peaks, a fixed -150 dB floor and an upper limit adjustable
  from -110 to -40 dB in 10 dB steps (FFT Auto enabled by default),
  with clipping above it, fast attack, and peak decay to the noise floor in about three seconds. GPU
  waterfall with a black background and gradients interpolated in frequency and time;
  FGB candidates remain marked in yellow.
- Animated scrolling from 0.25x to 4x, default 1x: visible history from 28 to
  1.75 seconds, seven seconds by default. Texture and position are synchronized
  in a single Skia render on Android to prevent backward jumps.
- Persisted daily sessions with the latest 200 frames per acquisition day,
  detailed fields, JSON file export, an OpenStreetMap map,
  and Google Maps / Waze links. The map requires Internet access.
- FGB FM audio for RTL-SDR and WAV (Android and Web), enabled by default with
  a default volume of 50%, independent of notifications. The strongest FGB candidate
  opens audio only after an unmodulated carrier at the start of the frame
  is confirmed, then keeps listening until it disappears, without waiting for BCH. FM audio
  is muted during the first 2 seconds of each RTL-SDR acquisition.
- Distinct MP3 notifications for valid, invalid, and filtered frames, independently
  enabled by default. On Android,
  each sound is preloaded and played once at an inaudible volume on startup;
  the shared volume
  is adjustable. `Filter invalid frames` (BCH KO, applicable correction-limit failures,
  or UNK country) and `Filter system frames` (FGB ORB / SGB SYSTM) display filters
  are reversible without losing stored frames or excluding them from exports. Invalid
  frames are filtered by default; system frames are not.
  Six center-relative FGB frequency filters support application-side filtering or
  pre-decoder candidate exclusion. Only 406.061 MHz +/-2 kHz is enabled by default,
  in pre-decoder mode; see the [application guide](docs/README.md#settings)
  for frequencies and defaults. FGB max candidates defaults to 5; its ten-LED meter
  scales proportionally to the configured limit.
- Acquisition spinner and a default 50 s FGB countdown, restarted by each
  valid unfiltered non-orbitographic FGB frame. Optional `Orbito countdown`
  includes unfiltered orbitographic frames; `Invalid frames countdown` includes
  unfiltered invalid FGB frames. Both default off; invalid ORB frames require both.
  Filtered frames never trigger it.
  Low beeps at 5/4/3/2 s, then a high beep at 1 s, with optional auto-reload;
  a modulo-1000 count-up timer runs at startup and after expiry without auto-reload.
  Long press: reset to count-up mode until the next qualifying FGB frame,
  with a double beep, without changing the auto-reload setting. Sounds, countdown, and beeps are enabled by default,
  filters are enabled, and auto-reload is disabled. Settings groups Filtering, Audio, and RTL-SDR,
  with confirmation before restoring defaults for each group and for Receiver.
  Settings fields remain visible above the keyboard.
  All settings (decoders, USB, display, player, and reception) are stored
  on the device and restored on the next launch, except for the USB device selection:
  the connected device is selected at startup.
- Real-time playback of the nine validated bundled captures; opening user WAV files
  on Android. Stereo I/Q PCM in 8-bit, 16-bit, and 32-bit floating-point formats.

## 🗂️ Project layout

- `native/cospas-core`: portable engine, embedded DSP tables, and C API.
- `native/sources`: WAV, RTL2832, R820 tuner, and USB transport.
- `native/cospas-cli`: headless executable and JSONL events.
- `native/android`: Android build and JNI adapter.
- `apps/mobile`: Expo / React Native application and shared Web interface.
- `apps/diagnostic-web`: local HTTP/WebSocket server and UI tests, without a separate frontend.
- `packages/shared`: protocol, playback profiles, and display.
- `samples`: regression captures, documented expectations, and JSON profiles.
- `spec`: FGB/SGB specifications.


## 🧰 Installing prerequisites on Windows

This procedure starts from a clean Windows 10/11 x64 machine. Use **MSYS2 UCRT64** to build the Windows engine and **Windows Command Prompt (`cmd.exe`)** for Node.js, Android, and ADB. Clone the repository into a short path without accented characters, such as `C:\src\sarsat-sdr`.

For the PC version, follow steps 1 through 3 and, for RTL-SDR reception,
step 6. Steps 4 and 5 are only needed to build the Android APK;
installing an existing APK only requires Platform-Tools for ADB deployment.

### 🔀 1. Git and long paths

Install [Git for Windows](https://git-scm.com/download/win), then check in `cmd.exe`:

```bat
git --version
```

Enable long paths in a **Command Prompt running as administrator**, then restart Windows:

```bat
reg add "HKLM\SYSTEM\CurrentControlSet\Control\FileSystem" /v LongPathsEnabled /t REG_DWORD /d 1 /f
```

Clone the repository:

```bat
mkdir C:\src
cd /d C:\src
git clone https://github.com/fredzo/SarsatSDR.git sarsat-sdr
cd /d C:\src\sarsat-sdr
```

### ⚙️ 2. MSYS2 UCRT64, compiler, and native libraries

1. Install [MSYS2](https://www.msys2.org/) in `C:\msys64`.
2. Open **MSYS2 UCRT64**, not the MSYS or MINGW64 terminal.
3. Update the system. Reopen UCRT64 and repeat if the terminal asks to close:

```bash
pacman -Syu
```

4. Install the full toolchain:

```bash
pacman -S --needed \
  mingw-w64-ucrt-x86_64-gcc \
  mingw-w64-ucrt-x86_64-cmake \
  mingw-w64-ucrt-x86_64-ninja \
  mingw-w64-ucrt-x86_64-python \
  mingw-w64-ucrt-x86_64-fftw \
  mingw-w64-ucrt-x86_64-libusb \
  mingw-w64-ucrt-x86_64-pkgconf
```

5. Check in UCRT64:

```bash
gcc --version
g++ --version
cmake --version
ninja --version
python --version
pkg-config --modversion fftw3f
pkg-config --modversion libusb-1.0
```

In **Advanced system settings > Environment Variables > User
variables > Path > Edit > New**, add `C:\msys64\ucrt64\bin`
without removing existing entries. Create the `Path` variable if it
does not exist yet. Close and reopen terminals afterward.
Do not use `setx PATH`: its 1024-character limit can truncate
the existing `PATH`.

### 📦 3. Node.js and npm

Install **Node.js 22 LTS, version 22.12 or later**, from [nodejs.org](https://nodejs.org/en/download). Node.js 24+ is also supported. Check:

```bat
node --version
npm --version
```

### ☕ 4. JDK 17

Only required to build the Android application.

Install an x64 JDK 17, such as [Microsoft Build of OpenJDK 17](https://learn.microsoft.com/java/openjdk/download). Adjust the path to the actual directory, then run in `cmd.exe`:

```bat
setx JAVA_HOME "C:\Program Files\Microsoft\jdk-17"
```

Then add `%JAVA_HOME%\bin` to `PATH` through **Advanced system settings > Environment Variables** to avoid incorrect expansion with `setx`. In a new Command Prompt:

```bat
java -version
javac -version
```

Both commands must report Java 17.

### 🤖 5. Android Studio, SDK, NDK, and Android CMake

The SDK, NDK, and Android CMake are only needed to build the APK.
Platform-Tools is sufficient to install an existing APK with ADB.

1. Install [Android Studio](https://developer.android.com/studio).
2. Open **Tools > SDK Manager > SDK Platforms** and install **Android API 37**.
3. In **SDK Tools**, enable **Show Package Details** and install:
   - Android SDK Platform-Tools;
   - the Android SDK Build-Tools required by the project;
   - Android SDK Command-line Tools (latest);
   - NDK (Side by side) **27.1.12297006**;
   - CMake **3.22.1**.
4. Set the variables, assuming the default SDK path:

```bat
setx ANDROID_HOME "%LOCALAPPDATA%\Android\Sdk"
setx ANDROID_SDK_ROOT "%LOCALAPPDATA%\Android\Sdk"
```

Then add these two entries to the user `PATH` through **Environment Variables**:

```text
%ANDROID_HOME%\platform-tools
%ANDROID_HOME%\cmdline-tools\latest\bin
```

Reopen `cmd.exe`, then check:

```bat
adb version
sdkmanager --list
```

Behind a corporate TLS proxy, use the Windows certificate store if needed:

```bat
setx JAVA_TOOL_OPTIONS "-Djavax.net.ssl.trustStoreType=Windows-ROOT"
```

### 🔌 6. Windows RTL-SDR driver

For live reception on Windows, **interface 0** of the RTL-SDR device
must use **WinUSB**. If this driver is already installed and reception
works, no changes are needed.

Otherwise, connect the device and open [Zadig](https://zadig.akeo.ie/):

1. Select **Options > List All Devices**.
2. Select **Bulk-In, Interface 0** of the RTL2832U device
   (the name may vary; check the USB ID and interface 0).
3. Select **WinUSB**, then **Install Driver** or **Replace Driver**.

**Warning: do not replace the driver for interface 1, a USB
controller, or the tablet's ADB interface.** Replacing the DVB-T driver
for interface 0 may prevent TV use until the driver is restored.

Zadig is not needed to build, play WAV files, or receive
on Android: the application uses Android USB permission directly.

## 🔨 Building on Windows

In **MSYS2 UCRT64**, at the repository root:

```bash
cmake -S . -B build -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_PREFIX_PATH=C:/msys64/ucrt64
cmake --build build
ctest --test-dir build --output-on-failure
```

The build produces `cospas-c-api.dll`, `cospas-cli.exe`, and the test executables, among other outputs.

Then, in **cmd.exe**, at the repository root:

```bat
npm install
npm run ui:build
```

## ▶️ Running the application on Windows

Make sure `C:\msys64\ucrt64\bin` is in `PATH`, then run from the repository root in **cmd.exe**:

```bat
npm run ui:start
```

Open <http://127.0.0.1:4173> in Chrome or Edge. The server listens on loopback only. To change the port:

```bat
set "SARSAT_UI_PORT=4180"
npm run ui:start
```

The bridge launches `build/cospas-cli.exe` and does not transport raw I/Q data. To test the engine before the interface:

```bat
.\build\cospas-cli.exe --help
.\build\cospas-cli.exe devices --json
.\build\cospas-cli.exe decode --input .\samples\sgb.wav --sgb-only
```

If a DLL cannot be found, reopen the terminal and run `where.exe libfftw3f-3.dll` and `where.exe libusb-1.0.dll`.

## 🤖 Android application

`apps/mobile`: Expo / React Native, the **SarsatSDR** application,
package `org.adrasec.f4jrx.sarsatsdr`, minSdk 26, arm64-v8a and x86_64.
The embedded CLI, FFTW, and libusb are linked into `libsarsat-native.so`,
called by the local Expo module through JNI.

Sources: RTL-SDR USB OTG device (Android permission and foreground service),
bundled captures, and WAV files selected with `OPEN WAV`.
When a compatible device is connected, Android offers **SarsatSDR** as
an application to open it. Reception is then started with the Start button.
The captures add about 350 MB to the APK. Player WAV input is read in bounded
blocks rather than loading the complete capture into RAM.
The tuner waits 10 ms before each of the two PLL lock checks,
particularly after disconnecting/reconnecting. Failure to lock remains an error.

Prerequisites: JDK 17, Android SDK platform 37, NDK 27.1.12297006, and CMake 3.22.1.
## 📲 Deploying the application to an Android device

### 🔌 1. Preparing the tablet

1. In **Settings > About tablet**, tap **Build number** seven times.
2. Open **Developer options** and enable **USB debugging**.
3. Connect a data-capable USB cable and accept the displayed RSA fingerprint.
4. In `cmd.exe`, check the connection:

```bat
adb kill-server
adb start-server
adb devices -l
```

The status must be `device`. If it is `unauthorized`, unlock the tablet and grant permission. If the device is missing, install the manufacturer's USB driver; the Google USB Driver is available in SDK Manager for Google devices.

### 🔨 2. Building the release APK

From `cmd.exe`, at the repository root:

```bat
npm install
cd /d apps\mobile
npx expo prebuild -p android --no-install
cd android
gradlew.bat assembleRelease --max-workers=2
```

The APK is generated at:

```text
apps\mobile\android\app\build\outputs\apk\release\app-release.apk
```

### 📲 3. Installing or updating the application

From `apps\mobile\android`:

```bat
adb install -r app\build\outputs\apk\release\app-release.apk
```

With multiple devices, use the serial number returned by `adb devices -l`:

```bat
adb -s <SERIAL> install -r app\build\outputs\apk\release\app-release.apk
```

For a clean installation, which erases existing data:

```bat
adb uninstall org.adrasec.f4jrx.sarsatsdr
adb install app\build\outputs\apk\release\app-release.apk
```

To diagnose a crash or USB issue:

```bat
adb logcat -c
adb logcat | findstr /i "SarsatSDR AndroidRuntime libusb FFTW"
```

The release APK currently uses the Expo debug key. Configure a proper signing key before distribution. EAS `preview` and `production` profiles are provided; an EAS build without `--local` uploads the code to Expo servers.

On Windows, enable LongPathsEnabled and use Ninja >= 1.12 if needed.
Behind a corporate TLS proxy, the Windows certificate store can be
used with `JAVA_TOOL_OPTIONS=-Djavax.net.ssl.trustStoreType=Windows-ROOT`.
The release APK currently uses the Expo debug key: configure a proper key
before distribution. EAS `preview` and `production` profiles are provided;
an EAS build without `--local` uploads the code to Expo servers.

## 🧭 Usage

### 🚀 GitHub Actions: Android build and release

The **Build** workflow runs on pushes to `main`, pull requests, and
manual triggers. It builds the C++ engine, checks WAV regressions
(batch, streaming, and worker), runs UI tests, and builds the Web/Android applications.
The `android-apk` artifact, retained for 14 days, contains `SarsatSDR.apk`
for the `arm64-v8a` and `x86_64` architectures.

The **Release** workflow rebuilds and tests the commit of an existing
`vMAJOR.MINOR.PATCH` tag, such as `v0.2.0`. It starts when the tag is pushed or through
**Actions > Release > Run workflow**, specifying that same tag.
The Android version is taken from the tag. The release publishes
`SarsatSDR-v0.2.0.apk`, its SHA-256 checksum, and release notes from the tag message.
Use an annotated tag whose message describes the changes; a lightweight tag uses
its commit message instead. The workflow prepends the APK signing warning.
Tags such as `v0.2.0-rc.1` produce a prerelease.

No signing secret is required: these APKs use the current Expo debug key
and are intended for testing, not production distribution.
Only the publishing job has `contents: write` permission.

The header button, to the right of RECEIVING / STOPPED, opens the device
(green triangle) or stops the session (red square). Stopping waits for USB shutdown and DSP draining before
another session. With multiple devices, select the bus/address in Settings.
Hardware and decoder settings are locked during acquisition. App settings are
persisted separately from frame sessions.

Daily frame sessions use the local calendar date captured at acquisition start,
for both RTL-SDR and WAV sources. Midnight, automatic retries, and retuning do not
change that date. `SessionCore` annotates session events with `startedAt` and
preserves it across retries and retuning, including for a browser joining an
already-running acquisition.

`apps/mobile/src/frame-sessions.ts` serializes storage operations, validates
versioned daily records, and retains the latest 200 complete entries, including
traces. Android stores one JSON file per day under the private document directory
(`frame-sessions/YYYY-MM-DD.json`), replacing files through a temporary file and
rename; it does not put large trace arrays into AsyncStorage. Web uses IndexedDB
at the UI's origin. Storage failures are reported in the UI.

Frames exposes idle-only session loading, confirmed deletion, and dated JSON
exports. Exports preserve the `Entry[]` format, including hidden frames and all
metadata. Android uses the Storage Access Framework to create an
`application/json` file in a user-selected folder, rather than sharing a large
text Intent; Web downloads a Blob. Historical sessions cannot be cleared.
Starting acquisition restores today's history before starting the engine.
User-visible dates use `DD/MM/YYYY`; JSON exports use
`sarsat-decodes-DD-MM-YYYY.json`. Internal session keys, private storage filenames,
and JSON timestamps retain ISO formats for compatibility and chronological sorting.

Player preroll feedback derives its PREROLL/PLAYING label and remaining
milliseconds from processed-sample metrics, not a separate wall clock.
Settings shows the application version from `apps/mobile/app.json`, which the
release workflow updates before bundling. FGB controls are grouped in rows:
OverPeak/Average/RunTime, Alpha/Beta/Zeta, the three error limits, then max candidates.

DSP defaults:

| Parameter | Default |
|---|---|
| FGB OverPeak / average / RunTime | 15 dB / 0.045 / 550 ms |
| FGB PLL Alpha / Beta / Zeta | 0.1 / 0.01 / 0.01 |
| FGB BCH-1 / BCH-2 / header max corrections | 3 / 2 / 2 |
| SGB threshold / Alpha / Beta / TC / FB | 35 / 0.83 / 3.81 / 0.5 / 4 |
| SGB BCH max corrections / PRN / quality | 6 / Late / enabled |
| Search Depth | 9, indices -9..+9 in 150 Hz steps |
| Initial UI gain / FE_AGC | preset 8 / enabled |
| FFT Average / WF Base / WF Range | 0.5 / 27 / 11 |
| WF Auto / RTL calibration | enabled / 0 dB |

The SGB rejection limit is separate from the mathematical capacity of six corrections.
The interface receives synchronized FGB frames even when BCH fails or the correction
limit is exceeded. `Filter invalid frames` hides them and frames with an UNK country
without deleting them. Missing country fields are not treated as UNK.
An FGB ghost is rejected only when all applicable BCH checks fail, its carrier
rotates coherently (at least 90%) more than 1 kHz from the candidate, and an overlapping
valid FGB frame is within 4 kHz, with header starts within 250 ms and the measured
carrier within 500 Hz of that neighbor. Only these suspects wait up to 500 ms
for a valid neighbor; without one they are emitted, including at EOF.
For SGB, `Show invalid / over-limit SGB BCH` allows these failures to be received.
The CLI keeps its default behavior; `--show-fgb-bch-failures` includes
FGB failures only.
Search Depth is displayed using the scale `position * 1.2 / 9` kHz.

The FFT uses a doubled half-Blackman window, the response of both FIR filters,
and the maximum bin value per pixel. In RTL mode, the level accounts for the active
gain preset, including under FE_AGC. `RTL calibration · dB` in Settings adds
a correction to the FFT, markers, and Full BW without changing the decoder.
To calibrate it, enter the known RF level minus the displayed level; the correction
is specific to the device and is not yet saved. Without a reference source,
dBm values are estimates. WAV levels remain relative, with no Full BW measurement in dBm.
Full BW integrates FFT energy across the receiver's 115.2 kHz bandwidth, with window
and gain correction; it is not the sum of the displayed maxima.

WF Auto, enabled by default, estimates noise in the central part of the spectrum:
the lower quartile, with a rise limited to 0.2 dB/s to avoid tracking short frames.
Noise stays black/purple; each color adds 3 dB, giving 18 dB up to
red. RF calibration does not change this relative contrast.
Disabling WF Auto re-enables Base/Range, whose values are retained.
In manual mode, the color is `Round((Round(level) + 180) * (100 - Range) / 600 - Base / 10)`,
clamped between 0 and 6, with ties rounded to even. Increasing Base darkens the background;
increasing Range reduces contrast. Settings and calibration also recolor history.
FFT dots indicate FGB acquisition attempts before BCH, not validated frames.

Receiver splits the available height between the spectrum/waterfall on the left (75%)
and compact controls without internal scrolling on the right (25%), with the settings
reset button to the right of WF Duration. Readouts and metrics remain accessible
by scrolling down. Enter the center in MHz, then confirm with the frequency
button; during reception, acquisition restarts cleanly at the new frequency.
Stored frames retain their original reception frequency.
Player uses the same 75/25 split, without scrolling, with progress
across the full width at the bottom. The supplied samples use a center of 406.050 MHz.
During RTL-SDR reception, PLAY becomes RECORD (red). On Android 10+,
RECORD saves the I/Q stream as a stereo 16-bit PCM WAV at 921600 samples/s
in `Download/SarsatSDR/capture-DD-MM-YYYY_HH-mm-ss.wav`.
The PLAYING and RECORDING labels indicate the current action; while
recording, the red bottom bar scrolls continuously.
STOP first finalizes the WAV without interrupting reception; a second STOP
stops reception. Stopping the receiver, reconnecting, or changing the frequency
also finalizes the capture. The tuner offset is compensated, and the center
stored in the WAV is restored during playback through OPEN WAV.
RIFF/WAV files are limited to 4 GiB (about 19 minutes). At the last complete I/Q
sample fitting this limit, the recorder finalizes its header and emits a
`recordingLimit` event. Android publishes the pending MediaStore capture without
stopping reception; another recording can start in the same acquisition. A write
error is reported, reception stops, and the incomplete capture is not published.
Select a capture, then `PLAY`. The validated profile, enabled by
default, applies DC removal, preroll, and PLL settings from `samples/playback-profiles.json`,
without changing radio reception settings. Manual mode uses Settings.
DC removal is never implicit; `dcRemovalApplied` reports it in JSON.
Android picks external WAVs without a cache copy and keeps their content descriptor open
for the native session. The native WAV reader duplicates that descriptor instead of
reopening its `/proc/self/fd` path, which Android can deny despite the valid document grant.
Duration, playback, seek and DC preparation use the authorized descriptor.
OPEN WAV selections remain in the capture list only during the
current app session. Restarts restore the bundled list and a bundled selection, including
when migrating older persisted external selections.
Incremental input uses `WavReader`; explicit DC removal
makes a cancellable, bounded-memory first pass. The compact cyan dot-matrix Player timestamp
shows playback source time excluding preroll, or the recorder's written sample count.
During preroll it shows negative remaining time in pale yellow.
The WAV slider seeks by sample; active seeks restart the decoder, while STOP preserves
position for PLAY and a second STOP resets it. PLAY after EOF restarts at zero with
the configured preroll. During playback, repeated PLAY cycles through x2, x4, x6,
MAX, and x1 without restarting DSP; STOP preserves speed, while a second STOP or
another capture resets it to x1. `--playback-speed` and live `speed N` control
accept 1, 2, 4, 6, or 0 (MAX); Android uses an atomic JNI control. Every I/Q sample
is decoded and source timestamps are unchanged. Spectra retain their 100 ms source-time
spacing at every speed; faster playback increases FFT refresh and waterfall scrolling
without dropping rows or changing the visible source-time span. The UI drains queued
spectra into the waterfall before uploading a rendered frame, retaining at most one
ring's worth while the spectrum is hidden. Row interpolation follows playback speed.
Faster modes mute FM and cap acquisition/metrics emission to 10 Hz of wall time;
frames remain lossless.
The header reserves space for a speed badge or a miniature animated red recording
indicator, visible across tabs.
DC preparation estimates the mean from at most the first
60 seconds, summing PCM integers directly without converting every sample to complex
float. Short captures still use their complete input. The native process
caches one mean, keyed by file identity, size, modification and change timestamps;
reopened Android content descriptors for the unchanged file reuse it. Cancellation
never populates the cache, and changes during preparation are reported as errors.
Seek before a burst to include its preamble.
Resumes away from zero and active seeks omit noise preroll. Dragging previews the
target in the timestamp without interrupting playback until release.
The WAV decoder restores up to two seconds of real preceding I/Q, starting on
a whole-second boundary, before exposing a seek's output. This restores filter
history and the absolute decimation/PRN scan phase; a fractional seek must not
change SGB recovery. Warmup frames, audio and spectra are suppressed, and warmup
samples are excluded from playback progress. The requested source position is preserved.
Decoder fields and profile summaries use shortest float32-equivalent decimals;
the native settings command resets stream formatting between embedded sessions.
Preroll repeats the first 200 milliseconds of the WAV, which may already
contain a carrier. Reported times exclude this prefix.

Frames allocates more width to details, with all fields grouped
by section. Details scroll independently of the table when needed.
In Signal, the initial zoom displays bits from the start of the frame.
Pinch or use `+` / `-` to zoom, then drag horizontally
to browse the trace and its time scale. At sufficient zoom, raw bits and hexadecimal data are displayed
below the FGB phase or SGB I/Q. For SGB, I (green) and Q (red) are overlaid
across the full second above the phase; both plots remain aligned.
Yellow marks raw-to-corrected bit changes, including accepted FGB header mismatches
against the normal/self-test sync word (stored hexadecimal words are unchanged).
Only BCH check bits have green/red backgrounds for OK/FAIL: FGB bits 86-106
and, when applicable, 133-144; SGB's final 48 transmitted bits.
A BCH with corrections has no check-region background, except changed bits remain yellow.
Other bits and SGB hex padding have no background.
Both tables virtualize their rows to avoid mounting the entire history
and display
the local reception timestamp; source time remains available in the details.
Each new frame is selected automatically. Changing the selection
brings the corresponding row into the table's visible area.
MAP uses the selected frame if it has a position,
or the most recent frame containing a position.

## 💻 Headless mode

```bat
.\build\cospas-cli.exe --help
.\build\cospas-cli.exe devices --json
.\build\cospas-cli.exe decode --input .\samples\sgb.wav --sgb-only
.\build\cospas-cli.exe decode --input .\samples\sgb-cnes.wav --sgb-only --remove-dc
.\build\cospas-cli.exe decode --input .\samples\fgb.wav --fgb-only --noise-preroll-ms 2000
.\build\cospas-cli.exe decode --input .\samples\sgb.wav --sgb-only --block-samples 4093 --worker-queue 2
.\build\cospas-cli.exe receive --frequency-hz 406050000 --gain-index 8 --agc --seconds 5 --json
```

Exit codes: `0` with a frame, `2` without a frame, `1` on error. `devices` and
`rtl-probe` return `0` for a successful operation, even when no device is detected.
Frame JSON contains raw/corrected bits, BCH status and correction counts,
`headerErrors`, times, frequency offset, and `fields: [{section, name, value}]`.
`tablesSha256` identifies the embedded DSP tables; JSONL spectra include
`displayOffsetDb`, and reception exposes `dspOffsetHz`.

The decoding center is separate from the tuner center: the default DSP offset is -70 kHz,
with an NCO after FIR55 and before FIR104, compensating for PLL error.
`--events` enables JSONL: session, spectrum, acquisition, metrics, frame, and complete.
`spectrum.fullBandwidthDbm` is an RTL estimate before user correction,
or `null` during WAV playback and when no measurable energy is present.
`--events --continuous --control-stdin` removes the reception duration limit;
`stop` followed by a newline, or closing the pipe, requests an orderly shutdown.
`decode --events --realtime` paces WAV playback without changing its bits.

## 🧩 C API

Contract: [c_api.h](native/cospas-core/include/cospas/c_api.h), target
`cospas-c-api`. Check `cs_abi_version()` and initialize with `cs_config_init`.
The public C++ header is `cospas/decoder.hpp`.

- `cs_decode_iq`: batch processing of CU8/CS16/CF32, at rates from 76800 to 10000000 Hz.
  Sizes are in bytes, I/Q is interleaved, and the buffer is borrowed for the duration of the call.
- `cs_stream_*`: incremental processing, with the index of the first complex sample,
  bounded blocks, and explicit rejection of gaps/overlaps. Reset is required
  after a discontinuity or error; finish drains the tail, then forbids further pushes.
- `cs_worker_*`: one producer, one consumer, preallocated SPSC queues.
  Submit copies without waiting for DSP; a full queue returns `CS_QUEUE_FULL`.
  Events transfer ownership of the result to the consumer.
- `cs_result_get_*`: access to frames/diagnostics and borrowed traces.
  `cs_result_destroy` frees the result; the result survives stream destruction.
- Failures return a status and `cs_error`, without silent global state.
  Synchronous calls allocate memory; do not run them in a USB callback.

The trailing configuration fields and `cs_frame.header_errors` extend ABI v1
with size checks. The `tables_sha256` diagnostic member retains the
size and memory offset of the 65-character field. C/C++ consumers
must be recompiled with the current public names. The current ABI is v2:
acquisition arrays can contain up to 20 simultaneous FGB channels,
with corresponding telemetry, FFT markers, and FM audio selection.
Acquisition getters recognize legacy 10-channel layouts by output size and preserve
their channel, noise and capacity-counter offsets.
The FGB "max candidates" setting is saved in Settings: 10 by default,
from 1 to 20, applying to reception and playback, including with a validated profile.
On the command line: `--fgb-max-candidates N`.
`--fgb-exclude-band OFFSET_HZ DEVIATION_HZ` excludes candidate frequencies in an
inclusive center-relative band; repeat up to six times. The C API exposes these
as the optional `cs_config` tail fields `fgb_excluded_band_count` and
`fgb_excluded_bands`; older configuration sizes retain no frequency exclusions.
The optional ABI v2 tail field `center_frequency_hz` identifies the RF frequency
at baseband zero after mixing. Zero means unknown. Live reception supplies its
requested RF center; WAV decoding uses recorded center metadata only, not the
display's fallback center. Older configuration sizes retain an unknown reference.
FGB admission previews the eligible peaks before assigning slots. If they would
fill the configured budget, resolved narrow peaks take precedence over ambiguous
peaks on a broad spectral rise. Further ambiguous trials on a lobe are admitted only
while its count is below `max(1, max_candidates / 5)`, including existing trials
and peaks awaiting a slot. Resolved carriers are not subject to that quota.
Ambiguous trials get a soft 0..3 dB ranking bonus near the absolute
406.022..406.076 MHz nominal channels, spaced by 3 kHz, when the RF reference is
known. This never snaps the measured frequency or overrides PRE exclusions.
Nearby peaks are associated by their spectral shape rather than a fixed
2.8125 kHz exclusion. Up to 20 additional peaks can wait for an available
decoder, with strong peaks preferred; their retained I/Q is replayed when a
slot opens. Active decoders remain limited by `max_candidates`. The queue and
778 ms history are bounded, so peaks can expire or be displaced under sustained
congestion. A post-decode gate suppresses duplicate FGB results using protected
bits, header timing and measured carrier when available. It falls back to
candidate frequency when carrier estimation is unreliable, so very close
simultaneous transmissions cannot always be distinguished.
FGB BCH-invalid or over-limit results require a stable unmodulated preamble
within 1 kHz of the candidate and are suppressed within 750 ms and 6 kHz of
a valid FGB header. Invalid results are held for up to two seconds to account
for decoding and replay latency; valid results are not held by this filter.
Under congestion this is an admission trade-off, not a guarantee of recovering
every weak signal under an interferer or RF clipping.
FGB capacity rejections require a missed eligible candidate at least 15 dB above
the mean local spectral power at offsets +/-9..24 FFT bins (excluding the main
lobe), in addition to the normal temporal-rise threshold. Weak or diffuse
rejections do not light FGB CLP; SGB CLP is unchanged.
A weak FGB candidate never observed as strong can yield during its first 100 ms
to a strong peak within its frequency reservation, outside the main lobe and
at least 6 dB above its current bin. Other reservations and PRE exclusions still
apply; the same decoder slot is reused. Strong candidates are never replaced.
See [early weak candidate](samples/mobile-fgb-early-candidate.md).
Normal FGB synchronization still completes at 3900 discriminator samples. A
failed trial with Manchester modulation can also replay 222 ms of pre-trigger I/Q once,
from a shared history bounded to 778 ms. This recovers headers missed by delayed
acquisition; only an exact header and zero-error BCH checks may
replace the original result. Successful ordinary frames and acquisition counters
remain unchanged. This replay does not depend on strong-carrier ranking, which
can change with preroll or competing candidates. Strong candidates that fail
ordinary PLL and Manchester decoding can also try differential Manchester
integration at quarter-sample phase, without changing the 400 bit/s clock.
This final fallback requires an exact enabled header, at most one correction
across all applicable BCH checks, and at least two timings agreeing on the
protected word. Unprotected bits are not repaired or inferred.
If normal synchronization
fails, only a candidate observed at least 15 dB above its local spectral floor
can try one late-header recovery. Peak quality is monitored within +/-4 FFT bins
of the initial coarse frequency, so an early carrier flank does not mask a later
resolved peak. Complete 24-bit headers are searched progressively until about
600 ms after admission, allowing preamble starts up to roughly 540 ms. Each offset is
searched once; normal synchronization is not repeated. The header must match
exactly and its normal/self-test mode must be enabled. A sliding phase buffer retains PLL
state and absolute preamble timing; engineering traces stay within 4400 values.
The total trial cap is 900 ms from original admission; a strong carrier without
a matching header is released after the approximately 600 ms search deadline.
These limits are evaluated on processing blocks of approximately 6.94 ms.
BCH-1 is checked as soon as available, even when failed
frames are shown; invalid or over-limit BCH-1 stops the extension immediately.
Normal header/BCH limits, short user RunTime values, PRE exclusions and candidate
budgets remain unchanged. See [real-fgb](samples/real-fgb.md).

After a failed normal FGB header/BCH check, a strong candidate can retry using
the complex product of its Manchester half-symbol sums, with residual carrier
rotation removed. After the original retry fails, a second pass scores the full
24-bit header instead of its first 16 bits. A final coherent pass estimates local
carrier phase from the data-cancelling sums of 17 nearby Manchester symbols.
Each pass tries at most 17 nearby timing positions; at least two
must agree on the protected word, and conflicting valid words reject the retry.
Late-header recovery still requires an exact header. Existing header,
mode and BCH limits still apply. Complex history shares the bounded late-header
buffer and its sliding/reset behavior. Successful normal frames normally win.
For strong normal candidates using all three BCH-1 corrections, an exact
Manchester word supported by two timing positions can replace a possible
miscorrection. Without that exact confirmation, the ordinary result remains.
See [mobile FGB BCH miscorrection](samples/mobile-fgb-miscorrection.md).
The engineering phase trace remains the original PLL error, not a synthetic
trace made from the differential bits.

After SGB BCH failure on a quality-accepted candidate, recovery requires PRN
correlation >= max(70, twice the configured threshold). Up to three extra passes
use (phase gain, filter) = (current, 0), (1.6, 0.25), (2, 0.25), retaining
frequency gain, PRN alignment, quality and configured BCH limits. Recovery is
limited to one candidate per 0.8 s per PRN mode; ordinary detection continues
unchanged, including weak candidates and later successful normal passes.

If those passes fail, clipped PLL-stress peaks can propose joint I/Q polarity
boundaries, with three timing alignments. If those fail, one additional hypothesis
ranks boundaries by PLL stress divided by the preceding symbol's I/Q magnitude,
retaining the 24 strongest. Each hypothesis has at most 24 independent
boundary variables and 12 selected transitions. Exact BCH parity determines a
unique solution; dependent variables and conflicting alignment solutions are
rejected. Reconstruction accepts **zero BCH corrections only**, without a known
payload. Recovered I/Q signs follow the reconstructed raw decisions. This
recovers the multi-slip cases at 444 s and 459 s; no unrestricted polarity
search or lower quality gate is used.
Strong candidates rejected by quality or still failing BCH can also retry these
PLL profiles with frequency gain 1. Each retry retains the configured quality gate and is
accepted only with exact BCH parity, directly or after polarity reconstruction.
Quality-rejected retries have a separate 0.8 s limit per PRN mode.
Repeated PRN hits agreeing within two samples can also trigger one bounded
tracking recovery per 0.8 s per mode. It uses quarter-symbol feedback rather
than accumulated-symbol feedback, with phase gain 1.6 and filter 0.5, retaining
the configured frequency gain. At most six passes test the detected frequency
bin and its immediate neighbors, at half-sample and one-sample timing offsets.
If these fail, the same six trials can use frequency gain 1 to stabilize tracking
through fades across native platforms. Existing successful trials remain unchanged;
the recovery still runs at most once per 0.8 s per PRN mode.
The quality gate is always enabled and reconstructed words must have exact BCH parity.
An additional polarity hypothesis ranks the 24 least-confident boundaries using
the smaller of the adjacent symbols' I/Q magnitudes; the existing exact-parity
and transition-count limits still apply. If this fails, up to eight trials allow
one weak I/Q decision to coexist with polarity slips; conflicting reconstructed
words are rejected. That decision remains in the raw word and is reported as one
BCH correction. A fixed reversal of the pilot polarity is also tried without
adding free polarity variables. Nominal decoding is unchanged.
If these hypotheses fail, up to 26 additional hypotheses distribute the same
24 boundary variables across 12 distinct local amplitude minima. Neighboring
boundaries cover each fade; one neighborhood can move its left boundary back
one symbol, and the next-ranked minimum can replace the weakest selected fade.
This avoids spending the boundary budget on many adjacent weak symbols in the
same fade. Each solution still requires independent variables, at most 12
transitions and zero BCH corrections; conflicting reconstructed words are rejected.
Regression samples cover the bursts at 835.764 s and 840.764 s in
`capture-10-12-2026_19-56-29.wav`.
Both pass the Windows native regression with their validated playback profiles.
The exact APK engine on ARM also recovers both excerpts with the manual Player
defaults (DC removal enabled, 1000 ms noise preroll). Full replay of the unmodified
original capture from its beginning on ARM now also recovers both target bursts,
with exact words, no BCH corrections and no duplicate detections. All 38 previously
valid frames remain; the two targets and another SGB at 960.764 s bring the total
to 41. The separate reference capture retains its exact 79 valid frames.
The opt-in `stream-tests <sample-path> --player-dc` cases reproduce both excerpt
and parent-capture DC subtraction on ARM; they fail with the previous APK engine.
This Android Player validation does not establish equivalent manual-default
decoding on Windows or validated-profile decoding on ARM.
Fractional Player seeks are covered separately: real preceding-I/Q warmup keeps
the two target bursts decodable when playback starts away from zero.
See [mobile FGB fading](samples/mobile-fgb-fading.md) and
[mobile SGB multiple slips](samples/mobile-sgb-multiple-slips.md).
The additional regressions cover [deep FGB fading at 8 s](samples/mobile-fgb-deep-fading.md),
[FGB header timing at 35 s](samples/mobile-fgb-header.md), and
[SGB fading/slips at 459 s](samples/mobile-sgb-fading-slips.md).
FFTW plans require plan creation and batch calls to be serialized.

## ✅ Validation

```bat
ctest --test-dir build --output-on-failure
ctest --test-dir build -L samples --output-on-failure
ctest --test-dir build -L rtl --output-on-failure
npm run ui:test
npm run ui:build
```

The twenty validated captures are checked in batch, incremental, and worker modes against
documented expectations: protected words, corrections, and the absence of
additional distinct frames. BCH-2 values documented as invalid are reported;
expected values are never injected into the engine.
Additional tests cover the C contract, I/Q format equivalence, NCO continuity,
RTL registers, PLL, reconnection, USB errors, worker saturation, and shutdown.
UI tests include all twenty validated real-time playbacks through JSONL, including
the exact received/corrected real-fgb word with zero header/BCH corrections.
Acquisition tests also cover bounded late-header recovery, local spectral masking,
disabled/damaged headers, short frames, immediate BCH rejection, trace alignment,
and reset during an active extension.
