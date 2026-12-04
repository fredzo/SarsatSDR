# Mobile SGB: PLL recovery at 150 s

Lossless crop of `capture-04-12-2026_09-32-51.wav`, recorded while driving near Toulouse.
PCM16 stereo I/Q, 921600 samples/s, acquisition center 406.050 MHz.
Source interval: [149.85416666666666, 151.86) s, samples [138105600, 139954176).
Crop SHA-256: `46049a3adc58de6f005e512315d466f9e0422134f3abd31d67e2e5e585399eb8`.
Original SHA-256: `51d92769860ebcf2d1a1c165c8d79e52f68bedb71b30e1601fb42b495f8c1e5f`.

The original PLL inverts 42 consecutive protected bits. A bounded alternate
PLL pass recovers the normal-PRN frame without BCH corrections.
Use the bundled profile: SGB only, no DC removal or noise preroll.

Expected raw: `3FFFE1A738C95C7BE00BD8BE00000000001FFFF0FFFF7FFFEF0470400A448FD`
BCH corrections: 0

```3FFFE1A738C95C7BE00BD8BE00000000001FFFF0FFFF7FFFEF0470400A448FD```
