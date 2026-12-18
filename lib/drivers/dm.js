/**
 * Dameng (DM8) driver for the dsh-database-tools bundle.
 *
 * `dmdb` is imported lazily so a missing optional dependency only breaks DM
 * connections (DRIVER_UNAVAILABLE plus a Chinese install hint). Its API mirrors
 * node-oracledb: `getConnection(attributes)` → `connection.execute(sql, binds,
 * { outFormat, maxRows })` → `{ metaData, rows, rowsAffected }`. Errors are
 * translated to actionable Chinese text and never contain the password.
 */

// @AI-Begin dM1aB 20261022 DSH
/** Driver type understood by `lib/drivers/index.js`. */
export const type = 'dm';

/** SQL drivers all use the `sql` session kind. */
export const kind = 'sql';

/** Default TCP port pre-filled by the panel form. */
export const defaultPort = 5236;

/** Label used in every user-facing message of this driver. */
const LABEL = '达梦';

/** Statement keywords that always produce a result set. */
const QUERY_KEYWORDS = new Set(['select', 'show', 'describe', 'desc', 'explain', 'with', 'table']);

/** Statement keywords that only change the schema. */
const DDL_KEYWORDS = new Set(['create', 'alter', 'drop', 'truncate', 'rename', 'comment', 'grant', 'revoke']);

/** Simple DM identifier accepted for schema / table names. */
const SIMPLE_NAME = /^[A-Za-z_][A-Za-z0-9_$#]{0,127}$/;

/** Cached `dmdb` module, resolved on the first connect. */
let dmModule = null;
// @AI-End dM1aB 20261022 DSH

// @AI-Begin dM2bC 20261022 DSH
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
    throw new Error(`连接记录无效：达梦端口必须是 1-65535 的整数（当前值：${String(rawPort)}）。请在面板中修正端口后重试。`);
  }
  const schema = typeof record.schema === 'string' ? record.schema.trim() : '';
  if (schema !== '' && !SIMPLE_NAME.test(schema)) {
    throw new Error('连接记录无效：达梦 schema 只能包含字母、数字、下划线、$ 和 #，且不能以数字开头。请在面板中修正 schema。');
  }
  const options = typeof record.options === 'object' && record.options !== null ? record.options : {};
  const custom = typeof options.connectString === 'string' ? options.connectString.trim() : '';
  const database = typeof record.database === 'string' ? record.database.trim() : '';
  let connectString = custom;
  if (connectString === '') connectString = `${host}:${port}`;
  return {
    host,
    port,
    user: typeof record.user === 'string' ? record.user.trim() : '',
    database,
    schema: schema === '' ? '' : schema.toUpperCase(),
    connectString,
    options,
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
 * @param onTimeout - cleanup executed before the timeout rejection (close).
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
// @AI-End dM2bC 20261022 DSH

// @AI-Begin dM3cD 20261022 DSH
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
    `连接 ${LABEL} 失败（${record.connectString}）：${messageOf(error)}。${dmHint(error)}`,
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
 * Build the DRIVER_UNAVAILABLE error raised when dmdb is not installed.
 * @param cause - original import failure when available.
 * @returns the error with code DRIVER_UNAVAILABLE.
 */
function driverUnavailable(cause) {
  const detail = cause === undefined || cause === null ? '' : `原始错误：${messageOf(cause)}`;
  const error = new Error(
    `缺少达梦驱动依赖 dmdb：请在插件目录 dsh-database-tools 下执行 npm install dmdb 后重启 DSH。${detail}`,
  );
  error.code = 'DRIVER_UNAVAILABLE';
  error.cause = cause;
  return error;
}

/**
 * Load and cache `dmdb`.
 * @returns the dmdb API.
 */
async function loadDm() {
  if (dmModule !== null) return dmModule;
  let namespace;
  try {
    namespace = await import('dmdb');
  } catch (error) {
    throw driverUnavailable(error);
  }
  const candidate = namespace.default !== undefined && namespace.default !== null ? namespace.default : namespace;
  const api = typeof candidate.getConnection === 'function' ? candidate : namespace;
  if (typeof api.getConnection !== 'function') throw driverUnavailable();
  dmModule = api;
  return api;
}
// @AI-End dM3cD 20261022 DSH

// @AI-Begin uK6mT 20261023 DSH
/**
 * Give one Dameng connection error a Chinese hint based on its code or message.
 *
 * The common super-admin trap: people type `sys` (Oracle habit). Dameng's
 * administrator is `SYSDBA`; `SYS` is an internal system account that normally
 * cannot log in remotely with a password.
 * @param error - driver error.
 * @returns the Chinese hint.
 */
export function dmHint(error) {
  const text = messageOf(error);
  if (text.includes('-2501') || text.includes('用户名或密码错误') || /invalid username|wrong password/i.test(text)) {
    return '达梦的超级管理员账号是 SYSDBA（不是 SYS）：SYS 是内部系统账号，通常不允许用密码远程登录。'
      + '请确认账号为 SYSDBA、密码正确，且服务器允许该账号远程连接。';
  }
  if (text.includes('-20005')) {
    return '达梦账号失败次数过多已被锁定，请等待解锁时间或由管理员解锁。';
  }
  return '请检查主机、端口、网络连通性、用户名、密码与服务名。';
}
// @AI-End uK6mT 20261023 DSH

// @AI-Begin dM4dE 20261022 DSH
/**
 * Classify one statement for the StatementResult kind field.
 * @param sql - trimmed statement text.
 * @returns 'query', 'update', 'ddl' or 'command'.
 */
function classifyStatement(sql) {
  const match = /^[A-Za-z]+/.exec(sql);
  const keyword = match === null ? '' : match[0].toLowerCase();
  if (QUERY_KEYWORDS.has(keyword)) return 'query';
  if (DDL_KEYWORDS.has(keyword)) return 'ddl';
  if (keyword === 'insert' || keyword === 'update' || keyword === 'delete' || keyword === 'merge') return 'update';
  return 'command';
}

/**
 * Drop the trailing statement terminator DM rejects inside execute().
 *
 * PL/SQL blocks (`BEGIN`/`DECLARE`) and PL/SQL DDL keep their terminator: DM
 * requires it there, while plain SQL raises a syntax error when one is present.
 * @param sql - trimmed statement text.
 * @returns the statement to execute.
 */
function stripTerminator(sql) {
  const trimmed = sql.trim();
  const plsqlStart = /^(begin|declare)\b/iu.test(trimmed);
  const plsqlDdl = /^(create|alter)\b[\s\S]*\b(procedure|function|trigger|package|type|library|java)\b/iu.test(trimmed);
  if (plsqlStart || plsqlDdl) return trimmed;
  return trimmed.replace(/;+\s*$/u, '').trim();
}

/**
 * Pick the metadata of the result set that carries rows.
 * @param metaData - raw dmdb metaData (flat or per-result-set).
 * @returns the flat metadata array.
 */
function pickMetaData(metaData) {
  if (!Array.isArray(metaData)) return [];
  if (metaData.length > 0 && Array.isArray(metaData[0])) {
    const withColumns = metaData.find((entry) => Array.isArray(entry) && entry.length > 0);
    return Array.isArray(withColumns) ? withColumns : metaData[0];
  }
  return metaData;
}

/**
 * Read the server version, degraded to '' when it cannot be read.
 * @param state - session state.
 * @param dm - dmdb API.
 * @param timeoutMs - probe timeout in milliseconds.
 * @returns the version string.
 */
async function probeVersion(state, dm, timeoutMs) {
  const probes = ['SELECT banner AS version FROM v$version WHERE ROWNUM = 1', 'SELECT version FROM product_component_version'];
  for (const sql of probes) {
    try {
      const result = await withTimeout(
        state.connection.execute(sql, {}, { outFormat: dm.OUT_FORMAT_ARRAY, maxRows: 1 }),
        Math.min(timeoutMs, 5000),
        () => destroyConnection(state, '版本探测超时'),
        '版本探测',
      );
      const rows = Array.isArray(result.rows) ? result.rows : [];
      const value = rows.length > 0 && Array.isArray(rows[0]) ? rows[0][0] : '';
      if (value !== null && value !== undefined && String(value) !== '') return String(value);
    } catch (error) {
      if (error !== null && error !== undefined && error.dshTimeout === true) throw error;
    }
  }
  return '';
}
// @AI-End dM4dE 20261022 DSH

// @AI-Begin dM5eF 20261022 DSH
/**
 * Throw when the session was already closed.
 * @param state - session state.
 */
function ensureOpen(state) {
  if (state.closed) {
    const error = new Error(`${LABEL} 连接已关闭${state.reason === '' ? '' : `（${state.reason}）`}，请重新执行。`);
    error.code = 'DSH_DB_CLOSED';
    throw error;
  }
  if (state.connection === null) {
    const error = new Error(`${LABEL} 连接不可用，请重新执行。`);
    error.code = 'DSH_DB_CLOSED';
    throw error;
  }
}

/**
 * Forget and close the live connection, keeping close() idempotent.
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
    const pending = connection.close();
    if (pending !== null && pending !== undefined && typeof pending.catch === 'function') pending.catch(() => {});
  } catch (ignored) {
    // Tearing down a broken connection must never mask the real error.
  }
}
// @AI-End dM5eF 20261022 DSH

// @AI-Begin dM6fG 20261022 DSH
/**
 * Execute one SQL statement and shape the contract StatementResult.
 * @param state - session state.
 * @param dm - dmdb API.
 * @param statement - SQL text (already split by the Host).
 * @param execOptions - optional `{ maxRows, timeoutMs }` overrides.
 * @returns the StatementResult.
 */
async function executeStatement(state, dm, statement, execOptions) {
  ensureOpen(state);
  const sql = typeof statement === 'string' ? stripTerminator(statement.trim()) : '';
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
      state.connection.execute(sql, {}, { outFormat: dm.OUT_FORMAT_ARRAY, maxRows: maxRows + 1 }),
      timeoutMs,
      () => destroyConnection(state, '语句超时'),
      '语句执行',
    );
  } catch (error) {
    throw statementError(error);
  }
  const durationMs = Date.now() - startedAt;
  const metaData = pickMetaData(result.metaData);
  if (metaData.length > 0) {
    const columns = metaData.map((entry) => ({
      name: String(entry.name ?? ''),
      type: typeof entry.dbTypeName === 'string' ? entry.dbTypeName : '',
    }));
    const allRows = Array.isArray(result.rows) ? result.rows : [];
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
      message: truncated ? `返回 ${rows.length} 行（已截断）` : `返回 ${rows.length} 行`,
    };
  }
  const affected = Number.isFinite(result.rowsAffected) ? result.rowsAffected : null;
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
    message: statementKind === 'ddl' || affected === null ? 'OK' : `影响 ${affected} 行`,
  };
}
// @AI-End dM6fG 20261022 DSH

// @AI-Begin dM7gH 20261022 DSH
/**
 * Resolve the owner (schema) used by catalog queries.
 * @param state - session state.
 * @returns the uppercase owner name.
 */
function catalogOwner(state) {
  if (state.record.schema !== '') return state.record.schema;
  return state.record.user === '' ? '' : state.record.user.toUpperCase();
}

/**
 * Split `schema.table` into owner and table name, uppercasing unquoted names.
 * @param state - session state.
 * @param table - raw table text from the tool argument.
 * @returns `{ owner, table }`.
 */
function splitTable(state, table) {
  const raw = typeof table === 'string' ? table.trim() : '';
  if (raw === '') {
    const error = new Error('表名不能为空。');
    error.code = 'DSH_DB_INVALID_TABLE';
    throw error;
  }
  const parts = raw.split('.').map((part) => part.trim().replace(/^"|"$/gu, '')).filter((part) => part !== '');
  const tableName = parts.length > 0 ? parts[parts.length - 1].toUpperCase() : '';
  const owner = parts.length > 1 ? parts[parts.length - 2].toUpperCase() : catalogOwner(state);
  return { owner, table: tableName };
}

/**
 * List tables and views of the connection owner.
 *
 * Falls back to `USER_TABLES` when the Oracle-compatible dictionary is not
 * available on this DM build.
 * @param state - session state.
 * @param dm - dmdb API.
 * @returns TableInfo entries.
 */
async function listTablesOf(state, dm) {
  ensureOpen(state);
  const owner = catalogOwner(state);
  if (owner === '') {
    const error = new Error('达梦连接记录了空的用户名和 schema，无法读取表清单。');
    error.code = 'DSH_DB_INVALID_RECORD';
    throw error;
  }
  const sql = `SELECT owner, object_name, CASE WHEN object_type = 'VIEW' THEN 'view' ELSE 'table' END AS object_kind FROM all_objects WHERE owner = :owner AND object_type IN ('TABLE', 'VIEW') AND object_name NOT LIKE 'BIN$%' ORDER BY object_name`;
  try {
    const result = await withTimeout(
      state.connection.execute(sql, { owner }, { outFormat: dm.OUT_FORMAT_ARRAY, maxRows: 5000 }),
      state.runtime.timeoutMs,
      () => destroyConnection(state, '读取表清单超时'),
      '读取表清单',
    );
    const rows = Array.isArray(result.rows) ? result.rows : [];
    return rows.map((row) => ({
      schema: String(row[0] ?? owner),
      name: String(row[1] ?? ''),
      type: String(row[2] ?? 'table').toLowerCase() === 'view' ? 'view' : 'table',
    }));
  } catch (error) {
    if (error !== null && error !== undefined && (error.dshTimeout === true || error.code === 'DSH_DB_TIMEOUT')) throw statementError(error);
  }
  try {
    const fallback = await withTimeout(
      state.connection.execute('SELECT table_name FROM user_tables ORDER BY table_name', {}, { outFormat: dm.OUT_FORMAT_ARRAY, maxRows: 5000 }),
      state.runtime.timeoutMs,
      () => destroyConnection(state, '读取表清单超时'),
      '读取表清单',
    );
    const rows = Array.isArray(fallback.rows) ? fallback.rows : [];
    return rows.map((row) => ({ schema: owner, name: String(row[0] ?? ''), type: 'table' }));
  } catch (error) {
    throw statementError(error);
  }
}

/**
 * Describe one table through all_tab_columns plus all_col_comments.
 *
 * Falls back to `USER_TAB_COLUMNS` when the Oracle-compatible dictionary is not
 * available on this DM build.
 * @param state - session state.
 * @param dm - dmdb API.
 * @param table - table name, optionally `schema.table`.
 * @returns ColumnInfo entries.
 */
async function describeTableOf(state, dm, table) {
  ensureOpen(state);
  const target = splitTable(state, table);
  if (target.owner === '') {
    const error = new Error('达梦连接记录了空的用户名和 schema，无法读取列信息。');
    error.code = 'DSH_DB_INVALID_RECORD';
    throw error;
  }
  const sql = `SELECT c.column_name, c.data_type, c.nullable, NVL(m.comments, ' ') AS comment
FROM all_tab_columns c
LEFT JOIN all_col_comments m ON m.owner = c.owner AND m.table_name = c.table_name AND m.column_name = c.column_name
WHERE c.owner = :owner AND c.table_name = :table_name
ORDER BY c.column_id`;
  try {
    const result = await withTimeout(
      state.connection.execute(sql, { owner: target.owner, table_name: target.table }, { outFormat: dm.OUT_FORMAT_ARRAY }),
      state.runtime.timeoutMs,
      () => destroyConnection(state, '读取列信息超时'),
      '读取列信息',
    );
    const rows = Array.isArray(result.rows) ? result.rows : [];
    return rows.map((row) => ({
      name: String(row[0] ?? ''),
      type: String(row[1] ?? ''),
      nullable: String(row[2] ?? '').toUpperCase() === 'Y',
      comment: row[3] === null || row[3] === undefined ? '' : String(row[3]).trim(),
    }));
  } catch (error) {
    if (error !== null && error !== undefined && (error.dshTimeout === true || error.code === 'DSH_DB_TIMEOUT')) throw statementError(error);
  }
  try {
    const fallback = await withTimeout(
      state.connection.execute(
        'SELECT column_name, data_type, nullable FROM user_tab_columns WHERE table_name = :table_name ORDER BY column_id',
        { table_name: target.table },
        { outFormat: dm.OUT_FORMAT_ARRAY },
      ),
      state.runtime.timeoutMs,
      () => destroyConnection(state, '读取列信息超时'),
      '读取列信息',
    );
    const rows = Array.isArray(fallback.rows) ? fallback.rows : [];
    return rows.map((row) => ({
      name: String(row[0] ?? ''),
      type: String(row[1] ?? ''),
      nullable: String(row[2] ?? '').toUpperCase() === 'Y',
      comment: '',
    }));
  } catch (error) {
    throw statementError(error);
  }
}
// @AI-End dM7gH 20261022 DSH

// @AI-Begin dM8hI 20261022 DSH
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
    await connection.close();
  } catch (error) {
    try {
      await connection.release();
    } catch (ignored) {
      // Closing a broken connection must stay silent by contract.
    }
  }
}

/**
 * Build the contract session object around one live connection.
 * @param state - session state.
 * @param dm - dmdb API.
 * @param serverVersion - probed server version ('' when unknown).
 * @returns the Session.
 */
function buildSession(state, dm, serverVersion) {
  return {
    kind,
    serverVersion,
    execute(statement, execOptions) {
      return executeStatement(state, dm, statement, execOptions);
    },
    listTables() {
      return listTablesOf(state, dm);
    },
    describeTable(table) {
      return describeTableOf(state, dm, table);
    },
    close() {
      return closeSession(state);
    },
  };
}
// @AI-End dM8hI 20261022 DSH

// @AI-Begin dM9iJ 20261022 DSH
/**
 * Open one Dameng connection and wrap it into a session.
 * @param connection - ConnectionRecord without password.
 * @param secret - resolved password ('' when none is configured).
 * @param options - plugin options `{ maxRows, timeoutMs }`.
 * @returns the connected Session.
 */
export async function connect(connection, secret, options) {
  const record = normalizeRecord(connection);
  const runtime = normalizeOptions(options);
  const dm = await loadDm();
  if (record.user === '') {
    const error = new Error('连接记录无效：达梦需要填写用户名。');
    error.code = 'DSH_DB_INVALID_RECORD';
    throw error;
  }
  const password = typeof secret === 'string' ? secret : '';
  const attributes = {
    user: record.user,
    password,
    connectString: record.connectString,
    connectTimeout: runtime.timeoutMs,
    socketTimeout: runtime.timeoutMs,
  };
  if (record.schema !== '') attributes.schema = record.schema;
  if (record.options.ssl === true) attributes.loginEncrypt = true;
  const state = { connection: null, record, runtime, closed: false, reason: '' };
  const pending = dm.getConnection(attributes);
  try {
    state.connection = await withTimeout(pending, runtime.timeoutMs, () => {}, '连接');
  } catch (error) {
    if (error !== null && error !== undefined && error.dshTimeout === true) {
      pending.then((late) => closeQuietly(late)).catch(() => {});
    }
    throw connectError(error, record);
  }
  const serverVersion = await probeVersion(state, dm, runtime.timeoutMs);
  return buildSession(state, dm, serverVersion);
}

/**
 * Close one late or unused DM connection without throwing.
 * @param connection - connection returned after a timeout.
 */
function closeQuietly(connection) {
  try {
    const pending = connection.close();
    if (pending !== null && pending !== undefined && typeof pending.catch === 'function') pending.catch(() => {});
  } catch (ignored) {
    // Late cleanup is best effort only.
  }
}
// @AI-End dM9iJ 20261022 DSH
