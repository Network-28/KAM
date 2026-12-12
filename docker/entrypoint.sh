#!/bin/sh
# Starts KAM, optionally as the user and group given by PUID and PGID, with
# the file mode mask given by UMASK. With none of them set, KAM runs as root
# with the image's default umask, exactly as before.
set -eu

if [ -n "${UMASK:-}" ]; then
    case "$UMASK" in
        *[!0-7]*)
            echo "KAM: ignoring UMASK='$UMASK' (expected octal digits, such as 022 or 002)" >&2
            ;;
        *)
            umask "$UMASK"
            ;;
    esac
fi

PUID="${PUID:-}"
PGID="${PGID:-}"

if [ -z "$PUID" ] && [ -z "$PGID" ]; then
    exec "$@"
fi

if [ "$(id -u)" != "0" ]; then
    echo "KAM: PUID/PGID are set but the container isn't running as root; starting as $(id -u):$(id -g)" >&2
    exec "$@"
fi

case "${PUID:-0}${PGID:-0}" in
    *[!0-9]*)
        echo "KAM: PUID and PGID must be numbers (got PUID='$PUID' PGID='$PGID')" >&2
        exit 1
        ;;
esac

PUID="${PUID:-0}"
PGID="${PGID:-0}"

# KAM's own state must stay writable for the new user. Settings saved by an
# earlier version that ran as root are handed over here. The asset folders
# are never changed: they belong to the host and to Kometa.
STATE_ROOT="${KAM_STATE_ROOT:-${KAM_CONFIG_ROOT:-/config}}"
for dir in "$STATE_ROOT" /data; do
    if [ -d "$dir" ]; then
        chown -R "$PUID:$PGID" "$dir" 2>/dev/null \
            || echo "KAM: couldn't change the owner of $dir; make sure $PUID:$PGID can write to it" >&2
    fi
done

# root's home isn't readable by other users.
export HOME=/tmp

echo "KAM: running as $PUID:$PGID, umask $(umask)"
exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups "$@"
