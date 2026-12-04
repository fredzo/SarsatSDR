# Mobile FGB: missed frame at 338 s

Lossless crop of `capture-04-12-2026_09-32-51.wav`, recorded while driving near Toulouse.
PCM16 stereo I/Q, 921600 samples/s, acquisition center 406.050 MHz.
Source interval: [337.8541666666667, 339.38) s, samples [311366400, 312772608).
Crop SHA-256: `23899c5c8b43df095184db20cd854e0d700190b976264e9864d58655a27f2f09`.
Original SHA-256: `51d92769860ebcf2d1a1c165c8d79e52f68bedb71b30e1601fb42b495f8c1e5f`.

Default acquisition produces no valid frame. The strong-candidate Manchester
differential fallback recovers the orbitography word without BCH corrections.
Use the bundled profile: FGB only, no DC removal, 2000 ms noise preroll.
Orbitography carries no BCH-2; its trailing bits are unprotected.

Expected raw: `FFFE2FCE3000000000000DBD0E4033808383`
BCH corrections: 0

```FFFE2FCE3000000000000DBD0E4033808383```
