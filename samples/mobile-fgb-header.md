# Mobile FGB: partial-header timing trap at 35 s

Lossless crop of `capture-04-12-2026_09-32-51.wav`, recorded while driving near Toulouse.
PCM16 stereo I/Q, 921600 samples/s, acquisition center 406.050 MHz.
Source interval: [34.854166666666664, 36.38) s, samples [32121600, 33527808).
Crop SHA-256: `c32623c75cac17a2a4ef3e1eeef2b40cbc0af76040ee17f90984967aaa2e2714`.
Original SHA-256: `51d92769860ebcf2d1a1c165c8d79e52f68bedb71b30e1601fb42b495f8c1e5f`.

At approximately 406.034 MHz, scoring only the first 16 header bits selects a
false timing peak. The bounded differential retry scores the complete normal
and self-test headers, then retains the configured header/BCH limits and timing
agreement requirement. This self-test orbitography frame has one header error
and one BCH-1 correction. Orbitography trailing bits remain unprotected.
Use the bundled profile: FGB only, no DC removal, 2000 ms noise preroll.

Expected raw: `DFFED0CC310D3A31878E85A4E00E5A1E45B3`
BCH corrections: 1

```DFFED0CE310D3A31878E85A4E00E5A1E45B3```
