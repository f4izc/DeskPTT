// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Stephane Tauziede (F4IZC)
// Port série simulé : un ID-5200 (adresse B8) qui répond aux lectures CI-V.
// Développement et tests uniquement : `DESKPTT_CIV_SIM=1 npm start`, puis choisir
// le port « SIM-ID5200 » comme port CI-V. Aucun matériel n'est ouvert.

const { EventEmitter } = require('events');

const ADDR = 0xb8;
const enc = (n) => ((Math.floor(n / 10) % 10) << 4) | (n % 10);
const bcdLE = (v, bytes) => { const o = []; for (let i = 0; i < bytes; i++) { o.push(enc(v % 100)); v = Math.floor(v / 100); } return o; };
const lvl = (v) => [enc(Math.floor(v / 100)), enc(v % 100)];
const txt = (s, n) => Array.from(s.padEnd(n, ' ').slice(0, n), (c) => c.charCodeAt(0));
const digits = (s) => { const o = []; for (let i = 0; i < s.length; i += 2) o.push((Number(s[i]) << 4) | Number(s[i + 1])); return o; };

class SimPort extends EventEmitter {
  constructor({ path }) {
    super();
    this.path = path;
    this.isOpen = false;
    this.t0 = Date.now();
  }
  open(cb) { setTimeout(() => { this.isOpen = true; cb && cb(null); }, 50); }
  set(_s, cb) { cb && cb(null); }
  close(cb) { this.isOpen = false; setTimeout(() => { this.emit('close'); cb && cb(null); }, 10); }

  write(buf) {
    const f = Array.from(buf);
    if (f[2] !== ADDR) return;
    const payload = f.slice(4, -1);
    const data = this.answer(payload);
    const out = data === null ? [0xfa] : [...payload, ...data];
    setTimeout(() => this.isOpen && this.emit('data', Buffer.from([0xfe, 0xfe, 0xe0, ADDR, ...out, 0xfd])), 15);
  }

  answer(p) {
    const k = p.map((b) => b.toString(16).padStart(2, '0')).join(' ');
    const s = (Date.now() - this.t0) / 1000;
    const busy = s % 20 > 6 && s % 20 < 15;         // signal reçu 9 s sur 20
    const tx = s % 40 > 30 && s % 40 < 34;          // émission 4 s sur 40
    const sm = busy ? 120 + Math.round(40 * Math.sin(s * 3)) : 0;
    switch (k) {
      case '03': return bcdLE(439_412_500, 5);
      // DV pendant 60 s, puis FM pendant 30 s (DESKPTT_CIV_SIM=fm : toujours FM, =dv : toujours DV).
      case '04': return this.mode(s) === 'DV' ? [0x17, 0x01] : [0x05, 0x01];
      case '07 d2': return [0x00];
      case '0f': return [0x11];
      case '0c': return bcdLE(76000, 3); // 7,6 MHz en pas de 100 Hz
      case '16 5d': return [0x01];
      case '1b 01': return [0x00, 0x08, 0x85];
      case '14 01': return lvl(128);
      case '14 03': return lvl(40);
      case '14 0a': return lvl(255);
      case '14 0b': return lvl(150);
      case '14 16': return lvl(0);
      case '15 01': return [busy ? 1 : 0];
      case '15 02': return lvl(sm);
      case '15 05': return [busy ? 1 : 0];
      case '15 11': return lvl(tx ? 255 : 0);
      case '16 42': return [0x01];
      case '16 43': return [0x00];
      case '16 46': return [0x00];
      case '16 4b': return [0x00];
      case '16 59': return [0x01];
      case '16 5b': return [0x00];
      case '16 5c': return [0x01];
      case '19 00': return [ADDR];
      case '1b 00': return [0x00, 0x08, 0x85];
      case '1b 02': return [0x00, 0x00, 0x23];
      case '1b 07': return [0x00];
      case '1c 00': return [tx ? 1 : 0];
      case '1f 00': return [...txt('F4IZC', 8), ...txt('5200', 4)];
      case '1f 01': return [...txt('CQCQCQ', 8), ...txt('F1ZXX  B', 8), ...txt('F1ZXX  G', 8)];
      case '1f 02': return txt('DeskPTT CI-V test', 20);
      case '20 00 00': case '20 01 00': case '20 02 00': case '20 03 00': case '20 04 00': case '22 01 00': return [0x00];
      case '20 00 02': return s < 8 ? [0xff] : [0x08, 0x00, ...txt(s % 60 < 30 ? 'F5ABC' : 'ON4XYZ', 8), ...txt(s % 60 < 30 ? 'ID52' : '5100', 4), ...txt('CQCQCQ', 8), ...txt('F1ZXX  B', 8), ...txt('F1ZXX  G', 8)];
      case '20 01 02': return s < 8 ? [0xff] : [...txt('73 de Paris', 20), ...txt('F5ABC', 8), ...txt('ID52', 4)];
      case '20 02 02': return [busy ? 0x50 : 0x00];
      // Station D-PRS à ~25 km au sud-ouest ; position et météo en alternance (30 s).
      case '20 03 02': return s % 60 < 30
        ? [0x00, ...txt('F5ABC-7', 9), ...txt('/>', 2), ...digits('4840000001'), ...digits('000210000001'), ...digits('00352000'), ...digits('0270'), ...digits('000452'), ...digits('20261129103015'), 0x03, 0x02, 0x03, 0x00]
        : [0x03, ...txt('F6WX', 9), ...txt('/_', 2), ...digits('4845500001'), ...digits('000235000001'), ...digits('20261129103500'), ...digits('0225'), ...digits('0042'), ...digits('0081'), ...digits('0125'), 0x00, ...digits('0002'), ...digits('0034'), ...digits('0010'), ...digits('0078'), ...digits('010132')];
      case '20 04 02': return [...txt('F5ABC-7', 9), ...txt('QRV sur le relais', 17)];
      case '22 02': return [0x01];
      case '22 04': return [0x00];
      case '22 05': return [0x00];
      case '23 00': return [...digits('4851234001'), ...digits('000221234001'), ...digits('00352000'), ...digits('0000'), ...digits('000000'), ...digits('20261129103000')];
      case '23 01': return [0x01];
      case '23 02': return [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
      case '24 00 00': return [0x01];
      default: return null; // FA : commande refusée (22 03 volontairement absent, pour tester)
    }
  }

  mode(s) {
    const env = String(process.env.DESKPTT_CIV_SIM).toLowerCase();
    if (env === 'fm') return 'FM';
    if (env === 'dv') return 'DV';
    return s % 90 < 60 ? 'DV' : 'FM';
  }

  static async list() {
    return [{ path: 'SIM-ID5200', friendlyName: 'SIM-ID5200 (simulated ID-5200 CI-V)' }];
  }
}

module.exports = { SimPort };
