<p align="center">
  <img src="icon.svg" width="128" height="128" alt="Gmail Checker">
</p>

# Gmail Checker — GNOME Shell Extension

![Gmail Checker showing unread emails in the GNOME top bar](media/1-overview.png)

Shows an envelope icon in the top bar with the number of unread emails in your inbox.

- **Badge** with the unread count (hidden at zero, `99+` above 99)
- **Menu** with the subjects of the 10 newest unread emails; click one to open it in the browser
- **White or colored icon**, chosen in the settings (default: white)
- **Gmail icon** instead of the envelope, as an option when installed from source
- **Refresh** button, plus an automatic check every 1–60 minutes (default: 5)

Supports GNOME Shell 45 to 50.

## Installation

```bash
./scripts/install.sh
```

Log out and back in, then click the envelope icon and open **Settings**. Run the script again to update.

To remove the extension, run `make uninstall`. It does not delete the saved app password; see [Configuration](#configuration).

## Configuration

1. Turn on 2-Step Verification in your Google account.
2. Create an app password at <https://myaccount.google.com/apppasswords>.
3. In the extension settings, enter your email and the app password, then click **Save**.

To remove the saved app password, clear the email field and click **Save**.

Google Workspace administrators can disable app passwords or IMAP access; in that case the login is rejected.

## How it works

The extension connects to `imap.gmail.com` over TLS and opens the inbox read-only, so checking never marks
an email as read. The count covers the whole inbox, including the Promotions and Social tabs.
The app password is stored in the GNOME keyring, not in GSettings.

After a rejected login, automatic checks pause until you change the credentials or click **Refresh**.

## Development

`make test` (or `./scripts/test-isolated-session.sh`) opens the extension in a nested GNOME session without
installing it. The session uses temporary settings and a temporary keyring, so enter your email and app password
there; both are discarded when it closes. On Ubuntu the window requires the `mutter-dev-bin` package.

`make logs` streams the extension's log messages and `make pack` builds the ZIP for extensions.gnome.org.
The ZIP leaves out Google's icons, because the store does not accept trademarked logos; the option to use them is then hidden.

Gmail is a trademark of Google LLC. This project is not affiliated with or endorsed by Google.

## License

GPL-2.0-or-later. See [LICENSE](LICENSE).
