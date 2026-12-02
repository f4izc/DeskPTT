# DeskPTT — Work simplex and repeaters from your PC, with your real radio.

[![Build](https://github.com/f4izc/DeskPTT/actions/workflows/build.yml/badge.svg)](https://github.com/f4izc/DeskPTT/actions/workflows/build.yml)
[![Latest release](https://img.shields.io/github/v/release/f4izc/DeskPTT)](https://github.com/f4izc/DeskPTT/releases/latest)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Platform: Windows 10/11](https://img.shields.io/badge/Platform-Windows_10%2F11_x64-0078D6)](#download)
[![macOS: planned](https://img.shields.io/badge/macOS-planned-lightgrey)](#download)

*Works with most USB audio interfaces for radio that key PTT through a COM port or a CM108 GPIO pin.* — 🌐 **Website: [deskptt.f4izc.com](https://deskptt.f4izc.com/)**

![DeskPTT, advanced view](site/img/advanced.png)

> **At a glance**
> - 🖥️ **Runs on Windows 10 and 11** (64-bit). A **macOS version is planned**.
> - 🎙️ **Audio + PTT, no CAT control.** DeskPTT handles the sound in both directions and keys the transmitter;
>   it does not control the radio (frequency, mode, memories stay on the rig). Icom owners can add an
>   optional, **read-only CI-V monitor** (frequency, S-meter, D-STAR callsigns…).
>   That is all the vast majority of **VHF/UHF FM mobile and handheld transceivers** need:
>   any rig with a mic/speaker or data jack works, whether or not it has a CAT port.
> - 🔌 **Generic USB audio interface.** Any interface that appears in Windows as a USB sound card and keys
>   the radio either through a **COM port** line (RTS or DTR, e.g. a CM108-type sound chip + a USB-serial chip)
>   or through a **GPIO pin of the sound chip itself** (CM108/CM119, SSS1621/1623, AIOC — no COM port needed).
>   Without PTT keying, switch DeskPTT to **Radio VOX** mode and let the radio's VOX key the transmitter.

DeskPTT turns your PC into a multi-function headset mic for your FM rig, mobile or handheld, and works
with almost any audio interface. Plug in your interface, pick your audio devices, and you're on the air — no extra hand mic needed.

- **Receive**: route the radio audio to your speakers or headset, with volume control and a filter against USB whistle.
- **Transmit**: use your PC microphone with noise reduction and adjustable level to the radio.
- **PTT your way**: an on-screen button or a global hotkey (keyboard key or mouse side button) that works
  even when another app has focus. PTT is keyed through the interface's COM port (RTS/DTR) or the
  sound chip's GPIO pin (CM108 type).
- **Repeater-friendly**: a 1750 Hz tone call button, a time-out timer (TOT) and an adjustable PTT tail.
- **Radio VOX mode**: for interfaces that cannot key the radio, the PTT button becomes **VOX / MUTE** and
  opens or mutes the audio sent to the radio; the radio's own VOX does the keying.
- **Simple or detailed**: switch between the Compact and Advanced views.
- **CI-V monitor (Icom, optional, read only)**: see what the radio reports over CI-V — frequency, mode,
  S-meter, tones, power, D-STAR callsigns and heard list, GPS and D-PRS. See [CI-V monitor](#ci-v-monitor-optional).

Built by a ham, for hams. — Steph F4IZC / N4IZC

> 🇫🇷 Guide d'utilisation en français : [docs/GUIDE.fr.md](docs/GUIDE.fr.md)

---

## Download

**[⬇ Download DeskPTT for Windows (installer, .exe)](https://github.com/f4izc/DeskPTT/releases/latest/download/DeskPTT-Setup.exe)**

No build needed: download, run the installer, done. This link always points to the latest version.
Checksum, release notes and previous versions are on the
[releases page](https://github.com/f4izc/DeskPTT/releases/latest).

- **Platform**: Windows 10 and 11, 64-bit (x64). **macOS is planned**; Linux and Windows on ARM are not built yet.
- The installer is **not code-signed**, so Windows SmartScreen may say "Windows protected your PC".
  Click *More info → Run anyway*. You can check the file against the SHA-256 checksum published with each release.
- Every release is built from this repository's source code by GitHub Actions; the build log is public.

## Quick start

Windows names the interface from the PC's point of view: the interface's **"Microphone"** carries the sound
**coming out of** the radio, and its **"Speakers"** carry the sound **going into** the radio.

1. **Receive**: *Radio audio* = `Microphone (USB PnP Sound Device)`; *Computer speaker or headset* = where you want to listen.
2. **Transmit**: *Computer microphone* = your mic; *To the radio* = `Speakers (USB PnP Sound Device)`.
3. **PTT port**: the interface's COM port and the line that keys it (RTS on most interfaces).
   Ports with a Silicon Labs CP210x chip, common on these interfaces, are marked with a ★.
   Close other software that uses it (VARA, etc.): a COM port can only be open in one application at a time.
   Interface without a COM port? Pick its sound card in the same list (`CM108 GPIO — …`) and the GPIO pin
   that keys it (**GPIO 3** on most CM108 interfaces).
4. **Global hotkey**: *Assign…*, then press a key or a mouse side button (Esc cancels).
5. **Level to radio** (dB): the interface output drives the radio's *microphone* input, so it needs strong
   attenuation (−26 dB by default). Adjust by ear or with a second receiver.

| Setting | What it does |
|---|---|
| Mode | *Hold to talk* or *Toggle* (one press on, one press off) |
| TOT | Cuts transmission after N seconds (0 = never) |
| PTT tail | Delay between cutting the audio and releasing PTT, so the end of your words is not clipped |
| Mute listening while transmitting | Avoids hearing the radio's own audio in your headset during TX |
| USB whistle filter | Notch filters at 1, 2, 3, 4 kHz + 3.4 kHz low-pass against USB frame noise (on by default) |
| Noise gate | Cuts the background hiss of the interface when the radio receives nothing. Threshold −60…−20 dB, shown as a white mark on the receive meter: put it just above the hiss (off by default) |
| Voice enhancer | Transmit: 90 Hz high-pass, background noise between words lowered by about 10 dB, bass boost (+5 dB below 250 Hz), light 3:1 compression. Peaks stay about the same, quiet syllables come out louder (off by default) |
| T-CALL | Hold to transmit a 1750 Hz tone (repeater access); follows the *Level to radio* setting |
| DTMF | The **DTMF** button opens a phone-style keypad (0–9, `*`, `#`) for repeaters and connected hotspots (change room, trigger functions). Each key keys the radio if needed and sends its tone while held (150 ms minimum, first tone 300 ms after keying so the carrier is detected); transmission ends 1.5 s after the last key, so a sequence goes out in one transmission. Follows the *Level to radio* setting |
| Transmit control (About → Settings) | *PTT via the COM port* (default) or *Radio VOX*: DeskPTT then never opens the COM port; the **VOX / MUTE** button (and hotkey, following the *Mode*) opens or mutes the audio sent to the radio. Always starts muted. |

PTT is released automatically when the TOT expires, when the app closes or crashes, when the COM port or
CM108 sound card is unplugged, or when the PTT mode or port changes. RTS and DTR (or the GPIO pin) are
lowered as soon as the port opens.

> ⚠️ **CM108 GPIO**: unlike a COM port, the sound chip keeps its GPIO pin latched if DeskPTT is killed
> abruptly (Task Manager, power loss of the PC) while transmitting. Restarting DeskPTT or unplugging the
> interface releases it. Keep the radio's own time-out timer enabled as a last line of defence.

Settings are stored in `%APPDATA%\DeskPTT\settings.json`. The interface is in English by default; French
is available from the **i** (About) button.

**Windows tips**: don't make the interface your *default* Windows audio device (system sounds would go on
the air during TX), and set *Sound settings → Communications* to *Do nothing* so Windows doesn't duck
your audio.

## CI-V monitor (optional)

**Optional, Icom only, read only.** DeskPTT works exactly the same without it: leave it off if your rig is
not an Icom or if you don't need it. When enabled, DeskPTT only sends CI-V *read* commands: it never
changes anything on the radio and never keys it over CI-V (PTT stays on the interface).

**Setup** — *CI-V monitor* card, under *PTT settings* (Advanced view):

1. **Radio model**: **Icom ID-5200** (address B8h), or *Other Icom* with your radio's CI-V address in hex
   (e.g. an ID-5100's).
2. **CI-V port**: the radio's own USB port (*ID-5200 Serial Port*, Icom driver, *USB Connect* = *Serialport*)
   or a CI-V cable on its DATA jack. Never the PTT port.
3. **Speed**: 9600 bauds for the ID-5200 (on the DATA jack, match the radio's *CI-V DATA Baud Rate*).
4. **Display**: a *separate window*, or *in the main window* (the CI-V cards appear on the left).
5. Tick **Enable**: the display appears as soon as the radio answers, never with an invalid setup.

**What it shows**: a radio-style display (frequency, mode, band, dual watch, TX/RX), duplex and offset with
the TX frequency, active tones (TONE / TSQL / DTCS / CSQL), S-meter and Po meter, squelch, volume and
squelch levels, RF power, mic and VOX gain, TX delay; for D-STAR: the MY → R1 → R2 → UR route, TX message,
DV status, last call and last message received, heard list; GPS position, last D-PRS received (radar with
distance and bearing), DV data settings. Cards appear only when relevant (D-STAR in DV mode, GPS when a
source is set). Commands your radio refuses are skipped.

**Compact view** (cards in the main window): a single column with the display and S-meter, the RX/TX
levels and PTT buttons, and in DV mode a minimal D-STAR card (MY → UR, the station on air, the last
message and the station heard before it). The PTT hotkey keeps working when the CI-V display has focus.

Only the MAIN band can be read over CI-V. Tested with an ID-5200; other Icom rigs may answer a subset of
the commands.

## Tested hardware

"Tested OK" means the hardware works with DeskPTT: audio in both directions and PTT. It is **not** a
guarantee of audio quality: see [noise and whistles](#noise-and-whistles) below the table.

| Type | Model | PTT / connection | Result |
|---|---|---|---|
| Interface | [Digirig](https://digirig.net/) Mobile, first generation | COM port (Silicon Labs CP210x), RTS line | ✅ Tested OK |
| Interface | Digirig Lite | CM108 GPIO (C-Media CM119-type chip), GPIO 3 | ✅ Tested OK |
| Interface | Yaesu SCU-17 (with an Icom ID-5200) | COM port (the *Standard* one of its two ports), RTS line | ✅ Tested OK |
| Transceiver | Icom ID-5200 | Through the interface | ✅ Tested OK |
| Transceiver | Icom ID-52 Plus | Through the interface | ✅ Tested OK |

DeskPTT is not specific to this hardware: most interfaces built the same way (USB sound card plus a COM
port line or a CM108-type GPIO) should work.

### Noise and whistles

Every station is different. Depending on your setup and environment (PC, USB ports and hubs, cables,
ground loops, power supplies, the radio's own USB link, RF pickup, drivers…), hiss, hum or whistles can
appear, from many possible causes that DeskPTT cannot control. The receive filters, the noise gate and
the voice enhancer help, but they cannot fix every case.

**Field note (TX whistle)**: on the author's station (radio also connected to the PC by its own USB
cable, cooling fan running during TX), a constant whistle was once added to the transmitted audio,
independent of DeskPTT's level and present as soon as audio flowed through the interface. Changing the
interface on the same PC, radio and cables made it almost disappear. This says more about how that
particular station is wired than about any product. If you hear a whistle on TX that the *Level to radio*
slider does not change, it is added after DeskPTT: try another interface or USB port, check for a ground
loop (USB isolator, a single USB link to the radio) and the mic driver.

## Build from source

Requirements: Windows 10/11 x64, [Node.js](https://nodejs.org/) 22 LTS, Git.

```powershell
git clone https://github.com/f4izc/DeskPTT.git
cd DeskPTT
npm ci
npm start           # run the app
npm run notices     # regenerate THIRD_PARTY_NOTICES.md
npm run dist        # build dist\DeskPTT-Setup-x.y.z.exe
```

Releases are produced by [GitHub Actions](.github/workflows/build.yml): push a tag `vX.Y.Z` (matching
`version` in `package.json`) and the workflow builds the installer and attaches it, with its SHA-256
checksum, to a GitHub release. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for the architecture and
the known pitfalls.

## Contributing

Issues and pull requests are welcome. By contributing, you agree that your contributions are licensed
under the Apache License 2.0, like the rest of the project.

## License

DeskPTT is free software, licensed under the [Apache License 2.0](LICENSE).
Copyright 2026 Stephane Tauziede (F4IZC). See [NOTICE](NOTICE).

The binary also contains third-party software under its own licenses, listed with their full texts in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Notably, the global hotkey relies on **libuiohook**,
licensed under the **LGPL-3.0-or-later**: its source code is available upstream (links below), and the
compiled module can be replaced in the installation folder.

## Disclaimer

Experimental software for licensed radio amateurs, provided "as is", without any warranty. You alone are
responsible for how you use it: your station, your transmissions, compliance with your licence and local
regulations, and any damage, interference or malfunction that may result. By using it, you accept that the
author bears no liability whatsoever.

## Credits and sources

DeskPTT stands on the shoulders of these free and open-source projects and resources:

**Runtime (shipped in the installer)**

| Project | Role in DeskPTT | License |
|---|---|---|
| [Electron](https://www.electronjs.org/) — [source](https://github.com/electron/electron) | Desktop application framework | MIT |
| [Chromium](https://www.chromium.org/) (embedded in Electron) | Web Audio API, `getUserMedia`, `AudioContext.setSinkId` for audio routing | BSD-3-Clause and others |
| [Node.js](https://nodejs.org/) (embedded in Electron) | JavaScript runtime of the main process | MIT |
| [Node SerialPort](https://serialport.io/) — [source](https://github.com/serialport/node-serialport) | COM port access, RTS/DTR control for PTT | MIT |
| [node-hid](https://github.com/node-hid/node-hid) | USB HID access, GPIO PTT on CM108-type sound cards | MIT or X11 |
| [HIDAPI](https://github.com/libusb/hidapi) (inside node-hid) | Native HID library | BSD-3-Clause (one of its license options) |
| [uiohook-napi](https://github.com/SnosMe/uiohook-napi) | Global keyboard / mouse hotkey | MIT |
| [libuiohook](https://github.com/kwhat/libuiohook) (inside uiohook-napi) | Native system-wide input hook | LGPL-3.0-or-later |
| Small helper packages (`debug`, `ms`, `node-gyp-build`, `node-addon-api`…) | Dependencies of the above | MIT |

**Build and distribution tools**

| Project | Role | License |
|---|---|---|
| [electron-builder](https://www.electron.build/) — [source](https://github.com/electron-userland/electron-builder) | Packaging | MIT |
| [NSIS](https://nsis.sourceforge.io/) | Windows installer | zlib/libpng |
| [GitHub Actions](https://github.com/features/actions) and the [`actions/checkout`](https://github.com/actions/checkout), [`actions/setup-node`](https://github.com/actions/setup-node), [`actions/upload-artifact`](https://github.com/actions/upload-artifact) actions | Free CI builds and releases | MIT (actions) |
| [GitHub CLI](https://cli.github.com/) — [source](https://github.com/cli/cli) | Publishing releases | MIT |

**Hardware, standards and documentation**

- Hardware used for testing: see [Tested hardware](#tested-hardware).
- CM108 GPIO output report format as used by [Direwolf](https://github.com/wb2osz/direwolf) and
  [Hamlib](https://github.com/Hamlib/Hamlib) (C-Media CM108 datasheet: GPIO data, then GPIO direction).
- 1750 Hz tone-burst repeater access, as commonly used on IARU Region 1 FM repeaters.
- [MDN Web Docs](https://developer.mozilla.org/) — Web Audio API (`BiquadFilterNode`, `AnalyserNode`, `OscillatorNode`)
  and Media Capture references.
- The 1 kHz USB "whistle" diagnosis is based on the USB full-speed frame rate (one frame per millisecond,
  [USB 2.0 specification](https://www.usb.org/document-library/usb-20-specification)).

**Development**

- Developed by Steph F4IZC / N4IZC, vibe-coded with [Claude](https://www.anthropic.com/claude) (Anthropic) in Claude Code.

Digirig, Icom, Yaesu, VARA and Windows are trademarks of their respective owners. DeskPTT is an independent project
and is not affiliated with or endorsed by them.
