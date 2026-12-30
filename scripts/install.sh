#!/usr/bin/env bash
#
# Installs the extension for the current user and enables it.

set -euo pipefail

EXTENSION_UUID="gmail-checker@gustavocoleta"
EXTENSION_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$EXTENSION_UUID"

cd "$(dirname "${BASH_SOURCE[0]}")/.."

for cmd in glib-compile-schemas gnome-extensions gsettings; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "Error: command '$cmd' not found." >&2
        [ "$cmd" != glib-compile-schemas ] || echo "On Ubuntu/Debian: sudo apt install libglib2.0-bin" >&2
        exit 1
    fi
done

echo "Installing to $EXTENSION_DIR"
mkdir -p "$EXTENSION_DIR/schemas"
cp -- *.js *.svg stylesheet.css metadata.json LICENSE "$EXTENSION_DIR/"
cp schemas/*.gschema.xml "$EXTENSION_DIR/schemas/"
glib-compile-schemas --strict "$EXTENSION_DIR/schemas/"

# GNOME Shell only finds new extensions at login, so gnome-extensions rejects a
# first install. Adding it to the setting enables it at the next login.
if ! gnome-extensions enable "$EXTENSION_UUID" 2>/dev/null; then
    enabled="$(gsettings get org.gnome.shell enabled-extensions)"
    case "$enabled" in
        *"'$EXTENSION_UUID'"*) ;;
        "@as []" | "[]")
            gsettings set org.gnome.shell enabled-extensions "['$EXTENSION_UUID']" ;;
        *)
            gsettings set org.gnome.shell enabled-extensions "${enabled%]}, '$EXTENSION_UUID']" ;;
    esac
fi

echo
echo "Installed and enabled. To finish:"
echo "  1. Log out and log back in."
echo "  2. Click the envelope icon in the top bar and open Settings."
