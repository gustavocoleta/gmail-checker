EXTENSION_UUID = gmail-checker@gustavocoleta
EXTENSION_DIR = $(or $(XDG_DATA_HOME),$(HOME)/.local/share)/gnome-shell/extensions/$(EXTENSION_UUID)
FILES = extension.js prefs.js imap.js credentials.js stylesheet.css metadata.json LICENSE icon.svg icon-symbolic.svg
# Google's trademarked icons are left out of the package, as extensions.gnome.org forbids them.
GMAIL_ICONS = gmail.svg gmail-symbolic.svg
SCHEMAS = schemas/org.gnome.shell.extensions.gmail-checker.gschema.xml

.PHONY: install uninstall enable disable prefs test pack logs clean

install:
	@mkdir -p $(EXTENSION_DIR)/schemas
	@cp $(FILES) $(GMAIL_ICONS) $(EXTENSION_DIR)/
	@cp $(SCHEMAS) $(EXTENSION_DIR)/schemas/
	@glib-compile-schemas --strict $(EXTENSION_DIR)/schemas/
	@echo "Installed. Restart GNOME Shell (on Wayland, log out and back in), then run: make enable"

uninstall:
	@rm -rf $(EXTENSION_DIR)

enable:
	@gnome-extensions enable $(EXTENSION_UUID)

disable:
	@gnome-extensions disable $(EXTENSION_UUID)

prefs:
	@gnome-extensions prefs $(EXTENSION_UUID)

test:
	@./scripts/test-isolated-session.sh

pack:
	@rm -f $(EXTENSION_UUID).zip
	@zip $(EXTENSION_UUID).zip $(FILES) $(SCHEMAS)

logs:
	@journalctl -f -o cat /usr/bin/gnome-shell | grep -i "gmail checker"

clean:
	@rm -f $(EXTENSION_UUID).zip schemas/gschemas.compiled
