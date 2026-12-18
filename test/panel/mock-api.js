/**
 * Mock Host for the panel preview: installs `window.__ModuleLoader__` and a
 * `window.fetch` that answers the five `/api/dsh-database-tools/*` routes the
 * panel uses. Nothing leaves the browser, so the harness works offline.
 *
 * Sample data covers: three connection cards (one read-only MySQL, one writable
 * PostgreSQL, one DM), a successful connection test, and one three-statement run
 * with two successes (a truncated query and an update) plus one failure.
 */
(function () {
  'use strict';

  // @AI-Begin tR4pL 20261022 DSH
  /** Collected plugin definitions; the harness boots them after React loads. */
  window.__dshPluginDefs = [];

  window.__ModuleLoader__ = {
    load(definition) {
      window.__dshPluginDefs.push(definition);
    },
  };

  /** Every mocked request, in order; the harness exposes the count for debugging. */
  const requests = [];
  window.__mockRequests = requests;
  // @AI-End tR4pL 20261022 DSH

  // @AI-Begin qW2eN 20261022 DSH
  const now = Date.now();

  /** Working copy of the connection list; the save/delete mocks mutate it. */
  let connections = [
    {
      id: 'db-1a2b3c4d',
      name: '本地 MySQL 订单库',
      type: 'mysql',
      typeLabel: 'MySQL',
      host: '127.0.0.1',
      port: 3306,
      user: 'root',
      database: 'orders',
      schema: '',
      allowWrite: false,
      passwordConfigured: true,
      note: '',
      createdAt: now - 86400000,
      updatedAt: now - 3600000,
    },
    {
      id: 'db-2b3c4d5e',
      name: '分析库 PostgreSQL',
      type: 'postgres',
      typeLabel: 'PostgreSQL',
      host: '192.168.1.20',
      port: 5432,
      user: 'analyst',
      database: 'analytics',
      schema: 'public',
      allowWrite: true,
      passwordConfigured: true,
      note: '',
      createdAt: now - 7200000,
      updatedAt: now - 1800000,
    },
    {
      id: 'db-3c4d5e6f',
      name: '达梦测试库',
      type: 'dm',
      typeLabel: '达梦',
      host: '10.0.0.31',
      port: 5236,
      user: 'SYSDBA',
      database: 'DMSERVER',
      schema: 'SYSDBA',
      allowWrite: false,
      passwordConfigured: false,
      note: '',
      createdAt: now - 3600000,
      updatedAt: now - 600000,
    },
    {
      id: 'db-4d5e6f70',
      name: '缓存 Redis',
      type: 'redis',
      typeLabel: 'Redis',
      host: '127.0.0.1',
      port: 6379,
      user: '',
      database: '0',
      schema: '',
      allowWrite: false,
      passwordConfigured: true,
      note: '',
      createdAt: now - 1800000,
      updatedAt: now - 300000,
    },
    {
      id: 'db-5e6f7081',
      name: '达梦生产库',
      type: 'dm',
      typeLabel: '达梦',
      host: '172.80.13.11',
      port: 5236,
      user: 'SYSDBA',
      database: 'DMSERVER',
      schema: 'FRAMEWORK2_361',
      allowWrite: true,
      passwordConfigured: true,
      note: '',
      createdAt: now - 900000,
      updatedAt: now - 120000,
    },
  ];
  // @AI-End qW2eN 20261022 DSH

  // @AI-Begin jR7wH 20261022 DSH
  /** The script result returned by `POST /execute` (two statements + one failure). */
  function buildRun(body) {
    const connection = connections.find((item) => item.id === body.connectionId);
    const name = connection === undefined ? '未知连接' : connection.name;
    // Write-confirmed runs answer with a single update card so the二次确认 path is
    // distinguishable from the read run without opening a real database.
    if (body.allowWrite === true) {
      return {
        ok: true,
        connectionId: body.connectionId,
        connectionName: name,
        kind: connection !== undefined && connection.type === 'redis' ? 'redis' : 'sql',
        results: [
          {
            sql: "UPDATE orders SET status = 'paid' WHERE id <= 3",
            kind: 'update',
            columns: [],
            rows: [],
            rowCount: 0,
            affectedRows: 3,
            truncated: false,
            durationMs: 24,
            message: '影响 3 行',
          },
        ],
        durationMs: 24,
        warnings: [],
        failure: null,
      };
    }
    return {
      ok: false,
      connectionId: body.connectionId,
      connectionName: name,
      kind: connection !== undefined && connection.type === 'redis' ? 'redis' : 'sql',
      results: [
        {
          sql: "SELECT id, name, amount, status, note FROM orders WHERE id <= 5",
          kind: 'query',
          columns: [
            { name: 'ID', type: 'INT' },
            { name: 'NAME', type: 'VARCHAR' },
            { name: 'AMOUNT', type: 'DECIMAL' },
            { name: 'STATUS', type: 'VARCHAR' },
            { name: 'NOTE', type: 'VARCHAR' },
          ],
          rows: [
            [1, '订单-北京-001', 1299.5, 'paid', '首单'],
            [2, '订单-上海-002', 88, 'paid', null],
            [3, '订单-广州-003', 4200, 'pending', '需人工复核'],
            [4, '订单-成都-004', 15.75, null, null],
            [5, '订单-杭州-005', 660, 'refunded', '已退款'],
          ],
          rowCount: 5,
          affectedRows: null,
          truncated: true,
          durationMs: 12,
          message: '返回 5 行',
        },
        {
          sql: "UPDATE orders SET status = 'paid' WHERE id <= 3",
          kind: 'update',
          columns: [],
          rows: [],
          rowCount: 0,
          affectedRows: 3,
          truncated: false,
          durationMs: 21,
          message: '影响 3 行',
        },
      ],
      durationMs: 86,
      warnings: [],
      failure: { index: 2, message: 'ORA-00942: 表或视图不存在（示例错误，用于验证错误卡）' },
    };
  }
  // @AI-End jR7wH 20261022 DSH

  // @AI-Begin mP6sD 20261022 DSH
  /** Delay one mock answer so the panel's loading state stays observable. */
  function later(body, status) {
    const slow = new URLSearchParams(window.location.search).get('slow') === '1';
    const code = status === undefined ? 200 : status;
    return new Promise((resolve) => {
      setTimeout(() => resolve({
        ok: code >= 200 && code < 300,
        status: code,
        json: async () => body,
      }), slow ? 2500 : 12);
    });
  }

  /** Random lowercase hex id, matching the Host's `db-<8 hex>` shape. */
  function newId() {
    let text = '';
    for (let index = 0; index < 8; index += 1) text += Math.floor(Math.random() * 16).toString(16);
    return `db-${text}`;
  }

  /** Version string per driver type, for the successful test answer. */
  const VERSIONS = {
    mysql: 'MySQL 8.0.36',
    postgres: 'PostgreSQL 16.2',
    dm: 'DM8 8.1.3.100',
    oracle: 'Oracle 19.3.0',
    redis: 'Redis 7.2.4',
  };

  /** Public projection of one connection record (no password ever lives here). */
  function publicOf(connection) {
    return { ...connection };
  }
  // @AI-End mP6sD 20261022 DSH

  // @AI-Begin sW3kD 20261023 DSH
  /** In-memory dmp jobs shown by the panel (newest first). */
  let dumpJobs = [];
  /** Monotonic counter for fake job ids. */
  let dumpSeq = 0;

  /**
   * Start one fake dmp job; it flips to succeeded shortly after so the panel's
   * polling path is exercised without a real dexp/dimp binary.
   * @param kind - `export` or `import`.
   * @param body - parsed request body.
   * @returns the route payload.
   */
  function startMockDump(kind, body) {
    const request = body !== null && typeof body === 'object' ? body : {};
    const connection = connections.find((item) => item.id === request.connectionId);
    if (connection === undefined) return { ok: false, error: '找不到连接「' + String(request.connectionId) + '」' };
    if (connection.type !== 'dm') return { ok: false, error: '只有达梦连接支持 dmp 导出 / 导入' };
    if (connection.passwordConfigured !== true) {
      return { ok: false, error: '连接「' + connection.name + '」没有配置密码，dmp 工具需要密码登录，请先编辑连接填写密码' };
    }
    if (kind === 'import' && request.confirm !== true) {
      return { ok: false, error: '导入 dmp 会修改数据库，请在面板里确认后再提交（confirm: true）' };
    }
    const file = typeof request.file === 'string' && request.file !== '' ? request.file : connection.name + '_' + Date.now() + '.dmp';
    const directory = typeof request.directory === 'string' && request.directory !== '' ? request.directory : 'D:\\dm-dump';
    const tool = kind === 'export' ? 'dexp' : 'dimp';
    const startedAt = Date.now();
    const commandLine = tool + ' USERID=SYSDBA/***@' + connection.host + ':' + connection.port
      + ' FILE=' + file + ' DIRECTORY=' + directory;
    const job = {
      id: 'dmp-mock-' + (dumpSeq += 1),
      kind,
      state: 'running',
      connectionId: connection.id,
      connectionName: connection.name,
      startedAt,
      endedAt: null,
      durationMs: 0,
      exitCode: null,
      signal: null,
      command: { executable: 'D:\\dmdbms\\bin\\' + tool + '.exe', args: [] },
      filePath: directory + '\\' + file,
      directory,
      log: '[' + new Date(startedAt).toLocaleString('zh-CN') + '] 启动 ' + tool + '（连接「' + connection.name + '」）\n' + commandLine + '\n',
      error: '',
      cancelRequested: false,
    };
    dumpJobs = [job, ...dumpJobs].slice(0, 20);
    setTimeout(() => {
      if (job.state !== 'running') return;
      job.state = 'succeeded';
      job.endedAt = Date.now();
      job.durationMs = job.endedAt - job.startedAt;
      job.exitCode = 0;
      job.log += (kind === 'export' ? '导出模式：' : '导入模式：') + String(request.mode ?? 'full')
        + '\n共处理 12 个对象\n[完成] 退出码 0，耗时 ' + job.durationMs + ' ms\n';
    }, kind === 'import' ? 4000 : 900);
    return { ok: true, job };
  }
  // @AI-End sW3kD 20261023 DSH

  // @AI-Begin vN8kE 20261022 DSH
  window.fetch = function mockedFetch(rawUrl, init) {
    const url = String(rawUrl);
    const method = init !== undefined && init.method !== undefined ? String(init.method).toUpperCase() : 'GET';
    const body = init !== undefined && typeof init.body === 'string' ? JSON.parse(init.body) : null;
    requests.push({ url, method, body });
    const path = url.split('?')[0];

    if (path === '/api/dsh-database-tools/health' && method === 'GET') {
      return later({ ok: true, version: '0.1.0', connections: connections.length, drivers: { dm: 'ready', mysql: 'ready', postgres: 'ready', oracle: 'missing', redis: 'ready' } });
    }

    if (path === '/api/dsh-database-tools/connections' && method === 'GET') {
      const search = new URLSearchParams(window.location.search);
      // `?empty=1` exercises the panel's empty state without touching the mock list.
      if (search.get('empty') === '1') return later({ ok: true, connections: [] });
      // `?error=1` exercises the panel's error banner (Chinese message, retry button).
      if (search.get('error') === '1') return later({ ok: false, error: '读取连接清单失败：连接清单文件损坏（mock）' }, 500);
      return later({ ok: true, connections: connections.map(publicOf) });
    }

    if (path === '/api/dsh-database-tools/connections/save' && method === 'POST') {
      if (body === null || typeof body !== 'object' || body.connection === null || typeof body.connection !== 'object') {
        return later({ ok: false, error: '请求体缺少 connection 字段' }, 400);
      }
      const incoming = body.connection;
      const existing = connections.find((item) => item.id === incoming.id);
      const passwordConfigured = typeof body.password === 'string' && body.password !== ''
        ? true
        : body.clearPassword === true
          ? false
          : existing !== undefined && existing.passwordConfigured === true;
      const record = {
        id: existing === undefined ? newId() : existing.id,
        name: String(incoming.name ?? '未命名连接'),
        type: String(incoming.type ?? 'mysql'),
        typeLabel: String(incoming.type ?? 'mysql'),
        host: String(incoming.host ?? '127.0.0.1'),
        port: Number(incoming.port) || 3306,
        user: String(incoming.user ?? ''),
        database: String(incoming.database ?? ''),
        schema: String(incoming.schema ?? ''),
        allowWrite: incoming.allowWrite === true,
        passwordConfigured,
        note: '',
        createdAt: existing === undefined ? Date.now() : existing.createdAt,
        updatedAt: Date.now(),
      };
      connections = existing === undefined
        ? [...connections, record]
        : connections.map((item) => (item.id === record.id ? record : item));
      return later({ ok: true, connection: record });
    }

    if (path === '/api/dsh-database-tools/connections/delete' && method === 'POST') {
      const id = body !== null && typeof body === 'object' ? body.id : '';
      const before = connections.length;
      connections = connections.filter((item) => item.id !== id);
      return later({ ok: true, removed: connections.length !== before });
    }

    if (path === '/api/dsh-database-tools/connections/test' && method === 'POST') {
      const id = body !== null && typeof body === 'object' ? body.id : '';
      const connection = connections.find((item) => item.id === id);
      if (connection === undefined) return later({ ok: false, message: '找不到该连接（可能已被删除）' });
      return later({ ok: true, connectionId: id, message: '连接成功', serverVersion: VERSIONS[connection.type] ?? '', latencyMs: 12 });
    }

    if (path === '/api/dsh-database-tools/execute' && method === 'POST') {
      if (body === null || typeof body !== 'object' || typeof body.connectionId !== 'string' || typeof body.sql !== 'string') {
        return later({ ok: false, error: '请求体缺少 connectionId 或 sql 字段' }, 400);
      }
      return later(buildRun(body));
    }

    if (path === '/api/dsh-database-tools/schema' && method === 'GET') {
      return later({ ok: true, tables: [{ schema: 'public', name: 'orders', type: 'table' }] });
    }

    if (path === '/api/dsh-database-tools/password' && method === 'GET') {
      return later({ ok: true, configured: true, writable: true, source: 'credentials' });
    }

    if (path === '/api/dsh-database-tools/dm/dump/status' && method === 'GET') {
      return later({
        ok: true,
        tools: { ready: true, binDir: 'D:\\dmdbms\\bin', dexp: 'D:\\dmdbms\\bin\\dexp.exe', dimp: 'D:\\dmdbms\\bin\\dimp.exe', missing: [], searched: ['D:\\dmdbms\\bin'] },
        dumpDir: 'D:\\dm-dump',
        jobs: dumpJobs,
      });
    }

    if (path === '/api/dsh-database-tools/dm/dump/export' && method === 'POST') {
      return later(startMockDump('export', body));
    }

    if (path === '/api/dsh-database-tools/dm/dump/import' && method === 'POST') {
      return later(startMockDump('import', body));
    }

    if (path === '/api/dsh-database-tools/dm/dump/cancel' && method === 'POST') {
      const id = body !== null && typeof body === 'object' ? body.id : '';
      const job = dumpJobs.find((item) => item.id === id);
      if (job === undefined) return later({ ok: false, error: '找不到 dmp 任务「' + id + '」' }, 404);
      if (job.state === 'running') {
        job.state = 'cancelled';
        job.endedAt = Date.now();
        job.durationMs = job.endedAt - job.startedAt;
        job.log += '\n[已取消]\n';
      }
      return later({ ok: true, job });
    }

    return later({ ok: false, error: `未知路由：${method} ${path}` }, 404);
  };
  // @AI-End vN8kE 20261022 DSH
})();
