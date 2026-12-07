'use strict';
/* Hosting Panel front end — talks only to the local server on 127.0.0.1. */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------------ icons
const P = {
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"/>',
  wordpress: '<circle cx="12" cy="12" r="9"/><path d="M6.5 8.5 9.5 17 12 10.5 14.5 17 17.5 8.5M5.5 8.5h3M15.5 8.5h3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/>',
  login: '<path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5M10 17l5-5-5-5M15 12H3"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  folderUp: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 16v-6M9 12.5 12 9.5l3 3"/>',
  folderPlus: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/>',
  upload: '<path d="M12 15V4M7 9l5-5 5 5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M4 20h16"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4M12 15v2"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
  key: '<circle cx="7.5" cy="15.5" r="3.5"/><path d="M10 13 19 4M16 7l2 2M19 4l2 2"/>',
  pulse: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  logout: '<path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5M16 17l5-5-5-5M21 12H9"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  back: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
  file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/>',
  zip: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  extract: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M12 11v6M9.5 14.5 12 17l2.5-2.5"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  spinner: '<path d="M12 3a9 9 0 1 0 9 9"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  filePlus: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>',
  database: '<ellipse cx="12" cy="5.5" rx="8" ry="2.5"/><path d="M4 5.5v13c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5v-13M4 12c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5"/>',
  shield: '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 9 6 6M15 9l-6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  logs: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M8 12h8M8 15h8M8 18h5"/>',
  power: '<path d="M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M12 11v6M9.5 13.5 12 11l2.5 2.5"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  redirect: '<path d="M4 12h12M12 6l6 6-6 6M20 4v16"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
  site: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>',
  update: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7M12 8v4l2 2"/>',
};
const icon = (n) => `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;
const paintIcons = (root = document) => $$('[data-icon]', root).forEach((el) => { if (!el.dataset.painted) { el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)); el.dataset.painted = 1; } });

// ------------------------------------------------------------------ tools on the home screen
const GROUPS = [
  { name: 'Websites & Domains', icon: 'globe', tools: [
    { label: 'Install WordPress', icon: 'wordpress', color: 'c-blue', go: '#/install', keys: 'new website create blog wp subdomain' },
    { label: 'Create Website', icon: 'site', color: 'c-teal', go: '#/t/create', keys: 'new subdomain html php empty project addon domain' },
    { label: 'My Websites', icon: 'globe', color: 'c-teal', go: '#/sites', keys: 'sites domains subdomains list delete' },
    { label: 'Redirects', icon: 'redirect', color: 'c-indigo', go: '#/t/redirects', keys: 'redirect forward 301 domain' },
    { label: 'DNS Zone Editor', icon: 'globe', color: 'c-green', go: '#/t/dns', keys: 'dns godaddy zone a record cname mx txt nameserver' },
    { label: 'WordPress Tools', icon: 'wordpress', color: 'c-indigo', go: '#/t/wptools', keys: 'wp update plugins themes reset password admin login' },
  ] },
  { name: 'Files', icon: 'folder', tools: [
    { label: 'File Manager', icon: 'folder', color: 'c-orange', go: '#/files', keys: 'files browse edit delete rename editor zip unzip' },
    { label: 'Upload Files', icon: 'upload', color: 'c-orange', go: '#/files', keys: 'upload zip theme plugin project' },
    { label: 'Backups', icon: 'archive', color: 'c-orange', go: '#/t/backups', keys: 'backup download restore copy' },
    { label: 'Disk Usage', icon: 'chart', color: 'c-gray', go: '#/t/disk', keys: 'space size storage quota' },
    { label: 'Repair Permissions', icon: 'wrench', color: 'c-gray', go: '#/files', keys: 'permission owner fix chmod chown' },
    { label: 'FTP Accounts', icon: 'key', color: 'c-orange', go: '#/t/sftp', keys: 'ftp sftp filezilla account user upload developer' },
  ] },
  { name: 'Databases', icon: 'database', tools: [
    { label: 'phpMyAdmin', icon: 'database', color: 'c-orange', go: '#/t/pma', keys: 'phpmyadmin tables sql browse edit query' },
    { label: 'MySQL Databases', icon: 'database', color: 'c-blue', go: '#/t/databases', keys: 'mysql mariadb database user password create delete' },
    { label: 'Download / Import Database', icon: 'download', color: 'c-blue', go: '#/t/databases', keys: 'export import sql dump' },
  ] },
  { name: 'Security', icon: 'lock', tools: [
    { label: 'Padlock (SSL)', icon: 'lock', color: 'c-green', go: '#/ssl', keys: 'ssl https certificate secure tls' },
    { label: 'Block IP Addresses', icon: 'shield', color: 'c-red', go: '#/t/blocker', keys: 'ip blocker ban deny attack' },
    { label: 'Auto-Login', icon: 'key', color: 'c-purple', go: '#/settings', keys: 'ssh key password' },
  ] },
  { name: 'Software & Advanced', icon: 'code', tools: [
    { label: 'PHP Settings', icon: 'code', color: 'c-purple', go: '#/t/php', keys: 'php ini upload size memory limit execution time multiphp' },
    { label: 'Scheduled Tasks (Cron)', icon: 'clock', color: 'c-purple', go: '#/t/cron', keys: 'cron jobs schedule automatic task' },
    { label: 'Error Logs', icon: 'logs', color: 'c-gray', go: '#/t/logs', keys: 'error log access visitors raw' },
    { label: 'Restart Services', icon: 'power', color: 'c-red', go: '#/t/services', keys: 'restart nginx php mysql mariadb service' },
    { label: 'Server Status', icon: 'pulse', color: 'c-purple', go: '#/status', keys: 'disk memory cpu php nginx' },
    { label: 'Settings', icon: 'sliders', color: 'c-gray', go: '#/settings', keys: 'defaults email admin domain' },
    { label: 'Use Panel Online', icon: 'globe', color: 'c-teal', go: '#/t/online', keys: 'online anywhere subdomain cpanel remote access deploy', localOnly: true },
    { label: 'Users & Partners', icon: 'key', color: 'c-indigo', go: '#/t/users', keys: 'users partner team invite account password 2fa' },
    { label: 'Activity Log', icon: 'logs', color: 'c-gray', go: '#/t/activity', keys: 'activity history who did audit log' },
  ] },
];
const NOT_HERE = `<div class="box"><div class="box-head">Not available on this server</div><div class="not-here">
  This cPanel feature needs software your VPS doesn't have:
  <ul>
    <li><b>Email accounts &amp; webmail</b>: no mail server is installed. Use Hostinger Email or Google Workspace.</li>
  </ul></div></div>`;

function renderGroups(filter = '') {
  const f = filter.trim().toLowerCase();
  let any = false;
  $('#groups').innerHTML = GROUPS.map((g) => {
    const tools = g.tools.filter((t) => !(t.localOnly && S && S.mode === 'online')).filter((t) => !f || (t.label + ' ' + t.keys + ' ' + g.name).toLowerCase().includes(f));
    if (!tools.length) return '';
    any = true;
    return `<div class="box group"><div class="box-head">${icon(g.icon)}${esc(g.name)}</div><div class="tiles">${
      tools.map((t) => `<a class="tile" href="${t.go}"><span class="tile-icon ${t.color}">${icon(t.icon)}</span><span>${esc(t.label)}</span></a>`).join('')
    }</div></div>`;
  }).join('') + (f ? '' : NOT_HERE);
  if (!any) $('#groups').innerHTML = `<div class="box"><div class="no-results">No tool matches “${esc(filter)}”.</div></div>`;
}
$('#search').addEventListener('input', (e) => { if (location.hash !== '#/home') location.hash = '#/home'; renderGroups(e.target.value); });

// ------------------------------------------------------------------ api helpers
let S = null;            // last /api/state
let filesPath = '/var/www';
let jobRunning = false;
let sitesCache = null;

async function api(path, body, method) {
  const opts = { method: method || (body ? 'POST' : 'GET'), headers: { 'X-Panel': '1' } };
  if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let r;
  try { r = await fetch('/api' + path, opts); } catch { throw new Error('The panel program is not running. Double-click "Start VPS Panel" again.'); }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && data.auth) { showSignin(); throw new Error('Please sign in again.'); }
  if (r.status === 409) { await refreshState(); }
  if (!r.ok) throw new Error(data.error || `${r.status} ${r.statusText}`);
  return data;
}

function toast(msg, isErr) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.className = ''; }, isErr ? 7000 : 3000);
}

async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) btn.disabled = false; }
}

// ------------------------------------------------------------------ routing
const PAGES = ['login', 'home', 'install', 'sites', 'ssl', 'files', 'status', 'settings', 'tool'];
let needSignin = false;
function showSignin() {
  needSignin = true;
  $$('.page').forEach((p) => p.classList.toggle('active', p.dataset.page === 'signin'));
  $('#searchBox').classList.add('hidden');
  $('#logoutBtn').classList.add('hidden');
  $('#connPill').className = 'pill'; $('#connText').textContent = 'Signed out';
  if ($('#jobDlg').open) $('#jobDlg').close();
  setTimeout(() => $('#sUser').focus(), 50);
}
function route() {
  if (needSignin) return showSignin();
  let page = (location.hash.replace(/^#\//, '') || 'home').split('?')[0];
  let toolId = null;
  if (page.startsWith('t/')) { toolId = page.slice(2); page = TOOLS[toolId] ? 'tool' : 'home'; }
  if (!PAGES.includes(page)) page = 'home';
  if (!S || !S.connected) page = 'login';
  else if (page === 'login') page = 'home';
  $$('.page').forEach((p) => p.classList.toggle('active', p.dataset.page === page));
  $('#searchBox').classList.toggle('hidden', page === 'login');
  window.scrollTo(0, 0);
  if (page === 'home') renderHome();
  if (page === 'install') prepInstall();
  if (page === 'sites') loadSites();
  if (page === 'ssl') loadSsl();
  if (page === 'files') loadFiles(filesPath);
  if (page === 'status') renderStatus();
  if (page === 'settings') renderSettings();
  if (page === 'tool') openTool(toolId);
}
window.addEventListener('hashchange', route);

// ------------------------------------------------------------------ state / login
async function refreshState() {
  try { applyState(await fetch('/api/state').then((r) => r.json())); } catch { /* ignore */ }
}

function applyState(s) {
  const was = S && S.connected;
  S = s;
  const c = s.config;
  const pill = $('#connPill');
  pill.className = 'pill' + (s.connected ? ' on' : '');
  $('#connText').textContent = s.mode === 'online' ? (s.connected ? `Signed in as ${(ME && ME.user) || '…'}` : 'Online · connecting to server…') : s.connected ? `Connected to ${c.host}` : 'Not connected';
  $('#logoutBtn').classList.toggle('hidden', !s.connected);
  if (!$('#cHost').value) $('#cHost').value = c.host;
  $('#cPort').value = c.port;
  $('#cUser').value = c.username;
  $('#cAuth').value = c.authType;
  if (c.keyPath) $('#cKey').value = c.keyPath;
  toggleAuth();
  $('#fpLine').textContent = c.fingerprint ? `Saved server identity: ${c.fingerprint}` : '';
  $('#forgetKey').classList.toggle('hidden', !c.fingerprint);
  $('#keyBanner').classList.toggle('hidden', !(s.connected && c.authType !== 'key' && s.mode !== 'online'));
  if (s.mode === 'online') $('#logoutBtn').classList.remove('hidden');
  if (was !== s.connected) route();
}

function toggleAuth() {
  const key = $('#cAuth').value === 'key';
  $$('.auth-key').forEach((e) => e.classList.toggle('hidden', !key));
  $$('.auth-password').forEach((e) => e.classList.toggle('hidden', key));
}
$('#cAuth').addEventListener('change', toggleAuth);

$('#loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  busy($('#loginBtn'), async () => {
    $('#loginBtn').textContent = 'Logging in…';
    $('#connPill').className = 'pill busy';
    try {
      const s = await api('/connect', {
        host: $('#cHost').value, port: $('#cPort').value, username: $('#cUser').value, authType: $('#cAuth').value,
        password: $('#cPass').value, keyPath: $('#cKey').value, passphrase: $('#cPhrase').value,
      });
      $('#cPass').value = '';
      location.hash = '#/home';
      applyState(s);
      toast('You are logged in');
    } finally {
      $('#loginBtn').textContent = 'Log in';
      if (S) applyState(S);
    }
  });
});
$('#logoutBtn').addEventListener('click', () => busy(null, async () => {
  if (S && S.mode === 'online') { await api('/auth/logout', {}); showSignin(); return; }
  applyState(await api('/disconnect', {}));
}));
$('#sCode').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/[^\d ]/g, ''); });
$('#signinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  busy($('#signinBtn'), async () => {
    await api('/auth/login', { user: $('#sUser').value.trim(), password: $('#sPass').value, code: $('#sCode').value.replace(/\s/g, '') });
    $('#sPass').value = ''; $('#sCode').value = '';
    needSignin = false;
    location.reload();
  });
});
$('#forgetKey').addEventListener('click', () => busy(null, async () => { applyState(await api('/forget-hostkey', { host: $('#cHost').value, port: $('#cPort').value })); toast('Forgotten'); }));
async function setupKey(btn) {
  await busy(btn, async () => { applyState(await api('/setup-key', {})); toast('Auto-login is on. Next time the panel logs in by itself.'); });
  if (location.hash === '#/settings') renderSettings();
}
$('#setupKeyBtn').addEventListener('click', (e) => setupKey(e.currentTarget));

// ------------------------------------------------------------------ home
const pct = (s) => { const m = /\((\d+)%\)/.exec(s || ''); return m ? Number(m[1]) : null; };
function parseUsed(s) { // "1.2Gi used of 3.8Gi" -> percent
  const m = /([\d.]+)\s*([KMGT]?)i?B?\s+used of\s+([\d.]+)\s*([KMGT]?)/i.exec(s || '');
  if (!m) return null;
  const mult = { '': 1, K: 1e3, M: 1e6, G: 1e9, T: 1e12 };
  return Math.round((parseFloat(m[1]) * mult[m[2].toUpperCase()]) / (parseFloat(m[3]) * mult[m[4].toUpperCase()]) * 100);
}
function meter(label, value, p) {
  const cls = p == null ? '' : p >= 90 ? 'bad' : p >= 75 ? 'warn' : '';
  return `<div class="stat"><div class="stat-top"><span>${label}</span><b>${esc(value || '—')}</b></div>${p != null ? `<div class="meter ${cls}"><div style="width:${Math.min(p, 100)}%"></div></div>` : ''}</div>`;
}

async function renderHome() {
  renderGroups($('#search').value);
  if (S && S.connected && !S.info && !renderHome.loading) {
    renderHome.loading = true;
    api('/server-info').then((info) => { S.info = info; renderHome(); }).catch(() => {}).finally(() => { renderHome.loading = false; });
  }
  const i = (S && S.info) || {};
  const ip = (i.ips || '').split(' ')[0] || S.config.host;
  $('#facts').innerHTML = [
    ['Server IP', ip], ['Main domain', S.config.defaults.baseDomain], ['System', i.os], ['PHP version', i.php],
    ['Web server', i.nginx ? 'Nginx ' + i.nginx : ''], ['Database', i.database], ['Running for', i.uptime],
  ].filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('');
  const statsHtml = (n) => meter('Disk space', i.disk ? i.disk.replace(/\s*\(\d+%\)/, '') : '', pct(i.disk)) + meter('Memory', i.memory, parseUsed(i.memory)) + meter('Websites', n == null ? '…' : String(n), null);
  $('#stats').innerHTML = statsHtml(sitesCache ? sitesCache.length : null);
  if (!sitesCache) {
    try { sitesCache = (await api('/sites')).sites; $('#stats').innerHTML = statsHtml(sitesCache.length); } catch { /* ignore */ }
  }
}

// ------------------------------------------------------------------ progress dialog
const STEP_NAMES = {
  'Checking the server': 'Checking your server',
  'Checking PHP': 'Checking PHP',
  'Preparing the database': 'Creating the database',
  'Installing wp-cli': 'Getting the WordPress installer',
  'Downloading and configuring WordPress': 'Installing WordPress',
  'Setting file ownership and permissions': 'Setting file permissions',
  'Creating the Nginx site': 'Putting the website online',
  "Requesting a Let's Encrypt SSL certificate": 'Adding the padlock 🔒 (SSL)',
  'Saving site details': 'Saving your login details',
  'Setting up the address at GoDaddy': 'Pointing the address to your server (GoDaddy DNS)',
  'Checking the Nginx site': 'Checking the website',
  'Preparing certbot': 'Getting the padlock tool ready',
  'Checking DNS': 'Checking the address',
  'Requesting the certificate': 'Adding the padlock 🔒',
  'Switching WordPress to https': 'Switching WordPress to https',
};

/** Run a long task; shows friendly steps + a progress bar. Resolves with the @@RESULT object, or null on failure. */
async function runJob(title, path, body, expectedSteps = 5) {
  if (jobRunning) { toast('Please wait — another task is still running', true); return null; }
  jobRunning = true;
  const dlg = $('#jobDlg'), log = $('#jobLog'), steps = $('#jobSteps'), fill = $('#jobFill'), ico = $('#jobIcon'), res = $('#jobResult');
  $('#jobTitle').textContent = title;
  ico.className = 'job-icon spin'; ico.innerHTML = icon('spinner');
  fill.className = ''; fill.style.width = '3%';
  steps.innerHTML = ''; log.textContent = ''; res.innerHTML = '';
  $('#jobClose').textContent = 'Hide';
  $('.tech', dlg).open = false;
  dlg.showModal();

  let result = null, exit = null, failed = false, lastError = '', done = 0;
  let current = null;
  const newStep = (text) => {
    if (current) { current.className = 'done'; current.querySelector('.mark').textContent = '✓'; done++; }
    current = document.createElement('li');
    current.className = 'doing';
    current.innerHTML = `<span class="mark"></span><span>${esc(STEP_NAMES[text] || text)}</span>`;
    steps.appendChild(current);
    fill.style.width = Math.min(95, Math.round(((done + 0.5) / expectedSteps) * 100)) + '%';
  };
  const addLog = (t) => { log.textContent += t + '\n'; log.scrollTop = log.scrollHeight; };
  const handle = (line) => {
    if (line.startsWith('@@STEP ')) { newStep(line.slice(7)); addLog('== ' + line.slice(7)); }
    else if (line.startsWith('@@WARN ')) {
      const t = line.slice(7); addLog('WARNING: ' + t);
      if (!/^Command failed \(line/.test(t) && !/Rolling back/.test(t)) { const li = document.createElement('li'); li.className = 'warn-line'; li.textContent = '⚠ ' + t; steps.appendChild(li); }
    }
    else if (line.startsWith('@@ERROR ')) { lastError = line.slice(8); addLog('ERROR: ' + lastError); }
    else if (line.startsWith('@@RESULT ')) { try { result = JSON.parse(line.slice(9)); } catch { /* ignore */ } }
    else if (line.startsWith('@@EXIT ')) exit = Number(line.slice(7));
    else if (line === '@@FAILED') failed = true;
    else if (line.trim()) addLog(line);
  };

  try {
    const r = await fetch('/api' + path, { method: 'POST', headers: { 'X-Panel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || r.statusText); }
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split(/\r?\n|\r/);
      buf = lines.pop();
      lines.forEach(handle);
    }
    if (buf) handle(buf);
  } catch (e) { lastError = e.message; exit = 1; }

  const ok = exit === 0 && !failed;
  if (current) { current.className = ok ? 'done' : 'fail'; current.querySelector('.mark').textContent = ok ? '✓' : '✕'; }
  fill.style.width = '100%'; fill.className = ok ? 'ok' : 'bad';
  ico.className = 'job-icon ' + (ok ? 'ok' : 'bad'); ico.innerHTML = icon(ok ? 'check' : 'x');
  $('#jobClose').textContent = 'Close';
  if (!ok) {
    res.innerHTML = `<div class="result-bad"><h3>Something went wrong</h3><p>${esc(lastError || 'See the technical details below.')}</p><p class="small">Nothing was left half-done: anything created during this attempt was removed. You can fix the problem and try again.</p></div>`;
    $('.tech', dlg).open = true;
  }
  jobRunning = false;
  sitesCache = null;
  return ok ? (result || {}) : null;
}
$('#jobClose').addEventListener('click', () => $('#jobDlg').close());

const credRow = (k, v) => `<span class="k">${k}</span><span class="v">${esc(v)}</span><button type="button" class="btn sm" data-copy="${esc(v)}">${icon('copy')}Copy</button>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-copy]');
  if (b) navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Copied'), () => toast('Could not copy', true));
});

// ------------------------------------------------------------------ install wizard
function baseDomains() {
  const set = new Set([S.config.defaults.baseDomain]);
  (sitesCache || []).forEach((s) => s.names.forEach((n) => { const p = n.split('.'); if (p.length >= 2) set.add(p.slice(-2).join('.')); }));
  return [...set].filter(Boolean);
}
function installDomain() {
  const sub = $('#iSub').value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.+$/, '');
  return sub ? `${sub}.${$('#iBase').value}` : '';
}
function prepInstall() {
  const sel = $('#iBase'), cur = sel.value;
  sel.innerHTML = baseDomains().map((d) => `<option>${esc(d)}</option>`).join('');
  if (cur) sel.value = cur;
  const d = S.config.defaults;
  if (!$('#iUser').value) $('#iUser').value = d.adminUser;
  if (!$('#iEmail').value) $('#iEmail').value = d.adminEmail;
  if (!$('#iUpload').value) $('#iUpload').value = d.uploadMb;
  const ip = ((S.info && S.info.ips) || '').split(' ')[0] || S.config.host;
  $('#dnsIp').textContent = ip;
  const auto = !!(S.config.godaddy && S.config.godaddy.auto);
  $('#dnsAuto').classList.toggle('hidden', !auto);
  $('#dnsManual').classList.toggle('hidden', auto);
  $('#dnsCheckBtn').classList.toggle('hidden', auto);
  updateDnsName();
  if (!sitesCache) api('/sites').then((r) => { sitesCache = r.sites; const v = sel.value; sel.innerHTML = baseDomains().map((x) => `<option>${esc(x)}</option>`).join(''); sel.value = v; }).catch(() => {});
}
function updateDnsName() {
  const sub = $('#iSub').value.trim().toLowerCase() || 'app';
  $('#dnsName').textContent = sub;
  $$('.base-name').forEach((e) => { e.textContent = $('#iBase').value || S.config.defaults.baseDomain; });
}
let dnsTimer = null;
$('#iSub').addEventListener('input', () => {
  const v = $('#iSub').value;
  if (/[A-Z ]/.test(v)) $('#iSub').value = v.toLowerCase().replace(/\s+/g, '-');
  updateDnsName();
  $('#dnsStatus').innerHTML = '';
  clearTimeout(dnsTimer);
  if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test($('#iSub').value.trim())) dnsTimer = setTimeout(() => checkDns(false), 900);
});
$('#iBase').addEventListener('change', () => { updateDnsName(); checkDns(false); });
$('#copyIp').addEventListener('click', () => navigator.clipboard.writeText($('#dnsIp').textContent).then(() => toast('IP address copied')));
$('#dnsCheckBtn').addEventListener('click', () => checkDns(true));

async function checkDns(loud) {
  const domain = installDomain();
  const box = $('#dnsStatus');
  if (!domain) { if (loud) toast('Type a name in step 1 first', true); return null; }
  box.innerHTML = '<div class="status-msg">Checking…</div>';
  try {
    const r = await api('/dns-check?domain=' + encodeURIComponent(domain));
    if (domain !== installDomain()) return null;
    if (r.taken) box.innerHTML = `<div class="status-msg bad">✕ <span><b>${esc(domain)}</b> already exists on this server. Choose another name.</span></div>`;
    else if (r.godaddy && !r.pointsHere) box.innerHTML = `<div class="status-msg ok">✓ <span>Nothing to do — the panel will add this record at <b>GoDaddy</b> for you automatically when you click Create.</span></div>`;
    else if (r.pointsHere) box.innerHTML = `<div class="status-msg ok">✓ <span><b>${esc(domain)}</b> is ready. You can create the website.</span></div>`;
    else if (r.resolved.length) box.innerHTML = `<div class="status-msg warn">⚠ <span><b>${esc(domain)}</b> points to <b>${esc(r.resolved.join(', '))}</b>, not to your server. Change the A record to <b>${esc($('#dnsIp').textContent)}</b>.</span></div>`;
    else box.innerHTML = `<div class="status-msg warn">⚠ <span><b>${esc(domain)}</b> is not set up yet. Add the A record above. It can take 5–30 minutes to start working. You can still create the website now and add the padlock later.</span></div>`;
    return r;
  } catch (e) { box.innerHTML = `<div class="status-msg bad">${esc(e.message)}</div>`; return null; }
}

$('#installForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const sub = $('#iSub').value.trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(sub)) { toast('The name in step 1 can only have letters, numbers and dashes', true); $('#iSub').focus(); return; }
  const domain = installDomain();
  const body = {
    domain, title: $('#iTitle').value, adminUser: $('#iUser').value, adminEmail: $('#iEmail').value,
    uploadMb: Number($('#iUpload').value), ssl: $('#iSsl').checked, dbRootPassword: $('#iDbPass').value,
  };
  const r = await runJob(`Creating ${domain}`, '/sites/install', body, (body.ssl ? 9 : 8) + (S.config.godaddy.auto ? 1 : 0));
  if (r && r.url) {
    $('#jobTitle').textContent = 'Your website is ready!';
    $('#jobResult').innerHTML = `<div class="result-ok">
      <h3>🎉 ${esc(domain)} is online</h3>
      ${r.ssl ? '' : '<p class="small">The padlock 🔒 could not be added yet (the address is not pointing to your server yet). Go to <b>Padlock (SSL)</b> later and click <b>Add padlock</b>.</p>'}
      <p class="small">Save these login details somewhere safe:</p>
      <div class="cred">${credRow('Username', r.admin_user)}${credRow('Password', r.admin_password)}</div>
      <div class="big-actions">
        <a class="btn green" href="${esc(r.admin_url)}" target="_blank" rel="noopener">${icon('login')}Log in to WordPress</a>
        <a class="btn" href="${esc(r.url)}" target="_blank" rel="noopener">${icon('open')}Open my website</a>
      </div></div>`;
    $('#iSub').value = ''; $('#iTitle').value = ''; $('#iDbPass').value = ''; $('#dnsStatus').innerHTML = ''; updateDnsName();
  }
});

// ------------------------------------------------------------------ my websites
async function getSites(force) {
  if (!sitesCache || force) sitesCache = (await api('/sites')).sites;
  return sitesCache;
}
const urlOf = (s) => `${s.ssl ? 'https' : 'http'}://${s.domain}`;
const inWww = (root) => root && (root === '/var/www' || root.startsWith('/var/www/'));

async function loadSites(force) {
  const box = $('#sitesList');
  box.innerHTML = '<div class="empty">Loading your websites…</div>';
  try {
    const sites = await getSites(force);
    if (!sites.length) { box.innerHTML = `<div class="empty">You have no websites yet.<br><br><a class="btn green" href="#/install">${icon('plus')}Create your first website</a></div>`; return; }
    box.innerHTML = sites.map((s) => `<div class="site-card">
      <div class="site-name">${icon('globe')}${esc(s.domain)}</div>
      <div>${s.ssl ? `<span class="tag ok">${icon('lock')}Secure</span>` : `<span class="tag warn">${icon('unlock')}No padlock</span>`} ${s.wordpress ? '<span class="tag info">WordPress</span>' : s.type === 'redirect' ? '<span class="tag info">Redirect</span>' : ''}</div>
      <div class="site-meta">${s.type === 'redirect' ? `Goes to: ${esc(s.redirect)}` : `Folder: ${esc(s.root || '—')}`}${s.names.length > 1 ? `<br>Also: ${esc(s.names.filter((n) => n !== s.domain).join(', '))}` : ''}</div>
      <div class="site-acts">
        <a class="btn sm" href="${esc(urlOf(s))}" target="_blank" rel="noopener">${icon('open')}Open</a>
        ${s.wordpress ? `<a class="btn sm blue" href="${esc(urlOf(s))}/wp-admin/" target="_blank" rel="noopener">${icon('login')}WordPress login</a>` : ''}
        ${inWww(s.root) ? `<button class="btn sm" data-files="${esc(s.root)}">${icon('folder')}Files</button>` : ''}
        ${!s.ssl ? `<button class="btn sm green" data-ssl="${esc(s.domain)}">${icon('lock')}Add padlock</button>` : ''}
        ${s.managed ? `<button class="btn sm red" data-remove="${esc(s.domain)}">${icon('trash')}Delete</button>` : ''}
      </div></div>`).join('');
  } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
$('#refreshSites').addEventListener('click', () => loadSites(true));

async function addSsl(domain) {
  const r = await runJob(`Adding the padlock to ${domain}`, '/sites/ssl', { domain }, 4);
  if (r) {
    $('#jobTitle').textContent = 'Padlock added!';
    $('#jobResult').innerHTML = `<div class="result-ok"><h3>🔒 ${esc(domain)} is now secure</h3><div class="big-actions"><a class="btn green" href="${esc(r.url)}" target="_blank" rel="noopener">${icon('open')}Open ${esc(r.url)}</a></div></div>`;
  } else {
    $('#jobResult').insertAdjacentHTML('beforeend', '<p class="small">Most common reason: the address does not point to your server yet. Check the A record in your DNS, wait 15–30 minutes and try again.</p>');
  }
  if (location.hash === '#/ssl') loadSsl(true); else loadSites(true);
}

async function removeSite(d) {
  const v = await ask(`Delete ${d}?`, `
    <p>This deletes the website, its files and its database.</p>
    <label class="check"><input type="checkbox" name="backup" checked> Keep a backup copy on the server (recommended)</label>
    ${S.config.godaddy.configured ? '<label class="check"><input type="checkbox" name="dns" checked> Also remove its DNS record at GoDaddy</label>' : ''}
    <label>To confirm, type the address: <b>${esc(d)}</b><input name="confirm" required autocomplete="off"></label>`, 'Delete website');
  if (!v) return;
  if (v.confirm.trim().toLowerCase() !== d) { toast('The address you typed does not match. Nothing was deleted.', true); return; }
  const r = await runJob(`Deleting ${d}`, '/sites/remove', { domain: d, confirm: v.confirm, backup: v.backup === 'on', removeDns: v.dns === 'on' }, v.backup === 'on' ? 6 : 5);
  if (r) {
    $('#jobTitle').textContent = 'Website deleted';
    $('#jobResult').innerHTML = `<div class="result-ok"><h3>${esc(d)} was deleted</h3>${r.backup ? `<p class="small">A backup was saved on the server: <code>${esc(r.backup)}</code></p>` : ''}</div>`;
  }
  loadSites(true);
}

document.addEventListener('click', (e) => {
  const f = e.target.closest('[data-files]'), ssl = e.target.closest('[data-ssl]'), rm = e.target.closest('[data-remove]');
  if (f) { filesPath = f.dataset.files; location.hash = '#/files'; }
  if (ssl) addSsl(ssl.dataset.ssl);
  if (rm) removeSite(rm.dataset.remove);
});

// ------------------------------------------------------------------ ssl page
async function loadSsl(force) {
  const t = $('#sslTable');
  t.innerHTML = '<tr><td class="muted">Loading…</td></tr>';
  try {
    const sites = await getSites(force);
    if (!sites.length) { t.innerHTML = '<tr><td class="muted">No websites yet.</td></tr>'; return; }
    t.innerHTML = '<tr><th>Website</th><th>Padlock</th><th></th></tr>' + sites.map((s) => `<tr>
      <td><b>${esc(s.domain)}</b></td>
      <td>${s.ssl ? `<span class="tag ok">${icon('lock')}Secure${s.certExpires ? ' · renews automatically' : ''}</span>` : `<span class="tag warn">${icon('unlock')}Not secure</span>`}</td>
      <td>${s.ssl ? `<a class="btn sm" href="https://${esc(s.domain)}" target="_blank" rel="noopener">${icon('open')}Open</a>` : `<button class="btn sm green" data-ssl="${esc(s.domain)}">${icon('lock')}Add padlock</button>`}</td></tr>`).join('');
  } catch (e) { t.innerHTML = `<tr><td>${esc(e.message)}</td></tr>`; }
}

// ------------------------------------------------------------------ question dialog
function ask(title, html, okLabel = 'OK') {
  return new Promise((resolve) => {
    const dlg = $('#askDlg'), form = $('#askForm');
    $('#askTitle').textContent = title;
    $('#askBody').innerHTML = html;
    $('#askOk').textContent = okLabel;
    $('#askOk').className = /delete/i.test(okLabel) ? 'btn red' : 'btn green';
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    form.onsubmit = (ev) => {
      const okPressed = ev.submitter && ev.submitter.value === 'ok';
      done(okPressed ? Object.fromEntries(new FormData(form)) : null);
    };
    dlg.onclose = () => done(null);
    dlg.showModal();
    const first = $('input:not([type=checkbox])', form); if (first) { first.focus(); first.select && first.select(); }
  });
}

// ------------------------------------------------------------------ file manager
const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
const join = (a, b) => (a.endsWith('/') ? a + b : `${a}/${b}`);
const parentOf = (p) => p.replace(/\/[^/]+$/, '') || '/';
const atTop = () => filesPath === '/var/www';

async function loadFiles(p) {
  const body = $('#fBody');
  body.innerHTML = '<tr><td colspan="5" class="muted">Loading…</td></tr>';
  try {
    const r = await api('/files/list?path=' + encodeURIComponent(p));
    filesPath = r.path;
    renderCrumbs();
    $('#fAll').checked = false;
    updateDeleteBtn();
    $('#fmHint').classList.toggle('hidden', !atTop());
    $('#fBack').lastChild.textContent = atTop() ? 'Home' : 'Back';
    if (!r.items.length) { body.innerHTML = '<tr><td colspan="5" class="muted" style="padding:30px;text-align:center">This folder is empty. Click <b>Upload files</b> or drop files here.</td></tr>'; return; }
    body.innerHTML = r.items.map((it) => {
      const isDir = it.type === 'dir' || it.type === 'linkdir';
      const isZip = !isDir && /\.(zip|tar|tar\.gz|tgz|tar\.bz2|tar\.xz)$/i.test(it.name);
      const kind = isDir ? 'dir' : isZip ? 'zip' : 'file';
      const ic = isDir ? 'folder' : isZip ? 'zip' : 'file';
      return `<tr data-name="${esc(it.name)}" data-dir="${isDir ? 1 : 0}">
        <td class="cb">${atTop() ? '' : '<input type="checkbox" class="fsel">'}</td>
        <td class="name"><span class="fname ${kind}">${icon(ic)}<span>${esc(it.name)}</span></span></td>
        <td class="num muted">${isDir ? '' : fmtSize(it.size)}</td>
        <td class="muted small">${new Date(it.mtime * 1000).toLocaleString()}</td>
        <td><div class="racts">
          ${isDir ? `<button data-act="open">${icon('folder')}Open</button>` : ''}
          ${isZip ? `<button data-act="extract">${icon('extract')}Unzip</button>` : ''}
          ${!isDir && isText(it.name) && it.size < 2097152 ? `<button data-act="edit">${icon('edit')}Edit</button>` : ''}
          ${!isDir ? `<button data-act="download">${icon('download')}Download</button>` : ''}
          ${!atTop() && !isZip ? `<button data-act="compress">${icon('archive')}Zip</button>` : ''}
          ${atTop() ? '' : `<button data-act="rename">${icon('edit')}Rename</button><button data-act="delete" class="del">${icon('trash')}Delete</button>`}
        </div></td></tr>`;
    }).join('');
  } catch (e) {
    body.innerHTML = `<tr><td colspan="5" class="muted">${esc(e.message)}</td></tr>`;
    renderCrumbs();
  }
}

function renderCrumbs() {
  const rel = filesPath.replace(/^\/var\/www\/?/, '');
  const parts = rel ? rel.split('/') : [];
  let acc = '/var/www';
  $('#crumbs').innerHTML = `<a data-path="/var/www">All websites</a>` + parts.map((p) => { acc += '/' + p; return `<span class="sep">›</span><a data-path="${esc(acc)}">${esc(p)}</a>`; }).join('');
}
$('#crumbs').addEventListener('click', (e) => { const a = e.target.closest('[data-path]'); if (a) loadFiles(a.dataset.path); });

$('#fBody').addEventListener('click', async (e) => {
  const tr = e.target.closest('tr[data-name]');
  if (!tr) return;
  const name = tr.dataset.name, full = join(filesPath, name);
  if (e.target.classList.contains('fsel')) return updateDeleteBtn();
  const act = e.target.closest('[data-act]');
  if (!act && e.target.closest('.fname.dir')) return loadFiles(full);
  if (!act) return;
  const a = act.dataset.act;
  if (a === 'open') loadFiles(full);
  if (a === 'download') window.location = '/api/files/download?path=' + encodeURIComponent(full);
  if (a === 'rename') {
    const v = await ask('Rename', `<label>New name<input name="n" value="${esc(name)}" required></label>`, 'Rename');
    if (v && v.n && v.n !== name) {
      if (v.n.includes('/')) return toast('The name cannot contain /', true);
      busy(null, async () => { await api('/files/rename', { from: full, to: join(filesPath, v.n) }); toast('Renamed'); loadFiles(filesPath); });
    }
  }
  if (a === 'delete') confirmDelete([full]);
  if (a === 'edit') openEditor(full);
  if (a === 'compress') busy(act, async () => { toast('Zipping… please wait'); const r = await api('/files/compress', { path: full }); toast(`Created ${r.zip}`); loadFiles(filesPath); });
  if (a === 'extract') busy(act, async () => { toast('Unzipping… please wait'); await api('/files/extract', { path: full }); toast('Unzipped'); loadFiles(filesPath); });
});

async function confirmDelete(paths) {
  const names = paths.map((p) => p.split('/').pop());
  const v = await ask(`Delete ${paths.length === 1 ? '“' + names[0] + '”' : paths.length + ' items'}?`,
    `<p>This deletes it from your server <b>for good</b>. Folders are deleted with everything inside them.</p>${paths.length > 1 ? `<p class="small muted">${esc(names.slice(0, 8).join(', '))}${names.length > 8 ? '…' : ''}</p>` : ''}`, 'Delete');
  if (!v) return;
  busy(null, async () => { await api('/files/delete', { paths }); toast('Deleted'); loadFiles(filesPath); });
}

function selected() { return $$('.fsel:checked').map((c) => join(filesPath, c.closest('tr').dataset.name)); }
function updateDeleteBtn() { const n = $$('.fsel:checked').length; $('#fDelete').classList.toggle('hidden', !n); $('#fDelete').lastChild.textContent = `Delete (${n})`; }
$('#fAll').addEventListener('change', (e) => { $$('.fsel').forEach((c) => { c.checked = e.target.checked; }); updateDeleteBtn(); });
$('#fDelete').addEventListener('click', () => confirmDelete(selected()));
$('#fBack').addEventListener('click', () => { if (atTop()) location.hash = '#/home'; else loadFiles(parentOf(filesPath)); });
$('#fRefresh').addEventListener('click', () => loadFiles(filesPath));
$('#fMkdir').addEventListener('click', async () => {
  if (atTop()) return toast('Open a website folder first', true);
  const v = await ask('New folder', '<label>Folder name<input name="n" required></label>', 'Create');
  if (v && v.n) {
    if (v.n.includes('/')) return toast('The name cannot contain /', true);
    busy(null, async () => { await api('/files/mkdir', { path: join(filesPath, v.n) }); toast('Folder created'); loadFiles(filesPath); });
  }
});
const TEXT_EXT = /\.(php|html?|css|js|mjs|json|txt|md|xml|svg|ini|conf|htaccess|env|ya?ml|csv|sql|log|sh|py|ts|tsx|jsx|vue|twig|blade\.php|lock|map|po|pot)$|^\.(htaccess|user\.ini|env)$/i;
function isText(name) { return TEXT_EXT.test(name) || !/\.[A-Za-z0-9]+$/.test(name); }

let editPath = null, editOrig = '';
async function openEditor(p, isNew) {
  try {
    const content = isNew ? '' : (await api('/files/read?path=' + encodeURIComponent(p))).content;
    editPath = p; editOrig = isNew ? null : content;
    $('#editTitle').textContent = (isNew ? 'New file: ' : 'Edit: ') + p.replace('/var/www/', '');
    $('#editText').value = content;
    $('#editInfo').textContent = isNew ? 'This file will be created when you click Save.' : `${content.split('\n').length} lines`;
    $('#editDlg').showModal();
    $('#editText').focus();
  } catch (e) { toast(e.message, true); }
}
$('#editText').addEventListener('keydown', (e) => {
  if (e.key === 'Tab') { e.preventDefault(); const t = e.target, s = t.selectionStart; t.setRangeText('    ', s, t.selectionEnd, 'end'); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); $('#editSave').click(); }
});
$('#editSave').addEventListener('click', (e) => busy(e.currentTarget, async () => {
  await api('/files/write', { path: editPath, content: $('#editText').value, create: editOrig === null });
  editOrig = $('#editText').value;
  toast('Saved');
  loadFiles(filesPath);
}));
$('#editCancel').addEventListener('click', () => {
  if (editOrig !== null && $('#editText').value !== editOrig && !window.confirm('Close without saving your changes?')) return;
  $('#editDlg').close();
});
$('#fNewFile').addEventListener('click', async () => {
  if (atTop()) return toast('Open a website folder first', true);
  const v = await ask('New file', '<label>File name (for example index.html)<input name="n" required></label>', 'Create');
  if (v && v.n) {
    if (v.n.includes('/')) return toast('The name cannot contain /', true);
    openEditor(join(filesPath, v.n), true);
  }
});

$('#fPerms').addEventListener('click', async (e) => {
  if (atTop()) return toast('Open a website folder first', true);
  const v = await ask('Repair permissions?', `<p>Use this if WordPress says it can't upload or install something. It fixes who owns the files in <b>${esc(filesPath.replace('/var/www/', ''))}</b>.</p>`, 'Repair');
  if (!v) return;
  busy(e.currentTarget, async () => { await api('/files/fix-perms', { path: filesPath }); toast('Permissions repaired'); loadFiles(filesPath); });
});

// uploads
const guardUpload = () => { if (atTop()) { toast('Open a website folder first, then upload', true); return false; } return true; };
$('#fFiles').addEventListener('click', (e) => { if (!guardUpload()) e.preventDefault(); });
$('#fFolder').addEventListener('click', (e) => { if (!guardUpload()) e.preventDefault(); });
$('#fFiles').addEventListener('change', (e) => { uploadList([...e.target.files].map((f) => ({ file: f, path: f.name }))); e.target.value = ''; });
$('#fFolder').addEventListener('change', (e) => { uploadList([...e.target.files].map((f) => ({ file: f, path: f.webkitRelativePath || f.name }))); e.target.value = ''; });

const dz = $('#dropZone');
['dragenter', 'dragover'].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
['dragleave', 'drop'].forEach((t) => dz.addEventListener(t, (e) => { if (t === 'dragleave' && dz.contains(e.relatedTarget)) return; dz.classList.remove('drag'); }));
dz.addEventListener('drop', async (e) => {
  e.preventDefault();
  if (!guardUpload()) return;
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  const out = [];
  const walk = async (entry, prefix) => {
    if (entry.isFile) out.push({ file: await new Promise((res, rej) => entry.file(res, rej)), path: prefix + entry.name });
    else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const b of batch) await walk(b, prefix + entry.name + '/');
      }
    }
  };
  for (const en of entries) await walk(en, '');
  uploadList(out);
});

function uploadList(list) {
  if (!list.length || !guardUpload()) return;
  const fd = new FormData();
  fd.append('paths', JSON.stringify(list.map((x) => x.path)));
  list.forEach((x) => fd.append('files', x.file, x.file.name));
  const total = list.reduce((n, x) => n + x.file.size, 0);
  const bar = $('#uploadBar'), fill = $('#uploadFill'), txt = $('#uploadText');
  bar.classList.remove('hidden');
  fill.style.width = '0%';
  txt.textContent = `Uploading ${list.length} file(s) — ${fmtSize(total)}`;
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/files/upload?path=' + encodeURIComponent(filesPath));
  xhr.setRequestHeader('X-Panel', '1');
  xhr.upload.onprogress = (e) => {
    if (!e.lengthComputable) return;
    const p = Math.round((e.loaded / e.total) * 100);
    fill.style.width = p * 0.5 + '%';
    txt.textContent = p < 100 ? `Preparing… ${p}%` : 'Sending to your server… please wait';
  };
  xhr.upload.onload = () => { fill.style.width = '75%'; txt.textContent = 'Sending to your server… please wait'; };
  xhr.onload = () => {
    let d = {}; try { d = JSON.parse(xhr.responseText); } catch { /* ignore */ }
    if (xhr.status >= 200 && xhr.status < 300) {
      fill.style.width = '100%'; txt.textContent = `Done — ${d.uploaded} file(s) uploaded`;
      toast(`Uploaded ${d.uploaded} file(s)`); loadFiles(filesPath);
      const zips = list.filter((x) => !x.path.includes('/') && /\.zip$/i.test(x.path));
      if (zips.length === 1) setTimeout(() => toast(`Tip: click “Unzip” next to ${zips[0].path} to unpack it`), 3200);
    } else { toast(d.error || 'Upload failed', true); }
    setTimeout(() => bar.classList.add('hidden'), 2500);
  };
  xhr.onerror = () => { toast('Upload failed — the panel program stopped', true); bar.classList.add('hidden'); };
  xhr.send(fd);
}

// ------------------------------------------------------------------ status
function renderStatus() {
  if (S && S.connected && !S.info) api('/server-info').then((info) => { S.info = info; renderStatus(); }).catch(() => {});
  const i = (S && S.info) || {};
  const good = (v) => /^active|enforcing|permissive/i.test(v || '');
  const cards = [
    ['Web server (Nginx)', i.nginx_status === 'active' ? 'Running ✓' : (i.nginx_status || '—'), i.nginx_status === 'active' ? 'ok' : 'bad'],
    ['PHP', i.php ? `${i.php}${/\(active\)/.test(i.php_fpm || '') ? ' · running ✓' : ''}` : '—', /\(active\)/.test(i.php_fpm || '') ? 'ok' : ''],
    ['Database', i.database || '—', ''],
    ['Disk space', i.disk || '—', (pct(i.disk) || 0) >= 90 ? 'bad' : ''],
    ['Memory', i.memory || '—', ''],
    ['Load', i.load || '—', ''],
    ['Running for', i.uptime || '—', ''],
    ['System', i.os || '—', ''],
    ['IP address', i.ips || '—', ''],
    ['SSL tool (certbot)', i.certbot || '—', ''],
    ['Firewall', i.firewall || '—', good(i.firewall) ? 'ok' : ''],
    ['SELinux', i.selinux || '—', ''],
  ];
  $('#statusGrid').innerHTML = cards.map(([k, v, c]) => `<div class="scard"><div class="k">${k}</div><div class="v ${c}">${esc(v)}</div></div>`).join('');
}
$('#refreshInfo').addEventListener('click', (e) => busy(e.currentTarget, async () => { S.info = await api('/server-info'); renderStatus(); toast('Updated'); }));

// ------------------------------------------------------------------ settings
function renderSettings() {
  const d = S.config.defaults;
  $('#dBase').value = d.baseDomain; $('#dUser').value = d.adminUser; $('#dEmail').value = d.adminEmail; $('#dUpload').value = d.uploadMb;
  const on = S.config.authType === 'key';
  $('#autoLoginBox').innerHTML = S.mode === 'online'
    ? `<div class="status-msg ok" style="margin:16px">✓ <span>This is the online panel. It manages the server with its own key that only works from the server itself. To change the login password or 2FA, run <b>Use Panel Online</b> again from the panel on your PC.</span></div>`
    : on
    ? `<div class="status-msg ok" style="margin:16px">✓ <span>Auto-login is <b>on</b>. The panel logs in to ${esc(S.config.host)} by itself. The key is saved in the panel's <code>keys</code> folder — don't share it.</span></div>`
    : `<div style="padding:16px;display:flex;gap:14px;align-items:center;flex-wrap:wrap"><span style="flex:1;min-width:240px">Auto-login is <b>off</b>. Turn it on so you never have to type the root password again.</span><button class="btn green" id="setupKey2">${icon('key')}Turn on auto-login</button></div>`;
  const b = $('#setupKey2'); if (b) b.addEventListener('click', () => setupKey(b));
  renderGoDaddy();
}

function renderGoDaddy() {
  const g = S.config.godaddy || {};
  const el = $('#godaddyBox');
  if (g.configured) {
    el.innerHTML = `<div class="status-msg ok" style="margin-bottom:14px">✓ <span>GoDaddy is connected with a ${g.method === 'token' ? 'Personal Access Token' : 'classic API key'} (${esc(g.keyHint)}). New websites get their DNS record automatically.</span></div>
      <label class="check"><input type="checkbox" id="gdAuto" ${g.auto ? 'checked' : ''}> Set up DNS automatically when I create or delete a website</label>
      <div class="row"><a class="btn" href="#/t/dns">${icon('globe')}Open DNS Zone Editor</a><button class="btn red" id="gdForget">Disconnect GoDaddy</button></div>`;
    $('#gdAuto').addEventListener('change', (e) => busy(null, async () => { applyState(await api('/dns/settings', { auto: e.target.checked })); toast(e.target.checked ? 'Automatic DNS is on' : 'Automatic DNS is off'); }));
    $('#gdForget').addEventListener('click', async () => {
      const v = await ask('Disconnect GoDaddy?', '<p>The API key is removed from this panel. Your DNS records at GoDaddy stay as they are.</p>', 'Disconnect');
      if (v) busy(null, async () => { applyState(await api('/dns/forget', {})); renderGoDaddy(); toast('GoDaddy disconnected'); });
    });
  } else {
    el.innerHTML = `<p>Connect GoDaddy once, and the panel will add the DNS record for every new subdomain by itself. No more copying IP addresses.</p>
      <div class="radio-cards">
        <label class="radio-card"><input type="radio" name="gdMethod" value="token" checked><span><b>Personal Access Token</b><span class="small muted">Recommended by GoDaddy. Limited permissions and can expire.</span></span></label>
        <label class="radio-card"><input type="radio" name="gdMethod" value="key"><span><b>Classic API Key</b><span class="small muted">The older key and secret pair.</span></span></label>
      </div>
      <div id="gdTokenHelp">
        <ol class="small" style="padding-left:18px;line-height:1.8">
          <li>Open <a href="https://developer.godaddy.com/personal-access-token" target="_blank" rel="noopener">GoDaddy → Personal Access Tokens</a> and click <b>Create Personal Access Token</b>.</li>
          <li>Give it a name, e.g. <b>VPS Panel</b>.</li>
          <li>Tick these two permissions: <b>domains.domain:read</b> (see your domains) and <b>domains.dns:update</b> (change DNS records).</li>
          <li>Choose an expiry date. When it expires, make a new token and paste it here again.</li>
          <li>Copy the token into the box below. GoDaddy shows it only once.</li>
        </ol>
      </div>
      <div id="gdKeyHelp" class="hidden">
        <ol class="small" style="padding-left:18px;line-height:1.8">
          <li>On the GoDaddy developer page, click <b>Classic API Key</b> (or open <a href="https://developer.godaddy.com/keys" target="_blank" rel="noopener">developer.godaddy.com/keys</a>).</li>
          <li>Click <b>Create New API Key</b>, choose environment <b>Production</b>, and give it any name.</li>
          <li>Copy the <b>Key</b> and the <b>Secret</b> into the boxes below. GoDaddy shows the secret only once.</li>
        </ol>
      </div>
      <form id="gdForm" class="grid2" autocomplete="off">
        <label class="gd-token" style="grid-column:1/-1">Personal Access Token<input id="gdToken" type="password" autocomplete="new-password" spellcheck="false"></label>
        <label class="gd-key hidden">API Key<input id="gdKey" autocomplete="off" spellcheck="false"></label>
        <label class="gd-key hidden">API Secret<input id="gdSecret" type="password" autocomplete="new-password"></label>
        <div><button class="btn green" type="submit">${icon('check')}Connect GoDaddy</button></div>
      </form>
      <p class="small muted" style="margin-bottom:0">This is saved only on this computer, in the panel's <code>config.json</code>. Note: GoDaddy only allows its API on some account types. If yours is refused, you can still add records by hand in GoDaddy.</p>`;
    const method = () => $('input[name=gdMethod]:checked', el).value;
    $$('input[name=gdMethod]', el).forEach((r) => r.addEventListener('change', () => {
      const tok = method() === 'token';
      $('#gdTokenHelp').classList.toggle('hidden', !tok); $('#gdKeyHelp').classList.toggle('hidden', tok);
      $$('.gd-token', el).forEach((x) => x.classList.toggle('hidden', !tok)); $$('.gd-key', el).forEach((x) => x.classList.toggle('hidden', tok));
    }));
    $('#gdForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const body = method() === 'token' ? { token: $('#gdToken').value } : { key: $('#gdKey').value, secret: $('#gdSecret').value };
      if (Object.values(body).some((v) => !v.trim())) return toast(method() === 'token' ? 'Paste your token first' : 'Paste both the Key and the Secret', true);
      busy(e.submitter, async () => {
        const r = await api('/dns/settings', body);
        applyState(r); renderGoDaddy();
        toast(`GoDaddy connected — ${r.domains.length} domain(s) found: ${r.domains.slice(0, 3).join(', ')}${r.domains.length > 3 ? '…' : ''}`);
      });
    });
  }
}
$('#defaultsForm').addEventListener('submit', (e) => {
  e.preventDefault();
  busy(e.submitter, async () => {
    applyState(await api('/defaults', { baseDomain: $('#dBase').value.trim(), adminUser: $('#dUser').value.trim(), adminEmail: $('#dEmail').value.trim(), uploadMb: Number($('#dUpload').value) }));
    $('#iUser').value = ''; $('#iEmail').value = ''; $('#iUpload').value = '';
    toast('Settings saved');
  });
});

// ------------------------------------------------------------------ invite (partner sets up his own login)
let ME = null;
async function showInvite(token) {
  $$('.page').forEach((p) => p.classList.toggle('active', p.dataset.page === 'invite'));
  $('#searchBox').classList.add('hidden');
  $('#connText').textContent = 'Invitation';
  const fail = (m) => { $('#invError').innerHTML = `✕ <span>${esc(m)}</span>`; $('#invError').classList.remove('hidden'); $('#invForm').classList.add('hidden'); };
  try {
    const info = await fetch('/api/auth/invite?token=' + encodeURIComponent(token)).then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); return d; });
    $('#invIntro').innerHTML = `<b>${esc(info.by)}</b> invited you to the hosting panel${info.admin ? ' as an <b>admin</b>' : ''}. Set up your own login below. This link works until ${esc(new Date(info.expires).toLocaleString())}.`;
    const st = await api('/auth/invite/start', { token });
    $('#invUser').value = st.user; $('#invQr').src = st.qr; $('#invSecret').textContent = st.secret;
    $('#invForm').classList.remove('hidden');
  } catch (e) { fail(e.message); }
  $('#invCode').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/[^\d ]/g, ''); });
  $('#invForm').onsubmit = (e) => {
    e.preventDefault();
    if ($('#invPass').value !== $('#invPass2').value) return toast('The two passwords are not the same', true);
    busy($('#invBtn'), async () => {
      await api('/auth/invite/finish', { token, password: $('#invPass').value, code: $('#invCode').value.replace(/\s/g, '') });
      history.replaceState(null, '', '/#/home');
      $('#invForm').classList.add('hidden');
      $('#invIntro').innerHTML = '✓ <b>Your login is ready.</b> Sign in with your username, your password and the code from your phone.';
      setTimeout(() => { needSignin = true; showSignin(); $('#sUser').value = $('#invUser').value; $('#sPass').focus(); }, 1800);
    });
  };
}

// ------------------------------------------------------------------ boot
(async function boot() {
  paintIcons();
  const inv = /^#\/invite\/([A-Za-z0-9_-]{20,})$/.exec(location.hash);
  if (inv) { showInvite(inv[1]); return; }
  try {
    const st = await fetch('/api/auth/status').then((r) => r.json());
    if (st.online && !st.loggedIn) { showSignin(); return; }
    ME = st;
    let s = await fetch('/api/state').then((r) => r.json());
    if (!s.connected && s.config.authType === 'key' && s.config.hasKey) {
      $('#connPill').className = 'pill busy'; $('#connText').textContent = 'Logging in…';
      for (let i = 0; i < 10 && !s.connected; i++) { await new Promise((r) => setTimeout(r, 700)); s = await fetch('/api/state').then((r) => r.json()); }
      if (!s.connected) { try { s = await api('/connect', { useSaved: true }); } catch (e) { toast(e.message, true); } }
    }
    S = null;
    applyState(s);
    route();
  } catch {
    toast('The panel program is not running. Double-click "Start VPS Panel" again.', true);
  }
})();
