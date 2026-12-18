/**
 * Dameng (DM) dmp export/import runner.
 *
 * A `.dmp` file is DM's proprietary binary dump format: only DM's own command
 * line tools can read or write it, so every operation here shells out to
 * `dexp` / `dimp`. The tools are looked up in this order:
 *
 * 1. the plugin option `dmBinDir` (also settable from the panel),
 * 2. `vendor/dm8-client/bin` and `vendor/dm8/bin` inside the plugin directory,
 *    so a portable DM client can simply be dropped next to the plugin,
 * 3. every directory on `PATH`,
 * 4. well-known DM install locations (`C:\dmdbms\bin`, `/opt/dmdbms/bin`, …).
 *
 * Long dumps are run as background jobs: `createDumpManager().start()` returns a
 * snapshot immediately and the panel polls `list()` while the child process
 * writes its log. Passwords never leave the Host process except as the `USERID`
 * argument handed to dexp/dimp, and every snapshot/log has them masked.
 */

// @AI-Begin xK3mN 20261023 DSH
import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, delimiter as PATH_DELIMITER, isAbsolute, join, normalize } from 'node:path';

/** Executable suffix per platform. */
const EXE_SUFFIX = process.platform === 'win32' ? '.exe' : '';

/** Tools this module drives, in panel order. */
export const DM_DUMP_TOOLS = ['dexp', 'dimp'];

/** Identifier rule for schema/table names handed to dexp/dimp (`SCHEMA.TABLE` allowed). */
const IDENTIFIER_PATTERN = /^[A-Za-z0-9_$#]{1,128}(\.[A-Za-z0-9_$#]{1,128})?$/;

/** Dmp file name rule; Chinese file names are allowed but no path separators. */
const FILE_PATTERN = /^[^\\/:*?"<>|]{1,120}\.dmp$/i;

/** Accepted `TABLE_EXISTS_ACTION` values for dimp, lower-case keys. */
const TABLE_ACTIONS = {
  skip: 'SKIP',
  append: 'APPEND',
  truncate: 'TRUNCATE',
  replace: 'REPLACE',
};

/** Largest log kept per job, in characters (tail is kept). */
const MAX_LOG_CHARS = 64 * 1024;

/** How many finished jobs stay addressable in the panel. */
const MAX_JOBS = 20;

/** Well-known DM install directories, by platform. */
function knownBinDirs(platform) {
  if (platform === 'win32') {
    return [
      'C:\\dmdbms\\bin',
      'D:\\dmdbms\\bin',
      'C:\\Program Files\\dmdbms\\bin',
      'D:\\Program Files\\dmdbms\\bin',
      'C:\\DM\\bin',
      'D:\\DM\\bin',
    ];
  }
  return ['/opt/dmdbms/bin', '/usr/local/dmdbms/bin', '/home/dmdba/dmdbms/bin'];
}

/**
 * Build the ordered candidate list for the DM client `bin` directory.
 * @param options - `{ pluginRoot, env, platform }`.
 * @returns absolute candidate directories, most specific first.
 */
export function dmBinCandidates(options = {}) {
  const pluginRoot = typeof options.pluginRoot === 'string' ? options.pluginRoot : '';
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const candidates = [];
  const push = (value) => {
    if (typeof value !== 'string' || value.trim() === '') return;
    const resolved = normalize(value.trim());
    if (!candidates.includes(resolved)) candidates.push(resolved);
  };
  push(env.DSH_DM_BIN_DIR);
  if (pluginRoot !== '') {
    push(join(pluginRoot, 'vendor', 'dm8-client', 'bin'));
    push(join(pluginRoot, 'vendor', 'dm8', 'bin'));
    push(join(pluginRoot, 'vendor', 'dm', 'bin'));
  }
  const pathValue = typeof env.PATH === 'string' ? env.PATH : typeof env.Path === 'string' ? env.Path : '';
  for (const entry of pathValue.split(platform === 'win32' ? ';' : ':')) push(entry);
  for (const entry of knownBinDirs(platform)) push(entry);
  return candidates;
}

/**
 * Locate dexp/dimp on this machine.
 * @param options - `{ pluginRoot, binDir, env, platform, exists }`. An explicit
 *   `binDir` is authoritative: when set, only that directory is inspected, so a
 *   misconfigured path surfaces as `DM_TOOL_MISSING` instead of silently using
 *   some other installed client.
 * @returns `{ ready, binDir, dexp, dimp, missing, searched }`.
 */
export function detectDmTools(options = {}) {
  const platform = options.platform ?? process.platform;
  const suffix = platform === 'win32' ? '.exe' : '';
  const fileExists = typeof options.exists === 'function' ? options.exists : existsSync;
  const searched = [];
  const explicit = typeof options.binDir === 'string' ? options.binDir.trim() : '';
  const candidates = explicit === '' ? dmBinCandidates(options) : [normalize(explicit)];
  let best = null;
  for (const directory of candidates) {
    if (searched.includes(directory)) continue;
    searched.push(directory);
    const found = {};
    for (const tool of DM_DUMP_TOOLS) {
      const file = join(directory, tool + suffix);
      if (fileExists(file)) found[tool] = file;
    }
    const ready = DM_DUMP_TOOLS.every((tool) => found[tool] !== undefined);
    if (ready) return { ready: true, binDir: directory, dexp: found.dexp, dimp: found.dimp, missing: [], searched };
    if (best === null && (found.dexp !== undefined || found.dimp !== undefined)) {
      best = {
        ready: false,
        binDir: directory,
        dexp: found.dexp ?? null,
        dimp: found.dimp ?? null,
        missing: DM_DUMP_TOOLS.filter((tool) => found[tool] === undefined),
        searched,
      };
    }
  }
  return best ?? { ready: false, binDir: explicit === '' ? null : normalize(explicit), dexp: null, dimp: null, missing: [...DM_DUMP_TOOLS], searched };
}

/**
 * Resolve the directory dmp files are written to.
 *
 * dexp/dimp run as child processes of the DSH Host, so they inherit its file
 * sandbox: with a `workspace-write` policy only the session workspace (and some
 * temp areas) is writable, which is why the directory next to the plugin is the
 * default — a workspace install lives inside that boundary. Callers can override
 * it with the `dmDumpDir` option when they want a project folder.
 * @param options - `{ configured, storeFile, pluginRoot }`.
 * @returns absolute directory path.
 */
export function resolveDumpDir(options = {}) {
  const configured = typeof options.configured === 'string' ? options.configured.trim() : '';
  if (configured !== '') return normalize(configured);
  const pluginRoot = typeof options.pluginRoot === 'string' ? options.pluginRoot.trim() : '';
  if (pluginRoot !== '') return join(normalize(pluginRoot), 'dm-dump');
  const storeFile = typeof options.storeFile === 'string' ? options.storeFile : '';
  if (storeFile !== '') return join(dirname(storeFile), 'dm-dump');
  return join(process.cwd(), 'dm-dump');
}

/**
 * Parse one comma/space/newline separated identifier list.
 * @param value - raw panel input.
 * @param label - field name used in the error message.
 * @returns `{ ok: true, list }` or `{ ok: false, error }`.
 */
export function parseIdentifierList(value, label) {
  if (value === undefined || value === null) return { ok: true, list: [] };
  if (Array.isArray(value)) {
    const merged = value.join(',');
    return parseIdentifierList(merged, label);
  }
  if (typeof value !== 'string') return { ok: false, error: label + '格式不正确' };
  const raw = value.split(/[\s,;]+/).filter((item) => item !== '');
  if (raw.length > 200) return { ok: false, error: label + '最多 200 项' };
  for (const item of raw) {
    if (!IDENTIFIER_PATTERN.test(item)) {
      return { ok: false, error: label + '「' + item + '」不合法：只允许字母、数字、_ $ #，且不超过 128 个字符' };
    }
  }
  return { ok: true, list: [...new Set(raw)] };
}

/**
 * Validate a dmp file name.
 * @param value - raw name; empty means "generate one".
 * @returns `{ ok: true, name }` or `{ ok: false, error }`.
 */
export function parseDumpFile(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (raw === '') return { ok: true, name: '' };
  const name = /\.dmp$/i.test(raw) ? raw : raw + '.dmp';
  if (!FILE_PATTERN.test(name)) {
    return { ok: false, error: '文件名「' + raw + '」不合法：不能包含路径分隔符或 \\ / : * ? " < > |，且必须以 .dmp 结尾' };
  }
  return { ok: true, name };
}

/**
 * Validate a directory the panel asked us to use.
 * @param value - raw directory path.
 * @returns `{ ok: true, dir }` or `{ ok: false, error }`.
 */
export function parseDumpDir(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (raw === '') return { ok: false, error: '请填写 dmp 目录' };
  if (!isAbsolute(raw)) return { ok: false, error: 'dmp 目录必须是绝对路径，例如 D:\\dm-dump' };
  return { ok: true, dir: normalize(raw) };
}

/**
 * Build the `USERID=` value handed to dexp/dimp.
 * @param source - `{ user, password, host, port }`.
 * @returns the userid string.
 */
export function buildUserid(source) {
  const user = typeof source.user === 'string' ? source.user.trim() : '';
  const password = typeof source.password === 'string' ? source.password : '';
  const host = typeof source.host === 'string' ? source.host.trim() : '';
  const port = Number(source.port);
  const hostPart = host.includes(':') && !host.startsWith('[') ? '[' + host + ']' : host;
  const address = hostPart + ':' + (Number.isFinite(port) && port > 0 ? port : 5236);
  return password === '' ? user + '@' + address : user + '/' + password + '@' + address;
}

/**
 * Build dexp arguments (never includes shell metacharacters: the child is spawned
 * without a shell).
 * @param options - `{ userid, file, directory, log, schemas, tables, full }`.
 * @returns argument array.
 */
export function buildExportArgs(options) {
  const args = [
    'USERID=' + options.userid,
    'FILE=' + options.file,
    'DIRECTORY=' + options.directory,
    'LOG=' + options.log,
  ];
  if (options.full === true) args.push('FULL=Y');
  if (Array.isArray(options.schemas) && options.schemas.length > 0) args.push('SCHEMAS=' + options.schemas.join(','));
  if (Array.isArray(options.tables) && options.tables.length > 0) args.push('TABLES=' + options.tables.join(','));
  return args;
}

/**
 * Build dimp arguments.
 * @param options - `{ userid, file, directory, log, schemas, tables, tableExistsAction }`.
 * @returns argument array.
 */
export function buildImportArgs(options) {
  const args = [
    'USERID=' + options.userid,
    'FILE=' + options.file,
    'DIRECTORY=' + options.directory,
    'LOG=' + options.log,
  ];
  if (Array.isArray(options.schemas) && options.schemas.length > 0) args.push('SCHEMAS=' + options.schemas.join(','));
  if (Array.isArray(options.tables) && options.tables.length > 0) args.push('TABLES=' + options.tables.join(','));
  const action = TABLE_ACTIONS[String(options.tableExistsAction ?? '').toLowerCase()];
  if (action !== undefined) args.push('TABLE_EXISTS_ACTION=' + action);
  return args;
}

/**
 * Normalize a `TABLE_EXISTS_ACTION` panel value.
 * @param value - raw value.
 * @returns the canonical lower-case key, or '' when unsupported.
 */
export function normalizeTableAction(value) {
  const key = String(value ?? '').toLowerCase();
  return TABLE_ACTIONS[key] === undefined ? '' : key;
}

/**
 * Replace the password inside every `USERID=` argument.
 * @param args - argument array.
 * @param password - secret to mask.
 * @returns a copy safe to log.
 */
export function maskArgs(args, password) {
  const secret = typeof password === 'string' && password !== '' ? password : '';
  return args.map((arg) => {
    if (secret === '') return arg;
    if (arg.startsWith('USERID=')) return 'USERID=' + arg.slice(7).split(secret).join('***');
    return arg.split(secret).join('***');
  });
}

/**
 * Build the environment for dexp/dimp.
 *
 * DM's command line tools ship an `openssl` runtime inside `<bin>/dependencies`;
 * without that folder on `PATH` dexp prints "openssl lib load failed! code: -115"
 * and exits before connecting. Prepending `<bin>` and `<bin>/dependencies` keeps
 * the tools self-contained regardless of the caller's PATH.
 * @param binDir - directory holding dexp/dimp.
 * @param base - base environment (defaults to process.env).
 * @returns the environment object for `spawn`.
 */
export function buildSpawnEnv(binDir, base) {
  const source = base === undefined ? process.env : base;
  const env = { ...source };
  const separator = process.platform === 'win32' ? ';' : ':';
  const existing = typeof env.PATH === 'string' ? env.PATH : (typeof env.Path === 'string' ? env.Path : '');
  const folders = [binDir, join(binDir, 'dependencies')];
  const merged = [...folders, ...existing.split(separator)]
    .filter((entry) => entry !== '')
    .filter((entry, index, list) => list.indexOf(entry) === index)
    .join(PATH_DELIMITER);
  env.PATH = merged;
  if (process.platform === 'win32') env.Path = merged;
  return env;
}

/**
 * Turn a failed dmp job into an actionable Chinese error message.
 *
 * The two failures users actually hit are filesystem sandbox denials (dexp logs
 * `os_file_create_normal error! ... code: 5`) and a DM client without its
 * `dependencies` runtime (`openssl lib load failed`); both would otherwise show
 * up as a bare non-zero exit code.
 * @param job - job that is being finished.
 * @param kind - `export` or `import`.
 * @param exitCode - child exit code.
 * @returns the error message shown in the panel.
 */
function explainFailure(job, kind, exitCode) {
  const tool = kind === 'export' ? 'dexp' : 'dimp';
  const log = job.log;
  if (/os_file_create_normal|Access is denied|拒绝访问/i.test(log)) {
    return '无法写入目录 ' + job.directory + '（系统拒绝访问）。dmp 目录必须位于 DSH 允许写入的范围（会话工作区或临时目录）：'
      + '请在弹窗里把「目录」改为工作区下的路径，或在插件配置里设置 dmDumpDir。';
  }
  if (/openssl lib load failed/i.test(log)) {
    return tool + ' 加载 openssl 运行库失败：请把达梦客户端 bin 目录下的 dependencies 子目录一并拷贝（插件启动任务时会自动加入 PATH）。';
  }
  if (/Error Code:-70028|SOCKET/i.test(log)) {
    return tool + ' 连不上数据库：请检查主机 / 端口是否可达、数据库服务是否已启动（日志里有具体 SOCKET 错误）。';
  }
  if (/无效的用户名|用户名或密码|Invalid username|invalid password/i.test(log)) {
    return tool + ' 登录失败：请检查连接里的用户名 / 密码，以及该账号是否有导出权限。';
  }
  return tool + ' 退出码 ' + String(exitCode) + '，请查看日志';
}

/**
 * Turn one chunk of child output into text, coping with GBK logs on Windows.
 * @param chunk - Buffer or string.
 * @returns decoded text.
 */
function decodeChunk(chunk) {
  const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
  let text;
  try {
    text = new TextDecoder(process.platform === 'win32' ? 'gbk' : 'utf-8').decode(buffer);
  } catch {
    text = buffer.toString('utf8');
  }
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, '');
}

/** @returns a short random hex id. */
function randomId() {
  return Math.random().toString(16).slice(2, 8);
}

/**
 * Create the dump job manager used by the Host routes.
 * @param options - `{ pluginRoot, binDir, dumpDir, storeFile, logger, spawn, now }`.
 * @returns `{ detect, start, list, get, cancel, dispose, dumpDir }`.
 */
export function createDumpManager(options = {}) {
  const spawnFn = typeof options.spawn === 'function' ? options.spawn : nodeSpawn;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const logger = options.logger ?? null;
  /** Pluggable process killer (tests inject a fake child). */
  const killProcess = typeof options.killProcess === 'function' ? options.killProcess : (child) => killTree(child);
  const explicitBinDir = typeof options.binDir === 'string' ? options.binDir : '';
  const dumpDir = resolveDumpDir({ configured: options.dumpDir, storeFile: options.storeFile, pluginRoot: options.pluginRoot });
  const jobs = new Map();
  let counter = 0;
  let disposed = false;

  const detect = () => detectDmTools({ pluginRoot: options.pluginRoot, binDir: explicitBinDir });

  const snapshot = (job) => {
    const running = job.state === 'running';
    return {
      id: job.id,
      kind: job.kind,
      state: job.state,
      connectionId: job.connectionId,
      connectionName: job.connectionName,
      startedAt: job.startedAt,
      endedAt: job.endedAt,
      durationMs: (job.endedAt ?? now()) - job.startedAt,
      exitCode: job.exitCode,
      signal: job.signal,
      command: job.command,
      filePath: job.filePath,
      directory: job.directory,
      log: job.log,
      error: job.error,
      cancelRequested: job.cancelRequested === true,
      running,
    };
  };

  const prune = () => {
    if (jobs.size <= MAX_JOBS) return;
    const finished = [...jobs.values()].filter((job) => job.state !== 'running').sort((a, b) => a.startedAt - b.startedAt);
    for (const job of finished.slice(0, jobs.size - MAX_JOBS)) jobs.delete(job.id);
  };

  const appendLog = (job, text) => {
    if (text === '') return;
    job.log = (job.log + text).slice(-MAX_LOG_CHARS);
  };

  const killTree = (child) => {
    if (child === null || child === undefined) return;
    try {
      if (process.platform === 'win32') {
        nodeSpawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
        return;
      }
      child.kill('SIGTERM');
      setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Already gone.
        }
      }, 3000).unref?.();
    } catch {
      // Nothing left to kill.
    }
  };

  /**
   * Start one dexp/dimp job.
   * @param request - `{ kind, connection, password, options }`.
   * @returns the job snapshot.
   * @throws Error with `code` `DM_TOOL_MISSING` / `DM_DUMP_INVALID` / `DM_DUMP_BUSY`.
   */
  const start = (request) => {
    if (disposed) throw Object.assign(new Error('插件已卸载，无法再启动 dmp 任务'), { code: 'DM_DUMP_DISPOSED' });
    const kind = request.kind === 'import' ? 'import' : 'export';
    const connection = request.connection;
    const password = typeof request.password === 'string' ? request.password : '';
    const spec = request.options ?? {};
    const tools = detect();
    if (tools.ready !== true) {
      const missing = tools.missing.join('、');
      throw Object.assign(
        new Error('没有找到达梦命令行工具 ' + missing + '。请安装达梦客户端后把 bin 目录填到「达梦工具目录」，'
          + '或把 dexp.exe / dimp.exe（及同目录 DLL）放到插件 vendor/dm8-client/bin 下，然后刷新面板。'),
        { code: 'DM_TOOL_MISSING', details: tools },
      );
    }
    const running = [...jobs.values()].filter((job) => job.state === 'running');
    if (running.some((job) => job.connectionId === connection.id)) {
      throw Object.assign(new Error('连接「' + connection.name + '」已有 dmp 任务在运行，请等它结束或先取消'), { code: 'DM_DUMP_BUSY' });
    }
    if (running.length >= 3) {
      throw Object.assign(new Error('同时运行的 dmp 任务最多 3 个，请等其它任务结束'), { code: 'DM_DUMP_BUSY' });
    }
    const directory = String(spec.directory ?? dumpDir);
    try {
      mkdirSync(directory, { recursive: true });
    } catch (error) {
      throw Object.assign(new Error('无法创建 / 访问目录 ' + directory + '：' + (error instanceof Error ? error.message : String(error))), { code: 'DM_DUMP_INVALID' });
    }
    if (!existsSync(directory) || !statSync(directory).isDirectory()) {
      throw Object.assign(new Error('目录不可用：' + directory), { code: 'DM_DUMP_INVALID' });
    }
    const file = String(spec.file ?? '');
    if (kind === 'import') {
      const source = join(directory, file);
      if (!existsSync(source)) {
        throw Object.assign(new Error('找不到要导入的文件：' + source), { code: 'DM_DUMP_INVALID' });
      }
    }
    const dexpArgsOptions = {
      userid: buildUserid({ user: connection.user, password, host: connection.host, port: connection.port }),
      file,
      directory,
      log: String(spec.log ?? (kind === 'export' ? 'dexp_' : 'dimp_') + Date.now() + '.log'),
      schemas: Array.isArray(spec.schemas) ? spec.schemas : [],
      tables: Array.isArray(spec.tables) ? spec.tables : [],
      full: spec.full === true,
      tableExistsAction: spec.tableExistsAction,
    };
    const args = kind === 'export' ? buildExportArgs(dexpArgsOptions) : buildImportArgs(dexpArgsOptions);
    const executable = kind === 'export' ? tools.dexp : tools.dimp;
    const id = 'dmp-' + now().toString(36) + '-' + (counter += 1).toString(36) + randomId();
    const job = {
      id,
      kind,
      state: 'running',
      connectionId: connection.id,
      connectionName: connection.name,
      startedAt: now(),
      endedAt: null,
      exitCode: null,
      signal: null,
      command: { executable, args: maskArgs(args, password) },
      filePath: join(directory, file),
      directory,
      log: '',
      error: '',
      cancelRequested: false,
      child: null,
      timeout: null,
    };
    jobs.set(id, job);
    prune();
    appendLog(job, '[' + new Date(job.startedAt).toLocaleString('zh-CN') + '] 启动 ' + (kind === 'export' ? 'dexp' : 'dimp')
      + '（连接「' + connection.name + '」）\n' + executable + ' ' + job.command.args.join(' ') + '\n');
    let child;
    try {
      child = spawnFn(executable, args, { cwd: directory, windowsHide: true, env: buildSpawnEnv(tools.binDir) });
    } catch (error) {
      job.state = 'failed';
      job.endedAt = now();
      job.error = '无法启动 ' + executable + '：' + (error instanceof Error ? error.message : String(error));
      appendLog(job, job.error + '\n');
      return snapshot(job);
    }
    job.child = child;
    const finish = (state, exitCode, signal, error) => {
      if (job.state !== 'running') return;
      job.state = state;
      job.endedAt = now();
      job.exitCode = exitCode;
      job.signal = signal;
      if (error !== undefined) job.error = error;
      if (job.timeout !== null) {
        clearTimeout(job.timeout);
        job.timeout = null;
      }
      if (state === 'succeeded') {
        appendLog(job, '\n[完成] 退出码 0，耗时 ' + job.endedAt - job.startedAt + ' ms\n');
      } else if (state === 'cancelled') {
        appendLog(job, '\n[已取消]\n');
      } else if (job.error !== '') {
        appendLog(job, '\n[失败] ' + job.error + '\n');
      } else {
        appendLog(job, '\n[失败] 退出码 ' + String(exitCode) + '\n');
        job.error = explainFailure(job, kind, exitCode);
      }
      if (state !== 'succeeded' && logger !== null) logger.warn?.('dsh-database-tools: dmp 任务 ' + job.id + ' ' + state + '：' + job.error);
      job.child = null;
    };
    if (child.stdout !== null && child.stdout !== undefined) child.stdout.on('data', (chunk) => appendLog(job, decodeChunk(chunk)));
    if (child.stderr !== null && child.stderr !== undefined) child.stderr.on('data', (chunk) => appendLog(job, decodeChunk(chunk)));
    child.on('error', (error) => {
      finish('failed', null, null, '执行失败：' + (error instanceof Error ? error.message : String(error)));
    });
    child.on('close', (code, signal) => {
      if (job.cancelRequested === true) {
        finish('cancelled', code, signal);
        return;
      }
      finish(code === 0 ? 'succeeded' : 'failed', code, signal);
    });
    const maxRuntimeMs = Number(options.maxRuntimeMs);
    if (Number.isFinite(maxRuntimeMs) && maxRuntimeMs > 0) {
      job.timeout = setTimeout(() => {
        if (job.state !== 'running') return;
        job.error = '超过最大运行时间 ' + Math.round(maxRuntimeMs / 1000) + ' 秒，已强制结束';
        job.cancelRequested = true;
        killProcess(child);
      }, maxRuntimeMs);
      job.timeout.unref?.();
    }
    return snapshot(job);
  };

  const list = () => [...jobs.values()].sort((a, b) => b.startedAt - a.startedAt).map(snapshot);

  const get = (id) => {
    const job = jobs.get(String(id ?? ''));
    return job === undefined ? null : snapshot(job);
  };

  const cancel = (id) => {
    const job = jobs.get(String(id ?? ''));
    if (job === undefined) return null;
    if (job.state !== 'running') return snapshot(job);
    job.cancelRequested = true;
    killProcess(job.child);
    return snapshot(job);
  };

  const dispose = () => {
    disposed = true;
    for (const job of jobs.values()) {
      if (job.state !== 'running') continue;
      job.cancelRequested = true;
      killProcess(job.child);
    }
  };

  return { detect, start, list, get, cancel, dispose, dumpDir };
}
// @AI-End xK3mN 20261023 DSH
