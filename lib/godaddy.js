'use strict';
// GoDaddy DNS API client (https://developer.godaddy.com/doc/endpoint/domains).
const dns = require('dns');

const API = 'https://api.godaddy.com';
const TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV', 'CAA', 'NS'];

class GoDaddy {
  /** @param creds {token} for a Personal Access Token, or {key, secret} for a classic API key */
  constructor(creds) {
    this.token = creds.token || '';
    this.key = creds.key || '';
    this.secret = creds.secret || '';
    this.id = this.token ? 'pat:' + this.token : `key:${this.key}:${this.secret}`;
    this._domains = null; this._domainsAt = 0;
  }

  get authHeader() { return this.token ? `Bearer ${this.token}` : `sso-key ${this.key}:${this.secret}`; }

  async req(method, p, body) {
    let r;
    try {
      r = await fetch(API + p, {
        method,
        headers: { Authorization: this.authHeader, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) { throw new Error(`Could not reach GoDaddy: ${e.message}`); }
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!r.ok) {
      const code = data && data.code;
      let msg = (data && data.message) || `GoDaddy answered ${r.status}`;
      if (r.status === 401 || code === 'UNABLE_TO_AUTHENTICATE') {
        msg = this.token
          ? 'GoDaddy rejected the token. It may be mistyped, expired or revoked. Create a new one and paste it again.'
          : 'GoDaddy rejected the API key or secret. Check that you copied both correctly and that the key is a "Production" key.';
      }
      if (r.status === 403 || code === 'ACCESS_DENIED') {
        msg = `GoDaddy refused this request${code ? ` (${code})` : ''}${data && data.message ? `: ${data.message}` : '.'} `
          + (this.token ? 'Check that the token has the permissions "domains.domain:read" and "domains.dns:update". ' : '')
          + 'Some GoDaddy accounts are not allowed to use the API at all. If so, manage DNS by hand in GoDaddy.';
      }
      if (r.status === 404 && code === 'UNKNOWN_DOMAIN') msg = 'That domain is not in this GoDaddy account.';
      const e = new Error(msg); e.status = r.status; throw e;
    }
    return data;
  }

  async domains(force) {
    if (!force && this._domains && Date.now() - this._domainsAt < 10 * 60 * 1000) return this._domains;
    const list = await this.req('GET', '/v1/domains?statuses=ACTIVE&limit=1000');
    this._domains = (list || []).map((d) => d.domain.toLowerCase()).sort();
    this._domainsAt = Date.now();
    return this._domains;
  }

  /** "shop.trickybytes.com" -> { zone: "trickybytes.com", name: "shop" }, or null if not in this account. */
  async split(fqdn) {
    const zones = await this.domains();
    const zone = zones.filter((z) => fqdn === z || fqdn.endsWith('.' + z)).sort((a, b) => b.length - a.length)[0];
    if (!zone) return null;
    return { zone, name: fqdn === zone ? '@' : fqdn.slice(0, -(zone.length + 1)) };
  }

  records(zone, type, name) {
    const p = `/v1/domains/${encodeURIComponent(zone)}/records${type ? '/' + type : ''}${name ? '/' + encodeURIComponent(name) : ''}`;
    return this.req('GET', p);
  }

  /** Replace all records of this type+name with the given ones. */
  setRecords(zone, type, name, recs) {
    if (!TYPES.includes(type)) throw new Error('Unsupported record type');
    return this.req('PUT', `/v1/domains/${encodeURIComponent(zone)}/records/${type}/${encodeURIComponent(name)}`, recs);
  }

  deleteRecords(zone, type, name) {
    return this.req('DELETE', `/v1/domains/${encodeURIComponent(zone)}/records/${type}/${encodeURIComponent(name)}`);
  }
}

/** Wait until the domain's own nameservers answer with `ip` (what Let's Encrypt checks). */
async function waitForRecord(zone, fqdn, ip, { timeoutMs = 180000, onTick } = {}) {
  const nsNames = await dns.promises.resolveNs(zone).catch(() => []);
  const nsIps = (await Promise.all(nsNames.map((n) => dns.promises.resolve4(n).catch(() => [])))).flat();
  const resolver = new dns.promises.Resolver({ timeout: 4000, tries: 1 });
  if (nsIps.length) resolver.setServers(nsIps);
  const start = Date.now();
  for (;;) {
    const got = await resolver.resolve4(fqdn).catch(() => []);
    if (got.includes(ip)) return true;
    if (Date.now() - start > timeoutMs) return false;
    if (onTick) onTick(Math.round((Date.now() - start) / 1000));
    await new Promise((r) => setTimeout(r, 5000));
  }
}

module.exports = { GoDaddy, waitForRecord, TYPES };
