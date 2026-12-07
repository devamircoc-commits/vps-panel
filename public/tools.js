'use strict';
/* Extra tool pages (rendered into the generic "tool" page). Uses helpers from app.js at call time. */

const TOOLS = {
  create:    { title: 'Create Website', icon: 'site', color: 'c-teal', desc: 'A new address with an empty folder for your own HTML / PHP project files.', render: (el) => renderCreate(el, 'site') },
  redirects: { title: 'Redirects', icon: 'redirect', color: 'c-indigo', desc: 'Send everyone who visits one address to another address.', render: (el) => renderCreate(el, 'redirect') },
  wptools:   { title: 'WordPress Tools', icon: 'wordpress', color: 'c-indigo', desc: 'Update WordPress, manage plugins and reset passwords.', render: renderWpTools },
  databases: { title: 'MySQL Databases', icon: 'database', color: 'c-blue', desc: 'Create, download, import and delete databases.', render: renderDatabases },
  backups:   { title: 'Backups', icon: 'archive', color: 'c-orange', desc: 'Make a full copy of a website (files + database) and download it.', render: renderBackups },
  disk:      { title: 'Disk Usage', icon: 'chart', color: 'c-gray', desc: 'What is using space on your server.', render: renderDisk },
  php:       { title: 'PHP Settings', icon: 'code', color: 'c-purple', desc: 'Upload size, memory and time limits for each website.', render: renderPhp },
  blocker:   { title: 'Block IP Addresses', icon: 'shield', color: 'c-red', desc: 'Stop specific visitors (for example attackers or spam bots) from opening your websites.', render: renderBlocker },
  cron:      { title: 'Scheduled Tasks (Cron)', icon: 'clock', color: 'c-purple', desc: 'Run a command automatically, for example every hour or every night.', render: renderCron },
  logs:      { title: 'Error Logs', icon: 'logs', color: 'c-gray', desc: 'See the latest errors and visits of your websites.', render: renderLogs },
  sftp:      { title: 'FTP Accounts', icon: 'key', color: 'c-orange', desc: 'Give a developer (or yourself) a login that can only reach one website\'s files, using FileZilla.', render: renderSftp },
  pma:       { title: 'phpMyAdmin', icon: 'database', color: 'c-orange', desc: 'Browse and edit your database tables. Private: only reachable through this panel.', render: renderPma },
  online:    { title: 'Use Panel Online', icon: 'globe', color: 'c-teal', desc: 'Open this panel from any computer or phone at your own address, protected by a password and a 6-digit code.', render: renderOnline },
  users:     { title: 'Users & Team', icon: 'key', color: 'c-indigo', desc: 'Invite staff with admin, viewer or custom permissions. Invites are sent by email.', render: renderUsers },
  activity:  { title: 'Activity Log', icon: 'logs', color: 'c-gray', desc: 'Who did what, and when.', render: renderActivity },
  dns:       { title: 'DNS Zone Editor', icon: 'globe', color: 'c-green', desc: 'The records at GoDaddy that connect your addresses to servers.', render: renderDns },
  services:  { title: 'Restart Services', icon: 'power', color: 'c-red', desc: 'If a website is stuck, restarting the service usually fixes it.', render: renderServices },
};

function openTool(id) {
  const t = TOOLS[id];
  $('#toolCrumb').textContent = t.title;
  $('#toolTitle').textContent = t.title;
  $('#toolDesc').textContent = t.desc;
  $('#toolIcon').className = 'tile-icon ' + t.color;
  $('#toolIcon').innerHTML = icon(t.icon);
  $('#toolActions').innerHTML = '';
  const el = $('#toolBody');
  el.innerHTML = '<div class="box wide muted">Loading…</div>';
  Promise.resolve(t.render(el)).catch((e) => { el.innerHTML = `<div class="box wide"><div class="status-msg bad">${esc(e.message)}</div></div>`; });
}

const box = (html, head) => `<div class="box wide">${head ? `<div class="box-head">${head}</div>` : ''}${html}</div>`;
const fmtDate = (t) => new Date(t * 1000).toLocaleString();
const wwwSites = (sites) => sites.filter((s) => s.root && s.root.startsWith('/var/www/'));
function siteSelect(sites, id, selected) {
  return `<select id="${id}">${sites.map((s) => `<option value="${esc(s.root)}" data-domain="${esc(s.domain)}" data-conf="${esc(s.file)}" ${s.root === selected ? 'selected' : ''}>${esc(s.domain)}</option>`).join('')}</select>`;
}
function remember(key, v) { try { localStorage.setItem('vp.' + key, v); } catch { /* ignore */ } }
function recall(key) { try { return localStorage.getItem('vp.' + key); } catch { return null; } }

// ------------------------------------------------------------------ create website / redirect
async function renderCreate(el, mode) {
  const sites = await getSites();
  const bases = [...new Set([S.config.defaults.baseDomain, ...sites.flatMap((s) => s.names.map((n) => n.split('.').slice(-2).join('.')))])].filter(Boolean);
  const redirects = sites.filter((s) => s.type === 'redirect');
  el.innerHTML = box(`
    <form id="cForm" autocomplete="off">
      <h3>1. The address</h3>
      <div class="addr" style="margin-bottom:6px">
        <span class="addr-pre">https://</span>
        <input id="cSub" placeholder="${mode === 'redirect' ? 'old' : 'shop'}" required>
        <span class="addr-dot">.</span>
        <select id="cBase">${bases.map((b) => `<option>${esc(b)}</option>`).join('')}</select>
      </div>
      <p class="small muted">Remember to add a DNS <b>A record</b> for this name pointing to <b>${esc(((S.info && S.info.ips) || S.config.host).split(' ')[0])}</b>.</p>
      <h3 style="margin-top:18px">2. What should it do?</h3>
      <div class="radio-cards">
        <label class="radio-card"><input type="radio" name="ctype" value="site" ${mode === 'site' ? 'checked' : ''}><span><b>Website for my files</b><span class="small muted">An empty folder. Upload your HTML, PHP or other project files to it.</span></span></label>
        <label class="radio-card"><input type="radio" name="ctype" value="redirect" ${mode === 'redirect' ? 'checked' : ''}><span><b>Redirect</b><span class="small muted">Send visitors to another address.</span></span></label>
      </div>
      <div id="cRedirect" class="${mode === 'redirect' ? '' : 'hidden'}">
        <label>Send visitors to<input id="cTarget" placeholder="https://www.example.com"></label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="cKeepPath" checked> Keep the rest of the link (/page → https://www.example.com/page)</label>
      </div>
      <label class="check" style="margin-top:12px"><input type="checkbox" id="cSsl" checked> Add the padlock 🔒 (free SSL)</label>
      <button class="btn green huge" type="submit">${icon('plus')}<span id="cBtnText">${mode === 'redirect' ? 'Create redirect' : 'Create website'}</span></button>
    </form>`) +
    (mode === 'redirect' ? box(redirects.length ? `<table class="list-table"><tr><th>Address</th><th>Goes to</th><th></th></tr>${redirects.map((r) => `<tr><td><b>${esc(r.domain)}</b></td><td class="wrap mono">${esc(r.redirect)}</td><td>${r.managed ? `<button class="btn sm red" data-remove="${esc(r.domain)}">${icon('trash')}Delete</button>` : ''}</td></tr>`).join('')}</table>` : '<p class="muted">No redirects yet.</p>', 'Your redirects') : '');

  $$('input[name=ctype]', el).forEach((r) => r.addEventListener('change', () => {
    const isR = $('input[name=ctype]:checked', el).value === 'redirect';
    $('#cRedirect').classList.toggle('hidden', !isR);
    $('#cBtnText').textContent = isR ? 'Create redirect' : 'Create website';
  }));
  $('#cForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sub = $('#cSub').value.trim().toLowerCase();
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(sub)) return toast('The name can only have letters, numbers and dashes', true);
    const domain = `${sub}.${$('#cBase').value}`;
    const type = $('input[name=ctype]:checked', el).value;
    const body = { domain, type, ssl: $('#cSsl').checked, target: $('#cTarget').value.trim(), keepPath: $('#cKeepPath').checked };
    if (type === 'redirect' && !/^https?:\/\//.test(body.target)) return toast('Enter the full address to send visitors to, starting with https://', true);
    const r = await runJob(`Creating ${domain}`, '/sites/create', body, body.ssl ? 4 : 3);
    if (r && r.url) {
      $('#jobTitle').textContent = type === 'redirect' ? 'Redirect created!' : 'Website created!';
      $('#jobResult').innerHTML = `<div class="result-ok"><h3>🎉 ${esc(domain)} is online</h3>
        ${r.ssl ? '' : '<p class="small">No padlock yet — add it later from <b>Padlock (SSL)</b> once the address points to your server.</p>'}
        <div class="big-actions">
          ${type === 'site' ? `<button class="btn green" data-files="${esc(r.site_root)}" onclick="document.getElementById('jobDlg').close()">${icon('upload')}Upload my files</button>` : ''}
          <a class="btn" href="${esc(r.url)}" target="_blank" rel="noopener">${icon('open')}Open ${esc(domain)}</a>
        </div></div>`;
      $('#cSub').value = '';
      if (type === 'redirect') renderCreate(el, 'redirect');
    }
  });
}

// ------------------------------------------------------------------ WordPress tools
async function renderWpTools(el) {
  const sites = (await getSites()).filter((s) => s.wordpress);
  if (!sites.length) { el.innerHTML = box(`<p>No WordPress websites found. <a href="#/install">Install WordPress</a> first.</p>`); return; }
  const sel = recall('wpsite');
  el.innerHTML = `<div class="picker"><label>Website${siteSelect(sites, 'wpSite', sel)}</label></div><div id="wpBody"></div>`;
  $('#wpSite').addEventListener('change', () => { remember('wpsite', $('#wpSite').value); loadWp(); });
  loadWp();
}
async function loadWp() {
  const root = $('#wpSite').value;
  const domain = $('#wpSite').selectedOptions[0].dataset.domain;
  const body = $('#wpBody');
  body.innerHTML = box('<p class="muted">Reading WordPress… (this can take a few seconds)</p>');
  const w = await api('/wp/info?root=' + encodeURIComponent(root));
  const pUpd = w.plugins.filter((p) => p.update_version).length;
  const tUpd = w.themes.filter((t) => t.update_version).length;
  const cUpd = w.core_updates.length;
  const total = pUpd + tUpd + cUpd;
  body.innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="k">WordPress version</div><div class="v">${esc(w.version)}</div></div>
      <div class="kpi"><div class="k">Updates waiting</div><div class="v ${total ? 'warn' : 'ok'}">${total ? total : 'None ✓'}</div></div>
      <div class="kpi"><div class="k">Plugins</div><div class="v">${w.plugins.length}</div></div>
      <div class="kpi"><div class="k">Themes</div><div class="v">${w.themes.length}</div></div>
    </div>
    ${box(`<div class="row" style="margin:0">
      <a class="btn blue" href="${esc((w.siteurl || 'https://' + domain).replace(/\/$/, ''))}/wp-admin/" target="_blank" rel="noopener">${icon('login')}Open WordPress dashboard</a>
      <button class="btn ${total ? 'green' : ''}" id="wpUpdate">${icon('update')}Update everything${total ? ` (${total})` : ''}</button>
      <button class="btn" id="wpBackup">${icon('archive')}Back up first</button>
    </div><p class="small muted" style="margin-bottom:0">Tip: make a backup before updating, so you can go back if something breaks.</p>`)}
    ${box(`<table class="list-table"><tr><th>Admin user</th><th>Email</th><th></th></tr>${w.admins.map((a) => `<tr><td><b>${esc(a.user_login)}</b></td><td>${esc(a.user_email)}</td><td><button class="btn sm" data-wpreset="${esc(a.user_login)}">${icon('key')}Reset password</button></td></tr>`).join('')}</table>`, 'Administrators')}
    ${box(`<table class="list-table"><tr><th>Plugin</th><th>Version</th><th>Status</th><th></th></tr>${w.plugins.map((p) => `<tr>
      <td class="wrap"><b>${esc(p.title || p.name)}</b></td>
      <td>${esc(p.version)}${p.update_version ? ` <span class="tag warn">→ ${esc(p.update_version)}</span>` : ''}</td>
      <td>${p.status === 'active' ? '<span class="tag ok">On</span>' : `<span class="tag">${esc(p.status === 'inactive' ? 'Off' : p.status)}</span>`}</td>
      <td>${p.status === 'active' ? `<button class="btn sm" data-wpplug="${esc(p.name)}" data-a="deactivate">Turn off</button>` : p.status === 'inactive' ? `<button class="btn sm green" data-wpplug="${esc(p.name)}" data-a="activate">Turn on</button>` : ''}</td></tr>`).join('') || '<tr><td class="muted">No plugins.</td></tr>'}</table>`, 'Plugins')}
    ${box(`<table class="list-table"><tr><th>Theme</th><th>Version</th><th>Status</th></tr>${w.themes.map((t) => `<tr><td><b>${esc(t.title || t.name)}</b></td><td>${esc(t.version)}${t.update_version ? ` <span class="tag warn">→ ${esc(t.update_version)}</span>` : ''}</td><td>${t.status === 'active' ? '<span class="tag ok">In use</span>' : `<span class="tag">${esc(t.status)}</span>`}</td></tr>`).join('')}</table>`, 'Themes')}`;

  $('#wpUpdate').addEventListener('click', async () => {
    const r = await runJob(`Updating ${domain}`, '/wp/update', { root }, 5);
    if (r) { $('#jobTitle').textContent = 'Everything is up to date'; $('#jobResult').innerHTML = `<div class="result-ok"><h3>✓ ${esc(domain)} is updated</h3><p>WordPress version: <b>${esc(r.version)}</b></p></div>`; loadWp(); }
  });
  $('#wpBackup').addEventListener('click', () => backupNow(root, domain));
  $$('[data-wpreset]', body).forEach((b) => b.addEventListener('click', async () => {
    const u = b.dataset.wpreset;
    const v = await ask(`Reset the password of ${u}?`, '<p>A new password will be created. The old one stops working right away.</p>', 'Reset password');
    if (!v) return;
    busy(b, async () => {
      const r = await api('/wp/reset-password', { root, user: u });
      await ask('New password', `<p>Save this somewhere safe:</p><div class="cred">${credRow('Username', r.user)}${credRow('Password', r.password)}</div>`, 'Done');
    });
  }));
  $$('[data-wpplug]', body).forEach((b) => b.addEventListener('click', () => busy(b, async () => {
    await api('/wp/plugin', { root, plugin: b.dataset.wpplug, action: b.dataset.a });
    toast(b.dataset.a === 'activate' ? 'Plugin turned on' : 'Plugin turned off');
    loadWp();
  })));
}

// ------------------------------------------------------------------ databases
async function renderDatabases(el) {
  const { databases } = await api('/db');
  el.innerHTML = box(`<form class="inline-form" id="dbNew" autocomplete="off">
      <label>New database name<input id="dbName" placeholder="myproject" required pattern="[a-z0-9_]{1,32}"></label>
      <button class="btn green" type="submit">${icon('plus')}Create database</button>
    </form><p class="small muted" style="margin-bottom:0">A user with the same name and a strong password is created for it automatically.</p>`, 'Create a database') +
    box(databases.length ? `<table class="list-table"><tr><th>Database</th><th>Size</th><th>Users</th><th>Used by</th><th></th></tr>${databases.map((d) => `<tr>
      <td><b class="mono">${esc(d.name)}</b></td><td>${d.sizeMb} MB</td>
      <td class="mono small">${esc(d.users.join(', ') || '—')}</td>
      <td class="small">${d.usedBy ? `<span class="tag info">${esc(d.usedBy.replace('/var/www/', ''))}</span>` : '<span class="muted">—</span>'}</td>
      <td><div class="acts">
        <a class="btn sm" href="/api/db/export?name=${encodeURIComponent(d.name)}">${icon('download')}Download</a>
        <button class="btn sm" data-dbimport="${esc(d.name)}">${icon('upload')}Import</button>
        ${d.users.length ? `<button class="btn sm" data-dbpass="${esc(d.users[0])}">${icon('key')}New password</button>` : ''}
        ${d.usedBy ? '' : `<button class="btn sm red" data-dbdel="${esc(d.name)}">${icon('trash')}Delete</button>`}
      </div></td></tr>`).join('')}</table>` : '<p class="muted">No databases yet.</p>', 'Your databases');

  $('#dbNew').addEventListener('submit', (e) => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const r = await api('/db/create', { name: $('#dbName').value });
      await ask('Database created', `<p>Use these details in your project's config file:</p><div class="cred">${credRow('Database', r.db)}${credRow('User', r.user)}${credRow('Password', r.password)}${credRow('Host', r.host)}</div>`, 'Done');
      renderDatabases(el);
    });
  });
  $$('[data-dbdel]', el).forEach((b) => b.addEventListener('click', async () => {
    const n = b.dataset.dbdel;
    const v = await ask(`Delete database ${n}?`, `<p>All data inside it will be <b>gone for good</b>. Download it first if you might need it.</p><label>Type <b>${esc(n)}</b> to confirm<input name="confirm" required autocomplete="off"></label>`, 'Delete database');
    if (!v) return;
    if (v.confirm !== n) return toast('The name did not match. Nothing was deleted.', true);
    busy(b, async () => { await api('/db/delete', { name: n, confirm: v.confirm }); toast('Database deleted'); renderDatabases(el); });
  }));
  $$('[data-dbpass]', el).forEach((b) => b.addEventListener('click', async () => {
    const u = b.dataset.dbpass;
    const v = await ask(`New password for ${u}?`, '<p>A new password is created. If a WordPress site uses this database, it is updated automatically. Other projects need the new password in their config file.</p>', 'Change password');
    if (!v) return;
    busy(b, async () => {
      const r = await api('/db/password', { user: u });
      await ask('New database password', `<div class="cred">${credRow('User', r.user)}${credRow('Password', r.password)}</div>${r.updated_site ? `<p class="small">✓ ${esc(r.updated_site)} was updated automatically.</p>` : ''}`, 'Done');
    });
  }));
  $$('[data-dbimport]', el).forEach((b) => b.addEventListener('click', async () => {
    const n = b.dataset.dbimport;
    const v = await ask(`Import into ${n}`, `<p>1. Upload your <b>.sql</b> or <b>.sql.gz</b> file with the File Manager.<br>2. Type where it is:</p><label>File location<input name="file" placeholder="/var/www/mysite/backup.sql" required></label><p class="small muted">Tables with the same name will be replaced.</p>`, 'Import');
    if (!v) return;
    busy(b, async () => { toast('Importing… please wait'); await api('/db/import', { name: n, file: v.file.trim() }); toast('Import finished'); renderDatabases(el); });
  }));
}

// ------------------------------------------------------------------ backups
async function backupNow(root, domain) {
  const r = await runJob(`Backing up ${domain}`, '/backups/create', { root }, 2);
  if (r && r.file) {
    const name = r.file.split('/').pop();
    $('#jobTitle').textContent = 'Backup ready';
    $('#jobResult').innerHTML = `<div class="result-ok"><h3>✓ Backup of ${esc(domain)} saved on the server</h3><div class="big-actions"><a class="btn green" href="/api/backups/download?name=${encodeURIComponent(name)}">${icon('download')}Download to my computer</a></div></div>`;
  }
  return r;
}
async function renderBackups(el) {
  const sites = wwwSites(await getSites());
  const { backups } = await api('/backups');
  el.innerHTML = box(`<div class="inline-form"><label>Website${siteSelect(sites, 'bSite', recall('bsite'))}</label><button class="btn green" id="bNow">${icon('archive')}Back up now</button></div>
      <p class="small muted" style="margin-bottom:0">Saves all files and the database into one .tar.gz file on the server. Then you can download it.</p>`, 'Make a backup') +
    box(backups.length ? `<table class="list-table"><tr><th>Backup</th><th>Size</th><th>Made</th><th></th></tr>${backups.map((b) => `<tr>
      <td class="wrap"><b class="mono">${esc(b.name)}</b></td><td>${fmtSize(b.size)}</td><td class="small">${fmtDate(b.mtime)}</td>
      <td><div class="acts"><a class="btn sm" href="/api/backups/download?name=${encodeURIComponent(b.name)}">${icon('download')}Download</a><button class="btn sm red" data-bdel="${esc(b.name)}">${icon('trash')}Delete</button></div></td></tr>`).join('')}</table>`
      : '<p class="muted">No backups yet.</p>', 'Saved backups (on the server)');
  $('#bNow').addEventListener('click', async () => {
    remember('bsite', $('#bSite').value);
    const r = await backupNow($('#bSite').value, $('#bSite').selectedOptions[0].dataset.domain);
    if (r) renderBackups(el);
  });
  $$('[data-bdel]', el).forEach((b) => b.addEventListener('click', async () => {
    const v = await ask('Delete this backup?', `<p class="mono small">${esc(b.dataset.bdel)}</p>`, 'Delete');
    if (!v) return;
    busy(b, async () => { await api('/backups/delete', { name: b.dataset.bdel }); toast('Backup deleted'); renderBackups(el); });
  }));
}

// ------------------------------------------------------------------ disk usage
async function renderDisk(el) {
  el.innerHTML = box('<p class="muted">Measuring… this can take a moment on big websites.</p>');
  const d = await api('/disk');
  const p = d.total ? Math.round((d.used / d.total) * 100) : 0;
  const label = (x) => x.replace('/var/www/', '🌐 ').replace('/var/lib/vps-panel/backups', '📦 Backups').replace('/var/lib/mysql', '🗄️ Databases').replace('/var/log', '📄 Log files');
  const max = Math.max(1, ...d.items.map((i) => i.bytes));
  el.innerHTML = `<div class="kpis">
      <div class="kpi"><div class="k">Used</div><div class="v ${p >= 85 ? 'warn' : ''}">${fmtSize(d.used || 0)} (${p}%)</div></div>
      <div class="kpi"><div class="k">Free</div><div class="v ok">${fmtSize(d.free || 0)}</div></div>
      <div class="kpi"><div class="k">Total</div><div class="v">${fmtSize(d.total || 0)}</div></div>
    </div>` + box(d.items.map((i) => `<div class="disk-row"><div class="stat-top"><span>${esc(label(i.path))}</span><b>${fmtSize(i.bytes)}</b></div><div class="meter"><div style="width:${Math.max(1, Math.round((i.bytes / max) * 100))}%"></div></div></div>`).join(''), 'Biggest folders');
}

// ------------------------------------------------------------------ PHP settings
async function renderPhp(el) {
  const sites = wwwSites(await getSites()).filter((s) => s.type !== 'redirect');
  if (!sites.length) { el.innerHTML = box('<p class="muted">No websites yet.</p>'); return; }
  el.innerHTML = `<div class="picker"><label>Website${siteSelect(sites, 'pSite', recall('psite'))}</label></div><div id="pBody"></div>`;
  $('#pSite').addEventListener('change', () => { remember('psite', $('#pSite').value); loadPhp(); });
  loadPhp();
}
async function loadPhp() {
  const root = $('#pSite').value, conf = $('#pSite').selectedOptions[0].dataset.conf;
  const body = $('#pBody');
  body.innerHTML = box('<p class="muted">Loading…</p>');
  const v = await api('/php?root=' + encodeURIComponent(root));
  const num = (s) => parseInt(String(s).replace(/[^\d]/g, ''), 10) || '';
  const mb = (s) => { const n = parseFloat(s); if (!n) return ''; return /G/i.test(s) ? n * 1024 : /K/i.test(s) ? Math.max(1, Math.round(n / 1024)) : n; };
  body.innerHTML = box(`<form id="pForm" class="grid2">
      <label>Biggest upload (MB)<input id="pUp" type="number" min="2" max="10240" value="${mb(v.upload_max_filesize)}" required><span class="small muted">Largest file you can upload in WordPress.</span></label>
      <label>Memory limit (MB)<input id="pMem" type="number" min="64" max="8192" value="${mb(v.memory_limit) === -1 ? 512 : mb(v.memory_limit)}" required><span class="small muted">Raise this if you see "memory exhausted".</span></label>
      <label>Max run time (seconds)<input id="pExe" type="number" min="0" max="3600" value="${num(v.max_execution_time)}" required><span class="small muted">Raise this if imports stop half way.</span></label>
      <label>Max input vars<input id="pVars" type="number" min="1000" max="100000" value="${num(v.max_input_vars) || 1000}" required><span class="small muted">Raise this if big menus or forms don't save.</span></label>
      <div><button class="btn green" type="submit">Save PHP settings</button></div>
    </form><p class="small muted" style="margin-bottom:0">PHP version: <b>${esc(v.php_version)}</b>. Changes can take up to 5 minutes to show everywhere.</p>`, 'PHP limits');
  $('#pForm').addEventListener('submit', (e) => {
    e.preventDefault();
    busy(e.submitter, async () => {
      await api('/php', { root, conf, upload: $('#pUp').value, memory: $('#pMem').value, exec: $('#pExe').value, vars: $('#pVars').value });
      toast('PHP settings saved');
    });
  });
}

// ------------------------------------------------------------------ IP blocker
async function renderBlocker(el) {
  const { blocked } = await api('/blocks');
  el.innerHTML = box(`<form class="inline-form" id="ipForm" autocomplete="off">
      <label>IP address<input id="ipAddr" placeholder="203.0.113.5  or  203.0.113.0/24" required></label>
      <label>Note (optional)<input id="ipNote" placeholder="spam bot"></label>
      <button class="btn red" type="submit">${icon('shield')}Block</button>
    </form><p class="small muted" style="margin-bottom:0">Blocked visitors see an "access denied" page on all your websites.</p>`, 'Block a visitor') +
    box(blocked.length ? `<table class="list-table"><tr><th>IP address</th><th>Note</th><th></th></tr>${blocked.map((b) => `<tr><td class="mono"><b>${esc(b.ip)}</b></td><td class="small">${esc(b.note)}</td><td><button class="btn sm" data-unblock="${esc(b.ip)}">Unblock</button></td></tr>`).join('')}</table>` : '<p class="muted">Nobody is blocked.</p>', 'Blocked addresses');
  $('#ipForm').addEventListener('submit', (e) => {
    e.preventDefault();
    busy(e.submitter, async () => { await api('/blocks/add', { ip: $('#ipAddr').value, note: $('#ipNote').value }); toast('Blocked'); renderBlocker(el); });
  });
  $$('[data-unblock]', el).forEach((b) => b.addEventListener('click', () => busy(b, async () => { await api('/blocks/remove', { ip: b.dataset.unblock }); toast('Unblocked'); renderBlocker(el); })));
}

// ------------------------------------------------------------------ cron
const CRON_PRESETS = [
  ['*/5 * * * *', 'Every 5 minutes'], ['*/15 * * * *', 'Every 15 minutes'], ['0 * * * *', 'Every hour'],
  ['0 3 * * *', 'Every night at 3:00'], ['0 3 * * 0', 'Every Sunday at 3:00'], ['0 3 1 * *', 'On the 1st of every month'], ['custom', 'Custom…'],
];
function describeCron(s) {
  const p = CRON_PRESETS.find(([v]) => v === s);
  if (p) return p[1];
  return { '@hourly': 'Every hour', '@daily': 'Every day', '@weekly': 'Every week', '@monthly': 'Every month', '@reboot': 'When the server starts' }[s] || s;
}
async function renderCron(el) {
  const { jobs } = await api('/cron');
  const wp = (await getSites()).filter((s) => s.wordpress);
  el.innerHTML = box(`<form id="cronForm" class="grid2" autocomplete="off">
      <label>How often<select id="cronWhen">${CRON_PRESETS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <label id="cronCustomL" class="hidden">Custom schedule (minute hour day month weekday)<input id="cronCustom" placeholder="30 2 * * *"></label>
      <label style="grid-column:1/-1">Command to run<input id="cronCmd" class="mono" placeholder="php /var/www/mysite/artisan schedule:run" required></label>
      ${wp.length ? `<div style="grid-column:1/-1" class="small muted">Example for WordPress: ${wp.map((s) => `<button type="button" class="link-btn" data-cronex="cd ${esc(s.root)} && php wp-cron.php >/dev/null 2>&1">run wp-cron for ${esc(s.domain)}</button>`).join(' · ')}</div>` : ''}
      <div><button class="btn green" type="submit">${icon('plus')}Add task</button></div>
    </form>`, 'Add a scheduled task') +
    box(jobs.length ? `<table class="list-table"><tr><th>When</th><th>Command</th><th></th></tr>${jobs.map((j) => `<tr><td><b>${esc(describeCron(j.schedule))}</b><div class="small muted mono">${esc(j.schedule)}</div></td><td class="wrap mono">${esc(j.command)}</td><td><button class="btn sm red" data-crondel="${j.line}">${icon('trash')}Delete</button></td></tr>`).join('')}</table>` : '<p class="muted">No scheduled tasks.</p>', 'Your scheduled tasks');
  $('#cronWhen').addEventListener('change', () => $('#cronCustomL').classList.toggle('hidden', $('#cronWhen').value !== 'custom'));
  $$('[data-cronex]', el).forEach((b) => b.addEventListener('click', () => { $('#cronCmd').value = b.dataset.cronex; $('#cronWhen').value = '*/15 * * * *'; }));
  $('#cronForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const schedule = $('#cronWhen').value === 'custom' ? $('#cronCustom').value.trim() : $('#cronWhen').value;
    busy(e.submitter, async () => { await api('/cron/add', { schedule, command: $('#cronCmd').value }); toast('Task added'); renderCron(el); });
  });
  $$('[data-crondel]', el).forEach((b) => b.addEventListener('click', async () => {
    const j = jobs.find((x) => String(x.line) === b.dataset.crondel);
    const v = await ask('Delete this task?', `<p class="mono small">${esc(j.raw)}</p>`, 'Delete');
    if (!v) return;
    busy(b, async () => { await api('/cron/delete', { line: j.line, raw: j.raw }); toast('Task deleted'); renderCron(el); });
  }));
}

// ------------------------------------------------------------------ logs
async function renderLogs(el) {
  const { logs } = await api('/logs');
  if (!logs.length) { el.innerHTML = box('<p class="muted">No log files found.</p>'); return; }
  const pick = recall('logfile');
  const nice = (l) => `${l.name.replace(/\.log$/, '').replace(/\.access$/, ' — visits').replace(/\.error$/, ' — errors').replace(/^error$/, 'Web server — errors').replace(/^access$/, 'Web server — visits').replace(/^www-error$/, 'PHP — errors')}${l.dir.includes('php') && !/^www-error/.test(l.name) ? ' (PHP)' : ''}`;
  el.innerHTML = `<div class="picker">
      <label>Log file<select id="logFile">${logs.map((l) => `<option value="${esc(l.path)}" ${l.path === pick ? 'selected' : ''}>${esc(nice(l))} · ${fmtSize(l.size)}</option>`).join('')}</select></label>
      <label style="min-width:140px">Lines<select id="logLines"><option>100</option><option selected>300</option><option>1000</option><option>2000</option></select></label>
      <label style="min-width:200px">Search<input id="logFilter" placeholder="e.g. 404 or Fatal"></label>
      <button class="btn" id="logReload">${icon('refresh')}Reload</button>
    </div><pre class="log-view" id="logView">Loading…</pre>`;
  let text = '';
  const show = () => {
    const f = $('#logFilter').value.trim().toLowerCase();
    const lines = text.split('\n');
    const out = (f ? lines.filter((l) => l.toLowerCase().includes(f)) : lines).join('\n');
    $('#logView').textContent = out.trim() || (f ? 'No lines match your search.' : 'This log is empty — no problems recorded. 👍');
    $('#logView').scrollTop = $('#logView').scrollHeight;
  };
  const load = async () => {
    remember('logfile', $('#logFile').value);
    $('#logView').textContent = 'Loading…';
    try { text = (await api(`/logs/view?file=${encodeURIComponent($('#logFile').value)}&lines=${$('#logLines').value}`)).text; show(); } catch (e) { $('#logView').textContent = e.message; }
  };
  $('#logFile').addEventListener('change', load);
  $('#logLines').addEventListener('change', load);
  $('#logReload').addEventListener('click', load);
  $('#logFilter').addEventListener('input', show);
  load();
}

// ------------------------------------------------------------------ DNS zone editor (GoDaddy)
const DNS_HELP = { A: 'an IP address (your server: {ip})', AAAA: 'an IPv6 address', CNAME: 'another address, e.g. shops.myshopify.com', MX: 'a mail server, e.g. mx1.hostinger.com', TXT: 'text, e.g. a verification code' };
async function renderDns(el) {
  if (!S.config.godaddy || !S.config.godaddy.configured) {
    el.innerHTML = box(`<p>Connect your GoDaddy account first. Then you can see and change your DNS records here, and new websites are set up automatically.</p><a class="btn green" href="#/settings">${icon('key')}Connect GoDaddy</a>`);
    return;
  }
  const { domains } = await api('/dns/domains');
  if (!domains.length) { el.innerHTML = box('<p class="muted">No active domains in this GoDaddy account.</p>'); return; }
  const pick = recall('dnszone');
  el.innerHTML = `<div class="picker"><label>Domain<select id="dnsZone">${domains.map((d) => `<option ${d === pick ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></label><button class="btn" id="dnsReload">${icon('refresh')}Reload</button></div><div id="dnsBody"></div>`;
  $('#dnsZone').addEventListener('change', () => { remember('dnszone', $('#dnsZone').value); loadDns(); });
  $('#dnsReload').addEventListener('click', loadDns);
  loadDns();
}
async function loadDns() {
  const zone = $('#dnsZone').value, body = $('#dnsBody');
  body.innerHTML = box('<p class="muted">Loading records from GoDaddy…</p>');
  const { records, serverIp } = await api('/dns/records?zone=' + encodeURIComponent(zone));
  const order = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV', 'CAA', 'NS'];
  records.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.name.localeCompare(b.name));
  const full = (n) => (n === '@' ? zone : `${n}.${zone}`);
  body.innerHTML = box(`<form id="dnsForm" class="grid2" autocomplete="off">
      <label>Type<select id="drType"><option value="A">A — point to an IP address</option><option value="CNAME">CNAME — point to another address</option><option value="TXT">TXT — text / verification</option><option value="MX">MX — email server</option><option value="AAAA">AAAA — IPv6 address</option></select></label>
      <label>Name<span style="display:flex;align-items:center;gap:6px"><input id="drName" placeholder="shop" style="flex:1"><span class="muted">.${esc(zone)}</span></span><span class="small muted">Use @ for ${esc(zone)} itself.</span></label>
      <label>Value<input id="drData" value="${esc(serverIp || '')}"><span class="small muted" id="drHelp"></span></label>
      <label id="drPrioL" class="hidden">Priority<input id="drPrio" type="number" value="10" min="0"></label>
      <label>TTL (how long it's cached)<select id="drTtl"><option value="600">10 minutes</option><option value="3600" selected>1 hour</option><option value="86400">1 day</option></select></label>
      <div><button class="btn green" type="submit">${icon('plus')}Add record</button></div>
    </form>`, 'Add a record') +
    box(`<table class="list-table"><tr><th>Type</th><th>Name</th><th>Value</th><th>TTL</th><th></th></tr>${records.map((r, i) => `<tr>
      <td><span class="tag info">${esc(r.type)}</span></td>
      <td class="wrap"><b>${esc(r.name)}</b><div class="small muted">${esc(full(r.name))}</div></td>
      <td class="wrap mono">${r.priority != null && r.type === 'MX' ? `<span class="muted">${r.priority}</span> ` : ''}${esc(r.data)}${r.type === 'A' && r.data === serverIp ? ' <span class="tag ok">this server</span>' : ''}</td>
      <td class="small">${r.ttl >= 86400 ? Math.round(r.ttl / 86400) + ' d' : r.ttl >= 3600 ? Math.round(r.ttl / 3600) + ' h' : Math.round(r.ttl / 60) + ' min'}</td>
      <td>${r.type === 'NS' && r.name === '@' ? '' : `<button class="btn sm red" data-dnsdel="${i}">${icon('trash')}</button>`}</td></tr>`).join('')}</table>`, `Records for ${esc(zone)} (${records.length})`);

  const help = () => {
    const t = $('#drType').value;
    $('#drHelp').textContent = 'Enter ' + DNS_HELP[t].replace('{ip}', serverIp || '?');
    $('#drPrioL').classList.toggle('hidden', t !== 'MX');
    if (t === 'A' && !$('#drData').value) $('#drData').value = serverIp || '';
    if (t !== 'A' && $('#drData').value === serverIp) $('#drData').value = '';
  };
  $('#drType').addEventListener('change', help); help();
  $('#dnsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const rec = { zone, type: $('#drType').value, name: $('#drName').value.trim() || '@', data: $('#drData').value.trim(), ttl: $('#drTtl').value, priority: $('#drPrio').value };
    busy(e.submitter, async () => {
      const same = records.filter((r) => r.name === rec.name && (r.type === rec.type || (['A', 'CNAME'].includes(r.type) && ['A', 'CNAME'].includes(rec.type))));
      if ((rec.type === 'A' || rec.type === 'CNAME') && same.length) {
        if (same.some((r) => r.type !== rec.type)) return toast(`${full(rec.name)} already has a ${same[0].type} record. Delete it first.`, true);
        const v = await ask('Replace the existing record?', `<p><b>${esc(full(rec.name))}</b> already points to <b class="mono">${esc(same.map((r) => r.data).join(', '))}</b>.</p><p>Replace it with <b class="mono">${esc(rec.data)}</b>?</p>`, 'Replace');
        if (!v) return;
        rec.replace = true;
      }
      await api('/dns/record', rec);
      toast('Record saved at GoDaddy. It usually works within a few minutes.');
      loadDns();
    });
  });
  $$('[data-dnsdel]', body).forEach((b) => b.addEventListener('click', async () => {
    const r = records[Number(b.dataset.dnsdel)];
    const v = await ask('Delete this DNS record?', `<p><span class="tag info">${esc(r.type)}</span> <b>${esc(full(r.name))}</b> → <span class="mono">${esc(r.data)}</span></p><p class="small">Anything that uses this address may stop working.</p>`, 'Delete');
    if (!v) return;
    busy(b, async () => { await api('/dns/record/delete', { zone, type: r.type, name: r.name, data: r.data }); toast('Record deleted'); loadDns(); });
  }));
}

// ------------------------------------------------------------------ FTP (SFTP) accounts
function sftpDetails(r) {
  return `<div class="cred">${credRow('Protocol', 'SFTP')}${credRow('Host', r.host)}${credRow('Port', String(r.port))}${credRow('Username', r.user)}${credRow('Password', r.password)}</div>
    <p class="small"><b>In FileZilla:</b> File → Site Manager → New site → Protocol <b>SFTP – SSH File Transfer Protocol</b>, then enter the details above. The account opens straight into its website folder and can't see anything else.</p>`;
}
async function renderSftp(el) {
  const sites = wwwSites(await getSites()).filter((s) => s.root.split('/').length === 4);
  const data = await api('/sftp');
  el.innerHTML = box(`<form class="inline-form" id="sfForm" autocomplete="off">
      <label>Username<input id="sfUser" placeholder="developer" required pattern="[a-z][a-z0-9_]{2,30}"></label>
      <label>Can use the files of${siteSelect(sites, 'sfSite', recall('sfsite'))}</label>
      <button class="btn green" type="submit">${icon('plus')}Create account</button>
    </form>
    <p class="small muted" style="margin-bottom:0">This works like a cPanel FTP account, but encrypted (SFTP), so passwords and files can't be spied on. A strong password is created for you.</p>`, 'Create an FTP account') +
    box(data.accounts.length ? `<table class="list-table"><tr><th>Username</th><th>Website folder</th><th>Status</th><th></th></tr>${data.accounts.map((a) => `<tr>
      <td><b class="mono">${esc(a.user)}</b></td><td class="mono small">${esc(a.root)}</td>
      <td>${a.mounted ? '<span class="tag ok">Ready</span>' : '<span class="tag warn">Folder not connected</span>'}</td>
      <td><div class="acts"><button class="btn sm" data-sfpass="${esc(a.user)}">${icon('key')}New password</button><button class="btn sm red" data-sfdel="${esc(a.user)}">${icon('trash')}Delete</button></div></td></tr>`).join('')}</table>`
      : '<p class="muted">No FTP accounts yet.</p>', 'FTP accounts');
  $('#sfForm').addEventListener('submit', (e) => {
    e.preventDefault();
    remember('sfsite', $('#sfSite').value);
    busy(e.submitter, async () => {
      toast('Creating the account…');
      const r = await api('/sftp/create', { user: $('#sfUser').value, root: $('#sfSite').value });
      await ask('FTP account ready', `<p>Give these details to whoever needs access:</p>${sftpDetails(r)}`, 'Done');
      renderSftp(el);
    });
  });
  $$('[data-sfpass]', el).forEach((b) => b.addEventListener('click', async () => {
    const v = await ask(`New password for ${b.dataset.sfpass}?`, '<p>The old password stops working right away.</p>', 'Make new password');
    if (!v) return;
    busy(b, async () => { const r = await api('/sftp/passwd', { user: b.dataset.sfpass }); await ask('New password', sftpDetails(r), 'Done'); });
  }));
  $$('[data-sfdel]', el).forEach((b) => b.addEventListener('click', async () => {
    const v = await ask(`Delete FTP account ${b.dataset.sfdel}?`, '<p>The login stops working right away. <b>The website files are not touched.</b></p>', 'Delete');
    if (!v) return;
    busy(b, async () => { await api('/sftp/delete', { user: b.dataset.sfdel }); toast('Account deleted'); renderSftp(el); });
  }));
}

// ------------------------------------------------------------------ phpMyAdmin
async function renderPma(el) {
  const p = await api('/pma');
  if (!p.installed) {
    el.innerHTML = box(`<p>phpMyAdmin is not installed yet. Click below and the panel will:</p>
      <ul class="small" style="line-height:1.8">
        <li>download the official phpMyAdmin and check that the download is genuine,</li>
        <li>set it up so it's <b>not reachable from the internet</b>, only through this panel,</li>
        <li>create a database login for you.</li>
      </ul>
      ${p.installedOnServer ? '<p class="small muted">It is installed on the server, but this panel does not have its login yet. Installing again fixes that.</p>' : ''}
      <button class="btn green" id="pmaInstall">${icon('download')}Install phpMyAdmin</button>`);
    $('#pmaInstall').addEventListener('click', async () => {
      const r = await runJob('Installing phpMyAdmin', '/pma/install', {}, 6);
      if (r) { $('#jobTitle').textContent = 'phpMyAdmin is ready'; $('#jobResult').innerHTML = `<div class="result-ok"><h3>✓ phpMyAdmin ${esc(r.version)} installed</h3><p>Close this window to see your login.</p></div>`; renderPma(el); }
    });
    return;
  }
  el.innerHTML = box(`<p>Use this login on the phpMyAdmin page:</p>
      <div class="cred">${credRow('Username', p.user)}${credRow('Password', p.password)}</div>
      <div class="big-actions"><a class="btn green" href="/pma/" target="_blank" rel="noopener">${icon('open')}Open phpMyAdmin</a></div>
      <p class="small muted" style="margin-bottom:0">phpMyAdmin ${esc(p.version || '')}. It can only be opened through this panel, so the internet can't even see its login page. This login can change every database, so keep it private.</p>`, 'Your phpMyAdmin') +
    box(`<div class="row" style="margin:0"><button class="btn" id="pmaUpdate">${icon('update')}Update to the newest version</button><button class="btn red" id="pmaRemove">${icon('trash')}Remove phpMyAdmin</button></div>`, 'Manage');
  $('#pmaUpdate').addEventListener('click', async () => { const r = await runJob('Updating phpMyAdmin', '/pma/install', {}, 6); if (r) renderPma(el); });
  $('#pmaRemove').addEventListener('click', async () => {
    const v = await ask('Remove phpMyAdmin?', '<p>Your databases are <b>not</b> touched. Only the phpMyAdmin program and its login are removed.</p>', 'Remove');
    if (!v) return;
    const r = await runJob('Removing phpMyAdmin', '/pma/remove', {}, 1);
    if (r) renderPma(el);
  });
}

// ------------------------------------------------------------------ put the panel online
async function renderOnline(el) {
  if (S.mode === 'online') { el.innerHTML = box('<p>You are already using the online panel.</p>'); return; }
  const base = S.config.defaults.baseDomain;
  const current = S.onlineHost;
  el.innerHTML = (current ? box(`<div class="status-msg ok">✓ <span>Your panel is online at <a href="https://${esc(current)}" target="_blank" rel="noopener"><b>https://${esc(current)}</b></a>.</span></div>
      <div class="row"><button class="btn green" id="onUpdate">${icon('update')}Update online panel</button><span class="small muted">Sends the newest panel version and settings (phpMyAdmin, GoDaddy). Your login and 2FA stay the same.</span></div>
      <p class="small muted" style="margin-bottom:0">Forgot the password or lost your phone? Fill in the form below again to set a new login.</p>`, 'Online panel') : '') +
    box(`<form id="onForm" autocomplete="off">
      <h3>1. The address</h3>
      <div class="addr" style="margin-bottom:6px"><span class="addr-pre">https://</span><input id="onSub" value="${esc(current ? current.replace('.' + base, '') : 'cpanel')}" required><span class="addr-dot">.</span><select id="onBase"><option>${esc(base)}</option></select></div>
      <p class="small muted">${S.config.godaddy.auto ? '✓ The DNS record is added at GoDaddy automatically.' : `Add a DNS <b>A record</b> for this name pointing to <b>${esc(((S.info && S.info.ips) || S.config.host).split(' ')[0])}</b> first.`}</p>

      <h3 style="margin-top:20px">2. Your login</h3>
      <div class="grid2">
        <label>Username<input id="onUser" value="admin" required autocomplete="off"></label>
        <label>Password (at least 12 characters)<input id="onPass" type="password" required minlength="12" autocomplete="new-password"></label>
        <label>Password again<input id="onPass2" type="password" required minlength="12" autocomplete="new-password"></label>
      </div>

      <h3 style="margin-top:20px">3. Two-step login (required)</h3>
      <p class="small">Install <b>Google Authenticator</b>, <b>Microsoft Authenticator</b> or a similar app on your phone. Then click the button and scan the code with the app.</p>
      <button type="button" class="btn" id="onQrBtn">${icon('key')}Show my code</button>
      <div id="onQr" class="hidden" style="margin-top:14px;display:flex;gap:20px;align-items:center;flex-wrap:wrap">
        <img id="onQrImg" alt="QR code for your authenticator app" width="220" height="220" style="border:1px solid var(--line);border-radius:8px">
        <div style="flex:1;min-width:240px">
          <p class="small">Can't scan? In the app choose <b>Enter a setup key</b> and type:</p>
          <p class="mono" id="onSecret" style="font-size:16px;font-weight:700;word-break:break-all"></p>
          <label>Now type the 6-digit code the app shows<input id="onCode" inputmode="numeric" maxlength="7" placeholder="123 456" autocomplete="one-time-code"></label>
        </div>
      </div>

      <h3 style="margin-top:20px">4. Go online</h3>
      <p class="small muted">The panel is copied to your server, started, and protected with the padlock (https). Your PC's panel keeps working as before.</p>
      <button class="btn green huge" type="submit">${icon('globe')}Put my panel online</button>
    </form>`);

  const upd = $('#onUpdate');
  if (upd) upd.addEventListener('click', async () => {
    const r = await runJob('Updating your online panel', '/online/update', {}, 7);
    if (r && r.url) {
      $('#jobTitle').textContent = 'Online panel updated';
      $('#jobResult').innerHTML = `<div class="result-ok"><h3>✓ ${esc(r.url)} is up to date</h3><div class="big-actions"><a class="btn green" href="${esc(r.url)}" target="_blank" rel="noopener">${icon('open')}Open online panel</a></div></div>`;
    }
  });
  $('#onQrBtn').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const r = await api('/online/prepare', { user: $('#onUser').value });
    $('#onQrImg').src = r.qr; $('#onSecret').textContent = r.secret;
    $('#onQr').classList.remove('hidden'); $('#onQrBtn').textContent = 'Make a new code';
    $('#onCode').focus();
  }));
  $('#onCode').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/[^\d ]/g, ''); });
  $('#onForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if ($('#onPass').value !== $('#onPass2').value) return toast('The two passwords are not the same', true);
    if ($('#onQr').classList.contains('hidden')) return toast('Do step 3 first: click "Show my code" and scan it', true);
    const code = $('#onCode').value.replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) return toast('Type the 6-digit code from your app', true);
    const domain = `${$('#onSub').value.trim().toLowerCase()}.${$('#onBase').value}`;
    const r = await runJob(`Putting your panel online at ${domain}`, '/online/deploy', { domain, user: $('#onUser').value.trim(), password: $('#onPass').value, code }, 10);
    if (r && r.url) {
      $('#onPass').value = ''; $('#onPass2').value = '';
      $('#jobTitle').textContent = 'Your panel is online!';
      $('#jobResult').innerHTML = `<div class="result-ok"><h3>🎉 ${esc(r.url)}</h3>
        ${r.ssl ? '' : '<p class="small"><b>The padlock is not ready yet</b>, and the panel will not log in without it. Wait 15–30 minutes, then use Padlock (SSL) → Add padlock for this address.</p>'}
        <p class="small">Sign in with your username, your password and the 6-digit code from your phone. Bookmark it on your phone and other computers.</p>
        <div class="big-actions"><a class="btn green" href="${esc(r.url)}" target="_blank" rel="noopener">${icon('open')}Open my online panel</a></div></div>`;
      refreshState();
    }
  });
}

// ------------------------------------------------------------------ users & partners
const ago = (iso) => { if (!iso) return 'never'; const s = (Date.now() - new Date(iso)) / 1000; return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago'; };
function inviteBox(r, who, extra = '') {
  return `<p>Send this link to <b>${esc(who)}</b> (WhatsApp, email…). They open it, choose their own password and scan their own 2-step code.</p>
    <div class="cred">${credRow('Invite link', r.link)}</div>
    <p class="small muted">Works once, until ${esc(new Date(r.expires).toLocaleString())}. Anyone with the link can claim this login, so send it only to them.</p>${extra}`;
}
async function renderUsers(el) {
  const d = await api('/users');
  if (!d.online) {
    el.innerHTML = box(`<p>Users and partners work on the <b>online panel</b>, where each person signs in with their own password and phone code.</p>
      ${S.onlineHost ? `<a class="btn green" href="https://${esc(S.onlineHost)}/#/t/users" target="_blank" rel="noopener">${icon('open')}Open users in the online panel</a>` : `<a class="btn green" href="#/t/online">${icon('globe')}Put the panel online first</a>`}`);
    return;
  }
  const meAdmin = d.users.some((u) => u.user === d.me && (u.admin || u.role === 'admin'));
  const roleTag = (u) => {
    const r = u.role || (u.admin ? 'admin' : 'member');
    if (r === 'admin') return '<span class="tag ok">Admin</span>';
    if (r === 'staff') return '<span class="tag info">Staff</span>';
    if (r === 'viewer') return '<span class="tag">Viewer</span>';
    if (r === 'custom') return '<span class="tag warn">Custom</span>';
    return '<span class="tag">Member</span>';
  };
  const smtpNote = meAdmin ? await api('/smtp').then(s => s.configured ? '' : '<p class="small muted" style="margin:8px 0 0">\u{1F4A1} Configure <b>Email settings</b> below to send invites automatically instead of copying links.</p>').catch(() => '') : '';
  el.innerHTML = (meAdmin ? box(`<form class="inline-form" id="uForm" autocomplete="off">
      <div class="grid2" style="margin-bottom:12px">
        <label>Username<input id="uName" placeholder="ali" required pattern="[a-z][a-z0-9_.-]{2,30}"></label>
        <label>Email (gets the invite automatically)<input id="uEmail" type="email" placeholder="ali@example.com"></label>
        <label>Role<select id="uRole">
          <option value="staff">Staff — full access except managing users</option>
          <option value="admin">Admin — full access + manage users</option>
          <option value="viewer">Viewer — read-only, cannot make changes</option>
          <option value="member">Member — same as Staff (legacy name)</option>
          <option value="custom">Custom — choose specific permissions</option>
        </select></label>
      </div>
      <div id="uPerms" class="hidden" style="margin-bottom:12px;padding:12px;background:var(--bg2);border-radius:8px">
        <b style="display:block;margin-bottom:8px">Custom permissions</b>
        <div class="grid2">
          <label class="check"><input type="checkbox" name="perm" value="sites" checked> Websites (create, delete)</label>
          <label class="check"><input type="checkbox" name="perm" value="files" checked> File manager</label>
          <label class="check"><input type="checkbox" name="perm" value="databases" checked> Databases</label>
          <label class="check"><input type="checkbox" name="perm" value="ssl" checked> SSL / Padlock</label>
          <label class="check"><input type="checkbox" name="perm" value="security"> Security (block IPs)</label>
          <label class="check"><input type="checkbox" name="perm" value="php"> PHP settings</label>
          <label class="check"><input type="checkbox" name="perm" value="cron"> Scheduled tasks</label>
          <label class="check"><input type="checkbox" name="perm" value="backups"> Backups</label>
        </div>
      </div>
      <button class="btn green" type="submit">${icon('plus')}Send invite</button>
    </form>${smtpNote}`, 'Invite a user') : '') +
    box(`<table class="list-table"><tr><th>User</th><th>Role</th><th>Last sign-in</th><th></th></tr>
      ${d.users.map((u) => `<tr>
        <td><b>${esc(u.user)}</b>${u.user === d.me ? ' <span class="tag info">you</span>' : ''}${u.email ? `<div class="small muted">${esc(u.email)}</div>` : ''}${u.invitedBy ? `<div class="small muted">invited by ${esc(u.invitedBy)}</div>` : ''}</td>
        <td>${roleTag(u)}</td>
        <td class="small">${esc(ago(u.lastLogin))}</td>
        <td>${meAdmin && u.user !== d.me ? `<div class="acts"><button class="btn sm" data-ureset="${esc(u.user)}">${icon('key')}Reset login</button><button class="btn sm red" data-udel="${esc(u.user)}">${icon('trash')}Remove</button></div>` : ''}</td>
      </tr>`).join('')}
      ${d.invites.map((i) => `<tr>
        <td><b>${esc(i.user)}</b>${i.email ? `<div class="small muted">${esc(i.email)}</div>` : ''}<div class="small muted">invited by ${esc(i.by)}</div></td>
        <td>${roleTag(i)} <span class="tag warn">Pending</span></td>
        <td class="small">expires ${esc(new Date(i.expires).toLocaleString())}</td>
        <td>${meAdmin ? `<div class="acts"><button class="btn sm" data-uresend="${esc(i.user)}">${icon('refresh')}Resend</button><button class="btn sm red" data-udel="${esc(i.user)}">Cancel</button></div>` : ''}</td>
      </tr>`).join('')}
    </table>`, 'Team') +
    box(`<form id="pwForm" class="grid2" autocomplete="off">
      <label>Current password<input id="pwCur" type="password" required autocomplete="current-password"></label>
      <label>New password (12+ characters)<input id="pwNew" type="password" minlength="12" required autocomplete="new-password"></label>
      <label>6-digit code from your app<input id="pwCode" inputmode="numeric" maxlength="7" required autocomplete="one-time-code"></label>
      <div><button class="btn" type="submit">Change my password</button></div>
    </form>`, 'My password') +
    (meAdmin ? box(`<form class="grid2" id="smtpForm" autocomplete="off">
      <label>SMTP host<input id="smtpHost" placeholder="smtp.gmail.com" autocomplete="off"></label>
      <label>Port<input id="smtpPort" type="number" placeholder="587" value="587"></label>
      <label>Username / email<input id="smtpUser" type="email" placeholder="you@gmail.com" autocomplete="off"></label>
      <label>Password (or app password)<input id="smtpPass" type="password" placeholder="••••••••" autocomplete="new-password"></label>
      <label>From address (optional)<input id="smtpFrom" placeholder="VPS Panel &lt;you@gmail.com&gt;"></label>
      <label class="check" style="align-self:end"><input id="smtpSsl" type="checkbox"> Use SSL (port 465)</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn green" type="submit">Save email settings</button>
        <button class="btn" type="button" id="smtpTest">Send test email to myself</button>
      </div>
    </form>`, 'Email settings (for automatic invites)') : '');

  // Show/hide custom permissions panel
  const roleEl = $('#uRole');
  const permsEl = $('#uPerms');
  if (roleEl) roleEl.addEventListener('change', () => permsEl.classList.toggle('hidden', roleEl.value !== 'custom'));

  const f = $('#uForm');
  if (f) f.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const who = $('#uName').value.trim().toLowerCase();
      const role = $('#uRole').value;
      const email = $('#uEmail').value.trim();
      const permissions = {};
      if (role === 'custom') $$('[name=perm]:checked', f).forEach((cb) => { permissions[cb.value] = true; });
      const r = await api('/users/invite', { user: who, role, email, permissions });
      if (r.emailSent) { toast(`Invite emailed to ${email}`); renderUsers(el); }
      else {
        const warn = (r.emailSent === false && email) ? `<p class="small" style="color:var(--warn);margin-top:12px">⚠️ Could not send email — check your Email settings below, or share this link manually.</p>` : '';
        await ask('Invite link ready', inviteBox(r, who, warn), 'Done');
        renderUsers(el);
      }
    });
  });

  $$('[data-ureset]', el).forEach((b) => b.addEventListener('click', async () => {
    const who = b.dataset.ureset;
    const v = await ask(`Reset ${who}'s login?`, `<p>Use this if ${esc(who)} forgot the password or lost the phone. Their old password and code <b>stop working right away</b>, and you get a new invite link to send them.</p>`, 'Reset login');
    if (!v) return;
    busy(b, async () => {
      const r = await api('/users/reset', { user: who });
      if (r.emailSent) { toast(`New invite emailed to ${who}`); renderUsers(el); }
      else { await ask('New invite link', inviteBox(r, who), 'Done'); renderUsers(el); }
    });
  }));
  $$('[data-uresend]', el).forEach((b) => b.addEventListener('click', async () => {
    const who = b.dataset.uresend;
    busy(b, async () => {
      const r = await api('/users/reset', { user: who });
      if (r.emailSent) { toast(`Invite re-sent to ${who}`); renderUsers(el); }
      else { await ask('Invite link (resent)', inviteBox(r, who), 'Done'); renderUsers(el); }
    });
  }));
  $$('[data-udel]', el).forEach((b) => b.addEventListener('click', async () => {
    const who = b.dataset.udel;
    const v = await ask(`Remove ${who}?`, `<p>${esc(who)} is signed out and can't sign in any more. Nothing they made (websites, files) is deleted.</p>`, 'Remove');
    if (!v) return;
    busy(b, async () => { await api('/users/delete', { user: who }); toast(`${who} removed`); renderUsers(el); });
  }));
  $('#pwForm').addEventListener('submit', (e) => {
    e.preventDefault();
    busy(e.submitter, async () => {
      await api('/me/password', { current: $('#pwCur').value, password: $('#pwNew').value, code: $('#pwCode').value.replace(/\s/g, '') });
      $('#pwCur').value = ''; $('#pwNew').value = ''; $('#pwCode').value = '';
      toast('Password changed');
    });
  });

  const smtpF = $('#smtpForm');
  if (smtpF) {
    api('/smtp').then(s => {
      if (!$('#smtpHost')) return;
      $('#smtpHost').value = s.host || ''; $('#smtpPort').value = s.port || 587;
      $('#smtpUser').value = s.user || ''; $('#smtpFrom').value = s.from || '';
      $('#smtpSsl').checked = !!s.secure;
      if (s.hasPass) $('#smtpPass').placeholder = '•••••••• (saved)';
    }).catch(() => {});
    smtpF.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(e.submitter, async () => {
        await api('/smtp', { host: $('#smtpHost').value.trim(), port: Number($('#smtpPort').value) || 587, secure: $('#smtpSsl').checked, user: $('#smtpUser').value.trim(), pass: $('#smtpPass').value, from: $('#smtpFrom').value.trim() });
        toast('Email settings saved'); $('#smtpPass').value = ''; renderUsers(el);
      });
    });
    $('#smtpTest').addEventListener('click', async () => {
      busy($('#smtpTest'), async () => {
        await api('/smtp/test', { to: $('#smtpUser').value.trim() });
        toast('Test email sent — check your inbox!');
      });
    });
  }
}

async function renderActivity(el) {
  const { items } = await api('/activity');
  el.innerHTML = box(items.length ? `<table class="list-table"><tr><th>When</th><th>Who</th><th>What</th></tr>${items.map((a) => `<tr>
      <td class="small" title="${esc(new Date(a.t).toLocaleString())}">${esc(ago(a.t))}</td>
      <td><b>${esc(a.user)}</b></td>
      <td class="wrap">${esc(a.action)}${a.detail ? `<div class="small muted mono">${esc(a.detail)}</div>` : ''}</td></tr>`).join('')}</table>`
    : '<p class="muted">Nothing recorded yet. Changes made in the panel will show up here.</p>', 'Recent activity');
}

// ------------------------------------------------------------------ services
async function renderServices(el) {
  const { services } = await api('/services');
  el.innerHTML = `<div class="svc-grid">${services.map((s) => `<div class="svc">
      <div class="name">${esc(s.label)}</div>
      <div>${s.status === 'active' ? '<span class="tag ok">● Running</span>' : `<span class="tag warn">● ${esc(s.status)}</span>`}</div>
      <button class="btn" data-restart="${esc(s.id)}">${icon('power')}Restart</button>
    </div>`).join('')}</div>
    <p class="small muted" style="margin-top:16px">Restarting takes a few seconds. Your websites may not answer during that time.</p>`;
  $$('[data-restart]', el).forEach((b) => b.addEventListener('click', async () => {
    const s = services.find((x) => x.id === b.dataset.restart);
    const v = await ask(`Restart ${s.label}?`, '<p>Your websites will be unavailable for a few seconds.</p>', 'Restart');
    if (!v) return;
    busy(b, async () => { const r = await api('/services/restart', { id: s.id }); toast(r.status === 'active' ? `${s.label} restarted ✓` : `${s.label}: ${r.status}`, r.status !== 'active'); renderServices(el); });
  }));
}
