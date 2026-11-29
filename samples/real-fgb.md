### Frame content for `real-fgb.wav`

## 144 data bits
```111111111111111000101111100011100011111000000100100001000100111001111111110111111111111000110010011000100111011110000011111000001111011001101100```

## Hex data
```FFFE2F8E3E04844E7FDFFE32627783E0F66C```

## Data
* Frame mode: Normal
* Frame length: Long (144 bits)
* Protocol: Test Standard Location (14)
* Country: FRA(227) - France
* Hex ID: 1C7C09089CFFBFF
* Position: GPS not synchronized
* Expected BCH-1 and BCH-2: valid, zero corrections

## Recording and lossless crop

Source: `Download/SarsatSDR/capture-29-11-2026_23-15-31.wav` on the tablet.
The original recording is unchanged.

* Format: stereo I/Q, signed PCM 16-bit, 921600 complex samples/s.
* RF center: 406050000 Hz, preserved in the WAV `LIST/INFO/ICMT` metadata.
* Burst frequency: approximately 406.028 MHz.
* Original duration: 9.270833333 s.
* RF envelope bounds: approximately 6.271..6.969 s, rounded outward to 1 ms.
* Retained source interval: samples [5318554, 6883430), zero-based.
* Retained source times: 5.771000434..7.468999566 s.
* Cropped length: 1564876 complex samples, 1.697999132 s.
* Context: exactly 460800 samples (500 ms) before and after the annotated bounds.
* Burst bounds in this sample: 0.500..1.197999132 s.

PCM bytes are copied verbatim: no gain change, normalization, DC removal,
resampling, channel swap, or synthesized noise. Non-data WAV chunks are unchanged.

SHA-256:

* Original: `3eb1b7a655fa70260359b7712be4fd3750da6124a7ff9726b60d921dd2bb9912`
* Crop: `83ea51684e1059ce945c81948573d8f058b03b1e4f527d33ee1513f70c3965b3`

## Playback

This capture has a validated Player profile: FGB only, no DC removal, 2000 ms
noise preroll, and otherwise normal decoder defaults. The production decoder
recovers the exact received and corrected word above, with zero header errors
and zero BCH-1/BCH-2 corrections.

Decode the cropped file:

```bat
build\cospas-cli.exe decode --input samples\real-fgb.wav --fgb-only --noise-preroll-ms 2000 --json --verbose
```

## Original decoder limitation

Before the bounded recovery, the original recording failed with normal defaults.
Its target candidate
is acquired at 6.291666667 s, at an offset of -22162.5 Hz. Thus the relevant
candidate is admitted; missing decoder capacity or an RF-channel whitelist is
not the cause.

The actual 144-bit modulation begins around 6.6068 s, about 336 ms after the
first visible carrier, rather than the approximately 160 ms assumed by the
original timing window. The cause of this early carrier is not established.

After the channel FIR filters, the correct preamble is at discriminator offset
2283, or 317.083 ms after admission. The original synchronizer searched only
offsets 800..1199 at 7200 samples/s: 111.111..166.528 ms. It consequently
sliced the preceding carrier instead of the frame.

The original trial was also finalized at 3900 discriminator samples (541.667 ms), before
the end of the actual frame, which needs approximately 4875 samples from this
admission point. Increasing **FGB RunTime** to 950 ms alone does not help:
the 3900-sample finalization is independent of that setting.

## Diagnostic proof

A temporary native prototype:

* collected 6200 discriminator samples instead of 3900;
* searched all complete 144-bit windows from offset 800;
* used a 7000-sample buffer and `--fgb-runtime-ms 950`;
* left acquisition, PLL coefficients, header tolerance and BCH limits unchanged.

It recovered the exact expected raw and corrected words, with zero header errors
and zero BCH-1/BCH-2 corrections, from both the original and cropped recordings.
The crop also passed native CLI batch, 4093-sample streaming, and worker-queue
playback. The extended-window prototype was then removed and the production
CLI rebuilt.

This proves recoverability, but is not a production-ready solution: extending
every trial would occupy decoder slots longer, and 6200-sample engineering
traces exceed the current UI protocol's 4400-value bound.

## Implemented bounded recovery

The existing fast path for normal bursts is unchanged. On failure, progressively
search buffered phase for a later complete 24-bit preamble/sync header, rather
than assuming its position relative to the first energy rise. The search ends
around 600 ms after admission and accepts header starts up to roughly 540 ms;
each offset is examined only once. Limits are evaluated on processing blocks of
approximately 6.94 ms.

Only a candidate observed at least 15 dB above its surrounding spectral power
qualifies for extra time, with an exact 24-bit header and an enabled frame mode.
Peak quality is monitored within +/-4 FFT bins of the initial coarse frequency;
an early, still-weak carrier edge must not prevent a later resolved peak from
qualifying. The crop also decodes without explicit noise preroll.
The phase buffer is rebased once, retaining PLL state, absolute timing and
bit-start alignment, then only the missing payload is collected. The total trial
cap is 900 ms from original admission; this recording still needs only about
680 ms. A strong carrier without a matching header is released at the search
deadline instead of holding a slot for the entire 900 ms.

The buffer/engineering traces remain within the existing 4400-value contract.
BCH-1 is validated as soon as available. An invalid or over-limit BCH-1 stops
the extension immediately, including when display of failed frames is enabled.
Normal BCH limits, PRE exclusions, candidate-count limits and SGB behavior are
unchanged. Neither this payload nor its frequency is hard-coded into the engine.

Regression coverage includes the exact word in batch/stream/worker modes and
real-time JSONL playback, engineering-trace bounds/alignment, reset during an
extension, short/long delayed frames, spectral masking, disabled/damaged headers,
early BCH rejection, the 600 ms header-search/900 ms total bounds, reset while
waiting for a header, and short configured RunTime. Existing
weak/off-grid, adjacent-carrier, broadband/SGB interference and validated-capture
regressions remain in place.
