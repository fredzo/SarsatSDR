# Mobile SGB: long polarity inversion at 699 s

Lossless crop of `capture-04-12-2026_09-32-51.wav`, recorded while driving near Toulouse.
PCM16 stereo I/Q, 921600 samples/s, acquisition center 406.050 MHz.
Source interval: [698.8541666666666, 700.86) s, samples [644064000, 645912576).
Crop SHA-256: `61ed0db4e79b2ed1cf6143b165db1448fd4989edc43f7e67266a24d707da79ba`.
Original SHA-256: `51d92769860ebcf2d1a1c165c8d79e52f68bedb71b30e1601fb42b495f8c1e5f`.

The original PLL inverts protected bits 20..249. Bounded SGB fallback processing
recovers the self-test frame without BCH corrections.
Use the bundled profile: SGB only, no DC removal or noise preroll.

Expected raw: `BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B`
BCH corrections: 0

```BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B```
