/* SPDX-License-Identifier: GPL-2.0-or-later */

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import { clearPassword, lookupPassword, storePassword } from './credentials.js';

const TWO_STEP_URL = 'https://myaccount.google.com/signinoptions/twosv';
const APP_PASSWORDS_URL = 'https://myaccount.google.com/apppasswords';
const SAVED_PASSWORD_TITLE = 'App password (saved, type to replace)';

export default class GmailCheckerPreferences extends ExtensionPreferences {
  async fillPreferencesWindow(window) {
    const settings = this.getSettings();
    window.set_default_size(640, 720);

    const page = new Adw.PreferencesPage();
    window.add(page);

    const account = new Adw.PreferencesGroup({ title: 'Account' });
    page.add(account);

    const emailRow = new Adw.EntryRow({
      title: 'Email',
      text: settings.get_string('email'),
    });
    account.add(emailRow);

    const passwordRow = new Adw.PasswordEntryRow({ title: 'App password' });
    account.add(passwordRow);
    account.add(this._createInstructions(window));

    const appearance = new Adw.PreferencesGroup({ title: 'Appearance' });
    page.add(appearance);

    const gmailIconRow = new Adw.SwitchRow({
      title: 'Use Gmail icon',
      subtitle: "Google's icon instead of the generic envelope",
      active: settings.get_boolean('use-gmail-icon'),
      visible: this.dir.get_child('gmail.svg').query_exists(null),
    });
    appearance.add(gmailIconRow);

    const iconRow = new Adw.ComboRow({
      title: 'Icon color',
      model: Gtk.StringList.new(['Colored', 'White']),
      selected: settings.get_enum('icon-style'),
    });
    appearance.add(iconRow);

    const checking = new Adw.PreferencesGroup({ title: 'Checking' });
    page.add(checking);

    const intervalRow = new Adw.SpinRow({
      title: 'Check interval (minutes)',
      adjustment: new Gtk.Adjustment({
        lower: 1,
        upper: 60,
        step_increment: 1,
        page_increment: 5,
        value: settings.get_int('check-interval'),
      }),
    });
    checking.add(intervalRow);

    const saveButton = new Gtk.Button({
      label: 'Save',
      halign: Gtk.Align.CENTER,
      css_classes: ['suggested-action', 'pill'],
    });
    const actions = new Adw.PreferencesGroup();
    actions.add(saveButton);
    actions.add(
      new Gtk.Label({
        label:
          'Not affiliated with Google. Gmail is a trademark of Google LLC.',
        wrap: true,
        justify: Gtk.Justification.CENTER,
        margin_top: 18,
        css_classes: ['dim-label', 'caption'],
      }),
    );
    page.add(actions);

    const rows = {
      emailRow,
      passwordRow,
      gmailIconRow,
      iconRow,
      intervalRow,
    };
    const save = async () => {
      if (!saveButton.sensitive) return;
      saveButton.sensitive = false;
      await this._save(window, settings, rows);
      saveButton.sensitive = true;
    };
    saveButton.connect('clicked', save);
    emailRow.connect('entry-activated', save);
    passwordRow.connect('entry-activated', save);

    try {
      if (await lookupPassword()) passwordRow.title = SAVED_PASSWORD_TITLE;
    } catch (error) {
      this._showError(window, error);
    }
  }

  _createInstructions(window) {
    const expander = new Adw.ExpanderRow({
      title: 'How to create an app password',
      subtitle: 'Gmail does not accept your normal password here',
    });

    const steps = [
      {
        title: '1. Turn on 2-Step Verification',
        subtitle: 'Click to open the page. Skip this step if it is already on.',
        uri: TWO_STEP_URL,
      },
      {
        title: '2. Open the App passwords page',
        subtitle:
          'Click to open the page. Work accounts may need the administrator to allow it.',
        uri: APP_PASSWORDS_URL,
      },
      {
        title: '3. Create the password',
        subtitle: 'Type a name, such as Gmail Checker, and click Create.',
      },
      {
        title: '4. Copy the 16-letter code',
        subtitle:
          'Paste it in the App password field above and click Save. Google shows it only once.',
      },
    ];

    for (const { title, subtitle, uri } of steps) {
      const row = new Adw.ActionRow({ title, subtitle });
      if (uri) {
        row.activatable = true;
        row.add_suffix(
          new Gtk.Image({ icon_name: 'adw-external-link-symbolic' }),
        );
        row.connect('activated', () => {
          new Gtk.UriLauncher({ uri }).launch(window, null, null);
        });
      }
      expander.add_row(row);
    }

    return expander;
  }

  async _save(window, settings, rows) {
    const { emailRow, passwordRow, gmailIconRow, iconRow, intervalRow } = rows;
    const email = emailRow.text.trim();
    // Google displays app passwords in groups separated by spaces.
    const password = passwordRow.text.replace(/\s/g, '');

    try {
      if (!email) await clearPassword();
      else if (password) await storePassword(password);
    } catch (error) {
      this._showError(window, error);
      return;
    }

    settings.set_string('email', email);
    settings.set_boolean('use-gmail-icon', gmailIconRow.active);
    settings.set_enum('icon-style', iconRow.selected);
    settings.set_int('check-interval', intervalRow.value);

    if (!email || password) {
      settings.set_uint(
        'credentials-revision',
        (settings.get_uint('credentials-revision') + 1) % 2 ** 32,
      );
      passwordRow.text = '';
      passwordRow.title = email ? SAVED_PASSWORD_TITLE : 'App password';
    }

    window.add_toast(new Adw.Toast({ title: 'Settings saved' }));
  }

  _showError(window, error) {
    console.error(`[Gmail Checker] ${error.message}`);
    window.add_toast(
      new Adw.Toast({
        title: `Keyring error: ${error.message}`,
        use_markup: false,
      }),
    );
  }
}
