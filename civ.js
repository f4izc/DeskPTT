// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Stephane Tauziede (F4IZC)
// DeskPTT — moniteur CI-V (Icom), LECTURE SEULE.
//
// Trame CI-V : FE FE <destinataire> <émetteur> <commande> [sous-commande…] [données] FD.
// Le PC a l'adresse E0 ; le poste (ID-5200 : B8 par défaut) répond FB (OK), FA (refus)
// ou renvoie la commande suivie des données lues.
//
// Sécurité : seules les commandes de la liste READS ci-dessous sont envoyées, toutes
// SANS zone de données, c'est-à-dire en lecture. Aucune commande d'écriture n'est
// construite ici (pas de 1C 00 01 = émission, pas de 18 = marche/arrêt, etc.).
// À l'ouverture du port, RTS et DTR sont retombés (même règle que le port PTT).

const CTRL = 0xe0;

// Commandes de lecture : octets envoyés, et cadence (fast ≈ 0,3 s, mid ≈ 1 s, slow ≈ 5 s).
// `txOnly` : seulement pendant l'émission (Po-mètre).
const READS = [
  { b: [0x15, 0x02], every: 'fast' },          // S-mètre
  { b: [0x15, 0x01], every: 'fast' },          // squelch (bruit / S-mètre) ouvert
  { b: [0x1c, 0x00], every: 'fast' },          // état émission / réception
  { b: [0x15, 0x11], every: 'fast', txOnly: true }, // Po-mètre
  { b: [0x20, 0x02, 0x02], every: 'fast' },    // état réception DV
  { b: [0x03], every: 'mid' },                 // fréquence
  { b: [0x04], every: 'mid' },                 // mode
  { b: [0x07, 0xd2], every: 'mid' },           // bande principale A/B
  { b: [0x15, 0x05], every: 'mid' },           // squelch de tonalité ouvert
  { b: [0x20, 0x00, 0x02], every: 'mid' },     // dernier appel DV reçu
  { b: [0x20, 0x01, 0x02], every: 'mid' },     // dernier message DV reçu
  { b: [0x19, 0x00], every: 'slow' },          // identifiant du poste
  { b: [0x0f], every: 'slow' },                // duplex
  { b: [0x0c], every: 'slow' },                // décalage relais
  { b: [0x14, 0x01], every: 'slow' },          // volume (AF)
  { b: [0x14, 0x03], every: 'slow' },          // niveau de squelch
  { b: [0x14, 0x0a], every: 'slow' },          // puissance
  { b: [0x14, 0x0b], every: 'slow' },          // gain micro
  { b: [0x14, 0x16], every: 'slow' },          // gain VOX
  { b: [0x16, 0x42], every: 'slow' },          // tonalité relais on/off
  { b: [0x16, 0x43], every: 'slow' },          // TSQL
  { b: [0x16, 0x46], every: 'slow' },          // VOX on/off
  { b: [0x16, 0x4b], every: 'slow' },          // DTCS
  { b: [0x16, 0x59], every: 'slow' },          // bande SUB (double veille)
  { b: [0x16, 0x5b], every: 'slow' },          // DSQL / CSQL
  { b: [0x16, 0x5c], every: 'slow' },          // mode GPS TX
  { b: [0x16, 0x5d], every: 'slow' },          // fonction de squelch de tonalité
  { b: [0x1b, 0x00], every: 'slow' },          // fréquence tonalité relais
  { b: [0x1b, 0x01], every: 'slow' },          // fréquence TSQL
  { b: [0x1b, 0x02], every: 'slow' },          // code DTCS + polarité
  { b: [0x1b, 0x07], every: 'slow' },          // code CSQL
  { b: [0x1f, 0x00], every: 'slow' },          // MY
  { b: [0x1f, 0x01], every: 'slow' },          // UR / R1 / R2
  { b: [0x1f, 0x02], every: 'slow' },          // message TX
  { b: [0x20, 0x00, 0x00], every: 'slow' },    // sortie auto des indicatifs DV
  { b: [0x20, 0x01, 0x00], every: 'slow' },    // sortie auto des messages DV
  { b: [0x20, 0x02, 0x00], every: 'slow' },    // sortie auto de l'état DV
  { b: [0x20, 0x03, 0x00], every: 'slow' },    // sortie auto D-PRS
  { b: [0x20, 0x03, 0x02], every: 'slow' },    // dernière donnée D-PRS reçue
  { b: [0x20, 0x04, 0x00], every: 'slow' },    // sortie auto des messages D-PRS
  { b: [0x20, 0x04, 0x02], every: 'slow' },    // dernier message D-PRS reçu
  { b: [0x22, 0x01, 0x00], every: 'slow' },    // sortie auto des données DV
  { b: [0x22, 0x02], every: 'slow' },          // émission données DV (PTT / auto)
  { b: [0x22, 0x03], every: 'slow' },          // données rapides DV
  { b: [0x22, 0x04], every: 'slow' },          // vitesse données GPS
  { b: [0x22, 0x05], every: 'slow' },          // TX Delay (PTT)
  { b: [0x23, 0x00], every: 'slow' },          // position du poste
  { b: [0x23, 0x01], every: 'slow' },          // source GPS
  { b: [0x23, 0x02], every: 'slow' },          // position saisie à la main
  { b: [0x24, 0x00, 0x00], every: 'slow' },    // réglage de puissance de sortie TX
];
const PERIOD = { fast: 300, mid: 1000, slow: 5000 };
const TIMEOUT_MS = 400;

// ---------------------------------------------------------------- Décodage

const bcd = (b) => ((b >> 4) > 9 || (b & 15) > 9 ? NaN : (b >> 4) * 10 + (b & 15));
const bcdLE = (bytes) => bytes.reduceRight((acc, b) => acc * 100 + bcd(b), 0);
const bcdBE = (bytes) => bytes.reduce((acc, b) => acc * 100 + bcd(b), 0);
const nibbles = (bytes) => bytes.flatMap((b) => [b >> 4, b & 15]);
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const allFF = (bytes) => bytes.length > 0 && bytes.every((b) => b === 0xff);
const level = (d) => (d.length >= 2 ? bcd(d[0]) * 100 + bcd(d[1]) : NaN); // 0…255
const ascii = (bytes) => (allFF(bytes) ? '' : Array.from(bytes, (b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : b >= 0xa0 && b <= 0xef ? String.fromCharCode(b) : ' ')).join('').replace(/\s+$/, ''));
const onOff = (d) => (d.length ? d[0] === 1 : null);
const nibblesValid = (n) => n.every((x) => x <= 9);

function latitude(b) {
  if (b.length < 5 || allFF(b)) return null;
  const n = nibbles(b);
  if (!nibblesValid(n.slice(0, 7))) return null;
  const deg = n[0] * 10 + n[1];
  const min = n[2] * 10 + n[3] + n[4] / 10 + n[5] / 100 + n[6] / 1000;
  return (deg + min / 60) * (n[9] === 1 ? 1 : -1);
}
function longitude(b) {
  if (b.length < 6 || allFF(b)) return null;
  const n = nibbles(b);
  if (!nibblesValid(n.slice(1, 9))) return null;
  const deg = n[1] * 100 + n[2] * 10 + n[3];
  const min = n[4] * 10 + n[5] + n[6] / 10 + n[7] / 100 + n[8] / 1000;
  return (deg + min / 60) * (n[11] === 1 ? 1 : -1);
}
function altitude(b) {
  if (b.length < 4 || allFF(b)) return null;
  const n = nibbles(b);
  if (!nibblesValid(n.slice(0, 6))) return null;
  const v = n[0] * 10000 + n[1] * 1000 + n[2] * 100 + n[3] * 10 + n[4] + n[5] / 10;
  return n[7] === 1 ? -v : v;
}
const num = (b, scale = 1) => (b.length === 0 || allFF(b) ? null : (Number.isFinite(bcdBE(b)) ? bcdBE(b) * scale : null));
function utc(b) {
  if (b.length < 7 || allFF(b)) return null;
  const [y1, y2, mo, d, h, mi, s] = b.map(bcd);
  if ([y1, y2, mo, d, h, mi, s].some((x) => !Number.isFinite(x))) return null;
  const p = (x) => String(x).padStart(2, '0');
  return `${y1 * 100 + y2}-${p(mo)}-${p(d)} ${p(h)}:${p(mi)}:${p(s)} UTC`;
}
function position(b) {
  // Latitude 5, longitude 6, altitude 4, cap 2, vitesse 3, date 7 (commande 23 00).
  if (b.length === 1 && b[0] === 0xff) return null;
  return {
    lat: latitude(b.slice(0, 5)),
    lon: longitude(b.slice(5, 11)),
    alt: altitude(b.slice(11, 15)),
    course: num(b.slice(15, 17)),
    speed: num(b.slice(17, 20), 0.1),
    time: utc(b.slice(20, 27)),
  };
}

const PHG = {
  power: [0, 1, 4, 9, 16, 25, 36, 49, 64, 81],
  height: [3, 6, 12, 24, 49, 98, 195, 390, 780, 1561],
  dir: ['omni', 45, 90, 135, 180, 225, 270, 315, 360],
};
function phg(b) {
  if (b.length < 4 || allFF(b)) return null;
  const [p, h, g, d] = b.map(bcd);
  return {
    power: PHG.power[p] ?? null,
    height: PHG.height[h] ?? null,
    gain: Number.isFinite(g) ? g : null,
    dir: PHG.dir[d] ?? null,
  };
}

const DPRS_TYPES = ['position', 'object', 'item', 'weather'];
function dprs(d) {
  if (d.length <= 1 && (d.length === 0 || d[0] === 0xff)) return null;
  const type = DPRS_TYPES[d[0]] || `0x${hex([d[0]])}`;
  const b = d.slice(1);
  const base = {
    type,
    call: ascii(b.slice(0, 9)),
    symbol: ascii(b.slice(9, 11)),
    lat: latitude(b.slice(11, 16)),
    lon: longitude(b.slice(16, 22)),
  };
  if (type === 'weather') {
    return {
      ...base,
      time: utc(b.slice(22, 29)),
      windDir: num(b.slice(29, 31)),
      wind: num(b.slice(31, 33), 0.1),
      gust: num(b.slice(33, 35), 0.1),
      temp: num(b.slice(35, 37), 0.1) == null ? null : num(b.slice(35, 37), 0.1) * (b[37] === 1 ? -1 : 1),
      rain1h: num(b.slice(38, 40), 0.1),
      rain24h: num(b.slice(40, 42), 0.1),
      rainMidnight: num(b.slice(42, 44), 0.1),
      humidity: num(b.slice(44, 46)),
      pressure: num(b.slice(46, 49), 0.1),
    };
  }
  const out = { ...base, alt: altitude(b.slice(22, 26)), course: num(b.slice(26, 28)), speed: num(b.slice(28, 31), 0.1) };
  if (type === 'item') {
    return { ...out, phg: phg(b.slice(31, 35)), name: ascii(b.slice(35, 44)), live: b.length > 44 ? b[44] === 1 : null };
  }
  out.time = utc(b.slice(31, 38));
  out.phg = phg(b.slice(38, 42));
  if (type === 'object') { out.name = ascii(b.slice(42, 51)); out.live = b.length > 51 ? b[51] === 1 : null; }
  return out;
}

const MODES = { '02-01': 'AM', '02-02': 'AM-N', '05-01': 'FM', '05-02': 'FM-N', '17-01': 'DV' };
const TONE_FUNCS = ['OFF', 'TONE', 'TSQL', 'DTCS', 'TSQL-R', 'DTCS-R', 'DTCS(T)', 'TONE(T)/DTCS(R)', 'DTCS(T)/TSQL(R)', 'TONE(T)/TSQL(R)'];

function rfPower(v) {
  if (!Number.isFinite(v)) return null;
  return v <= 84 ? 'Low' : v <= 170 ? 'Mid' : 'High';
}
function micGain(v) {
  if (!Number.isFinite(v)) return null;
  return v <= 63 ? 1 : v <= 127 ? 2 : v <= 191 ? 3 : 4;
}
function voxGain(v) {
  if (!Number.isFinite(v)) return null;
  const bounds = [22, 46, 69, 92, 115, 139, 162, 185, 208, 232, 255];
  const i = bounds.findIndex((b) => v <= b);
  return i <= 0 ? 0 : i; // 0 = OFF
}
function toneHz(d) {
  if (d.length < 3 || allFF(d)) return null;
  const v = bcd(d[1]) * 10 + bcd(d[2]) / 10; // 00 | 100 Hz 10 Hz | 1 Hz 0,1 Hz
  return Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
}

// Chaque entrée : préfixe de la réponse → champs de l'état. Le plus long préfixe gagne.
// Les sorties « transceive » (00, 01, 20 xx 01…) envoyées spontanément par le poste
// passent par les mêmes décodeurs.
const DECODERS = [
  [[0x00], (d) => ({ freq: bcdLE(d.slice(0, 5)) })],
  [[0x03], (d) => ({ freq: bcdLE(d.slice(0, 5)) })],
  [[0x01], (d) => ({ mode: modeName(d) })],
  [[0x04], (d) => ({ mode: modeName(d) })],
  [[0x07, 0xd2], (d) => ({ mainBand: d[0] === 1 ? 'B' : 'A' })],
  [[0x0c], (d) => ({ offset: bcdLE(d.slice(0, 3)) * 100 })],
  [[0x0f], (d) => ({ duplex: d[0] === 0x11 ? 'DUP-' : d[0] === 0x12 ? 'DUP+' : 'SIMPLEX' })],
  [[0x14, 0x01], (d) => ({ af: level(d) })],
  [[0x14, 0x03], (d) => ({ sql: level(d) })],
  [[0x14, 0x0a], (d) => ({ rfPower: rfPower(level(d)), rfPowerRaw: level(d) })],
  [[0x14, 0x0b], (d) => ({ micGain: micGain(level(d)) })],
  [[0x14, 0x16], (d) => ({ voxGain: voxGain(level(d)) })],
  [[0x15, 0x01], (d) => ({ sqlOpen: onOff(d) })],
  [[0x15, 0x02], (d) => ({ smeter: level(d) })],
  [[0x15, 0x05], (d) => ({ toneSqlOpen: onOff(d) })],
  [[0x15, 0x11], (d) => ({ po: level(d) })],
  [[0x16, 0x42], (d) => ({ rptTone: onOff(d) })],
  [[0x16, 0x43], (d) => ({ tsql: ['OFF', 'TSQL', 'TSQL-R'][d[0]] ?? null })],
  [[0x16, 0x46], (d) => ({ vox: onOff(d) })],
  [[0x16, 0x4b], (d) => ({ dtcsFunc: ['OFF', 'DTCS', 'DTCS-R'][d[0]] ?? null })],
  [[0x16, 0x59], (d) => ({ subBand: onOff(d) })],
  [[0x16, 0x5b], (d) => ({ digitalSql: ['OFF', 'DSQL', 'CSQL'][d[0]] ?? null })],
  [[0x16, 0x5c], (d) => ({ gpsTx: ['OFF', 'D-PRS', 'NMEA'][d[0]] ?? null })],
  [[0x16, 0x5d], (d) => ({ toneFunc: TONE_FUNCS[d[0]] ?? null })],
  [[0x19, 0x00], (d) => ({ radioId: d.length ? hex([d[0]]) : null })],
  [[0x1b, 0x00], (d) => ({ rptToneHz: toneHz(d) })],
  [[0x1b, 0x01], (d) => ({ tsqlHz: toneHz(d) })],
  [[0x1b, 0x02], (d) => ({ dtcs: dtcs(d) })],
  [[0x1b, 0x07], (d) => ({ csqlCode: d.length ? bcd(d[0]) : null })],
  [[0x1c, 0x00], (d) => ({ tx: onOff(d) })],
  [[0x1f, 0x00], (d) => ({ myCall: ascii(d.slice(0, 8)), myNote: ascii(d.slice(8, 12)) })],
  [[0x1f, 0x01], (d) => ({ urCall: ascii(d.slice(0, 8)), r1Call: ascii(d.slice(8, 16)), r2Call: ascii(d.slice(16, 24)) })],
  [[0x1f, 0x02], (d) => ({ txMessage: ascii(d.slice(0, 20)) })],
  [[0x20, 0x00, 0x00], (d) => ({ autoCallOut: onOff(d) })],
  [[0x20, 0x00, 0x01], (d) => ({ rxCall: rxCall(d) })],
  [[0x20, 0x00, 0x02], (d) => ({ rxCall: rxCall(d) })],
  [[0x20, 0x01, 0x00], (d) => ({ autoMsgOut: onOff(d) })],
  [[0x20, 0x01, 0x01], (d) => ({ rxMsg: rxMsg(d) })],
  [[0x20, 0x01, 0x02], (d) => ({ rxMsg: rxMsg(d) })],
  [[0x20, 0x02, 0x00], (d) => ({ autoStatusOut: onOff(d) })],
  [[0x20, 0x02, 0x01], (d) => ({ dvStatus: dvStatus(d) })],
  [[0x20, 0x02, 0x02], (d) => ({ dvStatus: dvStatus(d) })],
  [[0x20, 0x03, 0x00], (d) => ({ autoDprsOut: onOff(d) })],
  [[0x20, 0x03, 0x01], (d) => ({ dprs: dprs(d) })],
  [[0x20, 0x03, 0x02], (d) => ({ dprs: dprs(d) })],
  [[0x20, 0x04, 0x00], (d) => ({ autoDprsMsgOut: onOff(d) })],
  [[0x20, 0x04, 0x01], (d) => ({ dprsMsg: dprsMsg(d) })],
  [[0x20, 0x04, 0x02], (d) => ({ dprsMsg: dprsMsg(d) })],
  [[0x22, 0x01, 0x00], (d) => ({ autoDataOut: onOff(d) })],
  [[0x22, 0x01, 0x01], (d) => ({ rxData: d.length && !(d.length === 1 && d[0] === 0xff) ? { hex: hex(d), text: ascii(d) } : null })],
  [[0x22, 0x02], (d) => ({ dataTx: d.length ? (d[0] === 1 ? 'Auto' : 'PTT') : null })],
  [[0x22, 0x03], (d) => ({ fastData: onOff(d) })],
  [[0x22, 0x04], (d) => ({ gpsSpeed: d.length ? (d[0] === 1 ? 'Fast' : 'Slow') : null })],
  [[0x22, 0x05], (d) => ({ txDelay: d.length ? bcd(d[0]) : null })],
  [[0x23, 0x00], (d) => ({ myPos: position(d) })],
  [[0x23, 0x01], (d) => ({ gpsSelect: ['OFF', 'Internal', 'External', 'Manual'][d[0]] ?? null })],
  [[0x23, 0x02], (d) => ({ manualPos: allFF(d) ? null : { lat: latitude(d.slice(0, 5)), lon: longitude(d.slice(5, 11)), alt: altitude(d.slice(11, 15)) } })],
  [[0x24, 0x00, 0x00], (d) => ({ txPowerOut: onOff(d) })],
].sort((a, b) => b[0].length - a[0].length);

function modeName(d) {
  if (d.length < 1) return null;
  const k = `${hex([d[0]])}-${hex([d[1] ?? 1])}`;
  return MODES[k] || `0x${hex(d.slice(0, 2))}`;
}
function dtcs(d) {
  if (d.length < 3 || allFF(d)) return null;
  const n = nibbles(d);
  return { code: `${n[3]}${n[4]}${n[5]}`, txPol: n[0] ? 'R' : 'N', rxPol: n[1] ? 'R' : 'N' };
}
function rxCall(d) {
  if (d.length < 2 || (d.length === 1 && d[0] === 0xff)) return null;
  const f1 = d[0];
  const f2 = d[1];
  return {
    data: !!(f1 & 0x10),
    viaRepeater: !!(f1 & 0x08),
    breakIn: !!(f1 & 0x04),
    control: !!(f1 & 0x02),
    emr: !!(f1 & 0x01),
    rptFlag: f2 & 0x07,
    caller: ascii(d.slice(2, 10)),
    note: ascii(d.slice(10, 14)),
    called: ascii(d.slice(14, 22)),
    r1: ascii(d.slice(22, 30)),
    r2: ascii(d.slice(30, 38)),
  };
}
function rxMsg(d) {
  if (d.length <= 1) return null;
  return { msg: ascii(d.slice(0, 20)), caller: ascii(d.slice(20, 28)), note: ascii(d.slice(28, 32)) };
}
function dvStatus(d) {
  if (!d.length) return null;
  const b = d[0];
  return {
    voice: !!(b & 0x40), lastByMe: !!(b & 0x20), signal: !!(b & 0x10), bk: !!(b & 0x08),
    emr: !!(b & 0x04), notDv: !!(b & 0x02), packetLoss: !!(b & 0x01),
  };
}
function dprsMsg(d) {
  if (d.length <= 1) return null;
  return { call: ascii(d.slice(0, 9)), msg: ascii(d.slice(9)) };
}

function decode(payload) {
  for (const [prefix, fn] of DECODERS) {
    if (payload.length >= prefix.length && prefix.every((b, i) => payload[i] === b)) {
      try { return fn(payload.slice(prefix.length)); } catch { return null; }
    }
  }
  return null;
}

// ---------------------------------------------------------------- Moniteur

class CivMonitor {
  constructor({ SerialPort, onState, onStatus }) {
    this.SerialPort = SerialPort;
    this.onState = onState;
    this.onStatus = onStatus;
    this.port = null;
    this.cfg = null;
    this.rx = [];
    this.pending = null;
    this.timer = null;
    this.retryTimer = null;
    this.sendTimer = null;
    this.reset();
  }

  reset() {
    this.state = {};
    this.heard = [];
    this.log = [];
    this.missed = 0;
    this.status = { open: false, path: null, responding: false, error: null, unsupported: [] };
    this.items = READS.map((r) => ({ ...r, due: 0, fails: 0, off: false }));
  }

  setStatus(s) {
    this.status = { ...this.status, ...s };
    this.onStatus(this.status);
  }

  start(cfg) {
    this.stop();
    this.reset();
    this.cfg = cfg;
    if (!cfg.path) return this.setStatus({ error: { key: 'civ.err.noPort' } });
    if (cfg.path === cfg.pttPath) return this.setStatus({ error: { key: 'civ.err.samePort', args: { port: cfg.path } } });
    if (!this.SerialPort) return this.setStatus({ error: { key: 'err.serialModule' } });
    this.open();
  }

  open() {
    const { path, baud } = this.cfg;
    const p = new this.SerialPort({ path, baudRate: baud, autoOpen: false });
    p.open((err) => {
      if (!this.cfg || this.cfg.path !== path) { try { p.close(); } catch {} return; }
      if (err) {
        const busy = /access denied|accès refusé|busy|EBUSY/i.test(err.message);
        this.setStatus({ open: false, path: null, responding: false, error: busy ? { key: 'err.portBusy', args: { port: path } } : { key: 'err.portOpen', args: { port: path, msg: err.message } } });
        return this.scheduleRetry();
      }
      this.port = p;
      // Windows lève RTS/DTR à l'ouverture : on les retombe (aucune ligne active).
      p.set({ rts: false, dtr: false }, () => {});
      this.setStatus({ open: true, path, error: null });
      this.timer = setInterval(() => this.pump(), 40);
    });
    // Octets encore en route après stop() ou un changement de port : ignorés.
    p.on('data', (chunk) => { if (this.cfg && this.port === p) this.onData(chunk); });
    p.on('close', () => {
      if (this.port !== p) return;
      this.port = null;
      clearInterval(this.timer);
      this.pending = null;
      this.setStatus({ open: false, path: null, responding: false, error: { key: 'civ.err.gone', args: { port: path } } });
      this.scheduleRetry();
    });
    p.on('error', (e) => this.setStatus({ error: { key: 'err.generic', args: { msg: e.message } } }));
  }

  // Poste éteint ou câble débranché : nouvel essai toutes les 3 s tant que le moniteur est actif.
  scheduleRetry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => { if (this.cfg && !this.port) this.open(); }, 3000);
  }

  stop() {
    this.cfg = null;
    clearInterval(this.timer);
    clearTimeout(this.retryTimer);
    clearTimeout(this.sendTimer);
    this.sendTimer = null;
    this.pending = null;
    const p = this.port;
    this.port = null;
    if (p && p.isOpen) { try { p.set({ rts: false, dtr: false }, () => p.close(() => {})); } catch {} }
    this.setStatus({ open: false, path: null, responding: false });
  }

  // Une requête à la fois : la plus en retard parmi celles qui sont dues.
  pump() {
    if (!this.port || !this.port.isOpen) return;
    const now = Date.now();
    if (this.pending) {
      if (now - this.pending.at < TIMEOUT_MS) return;
      this.pending = null;
      if (++this.missed >= 4 && this.status.responding) this.setStatus({ responding: false });
    }
    let next = null;
    for (const it of this.items) {
      if (it.off || it.due > now) continue;
      if (it.txOnly && !this.state.tx) continue;
      if (!next || it.due < next.due) next = it;
    }
    if (!next) return;
    // Sans réponse du poste, on ralentit (poste éteint, mauvaise adresse ou vitesse).
    const slow = this.missed >= 4 ? 2000 : 0;
    next.due = now + Math.max(PERIOD[next.every], slow);
    this.pending = { item: next, at: now };
    this.write(next.b);
  }

  write(payload) {
    const frame = Buffer.from([0xfe, 0xfe, this.cfg.addr, CTRL, ...payload, 0xfd]);
    this.addLog('tx', frame);
    this.port.write(frame);
  }

  onData(chunk) {
    for (const b of chunk) {
      this.rx.push(b);
      if (b !== 0xfd) { if (this.rx.length > 256) this.rx = []; continue; }
      const start = this.rx.indexOf(0xfe);
      const frame = start >= 0 ? this.rx.slice(start) : [];
      this.rx = [];
      let i = 0;
      while (frame[i] === 0xfe) i++;
      const body = frame.slice(i, -1); // destinataire, émetteur, charge utile
      if (body.length >= 3) this.onFrame(frame, body);
    }
  }

  onFrame(raw, [to, from, ...payload]) {
    if (from === CTRL) return; // écho de notre propre trame
    if (from !== this.cfg.addr || (to !== CTRL && to !== 0x00)) return;
    this.addLog('rx', raw);
    this.missed = 0;
    if (!this.status.responding) this.setStatus({ responding: true });
    const pend = this.pending;
    if (payload[0] === 0xfa && payload.length === 1) {
      // Refus : commande inconnue de ce modèle (ou momentanément impossible).
      if (pend && ++pend.item.fails >= 3) {
        pend.item.off = true;
        this.setStatus({ unsupported: [...this.status.unsupported, hex(pend.item.b)] });
      }
      this.pending = null;
      return;
    }
    if (payload[0] === 0xfb && payload.length === 1) { this.pending = null; return; }
    if (pend && pend.item.b.every((b, k) => payload[k] === b)) { pend.item.fails = 0; this.pending = null; }
    const patch = decode(payload);
    if (patch) this.merge(patch);
  }

  merge(patch) {
    if (patch.rxCall && patch.rxCall.caller) this.noteHeard(patch.rxCall);
    Object.assign(this.state, patch);
    // Regroupement (au plus un envoi toutes les 80 ms), sans repousser l'envoi :
    // les réponses arrivent en continu, un simple anti-rebond ne partirait jamais.
    if (!this.sendTimer) {
      this.sendTimer = setTimeout(() => { this.sendTimer = null; this.onState(this.snapshot()); }, 80);
    }
  }

  // Journal des stations entendues (D-STAR) : une ligne par nouvel appel.
  noteHeard(c) {
    const last = this.heard[0];
    const prev = this.state.rxCall;
    const same = prev && prev.caller === c.caller && prev.called === c.called && prev.r1 === c.r1 && prev.r2 === c.r2;
    if (same && last) { last.lastAt = Date.now(); return; }
    this.heard.unshift({ ...c, at: Date.now(), lastAt: Date.now(), freq: this.state.freq ?? null });
    this.heard.length = Math.min(this.heard.length, 50);
  }

  addLog(dir, bytes) {
    this.log.push({ at: Date.now(), dir, hex: hex(bytes) });
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
  }

  snapshot() {
    return { state: this.state, heard: this.heard };
  }
}

module.exports = { CivMonitor, decode, READS };
