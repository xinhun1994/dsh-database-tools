// @AI-Begin nH6q4 20261022 DSH
/**
 * Host-half self test for `dsh-database-tools`.
 *
 * The suite drives the real `index.js`/`lib/store.js` code with a mocked Host
 * context (tool registry, route registry, in-memory credentials), a temporary
 * connection file, and fake driver modules installed through the driver
 * registry's `registerDriver` test hook. No real database is touched.
 *
 * Run with: node test/host.test.mjs
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { unregisterDriver, registerDriver } from '../lib/drivers/index.js';
import { createConnectionStore, passwordRefFor, resolveConnectionsFile } from '../lib/store.js';
import { apply } from '../index.js';
// @AI-End nH6q4 20261022 DSH

// @AI-Begin pJ3w9 20261022 DSH
/** Collected failures, reported at the end. */
const failures = [];

/** Number of passing tests. */
let passed = 0;

/**
 * Assert one condition.
 * @param condition - value that must be truthy.
 * @param message - failure message.
 */
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Assert strict equality.
 * @param actual - produced value.
 * @param expected - expected value.
 * @param message - failure message.
 */
function assertEqual(actual, expected, message) {
  if (actual !== expected) throw new Error(message + '：期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual));
}

/**
 * Assert that one async call throws, and that the message matches a pattern.
 * @param task - async function expected to throw.
 * @param pattern - regular expression the message must match.
 * @param message - failure message prefix.
 */
async function assertThrows(task, pattern, message) {
  let thrown;
  try {
    await task();
  } catch (error) {
    thrown = error;
  }
  if (thrown === undefined) throw new Error(message + '：没有抛错');
  const text = thrown instanceof Error ? thrown.message : String(thrown);
  if (!pattern.test(text)) throw new Error(message + '：错误消息不匹配「' + text + '」');
  return text;
}

/**
 * Run one test and record its outcome.
 * @param name - test name.
 * @param task - async test body.
 */
async function test(name, task) {
  try {
    await task();
    passed += 1;
    console.log('PASS ' + name);
  } catch (error) {
    failures.push({ name, message: error instanceof Error ? error.message : String(error) });
    console.log('FAIL ' + name + ' — ' + (error instanceof Error ? error.message : String(error)));
  }
}
// @AI-End pJ3w9 20261022 DSH

// @AI-Begin rK8e2 20261022 DSH
/**
 * Create one temporary workspace folder for the test file.
 * @returns the absolute folder path.
 */
async function makeTempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'dsh-database-tools-host-'));
}

/**
 * In-memory stand-in for the Host `credentials` service.
 * @returns the service, exposing its backing map as `secrets`.
 */
function createMockCredentials() {
  const secrets = new Map();
  return {
    secrets,
    async resolve(ref) {
      return secrets.has(ref) ? { value: secrets.get(ref), source: 'stored' } : undefined;
    },
    async set(ref, value) {
      secrets.set(ref, value);
    },
    async unset(ref) {
      secrets.delete(ref);
    },
  };
}

/**
 * Build one mock Host context that records tool and route registrations.
 * @param credentials - credential service mock.
 * @returns the context plus test-only accessors.
 */
function createMockCtx(credentials) {
  const tools = [];
  const routes = new Map();
  const effects = [];
  return {
    tools: {
      register(definition) {
        tools.push(definition);
      },
    },
    webServer: {
      register(entry) {
        routes.set(entry.path, entry);
        return () => routes.delete(entry.path);
      },
    },
    effect(factory, label) {
      const dispose = factory();
      effects.push({ label, dispose });
    },
    get(name) {
      return name === 'credentials' ? credentials : undefined;
    },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    __tools: tools,
    __routes: routes,
    __effects: effects,
    /**
     * Find one registered tool by name.
     * @param toolName - tool name.
     * @returns the tool definition.
     */
    __tool(toolName) {
      const found = tools.find((definition) => definition.name === toolName);
      if (found === undefined) throw new Error('工具未注册：' + toolName);
      return found;
    },
    /**
     * Invoke one registered route.
     * @param routePath - full route path.
     * @param request - mock request.
     * @returns the mock response.
     */
    async __call(routePath, request) {
      const entry = routes.get(routePath);
      if (entry === undefined) throw new Error('路由未注册：' + routePath);
      const response = makeRes();
      await entry.handler(request, response);
      return response;
    },
    /**
     * Run every registered effect disposer (plugin unload).
     */
    __dispose() {
      for (const effect of effects.reverse()) {
        if (typeof effect.dispose === 'function') effect.dispose();
      }
    },
  };
}

/**
 * Build one mock Node request.
 * @param options - method, url, remote address, headers and JSON body.
 * @returns the mock request.
 */
function makeReq(options = {}) {
  const listeners = new Map();
  const req = {
    method: options.method ?? 'GET',
    url: options.url ?? '/',
    socket: { remoteAddress: options.remoteAddress ?? '127.0.0.1' },
    headers: { host: options.host ?? '127.0.0.1:65061', ...(options.headers ?? {}) },
    destroyed: false,
    on(event, handler) {
      const list = listeners.get(event) ?? [];
      list.push(handler);
      listeners.set(event, list);
      return req;
    },
    destroy() {
      req.destroyed = true;
    },
  };
  const raw = options.raw !== undefined
    ? options.raw
    : (options.body !== undefined ? JSON.stringify(options.body) : undefined);
  if (raw !== undefined) {
    queueMicrotask(() => {
      const buffer = Buffer.from(raw, 'utf8');
      for (const handler of listeners.get('data') ?? []) handler(buffer);
      for (const handler of listeners.get('end') ?? []) handler();
    });
  }
  return req;
}

/**
 * Build one mock Node response.
 * @returns the mock response.
 */
function makeRes() {
  return {
    status: 0,
    headers: null,
    body: '',
    writableEnded: false,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(text) {
      this.body = text ?? '';
      this.writableEnded = true;
    },
    /**
     * Parse the JSON body that was written.
     * @returns the parsed body.
     */
    json() {
      return JSON.parse(this.body);
    },
  };
}
// @AI-End rK8e2 20261022 DSH

// @AI-Begin tL5y7 20261022 DSH
/**
 * Build one fake driver module plus the call log the tests assert on.
 * @param type - driver type.
 * @returns the driver module and its call log.
 */
function createFakeDriver(type) {
  const calls = { connect: 0, secrets: [], statements: [], closed: 0, options: [] };
  const isRedis = type === 'redis';
  const session = {
    kind: isRedis ? 'redis' : 'sql',
    serverVersion: 'Fake-' + type + ' 1.0',
    async execute(statement) {
      calls.statements.push(statement);
      if (/boom/i.test(statement)) throw new Error('模拟执行失败：boom');
      if (isRedis) {
        return { sql: statement, kind: 'command', columns: [{ name: 'reply', type: '' }], rows: [['OK']], rowCount: 1, affectedRows: null, truncated: false, durationMs: 1, message: 'OK' };
      }
      if (/^\s*(insert|update|delete|create|drop)/i.test(statement)) {
        return { sql: statement, kind: 'update', columns: [], rows: [], rowCount: 0, affectedRows: 1, truncated: false, durationMs: 1, message: '影响 1 行' };
      }
      return { sql: statement, kind: 'query', columns: [{ name: 'n', type: 'int' }], rows: [[1], [2]], rowCount: 2, affectedRows: null, truncated: false, durationMs: 2, message: '返回 2 行' };
    },
    async listTables() {
      return [{ schema: 'app', name: 'users', type: 'table' }, { schema: 'app', name: 'v_users', type: 'view' }];
    },
    async describeTable(table) {
      return [
        { name: 'id', type: 'bigint', nullable: false, comment: '主键' },
        { name: 'name', type: 'varchar(64)', nullable: true, comment: '昵称 ' + table.length },
      ];
    },
    async close() {
      calls.closed += 1;
    },
  };
  const driver = {
    type,
    kind: session.kind,
    defaultPort: isRedis ? 6379 : 3306,
    async connect(connection, secret, options) {
      calls.connect += 1;
      calls.secrets.push(secret);
      calls.options.push(options);
      return session;
    },
  };
  return { driver, calls, session };
}

/**
 * Register fake drivers for the duration of one test and always clean up.
 * @param task - async test body receiving the registered fake drivers.
 */
async function withFakeDrivers(task) {
  const mysql = createFakeDriver('mysql');
  const redis = createFakeDriver('redis');
  const disposeMysql = registerDriver('mysql', mysql.driver);
  const disposeRedis = registerDriver('redis', redis.driver);
  try {
    await task({ mysql, redis });
  } finally {
    disposeMysql();
    disposeRedis();
    unregisterDriver('mysql');
    unregisterDriver('redis');
  }
}

/**
 * Build one full plugin fixture: temp folder, mock context, applied plugin.
 * @param config - extra plugin config.
 * @returns the fixture.
 */
async function createFixture(config = {}) {
  const folder = await makeTempDir();
  const credentials = createMockCredentials();
  const ctx = createMockCtx(credentials);
  const connFile = path.join(folder, 'connections.json');
  apply(ctx, {
    connectionsFile: connFile,
    maxRows: 20,
    timeoutMs: 3000,
    maxStatements: 10,
    allowWrite: false,
    ...config,
  });
  return { folder, credentials, ctx, connFile };
}

/**
 * Save one connection through the plugin's HTTP route.
 * @param fixture - plugin fixture.
 * @param connection - partial connection.
 * @param password - optional password.
 * @returns the saved public connection.
 */
async function saveViaRoute(fixture, connection, password) {
  const body = password === undefined ? { connection } : { connection, password };
  const res = await fixture.ctx.__call('/api/dsh-database-tools/connections/save', makeReq({
    method: 'POST',
    url: '/api/dsh-database-tools/connections/save',
    body,
  }));
  const payload = res.json();
  if (res.status !== 200 || payload.ok !== true) {
    throw new Error('保存连接失败：' + res.status + ' ' + res.body);
  }
  return payload.connection;
}

/**
 * Remove one temporary fixture folder.
 * @param fixture - plugin fixture.
 */
async function disposeFixture(fixture) {
  fixture.ctx.__dispose();
  await fs.rm(fixture.folder, { recursive: true, force: true });
}
// @AI-End tL5y7 20261022 DSH

// @AI-Begin vM2u6 20261022 DSH
/**
 * Store-level tests: persistence, corruption recovery, credential references and
 * the guarantee that no password reaches the list file.
 */
async function runStoreTests() {
  await test('store: 空文件时返回空清单', async () => {
    const folder = await makeTempDir();
    try {
      const store = createConnectionStore({ file: path.join(folder, 'connections.json'), credentials: createMockCredentials() });
      assertEqual((await store.list()).length, 0, '空清单长度');
      assertEqual((await store.listPublic()).length, 0, '空公开清单长度');
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  });

  await test('store: 新增连接生成 id/passwordRef 且文件不含密码', async () => {
    const folder = await makeTempDir();
    const credentials = createMockCredentials();
    try {
      const store = createConnectionStore({ file: path.join(folder, 'connections.json'), credentials });
      const saved = await store.save({ name: '本地 MySQL', type: 'mysql', host: '127.0.0.1', port: 3306, user: 'root', database: 'app' }, { password: 'p@ssw0rd' });
      assertEqual(saved.created, true, 'created');
      assert(/^db-[0-9a-f]{8}$/.test(saved.record.id), 'id 形状：' + saved.record.id);
      assertEqual(saved.record.passwordRef, passwordRefFor(saved.record.id), 'passwordRef 派生');
      assertEqual(saved.record.allowWrite, false, '默认只读');
      assertEqual(credentials.secrets.get(saved.record.passwordRef), 'p@ssw0rd', '密码写入凭证存储');
      const text = await fs.readFile(path.join(folder, 'connections.json'), 'utf8');
      assert(text.includes('"version": 1'), '清单版本');
      assert(!text.includes('p@ssw0rd'), '清单文件不能出现密码');
      assert(!text.includes('passwordRef'), '清单文件不应保存 passwordRef');
      const files = await fs.readdir(folder);
      assert(!files.some((entry) => entry.includes('.tmp-')), '不应残留临时文件：' + files.join(','));
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  });

  await test('store: passwordConfigured 与 passwordStatus 只暴露状态', async () => {
    const folder = await makeTempDir();
    const credentials = createMockCredentials();
    try {
      const store = createConnectionStore({ file: path.join(folder, 'connections.json'), credentials });
      const saved = await store.save({ name: 'pg', type: 'postgres', host: 'db.local' }, { password: 'secret' });
      const rows = await store.listPublic();
      assertEqual(rows.length, 1, '清单长度');
      assertEqual(rows[0].passwordConfigured, true, 'passwordConfigured');
      assert(!('password' in rows[0]), '公开对象不能含 password 字段');
      assert(!JSON.stringify(rows).includes('secret'), '公开对象不能含密码值');
      const status = await store.passwordStatus(saved.record.id);
      assertEqual(status.configured, true, 'configured');
      assertEqual(status.writable, true, 'writable');
      assertEqual(status.source, 'stored', 'source');
      assert(!JSON.stringify(status).includes('secret'), '状态对象不能含密码值');
      await store.clearPassword(saved.record.id);
      assertEqual(credentials.secrets.has(saved.record.passwordRef), false, 'clearPassword 应删除凭证');
      assertEqual((await store.passwordStatus(saved.record.id)).configured, false, '清除后 configured');
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  });

  await test('store: 名称重复被拒绝、更新保留 createdAt', async () => {
    const folder = await makeTempDir();
    const credentials = createMockCredentials();
    try {
      const store = createConnectionStore({ file: path.join(folder, 'connections.json'), credentials });
      const first = await store.save({ name: 'main', type: 'mysql', host: 'a.local' });
      await assertThrows(
        () => store.save({ name: 'MAIN', type: 'mysql', host: 'b.local' }),
        /已被使用/,
        '重复名称应被拒绝',
      );
      await new Promise((resolve) => setTimeout(resolve, 5));
      const updated = await store.save({ id: first.record.id, name: 'main2', allowWrite: true });
      assertEqual(updated.created, false, 'created=false 表示更新');
      assertEqual(updated.record.createdAt, first.record.createdAt, 'createdAt 保持');
      assert(updated.record.updatedAt >= first.record.updatedAt, 'updatedAt 递增');
      assertEqual(updated.record.allowWrite, true, 'allowWrite 更新');
      assertEqual(updated.record.passwordRef, first.record.passwordRef, 'passwordRef 不变');
      assertEqual((await store.list()).length, 1, '更新不新增记录');
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  });

  await test('store: 删除连接同时清除凭证', async () => {
    const folder = await makeTempDir();
    const credentials = createMockCredentials();
    try {
      const store = createConnectionStore({ file: path.join(folder, 'connections.json'), credentials });
      const saved = await store.save({ name: 'tmp', type: 'redis', host: '127.0.0.1' }, { password: 'redis-secret' });
      assertEqual(await store.remove(saved.record.id), true, '删除成功');
      assertEqual(await store.remove(saved.record.id), false, '再次删除返回 false');
      assertEqual(credentials.secrets.has(saved.record.passwordRef), false, '凭证应被清除');
      assertEqual((await store.list()).length, 0, '清单为空');
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  });

  await test('store: 损坏文件备份为 .corrupt-*.json 后从空清单启动', async () => {
    const folder = await makeTempDir();
    const file = path.join(folder, 'connections.json');
    try {
      await fs.writeFile(file, '{ 这不是 JSON', 'utf8');
      const store = createConnectionStore({ file, credentials: createMockCredentials() });
      assertEqual((await store.list()).length, 0, '损坏后为空清单');
      const files = await fs.readdir(folder);
      const backups = files.filter((entry) => entry.includes('.corrupt-') && entry.endsWith('.json'));
      assertEqual(backups.length, 1, '应备份一份损坏文件：' + files.join(','));
      const backupText = await fs.readFile(path.join(folder, backups[0]), 'utf8');
      assertEqual(backupText, '{ 这不是 JSON', '备份应保留原始内容');
      await store.save({ name: 'after', type: 'mysql', host: '127.0.0.1' });
      const text = await fs.readFile(file, 'utf8');
      assert(text.includes('"after"'), '恢复后可继续保存');
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  });

  await test('store: 按 id/名称大小写不敏感查找', async () => {
    const folder = await makeTempDir();
    try {
      const store = createConnectionStore({ file: path.join(folder, 'connections.json'), credentials: createMockCredentials() });
      const saved = await store.save({ name: 'Prod-MySQL', type: 'mysql', host: 'db.local' });
      assertEqual((await store.get(saved.record.id)).id, saved.record.id, '按 id 查找');
      assertEqual((await store.get('prod-mysql')).id, saved.record.id, '按名称不区分大小写');
      assertEqual(await store.get('missing'), null, '未知连接返回 null');
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  });

  await test('store: passwordRefFor 与默认文件路径', async () => {
    assertEqual(passwordRefFor('db-1a2b3c4d'), 'DSH_DB_1A2B3C4D_PASSWORD', 'passwordRef 派生规则');
    assertEqual(passwordRefFor('db-ABCDEF12'), 'DSH_DB_ABCDEF12_PASSWORD', 'passwordRef 大写');
    const resolved = resolveConnectionsFile('');
    assert(/connections\.json$/.test(resolved), '默认路径以 connections.json 结尾：' + resolved);
    assert(resolved.includes('dsh-database-tools'), '默认路径包含插件目录');
    assertEqual(resolveConnectionsFile(''), resolveConnectionsFile('   '), '空白配置等同缺省');
  });
}
// @AI-End vM2u6 20261022 DSH

// @AI-Begin xN9i3 20261022 DSH
/**
 * Tool-level tests: registration, the five tool behaviours and every rejection
 * path that protects a read-only connection.
 */
async function runToolTests() {
  await test('tools: 注册五个工具且都不可并发执行', async () => {
    const fixture = await createFixture();
    try {
      const names = fixture.ctx.__tools.map((definition) => definition.name).sort();
      assertEqual(names.join(','), ['db_execute', 'db_list_connections', 'db_query', 'db_schema', 'db_test_connection'].sort().join(','), '工具名');
      for (const definition of fixture.ctx.__tools) {
        assert(typeof definition.description === 'string' && definition.description.length > 0, '工具缺少 description：' + definition.name);
        assert(typeof definition.execute === 'function', '工具缺少 execute：' + definition.name);
        assertEqual(definition.isConcurrencySafe(), false, 'isConcurrencySafe 必须为 false：' + definition.name);
        assertEqual(definition.output.schema.type, 'object', '输出 schema 根类型：' + definition.name);
        assert(typeof definition.output.render === 'function', '工具缺少 render：' + definition.name);
      }
    } finally {
      await disposeFixture(fixture);
    }
  });

  await test('tools: db_list_connections 不返回密码', async () => {
    await withFakeDrivers(async () => {
      const fixture = await createFixture();
      try {
        const empty = await fixture.ctx.__tool('db_list_connections').execute({}, {});
        assertEqual(empty.connections.length, 0, '初始为空');
        const saved = await saveViaRoute(fixture, {
          name: 'dev-mysql', type: 'mysql', host: '10.0.0.5', port: 3307, user: 'root', database: 'app', allowWrite: false,
        }, 'top-secret');
        const result = await fixture.ctx.__tool('db_list_connections').execute({}, {});
        assertEqual(result.connections.length, 1, '连接数量');
        const row = result.connections[0];
        assertEqual(row.id, saved.id, 'id');
        assertEqual(row.type, 'mysql', 'type');
        assertEqual(row.label, 'MySQL', 'label');
        assertEqual(row.port, 3307, 'port');
        assertEqual(row.passwordConfigured, true, 'passwordConfigured');
        assertEqual(row.allowWrite, false, 'allowWrite');
        assertEqual(row.note, '只读', 'note');
        assert(!JSON.stringify(result).includes('top-secret'), '工具结果不能出现密码值');
        const text = fixture.ctx.__tool('db_list_connections').output.render({}, result)[0].text;
        assert(text.includes('dev-mysql') && text.includes('密码已配置'), 'render 中文摘要：' + text);
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('tools: db_test_connection 可用返回版本与耗时', async () => {
    await withFakeDrivers(async ({ mysql }) => {
      const fixture = await createFixture();
      try {
        await saveViaRoute(fixture, { name: 'probe', type: 'mysql', host: '127.0.0.1' });
        const result = await fixture.ctx.__tool('db_test_connection').execute({ connection: 'probe' }, {});
        assertEqual(result.ok, true, 'ok');
        assertEqual(result.serverVersion, 'Fake-mysql 1.0', 'serverVersion');
        assert(typeof result.latencyMs === 'number', 'latencyMs');
        assertEqual(mysql.calls.statements[0], 'SELECT 1', '探活语句');
        assertEqual(mysql.calls.closed, 1, '测试后应关闭会话');
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('tools: db_query 正常返回结果结构', async () => {
    await withFakeDrivers(async () => {
      const fixture = await createFixture();
      try {
        await saveViaRoute(fixture, { name: 'q', type: 'mysql', host: '127.0.0.1' });
        const run = await fixture.ctx.__tool('db_query').execute({ connection: 'q', sql: 'SELECT 1; SELECT 2' }, {});
        assertEqual(run.ok, true, 'ok');
        assertEqual(run.kind, 'sql', 'kind');
        assertEqual(run.results.length, 2, '语句数');
        const first = run.results[0];
        assertEqual(first.sql, 'SELECT 1', 'sql 回填');
        assertEqual(first.kind, 'query', 'kind');
        assertEqual(first.columns[0].name, 'n', 'columns');
        assertEqual(first.rowCount, 2, 'rowCount');
        assertEqual(first.affectedRows, null, '读语句 affectedRows 为 null');
        assert(typeof first.durationMs === 'number', 'durationMs');
        assertEqual(run.failure, null, 'failure');
        const text = fixture.ctx.__tool('db_query').output.render({}, run)[0].text;
        assert(text.includes('q') && text.includes('条语句'), 'render 文本：' + text);
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('tools: db_query 拒绝写语句（只读连接与可写连接都拒绝）', async () => {
    await withFakeDrivers(async ({ mysql }) => {
      const fixture = await createFixture();
      try {
        await saveViaRoute(fixture, { name: 'ro', type: 'mysql', host: '127.0.0.1' });
        const before = mysql.calls.statements.length;
        const readonlyMessage = await assertThrows(
          () => fixture.ctx.__tool('db_query').execute({ connection: 'ro', sql: 'DELETE FROM users' }, {}),
          /只读|拒绝/,
          'db_query 写语句应被拒绝',
        );
        assert(/db_execute/.test(readonlyMessage), '拒绝消息应提示改用 db_execute：' + readonlyMessage);
        assertEqual(mysql.calls.statements.length, before, '被拒绝时不应执行任何语句');
        const writable = await saveViaRoute(fixture, { name: 'rw', type: 'mysql', host: '127.0.0.1', allowWrite: true });
        assert(writable.allowWrite === true, '连接应可写');
        await assertThrows(
          () => fixture.ctx.__tool('db_query').execute({ connection: 'rw', sql: 'UPDATE users SET n = 1' }, {}),
          /db_execute/,
          'db_query 在可写连接上也只读',
        );
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('tools: db_execute 拒绝只读连接 / 未确认 / 缺失参数', async () => {
    await withFakeDrivers(async () => {
      const fixture = await createFixture();
      try {
        await saveViaRoute(fixture, { name: 'ro', type: 'mysql', host: '127.0.0.1' });
        await assertThrows(
          () => fixture.ctx.__tool('db_execute').execute({ connection: 'ro', sql: 'INSERT INTO t VALUES (1)', confirm: true }, {}),
          /只读/,
          '只读连接拒绝写',
        );
        await saveViaRoute(fixture, { name: 'rw', type: 'mysql', host: '127.0.0.1', allowWrite: true });
        await assertThrows(
          () => fixture.ctx.__tool('db_execute').execute({ connection: 'rw', sql: 'INSERT INTO t VALUES (1)', confirm: false }, {}),
          /confirm/,
          'confirm 未确认应拒绝',
        );
        await assertThrows(
          () => fixture.ctx.__tool('db_execute').execute({ connection: 'nope', sql: 'INSERT INTO t VALUES (1)', confirm: true }, {}),
          /找不到连接/,
          '未知连接应报错',
        );
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('tools: db_execute 在可写连接且 confirm=true 时执行', async () => {
    await withFakeDrivers(async ({ mysql }) => {
      const fixture = await createFixture();
      try {
        await saveViaRoute(fixture, { name: 'rw', type: 'mysql', host: '127.0.0.1', allowWrite: true });
        const run = await fixture.ctx.__tool('db_execute').execute({ connection: 'rw', sql: 'INSERT INTO t VALUES (1)', confirm: true }, {});
        assertEqual(run.ok, true, 'ok');
        assertEqual(run.results[0].affectedRows, 1, 'affectedRows');
        assertEqual(mysql.calls.statements[0], 'INSERT INTO t VALUES (1)', '实际执行语句');
        assertEqual(mysql.calls.closed, 1, '执行后关闭会话');
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('tools: 第 2 条失败时立即停止并报已完成结果', async () => {
    await withFakeDrivers(async ({ mysql }) => {
      const fixture = await createFixture();
      try {
        await saveViaRoute(fixture, { name: 'rw', type: 'mysql', host: '127.0.0.1', allowWrite: true });
        const message = await assertThrows(
          () => fixture.ctx.__tool('db_execute').execute({ connection: 'rw', sql: 'INSERT INTO t VALUES (1); SELECT boom FROM t', confirm: true }, {}),
          /第 2 条/,
          '第 2 条失败应报错',
        );
        assert(/已成功执行 1 条语句/.test(message), '错误消息应包含已完成结果：' + message);
        assertEqual(mysql.calls.statements.length, 2, '失败后不再执行剩余语句');
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('tools: maxStatements 上限与空脚本', async () => {
    await withFakeDrivers(async () => {
      const fixture = await createFixture({ maxStatements: 2 });
      try {
        await saveViaRoute(fixture, { name: 'q', type: 'mysql', host: '127.0.0.1' });
        await assertThrows(
          () => fixture.ctx.__tool('db_query').execute({ connection: 'q', sql: 'SELECT 1; SELECT 2; SELECT 3' }, {}),
          /超过上限/,
          '超过 maxStatements 应拒绝',
        );
        await assertThrows(
          () => fixture.ctx.__tool('db_query').execute({ connection: 'q', sql: '-- 只有注释' }, {}),
          /没有可执行的语句/,
          '空脚本应拒绝',
        );
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('tools: db_schema 列出表与列、Redis 拒绝', async () => {
    await withFakeDrivers(async () => {
      const fixture = await createFixture();
      try {
        await saveViaRoute(fixture, { name: 'q', type: 'mysql', host: '127.0.0.1' });
        const tables = await fixture.ctx.__tool('db_schema').execute({ connection: 'q' }, {});
        assertEqual(tables.ok, true, 'ok');
        assertEqual(tables.tables.length, 2, '表数量');
        assertEqual(tables.tables[0].name, 'users', '表名');
        assertEqual(tables.truncated, false, 'truncated');
        const columns = await fixture.ctx.__tool('db_schema').execute({ connection: 'q', table: 'users' }, {});
        assertEqual(columns.columns.length, 2, '列数量');
        assertEqual(columns.columns[0].nullable, false, 'nullable');
        assertEqual(columns.columns[0].comment, '主键', 'comment');
        const tableText = fixture.ctx.__tool('db_schema').output.render({}, tables)[0].text;
        assert(tableText.includes('users'), 'render 表清单：' + tableText);
        await saveViaRoute(fixture, { name: 'cache', type: 'redis', host: '127.0.0.1', port: 6379 });
        await assertThrows(
          () => fixture.ctx.__tool('db_schema').execute({ connection: 'cache' }, {}),
          /Redis|db_query/,
          'Redis 连接应拒绝查看表结构',
        );
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('tools: Redis 只读白名单生效（GET 通过，SET 拒绝）', async () => {
    await withFakeDrivers(async ({ redis }) => {
      const fixture = await createFixture();
      try {
        await saveViaRoute(fixture, { name: 'cache', type: 'redis', host: '127.0.0.1', port: 6379, database: '0' });
        const run = await fixture.ctx.__tool('db_query').execute({ connection: 'cache', sql: 'PING\nGET user:1\n# 注释' }, {});
        assertEqual(run.kind, 'redis', 'kind');
        assertEqual(run.results.length, 2, '注释行应被忽略');
        assertEqual(redis.calls.statements[0], 'PING', '第一条命令');
        await assertThrows(
          () => fixture.ctx.__tool('db_query').execute({ connection: 'cache', sql: 'SET user:1 张三' }, {}),
          /只读|拒绝/,
          '写命令应被拒绝',
        );
      } finally {
        await disposeFixture(fixture);
      }
    });
  });
}
// @AI-End xN9i3 20261022 DSH

// @AI-Begin zP4o8 20261022 DSH
/** Full path of one route. */
const routePath = (suffix) => '/api/dsh-database-tools/' + suffix;

/**
 * Route-level tests: the loopback fence, the method check, the JSON shapes the
 * panel consumes and the read-only enforcement of `/execute`.
 */
async function runRouteTests() {
  await test('routes: 注册 12 条路由', async () => {
    const fixture = await createFixture();
    try {
      const paths = [...fixture.ctx.__routes.keys()].sort();
      assertEqual(paths.length, 12, '路由数量：' + paths.join(','));
      const expected = ['connections', 'connections/delete', 'connections/save', 'connections/test', 'execute', 'health', 'password', 'schema',
        'dm/dump/cancel', 'dm/dump/export', 'dm/dump/import', 'dm/dump/status'];
      for (const name of expected) {
        assert(paths.includes(routePath(name)), '缺少路由：' + name);
      }
      for (const entry of fixture.ctx.__routes.values()) {
        assertEqual(entry.kind, 'exact', 'kind 必须为 exact：' + entry.path);
      }
    } finally {
      await disposeFixture(fixture);
    }
  });

  await test('routes: 非回环 403、方法不符 405', async () => {
    const fixture = await createFixture();
    try {
      const forbidden = await fixture.ctx.__call(routePath('health'), makeReq({ url: routePath('health'), remoteAddress: '10.1.2.3' }));
      assertEqual(forbidden.status, 403, '非回环状态码');
      assertEqual(forbidden.json().ok, false, '非回环 ok');
      const crossSite = await fixture.ctx.__call(routePath('health'), makeReq({ url: routePath('health'), headers: { 'sec-fetch-site': 'cross-site' } }));
      assertEqual(crossSite.status, 403, '跨站请求 403');
      const wrongMethod = await fixture.ctx.__call(routePath('connections/save'), makeReq({ method: 'GET', url: routePath('connections/save') }));
      assertEqual(wrongMethod.status, 405, '方法不符状态码');
      assert(/方法不允许/.test(wrongMethod.json().error), '中文 405 消息');
      const wrongMethod2 = await fixture.ctx.__call(routePath('connections'), makeReq({ method: 'POST', url: routePath('connections'), body: {} }));
      assertEqual(wrongMethod2.status, 405, 'GET 路由收到 POST 也 405');
    } finally {
      await disposeFixture(fixture);
    }
  });

  await test('routes: health 返回版本/连接数/驱动状态', async () => {
    await withFakeDrivers(async () => {
      const fixture = await createFixture();
      try {
        await saveViaRoute(fixture, { name: 'h', type: 'mysql', host: '127.0.0.1' });
        const res = await fixture.ctx.__call(routePath('health'), makeReq({ url: routePath('health') }));
        assertEqual(res.status, 200, 'health 状态码');
        const body = res.json();
        assertEqual(body.ok, true, 'health ok');
        assertEqual(body.plugin, 'database-tools', 'plugin 名');
        assert(typeof body.version === 'string' && body.version !== '', 'version');
        assertEqual(body.connections, 1, '连接数');
        assertEqual(body.drivers.mysql, 'ready', 'driver 状态');
        assertEqual(body.driverDetails.mysql.label, 'MySQL', 'driver 标签');
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('routes: 保存/列出/删除连接，响应不含密码', async () => {
    await withFakeDrivers(async () => {
      const fixture = await createFixture();
      try {
        const saved = await saveViaRoute(fixture, {
          name: 'panel-mysql', type: 'mysql', host: 'db.internal', port: 3306, user: 'app', database: 'shop', schema: 'public', allowWrite: true,
        }, 'panel-secret');
        assertEqual(saved.passwordConfigured, true, 'passwordConfigured');
        assertEqual(saved.allowWrite, true, 'allowWrite');
        assertEqual(saved.typeLabel, 'MySQL', 'typeLabel');
        const text = await fs.readFile(fixture.connFile, 'utf8');
        assert(!text.includes('panel-secret'), '清单文件不能含密码');
        const list = await fixture.ctx.__call(routePath('connections'), makeReq({ url: routePath('connections') }));
        assertEqual(list.status, 200, '列出状态码');
        const listBody = list.json();
        assertEqual(listBody.connections.length, 1, '连接数量');
        assert(!list.body.includes('panel-secret'), '列表响应不能含密码');
        assert(!('passwordRef' in listBody.connections[0]), '列表响应不能含 passwordRef');
        const removed = await fixture.ctx.__call(routePath('connections/delete'), makeReq({
          method: 'POST', url: routePath('connections/delete'), body: { id: saved.id },
        }));
        assertEqual(removed.status, 200, '删除状态码');
        assertEqual(removed.json().removed, true, '删除结果');
        const after = await fixture.ctx.__call(routePath('connections'), makeReq({ url: routePath('connections') }));
        assertEqual(after.json().connections.length, 0, '删除后为空');
        assertEqual(fixture.credentials.secrets.size, 0, '删除后凭证应清空');
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('routes: 保存校验失败 400 且提示中文', async () => {
    const fixture = await createFixture();
    try {
      const bad = await fixture.ctx.__call(routePath('connections/save'), makeReq({
        method: 'POST', url: routePath('connections/save'), body: { connection: { name: '', type: 'mysql', host: 'x' } },
      }));
      assertEqual(bad.status, 400, '校验失败状态码');
      assert(/请填写/.test(bad.json().error), '中文校验消息：' + bad.body);
      const badJson = await fixture.ctx.__call(routePath('connections/save'), makeReq({
        method: 'POST', url: routePath('connections/save'), raw: '{oops',
      }));
      assertEqual(badJson.status, 400, '非法 JSON 400');
      const badType = await fixture.ctx.__call(routePath('connections/save'), makeReq({
        method: 'POST', url: routePath('connections/save'), body: { connection: { name: 'x', type: 'sqlite', host: 'x' } },
      }));
      assertEqual(badType.status, 400, '未知类型 400');
      assert(/不支持的连接类型/.test(badType.json().error), '未知类型消息：' + badType.body);
    } finally {
      await disposeFixture(fixture);
    }
  });

  await test('routes: 测试连接成功与失败都走 HTTP 200', async () => {
    await withFakeDrivers(async () => {
      const fixture = await createFixture();
      try {
        const saved = await saveViaRoute(fixture, { name: 't', type: 'mysql', host: '127.0.0.1' });
        const ok = await fixture.ctx.__call(routePath('connections/test'), makeReq({
          method: 'POST', url: routePath('connections/test'), body: { id: saved.id },
        }));
        assertEqual(ok.status, 200, '测试连接状态码');
        assertEqual(ok.json().ok, true, '测试连接 ok');
        assertEqual(ok.json().serverVersion, 'Fake-mysql 1.0', 'serverVersion');
        const missing = await fixture.ctx.__call(routePath('connections/test'), makeReq({
          method: 'POST', url: routePath('connections/test'), body: { id: 'db-00000000' },
        }));
        assertEqual(missing.status, 200, '失败也是 200');
        assertEqual(missing.json().ok, false, '失败 ok=false');
        assert(typeof missing.json().message === 'string' && missing.json().message !== '', '失败消息');
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('routes: /execute 只读连接拒绝写、可写连接需显式确认', async () => {
    await withFakeDrivers(async ({ mysql }) => {
      const fixture = await createFixture();
      try {
        const readonly = await saveViaRoute(fixture, { name: 'ro', type: 'mysql', host: '127.0.0.1' });
        const rejected = await fixture.ctx.__call(routePath('execute'), makeReq({
          method: 'POST', url: routePath('execute'), body: { connectionId: readonly.id, sql: 'DELETE FROM users' },
        }));
        assertEqual(rejected.status, 200, '执行状态码');
        assertEqual(rejected.json().ok, false, '只读连接拒绝写');
        assert(/只读/.test(rejected.json().error), '错误消息含只读：' + rejected.body);
        assertEqual(mysql.calls.statements.length, 0, '拒绝时不应执行语句');

        const writable = await saveViaRoute(fixture, { name: 'rw', type: 'mysql', host: '127.0.0.1', allowWrite: true });
        const noConfirm = await fixture.ctx.__call(routePath('execute'), makeReq({
          method: 'POST', url: routePath('execute'), body: { connectionId: writable.id, sql: 'DELETE FROM users' },
        }));
        assertEqual(noConfirm.json().ok, false, '未确认时不执行写语句');
        assertEqual(mysql.calls.statements.length, 0, '未确认时不应执行语句');

        const confirmed = await fixture.ctx.__call(routePath('execute'), makeReq({
          method: 'POST', url: routePath('execute'), body: { connectionId: writable.id, sql: 'DELETE FROM users', allowWrite: true },
        }));
        assertEqual(confirmed.status, 200, '确认后状态码');
        assertEqual(confirmed.json().ok, true, '确认后 ok');
        assertEqual(confirmed.json().results[0].affectedRows, 1, 'affectedRows');
        assertEqual(mysql.calls.statements[0], 'DELETE FROM users', '实际执行语句');

        const read = await fixture.ctx.__call(routePath('execute'), makeReq({
          method: 'POST', url: routePath('execute'), body: { connectionId: readonly.id, sql: 'SELECT 1' },
        }));
        assertEqual(read.json().ok, true, '只读连接可以查询');
        assertEqual(read.json().results[0].rowCount, 2, '查询行数');

        const unknown = await fixture.ctx.__call(routePath('execute'), makeReq({
          method: 'POST', url: routePath('execute'), body: { connectionId: 'db-ffffffff', sql: 'SELECT 1' },
        }));
        assertEqual(unknown.status, 404, '未知连接 404');
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('routes: /schema 与 /password 的 JSON 形状', async () => {
    await withFakeDrivers(async () => {
      const fixture = await createFixture();
      try {
        const saved = await saveViaRoute(fixture, { name: 's', type: 'mysql', host: '127.0.0.1' }, 'schema-secret');
        const tables = await fixture.ctx.__call(routePath('schema'), makeReq({ url: routePath('schema') + '?id=' + saved.id }));
        assertEqual(tables.status, 200, 'schema 状态码');
        assertEqual(tables.json().ok, true, 'schema ok');
        assertEqual(tables.json().tables.length, 2, '表数量');
        const columns = await fixture.ctx.__call(routePath('schema'), makeReq({ url: routePath('schema') + '?id=' + saved.id + '&table=users' }));
        assertEqual(columns.json().columns.length, 2, '列数量');
        const noId = await fixture.ctx.__call(routePath('schema'), makeReq({ url: routePath('schema') }));
        assertEqual(noId.status, 400, '缺少 id 400');
        const password = await fixture.ctx.__call(routePath('password'), makeReq({ url: routePath('password') + '?id=' + saved.id }));
        assertEqual(password.status, 200, 'password 状态码');
        const passwordBody = password.json();
        assertEqual(passwordBody.ok, true, 'password ok');
        assertEqual(passwordBody.configured, true, 'configured');
        assertEqual(passwordBody.writable, true, 'writable');
        assertEqual(passwordBody.source, 'stored', 'source');
        assert(!password.body.includes('schema-secret'), '密码路由不能返回值本身');
        assertEqual(Object.keys(passwordBody).sort().join(','), 'configured,ok,source,writable', 'password 响应字段');
        const missing = await fixture.ctx.__call(routePath('password'), makeReq({ url: routePath('password') + '?id=db-00000000' }));
        assertEqual(missing.status, 404, '未知连接 password 404');
      } finally {
        await disposeFixture(fixture);
      }
    });
  });

  await test('routes: 请求体超过 1MB 返回 413', async () => {
    const fixture = await createFixture();
    try {
      const huge = JSON.stringify({ connection: { name: 'x'.repeat(1024 * 1024 + 16), type: 'mysql', host: 'h' } });
      const res = await fixture.ctx.__call(routePath('connections/save'), makeReq({
        method: 'POST', url: routePath('connections/save'), raw: huge,
      }));
      assertEqual(res.status, 413, '超大请求体状态码');
      assert(/过大/.test(res.json().error), '中文 413 消息');
    } finally {
      await disposeFixture(fixture);
    }
  });

  await test('routes: 更新不存在的 id 返回 404', async () => {
    const fixture = await createFixture();
    try {
      const res = await fixture.ctx.__call(routePath('connections/save'), makeReq({
        method: 'POST', url: routePath('connections/save'), body: { connection: { id: 'db-12345678', name: 'x', type: 'mysql', host: 'h' } },
      }));
      assertEqual(res.status, 404, '不存在的 id 更新返回 404');
      assertEqual(res.json().ok, false, '404 ok=false');
      const noId = await fixture.ctx.__call(routePath('connections/delete'), makeReq({
        method: 'POST', url: routePath('connections/delete'), body: {},
      }));
      assertEqual(noId.status, 400, '缺少 id 400');
    } finally {
      await disposeFixture(fixture);
    }
  });
}
// @AI-End zP4o8 20261022 DSH

// @AI-Begin bR7a1 20261022 DSH
/**
 * Run every suite and report the totals.
 */
async function main() {
  const startedAt = Date.now();
  await runStoreTests();
  await runToolTests();
  await runRouteTests();
  await runDmDumpRouteTests();
  console.log('');
  console.log('通过 ' + passed + ' 项，失败 ' + failures.length + ' 项，耗时 ' + (Date.now() - startedAt) + ' ms');
  if (failures.length > 0) {
    for (const failure of failures) console.log('  ✗ ' + failure.name + ' — ' + failure.message);
    process.exitCode = 1;
    return;
  }
  console.log('全部通过');
}

/**
 * Create a fake dexp/dimp pair in one directory.
 * @param folder - directory to fill.
 * @returns the same directory.
 */
async function writeFakeDmTools(folder) {
  const suffix = process.platform === 'win32' ? '.exe' : '';
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, 'dexp' + suffix), '');
  await fs.writeFile(path.join(folder, 'dimp' + suffix), '');
  return folder;
}

/**
 * Save one DM connection (optionally writable) through the save route.
 * @param fixture - plugin fixture.
 * @param allowWrite - whether the connection allows writes.
 * @returns the saved connection.
 */
async function saveDmConnection(fixture, allowWrite) {
  return saveViaRoute(fixture, {
    name: '361frame库',
    type: 'dm',
    host: '172.80.13.11',
    port: 5236,
    user: 'SYSDBA',
    database: '',
    schema: 'FRAMEWORK2_361',
    allowWrite,
  }, 'Secret123');
}

/**
 * Route-level tests for the Dameng dmp export/import endpoints.
 */
async function runDmDumpRouteTests() {
  await test('dmp 路由：未安装 dexp/dimp 时 status 报告缺失与默认目录', async () => {
    const fixture = await createFixture({ dmBinDir: path.join(os.tmpdir(), 'dsh-no-dm-tools-' + Date.now()) });
    try {
      const res = await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/status', makeReq({ url: '/api/dsh-database-tools/dm/dump/status' }));
      assertEqual(res.status, 200, '状态码');
      const body = res.json();
      assertEqual(body.ok, true, 'ok');
      assertEqual(body.tools.ready, false, '工具应缺失');
      assert(body.tools.missing.includes('dexp'), 'missing 应包含 dexp：' + body.tools.missing);
      assert(body.dumpDir.endsWith('dm-dump'), '默认 dump 目录：' + body.dumpDir);
      assertEqual(body.jobs.length, 0, '初始任务列表');
    } finally {
      await disposeFixture(fixture);
    }
  });

  await test('dmp 路由：工具齐备时 status ready=true 且回显 binDir', async () => {
    const tools = await makeTempDir();
    const fixture = await createFixture({ dmBinDir: await writeFakeDmTools(tools) });
    try {
      const res = await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/status', makeReq({ url: '/api/dsh-database-tools/dm/dump/status' }));
      const body = res.json();
      assertEqual(body.tools.ready, true, '工具应就绪');
      assertEqual(body.tools.binDir, tools, 'binDir 回显');
    } finally {
      await disposeFixture(fixture);
      await fs.rm(tools, { recursive: true, force: true });
    }
  });

  await test('dmp 路由：导出会启动任务并隐藏密码，参数带 SCHEMAS', async () => {
    const tools = await makeTempDir();
    const fixture = await createFixture({ dmBinDir: await writeFakeDmTools(tools) });
    try {
      const saved = await saveDmConnection(fixture, false);
      const res = await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/export', makeReq({
        method: 'POST',
        url: '/api/dsh-database-tools/dm/dump/export',
        body: { connectionId: saved.id, directory: path.join(fixture.folder, 'dump'), file: 'app.dmp', mode: 'schema', schemas: 'FRAMEWORK2_361' },
      }));
      assertEqual(res.status, 202, '状态码：' + res.body);
      const body = res.json();
      assertEqual(body.ok, true, 'ok');
      assertEqual(body.job.kind, 'export', 'kind');
      assert(body.job.state === 'running' || body.job.state === 'failed', '任务应已启动：' + body.job.state);
      const command = body.job.command.args.join(' ');
      assert(command.includes('SCHEMAS=FRAMEWORK2_361'), '参数应带 SCHEMAS：' + command);
      assert(command.includes('USERID=SYSDBA/***@172.80.13.11:5236'), '命令里的密码应被掩码：' + command);
      assert(!JSON.stringify(body.job).includes('Secret123'), '任务快照不能含明文密码');
      const status = await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/status', makeReq({ url: '/api/dsh-database-tools/dm/dump/status' }));
      assertEqual(status.json().jobs.length, 1, '任务应出现在列表里');
      await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/cancel', makeReq({
        method: 'POST',
        url: '/api/dsh-database-tools/dm/dump/cancel',
        body: { id: body.job.id },
      }));
    } finally {
      await disposeFixture(fixture);
      await fs.rm(tools, { recursive: true, force: true });
    }
  });

  await test('dmp 路由：缺少工具时导出返回 409 与 DM_TOOL_MISSING', async () => {
    const fixture = await createFixture({ dmBinDir: path.join(os.tmpdir(), 'dsh-no-dm-tools-' + Date.now()) });
    try {
      const saved = await saveDmConnection(fixture, false);
      const res = await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/export', makeReq({
        method: 'POST',
        url: '/api/dsh-database-tools/dm/dump/export',
        body: { connectionId: saved.id, file: 'app.dmp', mode: 'full' },
      }));
      assertEqual(res.status, 409, '状态码：' + res.body);
      const body = res.json();
      assertEqual(body.code, 'DM_TOOL_MISSING', '错误码');
      assert(body.error.includes('dexp'), '提示应包含 dexp：' + body.error);
    } finally {
      await disposeFixture(fixture);
    }
  });

  await test('dmp 路由：非达梦连接导出返回 400', async () => {
    const fixture = await createFixture({});
    try {
      const saved = await saveViaRoute(fixture, { name: '本地 MySQL', type: 'mysql', host: '127.0.0.1', port: 3306, user: 'root', database: 'app' });
      const res = await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/export', makeReq({
        method: 'POST',
        url: '/api/dsh-database-tools/dm/dump/export',
        body: { connectionId: saved.id, mode: 'full' },
      }));
      assertEqual(res.status, 400, '状态码：' + res.body);
      assert(res.json().error.includes('达梦'), '提示应说明只有达梦连接支持');
    } finally {
      await disposeFixture(fixture);
    }
  });

  await test('dmp 路由：导入要求连接开启写权限', async () => {
    const tools = await makeTempDir();
    const fixture = await createFixture({ dmBinDir: await writeFakeDmTools(tools) });
    try {
      const saved = await saveDmConnection(fixture, false);
      const res = await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/import', makeReq({
        method: 'POST',
        url: '/api/dsh-database-tools/dm/dump/import',
        body: { connectionId: saved.id, file: 'app.dmp', confirm: true },
      }));
      assertEqual(res.status, 403, '状态码：' + res.body);
      assert(res.json().error.includes('写权限'), '提示应说明需要写权限：' + res.body);
    } finally {
      await disposeFixture(fixture);
      await fs.rm(tools, { recursive: true, force: true });
    }
  });

  await test('dmp 路由：可写连接导入仍要求 confirm', async () => {
    const tools = await makeTempDir();
    const fixture = await createFixture({ dmBinDir: await writeFakeDmTools(tools) });
    try {
      const saved = await saveDmConnection(fixture, true);
      const res = await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/import', makeReq({
        method: 'POST',
        url: '/api/dsh-database-tools/dm/dump/import',
        body: { connectionId: saved.id, file: 'app.dmp' },
      }));
      assertEqual(res.status, 400, '状态码：' + res.body);
      assert(res.json().error.includes('confirm'), '提示应要求确认：' + res.body);
    } finally {
      await disposeFixture(fixture);
      await fs.rm(tools, { recursive: true, force: true });
    }
  });

  await test('dmp 路由：非法 Schema 名与不存在的 dmp 文件被拒绝', async () => {
    const tools = await makeTempDir();
    const fixture = await createFixture({ dmBinDir: await writeFakeDmTools(tools) });
    try {
      const saved = await saveDmConnection(fixture, true);
      const bad = await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/export', makeReq({
        method: 'POST',
        url: '/api/dsh-database-tools/dm/dump/export',
        body: { connectionId: saved.id, mode: 'schema', schemas: 'bad-name' },
      }));
      assertEqual(bad.status, 400, '非法 Schema 状态码');
      const missing = await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/import', makeReq({
        method: 'POST',
        url: '/api/dsh-database-tools/dm/dump/import',
        body: { connectionId: saved.id, file: 'missing.dmp', confirm: true },
      }));
      assertEqual(missing.status, 400, '文件不存在状态码：' + missing.body);
      assert(missing.json().error.includes('找不到要导入的文件'), '提示：' + missing.body);
    } finally {
      await disposeFixture(fixture);
      await fs.rm(tools, { recursive: true, force: true });
    }
  });

  await test('dmp 路由：取消不存在的任务返回 404', async () => {
    const fixture = await createFixture({});
    try {
      const res = await fixture.ctx.__call('/api/dsh-database-tools/dm/dump/cancel', makeReq({
        method: 'POST',
        url: '/api/dsh-database-tools/dm/dump/cancel',
        body: { id: 'dmp-nope' },
      }));
      assertEqual(res.status, 404, '状态码：' + res.body);
    } finally {
      await disposeFixture(fixture);
    }
  });
}

await main();
// @AI-End bR7a1 20261022 DSH
