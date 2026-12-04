# Mobile FGB: fading at 68 s

Lossless crop of `capture-04-12-2026_09-32-51.wav`, recorded while driving near Toulouse.
PCM16 stereo I/Q, 921600 samples/s, acquisition center 406.050 MHz.
Source interval: [67.85416666666667, 69.38) s, samples [62534400, 63940608).
Crop SHA-256: `b79f2a8cc5d0444dc0873cdaf67d2678ed8b4d5aff3de34d18c930f1ab04682c`.
Original SHA-256: `51d92769860ebcf2d1a1c165c8d79e52f68bedb71b30e1601fb42b495f8c1e5f`.

Default PLL fails BCH-1. The strong-candidate Manchester differential fallback
recovers the orbitography frame with two BCH-1 corrections. Use the bundled
profile: FGB only, no DC removal, 2000 ms noise preroll.
Orbitography carries no BCH-2; its trailing bits are unprotected.

Expected raw: `FFFE2FCE3000000000800CBD0E4033808340`
BCH corrections: 2

```FFFE2FCE3000000000000DBD0E4033808340```
