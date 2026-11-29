# DeskPTT — Development notes

## Architecture

```
main.js            Electron main process
                   - settings (JSON in %APPDATA%\DeskPTT, migration from the old "PC Radio" name)
                   - COM port (serialport): PTT on RTS or DTR, lowered on open/close/crash
                   - CM108 GPIO (node-hid): PTT on GPIO 1–4 of a CM108-type sound card, path "hid:<path>"
                   - PTT state machine: hold / toggle, T-CALL, TOT timer, PTT tail
                   - global hotkey (uiohook-napi) + keys forwarded by the window (see pitfalls)
                   - window sizing: fit the window height to the content (no scrollbar)
                   - optional CI-V window (civ.html) and its monitor (civ.js)
civ.js             CI-V monitor (Icom), READ ONLY: framing, polling queue, decoders, heard list
preload.js         contextBridge API "window.radio" (the renderer has no Node access)
renderer/
  index.html       UI markup; static texts carry data-i18n keys
  i18n.js          EN/FR strings, t(), applyStaticText(), tMsg() for main-process messages
  app.js           device lists, Web Audio routing, meters, PTT/T-CALL buttons, views, About
  style.css        dark theme, Advanced / Compact views
  civ.html, civ-window.js, civ.css   CI-V window (same preload, same i18n)
tools/
  civ-sim/sim-port.js  simulated ID-5200 on a fake serial port (DESKPTT_CIV_SIM=1, port "SIM-ID5200")
  gen-third-party.js   writes THIRD_PARTY_NOTICES.md from the production dependency tree
  diag-usb-noise/      standalone Electron script: measures the dominant tones on the interface input
.github/workflows/build.yml   CI build on every push, GitHub release on tags v*
```

### Audio graph (renderer/app.js)

- **RX**: `getUserMedia(interface input)` → notch 1/2/3/4 kHz (Q 8) → low-pass 3.4 kHz → noise gate →
  volume → mute → `AudioContext({ sinkId: headset })`. The meter is tapped before the gate (so the hiss
  stays visible to set the threshold). The gate is an AudioWorklet (`renderer/rx-gate-worklet.js`, audio
  thread, so it keeps working with the window minimized): peak detector, opens in ~3 ms above the
  threshold, closes 6 dB below it after a 300 ms hold with an 80 ms release. If the module fails to
  load, RX works without it.
- **Voice enhancer** (TX, `makeEnhancer`, setting `txEnhance`): dry and wet branches in parallel,
  switched by a few-ms crossfade. Wet = high-pass 90 Hz → the same gate worklet used as a soft expander
  (threshold −50 dBFS, `floor` −18 dB) → low-shelf +5 dB @ 250 Hz → `DynamicsCompressor` (−26 dB, 3:1,
  knee 10). Chromium adds automatic makeup gain (about +8.5 dB at low level): measured at 1 kHz,
  −40 → −31.5, −10 → −8.8, −3 → −6.3 dBFS, and noise at −60 → −69.5 dBFS. Peaks stay close to the dry
  level, so the TX level calibration still holds. With *Mute listening while transmitting* on, the whole RX
  chain (capture included) is closed during TX and reopened with a short fade-in after `tailMs + 400 ms`
  (`rxGen` discards a `startRx()` overtaken by a newer one); with it off, the chain stays open.
  The notches/low-pass switch to all-pass / 20 kHz when the USB whistle filter is off.
- **TX**: `getUserMedia(PC mic)` → mic gain (0 during T-CALL) → voice enhancer ┐
  `OscillatorNode 1750 Hz` → tone gain (0.35 during T-CALL) ┤
  DTMF: 2 oscillators (0.16 low group, 0.2 high group) → dtmf gain ┴→ level (dB) → PTT gate → `AudioContext({ sinkId: interface })`.
  The meter shows the mic level *before* attenuation.
- Each chain uses its own `AudioContext` so that each can target a different output device.
- Processing is disabled on purpose (`echoCancellation`, `autoGainControl` off; `noiseSuppression` optional).

### PTT

All presses go through `pttPress/pttRelease` (idempotent) or `tcallPress/tcallRelease` in `main.js`.
`setPtt(on)` raises the line immediately; on release the audio gate closes at once and the line drops
after `tailMs`. Any crash, reload, window close or COM port loss forces PTT off.

**DTMF** (renderer, `dtmfDown/dtmfUp`): a key keys the radio through `tcallPress` when PTT is off (the
DTMF pad then "owns" PTT), schedules the tone on the audio clock (300 ms lead after keying, 150 ms
minimum) and mutes the mic; `tcallRelease` is sent 1.5 s after the last key. Any PTT drop from elsewhere
(`ptt-state` off: TOT, PTT release, port loss) resets the pad. Pressing T-CALL during the hang takes
over the PTT ownership.

**CM108 GPIO**: `listPorts()` appends the HID devices of known sound chips (C-Media VID `0d8c`, SSS `0c76`,
AIOC `1209:7388`; other USB codecs such as the IC-7300's are left out) with a `hid:` path. `writeLine()`
then writes the output report `[0x00 report id, 0x00, data, direction, 0x00]`, bit = pin − 1 (same order as
Direwolf/Hamlib; verified on a Digirig Lite, GPIO 3). The pin is written low on open, close, port or line
change, renderer crash/reload and `uncaughtException`; device loss is detected by the HID read loop
(`error` event). Residual risk: if the main process is killed, the chip keeps the pin latched.

### CI-V monitor (civ.js)

Source: Icom *ID-5200A/E CI-V Reference Guide*. Frame `FE FE <to> <from> <cmd> [sub…] [data] FD`; the PC
is `E0`, the radio `B8` (ID-5200) or the custom address. Settings `civEnabled`, `civModel`
(`id5200` | `custom`), `civAddr`, `civPort`, `civBaud`.

- **Read only by construction**: the only frames ever built are the entries of `READS`, all without a data
  area (a CI-V command without data reads). Never add a write there; writes belong to a separate,
  opt-in path (see `BACKLOG.md`). The port is opened with RTS/DTR lowered right away, and the PTT port is
  refused as CI-V port.
- One request at a time (`pump()` every 40 ms): the most overdue entry, 400 ms timeout. Rates: fast
  0.3 s (S-meter, squelch, TX, DV status, Po while TX), mid 1 s (frequency, mode, band, last DV call and
  message), slow 5 s (everything else). After 4 timeouts the radio is marked "not responding" and polling
  slows to 2 s; a command refused 3 times (`FA`) is dropped and listed (custom models).
- Replies are matched by prefix (`DECODERS`, longest prefix first); frames sent by the radio on its own
  ("CI-V Transceive" `00`/`01`, auto outputs `20 xx 01`) go through the same decoders. Our own echo
  (`from == E0`) is ignored. BCD: frequency 5 bytes little-endian (1 Hz), offset 3 bytes LE (100 Hz),
  levels `00 00…02 55` big-endian, tones `00 | 100/10 Hz | 1/0.1 Hz`, positions as in the reference
  (`dd mm.mmm`, last nibble N/E = 1), `FF` = no data.
- State is pushed to both windows (`civ-state`, at most every 80 ms; a debounce would never fire because
  replies arrive continuously) and status on `civ-status`. A lost port (radio off) is retried every 3 s.
- The CI-V window fits its height to the content like the main window (ResizeObserver → `civ-fit-height`);
  closing it keeps the monitor running, closing the main window closes it.
- The CI-V window relays keys and mouse buttons to `window-input` like the main window (the system hook
  gets nothing while a DeskPTT window has the focus), so the PTT hotkey keeps working there.
- CI-V settings live in a card under *PTT settings* (Advanced view, `.card.settings`). The window opens
  only on the radio's first answer after enabling or at startup (`civAutoOpen` in main.js), and the
  chip reopens it only while the radio answers; the Enable box stays grey until a port other than the PTT
  port is chosen. Height budget of the main window on 1080p: ~993 px of content (Advanced view with the
  error banner: ~980 px): re-measure after adding anything to it.
- Docked display (`civDisplay: 'docked'`): civ.html is loaded in an iframe (`#civFrame`,
  `?docked=1&view=…`) left of the main column; the main window has `nodeIntegrationInSubFrames` so the
  preload exposes `window.radio` in the iframe, and main.js reaches it with `sendFrames()`
  (`framesInSubtree`). `setDock()` widens the window by `DOCK_W[view]`; `applyView` subtracts/adds it.
  Messages: iframe → parent `{type:'civ-height', h}` (parent `fitWindow` takes the max of both columns),
  parent → iframe `{type:'civ-view', view}` (Compact = `body.mini`: LCD and S-meter only).
  Compact view is one column (`DOCK_W.compact = 0`, `.layout` in column): `#civFrame` above the main
  column, a second iframe `#civFrameDv` (`?part=dv`, `#cardDvMini` only, height 0 outside DV) below it.
  The iframe header (log button) is hidden. Iframe navigation also fires `did-start-navigation` →
  `forcePttOff` (harmless, fail-safe).
- Every CI-V read applies to the MAIN band only; the SUB band cannot be read. Never switch bands
  (`07 D0/D1`) to read it: it is a write and changes the transmitting band.
- CI-V window layout: 3-column grid (`dense` flow), cards shown by state — D-STAR, heard list and DV data
  in DV mode only, GPS when `gpsSelect` is set, D-PRS in DV once one was received; the frame log is a
  hidden card toggled from the header. Everything is built with classes and SVG attributes: the CSP
  (`style-src 'self'`) blocks inline `style=` in innerHTML (setting `el.style` from JS is fine). With all
  cards visible (DV + GPS + D-PRS) the window must stay under ~990 px high (1080p work area): re-check with
  the simulator (`DESKPTT_CIV_SIM=dv`, both D-PRS variants) after layout changes.

## Pitfalls already solved (keep these in mind)

1. **Windows raises RTS/DTR when a COM port is opened** → the radio would key up. `openPort` lowers both
   right after opening.
2. **The global hook receives nothing while the DeskPTT window has the focus** (Windows + uiohook in
   Electron). The renderer therefore listens to `keydown/keyup/mousedown/mouseup` and forwards them
   (`window-input` IPC, DOM `code` → uiohook keycode mapping). Because a press can arrive from both
   sources, press/release are idempotent and a just-captured key is "swallowed" until released (3 s max).
   When testing with injected keys (`keybd_event`), pass the **scan code**, otherwise Chromium reports an
   empty `KeyboardEvent.code`.
3. **1 kHz whistle on the interface input**: USB full-speed frame noise picked up by the USB audio codec
   (measured: 1000 Hz + harmonics, about −54 dBFS). Handled by the RX filters.
4. **The interface output drives the radio's microphone input**: the TX level is in dB, −26 dB by default.
5. **Windows may make the interface the default audio device**: device auto-detection never picks a
   Digirig-like or virtual device (VB-Cable…) for the headset side.
6. **Node.js 26 + Electron 33 install script**: `extract-zip` fails silently, leaving
   `node_modules/electron/dist` empty. Use Node 22 LTS (as the CI does), or unzip
   `%LOCALAPPDATA%\electron\Cache\…\electron-vX-win32-x64.zip` into `node_modules\electron\dist` and
   create `node_modules\electron\path.txt` containing `electron.exe`.
7. **electron-builder on Windows**: `npmRebuild: false` (the native modules are N-API prebuilds, no
   compiler needed). The executable is edited (icon, version info) with rcedit from the winCodeSign
   archive; it is not code-signed. Extracting that archive needs symlink privileges (fine on GitHub
   runners). Locally, without Developer Mode or admin rights, extract it once by hand, skipping the
   macOS part:
   `node_modules\7zip-bin\win\x64\7za.exe x -y -snld "-x!darwin" %LOCALAPPDATA%\electron-builder\Cache\winCodeSign\<n>.7z -o%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0`
   - **Icons**: the source is `build/icon.svg` (copied to `renderer/icon.svg` for the header).
     After changing it, run `node_modules\electron\dist\electron.exe tools\gen-icons` to regenerate
     `build/icon.ico` (16–256 px) and `build/icon.png` (window icon), and commit them.
8. **npm 11+** blocks install scripts unless allowed: see `allowScripts` in `package.json`.

## Testing without keying the radio

- Set the COM port to *None* in the app, or in settings.json `serialPath: null` **with `portChosen: true`**
  (or a fictitious port such as `COM99`) — audio still flows, PTT only gates the audio. A fresh profile
  without `portChosen` auto-selects the only CP210x port it finds, which may be another radio's CAT port. This also applies to CM108 sound cards: selecting one writes its pin low, but
  never press PTT in an automated test while it is selected.
- CI-V without a radio: `$env:DESKPTT_CIV_SIM = "1"`, start DeskPTT, pick the port `SIM-ID5200` (a
  simulated ID-5200 answering every read; `22 03` is refused on purpose to exercise the "unsupported" path).
- `--remote-debugging-port=9333` lets you drive the UI through the Chrome DevTools Protocol
  (`Runtime.evaluate`, `Page.captureScreenshot`).
- `tools/diag-usb-noise`: `node_modules\electron\dist\electron.exe tools\diag-usb-noise` logs, every
  0.5 s for 20 s, the RMS level and the three strongest tones of the interface input (`result.txt`).
  Environment: `DIAG_DEVICE=<regex>` for another input (e.g. `realtek`), `DIAG_SECONDS`, `DIAG_MINHZ`
  (ignore peaks below), `DIAG_FILTER=1` (through the RX filters).
- A TX whistle that ignores the *Level to radio* slider is added after DeskPTT (driver, sound card, ground):
  a constant whistle on TX was once traced to the PC headset's mic driver (fixed by its vendor software).

## Releasing

1. Bump `version` in `package.json` and add an entry to `CHANGELOG.md`.
2. `npm run notices` if dependencies changed, commit.
3. `git tag vX.Y.Z && git push --tags` → the *Build* workflow builds the installer and publishes a GitHub
   release with `DeskPTT-Setup-X.Y.Z.exe` and its `.sha256`.

## Ideas / not done yet

See [`BACKLOG.md`](../BACKLOG.md) (planned features, ideas, and what is deliberately out of scope).
