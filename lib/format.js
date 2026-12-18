/**
 * Result shaping for `dsh-database-tools`.
 *
 * Drivers return whatever their library hands back (Dates, Buffers, BigInts,
 * decimals, nested server objects). The model and the browser panel need the
 * same lossless-enough JSON shape, so every result passes through here before it
 * becomes a tool result or a route body.
 */

// @AI-Begin bN8eY 20261022 DSH
/** Maximum nesting depth `toJsonSafe` walks before stringifying the rest. */
const MAX_DEPTH = 6;

/** Default per-cell character budget in rendered text. */
const CELL_LIMIT = 200;

/**
 * Convert one driver value into a JSON-safe value.
 *
 * `Date` becomes ISO text, `Buffer` becomes `0x` hex, `BigInt` becomes a decimal
 * string, `Map`/`Set` become object/array, and cycles become `[Circular]`, so
 * `JSON.stringify` never throws and no precision is silently lost.
 * @param value - any driver value.
 * @param depth - internal recursion depth.
 * @param seen - internal cycle detector.
 * @returns the JSON-safe projection.
 */
export function toJsonSafe(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return null;
  const type = typeof value;
  if (type === 'string' || type === 'boolean') return value;
  if (type === 'number') return Number.isFinite(value) ? value : String(value);
  if (type === 'bigint') return value.toString();
  if (type === 'function' || type === 'symbol') return String(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (Buffer.isBuffer(value)) return '0x' + value.toString('hex');
  if (value instanceof Uint8Array) return '0x' + Buffer.from(value).toString('hex');
  if (depth >= MAX_DEPTH) return String(value);
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((entry) => toJsonSafe(entry, depth + 1, seen));
    if (value instanceof Map) {
      const mapped = {};
      for (const [key, entry] of value.entries()) mapped[String(key)] = toJsonSafe(entry, depth + 1, seen);
      return mapped;
    }
    if (value instanceof Set) return Array.from(value, (entry) => toJsonSafe(entry, depth + 1, seen));
    if (typeof value.toJSON === 'function') return toJsonSafe(value.toJSON(), depth + 1, seen);
    const plain = {};
    for (const key of Object.keys(value)) plain[key] = toJsonSafe(value[key], depth + 1, seen);
    return plain;
  } finally {
    seen.delete(value);
  }
}
// @AI-End bN8eY 20261022 DSH

// @AI-Begin cQ2fZ 20261022 DSH
/**
 * Render one JSON-safe cell as short display text.
 * @param value - JSON-safe cell value.
 * @param maxChars - maximum characters before an ellipsis is appended.
 * @returns one-line display text, `NULL` for null/undefined.
 */
export function cellText(value, maxChars = CELL_LIMIT) {
  if (value === null || value === undefined) return 'NULL';
  let text;
  if (typeof value === 'string') text = value;
  else if (typeof value === 'object') {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  } else {
    text = String(value);
  }
  text = text.replace(/\r?\n/g, ' ⏎ ');
  return text.length > maxChars ? text.slice(0, maxChars) + '…' : text;
}
// @AI-End cQ2fZ 20261022 DSH

// @AI-Begin dR7gA 20261022 DSH
/**
 * Normalize one driver statement result into the plugin's canonical shape.
 * @param raw - driver result (may be loosely shaped).
 * @param options - `{ sql, maxRows, kind }`; `maxRows` guards a misbehaving driver.
 * @returns the canonical statement result defined in the plugin contract.
 */
export function normalizeStatementResult(raw, options = {}) {
  const source = raw !== null && typeof raw === 'object' ? raw : {};
  const sqlText = typeof options.sql === 'string' ? options.sql : typeof source.sql === 'string' ? source.sql : '';
  const rawColumns = Array.isArray(source.columns) ? source.columns : [];
  const columns = rawColumns.map((column) => {
    if (column !== null && typeof column === 'object') {
      return {
        name: typeof column.name === 'string' ? column.name : String(column.name ?? ''),
        type: typeof column.type === 'string' ? column.type : '',
      };
    }
    return { name: String(column), type: '' };
  });
  const rawRows = Array.isArray(source.rows) ? source.rows : [];
  const maxRows = Number.isInteger(options.maxRows) && options.maxRows > 0 ? options.maxRows : rawRows.length;
  const normalizedRows = [];
  for (let index = 0; index < rawRows.length && index < maxRows; index += 1) {
    const row = rawRows[index];
    if (Array.isArray(row)) normalizedRows.push(row.map((cell) => toJsonSafe(cell)));
    else if (row !== null && typeof row === 'object') normalizedRows.push(columns.map((column) => toJsonSafe(row[column.name])));
    else normalizedRows.push([toJsonSafe(row)]);
  }
  const affectedRows = Number.isFinite(source.affectedRows) ? source.affectedRows : null;
  const durationMs = Number.isFinite(source.durationMs) ? source.durationMs : 0;
  const kind = typeof source.kind === 'string' && source.kind !== ''
    ? source.kind
    : (affectedRows !== null && columns.length === 0 ? 'update' : 'query');
  return {
    sql: sqlText,
    kind,
    columns,
    rows: normalizedRows,
    rowCount: normalizedRows.length,
    affectedRows,
    truncated: source.truncated === true || rawRows.length > maxRows,
    durationMs: Math.max(0, Math.round(durationMs)),
    message: typeof source.message === 'string' ? source.message : '',
  };
}
// @AI-End dR7gA 20261022 DSH

// @AI-Begin eS3hB 20261022 DSH
/**
 * Render a duration in a compact, human-readable form.
 * @param ms - milliseconds.
 * @returns text such as `12ms`, `1.4s`, `2m 5s`.
 */
export function formatDuration(ms) {
  const value = Number.isFinite(ms) && ms >= 0 ? ms : 0;
  if (value < 1000) return Math.round(value) + 'ms';
  if (value < 60000) return (value / 1000).toFixed(value < 10000 ? 2 : 1) + 's';
  const minutes = Math.floor(value / 60000);
  const seconds = Math.round((value % 60000) / 1000);
  return minutes + 'm ' + seconds + 's';
}

/**
 * One-line Chinese summary of one executed statement.
 * @param result - canonical statement result.
 * @returns summary text such as `SELECT · 返回 12 行 · 35ms`.
 */
export function formatStatementSummary(result) {
  const verb = result.kind === 'command' ? '命令' : result.kind === 'ddl' ? '结构变更' : result.kind === 'update' ? '写入' : '查询';
  const parts = [verb];
  if (result.columns.length > 0 || result.kind === 'query') parts.push('返回 ' + result.rowCount + ' 行');
  else if (result.affectedRows !== null) parts.push('影响 ' + result.affectedRows + ' 行');
  else parts.push('完成');
  if (result.truncated) parts.push('已截断');
  parts.push(formatDuration(result.durationMs));
  return parts.join(' · ');
}
// @AI-End eS3hB 20261022 DSH

// @AI-Begin fT9iC 20261022 DSH
/**
 * Render one result as a Markdown table (bounded so a huge result stays readable).
 * @param result - canonical statement result.
 * @param options - `{ maxRows, maxCells }`; defaults keep at most 50 rows / 200 cells.
 * @returns Markdown text; `(无返回行)` when the statement returned nothing.
 */
export function formatResultTable(result, options = {}) {
  const rowLimit = Number.isInteger(options.maxRows) && options.maxRows > 0 ? options.maxRows : 50;
  const cellLimit = Number.isInteger(options.maxCells) && options.maxCells > 0 ? options.maxCells : 200;
  if (result.columns.length === 0 || result.rows.length === 0) return '(无返回行)';
  const columns = result.columns.slice(0, 40);
  const lines = [];
  lines.push('| ' + columns.map((column) => escapeCell(column.name)).join(' | ') + ' |');
  lines.push('| ' + columns.map(() => '---').join(' | ') + ' |');
  const rowCount = Math.min(result.rows.length, rowLimit, Math.ceil(cellLimit / Math.max(1, columns.length)));
  for (let index = 0; index < rowCount; index += 1) {
    lines.push('| ' + columns.map((_column, columnIndex) => escapeCell(cellText(result.rows[index][columnIndex]))).join(' | ') + ' |');
  }
  if (result.rows.length > rowCount) lines.push('… 还有 ' + (result.rows.length - rowCount) + ' 行未显示');
  return lines.join('\n');
}

/**
 * Escape one Markdown table cell.
 * @param text - display text.
 * @returns the escaped cell.
 */
function escapeCell(text) {
  return String(text).replace(/\|/g, '\\|');
}
// @AI-End fT9iC 20261022 DSH

// @AI-Begin gU4jD 20261022 DSH
/**
 * Render a whole run (all statements of one script) as model-facing text.
 * @param run - `RunResult` shaped by the Host.
 * @param options - table rendering options.
 * @returns Chinese text with one section per statement plus a failure note.
 */
export function formatRunText(run, options = {}) {
  const lines = [];
  const header = '连接「' + (run.connectionName === undefined ? run.connectionId : run.connectionName) + '」· '
    + run.results.length + ' 条语句 · ' + formatDuration(run.durationMs);
  lines.push(header);
  run.results.forEach((result, index) => {
    lines.push('');
    lines.push('### ' + (index + 1) + '. ' + formatStatementSummary(result));
    lines.push('');
    lines.push('```sql');
    lines.push(shortenSql(result.sql));
    lines.push('```');
    if (result.kind === 'query' || result.columns.length > 0) {
      lines.push('');
      lines.push(formatResultTable(result, options));
    }
  });
  if (run.failure !== null && run.failure !== undefined) {
    lines.push('');
    lines.push('❌ 第 ' + (run.failure.index + 1) + ' 条语句执行失败：' + run.failure.message);
  }
  if (Array.isArray(run.warnings) && run.warnings.length > 0) {
    lines.push('');
    for (const warning of run.warnings) lines.push('⚠️ ' + warning);
  }
  return lines.join('\n');
}

/**
 * Trim a statement for display, keeping the first two lines.
 * @param sql - statement text.
 * @returns shortened text.
 */
function shortenSql(sql) {
  const text = typeof sql === 'string' ? sql.trim() : '';
  const rows = text.split(/\r?\n/);
  if (rows.length <= 2 && text.length <= 240) return text;
  const head = rows.slice(0, 2).join('\n');
  return (head.length > 240 ? head.slice(0, 240) + '…' : head) + ' … (' + text.length + ' 字符)';
}
// @AI-End gU4jD 20261022 DSH

// @AI-Begin hV5kE 20261022 DSH
/**
 * Build the public (secret-free) projection of one connection record.
 * @param record - stored connection record.
 * @param extra - optional extra fields such as `passwordConfigured`.
 * @returns the projection shared with the panel and the model.
 */
export function publicConnection(record, extra = {}) {
  const source = record !== null && typeof record === 'object' ? record : {};
  return {
    id: source.id ?? '',
    name: source.name ?? '',
    type: source.type ?? '',
    host: source.host ?? '',
    port: source.port ?? 0,
    database: source.database ?? '',
    schema: source.schema ?? '',
    user: source.user ?? '',
    allowWrite: source.allowWrite === true,
    createdAt: source.createdAt ?? 0,
    updatedAt: source.updatedAt ?? 0,
    ...extra,
  };
}

/**
 * One-line Chinese description of a connection for tool text.
 * @param connection - public connection projection.
 * @returns text such as `prod-mysql · MySQL · 10.0.0.5:3306/app · 只读 · 密码已配置`.
 */
export function formatConnectionLine(connection) {
  const address = (connection.host === '' ? '(未填写主机)' : connection.host)
    + (connection.port === 0 ? '' : ':' + connection.port)
    + (connection.database === '' ? '' : '/' + connection.database);
  const mode = connection.allowWrite === true ? '允许写操作' : '只读';
  const secret = connection.passwordConfigured === false ? '密码未配置' : '密码已配置';
  return connection.name + ' · ' + connection.typeLabel + ' · ' + address + ' · ' + mode + ' · ' + secret;
}
// @AI-End hV5kE 20261022 DSH
