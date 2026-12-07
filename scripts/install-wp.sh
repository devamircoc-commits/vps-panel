#!/usr/bin/env bash
# install-wp.sh — create a WordPress site on its own (sub)domain.
# Nginx + PHP-FPM + MariaDB/MySQL on RHEL-family servers (AlmaLinux / Rocky).
# Everything this run creates is rolled back automatically if a step fails.
set -Eeuo pipefail

DOMAIN=""; ADMIN_USER=""; ADMIN_EMAIL=""; TITLE=""; UPLOAD_MB=256; WANT_SSL=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)      DOMAIN="${2:-}"; shift 2 ;;
    --admin-user)  ADMIN_USER="${2:-}"; shift 2 ;;
    --admin-email) ADMIN_EMAIL="${2:-}"; shift 2 ;;
    --title)       TITLE="${2:-}"; shift 2 ;;
    --upload-mb)   UPLOAD_MB="${2:-}"; shift 2 ;;
    --no-ssl)      WANT_SSL=0; shift ;;
    --db-root-password-stdin) IFS= read -r DB_ROOT_PASSWORD || true; shift ;;
    *) die "Unknown option: $1" ;;
  esac
done

require_root
DOMAIN=${DOMAIN,,}
valid_domain "$DOMAIN" || die "Invalid domain: '$DOMAIN'"
[[ $ADMIN_USER =~ ^[A-Za-z0-9_.@-]{3,60}$ ]] || die "Admin username must be 3–60 letters, digits or _ . @ -"
[[ $ADMIN_EMAIL =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || die "Invalid admin email"
if ! [[ $UPLOAD_MB =~ ^[0-9]{1,5}$ ]] || (( UPLOAD_MB < 2 || UPLOAD_MB > 10240 )); then die "Upload limit must be 2–10240 MB"; fi
TITLE=${TITLE:-$DOMAIN}

SITE_ROOT="/var/www/$DOMAIN"
NGINX_CONF="/etc/nginx/conf.d/$DOMAIN.conf"
DB_NAME=""; DB_USER=""
CREATED_DB=0; CREATED_ROOT=0; CREATED_CONF=0; DONE=0

cleanup() {
  local rc=$?
  (( DONE )) && return 0
  set +e
  warn "Install did not finish (exit $rc). Rolling back what this run created…"
  if (( CREATED_CONF )); then rm -f "$NGINX_CONF"; nginx -t >/dev/null 2>&1 && systemctl reload nginx; info "Removed $NGINX_CONF"; fi
  if (( CREATED_ROOT )); then rm -rf -- "$SITE_ROOT"; info "Removed $SITE_ROOT"; fi
  if (( CREATED_DB )); then
    db_exec "DROP DATABASE IF EXISTS \`$DB_NAME\`; DROP USER IF EXISTS '$DB_USER'@'localhost';" >/dev/null 2>&1
    info "Dropped database $DB_NAME"
  fi
  echo "@@FAILED"
}
trap cleanup EXIT
trap 'warn "Command failed (line $LINENO): $BASH_COMMAND"' ERR

# ---------------------------------------------------------------------------
step "Checking the server"
command -v nginx >/dev/null || die "Nginx is not installed on this server."
systemctl is-active --quiet nginx || warn "Nginx is not running."
[[ -e $NGINX_CONF ]] && die "$NGINX_CONF already exists. Pick another domain or remove that site first."
if [[ -d $SITE_ROOT && -n "$(ls -A "$SITE_ROOT" 2>/dev/null)" ]]; then die "$SITE_ROOT already exists and is not empty."; fi
DOMAIN_RE=${DOMAIN//./\\.}
if nginx_dump | grep -Eq "^[[:space:]]*server_name([[:space:]]+[^;]*)?[[:space:]]$DOMAIN_RE([[:space:];]|$)"; then
  die "Another Nginx site already uses server_name $DOMAIN."
fi
FCGI=$(detect_fastcgi)
WEB_USER=$(detect_web_user)
id "$WEB_USER" >/dev/null 2>&1 || WEB_USER=nginx
info "PHP handler: $FCGI   ·   file owner: $WEB_USER"

# ---------------------------------------------------------------------------
step "Checking PHP"
PHP_BIN=$(detect_php)
[[ -n $PHP_BIN ]] || die "PHP command-line binary not found."
PKG_PREFIX=$(php_pkg_prefix "$PHP_BIN")
info "PHP $("$PHP_BIN" -r 'echo PHP_VERSION;') at $PHP_BIN"
declare -A EXT_PKG=([mysqli]=php-mysqlnd [gd]=php-gd [dom]=php-xml [mbstring]=php-mbstring [intl]=php-intl [zip]=php-pecl-zip [curl]=php-common)
MODS=$("$PHP_BIN" -m 2>/dev/null | tr '[:upper:]' '[:lower:]' || true)
MISSING=()
for e in mysqli gd dom mbstring intl zip curl; do
  grep -qx "$e" <<<"$MODS" || MISSING+=("${PKG_PREFIX}${EXT_PKG[$e]}")
done
if (( ${#MISSING[@]} )); then
  PKGS=$(printf '%s\n' "${MISSING[@]}" | sort -u | xargs)
  info "Installing missing PHP extensions: $PKGS"
  # shellcheck disable=SC2086
  dnf -y -q install $PKGS || warn "Some PHP packages could not be installed: $PKGS"
  systemctl restart "$(detect_fpm_service)" || warn "Could not restart PHP-FPM."
  "$PHP_BIN" -m 2>/dev/null | grep -qix mysqli || die "PHP mysqli extension is missing and could not be installed."
fi

# ---------------------------------------------------------------------------
step "Preparing the database"
find_db_cli
if [[ -z $DB_CLI ]]; then
  info "No MySQL/MariaDB found — installing MariaDB…"
  dnf -y -q install mariadb-server
  systemctl enable --now mariadb
  find_db_cli
fi
db_exec "SELECT 1" >/dev/null 2>&1 || die "Could not log in to the database as root. Enter the database root password under 'Advanced' and try again."
SLUG=$(tr -c 'a-z0-9\n' '_' <<<"$DOMAIN" | cut -c1-20)
DB_NAME="wp_${SLUG}_$(randhex 3)"
DB_USER="$DB_NAME"
DB_PASS=$(genpw 28)
db_exec "CREATE DATABASE \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
CREATED_DB=1
db_exec "CREATE USER '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASS'; GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost'; FLUSH PRIVILEGES;"
info "Database $DB_NAME and user created"

# ---------------------------------------------------------------------------
step "Installing wp-cli"
WP_CLI=/usr/local/bin/wp
if [[ ! -x $WP_CLI ]]; then
  curl -fsSL https://raw.githubusercontent.com/wp-cli/builds/gh-pages/phar/wp-cli.phar -o "$WP_CLI.tmp"
  chmod +x "$WP_CLI.tmp"; mv "$WP_CLI.tmp" "$WP_CLI"
  info "wp-cli installed"
else
  info "wp-cli already present"
fi
wp() { "$PHP_BIN" -d memory_limit=512M "$WP_CLI" --allow-root --path="$SITE_ROOT" "$@"; }

# ---------------------------------------------------------------------------
step "Downloading and configuring WordPress"
mkdir -p "$SITE_ROOT"; CREATED_ROOT=1
wp core download --locale=en_US --quiet
wp config create --dbname="$DB_NAME" --dbuser="$DB_USER" --dbpass="$DB_PASS" --dbhost=localhost --dbcharset=utf8mb4 --quiet
wp config set FS_METHOD direct --quiet
wp config set WP_MEMORY_LIMIT 256M --quiet
ADMIN_PASS=$(genpw 20)
wp core install --url="http://$DOMAIN" --title="$TITLE" --admin_user="$ADMIN_USER" \
  --admin_email="$ADMIN_EMAIL" --admin_password="$ADMIN_PASS" --skip-email
wp rewrite structure '/%postname%/' --quiet || true
cat > "$SITE_ROOT/.user.ini" <<EOF
upload_max_filesize = ${UPLOAD_MB}M
post_max_size = ${UPLOAD_MB}M
memory_limit = 256M
max_execution_time = 300
EOF

step "Setting file ownership and permissions"
chown -R "$WEB_USER": "$SITE_ROOT"
find "$SITE_ROOT" -type d -exec chmod 755 {} +
find "$SITE_ROOT" -type f -exec chmod 644 {} +
chmod 640 "$SITE_ROOT/wp-config.php"
if selinux_on; then
  info "SELinux is on — labelling files and allowing WordPress network access"
  command -v semanage >/dev/null || dnf -y -q install policycoreutils-python-utils || true
  if command -v semanage >/dev/null; then
    semanage fcontext -a -t httpd_sys_rw_content_t "$SITE_ROOT(/.*)?" 2>/dev/null \
      || semanage fcontext -m -t httpd_sys_rw_content_t "$SITE_ROOT(/.*)?" || true
  else
    chcon -R -t httpd_sys_rw_content_t "$SITE_ROOT" || true
  fi
  restorecon -R "$SITE_ROOT" || true
  setsebool -P httpd_can_network_connect on || true
  setsebool -P httpd_can_network_connect_db on || true
  setsebool -P httpd_can_sendmail on || true
fi

# ---------------------------------------------------------------------------
step "Creating the Nginx site"
LISTEN6=""
if nginx_dump | grep -Eq '^[[:space:]]*listen[[:space:]]+\[::\]'; then LISTEN6="    listen [::]:80;"; fi
cat > "$NGINX_CONF" <<'NGINX'
# Managed by VPS Panel
server {
    listen 80;
__LISTEN6__
    server_name __DOMAIN__;
    root __ROOT__;
    index index.php index.html;
    client_max_body_size __UPLOAD__m;

    access_log /var/log/nginx/__DOMAIN__.access.log;
    error_log  /var/log/nginx/__DOMAIN__.error.log;

    location / {
        try_files $uri $uri/ /index.php?$args;
    }

    location ~ \.php$ {
        try_files $uri =404;
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        fastcgi_pass __FCGI__;
        fastcgi_read_timeout 300;
    }

    location = /xmlrpc.php       { deny all; }
    location ~ /\.(?!well-known) { deny all; }
    location ~* /uploads/.*\.php$ { deny all; }

    location ~* \.(css|js|jpe?g|png|gif|ico|svg|webp|avif|woff2?)$ {
        expires 30d;
        access_log off;
        try_files $uri =404;
    }
}
NGINX
CREATED_CONF=1
sed -i -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__ROOT__|$SITE_ROOT|g" -e "s|__UPLOAD__|$UPLOAD_MB|g" \
       -e "s|__FCGI__|$FCGI|g" -e "s|^__LISTEN6__$|$LISTEN6|" "$NGINX_CONF"
nginx -t 2>&1 | sed 's/^/    /' || true
nginx -t >/dev/null 2>&1 || die "Nginx rejected the new config."
systemctl reload nginx
info "Site live on http://$DOMAIN"

if systemctl is-active --quiet firewalld 2>/dev/null; then
  firewall-cmd -q --permanent --add-service=http --add-service=https && firewall-cmd -q --reload || true
fi

# ---------------------------------------------------------------------------
SSL_OK=0
if (( WANT_SSL )); then
  step "Requesting a Let's Encrypt SSL certificate"
  if ensure_certbot && dns_check "$DOMAIN"; then
    if certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$ADMIN_EMAIL" --no-eff-email --redirect; then
      SSL_OK=1
    fi
  fi
  if (( SSL_OK )); then
    wp option update home "https://$DOMAIN" --quiet
    wp option update siteurl "https://$DOMAIN" --quiet
    info "HTTPS enabled"
  else
    warn "SSL was not issued. The site works on http:// for now — use 'Get SSL' on the Sites page once DNS is ready."
  fi
fi

# ---------------------------------------------------------------------------
step "Saving site details"
mkdir -p "$STATE_DIR/sites"; chmod 700 "$STATE_DIR"
cat > "$STATE_DIR/sites/$DOMAIN.env" <<EOF
DOMAIN=$DOMAIN
TYPE=wordpress
SITE_ROOT=$SITE_ROOT
DB_NAME=$DB_NAME
DB_USER=$DB_USER
WEB_USER=$WEB_USER
ADMIN_USER=$ADMIN_USER
CREATED=$(date -u +%Y-%m-%dT%H:%M:%SZ)
EOF
SCHEME=http; (( SSL_OK )) && SCHEME=https
CRED_FILE="$STATE_DIR/sites/$DOMAIN.credentials"
cat > "$CRED_FILE" <<EOF
URL:            $SCHEME://$DOMAIN
Admin:          $SCHEME://$DOMAIN/wp-admin/
Admin user:     $ADMIN_USER
Admin password: $ADMIN_PASS
DB name:        $DB_NAME
DB user:        $DB_USER
DB password:    $DB_PASS
EOF
chmod 600 "$STATE_DIR/sites/$DOMAIN.env" "$CRED_FILE"
info "Credentials saved on the server in $CRED_FILE"

DONE=1
SSL_JSON=false; (( SSL_OK )) && SSL_JSON=true
echo "@@RESULT {\"url\":\"$SCHEME://$DOMAIN\",\"admin_url\":\"$SCHEME://$DOMAIN/wp-admin/\",\"admin_user\":\"$ADMIN_USER\",\"admin_password\":\"$ADMIN_PASS\",\"ssl\":$SSL_JSON,\"site_root\":\"$SITE_ROOT\",\"db_name\":\"$DB_NAME\",\"credentials_file\":\"$CRED_FILE\"}"
