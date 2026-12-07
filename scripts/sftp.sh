#!/usr/bin/env bash
# sftp.sh — SFTP-only accounts (the secure replacement for FTP accounts), each locked to one website folder.
#   sftp.sh list
#   sftp.sh create <user> <site-root>     (password on stdin)
#   sftp.sh passwd <user>                 (password on stdin)
#   sftp.sh delete <user>
# How it works: the user is jailed (chroot) in /var/sftp/<user>, which holds a bind mount of the site folder.
# File access is granted with ACLs, so WordPress (the web user) can still change files the user uploads.
set -Eeuo pipefail
require_root
trap 'echo "@@ERROR A server command failed: $BASH_COMMAND"' ERR
ACTION=${1:-}; shift || true

GROUP=vpspanel-sftp
JAIL=/var/sftp
META_DIR=$STATE_DIR/sftp
SSHD=/etc/ssh/sshd_config
MARK_BEGIN="# BEGIN VPS Panel SFTP accounts"
MARK_END="# END VPS Panel SFTP accounts"
row() { local IFS='|'; echo "@@ROW $*"; }
valid_user() { [[ $1 =~ ^[a-z][a-z0-9_]{2,30}$ ]]; }
is_ours() { id -nG "$1" 2>/dev/null | tr ' ' '\n' | grep -qx "$GROUP"; }
read_pw() { IFS= read -r PW || true; [[ $PW =~ ^[A-Za-z0-9._@%+=:,-]{12,128}$ ]] || die "Invalid password (12+ letters/numbers)."; }

ensure_sshd() {
  if ! grep -qxF "$MARK_BEGIN" "$SSHD"; then
    step "Enabling SFTP accounts in the SSH server"
    BAK=$(mktemp); cp -a "$SSHD" "$BAK"
    # Match blocks must be at the very end of sshd_config, so this is appended there.
    {
      echo ""
      echo "$MARK_BEGIN"
      echo "Match Group $GROUP"
      echo "    ChrootDirectory $JAIL/%u"
      echo "    ForceCommand internal-sftp"
      echo "    PasswordAuthentication yes"
      echo "    AllowTcpForwarding no"
      echo "    AllowAgentForwarding no"
      echo "    X11Forwarding no"
      echo "    PermitTunnel no"
      echo "$MARK_END"
    } >> "$SSHD"
    if ! sshd -t 2>/tmp/vps-panel-sshd-test; then
      cp -a "$BAK" "$SSHD"; rm -f "$BAK"
      die "The SSH server rejected the change, so it was undone: $(head -c 300 /tmp/vps-panel-sshd-test)"
    fi
    rm -f "$BAK"
    systemctl reload sshd
    info "SSH server updated (your current connections are not affected)"
  fi
  getent group "$GROUP" >/dev/null || groupadd --system "$GROUP"
  mkdir -p "$JAIL" "$META_DIR"; chown root:root "$JAIL"; chmod 755 "$JAIL"; chmod 700 "$STATE_DIR" "$META_DIR"
  command -v setfacl >/dev/null || dnf -y -q install acl
}

case "$ACTION" in
list)
  for f in "$META_DIR"/*.env; do
    [[ -f $f ]] || continue
    ( SITE_ROOT=""; CREATED=""; source "$f"; m=0; mountpoint -q "$JAIL/$USER_NAME/$(basename "$SITE_ROOT")" && m=1; row "$USER_NAME" "$SITE_ROOT" "$CREATED" "$m" )
  done
  exit 0
  ;;
create)
  U=${1:-}; ROOT=${2:-}
  valid_user "$U" || die "Username: 3–31 lowercase letters, numbers or _, starting with a letter."
  [[ $ROOT =~ ^/var/www/[A-Za-z0-9._-]+$ && -d $ROOT ]] || die "Pick a website folder."
  id "$U" >/dev/null 2>&1 && die "The name '$U' is already taken on this server. Choose another."
  read_pw
  ensure_sshd
  WEB_USER=$(detect_web_user); id "$WEB_USER" >/dev/null 2>&1 || WEB_USER=nginx
  NAME=$(basename "$ROOT")
  step "Creating the account"
  useradd --no-create-home --home-dir "/$NAME" --shell /sbin/nologin --gid "$GROUP" "$U"
  echo "$U:$PW" | chpasswd
  mkdir -p "$JAIL/$U/$NAME"; chown root:root "$JAIL/$U"; chmod 755 "$JAIL/$U"
  step "Connecting it to $NAME"
  grep -qF " $JAIL/$U/$NAME " /etc/fstab || echo "$ROOT $JAIL/$U/$NAME none bind,nofail 0 0" >> /etc/fstab
  systemctl daemon-reload || true
  mountpoint -q "$JAIL/$U/$NAME" || mount "$JAIL/$U/$NAME"
  step "Giving it access to the files"
  setfacl -R -m "u:$U:rwX" "$ROOT"
  find "$ROOT" -type d -exec setfacl -d -m "u:$U:rwX,u:$WEB_USER:rwX" {} +
  restorecon -R "$JAIL/$U" 2>/dev/null || true
  cat > "$META_DIR/$U.env" <<EOF
USER_NAME=$U
SITE_ROOT=$ROOT
CREATED=$(date -u +%Y-%m-%dT%H:%M:%SZ)
EOF
  chmod 600 "$META_DIR/$U.env"
  echo "@@RESULT {\"user\":\"$U\",\"folder\":\"/$NAME\",\"site_root\":\"$ROOT\"}"
  ;;
passwd)
  U=${1:-}; valid_user "$U" && is_ours "$U" || die "That is not an SFTP account made by this panel."
  read_pw
  echo "$U:$PW" | chpasswd
  echo "@@RESULT {\"user\":\"$U\"}"
  ;;
delete)
  U=${1:-}; valid_user "$U" && is_ours "$U" || die "That is not an SFTP account made by this panel."
  META="$META_DIR/$U.env"; SITE_ROOT=""
  [[ -f $META ]] && source "$META"
  step "Closing open connections"
  pkill -KILL -u "$U" 2>/dev/null || true
  sleep 1
  step "Disconnecting the website folder"
  for mp in "$JAIL/$U"/*; do
    [[ -e $mp ]] || continue
    if mountpoint -q "$mp"; then umount "$mp" || umount -l "$mp"; fi
    mountpoint -q "$mp" && die "Could not disconnect $mp, so nothing was deleted (to protect your website files)."
  done
  sed -i "\\| $JAIL/$U/|d" /etc/fstab
  systemctl daemon-reload || true
  # rmdir only removes EMPTY folders, so website files can never be deleted here.
  for mp in "$JAIL/$U"/*; do [[ -d $mp ]] && rmdir "$mp"; done
  rmdir "$JAIL/$U" 2>/dev/null || true
  if [[ -n $SITE_ROOT && -d $SITE_ROOT ]]; then
    step "Removing its file access"
    setfacl -R -x "u:$U" "$SITE_ROOT" 2>/dev/null || true
    find "$SITE_ROOT" -type d -exec setfacl -d -x "u:$U" {} + 2>/dev/null || true
  fi
  userdel "$U"
  rm -f "$META"
  echo "@@RESULT {\"deleted\":\"$U\"}"
  ;;
*) die "Unknown action" ;;
esac
