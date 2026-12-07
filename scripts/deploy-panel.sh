#!/usr/bin/env bash
# deploy-panel.sh — run the panel itself on this server, online at https://<domain>, behind login + 2FA.
#   --domain cpanel.example.com --email you@example.com --stage /root/.vps-panel/stage
# The panel runs as the unprivileged user "vpspanel" on 127.0.0.1:4780; Nginx serves it over HTTPS.
# It manages the server through an SSH key that only works from this machine itself (from="127.0.0.1,::1").
set -Eeuo pipefail
require_root
trap 'echo "@@ERROR A server command failed: $BASH_COMMAND"' ERR

DOMAIN=""; EMAIL=""; STAGE=""; UPDATE=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --email)  EMAIL="${2:-}"; shift 2 ;;
    --stage)  STAGE="${2:-}"; shift 2 ;;
    --update) UPDATE=1; shift ;;
    *) die "Unknown option: $1" ;;
  esac
done
DOMAIN=${DOMAIN,,}
valid_domain "$DOMAIN" || die "Invalid address"
[[ $EMAIL =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || die "Invalid email"
[[ $STAGE == /root/.vps-panel/stage && -f $STAGE/server.js ]] || die "Upload missing"
APP=/opt/vps-panel
if (( UPDATE )); then
  [[ -f $APP/config.json ]] || die "The online panel is not set up yet. Use 'Put my panel online' first."
  [[ ! -f $STAGE/config.json ]] || die "Unexpected login file in an update"
else
  [[ -f $STAGE/config.json ]] || die "Upload missing"
fi
PUSER=vpspanel
CONF=/etc/nginx/conf.d/$DOMAIN.conf
MARK="# Managed by VPS Panel (online panel)"

step "Checking the server"
if [[ -f $CONF ]] && ! grep -qxF "$MARK" "$CONF"; then die "$DOMAIN is already used by another website on this server."; fi
DOMAIN_RE=${DOMAIN//./\\.}
if [[ ! -f $CONF ]] && nginx_dump | grep -Eq "^[[:space:]]*server_name([[:space:]]+[^;]*)?[[:space:]]$DOMAIN_RE([[:space:];]|$)"; then die "Another website already uses $DOMAIN."; fi
if ss -ltnH 2>/dev/null | awk '{print $4}' | grep -Eq '[:.]4780$' && ! systemctl is-active --quiet vps-panel; then die "Port 4780 is already used by another program."; fi

step "Installing Node.js"
if ! command -v node >/dev/null || (( $(node -p 'process.versions.node.split(".")[0]') < 18 )); then
  dnf -y -q install nodejs npm || dnf -y -q module install nodejs:22 || die "Could not install Node.js."
fi
command -v npm >/dev/null || dnf -y -q install npm
info "Node.js $(node -v)"

step "Copying the panel to $APP"
id "$PUSER" >/dev/null 2>&1 || useradd --system --home-dir "$APP" --no-create-home --shell /sbin/nologin "$PUSER"
mkdir -p "$APP/keys" "$APP/tmp"
if [[ -f $STAGE/sync.json ]]; then
  # Update: keep the login (password + 2FA), refresh settings such as phpMyAdmin, GoDaddy and defaults.
  node -e 'const fs=require("fs");const [c,s]=process.argv.slice(1);const a=JSON.parse(fs.readFileSync(c));const b=JSON.parse(fs.readFileSync(s));for(const k of ["pma","godaddy","defaults"]){if(b[k]===null)delete a[k];else if(b[k]!==undefined)a[k]=b[k];}fs.writeFileSync(c,JSON.stringify(a,null,2));' "$APP/config.json" "$STAGE/sync.json"
  rm -f "$STAGE/sync.json"
  info "Settings refreshed, login kept"
fi
rm -rf "$APP/lib" "$APP/public" "$APP/scripts"
cp -a "$STAGE/." "$APP/"
rm -rf "$STAGE"

step "Installing the panel's components"
(cd "$APP" && npm ci --omit=dev --no-audit --no-fund --loglevel=error)

step "Giving the panel its own server key"
KEY="$APP/keys/panel_ed25519"
[[ -f $KEY ]] || ssh-keygen -q -t ed25519 -N "" -C "vps-panel-online" -f "$KEY"
PUB=$(cat "$KEY.pub")
mkdir -p /root/.ssh; chmod 700 /root/.ssh; touch /root/.ssh/authorized_keys; chmod 600 /root/.ssh/authorized_keys
grep -qF "$PUB" /root/.ssh/authorized_keys || echo "from=\"127.0.0.1,::1\" $PUB" >> /root/.ssh/authorized_keys
restorecon -R /root/.ssh 2>/dev/null || true
chown -R "$PUSER": "$APP"
chmod 700 "$APP" "$APP/keys" "$APP/tmp"; chmod 600 "$APP/config.json" "$KEY"

step "Starting the panel service"
cat > /etc/systemd/system/vps-panel.service <<EOF
[Unit]
Description=VPS Panel (online)
After=network-online.target sshd.service
Wants=network-online.target

[Service]
User=$PUSER
Group=$PUSER
WorkingDirectory=$APP
Environment=NODE_ENV=production
Environment=PANEL_TMP=$APP/tmp
ExecStart=$(command -v node) $APP/server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable vps-panel >/dev/null 2>&1
systemctl restart vps-panel
OK=0
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null -H "Host: 127.0.0.1:4780" http://127.0.0.1:4780/api/auth/status; then OK=1; break; fi
  sleep 1
done
(( OK )) || { journalctl -u vps-panel -n 30 --no-pager | sed 's/^/    /'; die "The panel service did not start."; }
info "Panel service is running"

step "Putting it online at $DOMAIN"
LISTEN6=""
nginx_dump | grep -Eq '^[[:space:]]*listen[[:space:]]+\[::\]' && LISTEN6="    listen [::]:80;"
if [[ ! -f $CONF ]]; then
  cat > "$CONF" <<EOF
$MARK
server {
    listen 80;
$LISTEN6
    server_name $DOMAIN;
    client_max_body_size 4g;
    access_log /var/log/nginx/$DOMAIN.access.log;
    error_log  /var/log/nginx/$DOMAIN.error.log;

    location / {
        proxy_pass http://127.0.0.1:4780;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_buffering off;
        proxy_request_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
EOF
  nginx -t >/dev/null 2>&1 || { rm -f "$CONF"; die "Nginx rejected the config."; }
  systemctl reload nginx
fi

step "Adding the padlock (SSL)"
SSL_OK=0
grep -q 'ssl_certificate' "$CONF" && SSL_OK=1
if (( ! SSL_OK )) && ensure_certbot && dns_check "$DOMAIN"; then
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --no-eff-email --redirect && SSL_OK=1
fi
(( SSL_OK )) || warn "No padlock yet. The panel refuses to log in without https, so it can't be used until the padlock is added. Use 'Add padlock' for $DOMAIN once DNS points here."

echo "@@RESULT {\"url\":\"https://$DOMAIN\",\"ssl\":$( ((SSL_OK)) && echo true || echo false)}"
