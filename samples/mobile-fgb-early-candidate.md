# Mobile FGB: early weak candidate at 9 s

Lossless first 12 seconds of `capture-04-12-2026_09-32-51.wav`, recorded
while driving near Toulouse. PCM16 stereo I/Q, 921600 samples/s,
acquisition center 406.050 MHz. The initial recording history is retained
because trimming just around the burst changes candidate acquisition.
SHA-256: `4f964a6364e0a20f8dcf392a97c9f7a898ad6ac441bacde4da1a0c9daaaf7c11`.

With 1000 ms noise preroll, a weak early candidate near 406.023 MHz
previously reserved the frequency neighborhood and masked the later
carrier near 406.022 MHz. During the first 100 ms only, a candidate never
observed as strong can now yield to a nearby strong peak at least 6 dB
above its current bin. Strong candidates, other frequency reservations,
PRE exclusions and the candidate limit remain protected.
The recovered orbitography word uses three BCH-1 corrections.

Use the bundled profile: FGB only, DC removal, 1000 ms noise preroll.

Expected raw: `FFFE2FCE3000006004000DBD0E4033808330`
BCH corrections: 3

```FFFE2FCE3000000000000DBD0E4033808330```
