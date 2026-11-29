// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Stephane Tauziede (F4IZC)
// DeskPTT — process principal Electron
// Gère : réglages persistants, port COM (PTT par RTS/DTR), raccourci global,
// logique PTT (maintenir / bascule), minuterie TOT.

const { app, BrowserWindow, ipcMain, Menu, screen, shell } = require('electron');
const pkg = require('./package.json');
const path = require('path');
const fs = require('fs');

// Le son doit démarrer sans clic préalable dans la fenêtre.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let SerialPort = null;
try {
  ({ SerialPort } = require('serialport'));
} catch (e) {
  console.error('serialport indisponible :', e.message);
}

let HID = null;
try {
  HID = require('node-hid');
} catch (e) {
  console.error('node-hid indisponible :', e.message);
}

// Moniteur CI-V (Icom), lecture seule : civ.js. Avec DESKPTT_CIV_SIM=1, un port
// simulé « SIM-ID5200 » est proposé (développement, aucun matériel ouvert).
const { CivMonitor } = require('./civ');
let SimPort = null;
if (process.env.DESKPTT_CIV_SIM) {
  try { ({ SimPort } = require('./tools/civ-sim/sim-port')); } catch (e) { console.error('Simulateur CI-V indisponible :', e.message); }
}

let uIOhook = null;
let UiohookKey = null;
try {
  ({ uIOhook, UiohookKey } = require('uiohook-napi'));
} catch (e) {
  console.error('uiohook-napi indisponible :', e.message);
}

// ---------------------------------------------------------------- Réglages

const DEFAULTS = {
  headsetIn: null,   // { id, label }
  headsetOut: null,
  rigIn: null,
  rigOut: null,
  serialPath: null,  // 'COM11'… ou 'hid:<chemin>' pour une carte son type CM108
  // true dès que l'utilisateur a choisi un port, « Aucun » compris : la sélection
  // automatique d'un port COM ne se fait qu'avant ce premier choix.
  portChosen: false,
  pttLine: 'rts',    // 'rts' | 'dtr' (port COM) ; 'gpio1'…'gpio4' (CM108)
  mode: 'hold',      // 'hold' | 'toggle'
  totSeconds: 180,   // 0 = désactivé
  tailMs: 150,       // maintien de la ligne PTT après coupure audio
  hotkey: null,      // { kind: 'key'|'mouse', code, label }
  rxVolume: 1,
  txGainDb: -26,     // atténuation vers l'entrée micro du poste
  muteRxDuringTx: true,
  rxNotch: true,     // coupe-bande 1/2/3/4 kHz contre le bruit de trame USB
  rxGate: false,     // porte de bruit : coupe le souffle quand le poste ne reçoit rien
  rxGateDb: -45,     // seuil d'ouverture, dBFS crête (−60…−20)
  txEnhance: false,  // amélioration de la voix : compression légère, bruit atténué, graves
  view: 'advanced',  // 'advanced' | 'compact'
  lang: 'en',        // 'en' | 'fr'
  noiseSuppression: false,
  // 'ptt' : DeskPTT passe le poste en émission par RTS/DTR du port COM.
  // 'vox' : DeskPTT ne commande jamais l'émission (port COM fermé) ; le bouton
  //         ouvre ou coupe le son envoyé au poste, dont le VOX déclenche l'émission.
  txMode: 'ptt',
  // Moniteur CI-V (Icom), lecture seule, sur un port COM distinct du port PTT.
  civEnabled: false,
  civModel: 'id5200', // 'id5200' (adresse B8) | 'custom' (adresse saisie)
  civAddr: 0xb8,      // adresse CI-V du poste (modèle « custom »)
  civPort: null,      // ex. le « ID-5200 Serial Port » (câble USB du poste)
  civBaud: 9600,      // ignoré par le port USB du poste ; prise DATA : comme le menu du poste
  civDisplay: 'window', // 'window' (fenêtre séparée) | 'docked' (cartes à gauche de la fenêtre principale)
};

// Modèles connus : adresse CI-V et vitesse fixées (le modèle « custom » prend les réglages saisis).
const CIV_MODELS = { id5200: { label: 'Icom ID-5200', addr: 0xb8, baud: 9600 } };
const CIV_BAUDS = [4800, 9600, 19200, 38400, 57600, 115200];
const civAddress = () => (settings.civModel === 'custom' ? settings.civAddr : CIV_MODELS[settings.civModel]?.addr ?? 0xb8);
const civBaudRate = () => (settings.civModel === 'custom' ? settings.civBaud : CIV_MODELS[settings.civModel]?.baud ?? settings.civBaud);

const isVox = () => settings.txMode === 'vox';

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { ...DEFAULTS };

// L'application s'appelait « PC Radio » : on reprend ses réglages au premier
// lancement de DeskPTT (le dossier de l'ancien nom n'est pas modifié).
function migrateLegacySettings() {
  const legacy = path.join(app.getPath('appData'), 'PC Radio', 'settings.json');
  if (fs.existsSync(settingsFile()) || !fs.existsSync(legacy)) return;
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.copyFileSync(legacy, settingsFile());
  } catch (e) {
    console.error('Reprise des réglages PC Radio impossible :', e.message);
  }
}

function loadSettings() {
  migrateLegacySettings();
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    // Ancien réglage linéaire (txVolume) → dB
    if (saved.txGainDb === undefined && typeof saved.txVolume === 'number' && saved.txVolume > 0) {
      saved.txGainDb = Math.max(-50, Math.min(6, Math.round(40 * Math.log10(saved.txVolume)) / 2));
    }
    delete saved.txVolume;
    // Réglages d'avant 1.2.0 : on ne sait pas si « Aucun » était un choix, donc
    // on ne sélectionne plus de port automatiquement (pas d'émission sur un port inattendu).
    if (saved.portChosen === undefined) saved.portChosen = true;
    settings = { ...DEFAULTS, ...saved };
  } catch {
    settings = { ...DEFAULTS };
  }
}

let saveTimer = null;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
      fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
    } catch (e) {
      console.error('Sauvegarde des réglages impossible :', e.message);
    }
  }, 300);
}

// ---------------------------------------------------------------- Fenêtre

let win = null;
function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  // Les pages CI-V (fenêtre séparée ou cadre intégré) relaient aussi le raccourci PTT :
  // elles doivent connaître la touche choisie.
  if (channel === 'hotkey-changed') {
    sendFrames(win, channel, payload, true);
    sendFrames(civWin, channel, payload);
  }
}

// Envoi à tous les cadres d'une fenêtre (webContents.send ne vise que le cadre principal) :
// la page CI-V intégrée tourne dans un <iframe> de la fenêtre principale.
function sendFrames(w, channel, payload, subOnly = false) {
  if (!w || w.isDestroyed()) return;
  const top = w.webContents.mainFrame;
  for (const f of top.framesInSubtree) {
    if (subOnly && f === top) continue;
    try { f.send(channel, payload); } catch { /* cadre en cours de fermeture */ }
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 900,
    height: 780,
    minWidth: 380,
    minHeight: 300,
    show: false, // affichée une fois la hauteur ajustée au contenu (fitHeight)
    backgroundColor: '#0f1418',
    title: 'DeskPTT',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Le préchargement (API window.radio, sans Node) s'applique aussi au cadre CI-V intégré.
      nodeIntegrationInSubFrames: true,
      backgroundThrottling: false, // le son et le PTT doivent tourner fenêtre réduite
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Sécurité : si l'interface plante ou se recharge, on coupe l'émission.
  win.webContents.on('render-process-gone', () => forcePttOff('interface fermée'));
  win.webContents.on('did-start-navigation', () => forcePttOff('rechargement'));
  // Fermer la fenêtre principale quitte DeskPTT, fenêtre CI-V comprise.
  win.on('closed', () => { win = null; if (civWin && !civWin.isDestroyed()) civWin.close(); });
  // Filet de sécurité : la fenêtre s'affiche même si l'ajustement n'arrive pas.
  setTimeout(() => { if (win && !win.isVisible()) { win.center(); win.show(); } }, 5000);
}

// ---------------------------------------------------------------- CI-V (lecture seule)
// Fenêtre optionnelle « CI-V » : ouverte quand on active le moniteur, refermable ;
// le moniteur continue (pastille de la fenêtre principale) tant qu'il est activé.

let civWin = null;
let civStatus = { open: false, path: null, responding: false, error: null, unsupported: [] };
let civSnap = { state: {}, heard: [] };

function civSend(channel, payload) {
  for (const w of [win, civWin]) sendFrames(w, channel, payload);
}

// Affichage CI-V : fenêtre séparée (civDisplay 'window') ou cartes intégrées à gauche de la
// fenêtre principale ('docked'). Dans les deux cas, rien n'apparaît avant la première
// réponse du poste (réglages validés).
// Largeur ajoutée à la fenêtre principale (vue Compacte : une seule colonne, rien à ajouter).
const DOCK_W = { advanced: 980, compact: 0 };
let docked = false;

function setDock(on) {
  if (!win || win.isDestroyed() || on === docked) return;
  docked = on;
  const dw = DOCK_W[settings.view === 'compact' ? 'compact' : 'advanced'];
  const [w, h] = win.getSize();
  const area = screen.getDisplayMatching(win.getBounds()).workArea;
  win.setSize(on ? Math.min(w + dw, area.width) : Math.max(w - dw, 340), h);
  const b = win.getBounds();
  if (b.x + b.width > area.x + area.width) win.setPosition(Math.max(area.x, area.x + area.width - b.width), b.y);
  send('civ-dock', on);
}

function civShow() {
  if (settings.civDisplay === 'docked') setDock(true);
  else openCivWindow();
}

const civ = new CivMonitor({
  SerialPort: SimPort && SerialPort
    ? function CivPort(opts) { return String(opts.path).startsWith('SIM-') ? new SimPort(opts) : new SerialPort(opts); }
    : SerialPort || SimPort,
  onState: (snap) => { civSnap = snap; civSend('civ-state', snap); },
  onStatus: (s) => {
    civStatus = s;
    civSend('civ-status', s);
    // La fenêtre (ou les cartes intégrées) CI-V n'apparaît d'elle-même qu'une fois les réglages
    // validés par le poste, c'est-à-dire à sa première réponse (après activation ou au démarrage).
    if (civAutoOpen && s.responding && settings.civEnabled) { civAutoOpen = false; civShow(); }
  },
});
let civAutoOpen = false;

function civConfig() {
  return { path: settings.civPort, baud: civBaudRate(), addr: civAddress(), pttPath: isVox() ? null : settings.serialPath };
}

function applyCiv() {
  civSnap = { state: {}, heard: [] };
  civSend('civ-state', civSnap);
  if (settings.civEnabled) civ.start(civConfig());
  else { civ.stop(); civStatus = { ...civStatus, error: null, unsupported: [] }; civSend('civ-status', civStatus); }
}

function openCivWindow() {
  if (civWin && !civWin.isDestroyed()) { civWin.show(); civWin.focus(); return; }
  const b = win ? win.getBounds() : null;
  civWin = new BrowserWindow({
    width: 1020,
    height: 720,
    minWidth: 380,
    minHeight: 300,
    x: b ? b.x + b.width + 8 : undefined,
    y: b ? b.y : undefined,
    show: false,
    backgroundColor: '#0f1418',
    title: 'DeskPTT — CI-V',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  civWin.loadFile(path.join(__dirname, 'renderer', 'civ.html'));
  civWin.on('closed', () => { civWin = null; });
  setTimeout(() => { if (civWin && !civWin.isDestroyed() && !civWin.isVisible()) civWin.show(); }, 3000);
}

// La fenêtre CI-V mesure son contenu : même ajustement que la fenêtre principale,
// et on la ramène dans l'écran si elle a été placée à droite hors de l'écran.
function fitCivHeight(contentHeight) {
  if (!civWin || civWin.isDestroyed() || !(contentHeight > 0)) return;
  const bounds = civWin.getBounds();
  const [contentW, contentH] = civWin.getContentSize();
  const frame = bounds.height - contentH;
  const area = screen.getDisplayMatching(bounds).workArea;
  civWin.setContentSize(contentW, Math.min(Math.ceil(contentHeight), area.height - frame));
  const nb = civWin.getBounds();
  const x = Math.min(Math.max(area.x, nb.x), area.x + area.width - nb.width);
  const y = Math.min(Math.max(area.y, nb.y), area.y + area.height - nb.height);
  civWin.setPosition(x, y);
  if (!civWin.isVisible()) civWin.show();
}

// ---------------------------------------------------------------- Port COM

let port = null;
let portStatus = { open: false, path: null, error: null };

function setPortStatus(s) {
  portStatus = { ...portStatus, ...s };
  send('serial-status', portStatus);
}

// ---------------------------------------------------------------- PTT par GPIO (CM108)
// Les puces son USB type CM108/CM119 (C-Media), SSS1621/1623 et l'AIOC exposent
// des broches GPIO pilotées par un rapport HID de sortie (même format que Direwolf) :
// [n° de rapport 0, 0, niveaux, directions (1 = sortie), 0]. GPIO 3 par défaut.

const HID_PREFIX = 'hid:';
const isHidPath = (p) => typeof p === 'string' && p.startsWith(HID_PREFIX);
const HID_IDS = [
  (v) => v === 0x0d8c,                    // C-Media CM108/CM109/CM119…
  (v) => v === 0x0c76,                    // SSS1621/1623
  (v, p) => v === 0x1209 && p === 0x7388, // AIOC
];
const GPIO_LINES = ['gpio1', 'gpio2', 'gpio3', 'gpio4'];
const PTT_LINES = ['rts', 'dtr', ...GPIO_LINES];

let hid = null;          // { dev, path } quand une carte CM108 est ouverte
let hidMask = 0;         // broche pilotée lors de la dernière écriture

function listHid() {
  if (!HID) return [];
  const seen = new Set();
  return HID.devices()
    .filter((d) => d.path && HID_IDS.some((f) => f(d.vendorId, d.productId)))
    .filter((d) => !seen.has(d.path) && seen.add(d.path))
    .map((d) => {
      const id = `${d.vendorId.toString(16).padStart(4, '0')}:${d.productId.toString(16).padStart(4, '0')}`;
      return { path: HID_PREFIX + d.path, label: `CM108 GPIO — ${d.product || 'USB Audio'} (${id})`, kind: 'hid' };
    });
}

const gpioMask = () => 1 << ((GPIO_LINES.indexOf(settings.pttLine) + 1 || 3) - 1);

function hidWrite(on, mask = gpioMask()) {
  if (!hid) return false;
  try {
    hid.dev.write([0x00, 0x00, on ? mask : 0x00, mask, 0x00]);
    hidMask = mask;
    return true;
  } catch (e) {
    setPortStatus({ error: { key: 'err.pttRefused', args: { msg: e.message } } });
    return false;
  }
}

function closeHid() {
  if (!hid) return;
  const h = hid;
  hidWrite(false, hidMask || gpioMask());
  hid = null;
  try { h.dev.close(); } catch {}
}

function openHid(hidPath) {
  const raw = hidPath.slice(HID_PREFIX.length);
  if (!HID) return setPortStatus({ error: { key: 'err.hidModule' } });
  // Seuls les périphériques reconnus (liste ci-dessus) peuvent être ouverts.
  if (!listHid().some((d) => d.path === hidPath)) {
    return setPortStatus({ open: false, path: null, error: { key: 'err.hidAbsent' } });
  }
  let dev;
  try {
    dev = new HID.HID(raw);
  } catch (e) {
    return setPortStatus({ open: false, path: null, error: { key: 'err.portOpen', args: { port: 'CM108', msg: e.message } } });
  }
  hid = { dev, path: hidPath };
  // La lecture en continu sert à détecter le débranchement (événement 'error').
  dev.on('data', () => {});
  dev.on('error', () => {
    if (!hid || hid.dev !== dev) return;
    hid = null;
    try { dev.close(); } catch {}
    forcePttOff('carte CM108 déconnectée');
    setPortStatus({ open: false, path: null, error: { key: 'err.hidGone' } });
  });
  if (!hidWrite(false)) {
    hid = null;
    try { dev.close(); } catch {}
    return setPortStatus({ open: false, path: null });
  }
  setPortStatus({ open: true, path: hidPath, error: null });
  if (pttOn) hidWrite(true);
}

function writeLine(on) {
  return new Promise((resolve) => {
    if (isVox()) return resolve(false);
    if (hid) return resolve(hidWrite(on));
    if (!port || !port.isOpen) return resolve(false);
    const signals = settings.pttLine === 'dtr'
      ? { dtr: on, rts: false }
      : { rts: on, dtr: false };
    port.set(signals, (err) => {
      if (err) {
        setPortStatus({ error: { key: 'err.pttRefused', args: { msg: err.message } } });
        return resolve(false);
      }
      resolve(true);
    });
  });
}

async function closePort() {
  if (hid) {
    closeHid();
    setPortStatus({ open: false, path: null });
  }
  if (!port) return;
  const p = port;
  port = null;
  await new Promise((resolve) => {
    if (!p.isOpen) return resolve();
    p.set({ rts: false, dtr: false }, () => p.close(() => resolve()));
  });
  setPortStatus({ open: false, path: null });
}

async function openPort(portPath) {
  await closePort();
  settings.serialPath = portPath || null;
  saveSettings();
  if (!portPath) return setPortStatus({ open: false, path: null, error: null });
  // Mode VOX : le port est mémorisé mais jamais ouvert (aucune ligne PTT pilotée).
  if (isVox()) return setPortStatus({ open: false, path: null, error: null });
  if (isHidPath(portPath)) return openHid(portPath);
  if (!SerialPort) return setPortStatus({ error: { key: 'err.serialModule' } });

  const p = new SerialPort({ path: portPath, baudRate: 9600, autoOpen: false });
  p.open((err) => {
    if (err) {
      const busy = /access denied|accès refusé|busy|EBUSY|ouvert/i.test(err.message);
      setPortStatus({
        open: false,
        path: null,
        // Messages traduits par l'interface (renderer/i18n.js).
        error: busy
          ? { key: 'err.portBusy', args: { port: portPath } }
          : { key: 'err.portOpen', args: { port: portPath, msg: err.message } },
      });
      return;
    }
    port = p;
    // Windows lève RTS/DTR à l'ouverture : on les retombe tout de suite
    // pour ne pas passer le poste en émission.
    p.set({ rts: false, dtr: false }, () => {
      setPortStatus({ open: true, path: portPath, error: null });
      if (pttOn) writeLine(true);
    });
  });
  p.on('close', () => {
    if (port === p) {
      port = null;
      forcePttOff('port COM déconnecté');
      setPortStatus({ open: false, path: null, error: { key: 'err.portGone', args: { port: portPath } } });
    }
  });
  p.on('error', (e) => setPortStatus({ error: { key: 'err.generic', args: { msg: e.message } } }));
}

async function listPorts() {
  let hids = [];
  try { hids = listHid(); } catch (e) { console.error('Liste HID impossible :', e.message); }
  if (!SerialPort) return hids;
  try {
    const ports = await SerialPort.list();
    if (SimPort) ports.push(...(await SimPort.list()));
    return ports.map((p) => ({
      kind: 'serial',
      path: p.path,
      label: p.friendlyName || [p.path, p.manufacturer].filter(Boolean).join(' — '),
      // Puce Silicon Labs CP210x (VID 10C4), courante sur les interfaces radio
      likelyInterface: /^10c4$/i.test(p.vendorId || '') || /silicon lab|cp210/i.test(`${p.manufacturer} ${p.friendlyName}`),
    })).concat(hids);
  } catch (e) {
    setPortStatus({ error: { key: 'err.listPorts', args: { msg: e.message } } });
    return hids;
  }
}

// ---------------------------------------------------------------- Logique PTT

let pttOn = false;
let pttSince = 0;
let totTimer = null;
let tailTimer = null;

function setPtt(on, reason) {
  if (on === pttOn) return;
  pttOn = on;
  clearTimeout(totTimer);

  if (on) {
    clearTimeout(tailTimer);
    pttSince = Date.now();
    writeLine(true);
    if (settings.totSeconds > 0) {
      totTimer = setTimeout(() => {
        setPtt(false, 'tot');
        send('tot-expired', settings.totSeconds);
      }, settings.totSeconds * 1000);
    }
  } else {
    tcallOwnsPtt = false;
    // L'audio est coupé immédiatement ; la ligne PTT retombe après la traîne
    // pour laisser passer les derniers échantillons.
    clearTimeout(tailTimer);
    tailTimer = setTimeout(() => { if (!pttOn) writeLine(false); }, Math.max(0, settings.tailMs));
  }
  send('ptt-state', { on, since: pttSince, totSeconds: settings.totSeconds, reason: reason || null });
}

function forcePttOff(reason) {
  if (pttOn) setPtt(false, reason);
  else writeLine(false);
}

// Une "pression" vient du bouton de l'interface ou du raccourci global.
let pressHeld = false;
function pttPress(source) {
  if (pressHeld) return; // répétition automatique du clavier
  pressHeld = true;
  if (settings.mode === 'toggle') setPtt(!pttOn, source);
  else setPtt(true, source);
}
function pttRelease(source) {
  if (!pressHeld) return;
  pressHeld = false;
  if (settings.mode === 'hold') setPtt(false, source);
}

// T-CALL : toujours momentané (émission + tonalité tant que le bouton est
// maintenu). Si le PTT était déjà actif, il n'est pas coupé au relâchement.
let tcallOwnsPtt = false;
function tcallPress() {
  if (pttOn) return;
  setPtt(true, 'tcall');
  tcallOwnsPtt = true;
}
function tcallRelease() {
  if (tcallOwnsPtt) setPtt(false, 'tcall');
}

// ---------------------------------------------------------------- Vues

const ADVANCED_SIZE = { width: 900, minWidth: 380, minHeight: 300 };
const COMPACT_WIDTH = 460;
let advancedWidth = ADVANCED_SIZE.width;

// Étape 1 : la vue fixe la largeur. Étape 2 (fitHeight) : l'interface mesure la
// hauteur de son contenu à cette largeur et la fenêtre s'y ajuste, sans dépasser
// l'écran, pour éviter la barre de défilement.
function applyView(view) {
  if (!win) return;
  const contentH = win.getContentSize()[1];
  // Cartes CI-V intégrées : leur largeur s'ajoute à celle de la vue.
  if (view === 'compact') {
    // On mémorise la largeur de la vue avancée (sans les cartes CI-V) pour la retrouver au retour.
    if (settings.view !== 'compact') advancedWidth = win.getSize()[0] - (docked ? DOCK_W.advanced : 0);
    win.setMinimumSize(340, 200);
    win.setContentSize(COMPACT_WIDTH + (docked ? DOCK_W.compact : 0), contentH);
  } else {
    win.setMinimumSize(ADVANCED_SIZE.minWidth, ADVANCED_SIZE.minHeight);
    if (settings.view === 'compact') {
      const area = screen.getDisplayMatching(win.getBounds()).workArea;
      win.setSize(Math.min(advancedWidth + (docked ? DOCK_W.advanced : 0), area.width), win.getSize()[1]);
      const b = win.getBounds();
      if (b.x + b.width > area.x + area.width) win.setPosition(Math.max(area.x, area.x + area.width - b.width), b.y);
    }
  }
  settings.view = view;
  saveSettings();
}

function fitHeight(contentHeight) {
  if (!win || !(contentHeight > 0)) return;
  const bounds = win.getBounds();
  const [contentW, contentH] = win.getContentSize();
  const frame = bounds.height - contentH; // barre de titre et bordures
  const area = screen.getDisplayMatching(bounds).workArea;
  const target = Math.min(Math.ceil(contentHeight), area.height - frame);
  win.setContentSize(contentW, target);
  if (!win.isVisible()) { win.center(); win.show(); return; } // premier affichage
  // Si la fenêtre dépasse en bas de l'écran, on la remonte.
  const b = win.getBounds();
  const bottom = area.y + area.height;
  if (b.y + b.height > bottom) win.setPosition(b.x, Math.max(area.y, bottom - b.height));
}

// ---------------------------------------------------------------- Raccourci global

let capturing = false;
let keyNames = {};
if (UiohookKey) {
  for (const [name, code] of Object.entries(UiohookKey)) {
    if (!(code in keyNames)) keyNames[code] = name;
  }
}
// Libellés de secours ; l'interface traduit elle-même les boutons de souris.
const MOUSE_NAMES = { 3: 'Middle click', 4: 'Mouse button 4', 5: 'Mouse button 5' };

function matchHotkey(kind, code) {
  const h = settings.hotkey;
  return h && h.kind === kind && h.code === code;
}

// Les événements arrivent de deux sources :
//  - le hook système (uiohook), quand une AUTRE application a le focus ;
//  - l'interface elle-même (keydown / mousedown DOM), quand la fenêtre DeskPTT
//    a le focus : dans ce cas le hook système ne reçoit rien sous Windows.
// Une même pression peut donc arriver deux fois : pttPress / pttRelease sont
// idempotents, et après une capture on ignore la touche jusqu'à son relâchement.
let swallow = null; // { kind, code, until } : touche qui vient d'être capturée

const isSwallowed = (kind, code) =>
  swallow && swallow.kind === kind && swallow.code === code && Date.now() < swallow.until;

function inputDown(kind, code) {
  if (kind === 'mouse' && code < 3) return; // clic gauche et droit réservés
  if (isSwallowed(kind, code)) return;
  if (capturing) {
    capturing = false;
    // Ignore la même touche (doublon, répétition) jusqu'à son relâchement, 3 s max.
    swallow = { kind, code, until: Date.now() + 3000 };
    if (kind === 'key' && UiohookKey && code === UiohookKey.Escape) return send('hotkey-changed', settings.hotkey);
    const label = kind === 'key'
      ? keyNames[code] || `Key ${code}`
      : MOUSE_NAMES[code] || `Mouse button ${code}`;
    settings.hotkey = { kind, code, label };
    saveSettings();
    return send('hotkey-changed', settings.hotkey);
  }
  if (matchHotkey(kind, code)) pttPress('hotkey');
}

function inputUp(kind, code) {
  if (isSwallowed(kind, code)) { swallow = null; return; }
  if (matchHotkey(kind, code)) pttRelease('hotkey');
}

// Code physique DOM (KeyboardEvent.code) → code uiohook. Les deux désignent la
// position physique de la touche, indépendamment de la disposition (AZERTY…).
const DOM_ALIASES = {
  ControlLeft: 'Ctrl', ControlRight: 'CtrlRight', ShiftLeft: 'Shift', ShiftRight: 'ShiftRight',
  AltLeft: 'Alt', AltRight: 'AltRight', MetaLeft: 'Meta', MetaRight: 'MetaRight',
};
function domCodeToKeycode(code) {
  if (!UiohookKey || typeof code !== 'string') return null;
  const name = DOM_ALIASES[code] || code.replace(/^Key(?=[A-Z]$)/, '').replace(/^Digit(?=\d$)/, '');
  return Object.prototype.hasOwnProperty.call(UiohookKey, name) ? UiohookKey[name] : null;
}
// Bouton souris DOM (MouseEvent.button) → numéro uiohook.
const DOM_MOUSE = { 1: 3, 3: 4, 4: 5 };

function startHook() {
  if (!uIOhook) return false;
  uIOhook.on('keydown', (e) => inputDown('key', e.keycode));
  uIOhook.on('keyup', (e) => inputUp('key', e.keycode));
  uIOhook.on('mousedown', (e) => inputDown('mouse', e.button));
  uIOhook.on('mouseup', (e) => inputUp('mouse', e.button));
  try {
    uIOhook.start();
    return true;
  } catch (e) {
    console.error('Démarrage du raccourci global impossible :', e.message);
    return false;
  }
}

// ---------------------------------------------------------------- IPC

let hookOk = false;

function registerIpc() {
  // Liens de la fenêtre À propos : uniquement vers le dépôt du projet.
  ipcMain.handle('open-external', (_e, url) => {
    const home = pkg.homepage;
    if (home && typeof url === 'string' && (url === home || url.startsWith(home + '/'))) shell.openExternal(url);
  });

  ipcMain.handle('get-state', () => ({
    version: app.getVersion(),
    homepage: pkg.homepage || null,
    settings,
    hookOk,
    serialOk: !!SerialPort,
    portStatus,
    ptt: { on: pttOn, since: pttSince, totSeconds: settings.totSeconds },
  }));

  ipcMain.handle('save-settings', (_e, patch) => {
    const allowed = Object.keys(DEFAULTS).filter((k) => k !== 'hotkey' && k !== 'serialPath');
    const prevTxMode = settings.txMode;
    const prevMask = hidMask;
    for (const k of allowed) if (k in patch) settings[k] = patch[k];
    if ('pttLine' in patch && !PTT_LINES.includes(settings.pttLine)) settings.pttLine = 'rts';
    if ('txMode' in patch) settings.txMode = patch.txMode === 'vox' ? 'vox' : 'ptt';
    if (settings.txMode !== prevTxMode) {
      // Changement PTT ↔ VOX : on repart toujours de « pas d'émission » (MUTE).
      pressHeld = false;
      setPtt(false, 'mode');
      if (isVox()) closePort().then(() => setPortStatus({ error: null }));
      else openPort(settings.serialPath);
    }
    if (patch.pttLine && port && port.isOpen) {
      // Changement de ligne : on retombe tout, puis on réapplique l'état.
      port.set({ rts: false, dtr: false }, () => writeLine(pttOn));
    }
    if (patch.pttLine && hid) {
      // Changement de broche GPIO : l'ancienne retombe avant d'appliquer la nouvelle.
      if (prevMask) hidWrite(false, prevMask);
      hidWrite(pttOn);
    }
    if ('mode' in patch) { pressHeld = false; setPtt(false, 'mode'); }
    // CI-V : valeurs validées, puis le moniteur redémarre si un réglage a changé.
    if (!CIV_MODELS[settings.civModel] && settings.civModel !== 'custom') settings.civModel = 'id5200';
    settings.civAddr = Number.isInteger(settings.civAddr) && settings.civAddr >= 1 && settings.civAddr <= 0xdf ? settings.civAddr : 0xb8;
    if (!CIV_BAUDS.includes(settings.civBaud)) settings.civBaud = 9600;
    settings.civEnabled = !!settings.civEnabled;
    if (typeof settings.civPort !== 'string' || !settings.civPort) settings.civPort = null;
    if (settings.civDisplay !== 'docked') settings.civDisplay = 'window';
    if ('civDisplay' in patch && !('civEnabled' in patch)) {
      // Changement de mode d'affichage seul : pas besoin de relancer le moniteur.
      if (settings.civDisplay === 'docked') { if (civWin && !civWin.isDestroyed()) civWin.close(); }
      else setDock(false);
      if (settings.civEnabled) { if (civStatus.responding) civShow(); else civAutoOpen = true; }
      saveSettings();
      return settings;
    }
    const civKeys = ['civEnabled', 'civModel', 'civAddr', 'civPort', 'civBaud', 'txMode'];
    if (civKeys.some((k) => k in patch)) {
      // Activation, ou réglage corrigé alors que la fenêtre n'est pas ouverte : elle s'ouvrira
      // à la première réponse du poste.
      const shown = docked || (civWin && !civWin.isDestroyed());
      if (patch.civEnabled === true || (settings.civEnabled && !shown)) civAutoOpen = true;
      if (!settings.civEnabled) { civAutoOpen = false; setDock(false); if (civWin && !civWin.isDestroyed()) civWin.close(); }
      applyCiv();
    }
    saveSettings();
    return settings;
  });

  ipcMain.handle('civ-get', () => ({
    settings: { enabled: settings.civEnabled, model: settings.civModel, addr: civAddress(), port: settings.civPort, baud: civBaudRate(), lang: settings.lang, hotkey: settings.hotkey, display: settings.civDisplay },
    docked,
    models: CIV_MODELS,
    bauds: CIV_BAUDS,
    status: civStatus,
    snap: civSnap,
  }));
  ipcMain.handle('civ-log', () => civ.log.slice(-120));
  // Ouverture à la demande (pastille) : seulement si le poste répond avec ces réglages.
  ipcMain.handle('civ-open-window', () => { if (settings.civEnabled && civStatus.responding) civShow(); });
  ipcMain.handle('civ-fit-height', (_e, h) => fitCivHeight(h));

  ipcMain.handle('list-ports', () => listPorts());
  ipcMain.handle('open-port', async (_e, p) => {
    await openPort(p);
    // Le port CI-V était refusé parce qu'il servait au PTT : on réessaie.
    if (settings.civEnabled && !civStatus.open) applyCiv();
  });

  ipcMain.on('ptt-press', () => pttPress('button'));
  ipcMain.on('ptt-release', () => pttRelease('button'));
  ipcMain.on('ptt-off', () => { pressHeld = false; setPtt(false, 'button'); });
  ipcMain.on('tcall-press', () => tcallPress());
  ipcMain.on('tcall-release', () => tcallRelease());
  ipcMain.handle('set-view', (_e, view) => applyView(view === 'compact' ? 'compact' : 'advanced'));
  ipcMain.handle('fit-height', (_e, h) => {
    fitHeight(h);
  });

  // Touches et boutons reçus par la fenêtre quand elle a le focus.
  ipcMain.on('window-input', (_e, ev) => {
    if (!ev) return;
    if (ev.type === 'key') {
      const code = domCodeToKeycode(ev.code);
      if (code == null) return;
      (ev.down ? inputDown : inputUp)('key', code);
    } else if (ev.type === 'mouse') {
      const code = DOM_MOUSE[ev.button];
      if (code == null) return;
      (ev.down ? inputDown : inputUp)('mouse', code);
    }
  });

  // La capture marche aussi sans hook système (fenêtre au premier plan).
  ipcMain.handle('capture-hotkey', () => { capturing = !!UiohookKey; swallow = null; return capturing; });
  ipcMain.handle('cancel-capture', () => { capturing = false; });
  ipcMain.handle('clear-hotkey', () => {
    settings.hotkey = null;
    saveSettings();
    return null;
  });
}

// ---------------------------------------------------------------- Cycle de vie

// Filet de sécurité : sur une erreur non rattrapée du processus principal, on
// retombe le PTT (la broche GPIO d'une CM108 resterait sinon verrouillée).
process.on('uncaughtException', (e) => {
  console.error('Erreur non rattrapée :', e);
  try { pttOn = false; clearTimeout(totTimer); clearTimeout(tailTimer); writeLine(false); } catch {}
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(() => {
    loadSettings();
    registerIpc();
    hookOk = startHook();
    createWindow();
    if (settings.serialPath) openPort(settings.serialPath);
    if (settings.civEnabled) { civAutoOpen = true; applyCiv(); }
  });

  let quitting = false;
  app.on('before-quit', (e) => {
    if (quitting) return;
    e.preventDefault();
    quitting = true;
    clearTimeout(totTimer);
    clearTimeout(tailTimer);
    pttOn = false;
    try { if (uIOhook) uIOhook.stop(); } catch {}
    clearTimeout(saveTimer);
    try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch {}
    civ.stop();
    closePort().finally(() => app.exit(0));
  });

  app.on('window-all-closed', () => app.quit());
}
