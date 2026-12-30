/* SPDX-License-Identifier: GPL-2.0-or-later */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import { lookupPassword } from './credentials.js';
import { fetchUnread, ImapAuthError } from './imap.js';

const MAX_MESSAGES = 10;
const MAX_BADGE_COUNT = 99;

export default class GmailCheckerExtension extends Extension {
  enable() {
    this._settings = this.getSettings();
    this._mail = { count: 0, messages: [] };
    this._status = null;
    this._authFailed = false;
    this._checkFailed = false;

    this._createIndicator();
    this._buildMenu();

    this._settings.connectObject(
      'changed::email',
      () => this._resetAccount(),
      'changed::credentials-revision',
      () => this._resetAccount(),
      'changed::check-interval',
      () => this._startTimer(),
      'changed::icon-style',
      () => this._updateIcon(),
      'changed::use-gmail-icon',
      () => this._updateIcon(),
      this,
    );

    this._networkMonitor = Gio.NetworkMonitor.get_default();
    this._networkMonitor.connectObject(
      'network-changed',
      (_monitor, available) => {
        if (available && this._checkFailed && !this._authFailed)
          this._checkMail();
      },
      this,
    );

    this._startTimer();
    this._checkMail();
  }

  disable() {
    this._cancellable?.cancel();
    this._cancellable = null;

    this._stopTimer();

    this._networkMonitor.disconnectObject(this);
    this._networkMonitor = null;
    this._settings.disconnectObject(this);
    this._settings = null;

    this._indicator.destroy();
    this._indicator = null;
    this._icon = null;
    this._badge = null;
    this._refreshItem = null;
    this._mail = null;
    this._status = null;
  }

  _createIndicator() {
    this._indicator = new PanelMenu.Button(0, 'Gmail Checker', false);

    const container = new St.Widget({
      style_class: 'gmail-checker-container',
      layout_manager: new Clutter.BinLayout(),
      y_align: Clutter.ActorAlign.CENTER,
    });
    this._icon = new St.Icon({
      style_class: 'system-status-icon gmail-checker-icon',
      x_align: Clutter.ActorAlign.START,
    });
    this._updateIcon();
    container.add_child(this._icon);

    this._badge = new St.Label({
      style_class: 'gmail-checker-badge',
      x_align: Clutter.ActorAlign.START,
      y_align: Clutter.ActorAlign.END,
      x_expand: true,
      y_expand: true,
      translation_x: 8,
      translation_y: 4,
      visible: false,
    });
    container.add_child(this._badge);

    this._indicator.add_child(container);
    Main.panel.addToStatusArea(this.uuid, this._indicator);
  }

  _updateIcon() {
    const white = this._settings.get_string('icon-style') === 'white';
    const suffix = white ? '-symbolic.svg' : '.svg';
    const gmailFile = this.dir.get_child(`gmail${suffix}`);
    const useGmail =
      this._settings.get_boolean('use-gmail-icon') &&
      gmailFile.query_exists(null);
    const file = useGmail ? gmailFile : this.dir.get_child(`icon${suffix}`);
    this._icon.gicon = new Gio.FileIcon({ file });
  }

  _startTimer() {
    this._stopTimer();
    this._timeoutId = GLib.timeout_add_seconds(
      GLib.PRIORITY_DEFAULT,
      this._settings.get_int('check-interval') * 60,
      () => {
        // Repeating rejected logins could make Google lock the account.
        if (!this._authFailed) this._checkMail();
        return GLib.SOURCE_CONTINUE;
      },
    );
  }

  _stopTimer() {
    if (this._timeoutId) GLib.Source.remove(this._timeoutId);
    this._timeoutId = null;
  }

  _resetAccount() {
    this._mail = { count: 0, messages: [] };
    this._checkMail();
  }

  async _checkMail() {
    this._cancellable?.cancel();
    const cancellable = new Gio.Cancellable();
    this._cancellable = cancellable;

    this._refreshItem.label.text = 'Refreshing…';

    let mail = this._mail;
    let status = null;
    let authFailed = false;
    let checkFailed = false;

    try {
      const email = this._settings.get_string('email');
      const password = email ? await lookupPassword(cancellable) : null;

      if (email && password) {
        mail = await fetchUnread({
          email,
          password,
          limit: MAX_MESSAGES,
          cancellable,
        });
      } else {
        mail = { count: 0, messages: [] };
        status = 'Set your email and app password in Settings';
      }
    } catch (error) {
      if (!cancellable.is_cancelled())
        console.warn(`[Gmail Checker] ${error.message}`);

      checkFailed = true;
      authFailed = error instanceof ImapAuthError;
      if (authFailed) mail = { count: 0, messages: [] };
      status = authFailed
        ? 'Login failed: check your email and app password'
        : 'Could not check Gmail';
    }

    if (cancellable.is_cancelled()) return;

    this._mail = mail;
    this._status = status;
    this._authFailed = authFailed;
    this._checkFailed = checkFailed;
    this._updateBadge();
    this._buildMenu();
  }

  _updateBadge() {
    const { count } = this._mail;
    this._badge.text =
      count > MAX_BADGE_COUNT ? `${MAX_BADGE_COUNT}+` : `${count}`;
    this._badge.visible = count > 0;
  }

  _buildMenu() {
    const { menu } = this._indicator;
    const { count, messages } = this._mail;
    menu.removeAll();

    if (this._status) this._addInfo(this._status);
    if (!this._status || count > 0)
      this._addInfo(count > 0 ? `${count} unread` : 'No unread emails');

    menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

    for (const { subject, threadId } of messages) {
      const item = this._addAction(subject || '(no subject)', () =>
        this._openGmail(`#inbox/${threadId}`),
      );
      item.label.add_style_class_name('gmail-checker-subject');
      item.label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    }

    if (count > messages.length)
      this._addInfo(`and ${count - messages.length} more`);

    if (messages.length > 0)
      menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

    this._refreshItem = new PopupMenu.PopupMenuItem('Refresh');
    // The default activate() closes the menu, hiding the refreshed result.
    this._refreshItem.activate = () => this._checkMail();
    menu.addMenuItem(this._refreshItem);

    this._addAction('Open Gmail', () => this._openGmail('#inbox'));
    this._addAction('Settings', () => this.openPreferences());
  }

  _addInfo(text) {
    this._indicator.menu.addMenuItem(
      new PopupMenu.PopupMenuItem(text, { reactive: false }),
    );
  }

  _addAction(text, callback) {
    const item = new PopupMenu.PopupMenuItem(text);
    item.connect('activate', callback);
    this._indicator.menu.addMenuItem(item);
    return item;
  }

  _openGmail(fragment) {
    const account = encodeURIComponent(this._settings.get_string('email'));
    try {
      Gio.AppInfo.launch_default_for_uri(
        `https://mail.google.com/mail/?authuser=${account}${fragment}`,
        global.create_app_launch_context(0, -1),
      );
    } catch (error) {
      console.warn(`[Gmail Checker] ${error.message}`);
    }
  }
}
