#!/usr/bin/env bash
# ssl.sh — issue (or re-issue) a Let's Encrypt certificate for an existing Nginx site.
set -Eeuo pipefail

DOMAIN=""; EMAIL=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --email)  EMAIL="${2:-}"; shift 2 ;;
    *) die "Unknown option: $1" ;;
  esac
done
require_root
DOMAIN=${DOMAIN,,}
valid_domain "$DOMAIN" || die "Invalid domain"
[[ $EMAIL =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || die "Invalid email"

step "Checking the Nginx site"
DOMAIN_RE=${DOMAIN//./\\.}
nginx_dump | grep -Eq "^[[:space:]]*server_name([[:space:]]+[^;]*)?[[:space:]]$DOMAIN_RE([[:space:];]|$)" \
  || die "No Nginx site uses server_name $DOMAIN."

step "Preparing certbot"
ensure_certbot || die "certbot is not available."

step "Checking DNS"
dns_check "$DOMAIN" || die "DNS is not ready yet."

step "Requesting the certificate"
certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --no-eff-email --redirect --keep-until-expiring \
  || die "certbot failed — see the messages above."

SITE_ROOT="/var/www/$DOMAIN"
PHP_BIN=$(detect_php)
if [[ -f $SITE_ROOT/wp-config.php && -x /usr/local/bin/wp && -n $PHP_BIN ]]; then
  step "Switching WordPress to https"
  wp() { "$PHP_BIN" /usr/local/bin/wp --allow-root --path="$SITE_ROOT" "$@"; }
  for opt in home siteurl; do
    cur=$(wp option get "$opt" 2>/dev/null || true)
    if [[ $cur == "http://$DOMAIN"* ]]; then wp option update "$opt" "https://${cur#http://}" --quiet; fi
  done
fi
echo "@@RESULT {\"url\":\"https://$DOMAIN\",\"ssl\":true}"
