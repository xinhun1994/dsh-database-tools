/**
 * Read-only policy tests for `dsh-database-tools`.
 *
 * Run: node test/policy.test.mjs
 * The policy is the only thing standing between a read-only connection and a
 * stray UPDATE, so its classification and every refusal path are pinned here.
 */

// @AI-Begin rU8vQ 20261022 DSH
import { assertAllowed, classifyStatement, isReadOnlyStatement, DbPolicyError } from '../lib/policy.js';

let passed = 0;
let failed = 0;

/**
 * Assert one condition and record the outcome.
 * @param name - test name.
 * @param condition - assertion result.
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
 * Assert that one statement is classified as read or write.
 * @param name - test name.
 * @param statement - statement text.
 * @param kind - `sql` or `redis`.
 * @param write - expected write flag.
 * @param expectedKind - expected result kind.
 */
function expectClass(name, statement, kind, write, expectedKind) {
  const actual = classifyStatement(statement, kind);
  check(name, actual.write === write && actual.kind === expectedKind, JSON.stringify(actual));
}

/**
 * Assert that the policy throws one specific DbPolicyError code.
 * @param name - test name.
 * @param statement - statement text.
 * @param options - policy options.
 * @param code - expected error code.
 */
function expectDenied(name, statement, options, code) {
  try {
    assertAllowed(statement, options);
    check(name, false, 'did not throw');
  } catch (error) {
    check(name, error instanceof DbPolicyError && error.code === code, error instanceof Error ? error.code + ': ' + error.message : String(error));
  }
}
// @AI-End rU8vQ 20261022 DSH

// @AI-Begin sV9wR 20261022 DSH
expectClass('select is read', 'SELECT 1', 'sql', false, 'query');
expectClass('leading comment select is read', '-- note\nSELECT 1', 'sql', false, 'query');
expectClass('parenthesised select is read', '(SELECT 1) UNION (SELECT 2)', 'sql', false, 'query');
expectClass('show is read', 'SHOW TABLES', 'sql', false, 'query');
expectClass('describe is read', 'DESCRIBE t_user', 'sql', false, 'query');
expectClass('explain is read', 'EXPLAIN SELECT 1', 'sql', false, 'query');
expectClass('with select is read', 'WITH x AS (SELECT 1) SELECT * FROM x', 'sql', false, 'query');
expectClass('with insert is write', 'WITH x AS (SELECT 1) INSERT INTO t SELECT * FROM x', 'sql', true, 'update');
expectClass('insert is write', 'INSERT INTO t VALUES (1)', 'sql', true, 'update');
expectClass('update is write', 'UPDATE t SET a = 1', 'sql', true, 'update');
expectClass('delete is write', 'DELETE FROM t', 'sql', true, 'update');
expectClass('merge is write', 'MERGE INTO t USING s ON (1=1) WHEN MATCHED THEN UPDATE SET a = 1', 'sql', true, 'update');
expectClass('create table is ddl', 'CREATE TABLE t (a INT)', 'sql', true, 'ddl');
expectClass('alter table is ddl', 'ALTER TABLE t ADD COLUMN b INT', 'sql', true, 'ddl');
expectClass('drop table is ddl', 'DROP TABLE t', 'sql', true, 'ddl');
expectClass('truncate is ddl', 'TRUNCATE TABLE t', 'sql', true, 'ddl');
expectClass('grant is ddl', 'GRANT SELECT ON t TO u', 'sql', true, 'ddl');
expectClass('plsql block is write', 'BEGIN NULL; END;', 'sql', true, 'update');
expectClass('select with quoted write word is read', "SELECT 'please UPDATE me' AS s", 'sql', false, 'query');
expectClass('unknown keyword is write', 'FOOBAR baz', 'sql', true, 'command');
expectClass('empty statement is write', '   ', 'sql', true, 'command');

expectClass('redis get is read', 'GET k', 'redis', false, 'command');
expectClass('redis scan is read', 'SCAN 0 MATCH user:* COUNT 10', 'redis', false, 'command');
expectClass('redis hgetall is read', 'HGETALL h', 'redis', false, 'command');
expectClass('redis set is write', 'SET k v', 'redis', true, 'command');
expectClass('redis del is write', 'DEL k', 'redis', true, 'command');
expectClass('redis flushall is write', 'FLUSHALL', 'redis', true, 'command');
expectClass('redis config get is read', 'CONFIG GET maxmemory', 'redis', false, 'command');
expectClass('redis config set is write', 'CONFIG SET maxmemory 1gb', 'redis', true, 'command');
expectClass('redis client kill is write', 'CLIENT KILL ADDR 1.2.3.4:5', 'redis', true, 'command');

check('isReadOnlyStatement sql', isReadOnlyStatement('SELECT 1') === true);
check('isReadOnlyStatement write', isReadOnlyStatement('DELETE FROM t') === false);
// @AI-End sV9wR 20261022 DSH

// @AI-Begin tW2xS 20261022 DSH
check('allow read on read-only connection', assertAllowed('SELECT 1', { connectionName: 'prod', allowWrite: false, mode: 'read', kind: 'sql' }).kind === 'query');
check('allow write on writable connection in write mode', assertAllowed('UPDATE t SET a = 1', { connectionName: 'dev', allowWrite: true, mode: 'write', kind: 'sql' }).kind === 'update');
expectDenied('deny write on read-only connection in write mode', 'UPDATE t SET a = 1', { connectionName: 'prod', allowWrite: false, mode: 'write', kind: 'sql' }, 'READ_ONLY_CONNECTION');
expectDenied('deny write on writable connection in read mode', 'UPDATE t SET a = 1', { connectionName: 'dev', allowWrite: true, mode: 'read', kind: 'sql' }, 'READ_ONLY_TOOL');
expectDenied('deny redis write on read-only connection', 'SET k v', { connectionName: 'cache', allowWrite: false, mode: 'read', kind: 'redis' }, 'READ_ONLY_CONNECTION');
expectDenied('deny plsql block in read mode', 'BEGIN NULL; END;', { connectionName: 'dev', allowWrite: true, mode: 'read', kind: 'sql' }, 'READ_ONLY_TOOL');

let message = '';
try {
  assertAllowed('DROP TABLE t', { connectionName: '生产库', allowWrite: false, mode: 'write', kind: 'sql' });
} catch (error) {
  message = error instanceof Error ? error.message : '';
}
check('denial names the connection and the next step', message.includes('生产库') && message.includes('允许写操作'), message);
// @AI-End tW2xS 20261022 DSH

// @AI-Begin uX3yT 20261022 DSH
console.log('policy.test: ' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed === 0 ? 0 : 1;
// @AI-End uX3yT 20261022 DSH
