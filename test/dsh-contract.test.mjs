/**
 * Contract test against the real `@deepseek-ai/dsh-tools` runtime.
 *
 * Run: node test/dsh-contract.test.mjs
 *
 * `host.test.mjs` proves the plugin's behavior with a mock registry. This test
 * proves the *definitions* are acceptable to the runtime that will really load
 * them: every tool's output schema must pass the registry's own
 * `assertSupportedJsonSchema`, every parameter schema must be an object-root
 * schema, every real execution result must validate against its declared output
 * schema, and every `render` must return model content.
 *
 * It imports the validators from the installed DSH profile (not from this
 * plugin), because that is the exact code that runs in production. When no
 * profile is found the test reports SKIP and exits 0.
 */

// @AI-Begin nF7tX 20261022 DSH
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(here, '..');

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
 * Locate the installed DSH tool registry validators.
 * @returns the module namespace, or null when this machine has no profile.
 */
async function loadDshTools() {
  const candidates = [];
  if (typeof process.env.DSH_TOOLS_LIB === 'string' && process.env.DSH_TOOLS_LIB !== '') {
    candidates.push(process.env.DSH_TOOLS_LIB);
  }
  candidates.push(path.join(os.homedir(), '.dsh', 'profiles', 'node_modules', '@deepseek-ai', 'dsh-tools', 'lib', 'index.js'));
  for (const candidate of candidates) {
    try {
      return await import(pathToFileURL(candidate).href);
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}
// @AI-End nF7tX 20261022 DSH

// @AI-Begin pG8uY 20261022 DSH
/**
 * Build the fake driver session shared by every fake database type.
 * @param connection - connection record handed to `connect`.
 * @returns a session with deterministic query/update results.
 */
function fakeSession(connection) {
  const redis = connection.type === 'redis';
  return {
    kind: redis ? 'redis' : 'sql',
    serverVersion: 'fake-1.0.0',
    async execute(statement) {
      const text = String(statement);
      if (redis || /^\s*(SELECT|WITH|SHOW|DESC)/i.test(text)) {
        return {
          sql: text,
          kind: redis ? 'command' : 'query',
          columns: [{ name: redis ? 'reply' : 'n', type: redis ? '' : 'INT' }],
          rows: [['1']],
          rowCount: 1,
          affectedRows: null,
          truncated: false,
          durationMs: 1,
          message: '返回 1 行',
        };
      }
      return {
        sql: text,
        kind: 'update',
        columns: [],
        rows: [],
        rowCount: 0,
        affectedRows: 1,
        truncated: false,
        durationMs: 1,
        message: '影响 1 行',
      };
    },
    async listTables() {
      return [{ schema: 'app', name: 't_user', type: 'table' }];
    },
    async describeTable() {
      return [{ name: 'id', type: 'INT', nullable: false, comment: '主键' }];
    },
    async close() {
      // Closing twice must stay harmless; the plugin's teardown relies on it.
    },
  };
}

/**
 * Build a mock Host context that records registered tools and routes.
 * @param secret - password the fake credential service resolves.
 * @returns `{ ctx, tools, routes }`.
 */
function createMockCtx(secret) {
  const tools = [];
  const routes = [];
  const disposed = [];
  const ctx = {
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    tools: {
      register(definition) {
        tools.push(definition);
        return () => {};
      },
    },
    webServer: {
      register(route) {
        routes.push(route);
        return () => {};
      },
    },
    get(name) {
      if (name !== 'credentials') return undefined;
      return {
        async resolve() {
          return { value: secret, source: 'test' };
        },
        async set() {},
        async unset() {},
      };
    },
    effect(callback) {
      const dispose = callback();
      if (typeof dispose === 'function') disposed.push(dispose);
      return () => {};
    },
  };
  return { ctx, tools, routes, disposed };
}

/**
 * Build a minimal Node response that records status and body.
 * @returns the fake response.
 */
function mockResponse() {
  return {
    status: 0,
    headers: null,
    body: '',
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(chunk) {
      if (chunk !== undefined) this.body += String(chunk);
    },
    json() {
      try {
        return JSON.parse(this.body);
      } catch {
        return null;
      }
    },
  };
}

/**
 * Build a loopback request accepted by the plugin's trust fence.
 * @param method - HTTP method.
 * @param url - request path.
 * @returns the fake request.
 */
function mockRequest(method, url) {
  return {
    method,
    url,
    socket: { remoteAddress: '127.0.0.1' },
    headers: { host: '127.0.0.1:65061', origin: 'http://127.0.0.1:65061' },
    async *[Symbol.asyncIterator]() {},
  };
}
// @AI-End pG8uY 20261022 DSH

// @AI-Begin qH9vZ 20261022 DSH
const validators = await loadDshTools();
if (validators === null) {
  console.log('SKIP dsh-contract.test: 未找到已安装的 @deepseek-ai/dsh-tools（可用 DSH_TOOLS_LIB 指定 lib/index.js 路径）');
  process.exitCode = 0;
} else {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-db-contract-'));
  const connectionsFile = path.join(tempDir, 'connections.json');
  const now = Date.now();
  await mkdir(tempDir, { recursive: true });
  await writeFile(connectionsFile, JSON.stringify({
    version: 1,
    connections: [
      {
        id: 'db-aaaa1111', name: 'demo-read', type: 'mysql', host: '127.0.0.1', port: 3306,
        user: 'reader', database: 'app', schema: '', options: {}, allowWrite: false, createdAt: now, updatedAt: now,
      },
      {
        id: 'db-bbbb2222', name: 'demo-write', type: 'mysql', host: '127.0.0.1', port: 3306,
        user: 'writer', database: 'app', schema: '', options: {}, allowWrite: true, createdAt: now, updatedAt: now,
      },
      {
        id: 'db-cccc3333', name: 'cache', type: 'redis', host: '127.0.0.1', port: 6379,
        user: '', database: '0', schema: '', options: {}, allowWrite: false, createdAt: now, updatedAt: now,
      },
    ],
  }, null, 2));

  const driverRegistry = await import(pathToFileURL(path.join(pluginRoot, 'lib', 'drivers', 'index.js')).href);
  const disposeMysql = driverRegistry.registerDriver('mysql', {
    type: 'mysql', kind: 'sql', defaultPort: 3306, connect: async (connection) => fakeSession(connection),
  });
  const disposeRedis = driverRegistry.registerDriver('redis', {
    type: 'redis', kind: 'redis', defaultPort: 6379, connect: async (connection) => fakeSession(connection),
  });

  const { apply } = await import(pathToFileURL(path.join(pluginRoot, 'index.js')).href);
  const { ctx, tools, routes } = createMockCtx('secret-password');
  apply(ctx, { connectionsFile, maxRows: 50, timeoutMs: 5000, maxStatements: 10, allowWrite: false });

  try {
    const expectedTools = ['db_execute', 'db_list_connections', 'db_query', 'db_schema', 'db_test_connection'];
    check('注册 5 个工具', tools.length === 5, String(tools.length));
    check('工具名与契约一致', JSON.stringify(tools.map((tool) => tool.name).sort()) === JSON.stringify(expectedTools), tools.map((tool) => tool.name).join(','));

    for (const tool of tools) {
      check(tool.name + ' 有 execute', typeof tool.execute === 'function');
      check(tool.name + ' 有 output.render', tool.output !== undefined && typeof tool.output.render === 'function');
      check(tool.name + ' output.schema 属于 runtime 支持的 JSON Schema 子集', (() => {
        try {
          validators.assertSupportedJsonSchema(tool.output.schema);
          return true;
        } catch {
          return false;
        }
      })());
      check(tool.name + ' parameters 是 object 根 schema', (() => {
        try {
          validators.assertObjectJsonSchema(tool.parameters);
          return true;
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      })() === true, (() => {
        try {
          validators.assertObjectJsonSchema(tool.parameters);
          return '';
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      })());
      check(tool.name + ' 参数 schema 属于支持子集', (() => {
        try {
          validators.assertSupportedJsonSchema(tool.parameters);
          return true;
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      })() === true, (() => {
        try {
          validators.assertSupportedJsonSchema(tool.parameters);
          return '';
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      })());
      check(tool.name + ' 不可并发执行', typeof tool.isConcurrencySafe === 'function' && tool.isConcurrencySafe() === false);
    }

    /**
     * Execute one tool and validate its canonical value + rendered content.
     * @param name - tool name.
     * @param args - model arguments.
     * @returns the canonical value.
     */
    async function runTool(name, args) {
      const tool = tools.find((entry) => entry.name === name);
      if (tool === undefined) throw new Error('未注册工具 ' + name);
      const value = await tool.execute(args, {});
      let violations = [];
      try {
        violations = validators.validateJsonSchemaValue(tool.output.schema, value);
      } catch (error) {
        violations = [error instanceof Error ? error.message : String(error)];
      }
      check(name + ' 返回值符合 output.schema (' + JSON.stringify(args).slice(0, 60) + ')', violations.length === 0, JSON.stringify(violations));
      let content = null;
      try {
        content = tool.output.render(args, value);
      } catch (error) {
        check(name + ' render 不抛错', false, error instanceof Error ? error.message : String(error));
      }
      if (content !== null) {
        check(name + ' render 返回文本内容', Array.isArray(content) && content.length > 0
          && content.every((item) => item !== null && typeof item === 'object' && item.type === 'text' && typeof item.text === 'string'), JSON.stringify(content).slice(0, 120));
      }
      return value;
    }

    const listed = await runTool('db_list_connections', {});
    check('db_list_connections 不含密码值', JSON.stringify(listed).includes('secret-password') === false);
    check('db_list_connections 报告 3 个连接', listed.connections.length === 3, String(listed.connections.length));
    check('db_list_connections 标记密码已配置', listed.connections.every((row) => row.passwordConfigured === true));

    const tested = await runTool('db_test_connection', { connection: 'demo-read' });
    check('db_test_connection ok', tested.ok === true);
    check('db_test_connection 带服务器版本', tested.serverVersion === 'fake-1.0.0', String(tested.serverVersion));

    const queried = await runTool('db_query', { connection: 'demo-read', sql: 'SELECT 1; SELECT 2' });
    check('db_query 执行两条语句', queried.results.length === 2, String(queried.results.length));
    check('db_query 返回列与行', queried.results[0].columns.length === 1 && queried.results[0].rows.length === 1);

    let writeRejected = '';
    try {
      await runTool('db_query', { connection: 'demo-write', sql: 'UPDATE t SET a = 1' });
    } catch (error) {
      writeRejected = error instanceof Error ? error.message : String(error);
    }
    check('db_query 拒绝写语句并提示 db_execute', writeRejected.includes('db_execute') || writeRejected.includes('写'), writeRejected);

    let readOnlyRejected = '';
    try {
      await runTool('db_execute', { connection: 'demo-read', sql: 'UPDATE t SET a = 1', confirm: true });
    } catch (error) {
      readOnlyRejected = error instanceof Error ? error.message : String(error);
    }
    check('db_execute 拒绝只读连接', readOnlyRejected.includes('只读') || readOnlyRejected.includes('允许写操作'), readOnlyRejected);

    let confirmRejected = '';
    try {
      await runTool('db_execute', { connection: 'demo-write', sql: 'UPDATE t SET a = 1', confirm: false });
    } catch (error) {
      confirmRejected = error instanceof Error ? error.message : String(error);
    }
    check('db_execute 要求 confirm=true', confirmRejected.includes('confirm'), confirmRejected);

    const executed = await runTool('db_execute', { connection: 'demo-write', sql: 'UPDATE t SET a = 1', confirm: true });
    check('db_execute 执行写脚本', executed.ok === true && executed.results[0].affectedRows === 1);

    const tables = await runTool('db_schema', { connection: 'demo-read' });
    check('db_schema 列出表', Array.isArray(tables.tables) && tables.tables.length === 1);
    const columns = await runTool('db_schema', { connection: 'demo-read', table: 't_user' });
    check('db_schema 列出列', Array.isArray(columns.columns) && columns.columns.length === 1 && columns.columns[0].name === 'id');

    const redisReply = await runTool('db_query', { connection: 'cache', sql: 'GET k' });
    check('db_query 支持 Redis 只读命令', redisReply.kind === 'redis' && redisReply.results.length === 1);
    let redisWriteRejected = '';
    try {
      await runTool('db_query', { connection: 'cache', sql: 'SET k v' });
    } catch (error) {
      redisWriteRejected = error instanceof Error ? error.message : String(error);
    }
    check('db_query 拒绝 Redis 写命令', redisWriteRejected !== '', redisWriteRejected);

    check('注册 12 条路由', routes.length === 12, String(routes.length));
    check('路由前缀一致', routes.every((route) => route.path.startsWith('/api/dsh-database-tools/')), routes.map((route) => route.path).join(','));
    check('路由都是 exact 匹配', routes.every((route) => route.kind === 'exact'));

    /**
     * Invoke one registered route through its real handler.
     * @param routePath - full route path.
     * @param method - HTTP method.
     * @param options - optional `{ remoteAddress, host, body }`.
     * @returns the fake response.
     */
    async function callRoute(routePath, method, options = {}) {
      const route = routes.find((entry) => entry.path === routePath);
      if (route === undefined) throw new Error('未注册路由 ' + routePath);
      const req = mockRequest(method, routePath + (options.query ?? ''));
      if (options.remoteAddress !== undefined) req.socket.remoteAddress = options.remoteAddress;
      if (options.headers !== undefined) req.headers = options.headers;
      const res = mockResponse();
      await route.handler(req, res);
      return res;
    }

    const health = await callRoute('/api/dsh-database-tools/health', 'GET');
    const healthBody = health.json();
    check('health 200 且 ok', health.status === 200 && healthBody !== null && healthBody.ok === true, health.body.slice(0, 160));
    check('health 报告驱动状态', healthBody !== null && healthBody.drivers !== undefined && typeof healthBody.drivers === 'object');

    const forbidden = await callRoute('/api/dsh-database-tools/health', 'GET', {
      remoteAddress: '8.8.8.8',
      headers: { host: '8.8.8.8:65061' },
    });
    check('非回环请求 403', forbidden.status === 403, String(forbidden.status));

    const wrongMethod = await callRoute('/api/dsh-database-tools/health', 'POST');
    check('方法不符 405', wrongMethod.status === 405, String(wrongMethod.status));

    const connections = await callRoute('/api/dsh-database-tools/connections', 'GET');
    const connectionsBody = connections.json();
    check('connections 200 且 3 条', connections.status === 200 && connectionsBody !== null && connectionsBody.connections.length === 3);
    check('connections 不含密码值', connections.body.includes('secret-password') === false);
    check('connections 带 typeLabel', connectionsBody !== null && connectionsBody.connections.every((row) => typeof row.typeLabel === 'string' && row.typeLabel !== ''));

    const passwordStatus = await callRoute('/api/dsh-database-tools/password', 'GET', { query: '?id=db-aaaa1111' });
    const passwordBody = passwordStatus.json();
    check('password 路由只报告配置状态', passwordStatus.status === 200 && passwordBody !== null && passwordBody.configured === true
      && passwordBody.value === undefined && passwordStatus.body.includes('secret-password') === false);
  } finally {
    disposeMysql();
    disposeRedis();
    await rm(tempDir, { recursive: true, force: true });
  }

  console.log('dsh-contract.test: ' + passed + ' passed, ' + failed + ' failed');
  process.exitCode = failed === 0 ? 0 : 1;
}
// @AI-End qH9vZ 20261022 DSH
