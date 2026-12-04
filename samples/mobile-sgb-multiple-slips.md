# Mobile SGB: multiple polarity slips at 444 s

Lossless crop of `capture-04-12-2026_09-32-51.wav`, recorded while driving near Toulouse.
PCM16 stereo I/Q, 921600 samples/s, acquisition center 406.050 MHz.
Source interval: [443.8541666666667, 445.86) s, samples [409056000, 410904576).
Crop SHA-256: `9d1368af1fff261a0102522b0d86c925c8d9fa496bb619e50046780496db10ab`.
Original SHA-256: `51d92769860ebcf2d1a1c165c8d79e52f68bedb71b30e1601fb42b495f8c1e5f`.

The original PLL produces three inverted payload runs (116 protected bits);
ordinary BCH cannot repair them. Bounded reconstruction selects joint I/Q
polarity transitions from measured PLL stress and exact BCH parity, never from
this expected payload. Reconstruction requires zero BCH corrections.
Use the bundled profile: SGB only, no DC removal or noise preroll.
Raw output denotes the reconstructed demodulation decisions, not the initial
failed PLL word. Recovered I/Q signs follow those decisions.

Expected raw: `BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B`
BCH corrections: 0

```BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B```
