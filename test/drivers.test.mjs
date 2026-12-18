/**
 * Driver-layer self tests for `dsh-database-tools`.
 *
 * Run with `node test/drivers.test.mjs`. The suite covers:
 *  - all five driver modules load and expose the contract surface;
 *  - the Lead-owned registry lazily loads them and wraps failures;
 *  - invalid records and closed ports fail with Chinese, password-free errors;
 *  - the self-contained Redis client end to end against a fake RESP server
 *    (AUTH success/failure, ACL user, PING, SET/GET quoting, HGETALL, ERROR
 *    replies, SELECT, SCAN composite replies, timeouts, close idempotency).
 *
 * Real Oracle / MySQL / PostgreSQL / DM servers are not available here, so those
 * drivers are verified through module shape, argument validation, and their
 * connection-failure paths only.
 */

// @AI-Begin tD1aB 20261022 DSH
import assert from 'node:assert/strict';
import { createFakeRedisServer } from './redis-fake-server.mjs';

/** Marker used to prove no error message ever leaks the password. */
const SECRET_MARKER = 'S3cr3t-Marker-2026';

/** Closed port used for connection-failure tests. */
const CLOSED_PORT = 1;

/** Tiny test harness counters. */
const results = { passed: 0, failed: 0 };
const failures = [];

/** Driver modules under test, in registry order. */
const DRIVER_SPECS = [
  { type: 'dm', kind: 'sql', defaultPort: 5236, path: '../lib/drivers/dm.js' },
  { type: 'oracle', kind: 'sql', defaultPort: 1521, path: '../lib/drivers/oracle.js' },
  { type: 'mysql', kind: 'sql', defaultPort: 3306, path: '../lib/drivers/mysql.js' },
  { type: 'postgres', kind: 'sql', defaultPort: 5432, path: '../lib/drivers/postgres.js' },
  { type: 'redis', kind: 'redis', defaultPort: 6379, path: '../lib/drivers/redis.js' },
];

/**
 * Run one named test and record the outcome.
 * @param name - test name printed to the console.
 * @param fn - async test body.
 */
async function check(name, fn) {
  try {
    await fn();
    results.passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    results.failed += 1;
    failures.push({ name, error });
    const detail = error instanceof Error ? error.message : String(error);
    console.log(`FAIL ${name}: ${detail}`);
  }
}

/**
 * Await a call that must reject and return its error.
 * @param fn - function returning a promise.
 * @returns the rejection reason.
 */
async function rejection(fn) {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error('预期失败但调用成功了');
}

/**
 * Whether an error is the lazy-load DRIVER_UNAVAILABLE error.
 * @param error - thrown value.
 * @returns true when the driver package is missing.
 */
function isDriverUnavailable(error) {
  return error !== null && typeof error === 'object' && error.code === 'DRIVER_UNAVAILABLE';
}

/**
 * Assert one error message is Chinese, actionable, and password free.
 * @param label - test label used in assertion messages.
 * @param error - thrown value.
 */
function assertChineseFailure(label, error) {
  const message = error instanceof Error ? error.message : String(error);
  assert.ok(message.length > 0, `${label}: 错误消息不能为空`);
  assert.match(message, /[\u4e00-\u9fa5]/u, `${label}: 错误消息必须是中文，实际：${message}`);
  assert.ok(!message.includes(SECRET_MARKER), `${label}: 错误消息不得包含密码，实际：${message}`);
}

/**
 * Run one async block against a fake Redis server and always close it.
 * @param options - fake server options.
 * @param fn - test body receiving the server handle.
 */
async function withRedisServer(options, fn) {
  const server = await createFakeRedisServer(options);
  try {
    await fn(server);
  } finally {
    await server.close();
  }
}

/**
 * Build one connection record for a fake Redis server.
 * @param server - fake server handle.
 * @param overrides - record overrides.
 * @returns the connection record.
 */
function redisRecord(server, overrides = {}) {
  return {
    id: 'db-test0001',
    name: 'redis-test',
    type: 'redis',
    host: server.host,
    port: server.port,
    user: '',
    database: '0',
    schema: '',
    options: {},
    allowWrite: false,
    passwordRef: 'DSH_DB_TEST0001_PASSWORD',
    ...overrides,
  };
}
// @AI-End tD1aB 20261022 DSH

// @AI-Begin tD2bC 20261022 DSH
/** Loaded driver modules keyed by type, filled by the shape test. */
const drivers = new Map();

await check('五个驱动模块可 import 且导出 type/kind/defaultPort/connect', async () => {
  for (const spec of DRIVER_SPECS) {
    const module = await import(spec.path);
    assert.equal(module.type, spec.type, `${spec.type}: type 导出不正确`);
    assert.equal(module.kind, spec.kind, `${spec.type}: kind 导出不正确`);
    assert.equal(module.defaultPort, spec.defaultPort, `${spec.type}: defaultPort 导出不正确`);
    assert.equal(typeof module.connect, 'function', `${spec.type}: connect 必须是函数`);
    drivers.set(spec.type, module);
  }
  assert.equal(drivers.size, 5);
});

await check('注册表 DRIVER_PORTS 与各驱动的 defaultPort 一致', async () => {
  const registry = await import('../lib/drivers/index.js');
  assert.deepEqual(registry.DRIVER_TYPES, ['dm', 'oracle', 'mysql', 'postgres', 'redis']);
  for (const spec of DRIVER_SPECS) {
    assert.equal(registry.DRIVER_PORTS[spec.type], spec.defaultPort, `${spec.type}: 注册表端口不一致`);
  }
  assert.equal(registry.DRIVER_LABELS.mysql, 'MySQL');
});

await check('注册表 loadDriver 懒加载并缓存同一个模块', async () => {
  const registry = await import('../lib/drivers/index.js');
  for (const spec of DRIVER_SPECS) {
    const first = await registry.loadDriver(spec.type);
    const second = await registry.loadDriver(spec.type);
    assert.equal(first, second, `${spec.type}: loadDriver 必须缓存模块`);
    assert.equal(first.type, spec.type);
    assert.equal(await registry.loadDriver(spec.type.toUpperCase()), first, `${spec.type}: 类型应大小写不敏感`);
  }
});

await check('注册表对未知类型与连接失败给出中文错误码', async () => {
  const registry = await import('../lib/drivers/index.js');
  const unknown = await rejection(() => registry.loadDriver('sqlite'));
  assert.equal(unknown.code, 'UNKNOWN_TYPE');
  assertChineseFailure('未知类型', unknown);
  assert.match(unknown.message, /不支持的数据库类型/u);

  const connectFailure = await rejection(() =>
    registry.createSession(
      { id: 'db-bad00001', name: '坏连接', type: 'mysql', host: '127.0.0.1', port: 999999, user: 'root', database: '' },
      SECRET_MARKER,
      { timeoutMs: 2000 },
    ),
  );
  assert.equal(connectFailure.code, 'CONNECT_FAILED');
  assertChineseFailure('注册表连接失败', connectFailure);
});
// @AI-End tD2bC 20261022 DSH

// @AI-Begin tD3cD 20261022 DSH
await check('五个驱动拒绝了非法端口并给出中文错误', async () => {
  for (const spec of DRIVER_SPECS) {
    const driver = drivers.get(spec.type);
    const error = await rejection(() =>
      driver.connect({ host: '127.0.0.1', port: 999999, user: 'tester', database: '0', schema: '', options: {} }, SECRET_MARKER, { timeoutMs: 2000 }),
    );
    assertChineseFailure(`${spec.type} 非法端口`, error);
    assert.match(error.message, /端口/u, `${spec.type}: 端口错误应提示端口，实际：${error.message}`);
  }
});

await check('Oracle/达梦 缺少用户名时立即给出中文错误', async () => {
  for (const type of ['oracle', 'dm']) {
    const driver = drivers.get(type);
    const error = await rejection(() =>
      driver.connect({ host: '127.0.0.1', port: 1, user: '', database: '', schema: '', options: {} }, SECRET_MARKER, { timeoutMs: 2000 }),
    );
    if (isDriverUnavailable(error)) {
      assertChineseFailure(`${type} 依赖缺失`, error);
      assert.match(error.message, /npm install/u);
      continue;
    }
    assertChineseFailure(`${type} 缺少用户名`, error);
    assert.match(error.message, /用户名/u, `${type}: 应提示缺少用户名，实际：${error.message}`);
  }
});

await check('PostgreSQL 拒绝非法 schema，Redis 拒绝非法库序号', async () => {
  const postgres = drivers.get('postgres');
  const schemaError = await rejection(() =>
    postgres.connect({ host: '127.0.0.1', port: 1, user: 'pg', database: 'pg', schema: 'bad schema', options: {} }, SECRET_MARKER, { timeoutMs: 2000 }),
  );
  assertChineseFailure('PG 非法 schema', schemaError);
  assert.match(schemaError.message, /schema/u);

  const redis = drivers.get('redis');
  const databaseError = await rejection(() =>
    redis.connect({ host: '127.0.0.1', port: 1, user: '', database: 'x', schema: '', options: {} }, SECRET_MARKER, { timeoutMs: 2000 }),
  );
  assertChineseFailure('Redis 非法库序号', databaseError);
  assert.match(databaseError.message, /数据库序号/u);
});

await check('四个 SQL 驱动连接不存在端口时给出中文错误且不泄漏密码', async () => {
  const cases = [
    { type: 'mysql', user: 'root', database: 'test' },
    { type: 'postgres', user: 'postgres', database: 'postgres' },
    { type: 'oracle', user: 'system', database: 'ORCL' },
    { type: 'dm', user: 'SYSDBA', database: '' },
  ];
  for (const entry of cases) {
    const driver = drivers.get(entry.type);
    const error = await rejection(() =>
      driver.connect(
        { host: '127.0.0.1', port: CLOSED_PORT, user: entry.user, database: entry.database, schema: '', options: {} },
        SECRET_MARKER,
        { timeoutMs: 3000 },
      ),
    );
    assertChineseFailure(`${entry.type} 连接失败`, error);
    if (isDriverUnavailable(error)) {
      assert.match(error.message, /npm install/u, `${entry.type}: 缺依赖时应提示安装`);
      continue;
    }
    assert.match(error.message, /连接|超时|失败/u, `${entry.type}: 应描述连接失败，实际：${error.message}`);
    assert.match(error.message, /127\.0\.0\.1/u, `${entry.type}: 应包含主机地址，实际：${error.message}`);
  }
});
// @AI-End tD3cD 20261022 DSH

// @AI-Begin tD4dE 20261022 DSH
await check('Redis AUTH 成功：版本、PING、结果结构与 close 幂等', async () => {
  await withRedisServer({ user: 'default', password: 'right-pass', version: '7.2.0-fake' }, async (server) => {
    const session = await drivers
      .get('redis')
      .connect(redisRecord(server, { user: 'default' }), 'right-pass', { timeoutMs: 3000 });
    try {
      assert.equal(session.kind, 'redis');
      assert.equal(session.serverVersion, '7.2.0-fake');
      const ping = await session.execute('PING', { maxRows: 10, timeoutMs: 2000 });
      assert.equal(ping.sql, 'PING');
      assert.equal(ping.kind, 'command');
      assert.deepEqual(ping.columns, [{ name: 'reply', type: '' }]);
      assert.deepEqual(ping.rows, [['PONG']]);
      assert.equal(ping.rowCount, 1);
      assert.equal(ping.affectedRows, null);
      assert.equal(ping.truncated, false);
      assert.equal(typeof ping.durationMs, 'number');
      assert.equal(typeof ping.message, 'string');
      assert.deepEqual(await session.listTables(), []);
      assert.deepEqual(await session.describeTable('whatever'), []);
    } finally {
      await session.close();
      await session.close();
    }
  });
});

await check('Redis AUTH 失败：密码错误与 ACL 用户错误都是中文错误且不泄漏密码', async () => {
  await withRedisServer({ user: 'default', password: 'right-pass' }, async (server) => {
    const wrongPassword = await rejection(() =>
      drivers.get('redis').connect(redisRecord(server, { user: 'default' }), 'wrong-pass', { timeoutMs: 3000 }),
    );
    assert.equal(wrongPassword.code, 'DSH_DB_REDIS_AUTH');
    assertChineseFailure('Redis 密码错误', wrongPassword);
    assert.match(wrongPassword.message, /认证失败/u);
    assert.ok(!wrongPassword.message.includes('wrong-pass'), '错误消息不得回显密码');

    const wrongUser = await rejection(() =>
      drivers.get('redis').connect(redisRecord(server, { user: 'nobody' }), 'right-pass', { timeoutMs: 3000 }),
    );
    assert.equal(wrongUser.code, 'DSH_DB_REDIS_AUTH');
    assertChineseFailure('Redis ACL 用户错误', wrongUser);
    assert.match(wrongUser.message, /认证失败/u);
  });
});

await check('Redis 无密码服务器可直接连接，NOAUTH 错误带中文提示', async () => {
  await withRedisServer({}, async (server) => {
    const session = await drivers.get('redis').connect(redisRecord(server), '', { timeoutMs: 3000 });
    try {
      const pong = await session.execute('PING');
      assert.deepEqual(pong.rows, [['PONG']]);
    } finally {
      await session.close();
    }
    const tolerant = await drivers.get('redis').connect(redisRecord(server), undefined, undefined);
    try {
      assert.deepEqual((await tolerant.execute('PING')).rows, [['PONG']]);
    } finally {
      await tolerant.close();
    }
  });

  await withRedisServer({ password: 'right-pass' }, async (server) => {
    const session = await drivers.get('redis').connect(redisRecord(server), '', { timeoutMs: 3000 });
    try {
      const error = await rejection(() => session.execute('PING'));
      assertChineseFailure('Redis NOAUTH', error);
      assert.match(error.message, /NOAUTH|认证/u);
    } finally {
      await session.close();
    }
  });
});
// @AI-End tD4dE 20261022 DSH

// @AI-Begin tD5eF 20261022 DSH
await check('Redis SET/GET：引号、转义、nil 与复合回复', async () => {
  await withRedisServer({}, async (server) => {
    const session = await drivers.get('redis').connect(redisRecord(server), '', { timeoutMs: 3000 });
    try {
      const setResult = await session.execute('SET greeting "hello world"');
      assert.deepEqual(setResult.rows, [['OK']]);
      assert.equal(setResult.message, 'OK');

      const getResult = await session.execute('GET greeting');
      assert.deepEqual(getResult.rows, [['hello world']]);

      await session.execute("SET single 'single quoted value'");
      assert.deepEqual((await session.execute('GET single')).rows, [['single quoted value']]);

      await session.execute('SET escaped "tab\\tend"');
      assert.deepEqual((await session.execute('GET escaped')).rows, [['tab\tend']]);

      const missing = await session.execute('GET missing-key');
      assert.deepEqual(missing.rows, [[null]]);
      assert.match(missing.message, /nil/u);

      const hashWrite = await session.execute('HSET user:1 name 张三 age 30');
      assert.deepEqual(hashWrite.rows, [['2']]);
      const hashRead = await session.execute('HGETALL user:1');
      const hashText = hashRead.rows[0][0];
      assert.equal(typeof hashText, 'string');
      assert.deepEqual(JSON.parse(hashText), ['name', '张三', 'age', '30']);

      const scan = await session.execute('SCAN 0');
      const scanned = JSON.parse(scan.rows[0][0]);
      assert.equal(Array.isArray(scanned), true);
      assert.equal(scanned[0], '0');
      assert.equal(Array.isArray(scanned[1]), true);
      assert.ok(scanned[1].includes('greeting'), 'SCAN 应返回已有键');

      const keys = await session.execute('KEYS *');
      const keyList = JSON.parse(keys.rows[0][0]);
      assert.ok(keyList.includes('user:1'));

      await session.execute('SET trunc:1 v');
      await session.execute('SET trunc:2 v');
      await session.execute('SET trunc:3 v');
      const limited = await session.execute('KEYS trunc:*', { maxRows: 2 });
      assert.equal(limited.truncated, true);
      assert.equal(JSON.parse(limited.rows[0][0]).length, 2);
      assert.match(limited.message, /已截断/u);
      const full = await session.execute('KEYS trunc:*', { maxRows: 10 });
      assert.equal(full.truncated, false);
      assert.equal(JSON.parse(full.rows[0][0]).length, 3);
    } finally {
      await session.close();
    }
  });
});

await check('Redis ERROR 回复转成中文错误，SELECT 切库相互隔离', async () => {
  await withRedisServer({ password: 'right-pass' }, async (server) => {
    const first = await drivers.get('redis').connect(redisRecord(server, { database: '0' }), 'right-pass', { timeoutMs: 3000 });
    const second = await drivers.get('redis').connect(redisRecord(server, { database: '2' }), 'right-pass', { timeoutMs: 3000 });
    try {
      await first.execute('SET shared zero');
      await second.execute('SET shared two');
      assert.deepEqual((await first.execute('GET shared')).rows, [['zero']]);
      assert.deepEqual((await second.execute('GET shared')).rows, [['two']]);
      assert.deepEqual((await second.execute('GET only-in-db2')).rows, [[null]]);

      await first.execute('SET counter abc');
      const error = await rejection(() => first.execute('INCR counter'));
      assertChineseFailure('Redis ERROR 回复', error);
      assert.match(error.message, /命令执行失败/u);
      assert.match(error.message, /integer/u);

      const unknown = await rejection(() => first.execute('NOPE a b'));
      assertChineseFailure('Redis 未知命令', unknown);
      assert.match(unknown.message, /unknown command/u);
    } finally {
      await first.close();
      await second.close();
    }
  });
});
// @AI-End tD5eF 20261022 DSH

// @AI-Begin tD6fG 20261022 DSH
await check('Redis 命令超时销毁连接，随后执行报连接已关闭', async () => {
  await withRedisServer({}, async (server) => {
    const session = await drivers.get('redis').connect(redisRecord(server), '', { timeoutMs: 3000 });
    try {
      const startedAt = Date.now();
      const error = await rejection(() => session.execute('SLOW', { timeoutMs: 1000 }));
      assert.equal(error.code, 'DSH_DB_TIMEOUT');
      assertChineseFailure('Redis 命令超时', error);
      assert.match(error.message, /超时/u);
      assert.ok(Date.now() - startedAt >= 900, '超时不应提前触发');

      const closed = await rejection(() => session.execute('PING'));
      assert.equal(closed.code, 'DSH_DB_REDIS_CLOSED');
      assertChineseFailure('Redis 超时后关闭', closed);
      assert.match(closed.message, /连接已关闭/u);
    } finally {
      await session.close();
    }
  });
});

await check('Redis 命令文本校验：空命令、注释行、未闭合引号', async () => {
  await withRedisServer({}, async (server) => {
    const session = await drivers.get('redis').connect(redisRecord(server), '', { timeoutMs: 3000 });
    try {
      for (const text of ['', '   ', '# just a comment']) {
        const error = await rejection(() => session.execute(text));
        assertChineseFailure('Redis 空命令', error);
        assert.match(error.message, /命令为空/u);
      }
      const quoteError = await rejection(() => session.execute('SET broken "unclosed'));
      assertChineseFailure('Redis 引号', quoteError);
      assert.match(quoteError.message, /引号/u);

      await session.execute('QUIT');
      const afterQuit = await rejection(() => session.execute('PING'));
      assertChineseFailure('Redis QUIT 后执行', afterQuit);
      assert.match(afterQuit.message, /连接已关闭|连接已断开/u);
    } finally {
      await session.close();
    }
  });
});

await check('Redis 连接不存在端口时给出中文错误且不泄漏密码', async () => {
  const error = await rejection(() =>
    drivers.get('redis').connect(
      { host: '127.0.0.1', port: CLOSED_PORT, user: '', database: '0', schema: '', options: {} },
      SECRET_MARKER,
      { timeoutMs: 2000 },
    ),
  );
  assertChineseFailure('Redis 连接失败', error);
  assert.match(error.message, /连接 Redis (失败|超时)/u);
  assert.match(error.message, /127\.0\.0\.1/u);
});
// @AI-End tD6fG 20261022 DSH

// @AI-Begin tD7gH 20261022 DSH
await check('Redis 通过注册表 createSession 可用（集成）', async () => {
  await withRedisServer({ password: 'right-pass' }, async (server) => {
    const registry = await import('../lib/drivers/index.js');
    const session = await registry.createSession(redisRecord(server), 'right-pass', { timeoutMs: 3000, maxRows: 50 });
    try {
      assert.equal(session.kind, 'redis');
      const result = await session.execute('PING');
      assert.deepEqual(result.rows, [['PONG']]);
    } finally {
      await session.close();
    }
  });
});

await check('驱动注册表 describeDrivers 报告 Redis 为内置驱动', async () => {
  const registry = await import('../lib/drivers/index.js');
  const driversInfo = registry.describeDrivers();
  assert.equal(driversInfo.redis.kind, 'redis');
  assert.equal(driversInfo.redis.label, 'Redis');
  assert.equal(driversInfo.mysql.kind, 'sql');
  assert.equal(typeof driversInfo.mysql.presence, 'string');
});
// @AI-End tD7gH 20261022 DSH

// @AI-Begin tD9jK 20261023 DSH
await check('Oracle SYS 账号自动使用 SYSDBA 身份', async () => {
  const oracle = await import('../lib/drivers/oracle.js');
  assert.equal(typeof oracle.resolvePrivilege, 'function');
  assert.equal(oracle.resolvePrivilege({ user: 'sys', options: {} }), 'SYSDBA');
  assert.equal(oracle.resolvePrivilege({ user: 'SYS', options: {} }), 'SYSDBA');
  assert.equal(oracle.resolvePrivilege({ user: 'system', options: {} }), '');
  assert.equal(oracle.resolvePrivilege({ user: 'sys', options: { privilege: 'sysoper' } }), 'SYSOPER');
  assert.equal(oracle.resolvePrivilege({ user: 'sys', options: { privilege: 'NONE' } }), '');
  assert.equal(oracle.resolvePrivilege({ user: 'sysdba', options: {} }), '');
  const oracledbNamespace = await import('oracledb');
  const oracledbApi = oracledbNamespace.default ?? oracledbNamespace;
  assert.ok(oracledbApi.SYSDBA !== undefined, 'oracledb.SYSDBA 常量应存在');
  assert.ok(oracledbApi.SYSOPER !== undefined, 'oracledb.SYSOPER 常量应存在');
});

await check('达梦 SYS 登录失败给出 SYSDBA 提示', async () => {
  const dm = await import('../lib/drivers/dm.js');
  assert.equal(typeof dm.dmHint, 'function');
  const hint = dm.dmHint(new Error('错误号: -2501 用户名或密码错误'));
  assert.match(hint, /SYSDBA/);
  assert.match(hint, /SYS/);
  assert.match(dm.dmHint(new Error('connect ECONNREFUSED 127.0.0.1:5236')), /请检查主机/);
});
// @AI-End tD9jK 20261023 DSH

// @AI-Begin tD8hI 20261022 DSH
console.log('');
console.log(`驱动层测试完成：${results.passed} 通过，${results.failed} 失败`);
if (results.failed > 0) {
  for (const failure of failures) {
    console.log(`失败用例：${failure.name}`);
    if (failure.error instanceof Error && typeof failure.error.stack === 'string') {
      console.log(failure.error.stack.split('\n').slice(0, 4).join('\n'));
    }
  }
  process.exitCode = 1;
}
// @AI-End tD8hI 20261022 DSH
