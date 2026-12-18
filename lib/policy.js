/**
 * Statement classification and the read-only policy of `dsh-database-tools`.
 *
 * One shared rule keeps every entry point honest: a statement is executable in
 * read mode only when this module classifies it as a read. Writes need both a
 * connection flagged `allowWrite` and an explicit write-mode call, and every
 * caller checks the whole script before executing any part of it.
 */

// @AI-Begin xJ9zU 20261022 DSH
/** First keywords that make a SQL statement a read. */
const READ_KEYWORDS = new Set(['SELECT', 'SHOW', 'DESCRIBE', 'DESC', 'EXPLAIN', 'WITH', 'VALUES', 'TABLE']);

/** First keywords that make a SQL statement a schema change. */
const DDL_KEYWORDS = new Set(['CREATE', 'ALTER', 'DROP', 'TRUNCATE', 'RENAME', 'COMMENT', 'GRANT', 'REVOKE', 'COMMIT', 'ROLLBACK', 'SAVEPOINT']);

/** First keywords that make a SQL statement a data change (or a routine call). */
const WRITE_KEYWORDS = new Set([
  'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'REPLACE', 'UPSERT', 'COPY', 'LOAD', 'CALL', 'EXEC',
  'EXECUTE', 'BEGIN', 'DECLARE', 'SET', 'USE', 'LOCK', 'UNLOCK', 'ANALYZE', 'VACUUM', 'REINDEX',
  'REFRESH', 'FLUSH', 'OPTIMIZE', 'REPAIR', 'KILL', 'SHUTDOWN', 'RESTART', 'CREATE',
]);

/** Redis commands that never mutate data; everything else counts as a write. */
const REDIS_READ_COMMANDS = new Set([
  'GET', 'MGET', 'STRLEN', 'GETRANGE', 'EXISTS', 'TYPE', 'TTL', 'PTTL', 'KEYS', 'SCAN', 'RANDOMKEY',
  'DBSIZE', 'INFO', 'PING', 'ECHO', 'TIME', 'LASTSAVE', 'SELECT', 'HGET', 'HMGET', 'HGETALL', 'HKEYS',
  'HVALS', 'HLEN', 'HEXISTS', 'HSCAN', 'HSTRLEN', 'LLEN', 'LRANGE', 'LINDEX', 'LPOS', 'SMEMBERS',
  'SISMEMBER', 'SMISMEMBER', 'SCARD', 'SSCAN', 'SRANDMEMBER', 'ZRANGE', 'ZRANGEBYSCORE',
  'ZREVRANGE', 'ZRANGEBYLEX', 'ZCARD', 'ZCOUNT', 'ZSCORE', 'ZMSCORE', 'ZRANK', 'ZREVRANK',
  'ZLEXCOUNT', 'ZSCAN', 'PFCOUNT', 'GEOPOS', 'GEODIST', 'GEOSEARCH', 'OBJECT', 'MEMORY', 'XLEN',
  'XRANGE', 'XREVRANGE', 'XINFO', 'SLOWLOG', 'LATENCY',
]);

/** Redis sub-commands whose first word alone is not enough to prove a read. */
const REDIS_READ_SUBCOMMANDS = new Map([
  ['CONFIG', new Set(['GET'])],
  ['CLIENT', new Set(['LIST', 'INFO', 'GETNAME', 'ID'])],
  ['COMMAND', new Set(['DOCS', 'INFO', 'COUNT', 'GETKEYS'])],
  ['ACL', new Set(['WHOAMI', 'LIST', 'CAT', 'USERS', 'GETUSER'])],
]);
// @AI-End xJ9zU 20261022 DSH

// @AI-Begin yK6bV 20261022 DSH
/**
 * Error thrown when the read-only policy refuses a statement.
 * @property code - stable machine-readable reason (`READ_ONLY_CONNECTION`, `READ_ONLY_TOOL`, `EMPLOYED`).
 */
export class DbPolicyError extends Error {
  /**
   * @param message - Chinese, user-facing explanation with a next step.
   * @param code - stable reason code.
   */
  constructor(message, code = 'POLICY_DENIED') {
    super(message);
    this.name = 'DbPolicyError';
    this.code = code;
  }
}

/**
 * Read the first keyword of one statement, skipping comments and `(`.
 * @param statement - statement text.
 * @returns the upper-cased keyword, or an empty string.
 */
export function firstKeyword(statement) {
  let index = 0;
  const text = typeof statement === 'string' ? statement : '';
  while (index < text.length) {
    const ch = text[index];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '(') {
      index += 1;
      continue;
    }
    if (ch === '-' && text[index + 1] === '-') {
      const newline = text.indexOf('\n', index + 2);
      if (newline === -1) return '';
      index = newline + 1;
      continue;
    }
    if (ch === '/' && text[index + 1] === '*') {
      const close = text.indexOf('*/', index + 2);
      if (close === -1) return '';
      index = close + 2;
      continue;
    }
    const match = /^[A-Za-z_]+/.exec(text.slice(index, index + 32));
    return match === null ? '' : match[0].toUpperCase();
  }
  return '';
}
// @AI-End yK6bV 20261022 DSH

// @AI-Begin zL3cW 20261022 DSH
/**
 * Whether one WITH statement carries a data-changing tail (`WITH … INSERT INTO`).
 * @param statement - full statement text.
 * @returns true when an INSERT/UPDATE/DELETE/MERGE keyword appears outside quotes.
 */
function withStatementWrites(statement) {
  const stripped = statement
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ');
  return /\b(INSERT|UPDATE|DELETE|MERGE)\b/i.test(stripped);
}

/**
 * Classify one statement for policy and result shaping.
 * @param statement - statement text (a Redis command line for `kind: 'redis'`).
 * @param kind - `sql` or `redis`.
 * @returns the classification: `{ command, kind, write }`, where `command` is the
 *   executed verb and `kind` is `query`, `update`, `ddl` or `command`.
 */
export function classifyStatement(statement, kind = 'sql') {
  const text = typeof statement === 'string' ? statement.trim() : '';
  if (kind === 'redis') {
    const words = text.split(/\s+/);
    const command = (words[0] === undefined ? '' : words[0]).toUpperCase();
    const sub = (words[1] === undefined ? '' : words[1]).toUpperCase();
    let write = !REDIS_READ_COMMANDS.has(command);
    const readSubcommands = REDIS_READ_SUBCOMMANDS.get(command);
    if (readSubcommands !== undefined) write = !readSubcommands.has(sub);
    return { command: command === '' ? 'REDIS' : command, kind: 'command', write };
  }
  const keyword = firstKeyword(text);
  if (keyword === '') return { command: '', kind: 'command', write: true };
  if (keyword === 'WITH') {
    const write = withStatementWrites(text);
    return { command: keyword, kind: write ? 'update' : 'query', write };
  }
  if (READ_KEYWORDS.has(keyword)) return { command: keyword, kind: 'query', write: false };
  if (DDL_KEYWORDS.has(keyword)) return { command: keyword, kind: 'ddl', write: true };
  if (WRITE_KEYWORDS.has(keyword)) return { command: keyword, kind: keyword === 'CREATE' ? 'ddl' : 'update', write: true };
  return { command: keyword, kind: 'command', write: true };
}

/**
 * Whether one statement is safe to run on a read-only connection.
 * @param statement - statement text.
 * @param kind - `sql` or `redis`.
 * @returns true for reads only.
 */
export function isReadOnlyStatement(statement, kind = 'sql') {
  return classifyStatement(statement, kind).write === false;
}
// @AI-End zL3cW 20261022 DSH

// @AI-Begin aM5dX 20261022 DSH
/**
 * Enforce the read-only policy for one statement.
 *
 * `mode` is what the caller claims to do: `read` (query surface, writes always
 * refuse) or `write` (execute surface, writes need `allowWrite`). The check is
 * monotonic: a read-mode call can never run a write, and a write-mode call still
 * needs the connection flag.
 * @param statement - statement text.
 * @param options - `{ connectionName, allowWrite, mode, kind }`.
 * @returns the statement classification (useful for result shaping).
 * @throws DbPolicyError with a Chinese explanation naming the next step.
 */
export function assertAllowed(statement, options = {}) {
  const connectionName = typeof options.connectionName === 'string' && options.connectionName !== ''
    ? options.connectionName
    : '当前连接';
  const allowWrite = options.allowWrite === true;
  const mode = options.mode === 'write' ? 'write' : 'read';
  const kind = options.kind === 'redis' ? 'redis' : 'sql';
  const classification = classifyStatement(statement, kind);
  if (!classification.write) return classification;
  const verb = classification.command === '' ? '该语句' : classification.command;
  if (!allowWrite) {
    throw new DbPolicyError(
      '连接「' + connectionName + '」是只读连接，拒绝执行写操作（' + verb + '）。请先在面板或工具里把该连接改为「允许写操作」，再重试。',
      'READ_ONLY_CONNECTION',
    );
  }
  if (mode !== 'write') {
    throw new DbPolicyError(
      '这个工具只执行只读语句，检测到写操作（' + verb + '）。请改用 db_execute，并把 confirm 设为 true 明确确认。',
      'READ_ONLY_TOOL',
    );
  }
  return classification;
}
// @AI-End aM5dX 20261022 DSH
