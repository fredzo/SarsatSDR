# Field SGB: quarter-symbol tracking

Lossless crop of `capture-10-12-2026_19-56-29.wav` from the tablet.
PCM16 stereo I/Q, 921600 samples/s, acquisition center 406.050 MHz.
Source interval: [834, 837.2) s, samples [768614400, 771563520).
Crop SHA-256: `69353dd74b4e6c02e26d1c53fbd291af9e23cf0e1e9e779375dce3864bd031d7`.

The self-test SGB burst starts at 835.764 s, near 406.05086 MHz.
Nominal tracking detects it but fails BCH. Repeated PRN detection, a one-sample
timing adjustment and quarter-symbol PLL feedback recover the word with exact
BCH parity after bounded polarity reconstruction.
Use the bundled profile: SGB only, no DC removal or noise preroll.
Verified with the Windows and Ubuntu native decoders in batch, stream and worker
modes. Ubuntu requires the bounded frequency-gain-1 tracking retry after the
original trials fail. Android manual Player recovery is verified separately
on both this excerpt and the original long capture.

Expected raw: `BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B`
BCH corrections: 0

```BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B```
