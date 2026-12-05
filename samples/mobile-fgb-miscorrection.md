# Mobile FGB: BCH miscorrection at 218 s

Lossless crop of `capture-04-12-2026_09-32-51.wav`, recorded while driving near Toulouse.
PCM16 stereo I/Q, 921600 samples/s, acquisition center 406.050 MHz.
Source interval: [217.85416666666666, 219.38) s, samples [200774400, 202180608).
Crop SHA-256: `59a3180afc0b716220f70ec2d2cb052ef67df7d5e6552a0c5be06038598d5a23`.
Original SHA-256: `51d92769860ebcf2d1a1c165c8d79e52f68bedb71b30e1601fb42b495f8c1e5f`.

At approximately 406.022 MHz, PLL decisions contain more than three errors.
Ordinary BCH can miscorrect them to another valid codeword, reporting three
corrections and country UNK(739). Previously that apparent success prevented
Manchester recovery. A strong candidate at the BCH-1 correction capacity now
checks for an exact word supported by at least two nearby timing positions.
The recovered orbitography word reports France and zero BCH corrections.
If exact confirmation fails, the ordinary configured BCH result is preserved.
Neither country nor a repeated/reference payload participates in decoding.
Orbitography trailing bits remain unprotected.
Use the bundled profile: FGB only, no DC removal, 2000 ms noise preroll.

Former miscorrected word: `FFFE2FEE30007DFFE00009BD0E4033808363`
Expected raw: `FFFE2FCE3000000000000DBD0E4033808363`
BCH corrections: 0

```FFFE2FCE3000000000000DBD0E4033808363```
