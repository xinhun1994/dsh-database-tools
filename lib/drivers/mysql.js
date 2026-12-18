/**
 * MySQL driver for the dsh-database-tools bundle.
 *
 * `mysql2/promise` is imported lazily: a missing optional dependency only
 * breaks MySQL connections (DRIVER_UNAVAILABLE plus a Chinese install hint)
 * instead of the whole plugin. Every thrown error is Chinese, actionable, and
 * never contains the password.
 */

// @AI-Begin mQ1aZ 20261022 DSH
/** Driver type understood by `lib/drivers/index.js`. */
export const type = 'mysql';

/** SQL drivers all use the `sql` session kind. */
export const kind = 'sql';

/** Default TCP port pre-filled by the panel form. */
export const defaultPort = 3306;

/** Label used in every user-facing message of this driver. */
const LABEL = 'MySQL';

/** Statement keywords that always produce a result set. */
const QUERY_KEYWORDS = new Set(['select', 'show', 'describe', 'desc', 'explain', 'with', 'values', 'table']);

/** Statement keywords that only change the schema. */
const DDL_KEYWORDS = new Set(['create', 'alter', 'drop', 'truncate', 'rename', 'comment']);

/** mysql2 protocol type codes mapped to readable column type names. */
const TYPE_CODES = new Map([
  [0, 'DECIMAL'],
  [1, 'TINY'],
  [2, 'SHORT'],
  [3, 'LONG'],
  [4, 'FLOAT'],
  [5, 'DOUBLE'],
  [6, 'NULL'],
  [7, 'TIMESTAMP'],
  [8, 'LONGLONG'],
  [9, 'INT24'],
  [10, 'DATE'],
  [11, 'TIME'],
  [12, 'DATETIME'],
  [13, 'YEAR'],
  [14, 'NEWDATE'],
  [15, 'VARCHAR'],
  [16, 'BIT'],
  [245, 'JSON'],
  [246, 'NEWDECIMAL'],
  [247, 'ENUM'],
  [248, 'SET'],
  [249, 'TINY_BLOB'],
  [250, 'MEDIUM_BLOB'],
  [251, 'LONG_BLOB'],
  [252, 'BLOB'],
  [253, 'VAR_STRING'],
  [254, 'STRING'],
  [255, 'GEOMETRY'],
]);

/** Cached `mysql2/promise` module, resolved on the first connect. */
let mysqlModule = null;
// @AI-End mQ1aZ 20261022 DSH

// @AI-Begin mQ2bY 20261022 DSH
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
    throw new Error(`连接记录无效：MySQL 端口必须是 1-65535 的整数（当前值：${String(rawPort)}）。请在面板中修正端口后重试。`);
  }
  return {
    host,
    port,
    user: typeof record.user === 'string' ? record.user.trim() : '',
    database: typeof record.database === 'string' ? record.database.trim() : '',
    schema: typeof record.schema === 'string' ? record.schema.trim() : '',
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

/**
 * Race one driver promise against a timeout.
 * @param promise - driver promise to await.
 * @param timeoutMs - timeout in milliseconds; 0 or negative disables it.
 * @param onTimeout - cleanup executed before the timeout rejection (destroy).
 * @param action - Chinese action name used in the timeout message.
 * @returns the driver result.
 */
function withTimeout(promise, timeoutMs, onTimeout, action) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;
  let timer = null;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      try {
        onTimeout();
      } catch (ignored) {
        // The timeout itself must win even if cleanup fails.
      }
      const error = new Error(`${LABEL} ${action}超时（${timeoutMs}ms），已关闭连接，请缩短语句或提高 timeoutMs。`);
      error.code = 'DSH_DB_TIMEOUT';
      error.dshTimeout = true;
      reject(error);
    }, timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}
// @AI-End mQ2bY 20261022 DSH

// @AI-Begin mQ3cX 20261022 DSH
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
 * Wrap one connection failure into a Chinese actionable error.
 * @param error - driver error.
 * @param record - normalized connection settings.
 * @returns the wrapped error.
 */
function connectError(error, record) {
  if (error !== null && error !== undefined && error.code === 'DRIVER_UNAVAILABLE') return error;
  const wrapped = new Error(
    `连接 ${LABEL} 失败（${record.host}:${record.port}）：${messageOf(error)}。请检查主机、端口、网络连通性、用户名和密码。`,
  );
  wrapped.code = error !== null && error !== undefined && typeof error.code === 'string' ? error.code : 'DSH_DB_CONNECT_ERROR';
  wrapped.cause = error;
  return wrapped;
}

/**
 * Wrap one statement failure into a Chinese actionable error.
 * @param error - driver error.
 * @returns the wrapped error.
 */
function statementError(error) {
  if (error !== null && error !== undefined && error.dshTimeout === true) return error;
  const wrapped = new Error(`${LABEL} 语句执行失败：${messageOf(error)}`);
  wrapped.code = error !== null && error !== undefined && typeof error.code === 'string' ? error.code : 'DSH_DB_STATEMENT_ERROR';
  wrapped.cause = error;
  return wrapped;
}

/**
 * Build the DRIVER_UNAVAILABLE error raised when mysql2 is not installed.
 * @param cause - original import failure when available.
 * @returns the error with code DRIVER_UNAVAILABLE.
 */
function driverUnavailable(cause) {
  const detail = cause === undefined || cause === null ? '' : `原始错误：${messageOf(cause)}`;
  const error = new Error(
    `缺少 MySQL 驱动依赖 mysql2：请在插件目录 dsh-database-tools 下执行 npm install mysql2 后重启 DSH。${detail}`,
  );
  error.code = 'DRIVER_UNAVAILABLE';
  error.cause = cause;
  return error;
}

/**
 * Load and cache `mysql2/promise`.
 * @returns the mysql2 promise API.
 */
async function loadMysql() {
  if (mysqlModule !== null) return mysqlModule;
  let namespace;
  try {
    namespace = await import('mysql2/promise');
  } catch (error) {
    throw driverUnavailable(error);
  }
  const candidate = namespace.default !== undefined && namespace.default !== null ? namespace.default : namespace;
  const api = typeof candidate.createConnection === 'function' ? candidate : namespace;
  if (typeof api.createConnection !== 'function') throw driverUnavailable();
  mysqlModule = api;
  return api;
}
// @AI-End mQ3cX 20261022 DSH

// @AI-Begin mQ4dW 20261022 DSH
/**
 * Classify one statement for the StatementResult kind field.
 * @param sql - trimmed statement text.
 * @returns 'query', 'update' or 'ddl'.
 */
function classifyStatement(sql) {
  const match = /^[A-Za-z]+/.exec(sql);
  const keyword = match === null ? '' : match[0].toLowerCase();
  if (QUERY_KEYWORDS.has(keyword)) return 'query';
  if (DDL_KEYWORDS.has(keyword)) return 'ddl';
  return 'update';
}

/**
 * Convert mysql2 result fields into contract columns.
 * @param fields - mysql2 field packets.
 * @returns columns as `{ name, type }`.
 */
function toColumns(fields) {
  return fields.map((field) => {
    const code = Number(field.type);
    const name = TYPE_CODES.get(code);
    return { name: String(field.name ?? ''), type: name === undefined ? '' : name };
  });
}

/**
 * Read the server version, degraded to '' when it cannot be read.
 * @param state - session state.
 * @param timeoutMs - probe timeout in milliseconds.
 * @returns the version string.
 */
async function probeVersion(state, timeoutMs) {
  try {
    const result = await withTimeout(
      state.connection.query({ sql: 'SELECT VERSION() AS version', timeout: timeoutMs }),
      timeoutMs,
      () => destroyConnection(state, '版本探测超时'),
      '版本探测',
    );
    const rows = Array.isArray(result) ? result[0] : [];
    const value = Array.isArray(rows) && rows.length > 0 ? rows[0].version : '';
    return value === null || value === undefined ? '' : String(value);
  } catch (error) {
    if (error !== null && error !== undefined && error.dshTimeout === true) throw error;
    return '';
  }
}
// @AI-End mQ4dW 20261022 DSH

// @AI-Begin mQ5eV 20261022 DSH
/**
 * Throw when the session was already closed.
 * @param state - session state.
 */
function ensureOpen(state) {
  if (state.closed) {
    const error = new Error(`MySQL 连接已关闭${state.reason === '' ? '' : `（${state.reason}）`}，请重新执行。`);
    error.code = 'DSH_DB_CLOSED';
    throw error;
  }
  if (state.connection === null) {
    const error = new Error('MySQL 连接不可用，请重新执行。');
    error.code = 'DSH_DB_CLOSED';
    throw error;
  }
}

/**
 * Forget and destroy the live connection, keeping close() idempotent.
 * @param state - session state.
 * @param reason - Chinese reason recorded for later errors.
 */
function destroyConnection(state, reason) {
  const connection = state.connection;
  state.connection = null;
  state.closed = true;
  state.reason = reason;
  if (connection === null) return;
  try {
    connection.destroy();
  } catch (ignored) {
    // Destroying an already broken socket must never mask the real error.
  }
}
// @AI-End mQ5eV 20261022 DSH

// @AI-Begin mQ6fU 20261022 DSH
/**
 * Execute one SQL statement and shape the contract StatementResult.
 * @param state - session state.
 * @param statement - SQL text (already split by the Host).
 * @param execOptions - optional `{ maxRows, timeoutMs }` overrides.
 * @returns the StatementResult.
 */
async function executeStatement(state, statement, execOptions) {
  ensureOpen(state);
  const sql = typeof statement === 'string' ? statement.trim() : '';
  if (sql === '') {
    const error = new Error('SQL 语句为空，未执行。');
    error.code = 'DSH_DB_EMPTY_STATEMENT';
    throw error;
  }
  const source = typeof execOptions === 'object' && execOptions !== null ? execOptions : {};
  const maxRows = Number.isFinite(source.maxRows)
    ? Math.min(5000, Math.max(1, Math.trunc(source.maxRows)))
    : state.runtime.maxRows;
  const timeoutMs = Number.isFinite(source.timeoutMs)
    ? Math.min(300000, Math.max(1000, Math.trunc(source.timeoutMs)))
    : state.runtime.timeoutMs;
  const startedAt = Date.now();
  let result;
  try {
    result = await withTimeout(
      state.connection.query({ sql, timeout: timeoutMs, rowsAsArray: true }),
      timeoutMs,
      () => destroyConnection(state, '语句超时'),
      '语句执行',
    );
  } catch (error) {
    throw statementError(error);
  }
  const durationMs = Date.now() - startedAt;
  const first = Array.isArray(result) ? result[0] : undefined;
  const fields = Array.isArray(result) && Array.isArray(result[1]) ? result[1] : [];
  if (Array.isArray(first)) {
    const columns = toColumns(fields);
    const allRows = first;
    const truncated = allRows.length > maxRows;
    const rows = truncated ? allRows.slice(0, maxRows) : allRows;
    return {
      sql,
      kind: 'query',
      columns,
      rows,
      rowCount: rows.length,
      affectedRows: null,
      truncated,
      durationMs,
      message: truncated ? `返回 ${rows.length} 行（已截断，共 ${allRows.length} 行）` : `返回 ${rows.length} 行`,
    };
  }
  const header = typeof first === 'object' && first !== null ? first : {};
  const affected = Number.isFinite(header.affectedRows) ? header.affectedRows : null;
  const statementKind = classifyStatement(sql);
  return {
    sql,
    kind: statementKind,
    columns: [],
    rows: [],
    rowCount: 0,
    affectedRows: affected,
    truncated: false,
    durationMs,
    message: statementKind === 'ddl' ? 'OK' : affected === null ? 'OK' : `影响 ${affected} 行`,
  };
}
// @AI-End mQ6fU 20261022 DSH

// @AI-Begin mQ7gS 20261022 DSH
/**
 * Escape one SQL literal through mysql2.
 * @param state - session state.
 * @param value - value to escape.
 * @returns the escaped literal.
 */
function escapeValue(state, value) {
  try {
    return state.mysql.escape(value);
  } catch (error) {
    return state.connection.escape(value);
  }
}

/**
 * List tables and views of the connection database (all non-system schemas when
 * no database is configured).
 * @param state - session state.
 * @returns TableInfo entries.
 */
async function listTablesOf(state) {
  ensureOpen(state);
  const known = ['information_schema', 'mysql', 'performance_schema', 'sys'];
  const database = state.record.database;
  const where =
    database !== ''
      ? `TABLE_SCHEMA = ${escapeValue(state, database)}`
      : `TABLE_SCHEMA NOT IN (${known.map((entry) => escapeValue(state, entry)).join(', ')})`;
  const sql = `SELECT TABLE_SCHEMA AS \`schema\`, TABLE_NAME AS \`name\`, TABLE_TYPE AS \`type\` FROM information_schema.TABLES WHERE ${where} ORDER BY TABLE_SCHEMA, TABLE_NAME LIMIT 5000`;
  let rows;
  try {
    const result = await withTimeout(
      state.connection.query({ sql, timeout: state.runtime.timeoutMs }),
      state.runtime.timeoutMs,
      () => destroyConnection(state, '读取表清单超时'),
      '读取表清单',
    );
    rows = Array.isArray(result) ? result[0] : [];
  } catch (error) {
    throw statementError(error);
  }
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const tableType = String(row.type ?? '').toUpperCase();
    return {
      schema: String(row.schema ?? ''),
      name: String(row.name ?? ''),
      type: tableType === 'VIEW' || tableType === 'SYSTEM VIEW' ? 'view' : 'table',
    };
  });
}

/**
 * Describe one table through information_schema.
 * @param state - session state.
 * @param table - table name, optionally `schema.table`.
 * @returns ColumnInfo entries.
 */
async function describeTableOf(state, table) {
  ensureOpen(state);
  const raw = typeof table === 'string' ? table.trim() : '';
  if (raw === '') {
    const error = new Error('表名不能为空。');
    error.code = 'DSH_DB_INVALID_TABLE';
    throw error;
  }
  const parts = raw
    .split('.')
    .map((part) => part.trim().replace(/^`/u, '').replace(/`$/u, ''))
    .filter((part) => part !== '');
  const tableName = parts.length > 0 ? parts[parts.length - 1] : raw;
  const schemaName = parts.length > 1 ? parts[parts.length - 2] : state.record.database;
  const known = ['information_schema', 'mysql', 'performance_schema', 'sys'];
  const schemaClause =
    schemaName !== ''
      ? `TABLE_SCHEMA = ${escapeValue(state, schemaName)}`
      : `TABLE_SCHEMA NOT IN (${known.map((entry) => escapeValue(state, entry)).join(', ')})`;
  const sql = `SELECT COLUMN_NAME AS \`name\`, COLUMN_TYPE AS \`type\`, IS_NULLABLE AS \`nullable\`, COLUMN_COMMENT AS \`comment\` FROM information_schema.COLUMNS WHERE ${schemaClause} AND TABLE_NAME = ${escapeValue(state, tableName)} ORDER BY ORDINAL_POSITION`;
  let rows;
  try {
    const result = await withTimeout(
      state.connection.query({ sql, timeout: state.runtime.timeoutMs }),
      state.runtime.timeoutMs,
      () => destroyConnection(state, '读取列信息超时'),
      '读取列信息',
    );
    rows = Array.isArray(result) ? result[0] : [];
  } catch (error) {
    throw statementError(error);
  }
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    name: String(row.name ?? ''),
    type: String(row.type ?? ''),
    nullable: String(row.nullable ?? '').toUpperCase() === 'YES',
    comment: row.comment === null || row.comment === undefined ? '' : String(row.comment),
  }));
}
// @AI-End mQ7gS 20261022 DSH

// @AI-Begin mQ8hR 20261022 DSH
/**
 * Close one session; idempotent and never throws.
 * @param state - session state.
 */
async function closeSession(state) {
  if (state.closed) return;
  const connection = state.connection;
  state.connection = null;
  state.closed = true;
  state.reason = '客户端关闭';
  if (connection === null) return;
  try {
    await connection.end();
  } catch (error) {
    try {
      connection.destroy();
    } catch (ignored) {
      // Closing a broken connection must stay silent by contract.
    }
  }
}

/**
 * Build the contract session object around one live connection.
 * @param state - session state.
 * @param serverVersion - probed server version ('' when unknown).
 * @returns the Session.
 */
function buildSession(state, serverVersion) {
  return {
    kind,
    serverVersion,
    execute(statement, execOptions) {
      return executeStatement(state, statement, execOptions);
    },
    listTables() {
      return listTablesOf(state);
    },
    describeTable(table) {
      return describeTableOf(state, table);
    },
    close() {
      return closeSession(state);
    },
  };
}
// @AI-End mQ8hR 20261022 DSH

// @AI-Begin mQ9iQ 20261022 DSH
/**
 * Open one MySQL connection and wrap it into a session.
 * @param connection - ConnectionRecord without password.
 * @param secret - resolved password ('' when none is configured).
 * @param options - plugin options `{ maxRows, timeoutMs }`.
 * @returns the connected Session.
 */
export async function connect(connection, secret, options) {
  const record = normalizeRecord(connection);
  const runtime = normalizeOptions(options);
  const mysql = await loadMysql();
  const password = typeof secret === 'string' ? secret : '';
  const config = {
    host: record.host,
    port: record.port,
    user: record.user,
    password,
    connectTimeout: runtime.timeoutMs,
    charset: typeof record.options.charset === 'string' && record.options.charset !== '' ? record.options.charset : 'utf8mb4',
    supportBigNumbers: true,
    bigNumberStrings: true,
    dateStrings: false,
    multipleStatements: false,
    namedPlaceholders: false,
  };
  if (record.database !== '') config.database = record.database;
  if (record.options.ssl === true) {
    config.ssl =
      typeof record.options.sslOptions === 'object' && record.options.sslOptions !== null ? record.options.sslOptions : {};
  }
  if (Number.isFinite(record.options.connectTimeout)) {
    config.connectTimeout = Math.min(300000, Math.max(1000, Math.trunc(record.options.connectTimeout)));
  }
  let raw = null;
  try {
    raw = await mysql.createConnection(config);
  } catch (error) {
    throw connectError(error, record);
  }
  const state = { connection: raw, record, runtime, mysql, closed: false, reason: '' };
  const serverVersion = await probeVersion(state, runtime.timeoutMs);
  return buildSession(state, serverVersion);
}
// @AI-End mQ9iQ 20261022 DSH
