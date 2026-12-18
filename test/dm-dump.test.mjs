// @AI-Begin hN5tW 20261023 DSH
/**
 * Unit test for the Dameng dmp runner (`lib/dm-dump.js`).
 *
 * The suite never touches a real DM server or a real dexp/dimp binary: tool
 * detection is driven by an injected `exists`, and job lifecycle is driven by an
 * injected `spawn` returning an EventEmitter child.
 *
 * Run with: node test/dm-dump.test.mjs
 */
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildExportArgs,
  buildImportArgs,
  buildSpawnEnv,
  buildUserid,
  createDumpManager,
  detectDmTools,
  maskArgs,
  normalizeTableAction,
  parseDumpDir,
  parseDumpFile,
  parseIdentifierList,
  resolveDumpDir,
} from '../lib/dm-dump.js';

/** Collected failures. */
const failures = [];
/** Passing test count. */
let passed = 0;

/**
 * Assert one condition.
 * @param condition - must be truthy.
 * @param message - failure message.
 */
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Assert strict equality.
 * @param actual - produced value.
 * @param expected - expected value.
 * @param message - failure prefix.
 */
function assertEqual(actual, expected, message) {
  if (actual !== expected) throw new Error(message + '：期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual));
}

/**
 * Run one test.
 * @param name - test name.
 * @param task - test body.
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

/**
 * Run one task with a temporary directory.
 * @param task - body receiving the directory.
 */
async function withTempDir(task) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-dm-dump-'));
  try {
    await task(folder);
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
}

/** Create a fake dexp/dimp pair inside one directory. */
async function fakeTools(folder) {
  const suffix = process.platform === 'win32' ? '.exe' : '';
  await fs.writeFile(path.join(folder, 'dexp' + suffix), '');
  await fs.writeFile(path.join(folder, 'dimp' + suffix), '');
  return folder;
}

/** Build one fake child process. */
function fakeChild() {
  const child = new EventEmitter();
  child.pid = undefined;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  let closed = false;
  child.kill = () => {
    if (closed) return false;
    closed = true;
    queueMicrotask(() => child.emit('close', null, 'SIGTERM'));
    return true;
  };
  child.finish = (code) => {
    if (closed) return;
    closed = true;
    child.emit('close', code, null);
  };
  child.fail = (message) => child.emit('error', new Error(message));
  child.say = (text, stream = 'stdout') => child[stream].emit('data', Buffer.from(text, 'utf8'));
  return child;
}

/**
 * Build one manager wired to a fake child.
 * @param folder - temp folder holding the fake binaries.
 * @returns `{ manager, child, calls }`.
 */
async function fakeManager(folder) {
  await fakeTools(folder);
  const child = fakeChild();
  const calls = [];
  const manager = createDumpManager({
    binDir: folder,
    dumpDir: path.join(folder, 'dump'),
    spawn: (exe, args) => {
      calls.push({ exe, args });
      return child;
    },
    killProcess: (target) => target.kill(),
    maxRuntimeMs: 0,
  });
  return { manager, child, calls };
}

/** One DM connection record used by the manager tests. */
const DM_CONNECTION = {
  id: 'db-1234abcd',
  name: '361frame库',
  type: 'dm',
  host: '172.80.13.11',
  port: 5236,
  user: 'SYSDBA',
  database: '',
  schema: 'FRAMEWORK2_361',
  allowWrite: true,
};

/** Run every test. */
async function main() {
  await test('parseIdentifierList: 逗号/空格分隔、去重、支持 SCHEMA.TABLE', () => {
    const result = parseIdentifierList('A1, B2  A1\nC3.D4', 'Schema 列表');
    assertEqual(result.ok, true, 'ok');
    assertEqual(result.list.join(','), 'A1,B2,C3.D4', '解析结果');
  });

  await test('parseIdentifierList: 非法字符与超长直接拒绝', () => {
    assertEqual(parseIdentifierList('bad-name', 'Schema').ok, false, '连字符应拒绝');
    assertEqual(parseIdentifierList('a@b', 'Schema').ok, false, '非法字符应拒绝');
    assertEqual(parseIdentifierList('x'.repeat(129), 'Schema').ok, false, '超长应拒绝');
    assertEqual(parseIdentifierList('', 'Schema').list.length, 0, '空字符串');
  });

  await test('parseDumpFile: 自动补 .dmp 并拒绝路径分隔符', () => {
    assertEqual(parseDumpFile('app').name, 'app.dmp', '补后缀');
    assertEqual(parseDumpFile('361frame_20261023.dmp').name, '361frame_20261023.dmp', '保留');
    assertEqual(parseDumpFile('').name, '', '空名称');
    assertEqual(parseDumpFile('../evil.dmp').ok, false, '拒绝 ..');
    assertEqual(parseDumpFile('a/b.dmp').ok, false, '拒绝斜杠');
    assertEqual(parseDumpFile('a\\b.dmp').ok, false, '拒绝反斜杠');
  });

  await test('parseDumpDir: 必须是绝对路径', () => {
    assertEqual(parseDumpDir('').ok, false, '空目录');
    assertEqual(parseDumpDir('relative/dir').ok, false, '相对路径');
    const absolute = process.platform === 'win32' ? 'D:\\dm-dump' : '/tmp/dm-dump';
    assertEqual(parseDumpDir(absolute).ok, true, '绝对路径');
  });

  await test('buildUserid: 密码为空时不带斜杠，端口缺省 5236', () => {
    assertEqual(buildUserid({ user: 'SYSDBA', password: 'abc', host: '10.0.0.1', port: 5236 }), 'SYSDBA/abc@10.0.0.1:5236', '常规');
    assertEqual(buildUserid({ user: 'U', password: '', host: 'h', port: 0 }), 'U@h:5236', '无密码');
    assertEqual(buildUserid({ user: 'U', password: 'p', host: '::1', port: 5236 }), 'U/p@[::1]:5236', 'IPv6 加方括号');
  });

  await test('buildExportArgs: FULL / SCHEMAS / TABLES 组合', () => {
    const base = { userid: 'SYSDBA/p@h:5236', file: 'a.dmp', directory: 'D:\\dump', log: 'a.log' };
    assertEqual(
      buildExportArgs(base).join(' '),
      'USERID=SYSDBA/p@h:5236 FILE=a.dmp DIRECTORY=D:\\dump LOG=a.log',
      '基础参数',
    );
    assert(buildExportArgs({ ...base, full: true }).includes('FULL=Y'), 'FULL=Y');
    assert(buildExportArgs({ ...base, schemas: ['S1', 'S2'] }).includes('SCHEMAS=S1,S2'), 'SCHEMAS');
    assert(buildExportArgs({ ...base, tables: ['S1.T1'] }).includes('TABLES=S1.T1'), 'TABLES');
  });

  await test('buildImportArgs: TABLE_EXISTS_ACTION 取值', () => {
    const base = { userid: 'U/p@h:5236', file: 'a.dmp', directory: 'D:\\dump', log: 'a.log' };
    assert(buildImportArgs({ ...base, tableExistsAction: 'truncate' }).includes('TABLE_EXISTS_ACTION=TRUNCATE'), 'truncate');
    assert(!buildImportArgs({ ...base, tableExistsAction: 'nope' }).some((arg) => arg.startsWith('TABLE_EXISTS_ACTION=')), '非法值忽略');
    assertEqual(normalizeTableAction('SKIP'), 'skip', '大小写归一');
    assertEqual(normalizeTableAction('boom'), '', '未知值');
  });

  await test('maskArgs: 日志里的密码被替换为 ***', () => {
    const masked = maskArgs(['USERID=SYSDBA/Secret123@h:5236', 'FILE=a.dmp'], 'Secret123');
    assertEqual(masked[0], 'USERID=SYSDBA/***@h:5236', '掩码结果');
    assert(!masked.join(' ').includes('Secret123'), '不能残留密码');
  });

  await test('detectDmTools: 只找到 dexp 时 ready=false 并列出缺失', async () => {
    await withTempDir(async (folder) => {
      const suffix = process.platform === 'win32' ? '.exe' : '';
      await fs.writeFile(path.join(folder, 'dexp' + suffix), '');
      const tools = detectDmTools({ binDir: folder });
      assertEqual(tools.ready, false, 'ready');
      assertEqual(tools.dexp !== null, true, 'dexp 存在');
      assertEqual(tools.dimp, null, 'dimp 缺失');
      assertEqual(tools.missing.join(','), 'dimp', 'missing 列表');
    });
  });

  await test('buildSpawnEnv: 把 bin 与 dependencies 放到 PATH 前面并去重', () => {
    const binDir = process.platform === 'win32' ? 'D:\\dm8\\bin' : '/opt/dm/bin';
    const base = { PATH: process.platform === 'win32' ? 'C:\\Windows' : '/usr/bin', HOME: '/home/u' };
    const env = buildSpawnEnv(binDir, base);
    const parts = env.PATH.split(process.platform === 'win32' ? ';' : ':');
    assertEqual(parts[0], binDir, 'binDir 在最前');
    assertEqual(parts[1], path.join(binDir, 'dependencies'), 'dependencies 第二');
    assert(parts.length >= 3, '保留原 PATH：' + env.PATH);
    assertEqual(env.HOME, '/home/u', '其它变量原样保留');
    assert(!env.PATH.endsWith(process.platform === 'win32' ? ';' : ':'), 'PATH 不能以分隔符结尾');
    // dexp 依赖 <bin>/dependencies 里的 openssl，重复调用不能重复追加。
    const again = buildSpawnEnv(binDir, { PATH: env.PATH });
    assertEqual(again.PATH, env.PATH, '去重后不变');
  });

  await test('detectDmTools: dexp+dimp 都存在时 ready=true', async () => {
    await withTempDir(async (folder) => {
      await fakeTools(folder);
      const tools = detectDmTools({ binDir: folder });
      assertEqual(tools.ready, true, 'ready');
      assertEqual(tools.binDir, folder, 'binDir');
    });
  });

  await test('manager: 导出任务成功收尾并保留日志', async () => {
    await withTempDir(async (folder) => {
      const { manager, child, calls } = await fakeManager(folder);
      const job = manager.start({
        kind: 'export',
        connection: DM_CONNECTION,
        password: 'Secret123',
        options: { file: 'a.dmp', schemas: ['FRAMEWORK2_361'] },
      });
      assertEqual(job.state, 'running', '初始状态');
      assertEqual(job.kind, 'export', 'kind');
      assertEqual(calls.length, 1, 'spawn 次数');
      assert(calls[0].exe.endsWith('dexp' + (process.platform === 'win32' ? '.exe' : '')), '调用 dexp：' + calls[0].exe);
      assert(calls[0].args.join(' ').includes('Secret123'), '真实 spawn 参数必须带密码给 dexp');
      assert(!JSON.stringify(job).includes('Secret123'), '快照不能含密码');
      child.say('exporting schema FRAMEWORK2_361\n', 'stdout');
      child.say('warning: x\n', 'stderr');
      child.finish(0);
      const done = manager.get(job.id);
      assertEqual(done.state, 'succeeded', '成功状态');
      assertEqual(done.exitCode, 0, '退出码');
      assert(done.log.includes('exporting schema'), '日志包含 stdout');
      assert(done.log.includes('warning: x'), '日志包含 stderr');
      assertEqual(manager.list().length, 1, '任务列表长度');
    });
  });

  await test('manager: 退出码非 0 → failed 且带错误说明', async () => {
    await withTempDir(async (folder) => {
      const { manager, child } = await fakeManager(folder);
      const job = manager.start({ kind: 'export', connection: DM_CONNECTION, password: 'p', options: { file: 'a.dmp', full: true } });
      child.finish(1);
      const done = manager.get(job.id);
      assertEqual(done.state, 'failed', '失败状态');
      assert(done.error.includes('退出码 1'), '错误信息：' + done.error);
    });
  });

  await test('manager: spawn error → failed 且保留原因', async () => {
    await withTempDir(async (folder) => {
      const { manager, child } = await fakeManager(folder);
      const job = manager.start({ kind: 'export', connection: DM_CONNECTION, password: 'p', options: { file: 'a.dmp' } });
      child.fail('ENOENT dexp.exe');
      const done = manager.get(job.id);
      assertEqual(done.state, 'failed', '失败状态');
      assert(done.error.includes('ENOENT'), '错误信息：' + done.error);
    });
  });

  await test('manager: cancel 后状态为 cancelled', async () => {
    await withTempDir(async (folder) => {
      const { manager, child } = await fakeManager(folder);
      const job = manager.start({ kind: 'export', connection: DM_CONNECTION, password: 'p', options: { file: 'a.dmp' } });
      manager.cancel(job.id);
      child.finish(null);
      await new Promise((resolve) => setImmediate(resolve));
      assertEqual(manager.get(job.id).state, 'cancelled', '取消状态');
    });
  });

  await test('manager: 同一连接只允许一个运行中任务', async () => {
    await withTempDir(async (folder) => {
      const { manager } = await fakeManager(folder);
      manager.start({ kind: 'export', connection: DM_CONNECTION, password: 'p', options: { file: 'a.dmp' } });
      let thrown;
      try {
        manager.start({ kind: 'export', connection: DM_CONNECTION, password: 'p', options: { file: 'b.dmp' } });
      } catch (error) {
        thrown = error;
      }
      assert(thrown !== undefined, '应抛错');
      assertEqual(thrown.code, 'DM_DUMP_BUSY', '错误码：' + thrown.code);
    });
  });

  await test('manager: 工具缺失时抛 DM_TOOL_MISSING', async () => {
    await withTempDir(async (folder) => {
      const child = fakeChild();
      const manager = createDumpManager({
        binDir: path.join(folder, 'nope'),
        dumpDir: path.join(folder, 'dump'),
        spawn: () => child,
        killProcess: (target) => target.kill(),
      });
      let thrown;
      try {
        manager.start({ kind: 'export', connection: DM_CONNECTION, password: 'p', options: { file: 'a.dmp' } });
      } catch (error) {
        thrown = error;
      }
      assert(thrown !== undefined, '应抛错');
      assertEqual(thrown.code, 'DM_TOOL_MISSING', '错误码：' + thrown.code);
      assert(thrown.message.includes('dexp'), '提示里应提到 dexp');
    });
  });

  await test('manager: 导入的 dmp 文件不存在时拒绝', async () => {
    await withTempDir(async (folder) => {
      await fakeTools(folder);
      const { manager } = await fakeManager(folder);
      let thrown;
      try {
        manager.start({ kind: 'import', connection: DM_CONNECTION, password: 'p', options: { file: 'missing.dmp' } });
      } catch (error) {
        thrown = error;
      }
      assert(thrown !== undefined, '应抛错');
      assertEqual(thrown.code, 'DM_DUMP_INVALID', '错误码：' + thrown.code);
      assert(thrown.message.includes('找不到要导入的文件'), '提示：' + thrown.message);
    });
  });

  await test('manager: dispose 取消运行中的任务', async () => {
    await withTempDir(async (folder) => {
      const { manager, child } = await fakeManager(folder);
      const job = manager.start({ kind: 'export', connection: DM_CONNECTION, password: 'p', options: { file: 'a.dmp' } });
      manager.dispose();
      child.finish(null);
      await new Promise((resolve) => setImmediate(resolve));
      assertEqual(manager.get(job.id).state, 'cancelled', 'dispose 后取消');
    });
  });

  await test('resolveDumpDir: 优先配置，其次插件目录，最后连接清单目录', () => {
    const configured = resolveDumpDir({ configured: 'D:\\my-dump', pluginRoot: 'D:\\plugins\\db-tools', storeFile: 'C:\\x\\connections.json' });
    assertEqual(configured, 'D:\\my-dump', '显式配置优先');
    const plugin = resolveDumpDir({ configured: '', pluginRoot: 'D:\\plugins\\db-tools', storeFile: 'C:\\x\\connections.json' });
    assertEqual(plugin, path.join('D:\\plugins\\db-tools', 'dm-dump'), '插件目录兜底');
    const store = resolveDumpDir({ configured: '', pluginRoot: '', storeFile: 'C:\\x\\connections.json' });
    assertEqual(store, path.join('C:\\x', 'dm-dump'), '连接清单目录兜底');
  });

  await test('manager: 目录被沙箱拒绝时给出可操作的中文提示', async () => {
    await withTempDir(async (folder) => {
      const { manager, child } = await fakeManager(folder);
      const job = manager.start({ kind: 'export', connection: DM_CONNECTION, password: 'p', options: { file: 'a.dmp' } });
      child.say('os_file_create_normal error! desc: 拒绝访问。， code: 5\n', 'stderr');
      child.finish(1);
      const done = manager.get(job.id);
      assertEqual(done.state, 'failed', '失败状态');
      assert(done.error.includes('拒绝访问'), '错误信息应提到拒绝访问：' + done.error);
      assert(done.error.includes('目录') && done.error.includes('dmDumpDir'), '错误信息应给出解法：' + done.error);
    });
  });

  await test('manager: openssl 运行库缺失时提示拷贝 dependencies', async () => {
    await withTempDir(async (folder) => {
      const { manager, child } = await fakeManager(folder);
      const job = manager.start({ kind: 'export', connection: DM_CONNECTION, password: 'p', options: { file: 'a.dmp' } });
      child.say('openssl lib load failed! code: -115\n', 'stderr');
      child.finish(1);
      const done = manager.get(job.id);
      assert(done.error.includes('dependencies'), '错误信息应提到 dependencies：' + done.error);
    });
  });

  await test('manager: 连不上数据库时提示检查主机端口', async () => {
    await withTempDir(async (folder) => {
      const { manager, child } = await fakeManager(folder);
      const job = manager.start({ kind: 'export', connection: DM_CONNECTION, password: 'p', options: { file: 'a.dmp' } });
      child.say('[错误]Error Code:-70028,SOCKET连接失败 \n', 'stderr');
      child.finish(1);
      const done = manager.get(job.id);
      assert(done.error.includes('连不上数据库'), '错误信息：' + done.error);
    });
  });

  if (failures.length > 0) {
    console.error('dm-dump 测试失败 ' + failures.length + ' 项：');
    for (const failure of failures) console.error('  - ' + failure.name + '：' + failure.message);
    process.exitCode = 1;
    return;
  }
  console.log('dm-dump 测试完成：' + passed + ' 通过，0 失败');
}

main().catch((error) => {
  console.error('dm-dump 测试执行失败：' + (error instanceof Error ? error.stack : String(error)));
  process.exitCode = 1;
});
// @AI-End hN5tW 20261023 DSH


