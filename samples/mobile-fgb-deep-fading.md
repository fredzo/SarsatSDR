# Mobile FGB: deep fading at 8 s

Lossless crop of `capture-04-12-2026_09-32-51.wav`, recorded while driving near Toulouse.
PCM16 stereo I/Q, 921600 samples/s, acquisition center 406.050 MHz.
Source interval: [7.854166666666667, 9.38) s, samples [7238400, 8644608).
Crop SHA-256: `7d21d6772e77dada893c5354b9b1d3d7ef00303be422f392b32032de2874670f`.
Original SHA-256: `51d92769860ebcf2d1a1c165c8d79e52f68bedb71b30e1601fb42b495f8c1e5f`.

At approximately 406.022 MHz, fading defeats the default PLL and differential
Manchester decisions. The bounded coherent retry estimates carrier phase from
the sums of nearby Manchester halves and recovers BCH-1 with three corrections.
At least two nearby timing positions must agree on the protected word.
Orbitography carries no BCH-2; trailing bits remain unprotected.
Use the bundled profile: FGB only, no DC removal, 2000 ms noise preroll.

Expected raw: `FFFE2FCE3000006004000DBD0E4033808330`
BCH corrections: 3

```FFFE2FCE3000000000000DBD0E4033808330```
