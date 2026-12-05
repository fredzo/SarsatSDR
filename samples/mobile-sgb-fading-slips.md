# Mobile SGB: fading and polarity slips at 459 s

Lossless crop of `capture-04-12-2026_09-32-51.wav`, recorded while driving near Toulouse.
PCM16 stereo I/Q, 921600 samples/s, acquisition center 406.050 MHz.
Source interval: [458.8541666666667, 460.86) s, samples [422880000, 424728576).
Crop SHA-256: `26adb503d87da777390e4718afe5d2adf0ef9fcbe294eabd16886019df51e6ce`.
Original SHA-256: `51d92769860ebcf2d1a1c165c8d79e52f68bedb71b30e1601fb42b495f8c1e5f`.

At approximately 406.051 MHz, repeated fading causes multiple joint I/Q polarity
slips. Clipped PLL-stress peaks alone miss boundaries and exceed the 24-variable
budget. A final bounded hypothesis ranks boundaries using PLL stress divided by
the preceding symbol's recovered magnitude. On the 1.6 / 0.25 PLL retry, exact
BCH parity selects transitions at data-symbol positions 13, 21, 24, 69 and 104.
Reconstruction accepts zero BCH corrections only; no reference payload is used.
The recovered word also matches an independent boundary hypothesis on the
unfiltered PLL and valid repetitions elsewhere in the original recording.
Use the bundled profile: SGB only, no DC removal, no noise preroll.

Expected raw: `BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B`
BCH corrections: 0

```BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B```
