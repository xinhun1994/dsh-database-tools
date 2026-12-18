// @AI-Begin aX8p3 20261022 DSH
/**
 * Host half of the dsh-database-tools bundle.
 *
 * The plugin gives the model five tools (`db_list_connections`,
 * `db_test_connection`, `db_query`, `db_execute`, `db_schema`) and the same
 * operations as loopback-only HTTP routes under `/api/dsh-database-tools`, which
 * is what the sidebar panel calls. Connections default to read-only: a write
 * statement needs `allowWrite === true` on the connection *and* an explicit
 * confirmation from the caller.
 *
 * Every tool and route goes through the same pipeline: resolve the connection,
 * split the script, pre-check *every* statement with the shared read-only policy,
 * then execute in order and stop at the first failure. Everything the plugin
 * owns is registered as an effect, so unloading the row closes the routes and any
 * session that is still open.
 *
 * @module dsh-database-tools
 */

import { createRequire } from 'node:module';
import {
  DRIVER_LABELS,
  DRIVER_PORTS,
  DRIVER_TYPES,
  createSession,
  describeDrivers,
  normalizeType,
} from './lib/drivers/index.js';
import {
  formatConnectionLine,
  formatDuration,
  formatRunText,
  normalizeStatementResult,
} from './lib/format.js';
import { assertAllowed } from './lib/policy.js';
import { splitStatements } from './lib/script.js';
import { StoreError, createConnectionStore, resolveConnectionsFile } from './lib/store.js';
// @AI-Begin mK2p9 20261023 DSH
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createDumpManager,
  normalizeTableAction,
  parseDumpDir,
  parseDumpFile,
  parseIdentifierList,
  resolveDumpDir,
} from './lib/dm-dump.js';

/** Absolute plugin directory, used to look for a vendored DM client. */
const PLUGIN_ROOT = dirname(fileURLToPath(import.meta.url));
// @AI-End mK2p9 20261023 DSH

/** Plugin name used in logs and in the health payload. */
export const name = 'database-tools';

/** Services required before the tools and routes can mount. */
export const inject = ['tools', 'webServer', 'credentials'];

/** Route prefix shared by every HTTP entry point of this bundle. */
const ROUTES_PREFIX = '/api/dsh-database-tools';

/** Largest accepted JSON request body. */
const MAX_BODY_BYTES = 1024 * 1024;

/** Bundle version reported by the health route. */
const VERSION = (() => {
  try {
    const require = createRequire(import.meta.url);
    const version = require('./package.json').version;
    return typeof version === 'string' && version !== '' ? version : '0.0.0';
  } catch {
    return '0.0.0';
  }
})();
// @AI-End aX8p3 20261022 DSH

// @AI-Begin dC5m7 20261022 DSH
/** Resolved option defaults; every key is overridable in cordis.patch.yml. */
const DEFAULTS = {
  connectionsFile: '',
  maxRows: 200,
  timeoutMs: 30000,
  maxStatements: 50,
  allowWrite: false,
// @AI-Begin nX7q3 20261023 DSH
  dmBinDir: '',
  dmDumpDir: '',
  dmDumpTimeoutMs: 3600000,
// @AI-End nX7q3 20261023 DSH
};

/**
 * Read one trimmed string option.
 * @param value - raw config value.
 * @param fallback - value used for non-strings.
 * @returns the trimmed string.
 */
function stringOption(value, fallback) {
  return typeof value === 'string' ? value.trim() : fallback;
}

/**
 * Read one boolean option.
 * @param value - raw config value.
 * @param fallback - value used for non-booleans.
 * @returns the boolean.
 */
function booleanOption(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Read one bounded integer option.
 * @param value - raw config value.
 * @param min - inclusive lower bound.
 * @param max - inclusive upper bound.
 * @param fallback - value used for non-numbers.
 * @returns the bounded integer.
 */
function clampInt(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/**
 * Normalize the raw row config into resolved options.
 * @param config - raw row config from the Loader.
 * @returns the resolved options.
 */
function normalizeConfig(config) {
  const source = typeof config === 'object' && config !== null ? config : {};
  return {
    connectionsFile: resolveConnectionsFile(stringOption(source.connectionsFile, DEFAULTS.connectionsFile)),
    maxRows: clampInt(source.maxRows, 1, 5000, DEFAULTS.maxRows),
    timeoutMs: clampInt(source.timeoutMs, 1000, 300000, DEFAULTS.timeoutMs),
    maxStatements: clampInt(source.maxStatements, 1, 500, DEFAULTS.maxStatements),
    allowWrite: booleanOption(source.allowWrite, DEFAULTS.allowWrite),
// @AI-Begin pW4r8 20261023 DSH
    dmBinDir: stringOption(source.dmBinDir, DEFAULTS.dmBinDir),
    dmDumpDir: stringOption(source.dmDumpDir, DEFAULTS.dmDumpDir),
    dmDumpTimeoutMs: clampInt(source.dmDumpTimeoutMs, 1000, 86400000, DEFAULTS.dmDumpTimeoutMs),
// @AI-End pW4r8 20261023 DSH
  };
}
// @AI-End dC5m7 20261022 DSH

// @AI-Begin eK9v1 20261022 DSH
/**
 * Whether one value is a plain object (not null and not an array).
 * @param value - candidate value.
 * @returns true for plain objects.
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Turn one thrown value into a readable Chinese message.
 * @param error - thrown value.
 * @returns the message.
 */
function messageOf(error) {
  if (error instanceof Error && typeof error.message === 'string' && error.message !== '') return error.message;
  return String(error);
}

/**
 * A failure caused by the caller's input, carrying the HTTP status the routes
 * should answer with. Runtime database failures are reported through the
 * `RunResult` instead of being thrown.
 */
class RequestError extends Error {
  /**
   * @param message - Chinese, actionable message.
   * @param status - HTTP status code to answer with.
   */
  constructor(message, status = 400) {
    super(message);
    this.name = 'RequestError';
    this.status = status;
  }
}

/**
 * Read the driver type list, falling back to the documented five.
 * @returns the accepted driver types.
 */
function driverTypes() {
  return Array.isArray(DRIVER_TYPES) && DRIVER_TYPES.length > 0
    ? DRIVER_TYPES.slice()
    : ['dm', 'oracle', 'mysql', 'postgres', 'redis'];
}

/**
 * Read the driver port map.
 * @returns port defaults per driver type.
 */
function driverPorts() {
  return isPlainObject(DRIVER_PORTS) ? DRIVER_PORTS : {};
}

/**
 * Read the driver label map.
 * @returns Chinese labels per driver type.
 */
function driverLabels() {
  return isPlainObject(DRIVER_LABELS) ? DRIVER_LABELS : {};
}
// @AI-End eK9v1 20261022 DSH

// @AI-Begin iM4b7 20261022 DSH
/**
 * Normalize one driver statement result into the canonical shape.
 * @param raw - value returned by `Session.execute`.
 * @param sql - statement text that produced it.
 * @param maxRows - row budget used to trim a misbehaving driver.
 * @param kind - session kind (`sql` or `redis`).
 * @param fallbackDurationMs - measured duration used when the driver reports none.
 * @returns the canonical statement result.
 */
function shapeStatement(raw, sql, maxRows, kind, fallbackDurationMs) {
  const source = isPlainObject(raw) ? raw : {};
  const durationMs = Number.isFinite(source.durationMs) ? source.durationMs : fallbackDurationMs;
  const result = normalizeStatementResult({ ...source, durationMs }, { sql, maxRows, kind });
  if (result.message === '') {
    if (result.affectedRows !== null) result.message = '影响 ' + result.affectedRows + ' 行';
    else if (result.columns.length > 0) result.message = '返回 ' + result.rowCount + ' 行';
    else result.message = 'OK';
  }
  return result;
}

/**
 * Normalize `Session.listTables()` output.
 * @param raw - driver table list.
 * @returns the table rows.
 */
function normalizeTables(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((row) => {
    const value = isPlainObject(row) ? row : {};
    return {
      schema: typeof value.schema === 'string' ? value.schema : '',
      name: typeof value.name === 'string' ? value.name : String(value.name ?? ''),
      type: typeof value.type === 'string' && value.type !== '' ? value.type : 'table',
    };
  });
}

/**
 * Normalize `Session.describeTable()` output.
 * @param raw - driver column list.
 * @returns the column rows.
 */
function normalizeColumns(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((row) => {
    const value = isPlainObject(row) ? row : {};
    return {
      name: typeof value.name === 'string' ? value.name : String(value.name ?? ''),
      type: typeof value.type === 'string' ? value.type : '',
      nullable: value.nullable !== false,
      comment: typeof value.comment === 'string' ? value.comment : '',
    };
  });
}
// @AI-End iM4b7 20261022 DSH

// @AI-Begin lN7q2 20261022 DSH
/**
 * Open one driver session for a record, remembering it for shutdown.
 * @param state - plugin state.
 * @param connection - connection record without its password.
 * @returns the live session.
 * @throws RequestError when the driver module or the server is unavailable.
 */
async function openSession(state, connection) {
  const secret = await state.store.readSecret(connection);
  try {
    const session = await createSession(connection, secret, {
      maxRows: state.config.maxRows,
      timeoutMs: state.config.timeoutMs,
      maxStatements: state.config.maxStatements,
    });
    state.sessions.add(session);
    return session;
  } catch (error) {
    let message = messageOf(error);
    if (error !== null && typeof error === 'object' && error.code === 'DRIVER_UNAVAILABLE') {
      message = '缺少驱动依赖：' + message + '。请先在该插件目录执行 npm install 后重启 DSH。';
    }
    throw new RequestError(message, 502);
  }
}

/**
 * Close one session, swallowing every failure: a broken close must never mask the
 * result of the statements that already ran.
 * @param state - plugin state.
 * @param session - session to close.
 */
async function closeSession(state, session) {
  if (session === null || session === undefined) return;
  state.sessions.delete(session);
  if (typeof session.close !== 'function') return;
  try {
    await session.close();
  } catch (error) {
    state.logger?.warn?.('dsh-database-tools: 关闭连接失败：' + messageOf(error));
  }
}

/**
 * Check one statement against the connection's read/write policy. A rejection is
 * captured here so the caller can report which statements already ran; the policy
 * message itself is kept verbatim because it already names the next step.
 * @param statement - statement text.
 * @param connection - connection record.
 * @param mode - `'read'` or `'write'`.
 * @param kind - session kind (`sql` or `redis`).
 * @returns `{ allowed, reason }`.
 */
function checkStatement(statement, connection, mode, kind) {
  try {
    assertAllowed(statement, {
      connectionName: connection.name,
      allowWrite: connection.allowWrite === true,
      mode,
      kind,
    });
    return { allowed: true, reason: '' };
  } catch (error) {
    return { allowed: false, reason: messageOf(error) };
  }
}
// @AI-End lN7q2 20261022 DSH

// @AI-Begin oT3f6 20261022 DSH
/**
 * Resolve one connection by id or name.
 * @param state - plugin state.
 * @param reference - connection id or name.
 * @param scope - prefix used in the error message (tool or route name).
 * @returns the connection record.
 * @throws RequestError when the reference is missing or unknown.
 */
async function requireConnection(state, reference, scope) {
  const prefix = scope === '' ? '' : scope + '：';
  const value = typeof reference === 'string' ? reference.trim() : '';
  if (value === '') {
    throw new RequestError(prefix + '请提供连接 id 或名称（可先用 db_list_connections 查看可用连接）');
  }
  const connection = await state.store.get(value);
  if (connection === null) {
    throw new RequestError(prefix + '找不到连接「' + value + '」，先用 db_list_connections 查看可用连接', 404);
  }
  return connection;
}

/**
 * Run one script against one connection: split, pre-check every statement, then
 * execute in order and stop at the first failure.
 * @param state - plugin state.
 * @param request - `{ connectionRef, sql, maxRows, timeoutMs, mode }`.
 * @returns the run result (never throws for database-side failures).
 */
async function runScript(state, request) {
  const startedAt = Date.now();
  const mode = request.mode === 'write' ? 'write' : 'read';
  const sql = typeof request.sql === 'string' ? request.sql.trim() : '';
  if (sql === '') throw new RequestError('sql 不能为空，请提供要执行的 SQL 脚本');
  const connection = await requireConnection(state, request.connectionRef, '');
  const maxRows = clampInt(request.maxRows, 1, 5000, state.config.maxRows);
  const timeoutMs = clampInt(request.timeoutMs, 1000, 300000, state.config.timeoutMs);
  const kind = connection.type === 'redis' ? 'redis' : 'sql';
  const base = {
    ok: false,
    connectionId: connection.id,
    connectionName: connection.name,
    kind,
    results: [],
    durationMs: 0,
    warnings: [],
    failure: null,
    error: '',
  };
  let session;
  try {
    session = await openSession(state, connection);
  } catch (error) {
    const message = messageOf(error);
    return { ...base, durationMs: Date.now() - startedAt, failure: { index: 0, message }, error: message };
  }
  const results = [];
  const warnings = [];
  let failure = null;
  try {
    const statements = splitStatements(sql, kind === 'redis' ? 'redis' : connection.type);
    if (statements.length === 0) {
      throw new RequestError('脚本里没有可执行的语句（可能只有注释）');
    }
    if (statements.length > state.config.maxStatements) {
      throw new RequestError('脚本包含 ' + statements.length + ' 条语句，超过上限 ' + state.config.maxStatements + ' 条，请拆分后再执行');
    }
    for (let index = 0; index < statements.length; index += 1) {
      const verdict = checkStatement(statements[index], connection, mode, kind);
      if (verdict.allowed !== true) {
        const hint = typeof request.hint === 'string' ? request.hint : '';
        failure = { index, message: '第 ' + (index + 1) + ' 条语句被拒绝，本次未执行任何语句：' + verdict.reason + hint };
        break;
      }
    }
    if (failure === null) {
      for (let index = 0; index < statements.length; index += 1) {
        const statementStartedAt = Date.now();
        let raw;
        try {
          raw = await session.execute(statements[index], { maxRows, timeoutMs });
        } catch (error) {
          failure = { index, message: '第 ' + (index + 1) + ' 条语句执行失败：' + messageOf(error) };
          break;
        }
        results.push(shapeStatement(raw, statements[index], maxRows, kind, Date.now() - statementStartedAt));
      }
    }
  } finally {
    await closeSession(state, session);
  }
  if (failure !== null && results.length > 0) {
    const completed = '第 ' + (failure.index + 1) + ' 条语句失败后立即停止，已成功执行 ' + results.length + ' 条语句';
    warnings.push(completed);
    failure.message = failure.message + '（' + completed + '，其余语句未执行）';
  }
  return {
    ...base,
    ok: failure === null,
    results,
    durationMs: Date.now() - startedAt,
    warnings,
    failure,
    error: failure === null ? '' : failure.message,
  };
}

/**
 * Build the lightest probe statement for one driver type.
 * @param type - driver type.
 * @returns the probe text.
 */
function pingStatement(type) {
  if (type === 'redis') return 'PING';
  if (type === 'oracle' || type === 'dm') return 'SELECT 1 FROM DUAL';
  return 'SELECT 1';
}

/**
 * Connect, probe and close one connection to prove it works.
 * @param state - plugin state.
 * @param reference - connection id or name.
 * @returns `{ ok, connectionId, connectionName, message, serverVersion, latencyMs }`.
 * @throws RequestError when the connection cannot be opened.
 */
async function testConnection(state, reference) {
  const connection = await requireConnection(state, reference, '测试连接');
  const probe = pingStatement(connection.type);
  const startedAt = Date.now();
  const session = await openSession(state, connection);
  try {
    await session.execute(probe, { maxRows: 1, timeoutMs: Math.min(state.config.timeoutMs, 15000) });
    return {
      ok: true,
      connectionId: connection.id,
      connectionName: connection.name,
      message: '连接成功（探活语句：' + probe + '）',
      serverVersion: typeof session.serverVersion === 'string' ? session.serverVersion : '',
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    await closeSession(state, session);
  }
}

/**
 * Read the table list or the column list of one connection.
 * @param state - plugin state.
 * @param reference - connection id or name.
 * @param table - optional table name; empty strings list the tables.
 * @returns the schema payload.
 */
async function readSchema(state, reference, table) {
  const connection = await requireConnection(state, reference, '查看表结构');
  if (connection.type === 'redis') {
    throw new RequestError('Redis 连接没有表结构，请改用 db_query 执行 SCAN / TYPE / KEYS / HGETALL 等命令', 400);
  }
  const wanted = typeof table === 'string' ? table.trim() : '';
  const session = await openSession(state, connection);
  try {
    if (wanted !== '') {
      const columns = normalizeColumns(await session.describeTable(wanted));
      return {
        ok: true,
        connectionId: connection.id,
        connectionName: connection.name,
        kind: 'sql',
        table: wanted,
        columns,
        tables: [],
        truncated: false,
        total: columns.length,
      };
    }
    const tables = normalizeTables(await session.listTables());
    const truncated = tables.length > 200;
    return {
      ok: true,
      connectionId: connection.id,
      connectionName: connection.name,
      kind: 'sql',
      table: '',
      tables: truncated ? tables.slice(0, 200) : tables,
      columns: [],
      truncated,
      total: tables.length,
    };
  } finally {
    await closeSession(state, session);
  }
}
// @AI-End oT3f6 20261022 DSH

// @AI-Begin qA4c7 20261022 DSH
/**
 * Build one permissive object output schema (the registry still checks the root).
 * @param properties - declared properties.
 * @param required - required property names.
 * @returns a raw JSON Schema node.
 */
function outSchema(properties, required) {
  const node = { type: 'object', additionalProperties: true, properties };
  if (Array.isArray(required) && required.length > 0) node.required = required;
  return node;
}

/** Output schema fragment for one result column. */
const COLUMN_NODE = {
  type: 'object',
  additionalProperties: true,
  properties: { name: { type: 'string' }, type: { type: 'string' } },
};

/** Output schema fragment for one executed statement. */
const STATEMENT_NODE = {
  type: 'object',
  additionalProperties: true,
  properties: {
    sql: { type: 'string' },
    kind: { type: 'string' },
    columns: { type: 'array', items: COLUMN_NODE },
    rows: { type: 'array', items: { type: 'array' } },
    rowCount: { type: 'integer' },
    truncated: { type: 'boolean' },
    durationMs: { type: 'integer' },
    message: { type: 'string' },
  },
};

/** Output schema shared by db_query, db_execute and the `/execute` route. */
const RUN_SCHEMA = outSchema({
  ok: { type: 'boolean' },
  connectionId: { type: 'string' },
  connectionName: { type: 'string' },
  kind: { type: 'string' },
  results: { type: 'array', items: STATEMENT_NODE },
  durationMs: { type: 'integer' },
  warnings: { type: 'array', items: { type: 'string' } },
  error: { type: 'string' },
}, ['ok', 'results']);

/**
 * Render one run result for the model: a failed connection attempt has no
 * statement sections, so it gets a single-line explanation instead.
 * @param value - run result.
 * @returns the Chinese summary text.
 */
function renderRun(value) {
  const results = Array.isArray(value.results) ? value.results : [];
  if (results.length === 0) {
    const reason = typeof value.error === 'string' && value.error !== '' ? '：' + value.error : '';
    return (value.ok === true ? '✓ ' : '✗ ') + '连接「' + (value.connectionName ?? '') + '」'
      + (value.ok === true ? '没有执行任何语句' : '执行失败') + reason;
  }
  return formatRunText(value);
}
// @AI-End qA4c7 20261022 DSH

// @AI-Begin sE8g2 20261022 DSH
/** JSON response headers shared by every route. */
const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
};

/**
 * Write one JSON response.
 * @param res - Node response.
 * @param status - HTTP status code.
 * @param body - JSON-serializable body.
 */
function writeJson(res, status, body) {
  res.writeHead(status, JSON_HEADERS);
  res.end(JSON.stringify(body));
}

/**
 * Whether one IPv4 literal belongs to the 127/8 loopback range.
 * @param value - dotted-quad address.
 * @returns true for loopback.
 */
function isIPv4Loopback(value) {
  const parts = value.split('.');
  return parts.length === 4 && parts[0] === '127'
    && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

/**
 * Whether one socket address names the loopback range.
 * @param address - `req.socket.remoteAddress`.
 * @returns true for loopback.
 */
function isLoopbackAddress(address) {
  if (typeof address !== 'string') return false;
  const normalized = address.toLowerCase();
  if (normalized === '::1') return true;
  if (normalized.startsWith('::ffff:')) return isIPv4Loopback(normalized.slice(7));
  return isIPv4Loopback(normalized);
}

/**
 * Whether one hostname names the loopback authority.
 * @param hostname - URL hostname.
 * @returns true for loopback.
 */
function isLoopbackHostname(hostname) {
  if (hostname === 'localhost' || hostname === '[::1]') return true;
  return isIPv4Loopback(hostname);
}

/**
 * Request-level trust fence: a loopback socket AND a loopback Host header, plus
 * browser same-origin markers. `X-Forwarded-For` is never trusted.
 * @param req - Node request.
 * @returns true when the request may enter the database routes.
 */
function isTrustedRequest(req) {
  if (!isLoopbackAddress(req.socket === undefined ? undefined : req.socket.remoteAddress)) return false;
  const host = req.headers === undefined ? undefined : req.headers.host;
  if (typeof host !== 'string') return false;
  let hostUrl;
  try {
    hostUrl = new URL('http://' + host);
  } catch {
    return false;
  }
  if (!isLoopbackHostname(hostUrl.hostname)) return false;
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === hostUrl.host;
  } catch {
    return false;
  }
}

/**
 * Parse one request URL, defaulting to a bare origin so a malformed target never
 * throws inside a handler.
 * @param req - Node request.
 * @returns the parsed URL.
 */
function requestUrl(req) {
  try {
    return new URL(typeof req.url === 'string' ? req.url : '/', 'http://127.0.0.1');
  } catch {
    return new URL('/', 'http://127.0.0.1');
  }
}

/**
 * Read one bounded JSON request body.
 * @param req - Node request.
 * @param limitBytes - largest accepted body.
 * @returns `{ ok: true, body }` or `{ ok: false, status, error }`.
 */
function readJsonBody(req, limitBytes = MAX_BODY_BYTES) {
  return new Promise((resolve) => {
    if (typeof req.on !== 'function') {
      resolve({ ok: false, status: 400, error: '请求体无法读取' });
      return;
    }
    let size = 0;
    let settled = false;
    const chunks = [];
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limitBytes) {
        finish({ ok: false, status: 413, error: '请求体过大（上限 ' + Math.round(limitBytes / 1024) + ' KB）' });
        if (typeof req.destroy === 'function') req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      let parsed;
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        finish({ ok: false, status: 400, error: '请求体不是合法 JSON' });
        return;
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        finish({ ok: false, status: 400, error: '请求体必须是 JSON 对象' });
        return;
      }
      finish({ ok: true, body: parsed });
    });
    req.on('error', () => finish({ ok: false, status: 400, error: '请求体读取失败' }));
    req.on('aborted', () => finish({ ok: false, status: 400, error: '请求体读取中断' }));
  });
}
// @AI-End sE8g2 20261022 DSH

// @AI-Begin vF5k9 20261022 DSH
/**
 * Wrap one route handler with the loopback fence, the method check and the 500
 * fallback, so a single mistake can never take the web server down.
 * @param state - plugin state.
 * @param method - HTTP method the route accepts.
 * @param handler - async handler receiving `(req, res, url)`.
 * @returns the Node request handler.
 */
function guardRoute(state, method, handler) {
  return async (req, res) => {
    if (!isTrustedRequest(req)) {
      writeJson(res, 403, { ok: false, error: '仅允许本机回环访问（127.0.0.1 / localhost）' });
      return;
    }
    if (req.method !== method) {
      writeJson(res, 405, { ok: false, error: '方法不允许：' + String(req.method) + '，请改用 ' + method });
      return;
    }
    try {
      await handler(req, res, requestUrl(req));
    } catch (error) {
      const known = error instanceof RequestError || error instanceof StoreError;
      const status = known ? error.status : 500;
      state.logger?.warn?.('dsh-database-tools: ' + method + ' ' + String(req.url) + ' 失败：' + messageOf(error));
      try {
        if (res.writableEnded !== true) writeJson(res, status, { ok: false, error: messageOf(error) });
      } catch {
        // The socket may already be gone.
      }
    }
  };
}

/**
 * Handle `GET /api/dsh-database-tools/health`.
 * @param state - plugin state.
 * @param req - Node request.
 * @param res - Node response.
 */
async function handleHealth(state, req, res) {
  const connections = await state.store.list();
  const details = typeof describeDrivers === 'function' ? describeDrivers() : {};
  const drivers = {};
  for (const [type, row] of Object.entries(details)) {
    drivers[type] = row.presence === 'bundled' ? 'ready' : row.presence;
  }
  writeJson(res, 200, {
    ok: true,
    plugin: name,
    version: VERSION,
    uptimeMs: Date.now() - state.startedAt,
    connections: connections.length,
    drivers,
    driverDetails: details,
    store: state.store.file,
    warnings: state.store.warnings,
  });
}

/**
 * Handle `GET /api/dsh-database-tools/connections`.
 * @param state - plugin state.
 * @param req - Node request.
 * @param res - Node response.
 */
async function handleListConnections(state, req, res) {
  writeJson(res, 200, { ok: true, connections: await state.store.listPublic() });
}
// @AI-End vF5k9 20261022 DSH

// @AI-Begin wG3n6 20261022 DSH
/**
 * Normalize the `connection.type` alias a panel form may send.
 * @param input - partial connection from a request body.
 * @returns a shallow copy with the canonical type when it is recognized.
 */
function withCanonicalType(input) {
  if (!isPlainObject(input)) return input;
  const copy = { ...input };
  if (typeof copy.type === 'string') {
    const canonical = normalizeType(copy.type);
    if (canonical !== null) copy.type = canonical;
  }
  return copy;
}

/**
 * Handle `POST /api/dsh-database-tools/connections/save`.
 * @param state - plugin state.
 * @param req - Node request.
 * @param res - Node response.
 */
async function handleSaveConnection(state, req, res) {
  const parsed = await readJsonBody(req);
  if (parsed.ok !== true) {
    writeJson(res, parsed.status, { ok: false, error: parsed.error });
    return;
  }
  const body = parsed.body;
  if (!isPlainObject(body.connection)) {
    writeJson(res, 400, { ok: false, error: '请求体需要 { connection: {...}, password?: string }' });
    return;
  }
  const password = typeof body.password === 'string' ? body.password : '';
  const saved = await state.store.save(withCanonicalType(body.connection), {
    password,
    clearPassword: body.clearPassword === true,
  });
  writeJson(res, 200, { ok: true, created: saved.created, connection: saved.connection });
}

/**
 * Handle `POST /api/dsh-database-tools/connections/delete`.
 * @param state - plugin state.
 * @param req - Node request.
 * @param res - Node response.
 */
async function handleDeleteConnection(state, req, res) {
  const parsed = await readJsonBody(req);
  if (parsed.ok !== true) {
    writeJson(res, parsed.status, { ok: false, error: parsed.error });
    return;
  }
  const id = typeof parsed.body.id === 'string' ? parsed.body.id.trim() : '';
  if (id === '') {
    writeJson(res, 400, { ok: false, error: '请求体需要 { id: string }' });
    return;
  }
  const removed = await state.store.remove(id);
  writeJson(res, 200, { ok: true, removed });
}

/**
 * Handle `POST /api/dsh-database-tools/connections/test`. A failed test is still
 * an HTTP 200: the panel renders `{ ok: false, message }` inline.
 * @param state - plugin state.
 * @param req - Node request.
 * @param res - Node response.
 */
async function handleTestConnection(state, req, res) {
  const parsed = await readJsonBody(req);
  if (parsed.ok !== true) {
    writeJson(res, parsed.status, { ok: false, error: parsed.error });
    return;
  }
  const id = typeof parsed.body.id === 'string' ? parsed.body.id.trim() : '';
  if (id === '') {
    writeJson(res, 400, { ok: false, error: '请求体需要 { id: string }' });
    return;
  }
  try {
    writeJson(res, 200, await testConnection(state, id));
  } catch (error) {
    writeJson(res, 200, {
      ok: false,
      connectionId: id,
      connectionName: '',
      message: messageOf(error),
      serverVersion: '',
      latencyMs: 0,
    });
  }
}
// @AI-End wG3n6 20261022 DSH

// @AI-Begin xB7t1 20261022 DSH
/**
 * Handle `POST /api/dsh-database-tools/execute`. The panel decides the mode: a
 * write script may only run when the connection allows writes *and* the caller
 * explicitly confirmed, so `allowWrite` can never bypass the connection switch.
 * @param state - plugin state.
 * @param req - Node request.
 * @param res - Node response.
 */
async function handleExecute(state, req, res) {
  const parsed = await readJsonBody(req);
  if (parsed.ok !== true) {
    writeJson(res, parsed.status, { ok: false, error: parsed.error });
    return;
  }
  const body = parsed.body;
  const reference = typeof body.connectionId === 'string' ? body.connectionId.trim() : '';
  if (reference === '') {
    writeJson(res, 400, { ok: false, error: '请求体需要 { connectionId: string, sql: string }' });
    return;
  }
  const connection = await state.store.get(reference);
  if (connection === null) {
    writeJson(res, 404, { ok: false, error: '找不到连接「' + reference + '」' });
    return;
  }
  const mode = body.allowWrite === true && connection.allowWrite === true ? 'write' : 'read';
  const run = await runScript(state, {
    connectionRef: connection.id,
    sql: body.sql,
    maxRows: body.maxRows,
    timeoutMs: body.timeoutMs,
    mode,
    hint: '（写语句需要连接开启「允许写操作」，并由面板的「执行写脚本」按钮二次确认后重试）',
  });
  writeJson(res, 200, run);
}

/**
 * Handle `GET /api/dsh-database-tools/schema`.
 * @param state - plugin state.
 * @param req - Node request.
 * @param res - Node response.
 * @param url - parsed request URL.
 */
async function handleSchema(state, req, res, url) {
  const id = (url.searchParams.get('id') ?? '').trim();
  if (id === '') {
    writeJson(res, 400, { ok: false, error: '缺少查询参数 id（连接 id）' });
    return;
  }
  try {
    writeJson(res, 200, await readSchema(state, id, url.searchParams.get('table') ?? ''));
  } catch (error) {
    const status = error instanceof RequestError ? error.status : 500;
    if (status === 404) {
      writeJson(res, 404, { ok: false, error: messageOf(error) });
      return;
    }
    writeJson(res, 200, { ok: false, error: messageOf(error), tables: [], columns: [] });
  }
}

/**
 * Handle `GET /api/dsh-database-tools/password`. The password value itself is
 * never part of any answer.
 * @param state - plugin state.
 * @param req - Node request.
 * @param res - Node response.
 * @param url - parsed request URL.
 */
async function handlePasswordStatus(state, req, res, url) {
  const id = (url.searchParams.get('id') ?? '').trim();
  if (id === '') {
    writeJson(res, 400, { ok: false, error: '缺少查询参数 id（连接 id）' });
    return;
  }
  const status = await state.store.passwordStatus(id);
  if (status === null) {
    writeJson(res, 404, { ok: false, error: '找不到连接「' + id + '」' });
    return;
  }
  writeJson(res, 200, { ok: true, configured: status.configured, writable: status.writable, source: status.source });
}
// @AI-End xB7t1 20261022 DSH

// @AI-Begin uV6s9 20261022 DSH
/**
 * Map one public connection onto the tool output shape; the projection is explicit
 * so a password value can never leak through a spread.
 * @param row - public connection from the store.
 * @returns the tool-facing connection row.
 */
function toToolConnection(row) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    label: row.typeLabel,
    typeLabel: row.typeLabel,
    host: row.host,
    port: row.port,
    database: row.database,
    schema: row.schema,
    user: row.user,
    allowWrite: row.allowWrite,
    passwordConfigured: row.passwordConfigured,
    note: row.note,
  };
}

/**
 * Render the connection list for the model.
 * @param value - `db_list_connections` output.
 * @returns the Chinese summary text.
 */
function renderConnections(value) {
  const rows = Array.isArray(value.connections) ? value.connections : [];
  if (rows.length === 0) {
    return '还没有配置任何数据库连接。请在侧栏「数据库连接」面板里新增连接，或让用户先在面板中维护连接清单。';
  }
  const lines = ['共 ' + rows.length + ' 个连接：'];
  for (const row of rows) lines.push('- ' + formatConnectionLine(row) + '（id=' + row.id + '）');
  return lines.join('\n');
}

/**
 * Render one connection test result for the model.
 * @param value - `db_test_connection` output.
 * @returns the Chinese summary text.
 */
function renderTestConnection(value) {
  return '✓ 连接「' + value.connectionName + '」可用'
    + '\n服务器版本：' + (value.serverVersion === '' ? '(未知)' : value.serverVersion)
    + '\n耗时：' + formatDuration(value.latencyMs)
    + '\n' + (value.message ?? '');
}

/**
 * Render one schema payload for the model.
 * @param value - `db_schema` output.
 * @returns the Chinese summary text.
 */
function renderSchema(value) {
  const tables = Array.isArray(value.tables) ? value.tables : [];
  const columns = Array.isArray(value.columns) ? value.columns : [];
  if (columns.length > 0) {
    const lines = ['表「' + value.table + '」共 ' + columns.length + ' 列：'];
    for (const column of columns) {
      lines.push('- ' + column.name + ' ' + column.type
        + (column.nullable === false ? ' NOT NULL' : '')
        + (column.comment === '' ? '' : '  -- ' + column.comment));
    }
    return lines.join('\n');
  }
  if (tables.length === 0) return '连接「' + value.connectionName + '」里没有表或视图。';
  const lines = ['连接「' + value.connectionName + '」共 ' + (value.total ?? tables.length) + ' 个表/视图'
    + (value.truncated === true ? '（只显示前 200 个）' : '') + '：'];
  for (const table of tables) lines.push('- ' + (table.schema === '' ? '' : table.schema + '.') + table.name + '（' + table.type + '）');
  return lines.join('\n');
}

/**
 * Build the connection-listing and connection-test tools.
 * @param state - plugin state.
 * @returns the tool definitions.
 */
function buildConnectionTools(state) {
  return [
    {
      name: 'db_list_connections',
      description: '列出已配置的数据库连接（达梦/Oracle/MySQL/PostgreSQL/Redis），每条显示类型、地址、库名、是否允许写操作、密码是否已配置。不会返回密码本身。',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: {
        schema: outSchema({
          connections: {
            type: 'array',
            items: outSchema({
              id: { type: 'string' },
              name: { type: 'string' },
              type: { type: 'string' },
              label: { type: 'string' },
              typeLabel: { type: 'string' },
              host: { type: 'string' },
              port: { type: 'integer' },
              database: { type: 'string' },
              schema: { type: 'string' },
              user: { type: 'string' },
              allowWrite: { type: 'boolean' },
              passwordConfigured: { type: 'boolean' },
              note: { type: 'string' },
            }, ['id', 'name', 'type']),
          },
        }, ['connections']),
        render: (_args, value) => [{ type: 'text', text: renderConnections(value) }],
      },
      isConcurrencySafe: () => false,
      async execute() {
        const rows = await state.store.listPublic();
        return { connections: rows.map(toToolConnection) };
      },
    },
    {
      name: 'db_test_connection',
      description: '测试一个连接是否可用（连上后用最轻的探活语句：SELECT 1 / SELECT 1 FROM DUAL / PING），返回连接耗时和服务器版本。不执行用户的 SQL。账号提示：Oracle 的 SYS 必须带 SYSDBA 身份（插件会自动使用），达梦的超级管理员是 SYSDBA（SYS 是内置账号，不能登录）。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['connection'],
        properties: {
          connection: { type: 'string', description: '连接 id 或名称（大小写不敏感）' },
        },
      },
      output: {
        schema: outSchema({
          ok: { type: 'boolean' },
          connectionId: { type: 'string' },
          connectionName: { type: 'string' },
          message: { type: 'string' },
          serverVersion: { type: 'string' },
          latencyMs: { type: 'integer' },
        }, ['ok', 'connectionId']),
        render: (_args, value) => [{ type: 'text', text: renderTestConnection(value) }],
      },
      isConcurrencySafe: () => false,
      async execute(args) {
        return testConnection(state, args.connection);
      },
    },
  ];
}
// @AI-End uV6s9 20261022 DSH

// @AI-Begin yH2w4 20261022 DSH
/**
 * Build the two execution tools. They share the run result shape, so the same
 * renderer serves both; a rejected statement is thrown so the model cannot mistake
 * it for a successful run.
 * @param state - plugin state.
 * @returns the tool definitions.
 */
function buildExecutionTools(state) {
  const sharedProperties = {
    connection: { type: 'string', description: '连接 id 或名称（大小写不敏感）' },
    sql: { type: 'string', description: 'SQL 脚本，可分多条语句（按分号切分；Oracle/达梦的 PL/SQL 块以单独一行 / 结束）。Redis 连接时一行一条命令，# 或 -- 开头为注释。' },
    maxRows: { type: 'integer', description: '单条语句最多返回的行数（1–5000），默认取插件配置（200）' },
  };
  return [
    {
      name: 'db_query',
      description: '在只读模式下执行 SQL 脚本（或多行 Redis 命令），返回每条语句的列、行、影响行数和耗时。只允许读语句/只读命令，任何写语句会被整体拒绝并提示改用 db_execute。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['connection', 'sql'],
        properties: sharedProperties,
      },
      output: {
        schema: RUN_SCHEMA,
        render: (_args, value) => [{ type: 'text', text: renderRun(value) }],
      },
      isConcurrencySafe: () => false,
      async execute(args) {
        const run = await runScript(state, {
          connectionRef: args.connection,
          sql: args.sql,
          maxRows: args.maxRows,
          timeoutMs: state.config.timeoutMs,
          mode: 'read',
          hint: '（db_query 只读：如确需写操作请改用 db_execute，并让该连接开启「允许写操作」）',
        });
        if (run.ok !== true) throw new Error(run.error === '' ? '查询失败' : run.error);
        return run;
      },
    },
    {
      name: 'db_execute',
      description: '执行写脚本（INSERT/UPDATE/DELETE/DDL、Redis 写命令等）。要求连接已开启「允许写操作」且本次调用 confirm=true，否则直接拒绝。语句按分号切分后顺序执行，任一条失败立即停止并返回已完成的结果。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['connection', 'sql', 'confirm'],
        properties: {
          ...sharedProperties,
          confirm: { type: 'boolean', description: '必须为 true，表示已确认要真正修改数据；否则拒绝执行' },
        },
      },
      output: {
        schema: RUN_SCHEMA,
        render: (_args, value) => [{ type: 'text', text: renderRun(value) }],
      },
      isConcurrencySafe: () => false,
      async execute(args) {
        const connection = await requireConnection(state, args.connection, '执行写脚本');
        if (connection.allowWrite !== true) {
          throw new Error('连接「' + connection.name + '」是只读的，不能执行写脚本。请在侧栏数据库面板里编辑该连接并开启「允许写操作」后重试。');
        }
        if (args.confirm !== true) {
          throw new Error('执行写脚本需要显式确认：把 confirm 设为 true 后重试（会真正修改「' + connection.name + '」的数据）。');
        }
        const run = await runScript(state, {
          connectionRef: connection.id,
          sql: args.sql,
          maxRows: args.maxRows,
          timeoutMs: state.config.timeoutMs,
          mode: 'write',
        });
        if (run.ok !== true) throw new Error(run.error === '' ? '执行失败' : run.error);
        return run;
      },
    },
  ];
}
// @AI-End yH2w4 20261022 DSH

// @AI-Begin jR9z5 20261022 DSH
/**
 * Build the schema-inspection tool definition.
 * @param state - plugin state.
 * @returns the tool definition.
 */
function buildSchemaTool(state) {
  return {
    name: 'db_schema',
    description: '查看库结构：不传 table 时列出表/视图清单（最多 200 个）；传 table 时列出该表的列（名称、类型、是否可空、注释）。Redis 连接不支持，请改用 db_query 执行 SCAN / TYPE 等命令。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['connection'],
      properties: {
        connection: { type: 'string', description: '连接 id 或名称（大小写不敏感）' },
        table: { type: 'string', description: '可选表名；留空列出表/视图清单' },
      },
    },
    output: {
      schema: outSchema({
        ok: { type: 'boolean' },
        connectionId: { type: 'string' },
        connectionName: { type: 'string' },
        table: { type: 'string' },
        truncated: { type: 'boolean' },
        total: { type: 'integer' },
        tables: {
          type: 'array',
          items: outSchema({
            schema: { type: 'string' },
            name: { type: 'string' },
            type: { type: 'string' },
          }, ['name']),
        },
        columns: {
          type: 'array',
          items: outSchema({
            name: { type: 'string' },
            type: { type: 'string' },
            nullable: { type: 'boolean' },
            comment: { type: 'string' },
          }, ['name']),
        },
      }, ['ok']),
      render: (_args, value) => [{ type: 'text', text: renderSchema(value) }],
    },
    isConcurrencySafe: () => false,
    async execute(args) {
      return readSchema(state, args.connection, args.table);
    },
  };
}
// @AI-End jR9z5 20261022 DSH

// @AI-Begin uW5cP 20261023 DSH
/**
 * Resolve one connection that must speak Dameng.
 * @param state - plugin state.
 * @param reference - connection id or name.
 * @returns the connection record.
 * @throws RequestError when the connection is unknown or not a DM connection.
 */
async function requireDmConnection(state, reference) {
  const connection = await requireConnection(state, reference, 'dmp');
  if (connection.type !== 'dm') {
    throw new RequestError('只有达梦连接支持 dmp 导出 / 导入，连接「' + connection.name + '」的类型是 ' + connection.type, 400);
  }
  return connection;
}

/**
 * Map one dump failure to an HTTP status.
 * @param error - thrown value.
 * @returns the status code.
 */
function dumpStatusOf(error) {
  if (error instanceof RequestError) return error.status;
  const code = error !== null && typeof error === 'object' ? error.code : '';
  if (code === 'DM_TOOL_MISSING' || code === 'DM_DUMP_BUSY') return 409;
  if (code === 'DM_DUMP_INVALID') return 400;
  return 500;
}

/**
 * Build a default dmp file name for one connection.
 * @param connection - connection record.
 * @param kind - `export` or `import`.
 * @returns the file name.
 */
function defaultDumpFile(connection, kind) {
  const safe = String(connection.name).replace(/[\\/:*?"<>|]/g, '_').trim() || 'dump';
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  return safe + '_' + (kind === 'import' ? 'import_' : '') + stamp + '.dmp';
}

/**
 * Handle `GET /api/dsh-database-tools/dm/dump/status`.
 * @param state - plugin state.
 * @param req - Node request.
 * @param res - Node response.
 */
async function handleDmDumpStatus(state, req, res) {
  const tools = state.dump.detect();
  writeJson(res, 200, {
    ok: true,
    tools: {
      ready: tools.ready === true,
      binDir: tools.binDir,
      dexp: tools.dexp,
      dimp: tools.dimp,
      missing: Array.isArray(tools.missing) ? tools.missing : [],
      searched: Array.isArray(tools.searched) ? tools.searched : [],
    },
    dumpDir: state.dump.dumpDir,
    jobs: state.dump.list(),
  });
}

/**
 * Shared start path for the export/import routes.
 * @param state - plugin state.
 * @param kind - `export` or `import`.
 * @param body - parsed request body.
 * @param res - Node response.
 */
async function startDmDump(state, kind, body, res) {
  const connection = await requireDmConnection(state, body.connectionId);
  const password = await state.store.readSecret(connection);
  if (password === '') {
    throw new RequestError('连接「' + connection.name + '」没有配置密码，dmp 工具需要密码登录，请先编辑连接填写密码', 400);
  }
  const dirInput = typeof body.directory === 'string' && body.directory.trim() !== '' ? body.directory : state.dump.dumpDir;
  const parsedDir = parseDumpDir(dirInput);
  if (parsedDir.ok !== true) throw new RequestError(parsedDir.error, 400);
  const parsedFile = parseDumpFile(body.file);
  if (parsedFile.ok !== true) throw new RequestError(parsedFile.error, 400);
  const file = parsedFile.name === '' ? defaultDumpFile(connection, kind) : parsedFile.name;
  const schemas = parseIdentifierList(body.schemas, 'Schema 列表');
  if (schemas.ok !== true) throw new RequestError(schemas.error, 400);
  const tables = parseIdentifierList(body.tables, '表列表');
  if (tables.ok !== true) throw new RequestError(tables.error, 400);
  const logName = typeof body.log === 'string' && body.log.trim() !== ''
    ? body.log.trim().replace(/[\\/:*?"<>|]/g, '_')
    : file.replace(/\.dmp$/i, '') + '.log';
  const mode = kind === 'export'
    ? String(body.mode ?? (schemas.list.length > 0 ? 'schema' : tables.list.length > 0 ? 'table' : 'full'))
    : String(body.mode ?? 'all');
  if (kind === 'export' && mode === 'schema' && schemas.list.length === 0) {
    throw new RequestError('按 Schema 导出需要至少填写一个 Schema 名', 400);
  }
  if (kind === 'export' && mode === 'table' && tables.list.length === 0) {
    throw new RequestError('按表导出需要至少填写一个表名', 400);
  }
  if (kind === 'import') {
    if (connection.allowWrite !== true) {
      throw new RequestError('连接「' + connection.name + '」没有开启写权限，导入 dmp 会写数据，请先编辑连接勾选「允许写操作」', 403);
    }
    if (body.confirm !== true) {
      throw new RequestError('导入 dmp 会修改数据库，请在面板里确认后再提交（confirm: true）', 400);
    }
  }
  const job = state.dump.start({
    kind,
    connection,
    password,
    options: {
      directory: parsedDir.dir,
      file,
      log: logName,
      schemas: mode === 'full' || mode === 'all' ? [] : schemas.list,
      tables: mode === 'all' ? [] : tables.list,
      full: mode === 'full',
      tableExistsAction: kind === 'import' ? normalizeTableAction(body.tableExistsAction) : '',
    },
  });
  writeJson(res, 202, { ok: true, job });
}

/**
 * Wrap one dump start so tool/validation failures keep their status code.
 * @param state - plugin state.
 * @param kind - `export` or `import`.
 * @param req - Node request.
 * @param res - Node response.
 */
async function handleDmDumpStart(state, kind, req, res) {
  const parsed = await readJsonBody(req);
  if (parsed.ok !== true) {
    writeJson(res, parsed.status, { ok: false, error: parsed.error });
    return;
  }
  try {
    await startDmDump(state, kind, parsed.body, res);
  } catch (error) {
    writeJson(res, dumpStatusOf(error), {
      ok: false,
      error: messageOf(error),
      code: error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : '',
      details: error !== null && typeof error === 'object' ? error.details ?? null : null,
    });
  }
}

/**
 * Handle `POST /api/dsh-database-tools/dm/dump/cancel`.
 * @param state - plugin state.
 * @param req - Node request.
 * @param res - Node response.
 */
async function handleDmDumpCancel(state, req, res) {
  const parsed = await readJsonBody(req);
  if (parsed.ok !== true) {
    writeJson(res, parsed.status, { ok: false, error: parsed.error });
    return;
  }
  const id = typeof parsed.body.id === 'string' ? parsed.body.id.trim() : '';
  if (id === '') {
    writeJson(res, 400, { ok: false, error: '请求体需要 { id: string }' });
    return;
  }
  const job = state.dump.cancel(id);
  if (job === null) {
    writeJson(res, 404, { ok: false, error: '找不到 dmp 任务「' + id + '」' });
    return;
  }
  writeJson(res, 200, { ok: true, job });
}
// @AI-End uW5cP 20261023 DSH

// @AI-Begin cD2m8 20261022 DSH
/**
// @AI-Begin tN8w2 20261023 DSH
 * Build the twelve route registrations (eight JSON/DB routes plus four Dameng
 * dmp routes). Handlers are wrapped with `guardRoute` so every one of them
 * enforces the same loopback fence, method check and 500 fallback.
// @AI-End tN8w2 20261023 DSH
 * @param state - plugin state.
 * @returns `{ name, path, handler }` rows.
 */
function buildRoutes(state) {
  return [
    { name: 'health', path: ROUTES_PREFIX + '/health', handler: guardRoute(state, 'GET', (req, res) => handleHealth(state, req, res)) },
    { name: 'connections', path: ROUTES_PREFIX + '/connections', handler: guardRoute(state, 'GET', (req, res) => handleListConnections(state, req, res)) },
    { name: 'connections-save', path: ROUTES_PREFIX + '/connections/save', handler: guardRoute(state, 'POST', (req, res) => handleSaveConnection(state, req, res)) },
    { name: 'connections-delete', path: ROUTES_PREFIX + '/connections/delete', handler: guardRoute(state, 'POST', (req, res) => handleDeleteConnection(state, req, res)) },
    { name: 'connections-test', path: ROUTES_PREFIX + '/connections/test', handler: guardRoute(state, 'POST', (req, res) => handleTestConnection(state, req, res)) },
    { name: 'execute', path: ROUTES_PREFIX + '/execute', handler: guardRoute(state, 'POST', (req, res) => handleExecute(state, req, res)) },
    { name: 'schema', path: ROUTES_PREFIX + '/schema', handler: guardRoute(state, 'GET', (req, res, url) => handleSchema(state, req, res, url)) },
    { name: 'password', path: ROUTES_PREFIX + '/password', handler: guardRoute(state, 'GET', (req, res, url) => handlePasswordStatus(state, req, res, url)) },
// @AI-Begin qY6s1 20261023 DSH
    { name: 'dm-dump-status', path: ROUTES_PREFIX + '/dm/dump/status', handler: guardRoute(state, 'GET', (req, res) => handleDmDumpStatus(state, req, res)) },
    { name: 'dm-dump-export', path: ROUTES_PREFIX + '/dm/dump/export', handler: guardRoute(state, 'POST', (req, res) => handleDmDumpStart(state, 'export', req, res)) },
    { name: 'dm-dump-import', path: ROUTES_PREFIX + '/dm/dump/import', handler: guardRoute(state, 'POST', (req, res) => handleDmDumpStart(state, 'import', req, res)) },
    { name: 'dm-dump-cancel', path: ROUTES_PREFIX + '/dm/dump/cancel', handler: guardRoute(state, 'POST', (req, res) => handleDmDumpCancel(state, req, res)) },
// @AI-End qY6s1 20261023 DSH
  ];
}

/**
 * Read the plugin logger, tolerating a Host context without one (tests).
 * @param ctx - Host context.
 * @returns the logger, or null.
 */
function loggerOf(ctx) {
  const logger = ctx === null || ctx === undefined ? undefined : ctx.logger;
  return logger === undefined || logger === null ? null : logger;
}

/**
 * Read the credential service, tolerating a Host context without one.
 * @param ctx - Host context.
 * @returns the service, or null.
 */
function credentialsOf(ctx) {
  if (ctx === null || ctx === undefined || typeof ctx.get !== 'function') return null;
  const service = ctx.get('credentials');
  return service === undefined || service === null ? null : service;
}

/**
// @AI-Begin uP1x4 20261023 DSH
 * Host plugin entry: build the connection store, register the five tools, mount
 * the twelve routes as effects, and close every live session on unload.
// @AI-End uP1x4 20261023 DSH
 * @param ctx - Host context carrying `tools`, `webServer` and `credentials`.
 * @param config - raw row config from the Loader.
 */
export function apply(ctx, config) {
  const options = normalizeConfig(config);
  const logger = loggerOf(ctx);
  const store = createConnectionStore({
    file: options.connectionsFile,
    credentials: credentialsOf(ctx),
    types: driverTypes(),
    ports: driverPorts(),
    labels: driverLabels(),
    defaultAllowWrite: options.allowWrite,
    logger,
  });
  const state = {
    ctx,
    config: options,
    store,
    logger,
    sessions: new Set(),
    startedAt: Date.now(),
// @AI-Begin rT9u5 20261023 DSH
    dump: createDumpManager({
      pluginRoot: PLUGIN_ROOT,
      binDir: options.dmBinDir,
      dumpDir: resolveDumpDir({ configured: options.dmDumpDir, pluginRoot: PLUGIN_ROOT, storeFile: options.connectionsFile }),
      storeFile: options.connectionsFile,
      logger,
      maxRuntimeMs: options.dmDumpTimeoutMs,
// @AI-End rT9u5 20261023 DSH
    }),
  };
  for (const definition of buildConnectionTools(state)) ctx.tools.register(definition);
  for (const definition of buildExecutionTools(state)) ctx.tools.register(definition);
  ctx.tools.register(buildSchemaTool(state));
  for (const route of buildRoutes(state)) {
    ctx.effect(
      () => ctx.webServer.register({ kind: 'exact', path: route.path, handler: route.handler }),
      'database-tools: ' + route.name + ' route',
    );
  }
  ctx.effect(() => () => {
    try {
// @AI-Begin sM3v7 20261023 DSH
      state.dump.dispose();
    } catch {
      // A failed dump shutdown must not leave sessions open.
// @AI-End sM3v7 20261023 DSH
    }
    for (const session of state.sessions) {
      try {
        const closing = session.close === undefined ? undefined : session.close();
        if (closing !== undefined && closing !== null && typeof closing.catch === 'function') closing.catch(() => {});
      } catch {
        // A broken close must not stop the remaining ones.
      }
    }
    state.sessions.clear();
  }, 'database-tools: open sessions');
}
// @AI-End cD2m8 20261022 DSH
