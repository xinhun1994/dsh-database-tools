/**
 * Oracle driver for the dsh-database-tools bundle (node-oracledb 26 thin mode).
 *
 * `oracledb` is imported lazily so a missing optional dependency only breaks
 * Oracle connections (DRIVER_UNAVAILABLE plus a Chinese install hint). Thin
 * mode needs no Instant Client and `initOracleClient` is never called. Errors
 * are translated to actionable Chinese text and never contain the password.
 */

// @AI-Begin oR1aB 20261022 DSH
/** Driver type understood by `lib/drivers/index.js`. */
export const type = 'oracle';

/** SQL drivers all use the `sql` session kind. */
export const kind = 'sql';

/** Default TCP port pre-filled by the panel form. */
export const defaultPort = 1521;

/** Label used in every user-facing message of this driver. */
const LABEL = 'Oracle';

/** Statement keywords that always produce a result set. */
const QUERY_KEYWORDS = new Set(['select', 'show', 'describe', 'desc', 'explain', 'with', 'table']);

/** Statement keywords that only change the schema. */
const DDL_KEYWORDS = new Set(['create', 'alter', 'drop', 'truncate', 'rename', 'comment', 'grant', 'revoke', 'purge']);

/** Simple Oracle identifier accepted for schema / table names. */
const SIMPLE_NAME = /^[A-Za-z_][A-Za-z0-9_$#]{0,127}$/;

/** Cached `oracledb` module, resolved on the first connect. */
let oracleModule = null;
// @AI-End oR1aB 20261022 DSH

// @AI-Begin oR2bC 20261022 DSH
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
    throw new Error(`连接记录无效：Oracle 端口必须是 1-65535 的整数（当前值：${String(rawPort)}）。请在面板中修正端口后重试。`);
  }
  const schema = typeof record.schema === 'string' ? record.schema.trim() : '';
  if (schema !== '' && !SIMPLE_NAME.test(schema)) {
    throw new Error('连接记录无效：Oracle schema 只能包含字母、数字、下划线、$ 和 #，且不能以数字开头。请在面板中修正 schema。');
  }
  const options = typeof record.options === 'object' && record.options !== null ? record.options : {};
  const custom = typeof options.connectString === 'string' ? options.connectString.trim() : '';
  const service = typeof options.serviceName === 'string' ? options.serviceName.trim() : '';
  const database = typeof record.database === 'string' ? record.database.trim() : '';
  let connectString = custom;
  if (connectString === '') {
    const target = service !== '' ? service : database;
    connectString = target === '' ? `${host}:${port}` : `${host}:${port}/${target}`;
  }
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
// @AI-End oR2bC 20261022 DSH

// @AI-Begin oR3cD 20261022 DSH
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
 * Give one Oracle connection error a Chinese hint based on its code.
 * @param error - driver error.
 * @returns the Chinese hint.
 */
function oracleHint(error) {
  const text = messageOf(error);
  if (text.includes('ORA-01017')) return '用户名或密码错误（ORA-01017），请检查账号密码与密码是否已保存。';
  if (text.includes('ORA-28009')) {
    return '以 SYS 连接必须带 SYSDBA/SYSOPER 身份（ORA-28009）。插件对用户 SYS 已自动使用 SYSDBA；'
      + '若仍失败，请确认密码正确、账号未被锁定（Oracle 12c 起 SYS 密码过期也会报同类错误）。';
  }
  if (text.includes('ORA-01031')) {
    return '权限不足（ORA-01031）：该账号没有 SYSDBA/SYSOPER 权限，或密码错误；请用具备该权限的账号，或改用普通身份连接。';
  }
  if (text.includes('NJS-116')) {
    return '账号仍使用过旧的 10G 密码校验器，thin 模式不支持（NJS-116）：请在数据库侧执行一次 ALTER USER … IDENTIFIED BY … 重新生成 11G/12C 校验器。';
  }
  if (text.includes('ORA-12541') || text.includes('ORA-12514') || text.includes('ORA-12545')) {
    return '监听或服务名不可用（ORA-12541/12514/12545），请检查监听、服务名与防火墙。';
  }
  if (text.includes('NJS-503') || text.includes('NJS-500')) return '无法建立网络连接，请检查主机、端口与网络。';
  if (text.includes('ORA-00942')) return '表或视图不存在（ORA-00942），请确认 schema 与表名。';
  return '请检查主机、端口、服务名、用户名和密码。';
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
    `连接 ${LABEL} 失败（${record.connectString}）：${messageOf(error)}。${oracleHint(error)}`,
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
 * Build the DRIVER_UNAVAILABLE error raised when oracledb is not installed.
 * @param cause - original import failure when available.
 * @returns the error with code DRIVER_UNAVAILABLE.
 */
function driverUnavailable(cause) {
  const detail = cause === undefined || cause === null ? '' : `原始错误：${messageOf(cause)}`;
  const error = new Error(
    `缺少 Oracle 驱动依赖 oracledb：请在插件目录 dsh-database-tools 下执行 npm install oracledb 后重启 DSH（thin 模式无需安装 Instant Client）。${detail}`,
  );
  error.code = 'DRIVER_UNAVAILABLE';
  error.cause = cause;
  return error;
}

/**
 * Load and cache `oracledb` without initializing a thick client.
 * @returns the oracledb API.
 */
async function loadOracle() {
  if (oracleModule !== null) return oracleModule;
  let namespace;
  try {
    namespace = await import('oracledb');
  } catch (error) {
    throw driverUnavailable(error);
  }
  const candidate = namespace.default !== undefined && namespace.default !== null ? namespace.default : namespace;
  const api = typeof candidate.getConnection === 'function' ? candidate : namespace;
  if (typeof api.getConnection !== 'function') throw driverUnavailable();
  oracleModule = api;
  return api;
}
// @AI-End oR3cD 20261022 DSH

// @AI-Begin oR4dE 20261022 DSH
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
 * Drop the trailing statement terminator Oracle rejects inside execute().
 *
 * PL/SQL blocks (`BEGIN`/`DECLARE`) and PL/SQL DDL keep their terminator: Oracle
 * requires it there, while plain SQL raises ORA-00911 when one is present.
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
 * Read the server version, degraded to '' when it cannot be read.
 * @param state - session state.
 * @param oracle - oracledb API.
 * @param timeoutMs - probe timeout in milliseconds.
 * @returns the version string.
 */
async function probeVersion(state, oracle, timeoutMs) {
  const direct = state.connection.oracleServerVersionString;
  if (typeof direct === 'string' && direct !== '') return direct;
  const numeric = state.connection.oracleServerVersion;
  try {
    const result = await withTimeout(
      state.connection.execute(
        "SELECT version FROM product_component_version WHERE product LIKE 'Oracle Database%'",
        {},
        { outFormat: oracle.OUT_FORMAT_ARRAY, maxRows: 1 },
      ),
      Math.min(timeoutMs, 5000),
      () => destroyConnection(state, '版本探测超时'),
      '版本探测',
    );
    const rows = Array.isArray(result.rows) ? result.rows : [];
    const value = rows.length > 0 && Array.isArray(rows[0]) ? rows[0][0] : '';
    if (value !== null && value !== undefined && value !== '') return String(value);
  } catch (error) {
    if (error !== null && error !== undefined && error.dshTimeout === true) throw error;
  }
  return typeof numeric === 'number' ? String(numeric) : '';
}
// @AI-End oR4dE 20261022 DSH

// @AI-Begin oR5eF 20261022 DSH
/**
 * Throw when the session was already closed.
 * @param state - session state.
 */
function ensureOpen(state) {
  if (state.closed) {
    const error = new Error(`Oracle 连接已关闭${state.reason === '' ? '' : `（${state.reason}）`}，请重新执行。`);
    error.code = 'DSH_DB_CLOSED';
    throw error;
  }
  if (state.connection === null) {
    const error = new Error('Oracle 连接不可用，请重新执行。');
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
    const pending = connection.close({ drop: true });
    if (pending !== null && pending !== undefined && typeof pending.catch === 'function') pending.catch(() => {});
  } catch (ignored) {
    try {
      const fallback = connection.close();
      if (fallback !== null && fallback !== undefined && typeof fallback.catch === 'function') fallback.catch(() => {});
    } catch (ignoredToo) {
      // Tearing down a broken connection must never mask the real error.
    }
  }
}
// @AI-End oR5eF 20261022 DSH

// @AI-Begin oR6fG 20261022 DSH
/**
 * Execute one SQL statement and shape the contract StatementResult.
 * @param state - session state.
 * @param oracle - oracledb API.
 * @param statement - SQL text (already split by the Host).
 * @param execOptions - optional `{ maxRows, timeoutMs }` overrides.
 * @returns the StatementResult.
 */
async function executeStatement(state, oracle, statement, execOptions) {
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
      state.connection.execute(
        sql,
        {},
        {
          outFormat: oracle.OUT_FORMAT_ARRAY,
          maxRows: maxRows + 1,
          fetchArraySize: Math.min(maxRows + 1, 200),
        },
      ),
      timeoutMs,
      () => destroyConnection(state, '语句超时'),
      '语句执行',
    );
  } catch (error) {
    throw statementError(error);
  }
  const durationMs = Date.now() - startedAt;
  const metaData = Array.isArray(result.metaData) ? result.metaData : [];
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
// @AI-End oR6fG 20261022 DSH

// @AI-Begin oR7gH 20261022 DSH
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
 * @param state - session state.
 * @param oracle - oracledb API.
 * @returns TableInfo entries.
 */
async function listTablesOf(state, oracle) {
  ensureOpen(state);
  const owner = catalogOwner(state);
  if (owner === '') {
    const error = new Error('Oracle 连接记录了空的用户名和 schema，无法读取表清单。');
    error.code = 'DSH_DB_INVALID_RECORD';
    throw error;
  }
  const sql = `SELECT owner, object_name, CASE WHEN object_type = 'VIEW' THEN 'view' ELSE 'table' END AS object_kind FROM all_objects WHERE owner = :owner AND object_type IN ('TABLE', 'VIEW') AND object_name NOT LIKE 'BIN$%' ORDER BY object_name`;
  let result;
  try {
    result = await withTimeout(
      state.connection.execute(sql, { owner }, { outFormat: oracle.OUT_FORMAT_ARRAY, maxRows: 5000 }),
      state.runtime.timeoutMs,
      () => destroyConnection(state, '读取表清单超时'),
      '读取表清单',
    );
  } catch (error) {
    throw statementError(error);
  }
  const rows = Array.isArray(result.rows) ? result.rows : [];
  return rows.map((row) => ({
    schema: String(row[0] ?? ''),
    name: String(row[1] ?? ''),
    type: String(row[2] ?? 'table').toLowerCase() === 'view' ? 'view' : 'table',
  }));
}

/**
 * Describe one table through all_tab_columns plus all_col_comments.
 * @param state - session state.
 * @param oracle - oracledb API.
 * @param table - table name, optionally `schema.table`.
 * @returns ColumnInfo entries.
 */
async function describeTableOf(state, oracle, table) {
  ensureOpen(state);
  const target = splitTable(state, table);
  if (target.owner === '') {
    const error = new Error('Oracle 连接记录了空的用户名和 schema，无法读取列信息。');
    error.code = 'DSH_DB_INVALID_RECORD';
    throw error;
  }
  const sql = `SELECT c.column_name, c.data_type, c.nullable, NVL(m.comments, ' ') AS comment
FROM all_tab_columns c
LEFT JOIN all_col_comments m ON m.owner = c.owner AND m.table_name = c.table_name AND m.column_name = c.column_name
WHERE c.owner = :owner AND c.table_name = :table_name
ORDER BY c.column_id`;
  let result;
  try {
    result = await withTimeout(
      state.connection.execute(sql, { owner: target.owner, table_name: target.table }, { outFormat: oracle.OUT_FORMAT_ARRAY }),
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
    nullable: String(row[2] ?? '').toUpperCase() === 'Y',
    comment: row[3] === null || row[3] === undefined ? '' : String(row[3]).trim(),
  }));
}
// @AI-End oR7gH 20261022 DSH

// @AI-Begin oR8hI 20261022 DSH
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
      await connection.close({ drop: true });
    } catch (ignored) {
      // Closing a broken connection must stay silent by contract.
    }
  }
}

/**
 * Build the contract session object around one live connection.
 * @param state - session state.
 * @param oracle - oracledb API.
 * @param serverVersion - probed server version ('' when unknown).
 * @returns the Session.
 */
function buildSession(state, oracle, serverVersion) {
  return {
    kind,
    serverVersion,
    execute(statement, execOptions) {
      return executeStatement(state, oracle, statement, execOptions);
    },
    listTables() {
      return listTablesOf(state, oracle);
    },
    describeTable(table) {
      return describeTableOf(state, oracle, table);
    },
    close() {
      return closeSession(state);
    },
  };
}
// @AI-End oR8hI 20261022 DSH

// @AI-Begin sY4pQ 20261023 DSH
/** Privilege names accepted in `connection.options.privilege`. */
const ORACLE_PRIVILEGES = { SYSDBA: 'SYSDBA', SYSOPER: 'SYSOPER' };

/**
 * Resolve the Oracle connection privilege for one record.
 *
 * Oracle refuses a plain login for SYS (ORA-28009), so a record whose user is
 * `SYS` defaults to SYSDBA. `options.privilege: 'NONE'|'NORMAL'` opts out and
 * forces a normal connection for setups where SYS can log in directly.
 * @param record - normalized connection settings.
 * @returns `'SYSDBA'`, `'SYSOPER'` or `''` for a normal connection.
 */
export function resolvePrivilege(record) {
  const configured = typeof record.options.privilege === 'string' ? record.options.privilege.trim().toUpperCase() : '';
  if (configured === 'NONE' || configured === 'NORMAL' || configured === 'DEFAULT') return '';
  if (ORACLE_PRIVILEGES[configured] !== undefined) return ORACLE_PRIVILEGES[configured];
  const user = typeof record.user === 'string' ? record.user.trim().toUpperCase() : '';
  if (user === 'SYS') return 'SYSDBA';
  return '';
}

/**
 * Attach the resolved privilege constant to one `getConnection()` config.
 * @param config - mutable connection attributes passed to node-oracledb.
 * @param record - normalized connection settings.
 * @param oracle - loaded oracledb API exposing the SYSDBA/SYSOPER constants.
 * @returns the same config object.
 */
export function attachPrivilege(config, record, oracle) {
  const privilege = resolvePrivilege(record);
  if (privilege !== '' && oracle[privilege] !== undefined) config.privilege = oracle[privilege];
  return config;
}
// @AI-End sY4pQ 20261023 DSH

// @AI-Begin oR9iJ 20261022 DSH
/**
 * Open one Oracle connection (thin mode) and wrap it into a session.
 * @param connection - ConnectionRecord without password.
 * @param secret - resolved password ('' when none is configured).
 * @param options - plugin options `{ maxRows, timeoutMs }`.
 * @returns the connected Session.
 */
export async function connect(connection, secret, options) {
  const record = normalizeRecord(connection);
  const runtime = normalizeOptions(options);
  const oracle = await loadOracle();
  if (record.user === '') {
    const error = new Error('连接记录无效：Oracle 需要填写用户名。');
    error.code = 'DSH_DB_INVALID_RECORD';
    throw error;
  }
  const password = typeof secret === 'string' ? secret : '';
  const secure = record.options.ssl === true && !/^tcps:\/\//iu.test(record.connectString);
  const config = {
    user: record.user,
    password,
    connectString: secure ? `tcps://${record.connectString}` : record.connectString,
    connectTimeout: runtime.timeoutMs,
  };
  attachPrivilege(config, record, oracle);
  const state = { connection: null, record, runtime, closed: false, reason: '' };
  const pending = oracle.getConnection(config);
  try {
    state.connection = await withTimeout(pending, runtime.timeoutMs, () => {}, '连接');
  } catch (error) {
    if (error !== null && error !== undefined && error.dshTimeout === true) {
      pending.then((late) => closeQuietly(late)).catch(() => {});
    }
    throw connectError(error, record);
  }
  if (record.schema !== '') {
    try {
      await withTimeout(
        state.connection.execute(`ALTER SESSION SET CURRENT_SCHEMA = ${record.schema}`),
        runtime.timeoutMs,
        () => destroyConnection(state, '切换 schema 超时'),
        '切换 schema',
      );
    } catch (error) {
      destroyConnection(state, '切换 schema 失败');
      throw statementError(error);
    }
  }
  const serverVersion = await probeVersion(state, oracle, runtime.timeoutMs);
  return buildSession(state, oracle, serverVersion);
}

/**
 * Close one late or unused Oracle connection without throwing.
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
// @AI-End oR9iJ 20261022 DSH
