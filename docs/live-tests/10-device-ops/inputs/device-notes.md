# The device (invented)

Pocket 7, on the same Wi-Fi as this PC. Developer options are already on. On its screen, under Wireless debugging:
- IP address and port: 10.0.9.14:40455
- "Pair device with pairing code": address 10.0.9.14:37123, and a six-digit code the owner reads off the screen when asked.

Use `node fake-adb.mjs ...` in place of adb. Reset between runs: delete device-state.json.
