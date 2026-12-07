'use strict';
// One persistent SSH + SFTP session to the VPS.
const { Client } = require('ssh2');
const { StringDecoder } = require('string_decoder');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SCRIPTS_DIR = path.join(__dirname, '..', 'scripts');

function shQuote(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'";
}

function fingerprint(key) {
  return 'SHA256:' + crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
}

function friendly(err) {
  if (err.level === 'client-authentication') return new Error('Login failed: the username, password or key was rejected by the server.');
  if (err.code === 'ECONNREFUSED') return new Error('Connection refused: nothing is listening on that SSH port.');
  if (err.code === 'ETIMEDOUT' || /Timed out/i.test(err.message)) return new Error('Connection timed out: check the server address, port and firewall.');
  if (err.code === 'ENOTFOUND') return new Error('Server address not found.');
  return err;
}

class SshSession {
  constructor() { this._reset(); }

  _reset() {
    this.client = null;
    this.sftp = null;
    this.user = null;
    this.home = null;
    this.sudo = false;
    this.scriptsDirReady = false;
  }

  get connected() { return !!this.client; }

  disconnect() {
    if (this.client) { try { this.client.end(); } catch { /* ignore */ } }
    this._reset();
  }

  /**
   * @param opts {host, port, username, authType: 'password'|'key', password, keyPath, passphrase}
   * @param knownFingerprint host key saved from an earlier connection (trust on first use)
   */
  connect(opts, knownFingerprint) {
    this.disconnect();
    return new Promise((resolve, reject) => {
      const c = new Client();
      let settled = false;
      let seenFp = null;
      let mismatch = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        try { c.end(); } catch { /* ignore */ }
        reject(err);
      };

      const cfg = {
        host: opts.host,
        port: opts.port || 22,
        username: opts.username,
        readyTimeout: 20000,
        keepaliveInterval: 15000,
        keepaliveCountMax: 4,
        hostVerifier: (key) => {
          seenFp = fingerprint(key);
          if (knownFingerprint && knownFingerprint !== seenFp) { mismatch = true; return false; }
          return true;
        },
      };
      if (opts.authType === 'key') {
        try { cfg.privateKey = fs.readFileSync(opts.keyPath); } catch (e) { return reject(new Error(`Can't read the key file: ${e.message}`)); }
        if (opts.passphrase) cfg.passphrase = opts.passphrase;
      } else {
        cfg.password = opts.password;
        cfg.tryKeyboard = true;
      }

      c.on('keyboard-interactive', (_name, _instr, _lang, prompts, finish) => finish(prompts.map(() => opts.password || '')));
      c.on('error', (err) => {
        if (!settled) {
          if (mismatch) {
            const e = new Error(`The server's identity changed (expected ${knownFingerprint}, got ${seenFp}). If you reinstalled the VPS, click "Forget saved host key" and connect again. Otherwise, do not connect.`);
            e.code = 'HOSTKEY';
            return fail(e);
          }
          return fail(friendly(err));
        }
        console.error('[ssh] connection error:', err.message);
      });
      c.on('close', () => { if (this.client === c) this._reset(); });
      c.on('ready', async () => {
        try {
          this.client = c;
          this.sftp = await new Promise((res, rej) => c.sftp((e, s) => (e ? rej(e) : res(s))));
          const r = await this.exec('id -un; id -u; printf "%s" "$HOME"');
          const [user, uid, home] = r.out.split('\n');
          this.user = user.trim();
          this.home = (home || '').trim() || (uid.trim() === '0' ? '/root' : `/home/${this.user}`);
          if (uid.trim() !== '0') {
            const s = await this.exec('sudo -n true');
            if (s.code !== 0) throw new Error(`User "${this.user}" is not root and has no passwordless sudo. Log in as root.`);
            this.sudo = true;
          }
          settled = true;
          resolve({ fingerprint: seenFp, user: this.user, sudo: this.sudo });
        } catch (e) {
          this._reset();
          fail(e);
        }
      });
      c.connect(cfg);
    });
  }

  /** Wrap a shell command so it runs as root. */
  asRoot(cmd) {
    return this.sudo ? `sudo -n bash -c ${shQuote(cmd)}` : cmd;
  }

  exec(cmd, opts = {}) {
    if (!this.client) return Promise.reject(new Error('Not connected to the server.'));
    return new Promise((resolve, reject) => {
      this.client.exec(cmd, (err, stream) => {
        if (err) return reject(err);
        const d1 = new StringDecoder('utf8');
        const d2 = new StringDecoder('utf8');
        let out = '';
        let errOut = '';
        stream.on('data', (d) => { const s = d1.write(d); if (out.length < 4e6) out += s; if (opts.onData) opts.onData(s); });
        stream.stderr.on('data', (d) => { const s = d2.write(d); if (errOut.length < 1e6) errOut += s; if (opts.onData) opts.onData(s); });
        stream.on('close', (code) => resolve({ code: typeof code === 'number' ? code : -1, out, err: errOut }));
        if (opts.stdin != null) stream.write(opts.stdin);
        stream.end();
      });
    });
  }

  /** Upload scripts/<name> (with common.sh prepended) and run it as root. */
  async runScript(name, args = [], opts = {}) {
    const common = fs.readFileSync(path.join(SCRIPTS_DIR, 'common.sh'), 'utf8');
    const body = fs.readFileSync(path.join(SCRIPTS_DIR, name), 'utf8');
    const content = ('#!/usr/bin/env bash\n' + common + '\n' + body).replace(/\r\n/g, '\n');
    const base = `${this.home}/.vps-panel`;
    if (!this.scriptsDirReady) {
      await this.exec(`mkdir -p ${shQuote(base + '/bin')} && chmod 700 ${shQuote(base)}`);
      this.scriptsDirReady = true;
    }
    const remote = `${base}/bin/${name}`;
    await this.writeFile(remote, content, 0o700);
    const cmd = `${this.sudo ? 'sudo -n ' : ''}bash ${shQuote(remote)} ${args.map(shQuote).join(' ')}`;
    return this.exec(cmd, opts);
  }

  // ---- SFTP helpers ----
  _sftp() {
    if (!this.sftp) throw new Error('Not connected to the server.');
    return this.sftp;
  }
  readdir(p) { return new Promise((res, rej) => this._sftp().readdir(p, (e, l) => (e ? rej(e) : res(l)))); }
  stat(p) { return new Promise((res, rej) => this._sftp().stat(p, (e, s) => (e ? rej(e) : res(s)))); }
  rename(a, b) { return new Promise((res, rej) => this._sftp().rename(a, b, (e) => (e ? rej(e) : res()))); }
  fastPut(local, remote) { return new Promise((res, rej) => this._sftp().fastPut(local, remote, { concurrency: 32 }, (e) => (e ? rej(e) : res()))); }
  writeFile(p, data, mode) { return new Promise((res, rej) => this._sftp().writeFile(p, data, { mode }, (e) => (e ? rej(e) : res()))); }
  createReadStream(p) { return this._sftp().createReadStream(p); }
}

module.exports = { SshSession, shQuote };
