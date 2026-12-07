# common.sh — shared helpers. The panel prepends this to every script it runs on the VPS.
# Output protocol read by the panel:  @@STEP <text>  @@WARN <text>  @@ERROR <text>  @@RESULT <json>

STATE_DIR=/var/lib/vps-panel
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
if [[ ${EUID:-$(id -u)} -eq 0 ]]; then export HOME=/root; fi

step() { echo "@@STEP $*"; }
info() { echo "    $*"; }
warn() { echo "@@WARN $*"; }
die()  { echo "@@ERROR $*"; exit 1; }

require_root() { [[ $EUID -eq 0 ]] || die "This must run as root (or a user with passwordless sudo)."; }

valid_domain() { [[ $1 =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]]; }

# Random alphanumeric string (no SIGPIPE issues under pipefail: every stage reads all input).
genpw()   { head -c 96 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | cut -c1-"${1:-24}"; }
randhex() { head -c "${1:-3}" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

# Full nginx config dump, cached. Capturing first avoids pipefail/SIGPIPE false negatives.
NGINX_DUMP_CACHE=""
nginx_dump() {
  if [[ -z $NGINX_DUMP_CACHE ]]; then NGINX_DUMP_CACHE=$(nginx -T 2>/dev/null || true); fi
  printf '%s\n' "$NGINX_DUMP_CACHE"
}

detect_php() {
  local p
  p=$(command -v php 2>/dev/null || true)
  if [[ -z $p ]]; then
    for p in /opt/remi/php8*/root/usr/bin/php; do [[ -x $p ]] && break; p=""; done
  fi
  echo "$p"
}

# Package prefix for Remi SCL installs (e.g. "php83-"), empty for normal php.
php_pkg_prefix() {
  local p=$1
  if [[ $p == /opt/remi/* ]]; then p=${p#/opt/remi/}; echo "${p%%/*}-"; fi
}

# The user PHP-FPM workers run as — this must own WordPress files.
detect_web_user() {
  local u=""
  u=$(ps -eo user=,comm= 2>/dev/null | awk '$2 ~ /^php-fpm/ && $1 != "root" {print $1}' | sort | uniq -c | sort -rn | awk 'NR==1{print $2}' || true)
  if [[ -z $u ]]; then
    u=$(awk -F= '/^[[:space:]]*user[[:space:]]*=/{gsub(/[[:space:]]/,"",$2); print $2; exit}' /etc/php-fpm.d/www.conf 2>/dev/null || true)
  fi
  echo "${u:-nginx}"
}

# Reuse whatever the existing site's nginx config passes PHP to (socket, upstream or host:port).
detect_fastcgi() {
  local f="" l=""
  f=$(nginx_dump | awk '$1=="fastcgi_pass"{gsub(/;/,"",$2); print $2; exit}' || true)
  if [[ -z $f ]]; then
    l=$(awk -F= '/^[[:space:]]*listen[[:space:]]*=/{gsub(/[[:space:]]/,"",$2); print $2; exit}' /etc/php-fpm.d/www.conf 2>/dev/null || true)
    if [[ -n $l ]]; then
      if [[ $l == /* ]]; then f="unix:$l"; else f="$l"; fi
    fi
  fi
  echo "${f:-unix:/run/php-fpm/www.sock}"
}

detect_fpm_service() {
  local s
  for s in php-fpm php84-php-fpm php83-php-fpm php82-php-fpm php81-php-fpm; do
    if systemctl is-active --quiet "$s" 2>/dev/null; then echo "$s"; return; fi
  done
  echo "php-fpm"
}

# ---- database helpers (uses root via unix socket / ~/.my.cnf, or DB_ROOT_PASSWORD) ----
DB_ROOT_PASSWORD="${DB_ROOT_PASSWORD:-}"
DB_CLI=""
DB_DUMP=""
find_db_cli() {
  DB_CLI=$(command -v mariadb 2>/dev/null || command -v mysql 2>/dev/null || true)
  DB_DUMP=$(command -v mariadb-dump 2>/dev/null || command -v mysqldump 2>/dev/null || true)
}
db_exec() {  # db_exec "SQL" [extra client args]
  local sql=$1; shift
  if [[ -n $DB_ROOT_PASSWORD ]]; then MYSQL_PWD="$DB_ROOT_PASSWORD" "$DB_CLI" -uroot "$@" -e "$sql"
  else "$DB_CLI" -uroot "$@" -e "$sql"; fi
}
db_run() {   # db_run [client args] — reads SQL from stdin
  if [[ -n $DB_ROOT_PASSWORD ]]; then MYSQL_PWD="$DB_ROOT_PASSWORD" "$DB_CLI" -uroot "$@"
  else "$DB_CLI" -uroot "$@"; fi
}
db_dump() {
  if [[ -n $DB_ROOT_PASSWORD ]]; then MYSQL_PWD="$DB_ROOT_PASSWORD" "$DB_DUMP" -uroot --single-transaction "$1"
  else "$DB_DUMP" -uroot --single-transaction "$1"; fi
}

# ---- SSL helpers ----
ensure_certbot() {
  if command -v certbot >/dev/null 2>&1 && rpm -q python3-certbot-nginx >/dev/null 2>&1; then return 0; fi
  info "Installing certbot from EPEL…"
  if ! rpm -q epel-release >/dev/null 2>&1; then
    dnf -y -q install epel-release || { warn "Could not install epel-release."; return 1; }
  fi
  dnf -y -q install certbot python3-certbot-nginx || { warn "Could not install certbot."; return 1; }
  systemctl enable --now certbot-renew.timer >/dev/null 2>&1 || true
}

# Returns 1 only when the name does not resolve at all; warns if it resolves elsewhere.
dns_check() {
  local d=$1 resolved ips ip
  resolved=$(getent ahostsv4 "$d" 2>/dev/null | awk '{print $1}' | sort -u | xargs || true)
  if [[ -z $resolved ]]; then
    warn "$d does not resolve in DNS yet. Add an A record pointing to this server, wait 15–30 min, then use 'Get SSL'."
    return 1
  fi
  ips=" $(hostname -I 2>/dev/null) "
  for ip in $resolved; do [[ $ips == *" $ip "* ]] && { info "DNS OK: $d → $ip"; return 0; }; done
  warn "$d resolves to $resolved, which is not an address on this server ($(hostname -I 2>/dev/null | xargs)). Trying anyway."
  return 0
}

selinux_on() { command -v getenforce >/dev/null 2>&1 && [[ $(getenforce 2>/dev/null) != Disabled ]]; }
