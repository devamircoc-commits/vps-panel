'use strict';
// Login for the online panel: scrypt password hashes, TOTP two-factor codes (RFC 6238), sessions and lockout.
const crypto = require('crypto');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function b32decode(str) {
  const clean = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

function hotp(key, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(msg).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
}

const newTotpSecret = () => b32encode(crypto.randomBytes(20));
const totpUri = (secret, account, issuer) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

/** Returns the matched time-step (for replay protection) or -1. Allows ±1 step (30 s) of clock drift. */
function verifyTotp(secret, code, now = Date.now()) {
  code = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) return -1;
  const key = b32decode(secret);
  const step = Math.floor(now / 30000);
  for (const d of [0, -1, 1]) {
    const c = hotp(key, step + d);
    if (crypto.timingSafeEqual(Buffer.from(c), Buffer.from(code))) return step + d;
  }
  return -1;
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex');
  return { salt, hash, algo: 'scrypt-32768-8-1' };
}
function checkPassword(pw, rec) {
  if (!rec || !rec.salt || !rec.hash) return false;
  const got = crypto.scryptSync(String(pw), rec.salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const want = Buffer.from(rec.hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

class Sessions {
  constructor({ idleMs = 2 * 3600e3, maxMs = 12 * 3600e3 } = {}) { this.map = new Map(); this.idleMs = idleMs; this.maxMs = maxMs; }
  create(user) {
    const id = crypto.randomBytes(32).toString('base64url');
    this.map.set(id, { user, created: Date.now(), last: Date.now() });
    return id;
  }
  get(id) {
    const s = id && this.map.get(id);
    if (!s) return null;
    const now = Date.now();
    if (now - s.last > this.idleMs || now - s.created > this.maxMs) { this.map.delete(id); return null; }
    s.last = now;
    return s;
  }
  destroy(id) { this.map.delete(id); }
  destroyUser(user) { for (const [id, s] of this.map) if (s.user === user) this.map.delete(id); }
}

/** Per-IP lockout: 5 failures → locked 15 min. Plus a global brake of 30 failures per 15 min. */
class Limiter {
  constructor() { this.ips = new Map(); this.global = []; }
  check(ip) {
    const now = Date.now();
    this.global = this.global.filter((t) => now - t < 15 * 60e3);
    if (this.global.length >= 30) return 'Too many failed logins on this panel. Wait 15 minutes.';
    const r = this.ips.get(ip);
    if (r && r.until > now) return `Too many wrong attempts. Try again in ${Math.ceil((r.until - now) / 60000)} minute(s).`;
    return null;
  }
  fail(ip) {
    const now = Date.now();
    this.global.push(now);
    const r = this.ips.get(ip) || { n: 0, until: 0 };
    r.n += 1;
    if (r.n >= 5) { r.until = now + 15 * 60e3; r.n = 0; }
    this.ips.set(ip, r);
  }
  ok(ip) { this.ips.delete(ip); }
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((p) => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}

module.exports = { newTotpSecret, totpUri, verifyTotp, hashPassword, checkPassword, Sessions, Limiter, parseCookies };
