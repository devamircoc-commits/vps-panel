'use strict';
// VPS Panel — a local control panel for your VPS. Listens on 127.0.0.1 only.
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile, exec: cpExec } = require('child_process');
const { SshSession, shQuote } = require('./lib/ssh');
const { GoDaddy, waitForRecord, TYPES: DNS_TYPES } = require('./lib/godaddy');
const auth = require('./lib/auth');
const http = require('http');
const crypto = require('crypto');
// ---- email (nodemailer, lazy-loaded)
let _mailer = null;
function getMailer() {
  const s = config.smtp || {};
  if (!s.host || !s.user || !s.pass) return null;
  if (!_mailer) {
    try {
      const nodemailer = require('nodemailer');
      _mailer = nodemailer.createTransport({ host: s.host, port: s.port || 587, secure: !!s.secure, auth: { user: s.user, pass: s.pass }, tls: { rejectUnauthorized: false } });
    } catch { return null; }
  }
  return _mailer;
}
function resetMailer() { _mailer = null; }
function esc2(s) { return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
async function sendInviteEmail(to, username, link, invitedBy, role) {
  const mailer = getMailer();
  if (!mailer) return false;
  const host = (config.online && config.online.host) || 'VPS Panel';
  const roleLabel = { admin: 'Admin (full access)', staff: 'Staff (full access except managing users)', viewer: 'Viewer (read-only)', member: 'Member', custom: 'Custom access' }[role] || 'Member';
  await mailer.sendMail({
    from: config.smtp.from || config.smtp.user,
    to,
    subject: `You've been invited to ${host}`,
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;padding:24px"><h2 style="color:#111;margin-top:0">You're invited!</h2><p><b>${esc2(invitedBy)}</b> has added you to the hosting panel at <b>${esc2(host)}</b>.</p><p>Your role: <b>${esc2(roleLabel)}</b></p><p style="margin:28px 0"><a href="${link}" style="background:#22c55e;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px">Set up your login →</a></p><p style="color:#666;font-size:13px">Or copy this link: <a href="${link}">${link}</a></p><p style="color:#666;font-size:13px">This invite works <b>once</b> and expires in 48 hours.</p></div>`,
    text: `${invitedBy} has invited you to ${host}.\nRole: ${roleLabel}\n\nSet up your login:\n${link}\n\n(expires in 48 hours)`,
  });
  return true;
}


const PORT = Number(process.env.PANEL_PORT) || 4780;
const BIND = '127.0.0.1';
const APP_DIR = __dirname;
const CONFIG_PATH = process.env.PANEL_CONFIG || path.join(APP_DIR, 'config.json');
const KEY_DIR = path.join(APP_DIR, 'keys');
const FILES_ROOT = '/var/www';
const UPLOAD_TMP = path.join(process.env.PANEL_TMP || os.tmpdir(), 'vps-panel-uploads');

const DEFAULT_CONFIG = {
  host: '156.67.214.5',
  port: 22,
  username: 'root',
  authType: 'password',
  keyPath: '',
  knownHosts: {},
  defaults: { baseDomain: 'trickybytes.com', adminUser: 'tbadmin', adminEmail: 'trickybytesdev@gmail.com', uploadMb: 256 },
};

// ---------------------------------------------------------------- config
function loadConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return { ...DEFAULT_CONFIG, ...c, defaults: { ...DEFAULT_CONFIG.defaults, ...(c.defaults || {}) }, knownHosts: c.knownHosts || {} };
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  }
}
function saveConfig() { fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2)); }
let config = loadConfig();
// Online mode: this copy runs on the server itself at https://<config.online.host>, behind login + 2FA.
const ONLINE = !!(config.online && config.online.host);
// Older online configs had a single `auth` login; turn it into the first (admin) user.
if (config.auth && !Array.isArray(config.users)) {
  config.users = [{ ...config.auth, admin: true, created: new Date().toISOString() }];
  delete config.auth;
  try { saveConfig(); } catch { /* ignore */ }
}
if (!Array.isArray(config.users)) config.users = [];
if (!Array.isArray(config.invites)) config.invites = [];

const ssh = new SshSession();
let lastOpts = null;     // connection options incl. secrets — memory only, never written to disk
let serverInfo = null;
const hostKeyId = (o) => `${o.host}:${o.port || 22}`;

// ---------------------------------------------------------------- helpers
const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const ADMIN_RE = /^[A-Za-z0-9_.@-]{3,60}$/;
const EMAIL_RE = /^[^\s@'"`\\]+@[^\s@'"`\\]+\.[^\s@'"`\\]+$/;

function httpErr(status, message) { const e = new Error(message); e.status = status; return e; }
const str = (v) => (typeof v === 'string' ? v : '');
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => {
  if (res.headersSent) { try { res.end(); } catch { /* ignore */ } return; }
  res.status(e.status || 500).json({ error: e.message || String(e) });
});

/** Normalise a remote path and make sure it stays inside /var/www. */
function safePath(p, { minDepth = 0 } = {}) {
  p = str(p) || FILES_ROOT;
  if (/[\0\r\n]/.test(p)) throw httpErr(400, 'Invalid path');
  let n = path.posix.normalize('/' + p).replace(/\/+$/, '') || '/';
  if (n !== FILES_ROOT && !n.startsWith(FILES_ROOT + '/')) throw httpErr(400, `Only paths inside ${FILES_ROOT} are allowed`);
  const depth = n === FILES_ROOT ? 0 : n.slice(FILES_ROOT.length + 1).split('/').length;
  if (depth < minDepth) throw httpErr(400, minDepth === 1 ? 'Pick a folder inside /var/www' : 'That would delete a whole site folder — use "Remove site" on the Sites page instead');
  return n;
}

function state() {
  return {
    mode: ONLINE ? 'online' : 'local',
    onlineHost: ONLINE ? config.online.host : (config.deployed && config.deployed.host) || '',
    connected: ssh.connected,
    user: ssh.user,
    sudo: ssh.sudo,
    config: {
      host: config.host, port: config.port, username: config.username, authType: config.authType,
      keyPath: config.keyPath, hasKey: !!(config.keyPath && fs.existsSync(config.keyPath)),
      fingerprint: config.knownHosts[hostKeyId(config)] || null, defaults: config.defaults,
      godaddy: {
        configured: !!gd(), auto: autoDnsOn(),
        method: gd() ? (config.godaddy.token ? 'token' : 'key') : '',
        keyHint: gd() ? (config.godaddy.token || config.godaddy.key).slice(0, 4) + '...' : '',
      },
    },
    info: serverInfo,
  };
}

async function loadServerInfo() {
  const r = await ssh.runScript('server-info.sh');
  const info = {};
  for (const line of r.out.split('\n')) {
    const i = line.indexOf('=');
    if (i > 0) info[line.slice(0, i)] = line.slice(i + 1).trim();
  }
  serverInfo = info;
  return info;
}

async function doConnect(opts) {
  const known = config.knownHosts[hostKeyId(opts)];
  const result = await ssh.connect(opts, known);
  lastOpts = opts;
  config.host = opts.host;
  config.port = opts.port;
  config.username = opts.username;
  config.authType = opts.authType;
  if (opts.authType === 'key') config.keyPath = opts.keyPath;
  config.knownHosts[hostKeyId(opts)] = result.fingerprint;
  saveConfig();
  await loadServerInfo().catch((e) => { console.error('[info]', e.message); serverInfo = null; });
}

/** Middleware: make sure SSH is up, reconnecting silently if we still have the credentials. */
const requireConn = wrap(async (req, res, next) => {
  if (!ssh.connected) {
    if (lastOpts) await doConnect(lastOpts);
    else throw httpErr(409, 'Not connected to the server. Open "Connection" and connect first.');
  }
  next();
});

/** Run a server script and stream its output to the browser as it happens. Optional pre/post hooks write to the same log. */
async function streamScript(res, name, args, stdin, { pre, post } = {}) {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  const write = (s) => res.write(s);
  try {
    if (pre) await pre(write);
    const r = await ssh.runScript(name, args, { stdin, onData: write });
    if (post) {
      const line = r.out.split('\n').find((l) => l.startsWith('@@RESULT '));
      let result = null; try { result = line ? JSON.parse(line.slice(9)) : null; } catch { /* ignore */ }
      await post(r.code, write, result);
    }
    res.write(`\n@@EXIT ${r.code}\n`);
  } catch (e) {
    res.write(`\n@@ERROR ${e.message}\n@@EXIT 1\n`);
  }
  res.end();
}

// ---------------------------------------------------------------- GoDaddy DNS
let gdClient = null;
function gd() {
  const g = config.godaddy;
  if (!g || !(g.token || (g.key && g.secret))) return null;
  const creds = g.token ? { token: g.token } : { key: g.key, secret: g.secret };
  const id = g.token ? 'pat:' + g.token : `key:${g.key}:${g.secret}`;
  if (!gdClient || gdClient.id !== id) gdClient = new GoDaddy(creds);
  return gdClient;
}
const autoDnsOn = () => !!(gd() && config.godaddy.auto !== false);
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const PRIVATE_IP = /^(10|127|172\.(1[6-9]|2\d|3[01])|192\.168)\./;
function publicIp() {
  if (IPV4.test(config.host) && !PRIVATE_IP.test(config.host)) return config.host;
  const ips = ((serverInfo && serverInfo.ips) || '').split(' ').filter((x) => IPV4.test(x) && !PRIVATE_IP.test(x));
  return ips[0] || null;
}

/** Point <domain> at this server in GoDaddy and wait until it is live. Never throws; problems become warnings. */
async function autoDns(domain, write) {
  if (!autoDnsOn()) return;
  write('@@STEP Setting up the address at GoDaddy\n');
  try {
    const ip = publicIp();
    if (!ip) { write("@@WARN Could not work out the server's public IP. Add the DNS record by hand.\n"); return; }
    const g = gd();
    const sp = await g.split(domain);
    if (!sp) { write(`@@WARN ${domain} is not in your GoDaddy account. Add its DNS record by hand.\n`); return; }
    if (sp.name !== '@') {
      const cname = await g.records(sp.zone, 'CNAME', sp.name).catch(() => []);
      if (cname.length) { write(`@@WARN ${domain} already has a CNAME record at GoDaddy (to ${cname[0].data}). It was left alone. Change it in DNS Zone Editor if needed.\n`); return; }
    }
    const existing = await g.records(sp.zone, 'A', sp.name).catch(() => []);
    if (existing.some((r) => r.data !== ip)) {
      write(`@@WARN ${domain} already points to ${existing.map((r) => r.data).join(', ')} at GoDaddy, so it was NOT changed (something else may use it). Change it in DNS Zone Editor if you are sure.\n`);
      return;
    }
    if (existing.length) write(`    DNS already points to ${ip}\n`);
    else { await g.setRecords(sp.zone, 'A', sp.name, [{ data: ip, ttl: 600 }]); write(`    Added A record "${sp.name}" -> ${ip} in ${sp.zone}\n`); }
    write('    Waiting for the address to go live (usually under a minute)...\n');
    const ok = await waitForRecord(sp.zone, domain, ip, { onTick: (sec) => { if (sec % 30 < 5) write(`    still waiting (${sec}s)...\n`); } });
    write(ok ? '    The address is live\n' : '@@WARN GoDaddy has not published the record yet. If the padlock step fails, click "Add padlock" in a few minutes.\n');
  } catch (e) { write(`@@WARN GoDaddy DNS: ${e.message}\n`); }
}

/** Remove the A record for <domain> if it still points at this server. */
async function removeDns(domain, write) {
  if (!gd()) return;
  try {
    const g = gd(); const ip = publicIp();
    const sp = await g.split(domain);
    if (!sp || sp.name === '@') return;
    const existing = await g.records(sp.zone, 'A', sp.name).catch(() => []);
    if (!existing.length) return;
    if (existing.every((r) => r.data === ip)) { await g.deleteRecords(sp.zone, 'A', sp.name); write(`    Removed DNS record "${sp.name}" from ${sp.zone} at GoDaddy\n`); }
    else write(`@@WARN The DNS record for ${domain} points somewhere else, so it was left alone.\n`);
  } catch (e) { write(`@@WARN GoDaddy DNS: ${e.message}\n`); }
}

// ---------------------------------------------------------------- app
const app = express();
app.disable('x-powered-by');

// Only answer requests addressed to this panel (blocks DNS-rebinding tricks).
// Online, the public address is only accepted when it came through our Nginx over https.
app.use((req, res, next) => {
  const h = req.headers.host;
  const local = h === `127.0.0.1:${PORT}` || h === `localhost:${PORT}`;
  const publicHost = ONLINE && h === config.online.host;
  if (!local && !publicHost) return res.status(403).send('Forbidden');
  req.isPublic = publicHost;
  req.secure2 = !publicHost || req.get('X-Forwarded-Proto') === 'https';
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (publicHost) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});
// Every state-changing call must carry a custom header. Other websites can't add it without a CORS preflight, which we never approve.
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-Panel') !== '1') return res.status(403).json({ error: 'Missing X-Panel header' });
  next();
});

// ---------------------------------------------------------------- login (online panel only)
const sessions = new auth.Sessions();
const limiter = new auth.Limiter();
const DUMMY_HASH = auth.hashPassword(crypto.randomBytes(16).toString('hex'));

// ---- activity log (who did what) — JSON lines next to the config
const ACTIVITY_PATH = path.join(path.dirname(CONFIG_PATH), 'activity.log');
function logActivity(user, action, detail) {
  const line = JSON.stringify({ t: new Date().toISOString(), user: user || 'local', action, detail: detail ? String(detail).slice(0, 300) : '' });
  fs.appendFile(ACTIVITY_PATH, line + '\n', () => {});
}
function readActivity(n = 200) {
  try {
    const lines = fs.readFileSync(ACTIVITY_PATH, 'utf8').trim().split('\n').slice(-n);
    return lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
  } catch { return []; }
}
const ACTION_NAMES = {
  '/api/sites/install': 'Installed WordPress', '/api/sites/create': 'Created a website', '/api/sites/remove': 'Deleted a website', '/api/sites/ssl': 'Added a padlock (SSL)',
  '/api/files/upload': 'Uploaded files', '/api/files/delete': 'Deleted files', '/api/files/rename': 'Renamed a file', '/api/files/write': 'Edited a file', '/api/files/mkdir': 'Created a folder',
  '/api/files/extract': 'Unzipped a file', '/api/files/compress': 'Zipped files', '/api/files/fix-perms': 'Repaired permissions',
  '/api/db/create': 'Created a database', '/api/db/delete': 'Deleted a database', '/api/db/password': 'Changed a database password', '/api/db/import': 'Imported a database',
  '/api/wp/update': 'Updated WordPress', '/api/wp/reset-password': 'Reset a WordPress password', '/api/wp/plugin': 'Changed a plugin',
  '/api/php': 'Changed PHP settings', '/api/blocks/add': 'Blocked an IP', '/api/blocks/remove': 'Unblocked an IP', '/api/backups/create': 'Made a backup', '/api/backups/delete': 'Deleted a backup',
  '/api/cron/add': 'Added a scheduled task', '/api/cron/delete': 'Deleted a scheduled task', '/api/services/restart': 'Restarted a service',
  '/api/sftp/create': 'Created an FTP account', '/api/sftp/delete': 'Deleted an FTP account', '/api/sftp/passwd': 'Changed an FTP password',
  '/api/pma/install': 'Installed/updated phpMyAdmin', '/api/pma/remove': 'Removed phpMyAdmin', '/api/dns/record': 'Added a DNS record', '/api/dns/record/delete': 'Deleted a DNS record',
  '/api/defaults': 'Changed settings', '/api/dns/settings': 'Changed GoDaddy settings', '/api/dns/forget': 'Disconnected GoDaddy',
  '/api/users/invite': 'Invited a user', '/api/users/delete': 'Removed a user', '/api/users/reset': 'Reset a user\'s login', '/api/me/password': 'Changed own password',
};
function describeRequest(req) {
  const b = req.body || {};
  const q = req.query || {};
  const parts = [b.domain, b.name, b.user && req.path !== '/api/auth/login' ? b.user : null, b.ip, b.plugin, b.id, b.zone && `${b.type || ''} ${b.name || ''}.${b.zone}`, b.path, b.from && `${b.from} → ${b.to}`, b.root, q.path].filter(Boolean);
  if (Array.isArray(b.paths)) parts.push(b.paths.slice(0, 5).join(', ') + (b.paths.length > 5 ? '…' : ''));
  return [...new Set(parts.map(String))].join(' · ').slice(0, 300);
}
const SESSION_COOKIE = 'vp_sess';
function clientIp(req) { return (req.socket.remoteAddress === '127.0.0.1' && req.get('X-Real-IP')) || req.socket.remoteAddress || '?'; }
function currentSession(req) { return sessions.get(auth.parseCookies(req.headers.cookie)[SESSION_COOKIE]); }
app.use((req, res, next) => {
  if (!ONLINE) return next();
  const p = req.path;
  const isAsset = !p.startsWith('/api') && !p.startsWith('/pma') && (p === '/' || /^\/[\w.-]+\.(html|js|css|svg|png|ico)$/.test(p));
  if (isAsset || p.startsWith('/api/auth/')) return next();
  const s = currentSession(req);
  if (s && config.users.some((u) => u.user === s.user)) { req.user = s.user; return next(); }
  if (p.startsWith('/api')) return res.status(401).json({ error: 'Please log in.', auth: true });
  return res.redirect('/');
});
app.get('/api/auth/status', (req, res) => {
  const s = currentSession(req);
  const u = s && config.users.find((x) => x.user === s.user);
  res.json({ online: ONLINE, loggedIn: !ONLINE || !!u, user: u ? u.user : null, admin: !!(u && u.admin) });
});
app.post('/api/auth/login', express.json({ limit: '10kb' }), (req, res) => {
  if (!ONLINE) return res.json({ ok: true });
  if (!req.secure2) return res.status(400).json({ error: 'For your safety the panel only accepts logins over https. Add the padlock to this address first.' });
  const ip = clientIp(req);
  const blocked = limiter.check(ip);
  if (blocked) return res.status(429).json({ error: blocked });
  const b = req.body || {};
  const name = str(b.user).trim().toLowerCase().slice(0, 100);
  // Always do the (slow) password check, even for unknown users, so timing doesn't reveal which names exist.
  const a = config.users.find((u) => u.user === name) || { password: DUMMY_HASH, totp: auth.newTotpSecret() };
  const passOk = auth.checkPassword(str(b.password).slice(0, 1000), a.password);
  const step = auth.verifyTotp(a.totp, b.code);
  if (!a.user || !passOk || step < 0 || step <= (a.lastStep || 0)) {
    limiter.fail(ip);
    console.log(`[auth] failed login for "${name}" from ${ip}`);
    return res.status(401).json({ error: 'Wrong username, password or 6-digit code.' });
  }
  limiter.ok(ip);
  a.lastStep = step; a.lastLogin = new Date().toISOString(); saveConfig();
  const id = sessions.create(a.user);
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${id}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`);
  logActivity(a.user, 'Signed in', ip);
  res.json({ ok: true });
});
// ---- invites: a partner opens the link, sets his own password and his own 2FA
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
function findInvite(token) {
  const now = Date.now();
  config.invites = config.invites.filter((i) => i.expires > now);
  return config.invites.find((i) => i.hash === sha(token)) || null;
}
const inviteGuard = (req, res) => {
  if (!ONLINE) { res.status(400).json({ error: 'Invites only work on the online panel.' }); return null; }
  const ip = clientIp(req);
  const blocked = limiter.check(ip);
  if (blocked) { res.status(429).json({ error: blocked }); return null; }
  const inv = findInvite(str(req.body && req.body.token || req.query.token));
  if (!inv) { limiter.fail(ip); res.status(404).json({ error: 'This invite link is not valid any more. Ask for a new one.' }); return null; }
  return inv;
};
app.get('/api/auth/invite', (req, res) => { const inv = inviteGuard(req, res); if (inv) res.json({ user: inv.user, admin: inv.admin, by: inv.by, expires: inv.expires }); });
app.post('/api/auth/invite/start', express.json({ limit: '10kb' }), wrap(async (req, res) => {
  const inv = inviteGuard(req, res); if (!inv) return;
  inv.totp = inv.totp || auth.newTotpSecret();
  saveConfig();
  const QRCode = require('qrcode');
  res.json({ user: inv.user, secret: inv.totp.replace(/(.{4})/g, '$1 ').trim(), qr: await QRCode.toDataURL(auth.totpUri(inv.totp, inv.user, `VPS Panel (${config.online.host})`), { margin: 1, width: 220 }) });
}));
app.post('/api/auth/invite/finish', express.json({ limit: '10kb' }), (req, res) => {
  if (!req.secure2) return res.status(400).json({ error: 'Please open the invite link with https.' });
  const inv = inviteGuard(req, res); if (!inv) return;
  const password = str(req.body.password);
  if (password.length < 12 || password.length > 200) return res.status(400).json({ error: 'Use a password of at least 12 characters.' });
  if (!inv.totp) return res.status(400).json({ error: 'Scan the code with your app first.' });
  const step = auth.verifyTotp(inv.totp, req.body.code);
  if (step < 0) { limiter.fail(clientIp(req)); return res.status(400).json({ error: 'The 6-digit code is not right. Check the time on your phone and try the newest code.' }); }
  const existing = config.users.find((u) => u.user === inv.user);
  const rec = { user: inv.user, password: auth.hashPassword(password), totp: inv.totp, lastStep: step, admin: !!inv.admin, role: inv.role || (inv.admin ? 'admin' : 'member'), permissions: inv.permissions || null, email: inv.email || null, created: (existing && existing.created) || new Date().toISOString(), invitedBy: inv.by };
  if (existing) Object.assign(existing, rec); else config.users.push(rec);
  config.invites = config.invites.filter((i) => i !== inv);
  saveConfig();
  sessions.destroyUser(inv.user);
  logActivity(inv.user, existing ? 'Set a new login (reset)' : 'Joined the panel', `invited by ${inv.by}`);
  res.json({ ok: true, user: inv.user });
});

app.post('/api/auth/logout', (req, res) => {
  const id = auth.parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (id) sessions.destroy(id);
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- phpMyAdmin through the SSH tunnel (/pma/)
app.use('/pma', (req, res) => {
  if (req.originalUrl === '/pma' || req.originalUrl.startsWith('/pma?')) return res.redirect('/pma/' + req.originalUrl.slice(4));
  const pma = config.pma;
  if (!pma || !pma.port || !pma.secret) return res.status(503).type('html').send('<p style="font-family:sans-serif">phpMyAdmin is not installed yet. Open the panel → <b>phpMyAdmin</b> and click Install.</p>');
  const ready = ssh.connected ? Promise.resolve() : lastOpts ? doConnect(lastOpts) : Promise.reject(new Error('The panel is not connected to the server.'));
  ready.then(() => {
    ssh.client.forwardOut('127.0.0.1', 0, '127.0.0.1', pma.port, (err, stream) => {
      if (err) { res.status(502).send('Could not reach phpMyAdmin: ' + err.message); return; }
      const headers = { ...req.headers };
      const cookies = auth.parseCookies(headers.cookie);
      delete cookies[SESSION_COOKIE];
      headers.cookie = Object.entries(cookies).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ');
      if (!headers.cookie) delete headers.cookie;
      const proto = req.isPublic ? 'https' : 'http';
      headers['x-vps-panel'] = pma.secret;
      headers['x-vps-panel-base'] = `${proto}://${req.headers.host}/pma/`;
      headers.connection = 'close';
      // No `agent` option: with agent:false Node ignores createConnection and dials localhost instead of the tunnel.
      const preq = http.request({ method: req.method, path: req.url, headers, createConnection: () => stream });
      preq.on('response', (pres) => { res.writeHead(pres.statusCode, pres.headers); pres.pipe(res); });
      preq.on('error', () => { if (!res.headersSent) res.status(502).send('phpMyAdmin did not answer.'); else res.end(); });
      req.pipe(preq);
    });
  }, (e) => res.status(502).send(e.message));
});

app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(APP_DIR, 'public'), { index: 'index.html' }));

// Record every change (POST) in the activity log, once it has finished successfully.
app.use('/api', (req, res, next) => {
  if (req.method !== 'POST' || req.path.startsWith('/auth/')) return next();
  const name = ACTION_NAMES['/api' + req.path];
  if (!name) return next();
  res.on('finish', () => { if (res.statusCode < 400) logActivity(req.user || (ONLINE ? '?' : 'PC panel'), name, describeRequest(req)); });
  next();
});

// ---- users (online panel)
const requireAdmin = (req, res, next) => {
  if (!ONLINE) return res.status(400).json({ error: 'Users are managed in the online panel.' });
  const me = config.users.find((u) => u.user === req.user);
  if (!me || !me.admin) return res.status(403).json({ error: 'Only an admin can do this.' });
  next();
};
const USER_RE = /^[a-z][a-z0-9_.-]{2,30}$/;
function makeInvite(user, { admin, role, permissions, email } = {}, by) {
  const token = crypto.randomBytes(32).toString('base64url');
  config.invites = config.invites.filter((i) => i.user !== user);
  const isAdmin = role === 'admin' || (admin && !role);
  const finalRole = (['admin','staff','viewer','member','custom'].includes(role) ? role : (isAdmin ? 'admin' : 'member'));
  config.invites.push({ user, admin: isAdmin, role: finalRole, permissions: finalRole === 'custom' ? (permissions || {}) : null, email: email || null, by, hash: sha(token), expires: Date.now() + 48 * 3600e3 });
  saveConfig();
  return { link: `https://${config.online.host}/#/invite/${token}`, expires: Date.now() + 48 * 3600e3 };
}
app.get('/api/users', (req, res) => {
  if (!ONLINE) return res.json({ online: false, users: [], invites: [] });
  res.json({
    online: true, me: req.user,
    users: config.users.map((u) => ({ user: u.user, admin: !!u.admin, role: u.role || (u.admin ? 'admin' : 'member'), permissions: u.permissions || null, email: u.email || null, created: u.created, lastLogin: u.lastLogin || null, invitedBy: u.invitedBy || null })),
    invites: config.invites.filter((i) => i.expires > Date.now()).map((i) => ({ user: i.user, admin: i.admin, role: i.role || (i.admin ? 'admin' : 'member'), email: i.email || null, by: i.by, expires: i.expires })),
  });
});
app.post('/api/users/invite', requireAdmin, wrap(async (req, res) => {
  const user = str(req.body.user).trim().toLowerCase();
  if (!USER_RE.test(user)) return res.status(400).json({ error: 'Username: 3–31 lowercase letters, numbers or _ . - starting with a letter.' });
  if (config.users.some((u) => u.user === user)) return res.status(409).json({ error: 'That user already exists. Use "Reset login" to send them a new link.' });
  const email = str(req.body.email).trim();
  const role = str(req.body.role) || 'member';
  const permissions = req.body.permissions || null;
  const r = makeInvite(user, { role, email: email || null, permissions }, req.user);
  let emailSent = false;
  if (email && EMAIL_RE.test(email)) {
    emailSent = await sendInviteEmail(email, user, r.link, req.user, role).catch(() => false);
  }
  res.json({ ...r, emailSent });
}));
app.post('/api/users/reset', requireAdmin, wrap(async (req, res) => {
  const u = config.users.find((x) => x.user === str(req.body.user));
  if (!u) return res.status(404).json({ error: 'No such user' });
  if (u.user === req.user) return res.status(400).json({ error: 'Use "Change my password" for your own account.' });
  // The old password and 2FA stop working right away; the new link lets them set fresh ones.
  u.password = auth.hashPassword(crypto.randomBytes(24).toString('hex'));
  u.totp = auth.newTotpSecret();
  sessions.destroyUser(u.user);
  const r = makeInvite(u.user, { role: u.role, email: u.email }, req.user);
  let emailSent = false;
  if (u.email && EMAIL_RE.test(u.email)) {
    emailSent = await sendInviteEmail(u.email, u.user, r.link, req.user, u.role || 'member').catch(() => false);
  }
  res.json({ ...r, emailSent });
}));
app.post('/api/users/delete', requireAdmin, (req, res) => {
  const name = str(req.body.user);
  if (name === req.user) return res.status(400).json({ error: "You can't remove yourself." });
  const remaining = config.users.filter((u) => u.user !== name);
  const hadInvite = config.invites.some((i) => i.user === name);
  if (remaining.length === config.users.length && !hadInvite) return res.status(404).json({ error: 'No such user' });
  if (!remaining.some((u) => u.admin)) return res.status(400).json({ error: 'At least one admin must stay.' });
  config.users = remaining;
  config.invites = config.invites.filter((i) => i.user !== name);
  saveConfig();
  sessions.destroyUser(name);
  res.json({ ok: true });
});
app.post('/api/me/password', (req, res) => {
  if (!ONLINE) return res.status(400).json({ error: 'Only for the online panel.' });
  const me = config.users.find((u) => u.user === req.user);
  const b = req.body || {};
  if (!me || !auth.checkPassword(str(b.current), me.password)) return res.status(400).json({ error: 'Your current password is not right.' });
  const step = auth.verifyTotp(me.totp, b.code);
  if (step < 0 || step <= (me.lastStep || 0)) return res.status(400).json({ error: 'The 6-digit code is not right (or was already used). Wait for the next code.' });
  if (str(b.password).length < 12) return res.status(400).json({ error: 'Use a new password of at least 12 characters.' });
  me.password = auth.hashPassword(str(b.password)); me.lastStep = step;
  saveConfig();
  res.json({ ok: true });
});

// Viewer users: read-only — block all state-changing requests
app.use('/api', (req, res, next) => {
  if (!ONLINE || req.method === 'GET' || req.path.startsWith('/auth/') || !req.user) return next();
  const u = config.users.find((x) => x.user === req.user);
  if (u && u.role === 'viewer') return res.status(403).json({ error: "Your account is view-only. Ask an admin to give you more permissions." });
  next();
});

// ---- SMTP config (for email invites)
app.get('/api/smtp', requireAdmin, (req, res) => {
  const s = config.smtp || {};
  res.json({ host: s.host || '', port: s.port || 587, secure: !!s.secure, user: s.user || '', from: s.from || '', hasPass: !!(s.pass), configured: !!(s.host && s.user && s.pass) });
});
app.post('/api/smtp', requireAdmin, wrap(async (req, res) => {
  const b = req.body || {};
  config.smtp = { host: str(b.host).trim(), port: Number(b.port) || 587, secure: !!b.secure, user: str(b.user).trim(), pass: str(b.pass) || (config.smtp && config.smtp.pass) || '', from: str(b.from).trim() };
  saveConfig(); resetMailer();
  res.json({ ok: true });
}));
app.post('/api/smtp/test', requireAdmin, wrap(async (req, res) => {
  const mailer = getMailer();
  if (!mailer) return res.status(400).json({ error: 'SMTP not configured. Fill in host, username and password first.' });
  const to = str((req.body || {}).to || '').trim() || (config.smtp && config.smtp.user) || '';
  if (!to) return res.status(400).json({ error: 'Enter a recipient address.' });
  await mailer.sendMail({ from: config.smtp.from || config.smtp.user, to, subject: 'VPS Panel — email test', text: 'If you got this, your email settings are working correctly.' });
  res.json({ ok: true });
}));

app.get('/api/activity', (req, res) => res.json({ items: readActivity(300) }));

// ---- connection
app.get('/api/state', (req, res) => res.json(state()));

app.post('/api/connect', wrap(async (req, res) => {
  const b = req.body || {};
  let opts;
  if (b.useSaved) {
    if (config.authType !== 'key' || !config.keyPath) throw httpErr(400, 'No saved key — enter the password.');
    opts = { host: config.host, port: config.port, username: config.username, authType: 'key', keyPath: config.keyPath };
  } else {
    opts = {
      host: str(b.host).trim(), port: Number(b.port) || 22, username: str(b.username).trim() || 'root',
      authType: b.authType === 'key' ? 'key' : 'password', password: str(b.password),
      keyPath: str(b.keyPath).trim(), passphrase: str(b.passphrase),
    };
  }
  if (!opts.host) throw httpErr(400, 'Enter the server address.');
  if (opts.authType === 'password' && !opts.password) throw httpErr(400, 'Enter the password.');
  if (opts.authType === 'key' && !opts.keyPath) throw httpErr(400, 'Enter the path to your private key.');
  await doConnect(opts);
  res.json(state());
}));

app.post('/api/disconnect', (req, res) => { ssh.disconnect(); lastOpts = null; res.json(state()); });

app.post('/api/forget-hostkey', (req, res) => {
  delete config.knownHosts[hostKeyId({ host: str(req.body.host) || config.host, port: Number(req.body.port) || config.port })];
  saveConfig();
  res.json(state());
});

app.post('/api/defaults', (req, res) => {
  const d = req.body || {};
  const out = { ...config.defaults };
  if (DOMAIN_RE.test(str(d.baseDomain).toLowerCase())) out.baseDomain = d.baseDomain.toLowerCase();
  if (ADMIN_RE.test(str(d.adminUser))) out.adminUser = d.adminUser;
  if (EMAIL_RE.test(str(d.adminEmail))) out.adminEmail = d.adminEmail;
  if (Number(d.uploadMb) >= 2 && Number(d.uploadMb) <= 10240) out.uploadMb = Math.round(Number(d.uploadMb));
  config.defaults = out;
  saveConfig();
  res.json(state());
});

// One click: make an SSH key on this PC, install it on the server, and use it from now on (no stored password).
app.post('/api/setup-key', requireConn, wrap(async (req, res) => {
  fs.mkdirSync(KEY_DIR, { recursive: true });
  const keyPath = path.join(KEY_DIR, 'vps_panel_ed25519');
  if (!fs.existsSync(keyPath)) {
    await new Promise((resolve, reject) => execFile('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'vps-panel', '-f', keyPath],
      (err, _o, stderr) => (err ? reject(new Error(`ssh-keygen failed: ${stderr || err.message}`)) : resolve())));
  }
  const pub = fs.readFileSync(keyPath + '.pub', 'utf8').trim();
  if (!/^ssh-ed25519 [A-Za-z0-9+/=]+ vps-panel$/.test(pub)) throw httpErr(500, 'Unexpected public key format');
  const r = await ssh.exec(`umask 077; mkdir -p ~/.ssh && touch ~/.ssh/authorized_keys && (grep -qxF ${shQuote(pub)} ~/.ssh/authorized_keys || echo ${shQuote(pub)} >> ~/.ssh/authorized_keys); command -v restorecon >/dev/null && restorecon -R ~/.ssh; true`);
  if (r.code !== 0) throw httpErr(500, `Could not install the key: ${r.err || r.out}`);
  // Prove the key works before switching to it.
  const test = new SshSession();
  try {
    await test.connect({ host: config.host, port: config.port, username: config.username, authType: 'key', keyPath }, config.knownHosts[hostKeyId(config)]);
  } catch (e) {
    throw httpErr(500, `The key was added but logging in with it failed: ${e.message}`);
  } finally { test.disconnect(); }
  config.authType = 'key';
  config.keyPath = keyPath;
  lastOpts = { host: config.host, port: config.port, username: config.username, authType: 'key', keyPath };
  saveConfig();
  res.json(state());
}));

// ---- server & sites
app.get('/api/server-info', requireConn, wrap(async (req, res) => { res.json(await loadServerInfo()); }));

app.get('/api/sites', requireConn, wrap(async (req, res) => {
  const r = await ssh.runScript('list-sites.sh');
  const managed = {};
  const nginxSites = [];
  for (const line of r.out.split('\n')) {
    const p = line.split('|');
    if (p[0] === 'managed') managed[p[1]] = { mroot: p[2], db: p[3], created: p[4], certExpires: p[5] || null, type: p[6] || 'wordpress', target: p[7] || '' };
    else if (p[0] === 'nginx') {
      const names = [...new Set(p[2].trim().split(/\s+/).filter((n) => n && n !== '_' && n !== 'localhost'))];
      nginxSites.push({ file: p[1], names, ssl: p[3] === '1', root: p[4] || '', wordpress: p[5] === '1', redirect: p[6] || '' });
    }
  }
  const sites = nginxSites
    .filter((s) => s.names.length)
    .map((s) => {
      const domain = s.names.find((n) => managed[n]) || s.names[0];
      const m = managed[domain] || {};
      const type = s.wordpress ? 'wordpress' : s.redirect ? 'redirect' : (m.type || 'site');
      return { domain, names: s.names, file: s.file, ssl: s.ssl, root: s.root, wordpress: s.wordpress, redirect: s.redirect || m.target || '', type, managed: !!managed[domain], db: m.db, created: m.created, certExpires: m.certExpires };
    })
    .sort((a, b) => (b.managed - a.managed) || a.domain.localeCompare(b.domain));
  res.json({ sites });
}));

// Is the (sub)domain pointing at this server yet? Asked from the server itself.
app.get('/api/dns-check', requireConn, wrap(async (req, res) => {
  const domain = str(req.query.domain).trim().toLowerCase();
  if (!DOMAIN_RE.test(domain)) throw httpErr(400, 'Invalid domain');
  // Ask public DNS from this PC (the server's own /etc/hosts can claim its domains are 127.0.0.1).
  const resolved = await require('dns').promises.resolve4(domain).catch(() => []);
  const r = await ssh.exec('hostname -I');
  const serverIps = [...new Set([config.host, ...r.out.trim().split(/\s+/)].filter(Boolean))];
  const exists = await ssh.exec(`test -e ${shQuote('/etc/nginx/conf.d/' + domain + '.conf')} -o -e ${shQuote('/var/www/' + domain)} && echo yes || echo no`);
  let godaddy = null;
  if (autoDnsOn()) { try { const sp = await gd().split(domain); godaddy = sp ? { zone: sp.zone, name: sp.name } : false; } catch { godaddy = null; } }
  res.json({ domain, resolved, serverIps, pointsHere: resolved.some((ip) => serverIps.includes(ip)), taken: exists.out.trim() === 'yes', godaddy });
}));

app.post('/api/sites/install', requireConn, wrap(async (req, res) => {
  const b = req.body || {};
  const domain = str(b.domain).trim().toLowerCase();
  const adminUser = str(b.adminUser).trim() || config.defaults.adminUser;
  const adminEmail = str(b.adminEmail).trim() || config.defaults.adminEmail;
  const title = str(b.title).trim() || domain;
  const uploadMb = Math.round(Number(b.uploadMb) || config.defaults.uploadMb);
  if (!DOMAIN_RE.test(domain)) throw httpErr(400, 'Enter a valid domain, e.g. app.trickybytes.com');
  if (!ADMIN_RE.test(adminUser)) throw httpErr(400, 'Admin username: 3–60 letters, digits or _ . @ -');
  if (!EMAIL_RE.test(adminEmail)) throw httpErr(400, 'Enter a valid admin email');
  if (title.length > 120 || /[\0-\x1f]/.test(title)) throw httpErr(400, 'Site title is too long or has invalid characters');
  if (!(uploadMb >= 2 && uploadMb <= 10240)) throw httpErr(400, 'Upload limit must be 2–10240 MB');
  const args = ['--domain', domain, '--admin-user', adminUser, '--admin-email', adminEmail, '--title', title, '--upload-mb', String(uploadMb)];
  if (b.ssl === false) args.push('--no-ssl');
  let stdin = null;
  if (str(b.dbRootPassword)) { args.push('--db-root-password-stdin'); stdin = b.dbRootPassword + '\n'; }
  await streamScript(res, 'install-wp.sh', args, stdin, { pre: (w) => autoDns(domain, w) });
}));

app.post('/api/sites/ssl', requireConn, wrap(async (req, res) => {
  const domain = str(req.body.domain).trim().toLowerCase();
  const email = str(req.body.email).trim() || config.defaults.adminEmail;
  if (!DOMAIN_RE.test(domain)) throw httpErr(400, 'Invalid domain');
  if (!EMAIL_RE.test(email)) throw httpErr(400, 'Invalid email');
  await streamScript(res, 'ssl.sh', ['--domain', domain, '--email', email], null, { pre: (w) => autoDns(domain, w) });
}));

app.post('/api/sites/remove', requireConn, wrap(async (req, res) => {
  const b = req.body || {};
  const domain = str(b.domain).trim().toLowerCase();
  if (!DOMAIN_RE.test(domain)) throw httpErr(400, 'Invalid domain');
  if (str(b.confirm).trim().toLowerCase() !== domain) throw httpErr(400, 'Type the domain exactly to confirm.');
  const args = ['--domain', domain];
  if (b.backup === false) args.push('--no-backup');
  let stdin = null;
  if (str(b.dbRootPassword)) { args.push('--db-root-password-stdin'); stdin = b.dbRootPassword + '\n'; }
  await streamScript(res, 'remove-site.sh', args, stdin, { post: async (code, w) => { if (code === 0 && b.removeDns !== false) await removeDns(domain, w); } });
}));

// ---- files
const S_IFMT = 0o170000, S_IFDIR = 0o040000, S_IFLNK = 0o120000;

app.get('/api/files/list', requireConn, wrap(async (req, res) => {
  const dir = safePath(req.query.path);
  let list;
  try { list = await ssh.readdir(dir); } catch (e) { throw httpErr(404, `Can't open ${dir}: ${e.message}`); }
  const items = await Promise.all(list.filter((e) => e.filename !== '.' && e.filename !== '..').map(async (e) => {
    const fmt = e.attrs.mode & S_IFMT;
    let type = fmt === S_IFDIR ? 'dir' : fmt === S_IFLNK ? 'link' : 'file';
    if (type === 'link') {
      try { const st = await ssh.stat(path.posix.join(dir, e.filename)); type = (st.mode & S_IFMT) === S_IFDIR ? 'linkdir' : 'linkfile'; } catch { /* broken link */ }
    }
    const parts = e.longname.split(/\s+/);
    return { name: e.filename, type, size: e.attrs.size, mtime: e.attrs.mtime, perms: parts[0], owner: `${parts[2]}:${parts[3]}` };
  }));
  const isDir = (t) => t === 'dir' || t === 'linkdir';
  items.sort((a, b) => (isDir(b.type) - isDir(a.type)) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  res.json({ path: dir, items });
}));

app.get('/api/files/download', requireConn, wrap(async (req, res) => {
  const p = safePath(req.query.path, { minDepth: 1 });
  const st = await ssh.stat(p).catch(() => null);
  if (!st || (st.mode & S_IFMT) === S_IFDIR) throw httpErr(404, 'File not found');
  const name = path.posix.basename(p);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Length', st.size);
  res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  const rs = ssh.createReadStream(p);
  rs.on('error', () => res.destroy());
  rs.pipe(res);
}));

fs.mkdirSync(UPLOAD_TMP, { recursive: true });
const upload = multer({ dest: UPLOAD_TMP, limits: { fileSize: 4 * 1024 ** 3, files: 5000 } });

app.post('/api/files/upload', requireConn, upload.array('files'), wrap(async (req, res) => {
  const files = req.files || [];
  try {
    const dest = safePath(req.query.path, { minDepth: 1 });
    let rels;
    try { rels = JSON.parse(str(req.body.paths)); } catch { rels = null; }
    if (!Array.isArray(rels) || rels.length !== files.length) throw httpErr(400, 'Upload metadata missing');
    const jobs = files.map((f, i) => {
      const rel = str(rels[i]).replace(/\\/g, '/');
      const segs = rel.split('/').filter(Boolean);
      if (!segs.length || segs.some((s) => s === '..' || s === '.' || /[\0\r\n]/.test(s))) throw httpErr(400, `Bad file name: ${rel}`);
      return { local: f.path, remote: path.posix.join(dest, ...segs), top: path.posix.join(dest, segs[0]), dir: path.posix.join(dest, ...segs.slice(0, -1)) };
    });
    const dirs = [...new Set(jobs.map((j) => j.dir).filter((d) => d !== dest))];
    if (dirs.length) {
      const r = await ssh.exec(ssh.asRoot(`mkdir -p -- ${dirs.map(shQuote).join(' ')}`));
      if (r.code !== 0) throw httpErr(500, `mkdir failed: ${r.err}`);
    }
    for (let i = 0; i < jobs.length; i += 4) {
      await Promise.all(jobs.slice(i, i + 4).map((j) => ssh.fastPut(j.local, j.remote).catch((e) => { throw httpErr(500, `Upload of ${j.remote} failed: ${e.message}`); })));
    }
    // New files get the same owner as the folder they landed in, plus the right SELinux label.
    const tops = [...new Set(jobs.map((j) => j.top))].map(shQuote).join(' ');
    await ssh.exec(ssh.asRoot(`chown -R --reference=${shQuote(dest)} -- ${tops}; command -v restorecon >/dev/null && restorecon -R -- ${tops}; true`));
    res.json({ uploaded: jobs.length });
  } finally {
    for (const f of files) fs.unlink(f.path, () => {});
  }
}));

app.post('/api/files/mkdir', requireConn, wrap(async (req, res) => {
  const p = safePath(req.body.path, { minDepth: 2 });
  const parent = path.posix.dirname(p);
  const r = await ssh.exec(ssh.asRoot(`mkdir -- ${shQuote(p)} && chown --reference=${shQuote(parent)} -- ${shQuote(p)}`));
  if (r.code !== 0) throw httpErr(400, r.err.trim() || 'mkdir failed');
  res.json({ ok: true });
}));

app.post('/api/files/delete', requireConn, wrap(async (req, res) => {
  const paths = (Array.isArray(req.body.paths) ? req.body.paths : []).map((p) => safePath(p, { minDepth: 2 }));
  if (!paths.length) throw httpErr(400, 'Nothing selected');
  const r = await ssh.exec(ssh.asRoot(`rm -rf -- ${paths.map(shQuote).join(' ')}`));
  if (r.code !== 0) throw httpErr(500, r.err.trim() || 'Delete failed');
  res.json({ deleted: paths.length });
}));

app.post('/api/files/rename', requireConn, wrap(async (req, res) => {
  const from = safePath(req.body.from, { minDepth: 2 });
  const to = safePath(req.body.to, { minDepth: 2 });
  if (await ssh.stat(to).then(() => true, () => false)) throw httpErr(409, 'Something with that name already exists');
  await ssh.rename(from, to);
  res.json({ ok: true });
}));

app.post('/api/files/extract', requireConn, wrap(async (req, res) => {
  const p = safePath(req.body.path, { minDepth: 2 });
  const dir = path.posix.dirname(p);
  let x;
  if (/\.zip$/i.test(p)) x = `unzip -o -q ${shQuote(p)}`;
  else if (/\.(tar\.gz|tgz|tar\.bz2|tar\.xz|tar)$/i.test(p)) x = `tar -xf ${shQuote(p)} --no-same-owner`;
  else throw httpErr(400, 'Only .zip and .tar(.gz/.bz2/.xz) archives can be extracted');
  const script = [
    'set -e',
    `cd ${shQuote(dir)}`,
    /\.zip$/i.test(p) ? 'command -v unzip >/dev/null || dnf -y -q install unzip' : 'true',
    'owner=$(stat -c %U .)',
    `if [ "$owner" = root ]; then ${x}; else runuser -u "$owner" -- ${x}; fi`,
    'command -v restorecon >/dev/null && restorecon -R . || true',
  ].join('\n');
  const r = await ssh.exec(ssh.asRoot(script));
  if (r.code !== 0) throw httpErr(500, (r.err || r.out).trim() || 'Extract failed');
  res.json({ ok: true });
}));

app.post('/api/files/fix-perms', requireConn, wrap(async (req, res) => {
  const p = safePath(req.body.path, { minDepth: 1 });
  const user = (serverInfo && serverInfo.web_user) || 'nginx';
  if (!/^[a-z_][a-z0-9_-]*$/.test(user)) throw httpErr(500, 'Unexpected web user');
  const q = shQuote(p);
  const script = `set -e; chown -R ${user}: -- ${q}; find ${q} -type d -exec chmod 755 {} +; find ${q} -type f -exec chmod 644 {} +; find ${q} -name wp-config.php -exec chmod 640 {} +; command -v restorecon >/dev/null && restorecon -R -- ${q} || true`;
  const r = await ssh.exec(ssh.asRoot(script));
  if (r.code !== 0) throw httpErr(500, r.err.trim() || 'Failed');
  res.json({ ok: true, user });
}));

// ---- GoDaddy DNS settings & zone editor
app.post('/api/dns/settings', wrap(async (req, res) => {
  const b = req.body || {};
  if (b.token !== undefined) {
    const token = str(b.token).trim().replace(/^Bearer\s+/i, '');
    if (!/^[A-Za-z0-9._~+/=-]{16,8192}$/.test(token)) throw httpErr(400, 'Paste the whole token exactly as GoDaddy shows it, without spaces.');
    const domains = await new GoDaddy({ token }).domains(true);
    config.godaddy = { token, auto: true };
    saveConfig();
    return res.json({ ...state(), domains });
  }
  if (b.key !== undefined || b.secret !== undefined) {
    const key = str(b.key).trim(), secret = str(b.secret).trim();
    if (!/^[A-Za-z0-9_]{8,100}$/.test(key) || !/^[A-Za-z0-9_]{8,100}$/.test(secret)) throw httpErr(400, 'Paste the API Key and the Secret exactly as GoDaddy shows them.');
    const domains = await new GoDaddy({ key, secret }).domains(true);
    config.godaddy = { key, secret, auto: true };
    saveConfig();
    return res.json({ ...state(), domains });
  }
  if (b.auto !== undefined && config.godaddy) { config.godaddy.auto = !!b.auto; saveConfig(); }
  res.json(state());
}));
app.post('/api/dns/forget', (req, res) => { delete config.godaddy; gdClient = null; saveConfig(); res.json(state()); });

function needGd() { const g = gd(); if (!g) throw httpErr(409, 'Connect your GoDaddy account first (Settings, GoDaddy DNS).'); return g; }
async function zoneOk(g, zone) { zone = str(zone).toLowerCase(); if (!(await g.domains()).includes(zone)) throw httpErr(400, 'That domain is not in your GoDaddy account'); return zone; }
const DNS_NAME_RE = /^(@|\*|[A-Za-z0-9_*]([A-Za-z0-9_.*-]{0,250}[A-Za-z0-9_])?)$/;

app.get('/api/dns/domains', wrap(async (req, res) => res.json({ domains: await needGd().domains(req.query.refresh === '1') })));
app.get('/api/dns/records', wrap(async (req, res) => {
  const g = needGd(); const zone = await zoneOk(g, req.query.zone);
  const recs = await g.records(zone);
  res.json({ zone, serverIp: publicIp(), records: recs.filter((r) => DNS_TYPES.includes(r.type)) });
}));
app.post('/api/dns/record', wrap(async (req, res) => {
  const g = needGd(); const b = req.body || {};
  const zone = await zoneOk(g, b.zone);
  const type = str(b.type).toUpperCase(), name = str(b.name).trim() || '@', data = str(b.data).trim();
  const ttl = Math.max(600, Math.min(604800, Math.round(Number(b.ttl) || 600)));
  if (!['A', 'AAAA', 'CNAME', 'MX', 'TXT'].includes(type)) throw httpErr(400, 'Choose A, AAAA, CNAME, MX or TXT');
  if (!DNS_NAME_RE.test(name)) throw httpErr(400, 'Invalid name');
  if (!data || data.length > 2000 || /[\r\n]/.test(data)) throw httpErr(400, 'Enter the value');
  if (type === 'A' && !IPV4.test(data)) throw httpErr(400, 'An A record needs an IPv4 address like 156.67.214.5');
  if (type === 'CNAME' && name === '@') throw httpErr(400, 'The main domain (@) cannot be a CNAME');
  const rec = { data, ttl };
  if (type === 'MX') rec.priority = Math.max(0, Math.min(65535, Math.round(Number(b.priority) || 10)));
  const existing = await g.records(zone, type, name).catch(() => []);
  let list;
  if (b.replace || type === 'CNAME') list = [rec];
  else { if (existing.some((r) => r.data === data)) throw httpErr(409, 'That record already exists'); list = [...existing, rec]; }
  await g.setRecords(zone, type, name, list);
  res.json({ ok: true });
}));
app.post('/api/dns/record/delete', wrap(async (req, res) => {
  const g = needGd(); const b = req.body || {};
  const zone = await zoneOk(g, b.zone);
  const type = str(b.type).toUpperCase(), name = str(b.name), data = str(b.data);
  if (!DNS_TYPES.includes(type) || !DNS_NAME_RE.test(name)) throw httpErr(400, 'Invalid record');
  if (type === 'NS' && name === '@') throw httpErr(400, "The domain's nameservers cannot be removed here");
  const existing = await g.records(zone, type, name);
  const keep = existing.filter((r) => r.data !== data);
  if (keep.length === existing.length) throw httpErr(404, 'Record not found. Reload the list.');
  if (keep.length) await g.setRecords(zone, type, name, keep); else await g.deleteRecords(zone, type, name);
  res.json({ ok: true });
}));

// ================================================================ more tools
/** Run tools.sh <action> and return {rows, result}; throws with the script's own error message. */
async function runTool(action, args = [], stdin = null, script = 'tools.sh') {
  const r = await ssh.runScript(script, [action, ...args.map(String)], { stdin });
  const rows = [];
  let result = null;
  let error = '';
  for (const line of r.out.split('\n')) {
    if (line.startsWith('@@ROW ')) rows.push(line.slice(6).split('|'));
    else if (line.startsWith('@@RESULT ')) { try { result = JSON.parse(line.slice(9)); } catch { /* ignore */ } }
    else if (line.startsWith('@@ERROR ') && !error) error = line.slice(8);
  }
  if (r.code !== 0) throw httpErr(400, error || (r.err || r.out).trim().split('\n').pop() || `Action failed (${action})`);
  return { rows, result };
}

/** Stream a remote file to the browser as a download. */
async function sendRemoteFile(res, remote, name, { removeAfter = false } = {}) {
  const st = await ssh.stat(remote).catch(() => null);
  if (!st) throw httpErr(404, 'File not found');
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Length', st.size);
  res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  const rs = ssh.createReadStream(remote);
  rs.on('error', () => res.destroy());
  rs.on('close', () => { if (removeAfter) ssh.exec(ssh.asRoot(`rm -f -- ${shQuote(remote)}`)).catch(() => {}); });
  rs.pipe(res);
}

const siteRoot = (p) => safePath(p, { minDepth: 1 });
const NGINX_CONF_RE = /^\/etc\/nginx\/conf\.d\/[A-Za-z0-9._-]+\.conf$/;
const URL_RE = /^https?:\/\/[A-Za-z0-9._~:/?#@!&+,=%-]+$/;

// ---- new plain website / redirect
app.post('/api/sites/create', requireConn, wrap(async (req, res) => {
  const b = req.body || {};
  const domain = str(b.domain).trim().toLowerCase();
  if (!DOMAIN_RE.test(domain)) throw httpErr(400, 'Enter a valid address, e.g. shop.trickybytes.com');
  const type = b.type === 'redirect' ? 'redirect' : 'site';
  const args = ['--domain', domain, '--type', type, '--email', config.defaults.adminEmail, '--upload-mb', String(config.defaults.uploadMb)];
  if (type === 'redirect') {
    const target = str(b.target).trim();
    if (!URL_RE.test(target) || target.length > 500) throw httpErr(400, 'Enter the full address to send visitors to, starting with https://');
    args.push('--target', target);
    if (b.keepPath === false) args.push('--no-path');
  }
  if (b.ssl === false) args.push('--no-ssl');
  await streamScript(res, 'create-site.sh', args, null, { pre: (w) => autoDns(domain, w) });
}));

// ---- databases
app.get('/api/db', requireConn, wrap(async (req, res) => {
  const { rows } = await runTool('db-list');
  res.json({ databases: rows.map(([name, sizeMb, users, usedBy]) => ({ name, sizeMb: Number(sizeMb) || 0, users: users ? users.split(',') : [], usedBy: usedBy || '' })) });
}));
app.post('/api/db/create', requireConn, wrap(async (req, res) => res.json((await runTool('db-create', [str(req.body.name).trim().toLowerCase()])).result)));
app.post('/api/db/delete', requireConn, wrap(async (req, res) => {
  const name = str(req.body.name);
  if (str(req.body.confirm) !== name) throw httpErr(400, 'Type the database name to confirm.');
  res.json((await runTool('db-delete', [name])).result);
}));
app.post('/api/db/password', requireConn, wrap(async (req, res) => res.json((await runTool('db-password', [str(req.body.user)])).result)));
app.get('/api/db/export', requireConn, wrap(async (req, res) => {
  const name = str(req.query.name);
  const { result } = await runTool('db-export', [name]);
  await sendRemoteFile(res, result.file, path.posix.basename(result.file), { removeAfter: true });
}));
app.post('/api/db/import', requireConn, wrap(async (req, res) => {
  const file = safePath(req.body.file, { minDepth: 2 });
  res.json((await runTool('db-import', [str(req.body.name), file])).result);
}));

// ---- WordPress tools
app.get('/api/wp/info', requireConn, wrap(async (req, res) => res.json((await runTool('wp-info', [siteRoot(req.query.root)])).result)));
app.post('/api/wp/update', requireConn, wrap(async (req, res) => { const root = siteRoot(req.body.root); await streamScript(res, 'tools.sh', ['wp-update', root]); }));
app.post('/api/wp/reset-password', requireConn, wrap(async (req, res) => res.json((await runTool('wp-reset-password', [siteRoot(req.body.root), str(req.body.user)])).result)));
app.post('/api/wp/plugin', requireConn, wrap(async (req, res) => res.json((await runTool('wp-plugin', [siteRoot(req.body.root), str(req.body.plugin), str(req.body.action)])).result)));

// ---- PHP settings
app.get('/api/php', requireConn, wrap(async (req, res) => res.json((await runTool('php-get', [siteRoot(req.query.root)])).result)));
app.post('/api/php', requireConn, wrap(async (req, res) => {
  const b = req.body || {};
  const conf = str(b.conf);
  if (conf && !NGINX_CONF_RE.test(conf)) throw httpErr(400, 'Invalid config file');
  const n = (v) => String(Math.round(Number(v) || 0));
  res.json((await runTool('php-set', [siteRoot(b.root), conf, n(b.upload), n(b.memory), n(b.exec), n(b.vars)])).result);
}));

// ---- IP blocker
app.get('/api/blocks', requireConn, wrap(async (req, res) => {
  const { rows } = await runTool('block-list');
  res.json({ blocked: rows.map(([ip, note]) => ({ ip: ip.trim(), note: (note || '').trim() })) });
}));
app.post('/api/blocks/add', requireConn, wrap(async (req, res) => res.json((await runTool('block-add', [str(req.body.ip).trim(), str(req.body.note)])).result)));
app.post('/api/blocks/remove', requireConn, wrap(async (req, res) => res.json((await runTool('block-remove', [str(req.body.ip).trim()])).result)));

// ---- backups
const BACKUP_DIR = '/var/lib/vps-panel/backups';
const BACKUP_RE = /^[A-Za-z0-9._-]+\.tar\.gz$/;
app.get('/api/backups', requireConn, wrap(async (req, res) => {
  const list = await ssh.readdir(BACKUP_DIR).catch(() => []);
  res.json({ backups: list.filter((e) => BACKUP_RE.test(e.filename)).map((e) => ({ name: e.filename, size: e.attrs.size, mtime: e.attrs.mtime })).sort((a, b) => b.mtime - a.mtime) });
}));
app.post('/api/backups/create', requireConn, wrap(async (req, res) => { const root = siteRoot(req.body.root); await streamScript(res, 'tools.sh', ['backup-create', root]); }));
app.get('/api/backups/download', requireConn, wrap(async (req, res) => {
  const name = str(req.query.name);
  if (!BACKUP_RE.test(name)) throw httpErr(400, 'Invalid backup');
  await sendRemoteFile(res, `${BACKUP_DIR}/${name}`, name);
}));
app.post('/api/backups/delete', requireConn, wrap(async (req, res) => {
  const name = str(req.body.name);
  if (!BACKUP_RE.test(name)) throw httpErr(400, 'Invalid backup');
  await ssh.exec(ssh.asRoot(`rm -f -- ${shQuote(`${BACKUP_DIR}/${name}`)}`));
  res.json({ ok: true });
}));

// ---- disk usage
app.get('/api/disk', requireConn, wrap(async (req, res) => {
  const { rows, result } = await runTool('sizes');
  res.json({ ...(result || {}), items: rows.map(([bytes, p]) => ({ path: p, bytes: Number(bytes) || 0 })).sort((a, b) => b.bytes - a.bytes) });
}));

// ---- cron jobs (root's crontab)
const CRON_FIELD = /^[0-9*/,-]+$/;
async function readCrontab() {
  const r = await ssh.exec(ssh.asRoot('crontab -l 2>/dev/null || true'));
  return r.out.replace(/\r/g, '').split('\n');
}
async function writeCrontab(lines) {
  const text = lines.join('\n').replace(/\n*$/, '\n');
  const r = await ssh.exec(ssh.asRoot('crontab -'), { stdin: text });
  if (r.code !== 0) throw httpErr(400, `The schedule was rejected: ${(r.err || r.out).trim()}`);
}
app.get('/api/cron', requireConn, wrap(async (req, res) => {
  const lines = await readCrontab();
  const jobs = [];
  lines.forEach((l, i) => {
    const t = l.trim();
    if (!t || t.startsWith('#') || /^[A-Z_]+=/.test(t)) return;
    const m = /^(@\w+)\s+(.*)$/.exec(t) || /^(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.*)$/.exec(t);
    if (m) jobs.push({ line: i, raw: l, schedule: m[1], command: m[2] });
  });
  res.json({ jobs });
}));
app.post('/api/cron/add', requireConn, wrap(async (req, res) => {
  const schedule = str(req.body.schedule).trim().replace(/\s+/g, ' ');
  const command = str(req.body.command).trim();
  const okSchedule = /^@(hourly|daily|weekly|monthly|yearly|reboot)$/.test(schedule) || (schedule.split(' ').length === 5 && schedule.split(' ').every((f) => CRON_FIELD.test(f)));
  if (!okSchedule) throw httpErr(400, 'Invalid schedule');
  if (!command || command.length > 1000 || /[\r\n]/.test(command)) throw httpErr(400, 'Enter a command (one line)');
  const lines = (await readCrontab()).filter((l, i, a) => !(i === a.length - 1 && l === ''));
  lines.push(`${schedule} ${command}`);
  await writeCrontab(lines);
  res.json({ ok: true });
}));
app.post('/api/cron/delete', requireConn, wrap(async (req, res) => {
  const lines = await readCrontab();
  const i = Number(req.body.line);
  if (!Number.isInteger(i) || lines[i] !== str(req.body.raw)) throw httpErr(409, 'The schedule changed meanwhile — reload and try again.');
  lines.splice(i, 1);
  await writeCrontab(lines);
  res.json({ ok: true });
}));

// ---- logs
const LOG_DIRS = ['/var/log/nginx', '/var/log/php-fpm'];
const LOG_RE = /^\/var\/log\/(nginx|php-fpm)\/[A-Za-z0-9._-]+\.log$/;
app.get('/api/logs', requireConn, wrap(async (req, res) => {
  const out = [];
  for (const d of LOG_DIRS) {
    const list = await ssh.readdir(d).catch(() => []);
    list.filter((e) => /\.log$/.test(e.filename)).forEach((e) => out.push({ path: `${d}/${e.filename}`, name: e.filename, dir: d, size: e.attrs.size, mtime: e.attrs.mtime }));
  }
  out.sort((a, b) => b.mtime - a.mtime);
  res.json({ logs: out });
}));
app.get('/api/logs/view', requireConn, wrap(async (req, res) => {
  const file = str(req.query.file);
  if (!LOG_RE.test(file) || file.includes('..')) throw httpErr(400, 'Invalid log file');
  const n = Math.min(2000, Math.max(20, Number(req.query.lines) || 200));
  const r = await ssh.exec(ssh.asRoot(`tail -n ${n} -- ${shQuote(file)}`));
  res.json({ file, text: r.out });
}));

// ---- services
function serviceList() {
  const fpm = ((serverInfo && serverInfo.php_fpm) || 'php-fpm').split(' ')[0];
  return [
    { id: 'nginx', label: 'Web server (Nginx)' },
    { id: /^[a-z0-9-]+$/.test(fpm) ? fpm : 'php-fpm', label: 'PHP' },
    { id: 'mariadb', label: 'Database (MariaDB)' },
  ];
}
app.get('/api/services', requireConn, wrap(async (req, res) => {
  const list = serviceList();
  const r = await ssh.exec(`systemctl is-active ${list.map((s) => s.id).join(' ')}; true`);
  const st = r.out.trim().split('\n');
  res.json({ services: list.map((s, i) => ({ ...s, status: (st[i] || 'unknown').trim() })) });
}));
app.post('/api/services/restart', requireConn, wrap(async (req, res) => {
  const svc = serviceList().find((s) => s.id === str(req.body.id));
  if (!svc) throw httpErr(400, 'Unknown service');
  const cmd = svc.id === 'nginx' ? 'nginx -t && systemctl restart nginx' : `systemctl restart ${svc.id}`;
  const r = await ssh.exec(ssh.asRoot(cmd));
  if (r.code !== 0) throw httpErr(500, (r.err || r.out).trim() || 'Restart failed');
  const s = await ssh.exec(`systemctl is-active ${svc.id}; true`);
  res.json({ id: svc.id, status: s.out.trim() });
}));

// ---- file editor & compress
app.get('/api/files/read', requireConn, wrap(async (req, res) => {
  const p = safePath(req.query.path, { minDepth: 2 });
  const st = await ssh.stat(p).catch(() => null);
  if (!st || (st.mode & S_IFMT) === S_IFDIR) throw httpErr(404, 'File not found');
  if (st.size > 2 * 1024 * 1024) throw httpErr(400, 'This file is too big to edit here (over 2 MB). Download it instead.');
  const chunks = [];
  await new Promise((resolve, reject) => { const rs = ssh.createReadStream(p); rs.on('data', (c) => chunks.push(c)); rs.on('end', resolve); rs.on('error', reject); });
  const buf = Buffer.concat(chunks);
  if (buf.includes(0)) throw httpErr(400, 'This is not a text file, so it cannot be edited here.');
  res.json({ path: p, content: buf.toString('utf8') });
}));
app.post('/api/files/write', requireConn, wrap(async (req, res) => {
  const p = safePath(req.body.path, { minDepth: 2 });
  const content = typeof req.body.content === 'string' ? req.body.content : null;
  if (content == null) throw httpErr(400, 'No content');
  const existed = await ssh.stat(p).then(() => true, () => false);
  if (req.body.create && existed) throw httpErr(409, 'A file with that name already exists');
  await new Promise((resolve, reject) => ssh._sftp().writeFile(p, content, (e) => (e ? reject(e) : resolve())));
  if (!existed) await ssh.exec(ssh.asRoot(`chown --reference=${shQuote(path.posix.dirname(p))} -- ${shQuote(p)}; chmod 644 -- ${shQuote(p)}`));
  res.json({ ok: true });
}));
app.post('/api/files/compress', requireConn, wrap(async (req, res) => {
  const p = safePath(req.body.path, { minDepth: 2 });
  const dir = path.posix.dirname(p);
  const name = path.posix.basename(p);
  const zipName = `${name}.zip`;
  const script = [
    'set -e', `cd ${shQuote(dir)}`,
    'command -v zip >/dev/null || dnf -y -q install zip',
    `[ ! -e ${shQuote(zipName)} ] || { echo "${zipName.replace(/"/g, '')} already exists" >&2; exit 1; }`,
    'owner=$(stat -c %U .)',
    `if [ "$owner" = root ]; then zip -r -q ${shQuote(zipName)} ${shQuote(name)}; else runuser -u "$owner" -- zip -r -q ${shQuote(zipName)} ${shQuote(name)}; fi`,
  ].join('\n');
  const r = await ssh.exec(ssh.asRoot(script));
  if (r.code !== 0) throw httpErr(500, (r.err || r.out).trim() || 'Compress failed');
  res.json({ ok: true, zip: zipName });
}));

// ---- SFTP accounts (replacement for FTP accounts)
const genPassword = (n = 20) => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return [...crypto.randomBytes(n)].map((b) => abc[b % abc.length]).join('');
};
app.get('/api/sftp', requireConn, wrap(async (req, res) => {
  const { rows } = await runTool('list', [], null, 'sftp.sh');
  res.json({ host: publicIp() || config.host, port: 22, accounts: rows.map(([user, root, created, mounted]) => ({ user, root, created, mounted: mounted === '1' })) });
}));
app.post('/api/sftp/create', requireConn, wrap(async (req, res) => {
  const user = str(req.body.user).trim().toLowerCase();
  const root = safePath(req.body.root, { minDepth: 1 });
  if (root.split('/').length !== 4) throw httpErr(400, 'Pick a website folder');
  const password = genPassword();
  const { result } = await runTool('create', [user, root], password + '\n', 'sftp.sh');
  res.json({ ...result, password, host: publicIp() || config.host, port: 22 });
}));
app.post('/api/sftp/passwd', requireConn, wrap(async (req, res) => {
  const password = genPassword();
  const { result } = await runTool('passwd', [str(req.body.user)], password + '\n', 'sftp.sh');
  res.json({ ...result, password, host: publicIp() || config.host, port: 22 });
}));
app.post('/api/sftp/delete', requireConn, wrap(async (req, res) => res.json((await runTool('delete', [str(req.body.user)], null, 'sftp.sh')).result)));

// ---- phpMyAdmin
app.get('/api/pma', requireConn, wrap(async (req, res) => {
  const { result } = await runTool('status', [], null, 'pma.sh');
  if (result && result.installed && config.pma && config.pma.port !== result.port) { config.pma.port = result.port; saveConfig(); }
  const ok = !!(result && result.installed && config.pma && config.pma.secret);
  res.json({ installed: ok, installedOnServer: !!(result && result.installed), version: result && result.version, user: ok ? config.pma.user : null, password: ok ? config.pma.password : null });
}));
app.post('/api/pma/install', requireConn, wrap(async (req, res) => {
  const secret = crypto.randomBytes(24).toString('hex');
  const password = genPassword(32).replace(/[^A-Za-z0-9]/g, 'x');
  await streamScript(res, 'pma.sh', ['install'], `${secret}\n${password}\n`, {
    post: async (code, w, result) => {
      if (code === 0 && result && result.port) {
        config.pma = { port: result.port, secret, user: result.user, password, version: result.version };
        saveConfig();
        w('    phpMyAdmin login saved in the panel\n');
      }
    },
  });
}));
app.post('/api/pma/remove', requireConn, wrap(async (req, res) => {
  await streamScript(res, 'pma.sh', ['remove'], null, { post: async (code) => { if (code === 0) { delete config.pma; saveConfig(); } } });
}));

// ---- put this panel online (runs from the local panel only)
let pendingTotp = null;
function panelFiles() {
  const files = ['server.js', 'package.json', 'package-lock.json'];
  for (const d of ['lib', 'public', 'scripts']) for (const f of fs.readdirSync(path.join(APP_DIR, d))) if (fs.statSync(path.join(APP_DIR, d, f)).isFile()) files.push(`${d}/${f}`);
  return files;
}
async function uploadPanel(files, w, extra) {
  w('@@STEP Uploading the panel to the server\n');
  const r = await ssh.exec(ssh.asRoot('rm -rf /root/.vps-panel/stage && mkdir -p /root/.vps-panel/stage/lib /root/.vps-panel/stage/public /root/.vps-panel/stage/scripts && chmod 700 /root/.vps-panel/stage'));
  if (r.code !== 0) throw new Error('Could not prepare the upload folder');
  for (const f of files) await ssh.fastPut(path.join(APP_DIR, f), `/root/.vps-panel/stage/${f}`);
  await ssh.writeFile(`/root/.vps-panel/stage/${extra.name}`, JSON.stringify(extra.data, null, 2), 0o600);
  w(`    ${files.length} files uploaded\n`);
}
// Push new code + settings to the online panel, keeping its login.
app.post('/api/online/update', requireConn, wrap(async (req, res) => {
  if (ONLINE) throw httpErr(400, 'Run this from the panel on your PC');
  if (!config.deployed || !config.deployed.host) throw httpErr(400, 'The online panel is not set up yet.');
  const sync = { pma: config.pma || null, godaddy: config.godaddy || null, defaults: config.defaults };
  await streamScript(res, 'deploy-panel.sh', ['--domain', config.deployed.host, '--email', config.defaults.adminEmail, '--stage', '/root/.vps-panel/stage', '--update'], null, {
    pre: (w) => uploadPanel(panelFiles(), w, { name: 'sync.json', data: sync }),
    post: async (code) => { if (code === 0) { config.deployed.at = new Date().toISOString(); saveConfig(); } },
  });
}));
app.post('/api/online/prepare', requireConn, wrap(async (req, res) => {
  if (ONLINE) throw httpErr(400, 'Already online');
  const QRCode = require('qrcode');
  const secret = auth.newTotpSecret();
  const account = str(req.body.user).trim() || 'admin';
  const uri = auth.totpUri(secret, account, 'VPS Panel');
  pendingTotp = { secret, at: Date.now() };
  res.json({ secret: secret.replace(/(.{4})/g, '$1 ').trim(), qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
}));
app.post('/api/online/deploy', requireConn, wrap(async (req, res) => {
  if (ONLINE) throw httpErr(400, 'Already online');
  const b = req.body || {};
  const domain = str(b.domain).trim().toLowerCase();
  const user = str(b.user).trim();
  const password = str(b.password);
  if (!DOMAIN_RE.test(domain)) throw httpErr(400, 'Enter a valid address, e.g. cpanel.trickybytes.com');
  if (!USER_RE.test(user.toLowerCase())) throw httpErr(400, 'Username: 3–31 lowercase letters, numbers or _ . - starting with a letter.');
  if (password.length < 12) throw httpErr(400, 'Use a password of at least 12 characters.');
  if (!pendingTotp || Date.now() - pendingTotp.at > 30 * 60e3) throw httpErr(400, 'Set up the authenticator app first (step 3).');
  const step = auth.verifyTotp(pendingTotp.secret, b.code);
  if (step < 0) throw httpErr(400, 'The 6-digit code is not right. Check the time on your phone and try the newest code.');

  const files = panelFiles();
  const serverConfig = {
    host: '127.0.0.1', port: 22, username: 'root', authType: 'key', keyPath: '/opt/vps-panel/keys/panel_ed25519', knownHosts: {},
    defaults: config.defaults, godaddy: config.godaddy, pma: config.pma,
    online: { host: domain },
    users: [{ user: user.toLowerCase(), password: auth.hashPassword(password), totp: pendingTotp.secret, lastStep: step, admin: true, created: new Date().toISOString() }],
    invites: [],
  };

  await streamScript(res, 'deploy-panel.sh', ['--domain', domain, '--email', config.defaults.adminEmail, '--stage', '/root/.vps-panel/stage'], null, {
    pre: async (w) => {
      await autoDns(domain, w);
      await uploadPanel(files, w, { name: 'config.json', data: serverConfig });
    },
    post: async (code, w, result) => {
      if (code === 0) { config.deployed = { host: domain, at: new Date().toISOString() }; saveConfig(); pendingTotp = null; }
    },
  });
}));

// ---------------------------------------------------------------- start
const server = app.listen(PORT, BIND, () => {
  const url = ONLINE ? `https://${config.online.host}` : `http://127.0.0.1:${PORT}`;
  console.log(ONLINE ? `\n  VPS Panel (online) is serving ${url}\n` : `\n  VPS Panel is running at ${url}\n  Keep this window open while you use the panel. Close it to stop.\n`);
  if (!ONLINE && process.argv.includes('--open')) {
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    cpExec(cmd);
  }
  // One-click: if a key is set up, connect straight away (and keep the details so it can reconnect later).
  if (config.authType === 'key' && config.keyPath && fs.existsSync(config.keyPath)) {
    const opts = { host: config.host, port: config.port, username: config.username, authType: 'key', keyPath: config.keyPath };
    lastOpts = opts;
    const tryConnect = (n) => doConnect(opts)
      .then(() => console.log(`  Connected to ${config.host} with the saved key.`))
      .catch((e) => { console.log(`  Auto-connect failed: ${e.message}`); if (ONLINE && n < 20) setTimeout(() => tryConnect(n + 1), 5000); });
    tryConnect(0);
  }
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`\n  The panel is already running — opening http://127.0.0.1:${PORT}`);
    if (process.platform === 'win32') cpExec(`start "" "http://127.0.0.1:${PORT}"`);
    setTimeout(() => process.exit(0), 500);
  } else { throw e; }
});
