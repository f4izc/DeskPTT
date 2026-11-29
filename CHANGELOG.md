# Changelog

## 1.4.0 — 2026-11-29

- **CI-V monitor (optional, Icom, read only)**: off by default, DeskPTT works exactly as before without it.
  New *CI-V monitor* card under *PTT settings* (Advanced view). Choose the radio model
  (**ID-5200**, address B8h, or *Other Icom* with a custom address, e.g. ID-5100), the CI-V port (the
  radio's own USB port or a CI-V cable on its DATA jack, never the PTT port) and the speed, then enable it:
  a separate **CI-V** window opens as soon as the radio answers (never with an invalid setup). It shows everything the ID-5200 CI-V reference lets a PC read:
  frequency, mode, band, dual watch, TX/RX, duplex and offset (TX frequency), tone / TSQL / DTCS / CSQL,
  S-meter, Po meter, squelch status, volume and squelch levels, RF power, mic and VOX gain, TX delay,
  D-STAR MY/UR/R1/R2 and TX message, DV receive status, last call received with its message, a heard list,
  GPS source and position, the last D-PRS position/object/item/weather and message, DV data settings and
  the radio's automatic outputs. DeskPTT only sends read commands: nothing is changed on the radio.
  The window is graphical: radio-style display, duplex strip RX → shift → TX, tone chips, segmented
  meters, gauges and switches for the radio settings, a D-STAR route MY → R1 → R2 → UR with a last-call
  card, a GPS compass and a D-PRS radar (distance and bearing from your position). The D-STAR, heard list
  and DV data parts appear only in DV mode, GPS only when a GPS source is set, D-PRS in DV once a station
  has been received. The ID-5200 preset uses 9600 bauds. Commands a radio refuses are no longer polled (listed in the frame log, *CI-V log* button). The main window shows the
  frequency and mode in a chip (Advanced view) or a summary line (Compact view); a click reopens the window.
  A *Display* setting puts the CI-V cards **in the main window** instead, on the left of the main cards
  (the window widens). In that mode the Compact view is a single column: the display and the S-meter on
  top, then the RX/TX levels and the PTT buttons, then a minimal D-STAR card in DV mode (MY → UR, the
  station on air, the last message received and the station heard before it). The full D-STAR card also shows
  the last message received, with its sender, next to the last call. The PTT hotkey keeps working while
  the CI-V display has the focus.

## 1.3.0 — 2026-11-26

- **DTMF keypad**: the new **DTMF** button, right of T-CALL, opens a phone-style keypad (0–9, `*`, `#`)
  for repeaters and connected hotspots (change room, trigger functions). A key keys the radio if needed
  and sends its tone while held; transmission ends 1.5 s after the last key. The keypad sits to the
  right of the buttons in the Advanced view and below them in the Compact view.
- **Voice enhancer** on transmit (off by default): 90 Hz high-pass, soft expander (background noise
  between words about 10 dB lower), bass boost (+5 dB shelf below 250 Hz) and light 3:1 compression.
  Peaks stay at about the same level, so the *Level to radio* setting does not need changing; quiet
  syllables come out louder.
- **Receive noise gate** (off by default): cuts the interface's background hiss when the radio receives
  nothing. The threshold (−60…−20 dB) shows as a white mark on the receive meter.
- Fix: restarting the transmit audio twice in a row (e.g. device change) could leave an orphaned copy of
  the microphone stream sending to the radio (doubled voice / echo). An overtaken start now closes what
  it opened.

## 1.2.0 — 2026-11-26

- **PTT through the GPIO pin of CM108-type sound cards** (CM108/CM119, SSS1621/1623, AIOC), for
  interfaces without a COM port: pick the sound card in *PTT port* (`CM108 GPIO — …`), then the pin in
  *Control line* (GPIO 1–4, **GPIO 3** by default). Tested with a Digirig Lite. The pin is released on
  open, close, port change, crash/reload and when the card is unplugged.
- The *Control line* list only shows the lines of the selected port type (RTS/DTR or GPIO).
- Changing the PTT port now drops PTT first.
- **Safety**: choosing *None* as PTT port is now remembered. Before, a single CP210x COM port (possibly
  another radio's CAT port) was selected again automatically at the next start. Automatic selection now
  only happens on a fresh install, before any choice.
- *Mute listening while transmitting* now closes the interface input entirely during TX (no USB audio
  stream in from the interface while the radio transmits); listening comes back with a short fade-in.
- Diagnostic tool: `DIAG_SECONDS` and `DIAG_MINHZ` options.

## 1.1.2 — 2026-11-26

- About window: author shown as "Steph F4IZC / N4IZC" (README and website credits updated too).

## 1.1.1 — 2026-11-26

- Generic wording in the app: "interface" instead of the Digirig brand (device labels, COM port, RTS,
  compact summary, About). Ports with a Silicon Labs CP210x chip are still marked with a ★.
- Website available in French: https://deskptt.f4izc.com/fr/ (screenshots refreshed).
- GitHub Actions updated to versions running on Node 24.

## 1.1.0 — 2026-11-25

- **Radio VOX mode** for interfaces that cannot key the radio: *About → Settings → Transmit control*.
  DeskPTT then never opens the COM port; the PTT button becomes **VOX / MUTE** and opens or mutes the audio
  sent to the radio, whose own VOX keys the transmitter. Follows the hold/toggle mode, TOT applies, and it
  always starts muted. COM port, control line and PTT tail are hidden in this mode.
- New *Settings* area in the About window (language, transmit control).

## 1.0.1 — 2026-11-25

- New DeskPTT icon: application, installer, shortcuts, taskbar, and in front of the name in the window header.
- Direct, permanent download link to the latest installer (`DeskPTT-Setup.exe`).
- README: supported platforms (Windows 10/11, macOS planned) and scope (audio + PTT, no CAT) up front.

## 1.0.0 — 2026-11-25

First public release.

- Receive: interface input → PC speakers/headset, volume, USB whistle filter (1–4 kHz notches + 3.4 kHz low-pass).
- Transmit: PC microphone → interface, level in dB, optional noise reduction.
- PTT on the COM port (RTS or DTR), hold or toggle mode, time-out timer, PTT tail.
- Global hotkey: keyboard key or mouse button, works whether or not DeskPTT has the focus.
- T-CALL: 1750 Hz tone call for repeater access.
- Advanced and Compact views; window height fitted to the content.
- English (default) and French interface; About window with license and disclaimer.
