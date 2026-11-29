# Backlog

Future features and ideas for DeskPTT, roughly by priority. Move an item to `CHANGELOG.md` once shipped.
Safety rule for every item: anything that can key the transmitter must fail to "PTT off".

## Planned

### macOS version
Electron build for macOS (Apple Silicon + Intel): signing/notarization, Accessibility permission for the
global hotkey, serial port naming (`/dev/cu.*`), device labels, a `.dmg` built by GitHub Actions on `macos-latest`.

### CI-V, next steps (Icom)
The read-only monitor shipped (see `CHANGELOG.md`). Next, in this order:
- Receive gate driven by the radio's squelch (`15 01`): RX audio only passes while the radio's squelch is
  open, no threshold to set.
- TX confirmation: warn when DeskPTT holds PTT but the radio reports RX (`1C 00`), and the other way round.
- Control (writes, opt-in): AF volume, squelch, RF power, frequency entry and favourites (no CI-V command
  recalls a memory channel), repeater setup (duplex, offset, tone), D-STAR UR field for reflector commands.
  Never key the transmitter over CI-V (`1C 00 01` does not drop if DeskPTT crashes).
- Share one COM port between PTT (RTS) and CI-V (TXD/RXD), for interfaces whose CAT jack is wired to the
  radio's DATA jack.
- Known model presets (ID-5100, ID-4100, ID-52 Plus…) once their address and command set are checked.

## Ideas

- Windows on ARM64 build (prebuilds exist for both native modules; add `--arm64`, test).
- Linux port (no global hook under Wayland, device naming).
- Code signing for the Windows installer (avoid the SmartScreen warning).
- French screenshots for the French website (today they show the English UI).
- CM108 GPIO: pins 5–8 (CM119), and matching the HID device to the selected sound card automatically.

## Not planned

- Multi-brand CAT control (Kenwood, Yaesu…): DeskPTT stays audio + PTT, with an optional Icom CI-V module.
  Hamlib / flrig cover other brands.
- CTCSS / tone squelch: handled by the radio.
