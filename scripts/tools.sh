#!/usr/bin/env bash
# tools.sh — small server actions used by the panel.   Usage: tools.sh <action> [args…]
# Prints  @@ROW a|b|c  lines and/or one  @@RESULT {json}  line.  Errors: @@ERROR <msg>, exit 1.
set -Eeuo pipefail
require_root
ACTION="${1:-}"; shift || true
trap 'echo "@@ERROR A server command failed: $BASH_COMMAND"' ERR

row() { local IFS='|'; echo "@@ROW $*"; }
jstr() { local s=${1-}; s=${s//\\/\\\\}; s=${s//\"/\\\"}; s=${s//$'\n'/\\n}; s=${s//$'\r'/}; s=${s//$'\t'/ }; printf '"%s"' "$s"; }
valid_root() { [[ $1 =~ ^/var/www/[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$ && $1 != *..* && -d $1 ]]; }
need_db() { find_db_cli; [[ -n $DB_CLI ]] || die "No database server (MariaDB/MySQL) is installed."; db_exec "SELECT 1" >/dev/null 2>&1 || die "Could not log in to the database as root."; }
valid_dbname() { [[ $1 =~ ^[A-Za-z0-9_]{1,64}$ ]] && [[ ! " information_schema mysql performance_schema sys " == *" $1 "* ]]; }
need_wp() {
  valid_root "$1" || die "Invalid site folder."
  [[ -f $1/wp-config.php ]] || die "There is no WordPress in $1."
  PHP_BIN=$(detect_php); [[ -n $PHP_BIN ]] || die "PHP not found."
  if [[ ! -x /usr/local/bin/wp ]]; then
    curl -fsSL https://raw.githubusercontent.com/wp-cli/builds/gh-pages/phar/wp-cli.phar -o /usr/local/bin/wp.tmp && chmod +x /usr/local/bin/wp.tmp && mv /usr/local/bin/wp.tmp /usr/local/bin/wp
  fi
  WPROOT=$1
}
wp() { "$PHP_BIN" -d memory_limit=512M /usr/local/bin/wp --allow-root --path="$WPROOT" --skip-plugins --skip-themes "$@"; }
wpfull() { "$PHP_BIN" -d memory_limit=512M /usr/local/bin/wp --allow-root --path="$WPROOT" "$@"; }
owner_fix() { local o; o=$(stat -c %U "$1"); [[ $o != root ]] && chown -R "$o": "$1"; true; }
BLOCKLIST=/etc/nginx/conf.d/00-vps-panel-blocklist.conf
valid_ip() { [[ $1 =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}(/([0-9]|[12][0-9]|3[0-2]))?$ || $1 =~ ^[0-9a-fA-F:]{2,39}(/[0-9]{1,3})?$ ]]; }
nginx_apply() {  # nginx_apply <file> <backup>: test config, reload, or restore backup
  if nginx -t >/dev/null 2>&1; then systemctl reload nginx; else
    if [[ -n ${2:-} && -f $2 ]]; then cp -f "$2" "$1"; else rm -f "$1"; fi
    die "Nginx rejected the change, so it was undone."
  fi
}

case "$ACTION" in
# ------------------------------------------------------------------ databases
db-list)
  need_db
  declare -A USERS=()
  while IFS=$'\t' read -r d u; do [[ -n $d ]] && USERS[$d]="${USERS[$d]:+${USERS[$d]},}$u"; done < <(db_exec "SELECT Db, User FROM mysql.db" -N -B 2>/dev/null || true)
  declare -A USEDBY=()
  for cfg in /var/www/*/wp-config.php /var/www/*/*/wp-config.php; do
    [[ -f $cfg ]] || continue
    n=$(grep -oP "define\(\s*['\"]DB_NAME['\"]\s*,\s*['\"]\K[^'\"]+" "$cfg" 2>/dev/null | head -n1 || true)
    [[ -n $n ]] && USEDBY[$n]=$(dirname "$cfg")
  done
  while IFS=$'\t' read -r name size; do
    [[ -n $name ]] || continue
    row "$name" "$size" "${USERS[$name]:-}" "${USEDBY[$name]:-}"
  done < <(db_exec "SELECT s.schema_name, ROUND(COALESCE(SUM(t.data_length+t.index_length),0)/1048576,2) FROM information_schema.schemata s LEFT JOIN information_schema.tables t ON t.table_schema=s.schema_name WHERE s.schema_name NOT IN ('information_schema','mysql','performance_schema','sys') GROUP BY s.schema_name ORDER BY s.schema_name" -N -B)
  ;;
db-create)
  need_db; NAME=${1:-}
  [[ $NAME =~ ^[a-z0-9_]{1,32}$ ]] || die "Database name: 1–32 lowercase letters, numbers or _"
  valid_dbname "$NAME" || die "That name is reserved."
  EXISTS=$(db_exec "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='$NAME'" -N -B)
  [[ $EXISTS == 0 ]] || die "A database called $NAME already exists."
  PASS=$(genpw 24)
  db_exec "CREATE DATABASE \`$NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE USER IF NOT EXISTS '$NAME'@'localhost' IDENTIFIED BY '$PASS'; ALTER USER '$NAME'@'localhost' IDENTIFIED BY '$PASS'; GRANT ALL PRIVILEGES ON \`$NAME\`.* TO '$NAME'@'localhost'; FLUSH PRIVILEGES;"
  echo "@@RESULT {\"db\":\"$NAME\",\"user\":\"$NAME\",\"password\":\"$PASS\",\"host\":\"localhost\"}"
  ;;
db-delete)
  need_db; NAME=${1:-}
  valid_dbname "$NAME" || die "Invalid database name."
  for cfg in /var/www/*/wp-config.php /var/www/*/*/wp-config.php; do
    [[ -f $cfg ]] || continue
    if grep -qP "define\(\s*['\"]DB_NAME['\"]\s*,\s*['\"]$NAME['\"]" "$cfg"; then die "This database is used by the website in $(dirname "$cfg"). Delete that website instead."; fi
  done
  db_exec "DROP DATABASE IF EXISTS \`$NAME\`; DROP USER IF EXISTS '$NAME'@'localhost'; FLUSH PRIVILEGES;"
  echo "@@RESULT {\"deleted\":\"$NAME\"}"
  ;;
db-password)
  need_db; U=${1:-}
  [[ $U =~ ^[A-Za-z0-9_]{1,80}$ && $U != root && $U != mysql && $U != mariadb.sys ]] || die "Invalid database user."
  EXISTS=$(db_exec "SELECT COUNT(*) FROM mysql.user WHERE User='$U' AND Host='localhost'" -N -B)
  [[ $EXISTS != 0 ]] || die "No database user called $U."
  PASS=$(genpw 24)
  db_exec "ALTER USER '$U'@'localhost' IDENTIFIED BY '$PASS'; FLUSH PRIVILEGES;"
  UPDATED=""
  for cfg in /var/www/*/wp-config.php /var/www/*/*/wp-config.php; do
    [[ -f $cfg ]] || continue
    if grep -qP "define\(\s*['\"]DB_USER['\"]\s*,\s*['\"]$U['\"]" "$cfg"; then
      need_wp "$(dirname "$cfg")"; wp config set DB_PASSWORD "$PASS" --quiet; UPDATED="$(dirname "$cfg")"
    fi
  done
  echo "@@RESULT {\"user\":\"$U\",\"password\":\"$PASS\",\"updated_site\":$(jstr "$UPDATED")}"
  ;;
db-export)
  need_db; NAME=${1:-}
  valid_dbname "$NAME" || die "Invalid database name."
  [[ -n $DB_DUMP ]] || die "mysqldump is not installed."
  mkdir -p "$STATE_DIR/exports"; chmod 700 "$STATE_DIR" "$STATE_DIR/exports"
  find "$STATE_DIR/exports" -type f -mmin +60 -delete 2>/dev/null || true
  OUT="$STATE_DIR/exports/$NAME-$(date +%Y%m%d-%H%M%S).sql.gz"
  db_dump "$NAME" | gzip > "$OUT"
  echo "@@RESULT {\"file\":\"$OUT\"}"
  ;;
db-import)
  need_db; NAME=${1:-}; FILE=${2:-}
  valid_dbname "$NAME" || die "Invalid database name."
  [[ $FILE =~ ^/var/www/.+\.(sql|sql\.gz)$ && $FILE != *..* && -f $FILE ]] || die "Pick a .sql or .sql.gz file inside /var/www."
  if [[ $FILE == *.gz ]]; then gzip -dc -- "$FILE" | db_run "$NAME"; else db_run "$NAME" < "$FILE"; fi
  echo "@@RESULT {\"imported\":$(jstr "$FILE"),\"db\":\"$NAME\"}"
  ;;

# ------------------------------------------------------------------ WordPress
wp-info)
  need_wp "${1:-}"
  VER=$(wp core version 2>/dev/null || echo "?")
  CORE=$(wp core check-update --format=json 2>/dev/null || true); [[ $CORE == \[* ]] || CORE='[]'
  PLUG=$(wpfull plugin list --fields=name,title,status,version,update_version --format=json 2>/dev/null || echo '[]')
  THEM=$(wpfull theme list --fields=name,title,status,version,update_version --format=json 2>/dev/null || echo '[]')
  ADM=$(wp user list --role=administrator --fields=user_login,user_email --format=json 2>/dev/null || echo '[]')
  URL=$(wp option get siteurl 2>/dev/null || echo "")
  echo "@@RESULT {\"version\":$(jstr "$VER"),\"siteurl\":$(jstr "$URL"),\"core_updates\":$CORE,\"plugins\":$PLUG,\"themes\":$THEM,\"admins\":$ADM}"
  ;;
wp-update)
  need_wp "${1:-}"
  step "Updating WordPress"; wpfull core update || warn "Core update failed"
  wpfull core update-db --quiet || true
  step "Updating plugins"; wpfull plugin update --all || warn "Some plugins failed to update"
  step "Updating themes"; wpfull theme update --all || warn "Some themes failed to update"
  step "Updating translations"; wpfull language core update --quiet 2>/dev/null || true; wpfull language plugin update --all --quiet 2>/dev/null || true
  step "Fixing file ownership"; owner_fix "$WPROOT"
  echo "@@RESULT {\"version\":$(jstr "$(wp core version 2>/dev/null)")}"
  ;;
wp-reset-password)
  need_wp "${1:-}"; U=${2:-}
  [[ $U =~ ^[A-Za-z0-9_.@-]{1,60}$ ]] || die "Invalid username."
  wp user get "$U" --field=ID >/dev/null 2>&1 || die "No WordPress user called $U."
  PASS=$(genpw 18)
  wp user update "$U" --user_pass="$PASS" --skip-email --quiet
  echo "@@RESULT {\"user\":$(jstr "$U"),\"password\":\"$PASS\"}"
  ;;
wp-plugin)
  need_wp "${1:-}"; P=${2:-}; A=${3:-}
  [[ $P =~ ^[A-Za-z0-9_.-]{1,100}$ ]] || die "Invalid plugin."
  [[ $A == activate || $A == deactivate ]] || die "Invalid action."
  wpfull plugin "$A" "$P"
  echo "@@RESULT {\"plugin\":$(jstr "$P"),\"action\":\"$A\"}"
  ;;

# ------------------------------------------------------------------ PHP settings (.user.ini + nginx upload size)
php-get)
  R=${1:-}; valid_root "$R" || die "Invalid site folder."
  PHP_BIN=$(detect_php)
  get() { local v=""; [[ -f $R/.user.ini ]] && v=$(awk -F= -v k="$1" '{gsub(/[ \t]/,"",$1)} $1==k {gsub(/^[ \t]+|[ \t]+$/,"",$2); print $2}' "$R/.user.ini" | tail -n1); [[ -z $v && -n $PHP_BIN ]] && v=$("$PHP_BIN" -r "echo ini_get('$1');" 2>/dev/null); echo "$v"; }
  echo "@@RESULT {\"upload_max_filesize\":$(jstr "$(get upload_max_filesize)"),\"post_max_size\":$(jstr "$(get post_max_size)"),\"memory_limit\":$(jstr "$(get memory_limit)"),\"max_execution_time\":$(jstr "$(get max_execution_time)"),\"max_input_vars\":$(jstr "$(get max_input_vars)"),\"php_version\":$(jstr "$("$PHP_BIN" -r 'echo PHP_VERSION;' 2>/dev/null)")}"
  ;;
php-set)
  R=${1:-}; CONF=${2:-}; UP=${3:-}; MEM=${4:-}; EXE=${5:-}; VARS=${6:-}
  valid_root "$R" || die "Invalid site folder."
  [[ $UP =~ ^[0-9]{1,5}$ && $MEM =~ ^[0-9]{2,5}$ && $EXE =~ ^[0-9]{1,5}$ && $VARS =~ ^[0-9]{3,6}$ ]] || die "Please use whole numbers."
  (( UP >= 2 && UP <= 10240 && MEM >= 64 && MEM <= 8192 )) || die "Values out of range."
  INI="$R/.user.ini"; touch "$INI"
  for kv in "upload_max_filesize=${UP}M" "post_max_size=${UP}M" "memory_limit=${MEM}M" "max_execution_time=$EXE" "max_input_vars=$VARS"; do
    k=${kv%%=*}; v=${kv#*=}
    if grep -qE "^[[:space:]]*$k[[:space:]]*=" "$INI"; then sed -i -E "s|^[[:space:]]*$k[[:space:]]*=.*|$k = $v|" "$INI"; else echo "$k = $v" >> "$INI"; fi
  done
  chown --reference="$R" "$INI"; chmod 644 "$INI"
  if [[ -n $CONF ]]; then
    [[ $CONF =~ ^/etc/nginx/conf\.d/[A-Za-z0-9._-]+\.conf$ && -f $CONF ]] || die "Invalid Nginx config file."
    BAK=$(mktemp); cp -f "$CONF" "$BAK"
    if grep -q 'client_max_body_size' "$CONF"; then sed -i -E "s/client_max_body_size[^;]*;/client_max_body_size ${UP}m;/g" "$CONF"
    else sed -i -E "/^[[:space:]]*server_name[[:space:]]/a\    client_max_body_size ${UP}m;" "$CONF"; fi
    nginx_apply "$CONF" "$BAK"; rm -f "$BAK"
  fi
  systemctl reload "$(detect_fpm_service)" 2>/dev/null || true
  echo "@@RESULT {\"ok\":true}"
  ;;

# ------------------------------------------------------------------ IP blocker
block-list)
  [[ -f $BLOCKLIST ]] || exit 0
  sed -nE 's/^[[:space:]]*deny[[:space:]]+([^;]+);[[:space:]]*(#[[:space:]]*(.*))?$/\1|\3/p' "$BLOCKLIST" | while IFS='|' read -r ip note; do row "$ip" "$note"; done
  ;;
block-add)
  IP=${1:-}; NOTE=$(printf '%s' "${2:-}" | tr -cd 'A-Za-z0-9 ._,:-' | cut -c1-80)
  valid_ip "$IP" || die "That is not a valid IP address."
  MYIP=${SSH_CLIENT%% *}
  [[ -n $MYIP && $IP == "$MYIP" ]] && die "That is your own IP address — blocking it would lock you out of your websites."
  touch "$BLOCKLIST"
  grep -qE "^[[:space:]]*deny[[:space:]]+${IP//./\\.};" "$BLOCKLIST" && die "$IP is already blocked."
  BAK=$(mktemp); cp -f "$BLOCKLIST" "$BAK"
  [[ -s $BLOCKLIST ]] || echo "# Managed by VPS Panel — blocked visitors" > "$BLOCKLIST"
  echo "deny $IP; # $(date +%Y-%m-%d) $NOTE" >> "$BLOCKLIST"
  nginx_apply "$BLOCKLIST" "$BAK"; rm -f "$BAK"
  echo "@@RESULT {\"blocked\":$(jstr "$IP")}"
  ;;
block-remove)
  IP=${1:-}; valid_ip "$IP" || die "Invalid IP."
  [[ -f $BLOCKLIST ]] || die "Nothing is blocked."
  BAK=$(mktemp); cp -f "$BLOCKLIST" "$BAK"
  grep -vE "^[[:space:]]*deny[[:space:]]+${IP//./\\.};" "$BAK" > "$BLOCKLIST" || true
  nginx_apply "$BLOCKLIST" "$BAK"; rm -f "$BAK"
  echo "@@RESULT {\"unblocked\":$(jstr "$IP")}"
  ;;

# ------------------------------------------------------------------ backups
backup-create)
  R=${1:-}; valid_root "$R" || die "Invalid site folder."
  NAME=$(basename "$R")
  mkdir -p "$STATE_DIR/backups"; chmod 700 "$STATE_DIR" "$STATE_DIR/backups"
  TMP=$(mktemp -d)
  if [[ -f $R/wp-config.php ]]; then
    DBN=$(grep -oP "define\(\s*['\"]DB_NAME['\"]\s*,\s*['\"]\K[^'\"]+" "$R/wp-config.php" | head -n1 || true)
    if [[ -n $DBN ]]; then
      step "Saving the database ($DBN)"; find_db_cli
      db_dump "$DBN" > "$TMP/database.sql" || { rm -rf "$TMP"; die "Database backup failed."; }
    fi
  fi
  step "Saving the files of $NAME"
  OUT="$STATE_DIR/backups/$NAME-$(date +%Y%m%d-%H%M%S).tar.gz"
  tar -czf "$OUT" -C "$(dirname "$R")" "$NAME" -C "$TMP" . || { rm -rf "$TMP"; die "File backup failed."; }
  rm -rf "$TMP"; chmod 600 "$OUT"
  info "Backup saved: $OUT ($(du -h "$OUT" | cut -f1))"
  echo "@@RESULT {\"file\":$(jstr "$OUT")}"
  ;;

# ------------------------------------------------------------------ disk usage
sizes)
  for d in /var/www/*/; do [[ -d $d ]] && row "$(du -sb "$d" 2>/dev/null | cut -f1)" "${d%/}"; done
  [[ -d $STATE_DIR/backups ]] && row "$(du -sb "$STATE_DIR/backups" | cut -f1)" "$STATE_DIR/backups"
  [[ -d /var/lib/mysql ]] && row "$(du -sb /var/lib/mysql | cut -f1)" "/var/lib/mysql"
  [[ -d /var/log ]] && row "$(du -sb /var/log | cut -f1)" "/var/log"
  df -B1 / | awk 'NR==2{print "@@RESULT {\"total\":"$2",\"used\":"$3",\"free\":"$4"}"}'
  ;;
*) die "Unknown action: $ACTION" ;;
esac
