#!/usr/bin/env bash
#
# Runs the extension in a nested GNOME session with temporary settings, keyring
# and extensions directory, all discarded on exit.
#
# Usage: test-isolated-session.sh [gnome-shell options, default: --devkit]

set -euo pipefail

EXTENSION_UUID="gmail-checker@gustavocoleta"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

for cmd in make gnome-shell gsettings dbus-run-session glib-compile-schemas gnome-keyring-daemon; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "Error: command '$cmd' not found." >&2
        exit 1
    fi
done

if [ "$#" -eq 0 ]; then
    set -- --devkit
fi

# The runtime directory is in memory, so a typed app password never reaches the disk.
TEST_DIR="$(mktemp -d "${XDG_RUNTIME_DIR:?}/gmail-checker-test.XXXXXX")"

# Some services, such as ibus-daemon, outlive the session. They are recognized by
# the unique TEST_DIR in their environment.
stop_leftovers() {
    local environ pid
    for environ in /proc/[0-9]*/environ; do
        if grep -qzxF "TEST_DIR=$TEST_DIR" "$environ" 2>/dev/null; then
            pid="${environ//[!0-9]/}"
            kill "$pid" 2>/dev/null || true
        fi
    done
}

# Session services may still be writing while they shut down, hence the retries.
cleanup() {
    stop_leftovers
    for _ in $(seq 20); do
        rm -rf "$TEST_DIR" 2>/dev/null || true
        sleep 0.2
        [ -e "$TEST_DIR" ] || return 0
    done
    echo "Warning: could not remove $TEST_DIR" >&2
}
trap cleanup EXIT
trap "exit 130" INT TERM HUP

export XDG_DATA_HOME="$TEST_DIR/data"
export XDG_CONFIG_HOME="$TEST_DIR/config"
export XDG_CACHE_HOME="$TEST_DIR/cache"
export XDG_STATE_HOME="$TEST_DIR/state"
export EXTENSION_UUID TEST_DIR
mkdir -p "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_STATE_HOME"

make --no-print-directory -s -C "$REPO_ROOT" install \
    EXTENSION_DIR="$XDG_DATA_HOME/gnome-shell/extensions/$EXTENSION_UUID" >/dev/null

echo "Starting an isolated GNOME session. Close its window or press Ctrl+C to stop."
echo "Settings and the app password entered there are discarded on exit."
echo "Warnings about gvfs, doc or portals are expected."

dbus-run-session -- bash -c '
    set -euo pipefail
    mkdir -m 700 "$TEST_DIR/keyring"
    printf test | gnome-keyring-daemon --foreground --unlock --components=secrets \
        --control-directory="$TEST_DIR/keyring" >/dev/null &
    keyring_pid=$!
    trap "kill $keyring_pid 2>/dev/null || true" EXIT
    trap "exit 130" INT TERM HUP

    gsettings set org.gnome.shell enabled-extensions "[\"$EXTENSION_UUID\"]"
    gsettings set org.gnome.shell welcome-dialog-last-shown-version "999"
    gnome-shell --wayland --wayland-display="wayland-gmail-test-$$" "$@"
' bash "$@"
