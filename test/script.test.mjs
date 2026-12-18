/**
 * Statement splitting tests for `dsh-database-tools`.
 *
 * Run: node test/script.test.mjs
 * Covers the dialect cases that break naive `split(';')` splitting: quoted
 * semicolons, comments, MySQL DELIMITER directives, Oracle/DM PL/SQL blocks,
 * PostgreSQL dollar quoting, SQL*Plus `/` terminators, and Redis command lines.
 */

// @AI-Begin mQ4rK 20261022 DSH
import { splitStatements, parseCommandLine, isCommentOnly } from '../lib/script.js';

let passed = 0;
let failed = 0;

/**
 * Assert one condition and record the outcome.
 * @param name - test name.
 * @param condition - result of the assertion expression.
 * @param detail - extra text printed on failure.
 */
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    return;
  }
  failed += 1;
  console.log('FAIL ' + name + (detail === '' ? '' : ' :: ' + detail));
}

/**
 * Assert that splitting one script yields exactly the expected statements.
 * @param name - test name.
 * @param text - script text.
 * @param dialect - database dialect.
 * @param expected - expected array of statements.
 */
function expectStatements(name, text, dialect, expected) {
  const actual = splitStatements(text, dialect);
  check(name, JSON.stringify(actual) === JSON.stringify(expected), JSON.stringify(actual));
}
// @AI-End mQ4rK 20261022 DSH

// @AI-Begin nR5sM 20261022 DSH
expectStatements('mysql: two statements', 'SELECT 1; SELECT 2;', 'mysql', ['SELECT 1', 'SELECT 2']);
expectStatements('mysql: semicolon inside string', "SELECT ';' AS a; SELECT 2", 'mysql', ["SELECT ';' AS a", 'SELECT 2']);
expectStatements('mysql: escaped backslash quote', "SELECT 'a\\'b' FROM t; SELECT 2", 'mysql', ["SELECT 'a\\'b' FROM t", 'SELECT 2']);
expectStatements('mysql: comments around statements', '/* c; */ SELECT 1; -- x;\nSELECT 2;', 'mysql', ['/* c; */ SELECT 1', '-- x;\nSELECT 2']);
expectStatements('mysql: DELIMITER routine', 'DELIMITER $$\nCREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END$$\nDELIMITER ;\nSELECT 3;', 'mysql', ['CREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END', 'SELECT 3']);
expectStatements('mysql: comment only script', '-- nothing here', 'mysql', []);
expectStatements('mysql: blank script', '   \n\t ', 'mysql', []);
expectStatements('mysql: no trailing semicolon', 'SELECT 1', 'mysql', ['SELECT 1']);

expectStatements('oracle: plain statements', 'SELECT 1 FROM DUAL; SELECT 2 FROM DUAL;', 'oracle', ['SELECT 1 FROM DUAL', 'SELECT 2 FROM DUAL']);
expectStatements(
  'oracle: PL/SQL block terminated by slash',
  'CREATE OR REPLACE PROCEDURE p AS BEGIN NULL; END;\n/\nSELECT 1 FROM DUAL;',
  'oracle',
  ['CREATE OR REPLACE PROCEDURE p AS BEGIN NULL; END;', 'SELECT 1 FROM DUAL'],
);
expectStatements(
  'oracle: anonymous block',
  'BEGIN\n  DBMS_OUTPUT.PUT_LINE(\'a;b\');\nEND;\n/\n',
  'oracle',
  ["BEGIN\n  DBMS_OUTPUT.PUT_LINE('a;b');\nEND;"],
);
expectStatements('oracle: slash separator only', 'SELECT 1 FROM DUAL;\n/\nSELECT 2 FROM DUAL;', 'oracle', ['SELECT 1 FROM DUAL', 'SELECT 2 FROM DUAL']);
expectStatements('dm: PL/SQL block', 'CREATE OR REPLACE FUNCTION f RETURN INT AS BEGIN RETURN 1; END;\n/\nSELECT f() FROM DUAL;', 'dm', ['CREATE OR REPLACE FUNCTION f RETURN INT AS BEGIN RETURN 1; END;', 'SELECT f() FROM DUAL']);

expectStatements(
  'postgres: dollar-quoted function',
  'CREATE FUNCTION f() RETURNS int AS $$ BEGIN RETURN 1; END; $$ LANGUAGE plpgsql;\nSELECT f();',
  'postgres',
  ['CREATE FUNCTION f() RETURNS int AS $$ BEGIN RETURN 1; END; $$ LANGUAGE plpgsql', 'SELECT f()'],
);
expectStatements('postgres: tagged dollar quote', 'SELECT $tag$a;b$tag$; SELECT 2', 'postgres', ['SELECT $tag$a;b$tag$', 'SELECT 2']);

expectStatements('redis: one command per line', '# comment\nGET a\nSET b 1\n\n', 'redis', ['GET a', 'SET b 1']);
expectStatements('redis: only comments', '# nothing\n-- nothing', 'redis', []);
// @AI-End nR5sM 20261022 DSH

// @AI-Begin pS6tN 20261022 DSH
check('parseCommandLine: quoted json argument', JSON.stringify(parseCommandLine('SET user:1 \'{"name":"张三"}\'')) === JSON.stringify(['SET', 'user:1', '{"name":"张三"}']));
check('parseCommandLine: double quoted spaces', JSON.stringify(parseCommandLine('GET "a b"')) === JSON.stringify(['GET', 'a b']));
check('parseCommandLine: escaped quote', JSON.stringify(parseCommandLine('SET k "a\\"b"')) === JSON.stringify(['SET', 'k', 'a"b']));
check('parseCommandLine: collapse spaces', JSON.stringify(parseCommandLine('  scan   0   match  u*  ')) === JSON.stringify(['scan', '0', 'match', 'u*']));
check('parseCommandLine: empty line', parseCommandLine('   ').length === 0);
let threw = false;
try {
  parseCommandLine('GET "oops');
} catch {
  threw = true;
}
check('parseCommandLine: unbalanced quote throws', threw);

check('isCommentOnly: line comment', isCommentOnly('-- x') === true);
check('isCommentOnly: block comment', isCommentOnly('/* x */') === true);
check('isCommentOnly: whitespace', isCommentOnly('  \n ') === true);
check('isCommentOnly: sql', isCommentOnly('SELECT 1') === false);
check('isCommentOnly: comment then sql', isCommentOnly('-- x\nSELECT 1') === false);
// @AI-End pS6tN 20261022 DSH

// @AI-Begin qT7uP 20261022 DSH
console.log('script.test: ' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed === 0 ? 0 : 1;
// @AI-End qT7uP 20261022 DSH
