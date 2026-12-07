#!/usr/bin/env bash
# remove-site.sh — remove a site that this panel created (refuses anything else).
# Takes a backup (files + database) first unless --no-backup is given.
set -Eeuo pipefail

DOMAIN=""; BACKUP=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)    DOMAIN="${2:-}"; shift 2 ;;
    --no-backup) BACKUP=0; shift ;;
    --db-root-password-stdin) IFS= read -r DB_ROOT_PASSWORD || true; shift ;;
    *) die "Unknown option: $1" ;;
  esac
done
require_root
DOMAIN=${DOMAIN,,}
valid_domain "$DOMAIN" || die "Invalid domain"
META="$STATE_DIR/sites/$DOMAIN.env"
[[ -f $META ]] || die "$DOMAIN was not created by this panel, so it will not be removed from here."
# shellcheck source=/dev/null
source "$META"
SITE_ROOT=${SITE_ROOT:-}; DB_NAME=${DB_NAME:-}; DB_USER=${DB_USER:-}
if [[ -n $SITE_ROOT && $SITE_ROOT != "/var/www/$DOMAIN" ]]; then die "Unexpected site folder in $META: $SITE_ROOT"; fi
if [[ -n $DB_NAME && ! $DB_NAME =~ ^wp_[a-z0-9_]+$ ]]; then die "Unexpected database name in $META: $DB_NAME"; fi
[[ -n $SITE_ROOT && ! -d $SITE_ROOT ]] && SITE_ROOT_MISSING=1 || SITE_ROOT_MISSING=0
find_db_cli

BACKUP_FILE=""
if (( BACKUP )) && [[ -n $SITE_ROOT ]] && (( ! SITE_ROOT_MISSING )); then
  step "Backing up files and database"
  mkdir -p "$STATE_DIR/backups"; chmod 700 "$STATE_DIR/backups"
  TMP=$(mktemp -d)
  if [[ -n $DB_NAME && -n $DB_DUMP ]]; then db_dump "$DB_NAME" > "$TMP/database.sql" || die "Database backup failed — nothing was removed."; fi
  BACKUP_FILE="$STATE_DIR/backups/$DOMAIN-$(date +%Y%m%d-%H%M%S).tar.gz"
  tar -czf "$BACKUP_FILE" -C /var/www "$DOMAIN" -C "$TMP" . || die "File backup failed — nothing was removed."
  rm -rf -- "$TMP"
  chmod 600 "$BACKUP_FILE"
  info "Backup: $BACKUP_FILE ($(du -h "$BACKUP_FILE" | cut -f1))"
fi

step "Removing the SSL certificate"
if [[ -d /etc/letsencrypt/live/$DOMAIN ]] && command -v certbot >/dev/null; then
  certbot delete --cert-name "$DOMAIN" --non-interactive || warn "certbot delete failed"
else
  info "No certificate"
fi

step "Removing the Nginx site"
rm -f "/etc/nginx/conf.d/$DOMAIN.conf"
if nginx -t >/dev/null 2>&1; then systemctl reload nginx; else warn "nginx -t failed after removal — check the config."; fi

if [[ -n $DB_NAME ]]; then
  step "Dropping the database"
  db_exec "DROP DATABASE IF EXISTS \`$DB_NAME\`; DROP USER IF EXISTS '$DB_USER'@'localhost';" || warn "Could not drop the database."
fi

if [[ -n $SITE_ROOT ]]; then
  step "Deleting files"
  rm -rf -- "$SITE_ROOT"
  if selinux_on && command -v semanage >/dev/null; then semanage fcontext -d "$SITE_ROOT(/.*)?" 2>/dev/null || true; fi
fi
rm -f "$META" "$STATE_DIR/sites/$DOMAIN.credentials"

echo "@@RESULT {\"removed\":\"$DOMAIN\",\"backup\":\"$BACKUP_FILE\"}"
