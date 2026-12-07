#!/usr/bin/env bash
# create-site.sh — add a plain website (HTML/PHP files) or a redirect on its own (sub)domain.
#   --type site      empty folder in /var/www/<domain>, serves HTML and PHP
#   --type redirect  sends every visitor to --target URL
set -Eeuo pipefail

DOMAIN=""; TYPE=site; TARGET=""; WANT_SSL=1; EMAIL=""; UPLOAD_MB=256; KEEP_PATH=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --type)   TYPE="${2:-}"; shift 2 ;;
    --target) TARGET="${2:-}"; shift 2 ;;
    --email)  EMAIL="${2:-}"; shift 2 ;;
    --upload-mb) UPLOAD_MB="${2:-}"; shift 2 ;;
    --no-path) KEEP_PATH=0; shift ;;
    --no-ssl) WANT_SSL=0; shift ;;
    *) die "Unknown option: $1" ;;
  esac
done
require_root
DOMAIN=${DOMAIN,,}
valid_domain "$DOMAIN" || die "Invalid domain: '$DOMAIN'"
[[ $TYPE == site || $TYPE == redirect ]] || die "Invalid type"
[[ $EMAIL =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || die "Invalid email"
[[ $UPLOAD_MB =~ ^[0-9]{1,5}$ ]] || die "Invalid upload size"
if [[ $TYPE == redirect ]]; then
  [[ $TARGET =~ ^https?://[A-Za-z0-9._~:/?#@!\&+,=%-]+$ && ${#TARGET} -le 500 ]] || die "The redirect target must be a full address starting with http:// or https://"
fi

SITE_ROOT="/var/www/$DOMAIN"
NGINX_CONF="/etc/nginx/conf.d/$DOMAIN.conf"
CREATED_ROOT=0; CREATED_CONF=0; DONE=0
cleanup() {
  (( DONE )) && return 0
  set +e
  warn "Did not finish — undoing what this run created…"
  if (( CREATED_CONF )); then rm -f "$NGINX_CONF"; nginx -t >/dev/null 2>&1 && systemctl reload nginx; fi
  if (( CREATED_ROOT )); then rm -rf -- "$SITE_ROOT"; fi
  echo "@@FAILED"
}
trap cleanup EXIT

step "Checking the server"
[[ -e $NGINX_CONF ]] && die "$DOMAIN already exists on this server."
DOMAIN_RE=${DOMAIN//./\\.}
nginx_dump | grep -Eq "^[[:space:]]*server_name([[:space:]]+[^;]*)?[[:space:]]$DOMAIN_RE([[:space:];]|$)" && die "Another website already uses $DOMAIN."
LISTEN6=""
nginx_dump | grep -Eq '^[[:space:]]*listen[[:space:]]+\[::\]' && LISTEN6="    listen [::]:80;"
WEB_USER=$(detect_web_user); id "$WEB_USER" >/dev/null 2>&1 || WEB_USER=nginx

if [[ $TYPE == site ]]; then
  [[ -d $SITE_ROOT && -n "$(ls -A "$SITE_ROOT" 2>/dev/null)" ]] && die "$SITE_ROOT already exists and is not empty."
  step "Creating the website folder"
  mkdir -p "$SITE_ROOT"; CREATED_ROOT=1
  cat > "$SITE_ROOT/index.html" <<EOF
<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>$DOMAIN</title>
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f3f5f8;color:#1f2937}div{text-align:center}</style></head>
<body><div><h1>$DOMAIN is ready</h1><p>Upload your files to replace this page.</p></div></body></html>
EOF
  printf 'upload_max_filesize = %sM\npost_max_size = %sM\n' "$UPLOAD_MB" "$UPLOAD_MB" > "$SITE_ROOT/.user.ini"
  chown -R "$WEB_USER": "$SITE_ROOT"; chmod 755 "$SITE_ROOT"; chmod 644 "$SITE_ROOT"/index.html "$SITE_ROOT/.user.ini"
  if selinux_on; then
    command -v semanage >/dev/null && { semanage fcontext -a -t httpd_sys_rw_content_t "$SITE_ROOT(/.*)?" 2>/dev/null || true; }
    restorecon -R "$SITE_ROOT" || true
  fi
  FCGI=$(detect_fastcgi)
  BODY="    root $SITE_ROOT;
    index index.php index.html index.htm;
    client_max_body_size ${UPLOAD_MB}m;

    location / {
        try_files \$uri \$uri/ /index.php?\$args;
    }
    location ~ \\.php\$ {
        try_files \$uri =404;
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME \$document_root\$fastcgi_script_name;
        fastcgi_pass $FCGI;
        fastcgi_read_timeout 300;
    }
    location ~ /\\.(?!well-known) { deny all; }"
else
  step "Setting up the redirect"
  if (( KEEP_PATH )); then RET="return 301 ${TARGET%/}\$request_uri;"; else RET="return 301 $TARGET;"; fi
  BODY="    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { $RET }"
  mkdir -p /var/www/html
fi

step "Putting it online"
{
  echo "# Managed by VPS Panel ($TYPE)"
  echo "server {"
  echo "    listen 80;"
  [[ -n $LISTEN6 ]] && echo "$LISTEN6"
  echo "    server_name $DOMAIN;"
  echo "    access_log /var/log/nginx/$DOMAIN.access.log;"
  echo "    error_log  /var/log/nginx/$DOMAIN.error.log;"
  echo
  echo "$BODY"
  echo "}"
} > "$NGINX_CONF"
CREATED_CONF=1
nginx -t >/dev/null 2>&1 || { nginx -t 2>&1 | sed 's/^/    /'; die "Nginx rejected the new config."; }
systemctl reload nginx

SSL_OK=0
if (( WANT_SSL )); then
  step "Adding the padlock (SSL)"
  if ensure_certbot && dns_check "$DOMAIN"; then
    certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --no-eff-email --redirect && SSL_OK=1
  fi
  (( SSL_OK )) || warn "No padlock yet — the address probably doesn't point to this server yet. Add it later from 'Padlock (SSL)'."
fi

mkdir -p "$STATE_DIR/sites"; chmod 700 "$STATE_DIR"
{
  echo "DOMAIN=$DOMAIN"
  echo "TYPE=$TYPE"
  if [[ $TYPE == site ]]; then echo "SITE_ROOT=$SITE_ROOT"; else echo "SITE_ROOT="; printf 'TARGET=%q\n' "$TARGET"; fi
  echo "WEB_USER=$WEB_USER"
  echo "CREATED=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
} > "$STATE_DIR/sites/$DOMAIN.env"
chmod 600 "$STATE_DIR/sites/$DOMAIN.env"

DONE=1
SCHEME=http; (( SSL_OK )) && SCHEME=https
echo "@@RESULT {\"url\":\"$SCHEME://$DOMAIN\",\"ssl\":$( ((SSL_OK)) && echo true || echo false),\"type\":\"$TYPE\",\"site_root\":\"$( [[ $TYPE == site ]] && echo "$SITE_ROOT")\"}"
