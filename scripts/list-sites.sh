#!/usr/bin/env bash
# list-sites.sh — list Nginx sites and the ones managed by this panel (read-only).
#   nginx|<config file>|<server names>|<has ssl 0/1>|<root>|<has wordpress 0/1>|<redirect target>
#   managed|<domain>|<root>|<db>|<created>|<cert expiry>|<type>|<target>
set -uo pipefail

nginx_dump | awk '
  /^# configuration file /     { file=$4; sub(/:$/, "", file); next }
  $1 == "server_name"          { line=$0; sub(/^[[:space:]]*server_name[[:space:]]+/, "", line); sub(/;.*/, "", line); names[file]=names[file] " " line }
  $1 == "ssl_certificate"      { ssl[file]=1 }
  $1 == "root" && !(file in root) { r=$2; sub(/;.*/, "", r); root[file]=r }
  $1 == "return" && $2 ~ /^30[12]/ && $3 ~ /^https?:/ && $3 !~ /\$(host|server_name|http_host)/ && !(file in redir) { t=$3; sub(/;.*/, "", t); sub(/\$request_uri$/, "", t); redir[file]=t }
  END { for (f in names) printf "%s|%s|%d|%s|%s\n", f, names[f], (f in ssl), root[f], redir[f] }
' | while IFS='|' read -r file names ssl root redir; do
  wpf=0; [[ -n $root && -f $root/wp-config.php ]] && wpf=1
  echo "nginx|$file|$names|$ssl|$root|$wpf|$redir"
done

for f in "$STATE_DIR"/sites/*.env; do
  [[ -f $f ]] || continue
  (
    DB_NAME=""; TYPE=""; TARGET=""; CREATED=""; SITE_ROOT=""
    # shellcheck source=/dev/null
    source "$f"
    exp=""
    if [[ -f /etc/letsencrypt/live/$DOMAIN/cert.pem ]]; then
      exp=$(openssl x509 -enddate -noout -in "/etc/letsencrypt/live/$DOMAIN/cert.pem" 2>/dev/null | cut -d= -f2)
    fi
    echo "managed|$DOMAIN|$SITE_ROOT|$DB_NAME|$CREATED|$exp|${TYPE:-wordpress}|$TARGET"
  )
done
exit 0
