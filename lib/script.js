/**
 * SQL / Redis command splitting for the `dsh-database-tools` bundle.
 *
 * The Host splits one pasted script into the individual statements it executes,
 * because every driver speaks "one statement per round trip". Splitting has to
 * understand the lexical shape of each dialect so a semicolon inside a string,
 * a comment, a PostgreSQL dollar-quoted body, or an Oracle/DM PL/SQL block never
 * becomes a statement boundary.
 *
 * Dialects: `mysql`, `oracle`, `dm`, `postgres`, `redis`.
 */

// @AI-Begin sD4kP 20261022 DSH
/** Dialects that speak SQL and therefore use statement terminators. */
const SQL_DIALECTS = new Set(['mysql', 'oracle', 'dm', 'postgres']);

/** Dialects whose PL/SQL-style blocks end at a lone `/` line (SQL*Plus / disql). */
const BLOCK_DIALECTS = new Set(['oracle', 'dm']);

/**
 * Split one script into the statements that should be executed in order.
 *
 * Empty statements and comment-only fragments are dropped, so a script that is
 * only `-- nothing here` produces an empty list instead of an empty statement.
 * For `oracle`/`dm`, a PL/SQL block (`BEGIN`, `DECLARE`, `CREATE PROCEDURE`, …)
 * runs to a line containing only `/`, or to the end of the script; every other
 * statement ends at the dialect delimiter. `mysql` honours `DELIMITER <x>`
 * directives so routines with inner semicolons split correctly.
 *
 * @param text - raw script text.
 * @param dialect - one of `mysql`, `oracle`, `dm`, `postgres`, `redis`; unknown
 *   values fall back to plain semicolon splitting.
 * @returns the statements in source order.
 */
export function splitStatements(text, dialect = 'mysql') {
  if (typeof text !== 'string' || text.trim() === '') return [];
  if (dialect === 'redis') return splitRedisCommands(text);
  return splitSql(text, SQL_DIALECTS.has(dialect) ? dialect : 'mysql');
}
// @AI-End sD4kP 20261022 DSH

// @AI-Begin tE7nQ 20261022 DSH
/**
 * Split a Redis command script: one command per line, `#`/`--` lines are comments.
 * @param text - raw script text.
 * @returns the non-empty command lines, trimmed.
 */
function splitRedisCommands(text) {
  const commands = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('--')) continue;
    commands.push(trimmed);
  }
  return commands;
}

/**
 * Tokenize one Redis command line, honouring single quotes, double quotes and
 * backslash escapes inside double quotes.
 * @param line - one command line such as `SET user:1 '{"name":"张三"}'`.
 * @returns the command words.
 * @throws Error when a quote is never closed.
 */
export function parseCommandLine(line) {
  const words = [];
  let current = '';
  let quote = null;
  let started = false;
  const source = typeof line === 'string' ? line : '';
  for (let index = 0; index < source.length; index += 1) {
    const ch = source[index];
    if (quote !== null) {
      if (ch === '\\' && quote === '"' && index + 1 < source.length) {
        index += 1;
        current += source[index];
        started = true;
        continue;
      }
      if (ch === quote) {
        quote = null;
        started = true;
        continue;
      }
      current += ch;
      started = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      if (started) {
        words.push(current);
        current = '';
        started = false;
      }
      continue;
    }
    current += ch;
    started = true;
  }
  if (quote !== null) throw new Error('命令里的引号没有闭合，请检查脚本');
  if (started) words.push(current);
  return words;
}
// @AI-End tE7nQ 20261022 DSH

// @AI-Begin uF2wR 20261022 DSH
/**
 * Whether one fragment carries no executable content: only whitespace and comments.
 * @param text - candidate statement fragment.
 * @returns true when nothing would be sent to the server.
 */
export function isCommentOnly(text) {
  if (typeof text !== 'string') return true;
  let index = 0;
  while (index < text.length) {
    const ch = text[index];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      index += 1;
      continue;
    }
    if (ch === '-' && text[index + 1] === '-') {
      const newline = text.indexOf('\n', index + 2);
      if (newline === -1) return true;
      index = newline + 1;
      continue;
    }
    if (ch === '#') {
      const newline = text.indexOf('\n', index + 1);
      if (newline === -1) return true;
      index = newline + 1;
      continue;
    }
    if (ch === '/' && text[index + 1] === '*') {
      const close = text.indexOf('*/', index + 2);
      if (close === -1) return true;
      index = close + 2;
      continue;
    }
    return false;
  }
  return true;
}
// @AI-End uF2wR 20261022 DSH

// @AI-Begin vG5xS 20261022 DSH
/**
 * Trim one statement and drop a trailing delimiter left over from block scanning.
 * @param text - raw statement fragment.
 * @returns the statement text sent to the driver.
 */
function trimStatement(text) {
  return text.replace(/^\s+/, '').replace(/\s+$/, '');
}

/**
 * Whether a statement head opens a PL/SQL block that only ends at a lone `/`.
 * @param head - statement text scanned so far.
 * @returns true for `BEGIN`, `DECLARE` and `CREATE … PROCEDURE/FUNCTION/…`.
 */
function isBlockHead(head) {
  const keyword = leadingKeyword(head);
  if (keyword === 'BEGIN' || keyword === 'DECLARE') return true;
  if (keyword !== 'CREATE') return false;
  return /\b(PROCEDURE|FUNCTION|TRIGGER|PACKAGE|PACKAGE\s+BODY|TYPE|TYPE\s+BODY|JAVA)\b/i.test(head);
}

/**
 * Read the first SQL keyword of a fragment, skipping comments and parentheses.
 * @param text - statement fragment.
 * @returns the upper-cased keyword, or an empty string when none is present.
 */
function leadingKeyword(text) {
  let index = 0;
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
    if (ch === '/') {
      if (text[index + 1] === '*') {
        const close = text.indexOf('*/', index + 2);
        if (close === -1) return '';
        index = close + 2;
        continue;
      }
      // A lone `/` terminator line is not a keyword.
      return '';
    }
    const match = /^[A-Za-z_]+/.exec(text.slice(index, index + 32));
    return match === null ? '' : match[0].toUpperCase();
  }
  return '';
}

/**
 * Whether the position starts a line containing only a `/` terminator.
 * @param text - whole script.
 * @param index - candidate position of the `/`.
 * @returns the index just after the terminator line, or -1 when not a terminator.
 */
function slashLineEnd(text, index) {
  if (index !== 0 && text[index - 1] !== '\n') return -1;
  let cursor = index + 1;
  while (cursor < text.length && (text[cursor] === ' ' || text[cursor] === '\t' || text[cursor] === '\r')) {
    cursor += 1;
  }
  if (cursor >= text.length) return cursor;
  if (text[cursor] !== '\n') return -1;
  return cursor + 1;
}
// @AI-End vG5xS 20261022 DSH

// @AI-Begin wH8yT 20261022 DSH
/**
 * Split one SQL script with a dialect-aware lexer.
 * @param text - raw script text.
 * @param dialect - `mysql`, `oracle`, `dm` or `postgres`.
 * @returns the statements in source order.
 */
function splitSql(text, dialect) {
  const isMysql = dialect === 'mysql';
  const isBlockDialect = BLOCK_DIALECTS.has(dialect);
  const isPostgres = dialect === 'postgres';
  const statements = [];
  let start = 0;
  let index = 0;
  let delimiter = ';';
  let state = 'code';
  let dollarTag = '';
  let blockMode = false;

  /**
   * Store the fragment ending at `end` when it carries any content.
   * @param end - exclusive end offset of the candidate statement.
   */
  const flush = (end) => {
    const chunk = text.slice(start, end);
    if (!isCommentOnly(chunk)) {
      const statement = trimStatement(chunk);
      if (statement !== '') statements.push(statement);
    }
  };

  while (index < text.length) {
    const ch = text[index];
    const next = text[index + 1];

    if (state === 'lineComment') {
      if (ch === '\n') state = 'code';
      index += 1;
      continue;
    }
    if (state === 'blockComment') {
      if (ch === '*' && next === '/') {
        state = 'code';
        index += 2;
        continue;
      }
      index += 1;
      continue;
    }
    if (state === 'single') {
      if (isMysql && ch === '\\') {
        index += 2;
        continue;
      }
      if (ch === "'") {
        if (next === "'") {
          index += 2;
          continue;
        }
        state = 'code';
        index += 1;
        continue;
      }
      index += 1;
      continue;
    }
    if (state === 'double') {
      if (isMysql && ch === '\\') {
        index += 2;
        continue;
      }
      if (ch === '"') {
        if (next === '"') {
          index += 2;
          continue;
        }
        state = 'code';
      }
      index += 1;
      continue;
    }
    if (state === 'backtick') {
      if (ch === '`') {
        if (next === '`') {
          index += 2;
          continue;
        }
        state = 'code';
      }
      index += 1;
      continue;
    }
    if (state === 'dollar') {
      const closing = '$' + dollarTag + '$';
      if (text.startsWith(closing, index)) {
        state = 'code';
        index += closing.length;
        continue;
      }
      index += 1;
      continue;
    }

    if (blockMode) {
      if (ch === '\n') {
        let cursor = index + 1;
        while (cursor < text.length && (text[cursor] === ' ' || text[cursor] === '\t' || text[cursor] === '\r')) {
          cursor += 1;
        }
        if (text[cursor] === '/') {
          let after = cursor + 1;
          while (after < text.length && (text[after] === ' ' || text[after] === '\t' || text[after] === '\r')) {
            after += 1;
          }
          if (after >= text.length || text[after] === '\n') {
            flush(index);
            if (after < text.length && text[after] === '\n') after += 1;
            blockMode = false;
            start = after;
            index = after;
            continue;
          }
        }
      }
      index += 1;
      continue;
    }

    if (ch === '-' && next === '-') {
      state = 'lineComment';
      index += 2;
      continue;
    }
    if (isMysql && ch === '#') {
      state = 'lineComment';
      index += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      state = 'blockComment';
      index += 2;
      continue;
    }
    if (ch === "'") {
      state = 'single';
      index += 1;
      continue;
    }
    if (ch === '"') {
      state = 'double';
      index += 1;
      continue;
    }
    if (ch === '`') {
      state = 'backtick';
      index += 1;
      continue;
    }
    if (isPostgres && ch === '$') {
      const match = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(index, index + 64));
      if (match !== null) {
        dollarTag = match[1] === undefined ? '' : match[1];
        state = 'dollar';
        index += match[0].length;
        continue;
      }
    }

    if (isMysql && (index === 0 || text[index - 1] === '\n')) {
      const directive = /^DELIMITER[ \t]+(\S+)[^\n]*\n?/i.exec(text.slice(index, index + 80));
      if (directive !== null) {
        flush(index);
        delimiter = directive[1];
        start = index + directive[0].length;
        index = start;
        continue;
      }
    }

    if (ch === '/') {
      const after = slashLineEnd(text, index);
      if (after !== -1) {
        flush(index);
        start = after;
        index = after;
        continue;
      }
    }

    if (text.startsWith(delimiter, index)) {
      if (isBlockDialect && isBlockHead(text.slice(start, index))) {
        blockMode = true;
        index += delimiter.length;
        continue;
      }
      flush(index);
      index += delimiter.length;
      start = index;
      continue;
    }

    index += 1;
  }

  if (start < text.length) flush(text.length);
  return statements;
}
// @AI-End wH8yT 20261022 DSH
