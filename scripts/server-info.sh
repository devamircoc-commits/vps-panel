#!/usr/bin/env bash
# server-info.sh — print key=value facts about the server (read-only).
set -uo pipefail
kv() { printf '%s=%s\n' "$1" "$2"; }

# shellcheck source=/dev/null
. /etc/os-release 2>/dev/null || true
kv os "${PRETTY_NAME:-unknown}"
kv hostname "$(hostname 2>/dev/null)"
kv ips "$(hostname -I 2>/dev/null | xargs)"
kv uptime "$(uptime -p 2>/dev/null | sed 's/^up //')"
kv load "$(cut -d' ' -f1-3 /proc/loadavg 2>/dev/null)"
kv memory "$(free -h 2>/dev/null | awk '/^Mem:/{print $3" used of "$2}')"
kv disk "$(df -h / 2>/dev/null | awk 'NR==2{print $3" used of "$2" ("$5")"}')"
kv nginx "$(nginx -v 2>&1 | sed 's|.*/||')"
kv nginx_status "$(systemctl is-active nginx 2>/dev/null)"
PHP_BIN=$(detect_php)
if [[ -n $PHP_BIN ]]; then kv php "$("$PHP_BIN" -r 'echo PHP_VERSION;' 2>/dev/null)"; else kv php "not found"; fi
kv php_fpm "$(detect_fpm_service) ($(systemctl is-active "$(detect_fpm_service)" 2>/dev/null))"
find_db_cli
if [[ -n $DB_CLI ]]; then kv database "$("$DB_CLI" --version 2>/dev/null | sed -E 's/.*(Distrib|Ver) ([^ ,]+).*/\2/')"; else kv database "not installed"; fi
if command -v certbot >/dev/null; then kv certbot "$(certbot --version 2>&1 | awk '{print $2}')"; else kv certbot "not installed"; fi
if [[ -x /usr/local/bin/wp ]]; then kv wp_cli "installed"; else kv wp_cli "will be installed on first site"; fi
kv selinux "$(getenforce 2>/dev/null || echo n/a)"
kv firewall "$(systemctl is-active firewalld 2>/dev/null || echo inactive)"
kv web_user "$(detect_web_user)"
kv fastcgi "$(detect_fastcgi)"
