/**
 * Minimal fake Redis server used by `test/drivers.test.mjs`.
 *
 * It speaks RESP2 over plain TCP so the self-contained driver client can be
 * exercised end to end without a real Redis: AUTH (password and ACL user),
 * SELECT, PING, SET/GET, HSET/HGETALL, INCR error replies, INFO, SCAN, KEYS, an
 * intentionally silent SLOW command for timeout tests, and unknown commands.
 */

// @AI-Begin fK1aB 20261022 DSH
import net from 'node:net';

/** CRLF delimiter used by the RESP wire protocol. */
const CRLF = Buffer.from('\r\n');

/** Simple-string reply (`+OK`). */
function simple(text) {
  return Buffer.from(`+${text}\r\n`, 'utf8');
}

/** Error reply (`-ERR ...`). */
function errorReply(text) {
  return Buffer.from(`-${text}\r\n`, 'utf8');
}

/** Integer reply (`:1`). */
function integer(value) {
  return Buffer.from(`:${value}\r\n`, 'utf8');
}

/** Bulk-string reply, `$-1` for null. */
function bulk(value) {
  if (value === null || value === undefined) return Buffer.from('$-1\r\n', 'utf8');
  const text = String(value);
  return Buffer.concat([Buffer.from(`$${Buffer.byteLength(text, 'utf8')}\r\n`, 'utf8'), Buffer.from(text, 'utf8'), CRLF]);
}

/** Array reply from already encoded entries. */
function array(entries) {
  return Buffer.concat([Buffer.from(`*${entries.length}\r\n`, 'utf8'), ...entries]);
}
// @AI-End fK1aB 20261022 DSH

// @AI-Begin fK2bC 20261022 DSH
/**
 * Parse one complete RESP array-of-bulk-strings request.
 * @param buffer - accumulated socket data.
 * @param offset - parse offset.
 * @returns `{ words, next }`, or null when more bytes are needed.
 */
function parseRequest(buffer, offset) {
  if (offset >= buffer.length || buffer[offset] !== 42) return null;
  const lineEnd = buffer.indexOf(CRLF, offset + 1);
  if (lineEnd === -1) return null;
  const count = Number(buffer.toString('utf8', offset + 1, lineEnd));
  if (!Number.isFinite(count) || count < 0) return null;
  let cursor = lineEnd + 2;
  const words = [];
  for (let index = 0; index < count; index += 1) {
    if (cursor >= buffer.length || buffer[cursor] !== 36) return null;
    const lengthEnd = buffer.indexOf(CRLF, cursor + 1);
    if (lengthEnd === -1) return null;
    const length = Number(buffer.toString('utf8', cursor + 1, lengthEnd));
    const start = lengthEnd + 2;
    if (!Number.isFinite(length) || length < 0) return null;
    if (buffer.length < start + length + 2) return null;
    words.push(buffer.toString('utf8', start, start + length));
    cursor = start + length + 2;
  }
  return { words, next: cursor };
}

/**
 * Convert a Redis glob pattern into a regular expression.
 * @param pattern - Redis glob (supports `*`, `?` and `[...]`).
 * @returns the matching regular expression.
 */
function globToRegExp(pattern) {
  let source = '^';
  for (const char of String(pattern)) {
    if (char === '*') source += '.*';
    else if (char === '?') source += '.';
    else source += char.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  }
  return new RegExp(`${source}$`, 'u');
}
// @AI-End fK2bC 20261022 DSH

// @AI-Begin fK3cD 20261022 DSH
/**
 * Start one fake Redis server.
 * @param options - `{ host, port, user, password, version, databases }`.
 * @returns a promise resolved with `{ host, port, close, config }`.
 */
export function createFakeRedisServer(options = {}) {
  const config = {
    host: typeof options.host === 'string' ? options.host : '127.0.0.1',
    port: Number.isInteger(options.port) ? options.port : 0,
    user: typeof options.user === 'string' ? options.user : null,
    password: typeof options.password === 'string' ? options.password : null,
    version: typeof options.version === 'string' ? options.version : '7.2.0-fake',
    databases: Number.isInteger(options.databases) ? options.databases : 16,
  };
  const sockets = new Set();
  const store = new Map();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    const client = {
      authenticated: config.password === null,
      database: 0,
      buffer: Buffer.alloc(0),
    };

    const buckets = (database) => {
      let bucket = store.get(database);
      if (bucket === undefined) {
        bucket = new Map();
        store.set(database, bucket);
      }
      return bucket;
    };

    const strings = (database) => {
      const bucket = buckets(database);
      let stringsMap = bucket.get('__strings__');
      if (stringsMap === undefined) {
        stringsMap = new Map();
        bucket.set('__strings__', stringsMap);
      }
      return stringsMap;
    };

    const hashes = (database) => {
      const bucket = buckets(database);
      let hashMap = bucket.get('__hashes__');
      if (hashMap === undefined) {
        hashMap = new Map();
        bucket.set('__hashes__', hashMap);
      }
      return hashMap;
    };

    const write = (payload) => {
      if (!socket.destroyed) socket.write(payload);
    };

    const handle = (words) => {
      const name = String(words[0] ?? '').toUpperCase();
      const args = words.slice(1);
      if (name === 'SLOW') return Buffer.alloc(0);
      if (name === 'QUIT') {
        write(simple('OK'));
        setImmediate(() => socket.end());
        return null;
      }
      if (name === 'AUTH') {
        if (config.password === null) return errorReply('ERR Client sent AUTH, but no password is set. Did you mean AUTH <username> <password>?');
        if (args.length === 1) {
          if (args[0] === config.password) {
            client.authenticated = true;
            return simple('OK');
          }
          return errorReply('WRONGPASS invalid username-password pair or user is disabled.');
        }
        if (args.length >= 2) {
          const userMatches = config.user === null || args[0] === config.user;
          if (userMatches && args[1] === config.password) {
            client.authenticated = true;
            return simple('OK');
          }
          return errorReply('WRONGPASS invalid username-password pair or user is disabled.');
        }
        return errorReply('ERR wrong number of arguments for \'auth\' command');
      }
      if (config.password !== null && !client.authenticated) {
        return errorReply('NOAUTH Authentication required.');
      }
      switch (name) {
        case 'PING':
          return args.length === 0 ? simple('PONG') : bulk(args[0]);
        case 'SELECT': {
          const index = Number(args[0]);
          if (!Number.isInteger(index) || index < 0 || index >= config.databases) {
            return errorReply('ERR DB index is out of range');
          }
          client.database = index;
          return simple('OK');
        }
        case 'SET': {
          strings(client.database).set(String(args[0]), String(args[1] ?? ''));
          return simple('OK');
        }
        case 'GET': {
          const value = strings(client.database).get(String(args[0]));
          return bulk(value === undefined ? null : value);
        }
        case 'DEL': {
          let removed = 0;
          for (const key of args) {
            const text = String(key);
            if (strings(client.database).delete(text)) removed += 1;
            if (hashes(client.database).delete(text)) removed += 1;
          }
          return integer(removed);
        }
        case 'EXISTS': {
          const text = String(args[0]);
          const found = strings(client.database).has(text) || hashes(client.database).has(text) ? 1 : 0;
          return integer(found);
        }
        case 'INCR': {
          const key = String(args[0]);
          const current = strings(client.database).get(key);
          const numeric = current === undefined ? 0 : Number(current);
          if (!Number.isFinite(numeric)) return errorReply('ERR value is not an integer or out of range');
          const next = numeric + 1;
          strings(client.database).set(key, String(next));
          return integer(next);
        }
        case 'HSET': {
          const key = String(args[0]);
          if (args.length < 3 || (args.length - 1) % 2 !== 0) return errorReply('ERR wrong number of arguments for \'hset\' command');
          let hash = hashes(client.database).get(key);
          if (hash === undefined) {
            hash = new Map();
            hashes(client.database).set(key, hash);
          }
          let added = 0;
          for (let index = 1; index < args.length; index += 2) {
            if (!hash.has(String(args[index]))) added += 1;
            hash.set(String(args[index]), String(args[index + 1] ?? ''));
          }
          return integer(added);
        }
        case 'HGET': {
          const hash = hashes(client.database).get(String(args[0]));
          const value = hash === undefined ? undefined : hash.get(String(args[1]));
          return bulk(value === undefined ? null : value);
        }
        case 'HGETALL': {
          const hash = hashes(client.database).get(String(args[0]));
          if (hash === undefined) return array([]);
          const entries = [];
          for (const [field, value] of hash.entries()) {
            entries.push(bulk(field), bulk(value));
          }
          return array(entries);
        }
        case 'ECHO':
          return bulk(args[0] === undefined ? '' : args[0]);
        case 'TYPE': {
          const text = String(args[0]);
          if (strings(client.database).has(text)) return simple('string');
          if (hashes(client.database).has(text)) return simple('hash');
          return simple('none');
        }
        case 'DBSIZE':
          return integer(strings(client.database).size + hashes(client.database).size);
        case 'KEYS': {
          const pattern = args[0] === undefined ? '*' : String(args[0]);
          const matcher = globToRegExp(pattern);
          const keys = new Set([...strings(client.database).keys(), ...hashes(client.database).keys()]);
          return array([...keys].filter((key) => matcher.test(key)).sort().map((key) => bulk(key)));
        }
        case 'SCAN': {
          const pattern = args.length >= 4 && String(args[2]).toUpperCase() === 'MATCH' ? String(args[3]) : '*';
          const matcher = globToRegExp(pattern);
          const keys = new Set([...strings(client.database).keys(), ...hashes(client.database).keys()]);
          const matched = [...keys].filter((key) => matcher.test(key)).sort();
          return array([bulk('0'), array(matched.map((key) => bulk(key)))]);
        }
        case 'INFO':
          return bulk(`# Server\r\nredis_version:${config.version}\r\nredis_mode:standalone\r\n# Clients\r\nconnected_clients:1\r\n`);
        default:
          return errorReply(`ERR unknown command '${String(words[0] ?? '')}', with args beginning with: ${args.map((arg) => `'${arg}'`).join(', ')}`);
      }
    };

    socket.on('data', (chunk) => {
      client.buffer = client.buffer.length === 0 ? chunk : Buffer.concat([client.buffer, chunk]);
      while (true) {
        const request = parseRequest(client.buffer, 0);
        if (request === null) return;
        client.buffer = client.buffer.subarray(request.next);
        const reply = handle(request.words);
        if (reply !== null) write(reply);
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : config.port;
      resolve({
        host: config.host,
        port,
        config,
        close() {
          return new Promise((done) => {
            for (const socket of sockets) {
              try {
                socket.destroy();
              } catch (ignored) {
                // Best-effort teardown of test sockets.
              }
            }
            sockets.clear();
            server.close(() => done());
          });
        },
      });
    });
  });
}
// @AI-End fK3cD 20261022 DSH
