/**
 * PostgreSQL driver for the dsh-database-tools bundle.
 *
 * `pg` is imported lazily so a missing optional dependency only breaks
 * PostgreSQL connections (DRIVER_UNAVAILABLE plus a Chinese install hint).
 * Errors are translated to actionable Chinese text and never contain the
 * password.
 */

// @AI-Begin pG1aB 20261022 DSH
/** Driver type understood by `lib/drivers/index.js`. */
export const type = 'postgres';

/** SQL drivers all use the `sql` session kind. */
export const kind = 'sql';

/** Default TCP port pre-filled by the panel form. */
export const defaultPort = 5432;

/** Label used in every user-facing message of this driver. */
const LABEL = 'PostgreSQL';

/** Statement keywords that always produce a result set. */
const QUERY_KEYWORDS = new Set(['select', 'show', 'explain', 'with', 'values', 'table', 'describe']);

/** Statement keywords that only change the schema. */
const DDL_KEYWORDS = new Set(['create', 'alter', 'drop', 'truncate', 'comment', 'grant', 'revoke']);

/** PostgreSQL type OIDs mapped to readable type names. */
const TYPE_NAMES = new Map([
  [16, 'bool'],
  [17, 'bytea'],
  [18, 'char'],
  [19, 'name'],
  [20, 'int8'],
  [21, 'int2'],
  [23, 'int4'],
  [25, 'text'],
  [26, 'oid'],
  [114, 'json'],
  [142, 'xml'],
  [700, 'float4'],
  [701, 'float8'],
  [790, 'money'],
  [1042, 'bpchar'],
  [1043, 'varchar'],
  [1082, 'date'],
  [1083, 'time'],
  [1114, 'timestamp'],
  [1184, 'timestamptz'],
  [1186, 'interval'],
  [1266, 'timetz'],
  [1700, 'numeric'],
  [2950, 'uuid'],
  [3802, 'jsonb'],
]);

/** Schema used when the connection record does not pin one. */
const DEFAULT_SCHEMA = 'public';

/** Simple identifier accepted in `search_path` and schema filters. */
const SIMPLE_NAME = /^[A-Za-z_][A-Za-z0-9_$]{0,62}$/;

/** Cached `pg` module, resolved on the first connect. */
let pgModule = null;
// @AI-End pG1aB 20261022 DSH

// @AI-Begin pG2bC 20261022 DSH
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
    throw new Error(`连接记录无效：PostgreSQL 端口必须是 1-65535 的整数（当前值：${String(rawPort)}）。请在面板中修正端口后重试。`);
  }
  const schema = typeof record.schema === 'string' ? record.schema.trim() : '';
  if (schema !== '' && !SIMPLE_NAME.test(schema)) {
    throw new Error('连接记录无效：PostgreSQL schema 只能包含字母、数字、下划线和 $，且不能以数字开头。请在面板中修正 schema。');
  }
  return {
    host,
    port,
    user: typeof record.user === 'string' ? record.user.trim() : '',
    database: typeof record.database === 'string' ? record.database.trim() : '',
    schema: schema === '' ? DEFAULT_SCHEMA : schema,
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
// @AI-End pG2bC 20261022 DSH

// @AI-Begin pG3cD 20261022 DSH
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
    `连接 ${LABEL} 失败（${record.host}:${record.port}/${record.database === '' ? '' : record.database}）：${messageOf(error)}。请检查主机、端口、网络连通性、用户名、密码和数据库名。`,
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
 * Build the DRIVER_UNAVAILABLE error raised when pg is not installed.
 * @param cause - original import failure when available.
 * @returns the error with code DRIVER_UNAVAILABLE.
 */
function driverUnavailable(cause) {
  const detail = cause === undefined || cause === null ? '' : `原始错误：${messageOf(cause)}`;
  const error = new Error(
    `缺少 PostgreSQL 驱动依赖 pg：请在插件目录 dsh-database-tools 下执行 npm install pg 后重启 DSH。${detail}`,
  );
  error.code = 'DRIVER_UNAVAILABLE';
  error.cause = cause;
  return error;
}

/**
 * Load and cache `pg`.
 * @returns the pg API.
 */
async function loadPg() {
  if (pgModule !== null) return pgModule;
  let namespace;
  try {
    namespace = await import('pg');
  } catch (error) {
    throw driverUnavailable(error);
  }
  const candidate = namespace.default !== undefined && namespace.default !== null ? namespace.default : namespace;
  const api = typeof candidate.Client === 'function' ? candidate : namespace;
  if (typeof api.Client !== 'function') throw driverUnavailable();
  pgModule = api;
  return api;
}
// @AI-End pG3cD 20261022 DSH

// @AI-Begin pG4dE 20261022 DSH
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
 * Convert pg field definitions into contract columns.
 * @param fields - `result.fields` entries.
 * @returns columns as `{ name, type }`.
 */
function toColumns(fields) {
  return fields.map((field) => {
    const name = TYPE_NAMES.get(Number(field.dataTypeID));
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
      state.client.query({ text: 'SHOW server_version', rowMode: 'array' }),
      timeoutMs,
      () => destroyConnection(state, '版本探测超时'),
      '版本探测',
    );
    const rows = Array.isArray(result.rows) ? result.rows : [];
    const value = rows.length > 0 && Array.isArray(rows[0]) ? rows[0][0] : '';
    return value === null || value === undefined ? '' : String(value);
  } catch (error) {
    if (error !== null && error !== undefined && error.dshTimeout === true) throw error;
    return '';
  }
}
// @AI-End pG4dE 20261022 DSH

// @AI-Begin pG5eF 20261022 DSH
/**
 * Throw when the session was already closed.
 * @param state - session state.
 */
function ensureOpen(state) {
  if (state.closed) {
    const error = new Error(`PostgreSQL 连接已关闭${state.reason === '' ? '' : `（${state.reason}）`}，请重新执行。`);
    error.code = 'DSH_DB_CLOSED';
    throw error;
  }
  if (state.client === null) {
    const error = new Error('PostgreSQL 连接不可用，请重新执行。');
    error.code = 'DSH_DB_CLOSED';
    throw error;
  }
}

/**
 * Forget and destroy the live client, keeping close() idempotent.
 * @param state - session state.
 * @param reason - Chinese reason recorded for later errors.
 */
function destroyConnection(state, reason) {
  const client = state.client;
  state.client = null;
  state.closed = true;
  state.reason = reason;
  if (client === null) return;
  try {
    const pending = client.end();
    if (pending !== null && pending !== undefined && typeof pending.catch === 'function') pending.catch(() => {});
  } catch (ignored) {
    // Tearing down a broken socket must never mask the real error.
  }
}
// @AI-End pG5eF 20261022 DSH

// @AI-Begin pG6fG 20261022 DSH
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
      state.client.query({ text: sql, rowMode: 'array' }),
      timeoutMs,
      () => destroyConnection(state, '语句超时'),
      '语句执行',
    );
  } catch (error) {
    throw statementError(error);
  }
  const durationMs = Date.now() - startedAt;
  const fields = Array.isArray(result.fields) ? result.fields : [];
  if (fields.length > 0) {
    const allRows = Array.isArray(result.rows) ? result.rows : [];
    const truncated = allRows.length > maxRows;
    const rows = truncated ? allRows.slice(0, maxRows) : allRows;
    return {
      sql,
      kind: 'query',
      columns: toColumns(fields),
      rows,
      rowCount: rows.length,
      affectedRows: null,
      truncated,
      durationMs,
      message: truncated ? `返回 ${rows.length} 行（已截断，共 ${allRows.length} 行）` : `返回 ${rows.length} 行`,
    };
  }
  const affected = Number.isFinite(result.rowCount) ? result.rowCount : null;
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
// @AI-End pG6fG 20261022 DSH

// @AI-Begin pG7gH 20261022 DSH
/**
 * List tables and views of the active schema.
 * @param state - session state.
 * @returns TableInfo entries.
 */
async function listTablesOf(state) {
  ensureOpen(state);
  const sql =
    "SELECT table_schema, table_name, table_type FROM information_schema.tables WHERE table_schema = $1 AND table_type IN ('BASE TABLE', 'VIEW', 'FOREIGN', 'LOCAL TEMPORARY') ORDER BY table_name LIMIT 5000";
  let result;
  try {
    result = await withTimeout(
      state.client.query({ text: sql, values: [state.record.schema], rowMode: 'array' }),
      state.runtime.timeoutMs,
      () => destroyConnection(state, '读取表清单超时'),
      '读取表清单',
    );
  } catch (error) {
    throw statementError(error);
  }
  const rows = Array.isArray(result.rows) ? result.rows : [];
  return rows.map((row) => {
    const tableType = String(row[2] ?? '').toUpperCase();
    return {
      schema: String(row[0] ?? ''),
      name: String(row[1] ?? ''),
      type: tableType === 'VIEW' ? 'view' : 'table',
    };
  });
}

/**
 * Describe one table through the PostgreSQL catalogs.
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
  const parts = raw.split('.').map((part) => part.trim().replace(/^"|"$/gu, '')).filter((part) => part !== '');
  const tableName = parts.length > 0 ? parts[parts.length - 1] : raw;
  const schemaName = parts.length > 1 ? parts[parts.length - 2] : state.record.schema;
  const sql = `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, NOT a.attnotnull AS nullable, COALESCE(col_description(a.attrelid, a.attnum), '') AS comment
FROM pg_catalog.pg_attribute a
JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = $1 AND c.relname = $2 AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY a.attnum`;
  let result;
  try {
    result = await withTimeout(
      state.client.query({ text: sql, values: [schemaName, tableName], rowMode: 'array' }),
      state.runtime.timeoutMs,
      () => destroyConnection(state, '读取列信息超时'),
      '读取列信息',
    );
  } catch (error) {
    throw statementError(error);
  }
  const rows = Array.isArray(result.rows) ? result.rows : [];
  return rows.map((row) => ({
    name: String(row[0] ?? ''),
    type: String(row[1] ?? ''),
    nullable: row[2] === true,
    comment: row[3] === null || row[3] === undefined ? '' : String(row[3]),
  }));
}
// @AI-End pG7gH 20261022 DSH

// @AI-Begin pG8hI 20261022 DSH
/**
 * Close one session; idempotent and never throws.
 * @param state - session state.
 */
async function closeSession(state) {
  if (state.closed) return;
  const client = state.client;
  state.client = null;
  state.closed = true;
  state.reason = '客户端关闭';
  if (client === null) return;
  try {
    await client.end();
  } catch (error) {
    try {
      client.end().catch(() => {});
    } catch (ignored) {
      // Closing a broken connection must stay silent by contract.
    }
  }
}

/**
 * Build the contract session object around one live client.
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
// @AI-End pG8hI 20261022 DSH

// @AI-Begin pG9iJ 20261022 DSH
/**
 * Open one PostgreSQL connection and wrap it into a session.
 * @param connection - ConnectionRecord without password.
 * @param secret - resolved password ('' when none is configured).
 * @param options - plugin options `{ maxRows, timeoutMs }`.
 * @returns the connected Session.
 */
export async function connect(connection, secret, options) {
  const record = normalizeRecord(connection);
  const runtime = normalizeOptions(options);
  const pg = await loadPg();
  const password = typeof secret === 'string' ? secret : '';
  const config = {
    host: record.host,
    port: record.port,
    user: record.user,
    password,
    connectionTimeoutMillis: runtime.timeoutMs,
    query_timeout: runtime.timeoutMs,
    statement_timeout: runtime.timeoutMs,
    application_name: 'dsh-database-tools',
    options: `-c search_path=${record.schema}`,
  };
  if (record.database !== '') config.database = record.database;
  if (record.options.ssl === true) {
    config.ssl =
      typeof record.options.sslOptions === 'object' && record.options.sslOptions !== null ? record.options.sslOptions : {};
  }
  if (Number.isFinite(record.options.connectTimeout)) {
    config.connectionTimeoutMillis = Math.min(300000, Math.max(1000, Math.trunc(record.options.connectTimeout)));
  }
  const client = new pg.Client(config);
  const state = { client, record, runtime, closed: false, reason: '' };
  // pg emits 'error' for idle-socket failures; without a listener it would crash
  // the host process. The session surfaces the failure through execute/close.
  client.on('error', () => {});
  try {
    await withTimeout(client.connect(), runtime.timeoutMs, () => destroyConnection(state, '连接超时'), '连接');
  } catch (error) {
    destroyConnection(state, '连接失败');
    throw connectError(error, record);
  }
  const serverVersion = await probeVersion(state, runtime.timeoutMs);
  return buildSession(state, serverVersion);
}
// @AI-End pG9iJ 20261022 DSH
