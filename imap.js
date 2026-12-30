/* SPDX-License-Identifier: GPL-2.0-or-later */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(
  Gio.SocketClient.prototype,
  'connect_to_host_async',
  'connect_to_host_finish',
);
Gio._promisify(
  Gio.DataInputStream.prototype,
  'read_line_async',
  'read_line_finish',
);
Gio._promisify(
  Gio.InputStream.prototype,
  'read_bytes_async',
  'read_bytes_finish',
);
Gio._promisify(
  Gio.OutputStream.prototype,
  'write_bytes_async',
  'write_bytes_finish',
);

const TIMEOUT_SECONDS = 30;
const ENCODED_WORDS =
  /=\?[^?\s]+\?[bq]\?[^?]*\?=(?:\s+=\?[^?\s]+\?[bq]\?[^?]*\?=)*/gi;

const ENCODED_WORD = /=\?([^?\s]+)\?([bq])\?([^?]*)\?=/gi;
const TEMPORARY_FAILURE =
  /\[(UNAVAILABLE|INUSE|LIMIT|OVERQUOTA|SERVERBUG)\]|too many|temporar/i;

export class ImapAuthError extends Error {}

function quote(value) {
  return `"${value.replace(/[\\"]/g, '\\$&')}"`;
}

function decodeQ(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    const hex = text.slice(i + 1, i + 3);
    if (text[i] === '=' && /^[0-9a-f]{2}$/i.test(hex)) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      bytes.push(text[i] === '_' ? 0x20 : text.charCodeAt(i) & 0xff);
    }
  }
  return bytes;
}

/**
 * Decodes RFC 2047 encoded words. Bytes of adjacent words sharing a charset are
 * joined before decoding, as some senders split multi-byte characters.
 *
 * @param {string} text - unfolded header value
 * @returns {string}
 */
export function decodeHeader(text) {
  return text.replace(ENCODED_WORDS, (sequence) => {
    const chunks = [];

    try {
      for (const word of sequence.matchAll(ENCODED_WORD)) {
        const [, rawCharset, encoding, data] = word;
        const charset = rawCharset.split('*')[0].toLowerCase();
        const bytes =
          encoding.toLowerCase() === 'b'
            ? [...GLib.base64_decode(data)]
            : decodeQ(data);

        const last = chunks.at(-1);
        if (last?.charset === charset) last.bytes.push(...bytes);
        else chunks.push({ charset, bytes });
      }

      return chunks
        .map(({ charset, bytes }) =>
          new TextDecoder(charset).decode(new Uint8Array(bytes)),
        )
        .join('');
    } catch {
      return sequence;
    }
  });
}

function parseSubject(headers) {
  const match = headers
    .replace(/\r?\n(?=[ \t])/g, '')
    .match(/^subject:(.*)$/im);
  return match ? decodeHeader(match[1]).replace(/\s+/g, ' ').trim() : '';
}

class ImapConnection {
  constructor(connection, cancellable) {
    this._connection = connection;
    this._cancellable = cancellable;
    this._output = connection.get_output_stream();
    this._input = new Gio.DataInputStream({
      base_stream: connection.get_input_stream(),
      newline_type: Gio.DataStreamNewlineType.CR_LF,
    });
    this._decoder = new TextDecoder();
    this._tag = 0;
  }

  async _readLine() {
    const [line] = await this._input.read_line_async(
      GLib.PRIORITY_DEFAULT,
      this._cancellable,
    );
    if (line === null) throw new Error('Connection closed by the server');
    return this._decoder.decode(line);
  }

  async _readLiteral(size) {
    const data = new Uint8Array(size);
    let offset = 0;
    while (offset < size) {
      const bytes = await this._input.read_bytes_async(
        size - offset,
        GLib.PRIORITY_DEFAULT,
        this._cancellable,
      );
      if (bytes.get_size() === 0)
        throw new Error('Connection closed by the server');
      data.set(bytes.toArray(), offset);
      offset += bytes.get_size();
    }
    return this._decoder.decode(data);
  }

  async readResponse() {
    let text = '';
    const literals = [];

    for (;;) {
      const line = await this._readLine();
      text += line;
      const match = line.match(/\{(\d+)\}$/);
      if (!match) return { text, literals };
      literals.push(await this._readLiteral(Number(match[1])));
    }
  }

  async _write(text) {
    let bytes = new GLib.Bytes(new TextEncoder().encode(text));
    while (bytes.get_size() > 0) {
      const written = await this._output.write_bytes_async(
        bytes,
        GLib.PRIORITY_DEFAULT,
        this._cancellable,
      );
      bytes = GLib.Bytes.new_from_bytes(
        bytes,
        written,
        bytes.get_size() - written,
      );
    }
  }

  async command(command) {
    const tag = `A${++this._tag}`;
    await this._write(`${tag} ${command}\r\n`);

    const responses = [];
    for (;;) {
      const response = await this.readResponse();
      if (response.text.startsWith(`${tag} `)) {
        const status = response.text.slice(tag.length + 1);
        return { ok: /^OK\b/i.test(status), status, responses };
      }
      responses.push(response);
    }
  }

  async expectOk(command) {
    const { ok, status, responses } = await this.command(command);
    if (!ok) throw new Error(`IMAP error: ${status}`);
    return responses;
  }

  close() {
    this._connection.close_async(
      GLib.PRIORITY_DEFAULT,
      null,
      (connection, result) => {
        try {
          connection.close_finish(result);
        } catch {
          // The peer may already have dropped the connection.
        }
      },
    );
  }
}

/**
 * Reads the unread messages of the inbox without marking them as read.
 *
 * @param {object} options
 * @param {string} options.email
 * @param {string} options.password - Google app password
 * @param {number} options.limit - maximum number of messages to describe
 * @param {Gio.Cancellable} options.cancellable
 * @param {string} [options.host]
 * @param {number} [options.port]
 * @param {boolean} [options.tls]
 * @returns {Promise<{count: number, messages: {subject: string, threadId: string}[]}>}
 *   the total unread count and the newest messages first
 * @throws {ImapAuthError} when the credentials are rejected
 */
export async function fetchUnread({
  email,
  password,
  limit,
  cancellable,
  host = 'imap.gmail.com',
  port = 993,
  tls = true,
}) {
  const client = new Gio.SocketClient({ tls, timeout: TIMEOUT_SECONDS });
  const imap = new ImapConnection(
    await client.connect_to_host_async(host, port, cancellable),
    cancellable,
  );

  try {
    await imap.readResponse();

    const login = await imap.command(
      `LOGIN ${quote(email)} ${quote(password)}`,
    );
    if (!login.ok) {
      if (TEMPORARY_FAILURE.test(login.status))
        throw new Error(`IMAP error: ${login.status}`);
      throw new ImapAuthError(login.status);
    }

    await imap.expectOk('EXAMINE INBOX');

    const uids = (await imap.expectOk('UID SEARCH UNSEEN'))
      .filter(({ text }) => /^\* SEARCH\b/i.test(text))
      .flatMap(({ text }) => text.match(/\d+/g) ?? [])
      .map(Number)
      .sort((a, b) => b - a);

    if (uids.length === 0) return { count: 0, messages: [] };

    const fetched = await imap.expectOk(
      `UID FETCH ${uids.slice(0, limit).join(',')} ` +
        '(UID X-GM-THRID BODY.PEEK[HEADER.FIELDS (SUBJECT)])',
    );

    const messages = fetched
      .filter(({ text }) => /^\* \d+ FETCH\b.*X-GM-THRID/i.test(text))
      .map(({ text, literals }) => ({
        uid: Number(text.match(/\bUID (\d+)/i)?.[1] ?? 0),
        threadId: BigInt(text.match(/X-GM-THRID (\d+)/i)[1]).toString(16),
        subject: parseSubject(literals[0] ?? ''),
      }))
      .sort((a, b) => b.uid - a.uid)
      .map(({ threadId, subject }) => ({ threadId, subject }));

    return { count: uids.length, messages };
  } finally {
    imap.close();
  }
}
