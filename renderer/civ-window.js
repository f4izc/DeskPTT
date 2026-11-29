// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Stephane Tauziede (F4IZC)
// DeskPTT — fenêtre CI-V (lecture seule) : affiche l'état du poste lu par civ.js,
// sous forme visuelle (afficheur, jauges, segments, interrupteurs, itinéraire D-STAR,
// boussole GPS, radar D-PRS). Les parties D-STAR et données DV n'apparaissent qu'en
// mode DV ; GPS si une source GPS est choisie ; D-PRS en DV une fois une station reçue.

const api = window.radio;
const $ = (id) => document.getElementById(id);

// Page intégrée à la fenêtre principale (cadre, ?docked=1) : pas d'en-tête, la hauteur est
// donnée à la fenêtre principale ; en vue Compacte (classe « mini ») : afficheur, S-mètre et
// D-STAR minimal seulement. En vue Compacte, la fenêtre principale empile deux cadres sur une
// colonne : afficheur + S-mètre en haut, D-STAR minimal (?part=dv) sous les boutons PTT.
const params = new URLSearchParams(location.search);
const DOCKED = params.get('docked') === '1';
const PART_DV = DOCKED && params.get('part') === 'dv';
let mini = PART_DV || (DOCKED && params.get('view') === 'compact');

let S = {};          // état décodé (voir civ.js, DECODERS)
let heard = [];
let status = {};
let cfg = {};

const NA = '—';
const HEARD_ROWS = 8; // lignes affichées du journal des stations entendues
const has = (v) => v !== undefined && v !== null && v !== '' && !(typeof v === 'number' && !Number.isFinite(v));
const val = (v, f = (x) => x) => (has(v) ? f(v) : NA);
const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const offWord = () => t('civ.offState');

// Remplace le contenu seulement s'il a changé (pas de clignotement, pas de reflow inutile).
function put(el, html) { if (el.innerHTML !== html) el.innerHTML = html; }
function show(el, on) { if (el.hidden === on) el.hidden = !on; }

// ---------------------------------------------------------------- Formats

function freqText(hz) {
  if (!has(hz)) return NA;
  const s = String(Math.round(hz)).padStart(7, '0');
  return `${s.slice(0, -6)}.${s.slice(-6, -3)}.${s.slice(-3)}`;
}
// 145.500, 439.4125 : au moins 3 décimales, plus si la fréquence l'exige.
const mhzShort = (hz) => (hz / 1e6).toFixed(6).replace(/0{1,3}$/, '').replace(/(\.\d{3})0+$/, '$1');

function coord(v, pos, neg) {
  if (!has(v)) return NA;
  const a = Math.abs(v);
  const d = Math.floor(a);
  return `${d}°${((a - d) * 60).toFixed(3).padStart(6, '0')}'${v >= 0 ? pos : neg}`;
}
function posText(p) {
  if (!p || (!has(p.lat) && !has(p.lon))) return NA;
  return `${coord(p.lat, 'N', 'S')} ${coord(p.lon, 'E', 'W')}`;
}
function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${Math.floor(s / 3600)} h ${pad(Math.floor((s % 3600) / 60))}`;
}

// ---------------------------------------------------------------- Éléments graphiques

// Jauge en demi-cercle (0…1), valeur au centre.
function gauge(frac, text) {
  const f = has(frac) ? Math.max(0, Math.min(1, frac)) : 0;
  return `<svg class="gauge" viewBox="0 0 100 58" aria-hidden="true">
    <path d="M10 50 A40 40 0 0 1 90 50" class="g-bg" pathLength="100"/>
    <path d="M10 50 A40 40 0 0 1 90 50" class="g-val" pathLength="100" stroke-dasharray="${(f * 100).toFixed(1)} 100"/>
    <text x="50" y="47" class="g-txt">${esc(text)}</text></svg>`;
}
// Barre à segments : n segments (3, 4 ou 10), `on` allumés ; libellés facultatifs.
// Pas d'attribut style : la CSP (style-src 'self') les bloquerait.
function segs(n, on, labels, cls = '') {
  let h = `<div class="segs n${n} ${cls}">`;
  for (let i = 0; i < n; i++) h += `<span class="${i < on ? 'on' : ''}">${labels ? esc(labels[i]) : ''}</span>`;
  return h + '</div>';
}
// Interrupteur (lecture seule) : on / off / inconnu.
function sw(v) {
  const st = v === true ? 'on' : v === false ? 'off' : 'na';
  return `<span class="sw ${st}"><i></i></span><span class="sw-txt">${v === true ? t('civ.on') : v === false ? t('civ.off') : NA}</span>`;
}
function tile(label, body, cls = '') {
  return `<div class="tile ${cls}"><div class="tile-k">${esc(t(label))}</div>${body}</div>`;
}
// Choix parmi plusieurs (ex. source GPS) : l'option active est surlignée.
function pick(options, current) {
  return `<div class="pick">${options.map(([v, label]) => `<span class="${v === current ? 'on' : ''}">${esc(label)}</span>`).join('')}</div>`;
}
// Boussole : cap en degrés (aiguille), texte au centre.
function compass(course, text) {
  const ok = has(course);
  return `<svg class="compass" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="44" class="c-ring"/>
    ${[0, 90, 180, 270].map((a) => `<text x="${50 + 36 * Math.sin((a * Math.PI) / 180)}" y="${53 - 36 * Math.cos((a * Math.PI) / 180)}" class="c-card">${'NESW'[a / 90]}</text>`).join('')}
    ${ok ? `<g transform="rotate(${course} 50 50)"><path d="M50 14 L56 50 L50 44 L44 50 Z" class="c-needle"/></g>` : ''}
    <text x="50" y="66" class="c-txt">${esc(text)}</text></svg>`;
}
// Flèche orientée (vent, cap) en ligne.
const arrow = (deg) => (has(deg) ? `<svg class="arrow" viewBox="0 0 20 20" aria-hidden="true"><g transform="rotate(${deg} 10 10)"><path d="M10 2 L14 12 L10 10 L6 12 Z"/></g></svg>` : '');

// Distance (km) et relèvement (°) entre deux points (grand cercle).
function distBearing(a, b) {
  const r = Math.PI / 180;
  const [la1, lo1, la2, lo2] = [a.lat * r, a.lon * r, b.lat * r, b.lon * r];
  const d = 2 * 6371 * Math.asin(Math.sqrt(Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2));
  const y = Math.sin(lo2 - lo1) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(lo2 - lo1);
  return { d, b: ((Math.atan2(y, x) / r) + 360) % 360 };
}
// Radar : le poste au centre, la station D-PRS à son relèvement et à sa distance.
function radar(db) {
  const R = 44;
  let dot = '';
  let label = t('civ.noOwnPos');
  let rangeTxt = '';
  if (db) {
    const ranges = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 20000];
    const max = ranges.find((m) => m >= db.d * 1.15) || 20000;
    const rr = (db.d / max) * R;
    const x = 50 + rr * Math.sin((db.b * Math.PI) / 180);
    const y = 50 - rr * Math.cos((db.b * Math.PI) / 180);
    dot = `<line x1="50" y1="50" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="r-line"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" class="r-dot"/>`;
    label = `${db.d < 10 ? db.d.toFixed(1) : Math.round(db.d)} km · ${Math.round(db.b)}°`;
    rangeTxt = `<text x="50" y="${50 - R + 9}" class="r-range">${max} km</text>`;
  }
  return `<svg viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="${R}" class="r-ring"/><circle cx="50" cy="50" r="${(R * 2) / 3}" class="r-ring"/><circle cx="50" cy="50" r="${R / 3}" class="r-ring"/>
    <line x1="50" y1="${50 - R}" x2="50" y2="${50 + R}" class="r-axis"/><line x1="${50 - R}" y1="50" x2="${50 + R}" y2="50" class="r-axis"/>
    <text x="50" y="5" class="c-card">N</text>${rangeTxt}${dot}
    <circle cx="50" cy="50" r="2.5" class="r-me"/></svg><div class="radar-txt">${esc(label)}</div>`;
}

// ---------------------------------------------------------------- Rendu

function sText(v) {
  if (!has(v)) return NA;
  if (v <= 0) return 'S0';
  if (v <= 170) return 'S' + Math.max(1, Math.round((v / 170) * 9));
  return 'S9+';
}
const poText = (v) => (!has(v) ? NA : v < 52 ? 'Low' : v < 166 ? 'Mid' : 'High');

function renderOp() {
  $('freq').textContent = freqText(S.freq);
  $('bMode').textContent = val(S.mode);
  $('bMode').dataset.mode = S.mode || '';
  $('bBand').textContent = has(S.mainBand) ? t('civ.band', { b: S.mainBand }) : NA;
  show($('bDual'), !!S.subBand);
  const tx = !!S.tx;
  $('bTx').textContent = tx ? 'TX' : 'RX';
  $('bTx').className = 'badge ' + (tx ? 'txs' : 'rxs');

  // Duplex : RX → décalage → TX, ou simplex.
  const dup = S.duplex === 'DUP-' || S.duplex === 'DUP+';
  let dupHtml;
  if (!has(S.duplex)) dupHtml = '';
  else if (!dup) dupHtml = `<div class="dup simplex"><span class="end"><small>RX = TX</small><b>${esc(t('civ.simplex'))}</b></span></div>`;
  else {
    const sign = S.duplex === 'DUP-' ? '−' : '+';
    const txf = has(S.freq) && has(S.offset) ? S.freq + (S.duplex === 'DUP-' ? -S.offset : S.offset) : null;
    dupHtml = `<div class="dup"><span class="end"><small>RX</small><b>${freqText(S.freq)}</b></span>
      <span class="shift"><small>${esc(t('civ.duplex'))} ${sign}</small><i></i><b>${has(S.offset) ? (S.offset / 1e6).toFixed(3) : NA} MHz</b></span>
      <span class="end tx"><small>TX</small><b>${freqText(txf)}</b></span></div>`;
  }
  put($('dupStrip'), dupHtml);

  // Squelch de tonalité / numérique : seules les fonctions actives sont affichées, dans
  // l'afficheur à côté de la fréquence.
  const f = S.toneFunc || '';
  const chips = [];
  const chip = (on, label, value) => { if (on) chips.push(`<span class="sq on"><b>${esc(label)}</b>${value ? ` ${esc(value)}` : ''}</span>`); };
  chip(/TONE/.test(f), 'TONE', val(S.rptToneHz, (x) => x.toFixed(1) + ' Hz'));
  chip(/TSQL/.test(f), /TSQL-R/.test(f) ? 'TSQL-R' : 'TSQL', val(S.tsqlHz, (x) => x.toFixed(1) + ' Hz'));
  chip(/DTCS/.test(f), /DTCS-R/.test(f) ? 'DTCS-R' : 'DTCS', S.dtcs ? `${S.dtcs.code} ${S.dtcs.txPol}/${S.dtcs.rxPol}` : NA);
  if (S.mode === 'DV') {
    chip(S.digitalSql === 'DSQL', 'DSQL', '');
    chip(S.digitalSql === 'CSQL', 'CSQL', val(S.csqlCode, pad));
  }
  if (has(S.toneFunc) && S.toneFunc !== 'OFF' && /\(/.test(S.toneFunc)) chips.push(`<span class="sq-note">${esc(S.toneFunc)}</span>`);
  put($('sqChips'), chips.join(''));
}

function renderMeters() {
  const sv = S.smeter;
  $('sBar').style.width = has(sv) ? Math.min(100, (sv / 255) * 100) + '%' : '0';
  $('sBar').classList.toggle('hot', has(sv) && sv > 170);
  $('sText').textContent = has(sv) ? sText(sv) : NA;
  const tx = !!S.tx;
  const po = tx ? S.po : 0;
  $('poBar').style.width = has(po) ? Math.min(100, (po / 255) * 100) + '%' : '0';
  $('poText').textContent = tx && has(S.po) ? poText(S.po) : NA;
  $('ledSql').classList.toggle('on', !!S.sqlOpen);
  $('ledTsql').classList.toggle('on', !!S.toneSqlOpen);
  $('ledTx').classList.toggle('on', tx);
}

function renderTiles() {
  const pctTxt = (v) => (has(v) ? Math.round((v / 255) * 100) + ' %' : NA);
  const power = { Low: 1, Mid: 2, High: 3 }[S.rfPower] || 0;
  const tiles = [
    tile('civ.af', gauge(has(S.af) ? S.af / 255 : null, pctTxt(S.af))),
    tile('civ.sql', gauge(has(S.sql) ? S.sql / 255 : null, pctTxt(S.sql)), 'sqlg'),
    tile('civ.rfPower', `<div class="big">${esc(val(S.rfPower))}</div>${segs(3, power, ['L', 'M', 'H'], 'pwr')}`),
    tile('civ.micGain', `<div class="big">${esc(val(S.micGain))}<small>/4</small></div>${segs(4, S.micGain || 0, ['1', '2', '3', '4'])}`),
    tile('civ.vox', `<div class="row-sw">${sw(S.vox)}</div>${segs(10, S.voxGain || 0, null, S.vox ? '' : 'dim')}<div class="tile-sub">${esc(t('civ.gain'))} ${S.voxGain > 0 ? S.voxGain : offWord()}</div>`),
    tile('civ.txDelay', `<div class="big">${S.txDelay > 0 ? S.txDelay + '<small> s</small>' : esc(has(S.txDelay) ? offWord() : NA)}</div>${segs(10, S.txDelay || 0, null, 'thin')}`),
    tile('civ.txPowerOut', `<div class="row-sw">${sw(S.txPowerOut)}</div>`),
    tile('civ.subBand', `<div class="row-sw">${sw(S.subBand)}</div>`),
  ];
  put($('tiles'), tiles.join(''));
}

function renderDv() {
  // Itinéraire : MY → R1 → R2 → UR (R1/R2 seulement s'ils sont renseignés).
  const node = (k, v, cls = '') => `<div class="node ${cls}"><small>${k}</small><b>${esc(v || NA)}</b></div>`;
  const parts = [node('MY', S.myCall ? S.myCall + (S.myNote ? '/' + S.myNote : '') : '', 'me')];
  if (S.r1Call) parts.push(node('R1', S.r1Call, 'rpt'));
  if (S.r2Call) parts.push(node('R2', S.r2Call, 'rpt'));
  parts.push(node('UR', S.urCall, 'ur'));
  put($('route'), parts.join('<span class="hop"></span>'));
  const msg = $('txMsg');
  msg.textContent = S.txMessage ? '💬 ' + S.txMessage : '';
  show(msg, !!S.txMessage);

  const st = S.dvStatus || {};
  const leds = [['voice', 'civ.dvVoice'], ['signal', 'civ.dvSignal'], ['notDv', 'civ.dvNotDv'], ['bk', 'civ.dvBk'], ['emr', 'civ.dvEmr'], ['packetLoss', 'civ.dvLoss'], ['lastByMe', 'civ.dvLastMe']];
  put($('dvLeds'), leds.map(([k, l]) => `<span class="led ${st[k] ? 'on' : ''} ${k === 'emr' || k === 'packetLoss' ? 'warn' : ''}">${esc(t(l))}</span>`).join(''));

  // Dernier appel : carte avec initiales, appelé, itinéraire, message et ancienneté.
  const c = S.rxCall;
  let lc;
  if (c && c.caller) {
    const h = heard[0];
    const live = !!st.voice;
    const via = c.viaRepeater ? [c.r1, c.r2].filter(Boolean).map((r) => `<span class="pill">${esc(r)}</span>`).join('<span class="hop sm"></span>') : `<span class="pill">${esc(t('civ.direct'))}</span>`;
    const flags = [c.data ? t('civ.dataFrame') : '', c.emr ? 'EMR' : '', c.breakIn ? 'BK' : ''].filter(Boolean).map((x) => `<span class="pill warn">${esc(x)}</span>`).join('');
    lc = `<div class="lc-head">${esc(t('civ.lastCall'))}${h ? `<span class="age">${live ? '<span class="live">● ' + esc(t('civ.onAir')) + '</span>' : esc(t('civ.ago', { t: ago(Date.now() - h.lastAt) }))}</span>` : ''}</div>
      <div class="lc-main"><div class="avatar ${live ? 'live' : ''}">${esc(c.caller.slice(0, 2))}</div>
        <div class="lc-txt"><div class="cs">${esc(c.caller)}${c.note ? `<small>/${esc(c.note)}</small>` : ''}<span class="to">→ ${esc(c.called || NA)}</span></div>
        <div class="via">${via}${flags}</div></div>${lastMsgHtml('lc-msg')}</div>`;
  } else lc = `<div class="lc-head">${esc(t('civ.lastCall'))}</div><div class="muted">${esc(t('civ.noneYet'))}</div>${lastMsgHtml()}`;
  put($('lastCall'), lc);

  const rows = heard.slice(0, HEARD_ROWS).map((h) => {
    const d = new Date(h.at);
    const via = h.viaRepeater ? [h.r1, h.r2].filter(Boolean).join(' → ') : t('civ.direct');
    const tip = [h.called ? '→ ' + h.called : '', has(h.freq) ? mhzShort(h.freq) + ' MHz' : ''].filter(Boolean).join(' · ');
    return `<tr title="${esc(tip)}"><td>${pad(d.getHours())}:${pad(d.getMinutes())}</td><td><b>${esc(h.caller)}</b>${h.note ? ' /' + esc(h.note) : ''}</td><td>${esc(via)}</td></tr>`;
  }).join('') || `<tr><td colspan="3" class="muted">${esc(t('civ.noneYet'))}</td></tr>`;
  put($('heard'), rows);

  // Données DV : choix PTT / Auto, données rapides, sorties automatiques en voyants.
  const out = (k, v) => `<span class="led ${v ? 'on' : ''} ${has(v) ? '' : 'na'}">${esc(t(k))}</span>`;
  put($('dataBox'), `<div class="data-grp"><span class="tile-k">${esc(t('civ.dataTx'))}</span>${pick([['PTT', 'PTT'], ['Auto', 'Auto']], S.dataTx)}${out('civ.fastData', S.fastData)}</div>
    <div class="data-grp"><span class="tile-k">${esc(t('civ.autoOut'))}</span>${out('civ.autoCall', S.autoCallOut)}${out('civ.autoMsg', S.autoMsgOut)}${out('civ.autoStatus', S.autoStatusOut)}${out('civ.autoDprs', S.autoDprsOut)}${out('civ.autoDprsMsg', S.autoDprsMsgOut)}${out('civ.autoData', S.autoDataOut)}</div>
    ${S.rxData ? `<div class="data-grp"><span class="tile-k">${esc(t('civ.rxData'))}</span><code class="data">${esc(S.rxData.text)} <small>${esc(S.rxData.hex)}</small></code></div>` : ''}`);
}

// Dernier message reçu (mémorisé par le poste), avec l'indicatif de son auteur. Carte détaillée :
// à droite de l'indicatif (classe lc-msg), pour ne pas ajouter de hauteur.
function lastMsgHtml(cls = '') {
  const m = S.rxMsg;
  if (!m || !m.msg) return '';
  const from = m.caller ? `<b>${esc(m.caller)}</b>${m.note ? `<small>/${esc(m.note)}</small>` : ''} ` : '';
  return `<div class="lm ${cls}"><div class="lc-head">${esc(t('civ.lastMsg'))}</div><div class="bubble">💬 ${from}${esc(m.msg)}</div></div>`;
}

// D-STAR minimal (vue Compacte intégrée) : MY → UR, station qui émet (ou dernier appel),
// dernier message reçu, dernières stations entendues.
function renderDvMini() {
  const node = (k, v, cls = '') => `<div class="node ${cls}"><small>${k}</small><b>${esc(v || NA)}</b></div>`;
  const route = `<div class="route">${node('MY', S.myCall, 'me')}<span class="hop"></span>${node('UR', S.urCall, 'ur')}</div>`;
  const c = S.rxCall;
  const st = S.dvStatus || {};
  let call;
  if (c && c.caller) {
    const live = !!st.voice;
    const h = heard[0];
    call = `<div class="lc-main"><div class="avatar ${live ? 'live' : ''}">${esc(c.caller.slice(0, 2))}</div>
      <div class="lc-txt"><div class="cs">${esc(c.caller)}${c.note ? `<small>/${esc(c.note)}</small>` : ''}</div>
      <div class="age">${live ? '<span class="live">● ' + esc(t('civ.onAir')) + '</span>' : h ? esc(t('civ.ago', { t: ago(Date.now() - h.lastAt) })) : ''}</div></div></div>`;
  } else call = `<div class="muted">${esc(t('civ.noneYet'))}</div>`;
  // Seulement l'avant-dernière station entendue : la dernière est déjà affichée au-dessus.
  const rows = heard.slice(1, 2).map((h) => {
    const d = new Date(h.at);
    return `<tr><td>${pad(d.getHours())}:${pad(d.getMinutes())}</td><td><b>${esc(h.caller)}</b>${h.note ? ' /' + esc(h.note) : ''}</td></tr>`;
  }).join('');
  put($('dvMini'), `${route}<div class="last-call">${call}${lastMsgHtml()}</div>
    ${rows ? `<div class="tile-k">${esc(t('civ.prevHeard'))}</div><table class="heard"><tbody>${rows}</tbody></table>` : ''}`);
}

function ownPos() {
  const p = S.gpsSelect === 'Manual' ? S.manualPos : S.myPos;
  return p && has(p.lat) && has(p.lon) ? p : (S.manualPos && has(S.manualPos.lat) ? S.manualPos : null);
}

function renderGps() {
  const p = S.gpsSelect === 'Manual' ? S.manualPos : S.myPos;
  // Boussole : cap (aiguille) et vitesse ; à côté, position, altitude, heure GPS.
  const speed = p && has(p.speed) ? p.speed.toFixed(1) + ' km/h' : NA;
  const fact = (k, v) => `<div class="fact"><small>${esc(t(k))}</small><b>${esc(v)}</b></div>`;
  put($('gpsBox'), `${pick([['Internal', t('civ.gps.Internal')], ['External', t('civ.gps.External')], ['Manual', t('civ.gps.Manual')]], S.gpsSelect)}
    <div class="gps-main">${compass(p ? p.course : null, speed)}
      <div class="gps-facts">
        ${fact('civ.myPos', posText(p))}
        ${fact('civ.alt', p ? val(p.alt, (x) => x.toFixed(1) + ' m') + val(p.course, (x) => ` · ${t('civ.course').toLowerCase()} ${x}°`).replace(NA, '') : NA)}
        ${fact('civ.gpsTime', p ? val(p.time, (x) => String(x).replace(/^\d{4}-\d\d-\d\d /, '')) : NA)}
      </div></div>
    <div class="gps-foot"><span class="pill">${esc(t('civ.gpsTx'))}${esc(t('civ.colon'))}${esc(val(S.gpsTx, (x) => (x === 'OFF' ? offWord() : x)))}</span><span class="pill">${esc(t('civ.gpsSpeed'))}${esc(t('civ.colon'))}${esc(val(S.gpsSpeed))}</span></div>`);
}

const TYPE_ICON = { position: '📍', object: '🔷', item: '🔶', weather: '🌦️' };

function renderDprs() {
  const r = S.dprs;
  if (!r) return;
  const me = ownPos();
  const db = me && has(r.lat) && has(r.lon) ? distBearing(me, r) : null;
  put($('radar'), radar(db));
  const fact = (k, v) => `<div class="fact"><small>${esc(t(k))}</small><b>${esc(v)}</b></div>`;
  put($('dprsHead'), `<div class="station"><span class="type">${TYPE_ICON[r.type] || '📍'}</span><div><b>${esc(val(r.call))}</b>${r.name ? ` <span class="muted">${esc(r.name)}</span>` : ''}
      <div class="muted">${esc(t('civ.dprs.' + r.type))} · ${esc(t('civ.symbol'))} ${esc(val(r.symbol))}${r.live === false ? ' · ' + esc(t('civ.killed')) : ''}${r.time ? ' · ' + esc(String(r.time).replace(/^\d{4}-\d\d-\d\d /, '')) : ''}</div></div></div>`);
  let body = `<div class="facts">${fact('civ.position', posText(r))}`;
  if (r.type === 'weather') {
    body += `</div><div class="wx">
      <div class="wx-t"><small>${esc(t('civ.wx.temp'))}</small><b>${esc(val(r.temp, (x) => x.toFixed(1)))}<small>°C</small></b></div>
      <div class="wx-t"><small>${esc(t('civ.wx.wind'))}</small><b>${arrow(has(r.windDir) ? (r.windDir + 180) % 360 : null)}${esc(val(r.wind, (x) => x.toFixed(1)))}<small> m/s</small></b><span class="muted">${esc(t('civ.wx.gust'))} ${esc(val(r.gust, (x) => x.toFixed(1)))}</span></div>
      <div class="wx-t"><small>${esc(t('civ.wx.hum'))}</small><b>${esc(val(r.humidity))}<small> %</small></b>${has(r.humidity) ? `<svg class="hbar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6" rx="3" class="hb-bg"/><rect width="${Math.min(100, r.humidity)}" height="6" rx="3" class="hb-val"/></svg>` : ''}</div>
      <div class="wx-t"><small>${esc(t('civ.wx.press'))}</small><b>${esc(val(r.pressure, (x) => x.toFixed(1)))}<small> hPa</small></b></div>
      <div class="wx-t"><small>${esc(t('civ.wx.rain'))}</small><b>${[r.rain1h, r.rain24h, r.rainMidnight].map((x) => val(x, (y) => y.toFixed(1))).join('/')}<small> mm</small></b></div>
    </div>`;
  } else {
    body += fact('civ.alt', val(r.alt, (x) => x.toFixed(0) + ' m'));
    body += `<div class="fact"><small>${esc(t('civ.courseSpeed'))}</small><b>${arrow(r.course)}${esc(val(r.course, (x) => x + '°'))} · ${esc(val(r.speed, (x) => x.toFixed(1) + ' km/h'))}</b></div>`;
    if (r.phg) body += fact('civ.phg', `${val(r.phg.power, (x) => x + ' W')} · ${val(r.phg.height, (x) => x + ' m')} · ${val(r.phg.gain, (x) => x + ' dB')} · ${val(r.phg.dir, (x) => (x === 'omni' ? 'omni' : x + '°'))}`);
    body += '</div>';
  }
  put($('dprsBox'), body);
  const dm = S.dprsMsg;
  put($('dprsMsg'), dm && dm.msg ? `<div class="bubble">💬 <b>${esc(dm.call)}</b> ${esc(dm.msg)}</div>` : '');
}

function render() {
  renderOp();
  renderMeters();
  renderTiles();
  // Visibilité : D-STAR et données DV en mode DV ; GPS si une source est choisie ;
  // D-PRS (transporté par le DV) en DV, une fois une station reçue.
  const dv = S.mode === 'DV';
  const gps = has(S.gpsSelect) && S.gpsSelect !== 'OFF';
  // Vue Compacte intégrée : D-STAR minimal à la place des cartes détaillées.
  show($('cardDvMini'), PART_DV && dv);
  show($('cardDv'), !mini && dv);
  show($('cardHeard'), !mini && dv);
  show($('cardGps'), !mini && gps);
  show($('cardDprs'), !mini && dv && !!S.dprs);
  if (mini) { if (PART_DV && dv) renderDvMini(); return; }
  if (dv) renderDv();
  if (gps) renderGps();
  if (dv && S.dprs) renderDprs();
}

function renderStatus() {
  const chip = $('civChip');
  const port = status.path || cfg.port || '';
  if (status.error) { chip.textContent = t('civ.chipErr'); chip.className = 'chip bad'; }
  else if (!status.open) { chip.textContent = t('civ.chipClosed'); chip.className = 'chip bad'; }
  else if (!status.responding) { chip.textContent = t('civ.statusWait', { port }); chip.className = 'chip bad'; }
  else { chip.textContent = t('civ.statusOk', { port }); chip.className = 'chip ok'; }
  const b = $('banner');
  const msg = status.error ? tMsg(status.error) : status.open && !status.responding ? t('civ.noAnswer') : '';
  if (b.textContent !== msg) { b.textContent = msg; b.hidden = !msg; }
  $('unsupported').textContent = status.unsupported && status.unsupported.length
    ? t('civ.unsupported', { list: status.unsupported.join(', ') }) : '';
}

// Journal des trames, rafraîchi seulement quand il est déplié.
async function refreshLog() {
  if ($('cardLog').hidden) return;
  const lines = await api.civLog();
  $('log').textContent = lines.map((l) => {
    const d = new Date(l.at);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')} ${l.dir === 'tx' ? '→' : '←'} ${l.hex}`;
  }).join('\n');
  $('log').scrollTop = $('log').scrollHeight;
}

// Raccourci PTT quand la fenêtre CI-V a le focus : sous Windows, le hook système ne
// reçoit alors pas les touches, la fenêtre les relaie elle-même au processus principal
// (même logique que la fenêtre principale, app.js bindWindowInput).
const DOM_ALIASES = {
  ControlLeft: 'Ctrl', ControlRight: 'CtrlRight', ShiftLeft: 'Shift', ShiftRight: 'ShiftRight',
  AltLeft: 'Alt', AltRight: 'AltRight', MetaLeft: 'Meta', MetaRight: 'MetaRight',
};
const domKeyName = (code) => DOM_ALIASES[code] || code.replace(/^Key(?=[A-Z]$)/, '').replace(/^Digit(?=\d$)/, '');
const DOM_MOUSE = { 1: 3, 3: 4, 4: 5 }; // MouseEvent.button → numéro uiohook
let hotkey = null;

function bindWindowInput() {
  const isHotkey = (e) => hotkey && hotkey.kind === 'key' && hotkey.label === domKeyName(e.code);
  window.addEventListener('keydown', (e) => {
    if (isHotkey(e)) e.preventDefault(); // ex. Espace ne doit pas actionner un bouton
    if (!e.repeat) api.windowInput({ type: 'key', code: e.code, down: true });
  }, true);
  window.addEventListener('keyup', (e) => {
    if (isHotkey(e)) e.preventDefault();
    api.windowInput({ type: 'key', code: e.code, down: false });
  }, true);
  window.addEventListener('mousedown', (e) => {
    if (!(e.button in DOM_MOUSE)) return;
    e.preventDefault();
    api.windowInput({ type: 'mouse', button: e.button, down: true });
  }, true);
  window.addEventListener('mouseup', (e) => {
    if (!(e.button in DOM_MOUSE)) return;
    api.windowInput({ type: 'mouse', button: e.button, down: false });
  }, true);
}

let fitTimer = null;
function fit() {
  clearTimeout(fitTimer);
  fitTimer = setTimeout(async () => {
    if (DOCKED) {
      // Intégrée : la fenêtre principale règle la hauteur du cadre et sa propre hauteur.
      // Cadre D-STAR sans D-STAR (FM) : hauteur nulle, il disparaît.
      const h = PART_DV && $('cardDvMini').hidden ? 0 : document.querySelector('main').getBoundingClientRect().bottom + window.scrollY;
      parent.postMessage({ type: 'civ-height', h }, '*');
      return;
    }
    document.documentElement.style.overflow = 'hidden';
    await new Promise((r) => setTimeout(r, 30));
    await api.civFitHeight(document.querySelector('main').getBoundingClientRect().bottom + window.scrollY);
    document.documentElement.style.overflow = '';
  }, 50);
}

async function init() {
  const s = await api.civGet();
  cfg = s.settings;
  hotkey = cfg.hotkey || null;
  api.onHotkey((h) => { hotkey = h; });
  bindWindowInput();
  setLang(cfg.lang);
  applyStaticText();
  document.title = 'DeskPTT — CI-V';
  const model = s.models[cfg.model];
  const label = () => `${model ? model.label : t('civ.custom')} · ${cfg.addr.toString(16).toUpperCase().padStart(2, '0')}h · ${cfg.baud} bauds`;
  $('civModelLabel').textContent = label();
  status = s.status;
  S = s.snap.state || {};
  heard = s.snap.heard || [];
  api.onCivState((snap) => { S = snap.state || {}; heard = snap.heard || []; render(); });
  api.onCivStatus((st) => { status = st; renderStatus(); });
  $('logBtn').addEventListener('click', () => {
    const open = $('cardLog').hidden;
    $('cardLog').hidden = !open;
    $('logBtn').classList.toggle('on', open);
    refreshLog();
  });
  setInterval(refreshLog, 1000);
  // L'ancienneté du dernier appel avance même sans nouvelle donnée.
  setInterval(() => { if (S.mode === 'DV') { if (PART_DV) renderDvMini(); else if (!mini) renderDv(); } }, 1000);
  if (DOCKED) {
    document.body.classList.add('docked');
    document.body.classList.toggle('part-dv', PART_DV);
    document.documentElement.style.overflow = 'hidden'; // le cadre prend toute la hauteur du contenu
    document.body.classList.toggle('mini', mini);
    // La fenêtre principale change de vue : on suit, sans rechargement (le cadre D-STAR reste minimal).
    window.addEventListener('message', (e) => {
      if (PART_DV || e.source !== parent || !e.data || e.data.type !== 'civ-view') return;
      mini = e.data.view === 'compact';
      document.body.classList.toggle('mini', mini);
      render();
      fit();
    });
  }
  render();
  renderStatus();
  // Toute variation de hauteur du contenu (cartes affichées ou masquées, journal, bandeau)
  // réajuste la fenêtre.
  let lastH = 0;
  new ResizeObserver(() => {
    const h = Math.round(document.querySelector('main').getBoundingClientRect().bottom);
    if (h !== lastH) { lastH = h; fit(); }
  }).observe(document.body);
}

init();
