import Gio from 'gi://Gio';
import Secret from 'gi://Secret?version=1';

Gio._promisify(Secret, 'password_lookup', 'password_lookup_finish');
Gio._promisify(Secret, 'password_store', 'password_store_finish');
Gio._promisify(Secret, 'password_clear', 'password_clear_finish');

const ATTRIBUTES = { type: 'app-password' };

let schema = null;

function getSchema() {
  schema ??= new Secret.Schema(
    'org.gnome.shell.extensions.gmail-checker',
    Secret.SchemaFlags.NONE,
    { type: Secret.SchemaAttributeType.STRING },
  );
  return schema;
}

export function lookupPassword(cancellable = null) {
  return Secret.password_lookup(getSchema(), ATTRIBUTES, cancellable);
}

export function storePassword(password) {
  return Secret.password_store(
    getSchema(),
    ATTRIBUTES,
    Secret.COLLECTION_DEFAULT,
    'Gmail Checker app password',
    password,
    null,
  );
}

export function clearPassword() {
  return Secret.password_clear(getSchema(), ATTRIBUTES, null);
}
