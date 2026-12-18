/**
 * Redis driver for the dsh-database-tools bundle.
 *
 * No third-party client is used: this module ships a small RESP2/RESP3-aware
 * client on top of `node:net` / `node:tls`. It supports AUTH (with or without an
 * ACL user), SELECT, PING, any command, ERROR replies, and composite replies
 * (arrays, sets, maps) which are returned as JSON text in a single cell.
 *
 * `Session.execute` receives ONE command already split by the Host; this driver
 * only tokenizes it (`parseCommand`), sends it, and shapes the reply.
 */

// @AI-Begin rS1aB 20261022 DSH
import net from 'node:net';
import tls from 'node:tls';

/** Driver type understood by `lib/drivers/index.js`. */
export const type = 'redis';

/** Redis sessions carry a `redis` kind; commands, not SQL. */
export const kind = 'redis';

/** Default TCP port pre-filled by the panel form. */
export const defaultPort = 6379;

/** Label used in every user-facing message of this driver. */
const LABEL = 'Redis';

/** Reply cell name used by the contract StatementResult. */
const REPLY_COLUMN = [{ name: 'reply', type: '' }];

/** CRLF delimiter used by the RESP wire protocol. */
const CRLF = Buffer.from('\r\n');

/** Maximum accepted database index for SELECT. */
const MAX_DATABASE_INDEX = 4096;
// @AI-End rS1aB 20261022 DSH

// @AI-Begin rS2bC 20261022 DSH
/**
 * Decode one backslash escape from a command line.
 * @param source - full command text.
 * @param start - index right after the backslash.
 * @returns the decoded text and the next index to read.
 */
function decodeEscape(source, start) {
  if (start >= source.length) return { value: '\\', next: start };
  const char = source[start];
  const simple = {
    n: '\n',
    r: '\r',
    t: '\t',
    b: '\b',
    a: '\x07',
    0: '\0',
    '\\': '\\',
    '"': '"',
    '\'': '\'',
  };
  if (char === 'x' || char === 'X') {
    const hex = source.slice(start + 1, start + 3);
    if (/^[0-9A-Fa-f]{2}$/u.test(hex)) {
      return { value: String.fromCharCode(Number.parseInt(hex, 16)), next: start + 3 };
    }
  }
  if (Object.prototype.hasOwnProperty.call(simple, char)) return { value: simple[char], next: start + 1 };
  return { value: char, next: start + 1 };
}

/**
 * Tokenize one Redis command line, honouring single and double quotes.
 *
 * A line that only carries a `#` comment yields an empty word list.
 * @param text - command text from the Host.
 * @returns the command words.
 */
function parseCommand(text) {
  const source = typeof text === 'string' ? text : '';
  if (/^\s*#/u.test(source)) return [];
  const words = [];
  let current = '';
  let quote = '';
  let hasToken = false;
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (quote === '') {
      if (char === ' ' || char === '\t' || char === '\r' || char === '\n') {
        if (hasToken) {
          words.push(current);
          current = '';
          hasToken = false;
        }
        index += 1;
        continue;
      }
      if (char === '"' || char === '\'') {
        quote = char;
        hasToken = true;
        index += 1;
        continue;
      }
      if (char === '\\') {
        const decoded = decodeEscape(source, index + 1);
        current += decoded.value;
        hasToken = true;
        index = decoded.next;
        continue;
      }
      current += char;
      hasToken = true;
      index += 1;
      continue;
    }
    if (char === quote) {
      quote = '';
      index += 1;
      continue;
    }
    if (char === '\\') {
      const decoded = decodeEscape(source, index + 1);
      current += decoded.value;
      index = decoded.next;
      continue;
    }
    current += char;
    index += 1;
  }
  if (quote !== '') {
    throw new Error(`Redis 命令解析失败：${quote === '"' ? '双引号' : '单引号'}未闭合，请补全引号后重试。`);
  }
  if (hasToken) words.push(current);
  return words;
}

/**
 * Encode one command as a RESP array of bulk strings.
 * @param words - command words.
 * @returns the wire payload.
 */
function encodeCommand(words) {
  const parts = [`*${words.length}\r\n`];
  for (const word of words) {
    const value = typeof word === 'string' ? word : String(word);
    parts.push(`$${Buffer.byteLength(value, 'utf8')}\r\n`, value, '\r\n');
  }
  return Buffer.from(parts.join(''), 'utf8');
}
// @AI-End rS2bC 20261022 DSH

// @AI-Begin rS3cD 20261022 DSH
/**
 * Whether a parsed value is a Redis error reply.
 * @param value - parsed reply value.
 * @returns true for error replies.
 */
function isRedisError(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.prototype.hasOwnProperty.call(value, 'redisError');
}

/**
 * Recursively normalize a parsed reply into JSON-friendly values.
 * @param value - parsed reply value.
 * @returns the normalized value.
 */
function shapeValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((entry) => shapeValue(entry));
  if (isRedisError(value)) return `(error) ${String(value.redisError)}`;
  const shaped = {};
  for (const [key, entry] of Object.entries(value)) shaped[key] = shapeValue(entry);
  return shaped;
}

/**
 * Parse one RESP reply from the front of a buffer.
 *
 * Supports RESP2 (`+`, `-`, `:`, `$`, `*`) and the RESP3 markers a Redis 6+
 * server may emit (`_`, `,`, `#`, `(`, `=`, `%`, `~`, `>`, `|`, `!`).
 * @param buffer - accumulated socket data.
 * @param offset - parse offset inside the buffer.
 * @returns `{ value, next }`, or null when more bytes are needed.
 */
function parseReply(buffer, offset) {
  if (offset >= buffer.length) return null;
  const marker = String.fromCharCode(buffer[offset]);
  const lineEnd = buffer.indexOf(CRLF, offset + 1);
  if (lineEnd === -1) return null;
  const line = buffer.toString('utf8', offset + 1, lineEnd);
  const next = lineEnd + 2;
  switch (marker) {
    case '+':
      return { value: line, next };
    case '-':
      return { value: { redisError: line }, next };
    case ':':
    case ',':
      return { value: Number(line), next };
    case '#':
      return { value: line === 't', next };
    case '(':
      return { value: line, next };
    case '_':
      return { value: null, next };
    case '$': {
      const length = Number(line);
      if (!Number.isFinite(length) || length < 0) return { value: null, next };
      if (buffer.length < next + length + 2) return null;
      return { value: buffer.toString('utf8', next, next + length), next: next + length + 2 };
    }
    case '=': {
      const length = Number(line);
      if (!Number.isFinite(length) || length < 0) return { value: null, next };
      if (buffer.length < next + length + 2) return null;
      const raw = buffer.toString('utf8', next, next + length);
      return { value: /^[a-z]{3}:/u.test(raw) ? raw.slice(4) : raw, next: next + length + 2 };
    }
    case '!': {
      const length = Number(line);
      if (!Number.isFinite(length) || length < 0) return { value: { redisError: 'unknown error' }, next };
      if (buffer.length < next + length + 2) return null;
      return { value: { redisError: buffer.toString('utf8', next, next + length) }, next: next + length + 2 };
    }
    case '*':
    case '~':
    case '>': {
      const count = Number(line);
      if (!Number.isFinite(count) || count < 0) return { value: null, next };
      const items = [];
      let cursor = next;
      for (let index = 0; index < count; index += 1) {
        const child = parseReply(buffer, cursor);
        if (child === null) return null;
        items.push(child.value);
        cursor = child.next;
      }
      return { value: items, next: cursor };
    }
    case '%': {
      const count = Number(line);
      if (!Number.isFinite(count) || count < 0) return { value: null, next };
      const entries = [];
      let cursor = next;
      for (let index = 0; index < count * 2; index += 1) {
        const child = parseReply(buffer, cursor);
        if (child === null) return null;
        entries.push(child.value);
        cursor = child.next;
      }
      const object = {};
      for (let index = 0; index < entries.length; index += 2) {
        object[String(entries[index])] = shapeValue(entries[index + 1]);
      }
      return { value: object, next: cursor };
    }
    case '|': {
      const count = Number(line);
      if (!Number.isFinite(count) || count < 0) return parseReply(buffer, next);
      let cursor = next;
      for (let index = 0; index < count * 2; index += 1) {
        const child = parseReply(buffer, cursor);
        if (child === null) return null;
        cursor = child.next;
      }
      return parseReply(buffer, cursor);
    }
    default:
      return { value: { redisError: `无法解析的响应类型 ${marker}：${line}` }, next };
  }
}
// @AI-End rS3cD 20261022 DSH

// @AI-Begin rS4dE 20261022 DSH
/**
 * Read the message of an arbitrary thrown value.
 * @param error - thrown value.
 * @returns the message text.
 */
function messageOf(error) {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Error raised when the session is used after close/timeout.
 * @param detail - optional Chinese suffix.
 * @returns the error with code DSH_DB_REDIS_CLOSED.
 */
function closedError(detail) {
  const error = new Error(`Redis 连接已关闭${detail === undefined || detail === '' ? '' : `（${detail}）`}，请重新执行。`);
  error.code = 'DSH_DB_REDIS_CLOSED';
  return error;
}

/**
 * Normalize one connection record into connection settings.
 * @param connection - raw ConnectionRecord (never contains the password).
 * @returns normalized settings.
 */
function normalizeRecord(connection) {
  const record = typeof connection === 'object' && connection !== null ? connection : {};
  const rawHost = typeof record.host === 'string' ? record.host.trim() : '';
  const host = rawHost === '' ? '127.0.0.1' : rawHost;
  const rawPort = record.port === undefined || record.port === null || record.port === '' ? defaultPort : record.port;
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`连接记录无效：Redis 端口必须是 1-65535 的整数（当前值：${String(rawPort)}）。请在面板中修正端口后重试。`);
  }
  const rawDatabase = typeof record.database === 'string' ? record.database.trim() : '';
  const databaseIndex = rawDatabase === '' ? 0 : Number(rawDatabase);
  if (!Number.isInteger(databaseIndex) || databaseIndex < 0 || databaseIndex > MAX_DATABASE_INDEX) {
    throw new Error(`连接记录无效：Redis 数据库序号必须是 0-${MAX_DATABASE_INDEX} 的整数（当前值：${rawDatabase}）。请在面板中修正库序号。`);
  }
  return {
    host,
    port,
    user: typeof record.user === 'string' ? record.user.trim() : '',
    database: rawDatabase,
    databaseIndex,
    options: typeof record.options === 'object' && record.options !== null ? record.options : {},
  };
}

/**
 * Normalize plugin options into bounded limits.
 * @param options - raw `{ maxRows, timeoutMs }` plugin options.
 * @returns bounded limits.
 */
function normalizeOptions(options) {
  const source = typeof options === 'object' && options !== null ? options : {};
  return {
    maxRows: Number.isFinite(source.maxRows) ? Math.min(5000, Math.max(1, Math.trunc(source.maxRows))) : 200,
    timeoutMs: Number.isFinite(source.timeoutMs) ? Math.min(300000, Math.max(1000, Math.trunc(source.timeoutMs))) : 30000,
  };
}
// @AI-End rS4dE 20261022 DSH

// @AI-Begin rS5eF 20261022 DSH
/**
 * Wrap one socket failure into a Chinese actionable connect error.
 * @param error - socket error.
 * @param record - normalized connection settings.
 * @returns the wrapped error.
 */
function connectError(error, record) {
  const wrapped = new Error(
    `连接 ${LABEL} 失败（${record.host}:${record.port}）：${messageOf(error)}。请检查主机、端口、网络连通性${record.options.ssl === true ? '与 TLS 证书' : ''}。`,
  );
  wrapped.code = 'DSH_DB_CONNECT_ERROR';
  wrapped.cause = error;
  return wrapped;
}

/**
 * Open the TCP (or TLS) socket for one Redis connection.
 * @param record - normalized connection settings.
 * @param timeoutMs - connect timeout in milliseconds.
 * @returns the connected socket.
 */
function openSocket(record, timeoutMs) {
  return new Promise((resolve, reject) => {
    const secure = record.options.ssl === true;
    let settled = false;
    let socket;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        if (socket !== undefined) socket.destroy();
      } catch (ignored) {
        // The timeout error below is what the caller must see.
      }
      const error = new Error(
        `连接 ${LABEL} 超时（${timeoutMs}ms）：${record.host}:${record.port}。请检查主机、端口与网络，或提高 timeoutMs。`,
      );
      error.code = 'DSH_DB_TIMEOUT';
      error.dshTimeout = true;
      reject(error);
    }, timeoutMs);
    const onReady = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(socket);
    };
    const onError = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        if (socket !== undefined) socket.destroy();
      } catch (ignored) {
        // The wrapped connect error below is what the caller must see.
      }
      reject(connectError(error, record));
    };
    const cleanup = () => {
      clearTimeout(timer);
      if (socket === undefined) return;
      socket.removeListener(secure ? 'secureConnect' : 'connect', onReady);
      socket.removeListener('error', onError);
    };
    try {
      socket = secure
        ? tls.connect({
          host: record.host,
          port: record.port,
          servername: net.isIP(record.host) === 0 ? record.host : undefined,
          rejectUnauthorized: record.options.sslRejectUnauthorized !== false,
        })
        : net.connect({ host: record.host, port: record.port });
    } catch (error) {
      settled = true;
      clearTimeout(timer);
      reject(connectError(error, record));
      return;
    }
    socket.setNoDelay(true);
    socket.once(secure ? 'secureConnect' : 'connect', onReady);
    socket.once('error', onError);
  });
}
// @AI-End rS5eF 20261022 DSH

// @AI-Begin rS6fG 20261022 DSH
/**
 * Build the RESP channel around one connected socket.
 *
 * The channel serializes commands (one pending reply at a time), rejects the
 * pending command when the socket dies, and destroys the socket on timeout.
 * @param socket - connected socket.
 * @returns `{ send, close, isClosed, reason }`.
 */
function createChannel(socket) {
  let buffer = Buffer.alloc(0);
  let pending = null;
  let closed = false;
  let reason = '';

  const rejectPending = (error) => {
    if (pending === null) return;
    const entry = pending;
    pending = null;
    if (entry.timer !== null) clearTimeout(entry.timer);
    entry.reject(error);
  };

  const markClosed = (text) => {
    if (closed) return;
    closed = true;
    reason = text;
    rejectPending(closedError(text));
  };

  const consume = () => {
    while (pending !== null) {
      const parsed = parseReply(buffer, 0);
      if (parsed === null) return;
      buffer = buffer.subarray(parsed.next);
      const entry = pending;
      pending = null;
      if (entry.timer !== null) clearTimeout(entry.timer);
      if (isRedisError(parsed.value)) {
        const error = new Error(String(parsed.value.redisError));
        error.code = 'DSH_DB_REDIS_ERROR';
        entry.reject(error);
      } else {
        entry.resolve(shapeValue(parsed.value));
      }
    }
  };

  socket.on('data', (chunk) => {
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
    consume();
  });
  socket.on('error', (error) => markClosed(messageOf(error)));
  socket.on('end', () => markClosed('服务端关闭了连接'));
  socket.on('close', () => markClosed('服务端关闭了连接'));

  const send = (words, timeoutMs) => {
    if (closed) throw closedError(reason);
    if (pending !== null) throw new Error('Redis 连接正忙，请等待上一条命令完成后再执行。');
    const payload = encodeCommand(words);
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, timer: null };
      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          if (pending !== entry) return;
          pending = null;
          closed = true;
          reason = '命令超时';
          try {
            socket.destroy();
          } catch (ignored) {
            // The timeout error below is what the caller must see.
          }
          const error = new Error(`Redis 命令超时（${timeoutMs}ms），已关闭连接，请缩短命令或提高 timeoutMs。`);
          error.code = 'DSH_DB_TIMEOUT';
          error.dshTimeout = true;
          reject(error);
        }, timeoutMs);
      }
      pending = entry;
      try {
        socket.write(payload, (error) => {
          if (error === null || error === undefined) return;
          if (pending !== entry) return;
          pending = null;
          if (entry.timer !== null) clearTimeout(entry.timer);
          reject(new Error(`Redis 命令发送失败：${messageOf(error)}`));
        });
      } catch (error) {
        pending = null;
        if (entry.timer !== null) clearTimeout(entry.timer);
        reject(new Error(`Redis 命令发送失败：${messageOf(error)}`));
      }
    });
  };

  const close = () => {
    if (closed) {
      try {
        socket.destroy();
      } catch (ignored) {
        // Closing twice must stay silent by contract.
      }
      return;
    }
    closed = true;
    reason = '客户端关闭';
    rejectPending(closedError(reason));
    try {
      socket.destroy();
    } catch (ignored) {
      // Closing must stay silent by contract.
    }
  };

  return {
    send,
    close,
    isClosed: () => closed,
    reason: () => reason,
  };
}
// @AI-End rS6fG 20261022 DSH

// @AI-Begin rS7gH 20261022 DSH
/**
 * Read `redis_version` from INFO, degraded to '' when it cannot be read.
 * @param channel - RESP channel.
 * @param timeoutMs - probe timeout in milliseconds.
 * @returns the version string.
 */
async function probeVersion(channel, timeoutMs) {
  try {
    const reply = await channel.send(['INFO', 'server'], Math.min(timeoutMs, 5000));
    if (typeof reply !== 'string') return '';
    const match = /(?:^|\r?\n)redis_version:([^\r\n]+)/u.exec(reply);
    return match === null ? '' : match[1].trim();
  } catch (error) {
    if (error !== null && error !== undefined && error.dshTimeout === true) throw error;
    return '';
  }
}

/**
 * Wrap one command failure into a Chinese actionable error.
 * @param error - channel error.
 * @returns the wrapped error.
 */
function commandError(error) {
  const detail = messageOf(error);
  let hint = '';
  if (detail.includes('NOAUTH')) hint = '（连接尚未认证，请为该连接配置密码）';
  else if (detail.includes('WRONGPASS') || detail.includes('invalid password')) hint = '（Redis 密码或 ACL 用户名不正确）';
  const wrapped = new Error(`Redis 命令执行失败：${detail}${hint}`);
  wrapped.code = error !== null && error !== undefined && typeof error.code === 'string' ? error.code : 'DSH_DB_REDIS_ERROR';
  wrapped.cause = error;
  return wrapped;
}

/**
 * Execute one Redis command and shape the contract StatementResult.
 *
 * Scalar replies become one text cell; arrays, maps and sets are serialized as
 * JSON text in the same cell, so the panel can render them without a table.
 * @param channel - RESP channel.
 * @param statement - one command line.
 * @param execOptions - optional `{ maxRows, timeoutMs }` overrides.
 * @param runtime - bounded plugin options.
 * @returns the StatementResult.
 */
async function executeStatement(channel, statement, execOptions, runtime) {
  if (channel.isClosed()) throw closedError(channel.reason());
  const text = typeof statement === 'string' ? statement.trim() : '';
  let words;
  try {
    words = parseCommand(text);
  } catch (error) {
    const wrapped = new Error(messageOf(error));
    wrapped.code = 'DSH_DB_INVALID_COMMAND';
    throw wrapped;
  }
  if (words.length === 0) {
    const error = new Error('Redis 命令为空，未执行。');
    error.code = 'DSH_DB_EMPTY_STATEMENT';
    throw error;
  }
  const source = typeof execOptions === 'object' && execOptions !== null ? execOptions : {};
  const maxRows = Number.isFinite(source.maxRows)
    ? Math.min(5000, Math.max(1, Math.trunc(source.maxRows)))
    : runtime.maxRows;
  const timeoutMs = Number.isFinite(source.timeoutMs)
    ? Math.min(300000, Math.max(1000, Math.trunc(source.timeoutMs)))
    : runtime.timeoutMs;
  const startedAt = Date.now();
  let reply;
  try {
    reply = await channel.send(words, timeoutMs);
  } catch (error) {
    if (error !== null && error !== undefined && error.dshTimeout === true) throw error;
    if (error !== null && error !== undefined && error.code === 'DSH_DB_REDIS_CLOSED') throw error;
    throw commandError(error);
  }
  const durationMs = Date.now() - startedAt;
  let rows;
  let truncated = false;
  let message;
  if (Array.isArray(reply)) {
    truncated = reply.length > maxRows;
    const items = truncated ? reply.slice(0, maxRows) : reply;
    rows = [[JSON.stringify(items)]];
    message = `返回 ${reply.length} 项${truncated ? '（已截断）' : ''}`;
  } else if (reply === null) {
    rows = [[null]];
    message = '空回复（nil）';
  } else if (typeof reply === 'object') {
    const keys = Object.keys(reply);
    rows = [[JSON.stringify(reply)]];
    message = `返回 ${keys.length} 个字段`;
  } else {
    rows = [[String(reply)]];
    message = 'OK';
  }
  return {
    sql: text,
    kind: 'command',
    columns: REPLY_COLUMN.map((column) => ({ name: column.name, type: column.type })),
    rows,
    rowCount: rows.length,
    affectedRows: null,
    truncated,
    durationMs,
    message,
  };
}
// @AI-End rS7gH 20261022 DSH

// @AI-Begin rS8hI 20261022 DSH
/**
 * Build the contract session object around one RESP channel.
 * @param channel - RESP channel.
 * @param runtime - bounded plugin options.
 * @param serverVersion - probed server version ('' when unknown).
 * @returns the Session.
 */
function buildSession(channel, runtime, serverVersion) {
  return {
    kind,
    serverVersion,
    execute(statement, execOptions) {
      return executeStatement(channel, statement, execOptions, runtime);
    },
    listTables() {
      return Promise.resolve([]);
    },
    describeTable() {
      return Promise.resolve([]);
    },
    close() {
      channel.close();
      return Promise.resolve();
    },
  };
}

/**
 * Wrap one AUTH failure into a Chinese actionable error.
 * @param error - channel error.
 * @returns the wrapped error.
 */
function authError(error) {
  const wrapped = new Error(
    `Redis 认证失败（AUTH）：${messageOf(error)}。请检查 Redis 密码与 ACL 用户名是否正确，并确认该连接已保存密码。`,
  );
  wrapped.code = 'DSH_DB_REDIS_AUTH';
  wrapped.cause = error;
  return wrapped;
}

/**
 * Wrap one SELECT failure into a Chinese actionable error.
 * @param error - channel error.
 * @param record - normalized connection settings.
 * @returns the wrapped error.
 */
function selectError(error, record) {
  const wrapped = new Error(
    `Redis 切换数据库失败（SELECT ${record.databaseIndex}）：${messageOf(error)}。请确认库序号在服务端 databases 配置范围内。`,
  );
  wrapped.code = 'DSH_DB_REDIS_SELECT';
  wrapped.cause = error;
  return wrapped;
}
// @AI-End rS8hI 20261022 DSH

// @AI-Begin rS9iJ 20261022 DSH
/**
 * Open one Redis connection and wrap it into a session.
 * @param connection - ConnectionRecord without password.
 * @param secret - resolved password ('' when none is configured).
 * @param options - plugin options `{ maxRows, timeoutMs }`.
 * @returns the connected Session.
 */
export async function connect(connection, secret, options) {
  const record = normalizeRecord(connection);
  const runtime = normalizeOptions(options);
  const password = typeof secret === 'string' ? secret : '';
  const socket = await openSocket(record, runtime.timeoutMs);
  const channel = createChannel(socket);
  try {
    if (password !== '') {
      const authWords = record.user === '' ? ['AUTH', password] : ['AUTH', record.user, password];
      try {
        await channel.send(authWords, runtime.timeoutMs);
      } catch (error) {
        throw authError(error);
      }
    }
    if (record.databaseIndex > 0) {
      try {
        await channel.send(['SELECT', String(record.databaseIndex)], runtime.timeoutMs);
      } catch (error) {
        throw selectError(error, record);
      }
    }
    const serverVersion = await probeVersion(channel, runtime.timeoutMs);
    return buildSession(channel, runtime, serverVersion);
  } catch (error) {
    channel.close();
    throw error;
  }
}
// @AI-End rS9iJ 20261022 DSH
