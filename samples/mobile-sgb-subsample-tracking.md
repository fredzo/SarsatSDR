# Field SGB: half-sample tracking

Lossless crop of `capture-10-12-2026_19-56-29.wav` from the tablet.
PCM16 stereo I/Q, 921600 samples/s, acquisition center 406.050 MHz.
Source interval: [839, 842.2) s, samples [773222400, 776171520).
Crop SHA-256: `0d54f1edba3c6d16491b9f1bd65311b4bed41a67509ab4d6d6b709e0745fd6a8`.

The self-test SGB burst starts at 840.764 s, near 406.05086 MHz.
Nominal tracking detects it but fails BCH. Half-sample interpolation,
quarter-symbol PLL feedback and adjacent-symbol confidence recover the word
with exact BCH parity after bounded polarity reconstruction.
Use the bundled profile: SGB only, no DC removal or noise preroll.

Expected raw: `BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B`
BCH corrections: 0

```BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B```
