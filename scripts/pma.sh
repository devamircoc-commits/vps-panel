#!/usr/bin/env bash
# pma.sh — private phpMyAdmin, reachable ONLY through the panel's SSH tunnel.
#   pma.sh install   (stdin line 1: tunnel secret, line 2: password for the panel_admin DB user)
#   pma.sh status
#   pma.sh remove
# phpMyAdmin listens on 127.0.0.1 only, and Nginx refuses any request without the panel's secret header.
set -Eeuo pipefail
require_root
trap 'echo "@@ERROR A server command failed: $BASH_COMMAND"' ERR
ACTION=${1:-}; shift || true

DIR=/usr/share/vps-panel-pma
TMPD=/var/lib/vps-panel-pma
CONF=/etc/nginx/conf.d/vps-panel-pma.conf
GATE=/etc/nginx/vps-panel-pma-gate.inc
DBUSER=panel_admin

case "$ACTION" in
status)
  if [[ -f $CONF && -f $DIR/index.php ]]; then
    PORT=$(sed -nE 's/^[[:space:]]*listen[[:space:]]+127\.0\.0\.1:([0-9]+).*/\1/p' "$CONF" | head -n1)
    VER=$(cat "$DIR/src/Version.php" "$DIR/libraries/classes/Version.php" 2>/dev/null | sed -nE "s/.*const VERSION = '([^']+)'.*/\1/p" | head -n1 || true)
    [[ -n $VER ]] || VER=$(sed -nE 's/.*"version": *"([^"]+)".*/\1/p' "$DIR/package.json" 2>/dev/null | head -n1 || true)
    echo "@@RESULT {\"installed\":true,\"port\":${PORT:-0},\"version\":\"${VER:-?}\"}"
  else
    echo "@@RESULT {\"installed\":false}"
  fi
  ;;
install)
  IFS= read -r SECRET || true; IFS= read -r DBPASS || true
  [[ $SECRET =~ ^[a-f0-9]{48}$ && $DBPASS =~ ^[A-Za-z0-9]{24,64}$ ]] || die "Missing setup secrets."
  PHP_BIN=$(detect_php); [[ -n $PHP_BIN ]] || die "PHP not found."
  FCGI=$(detect_fastcgi)
  WEB_USER=$(detect_web_user); id "$WEB_USER" >/dev/null 2>&1 || WEB_USER=nginx
  find_db_cli; [[ -n $DB_CLI ]] || die "No database server is installed."
  db_exec "SELECT 1" >/dev/null 2>&1 || die "Could not log in to the database as root."

  step "Finding a free private port"
  PORT=""
  if [[ -f $CONF ]]; then PORT=$(sed -nE 's/^[[:space:]]*listen[[:space:]]+127\.0\.0\.1:([0-9]+).*/\1/p' "$CONF" | head -n1); fi
  if [[ -z $PORT ]]; then
    USED=$(ss -ltnH 2>/dev/null | awk '{print $4}' || true)
    for p in $(seq 8081 8099); do grep -Eq "[:.]$p\$" <<<"$USED" || { PORT=$p; break; }; done
  fi
  [[ -n $PORT ]] || die "No free port between 8081 and 8099."
  info "phpMyAdmin will listen on 127.0.0.1:$PORT (not reachable from the internet)"

  step "Downloading phpMyAdmin"
  VTXT=$(curl -fsSL --max-time 30 https://www.phpmyadmin.net/home_page/version.txt)
  VER=${VTXT%%$'\n'*}; VER=${VER//[[:space:]]/}
  [[ $VER =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Could not find the latest phpMyAdmin version."
  URL="https://files.phpmyadmin.net/phpMyAdmin/$VER/phpMyAdmin-$VER-all-languages.tar.gz"
  W=$(mktemp -d)
  curl -fsSL --max-time 300 -o "$W/pma.tgz" "$URL"
  curl -fsSL --max-time 30 -o "$W/pma.sha256" "$URL.sha256"
  EXP=$(awk '{print $1; exit}' "$W/pma.sha256"); GOT=$(sha256sum "$W/pma.tgz" | awk '{print $1}')
  [[ -n $EXP && $EXP == "$GOT" ]] || { rm -rf "$W"; die "The download's checksum did not match, so it was not installed."; }
  info "phpMyAdmin $VER downloaded and verified"

  step "Installing phpMyAdmin"
  rm -rf "$DIR.new"; mkdir -p "$DIR.new"
  tar -xzf "$W/pma.tgz" -C "$DIR.new" --strip-components=1 --no-same-owner
  rm -rf "$W" "$DIR.new/setup"
  BF=$(genpw 32)
  cat > "$DIR.new/config.inc.php" <<EOF
<?php
// Managed by VPS Panel
\$cfg['blowfish_secret'] = '$BF';
\$i = 1;
\$cfg['Servers'][\$i]['auth_type'] = 'cookie';
\$cfg['Servers'][\$i]['host'] = 'localhost';
\$cfg['Servers'][\$i]['AllowNoPassword'] = false;
\$cfg['Servers'][\$i]['AllowRoot'] = false;
\$cfg['TempDir'] = '$TMPD/tmp';
\$cfg['UploadDir'] = '';
\$cfg['SaveDir'] = '';
\$cfg['VersionCheck'] = false;
\$cfg['SendErrorReports'] = 'never';
\$cfg['LoginCookieValidity'] = 14400;
\$cfg['ExecTimeLimit'] = 600;
// The panel serves phpMyAdmin at <panel address>/pma/ and tells us that address (only it can reach us).
\$base = \$_SERVER['HTTP_X_VPS_PANEL_BASE'] ?? '';
if (preg_match('#^https?://[A-Za-z0-9.:-]+/pma/\$#', \$base)) { \$cfg['PmaAbsoluteUri'] = \$base; }
EOF
  printf 'upload_max_filesize = 512M\npost_max_size = 512M\nmemory_limit = 512M\nmax_execution_time = 600\n' > "$DIR.new/.user.ini"
  chown -R root:root "$DIR.new"
  find "$DIR.new" -type d -exec chmod 755 {} +
  find "$DIR.new" -type f -exec chmod 644 {} +
  chown root:"$WEB_USER" "$DIR.new/config.inc.php"; chmod 640 "$DIR.new/config.inc.php"
  rm -rf "$DIR.old"; [[ -d $DIR ]] && mv "$DIR" "$DIR.old"
  mv "$DIR.new" "$DIR"; rm -rf "$DIR.old"
  mkdir -p "$TMPD/tmp"; chown -R "$WEB_USER": "$TMPD"; chmod 700 "$TMPD" "$TMPD/tmp"
  if selinux_on; then
    chcon -R -t httpd_sys_content_t "$DIR" 2>/dev/null || true
    chcon -R -t httpd_sys_rw_content_t "$TMPD" 2>/dev/null || true
  fi

  step "Creating the database login"
  db_exec "CREATE USER IF NOT EXISTS '$DBUSER'@'localhost' IDENTIFIED BY '$DBPASS'; ALTER USER '$DBUSER'@'localhost' IDENTIFIED BY '$DBPASS'; GRANT ALL PRIVILEGES ON *.* TO '$DBUSER'@'localhost' WITH GRANT OPTION; FLUSH PRIVILEGES;"

  step "Setting up the private web server"
  BAKC=""; BAKG=""
  [[ -f $CONF ]] && { BAKC=$(mktemp); cp -a "$CONF" "$BAKC"; }
  [[ -f $GATE ]] && { BAKG=$(mktemp); cp -a "$GATE" "$BAKG"; }
  umask 077
  printf 'if ($http_x_vps_panel != "%s") { return 403; }\n' "$SECRET" > "$GATE"
  umask 022
  chmod 600 "$GATE"
  cat > "$CONF" <<EOF
# Managed by VPS Panel — private phpMyAdmin (only reachable through the panel's SSH tunnel)
server {
    listen 127.0.0.1:$PORT;
    server_name _;
    root $DIR;
    index index.php;
    client_max_body_size 512m;
    access_log off;
    include $GATE;

    location ~ ^/(libraries|templates|vendor|src|sql|setup|config)/ { deny all; }
    location ~ /\\. { deny all; }
    location / { try_files \$uri \$uri/ =404; }
    location ~ \\.php\$ {
        try_files \$uri =404;
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME \$document_root\$fastcgi_script_name;
        fastcgi_pass $FCGI;
        fastcgi_read_timeout 600;
    }
}
EOF
  if ! nginx -t >/dev/null 2>&1; then
    nginx -t 2>&1 | sed 's/^/    /' || true
    if [[ -n $BAKC ]]; then cp -a "$BAKC" "$CONF"; else rm -f "$CONF"; fi
    if [[ -n $BAKG ]]; then cp -a "$BAKG" "$GATE"; else rm -f "$GATE"; fi
    die "Nginx rejected the phpMyAdmin config, so it was undone."
  fi
  rm -f "$BAKC" "$BAKG"
  systemctl reload nginx
  systemctl reload "$(detect_fpm_service)" 2>/dev/null || true
  echo "@@RESULT {\"installed\":true,\"port\":$PORT,\"version\":\"$VER\",\"user\":\"$DBUSER\"}"
  ;;
remove)
  step "Removing phpMyAdmin"
  rm -f "$CONF" "$GATE"
  nginx -t >/dev/null 2>&1 && systemctl reload nginx
  rm -rf "$DIR" "$TMPD"
  find_db_cli
  [[ -n $DB_CLI ]] && db_exec "DROP USER IF EXISTS '$DBUSER'@'localhost'; FLUSH PRIVILEGES;" || true
  echo "@@RESULT {\"installed\":false}"
  ;;
*) die "Unknown action" ;;
esac
