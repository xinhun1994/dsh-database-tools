/**
 * Client half of the `dsh-database-tools` bundle.
 *
 * Registers the global sidebar entry plus the matching `main` panel, then renders
 * the connection list, the connection editor and the SQL / Redis command
 * workbench against the Host route family (`/api/dsh-database-tools/...`).
 *
 * Every visible string goes through the Client locale service (`zh` + `en`) and
 * every colour is a `--dsw-alias-*` theme token, so the panel follows the active
 * locale and the light/dark theme without a restart.
 */
// @AI-Begin r5Km2 20261022 DSH
window.__ModuleLoader__.load({
  id: 'dsh-database-tools',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    // @AI-End r5Km2 20261022 DSH

    // @AI-Begin kR4mZ 20261022 DSH
    /** Locale namespace owned by this plugin (same string as the Host bundle id). */
    const NS = 'dsh-database-tools';
    /** Sidebar entry id and `main` panel key: the shell pairs them by id. */
    const PANEL_ID = 'database-tools';
    /** Sidebar sort order inside the frame-wide panel list. */
    const PANEL_ORDER = 35;
    /** Host routes consumed by the panel (all same-origin, relative paths). */
    const API = {
      health: '/api/dsh-database-tools/health',
      connections: '/api/dsh-database-tools/connections',
      save: '/api/dsh-database-tools/connections/save',
      remove: '/api/dsh-database-tools/connections/delete',
      test: '/api/dsh-database-tools/connections/test',
      execute: '/api/dsh-database-tools/execute',
      schema: '/api/dsh-database-tools/schema',
      password: '/api/dsh-database-tools/password',
// @AI-Begin uB2c6 20261023 DSH
      dmDumpStatus: '/api/dsh-database-tools/dm/dump/status',
      dmDumpExport: '/api/dsh-database-tools/dm/dump/export',
      dmDumpImport: '/api/dsh-database-tools/dm/dump/import',
      dmDumpCancel: '/api/dsh-database-tools/dm/dump/cancel',
// @AI-End uB2c6 20261023 DSH
    };
    /** Driver types, in selector order. Mirrors `DRIVER_TYPES` in the Host half. */
    const DRIVER_TYPES = ['dm', 'oracle', 'mysql', 'postgres', 'redis'];
    /** Default TCP port per driver type; switching the type autofills these. */
    const DEFAULT_PORTS = { dm: 5236, oracle: 1521, mysql: 3306, postgres: 5432, redis: 6379 };
    /** Kinds a driver can speak: Redis runs commands, everything else runs SQL. */
    const KIND_BY_TYPE = { dm: 'sql', oracle: 'sql', mysql: 'sql', postgres: 'sql', redis: 'redis' };
    /** Statement kinds the Host can report. */
    const STATEMENT_KINDS = ['query', 'update', 'ddl', 'command'];
    /** In-memory execution history length (never persisted). */
    const HISTORY_LIMIT = 20;
    // @AI-End kR4mZ 20261022 DSH

    // @AI-Begin t7WqL 20261022 DSH
    /** Simplified Chinese copy (key-set source of truth). */
    const zh = {
      'panel.label': '数据库工具',
      'panel.title': '数据库工具',
      'panel.subtitle': '维护数据库连接、测试连通性，并直接执行 SQL 或 Redis 命令',
      'common.refresh': '刷新',
      'common.refreshing': '刷新中…',
      'common.retry': '重试',
      'common.loading': '加载中…',
      'common.save': '保存',
      'common.saving': '保存中…',
      'common.cancel': '取消',
      'common.edit': '编辑',
      'common.delete': '删除',
      'common.test': '测试',
      'common.testing': '测试中…',
      'common.add': '新增',
      'common.close': '关闭',
      'common.expand': '展开',
      'common.collapse': '收起',
      'meta.connectionCount': '共 {count} 个连接',
      'connections.title': '连接',
      'connections.hint': '连接默认只读；开启「允许写操作」后才能执行写语句。收起时显示类型、名称与只读/可写状态；点左侧三角展开详情，点名称切换当前 SQL 连接。',
      'connections.add': '新增连接',
      'connections.empty': '还没有配置任何数据库连接',
      'connections.emptyHint': '点击「新增连接」填写主机、端口与账号；密码保存在本机凭证存储中，不写进连接清单。',
      'connections.loading': '正在读取连接列表…',
      'connections.error': '读取连接列表失败：{error}',
      'connections.noPassword': '未配置密码',
      'connections.hasPassword': '密码已配置',
      'connections.readonly': '只读',
      'connections.writable': '可写',
      'connections.testOk': '连接成功（{version}，{latency} ms）',
      'connections.testOkNoVersion': '连接成功（{latency} ms）',
      'connections.testFail': '连接失败：{error}',
      'connections.deleted': '已删除连接「{name}」',
      'connections.deleteConfirm': '确定删除连接「{name}」？该操作不可撤销，已保存的密码也会一并移除。',
      'connections.deleteFailed': '删除失败：{error}',
      'connections.active': '当前 SQL 连接',
      'connections.activate': '设为当前 SQL 连接',
      'driver.dm': '达梦',
      'driver.oracle': 'Oracle',
      'driver.mysql': 'MySQL',
      'driver.postgres': 'PostgreSQL',
      'driver.redis': 'Redis',
      'form.title.new': '新增连接',
      'form.title.edit': '编辑连接「{name}」',
      'form.type': '类型',
      'form.name': '名称',
      'form.namePlaceholder': '例如：本地 MySQL 订单库',
      'form.host': '主机',
      'form.user': '用户',
      'form.userPlaceholder': '数据库账号',
      'form.port': '端口',
      'form.database': '库名 / 服务名',
      'form.databaseHint.mysql': '库名，可留空',
      'form.databaseHint.postgres': '库名，建议填写',
      'form.databaseHint.oracle': '服务名或 SID',
      'form.databaseHint.dm': '服务名或 SID',
      'form.databaseHint.redis': 'DB 序号，默认 0',
      'form.schema': '默认 Schema',
      'form.schemaHint': '可选，仅 Oracle / 达梦 / PostgreSQL 生效',
      'form.password': '密码',
      'form.passwordPlaceholder': '输入密码',
      'form.passwordSaved': '已保存，留空表示不修改',
      'form.passwordClear': '清除已保存的密码',
      'form.allowWrite': '允许写操作',
      'form.allowWriteHint': '开启后面板才会出现「执行写脚本」，AI 也能通过 db_execute 执行写语句。',
      'form.error.name': '请填写连接名称',
      'form.error.host': '请填写主机地址',
      'form.error.port': '端口必须是 1–65535 之间的整数',
      'form.error.save': '保存失败：{error}',
      'form.testFirstSave': '新增连接需先保存后才能测试连接',
      'form.saved': '连接「{name}」已保存',
      'sql.title': 'SQL 工作区',
      'sql.connection': '连接',
      'sql.selectConnection': '请选择连接',
      'sql.maxRows': '行数上限',
      'sql.maxRowsHint': '1–5000，默认 200',
      'sql.placeholder.sql': '-- 输入 SQL，Ctrl+Enter 执行\nSELECT * FROM your_table LIMIT 20;',
      'sql.placeholder.redis': 'GET key\nHGETALL hash\nSCAN 0 MATCH user:* COUNT 100',
      'sql.redisHint': 'Redis 连接：一行一条命令，例如 GET key / HGETALL hash / SCAN 0 MATCH user:* COUNT 100',
      'sql.shortcut': 'Ctrl+Enter 执行',
      'sql.run': '运行',
      'sql.running': '执行中…',
      'sql.writeRun': '执行写脚本',
      'sql.writeConfirm': '连接「{name}」允许写操作。确认执行这段脚本？写操作可能修改或删除数据。',
      'sql.empty': '请先输入要执行的语句',
      'sql.noConnection': '请先在上方连接列表中选择一个连接',
      'sql.readonlyHint': '当前连接为只读，写语句会被拒绝',
      'sql.writableHint': '当前连接可写，执行写语句需二次确认',
      'sql.invalidMaxRows': '行数上限必须是 1–5000 之间的整数',
      'sql.failed': '执行失败：{error}',
      'result.title': '执行结果',
      'result.summary': '{count} 条语句 · 总耗时 {duration}',
      'result.failedSummary': '脚本在第 {index} 条语句处中断',
      'result.card': '第 {index} 条',
      'result.kind.query': '查询',
      'result.kind.update': '更新',
      'result.kind.ddl': '结构变更',
      'result.kind.command': '命令',
      'result.rows': '返回 {count} 行',
      'result.affected': '影响 {count} 行',
      'result.duration': '耗时 {duration}',
      'result.truncated': '已截断，仅显示前 {count} 行',
      'result.columns': '{count} 列',
      'result.noColumns': '该语句没有返回列',
      'result.nullValue': 'NULL',
      'result.rowsShown': '显示 {shown} / {total} 行',
      'result.error': '错误',
      'result.errorAtIndex': '第 {index} 条语句失败',
      'result.empty': '没有返回结果',
      'history.title': '最近执行',
      'history.count': '共 {count} 条',
      'history.empty': '本次会话还没有执行记录',
      'history.hint': '本项目保留最近 {limit} 次，点击可回填语句',
      'history.item': '{time} · {connection}',
      'history.ok': '成功',
      'history.fail': '失败',
      'error.network': '请求失败：{error}',
      'error.http': '请求失败（HTTP {status}）',
      'error.invalidResponse': '响应格式不正确',
// @AI-Begin vC5d1 20261023 DSH
      'dump.export': '导出 dmp',
      'dump.import': '导入 dmp',
      'dump.title.export': '导出 dmp · {name}',
      'dump.title.import': '导入 dmp · {name}',
      'dump.hint': 'dmp 是达梦专有格式，由本机 dexp / dimp 在后台执行；任务启动后可以关闭面板，稍后回来查看日志。',
      'dump.pageTitle': '达梦 dmp 任务',
      'dump.pageHint': 'dexp / dimp 后台执行，展开可看日志',
      'dump.tools.ready': '工具就绪：{binDir}',
      'dump.tools.missing': '未找到 {missing}。请安装达梦客户端并把 bin 目录填到插件配置 dmBinDir，或把 dexp.exe / dimp.exe 连同同目录 DLL 放到插件的 vendor/dm8-client/bin 下。',
      'dump.tools.searched': '已查找：{dirs}',
      'dump.mode': '导出范围',
      'dump.mode.full': '整库（FULL）',
      'dump.mode.schema': '按 Schema',
      'dump.mode.table': '按表',
      'dump.mode.all': 'dmp 里的全部对象',
      'dump.schemas': 'Schema',
      'dump.schemasPlaceholder': '例如：FRAMEWORK2_361, SYSDBA',
      'dump.tables': '表',
      'dump.tablesPlaceholder': '例如：SYSDBA.T1, SYSDBA.T2',
      'dump.directory': '目录',
      'dump.directoryHint': '绝对路径，不存在会自动创建；dmp 与日志都写在这里',
      'dump.file': 'dmp 文件名',
      'dump.filePlaceholder': '留空自动生成，例如 361frame_20261023.dmp',
      'dump.importFileHint': '填写目录里已存在的 dmp 文件名',
      'dump.tableAction': '同名表处理',
      'dump.tableAction.skip': '跳过同名表',
      'dump.tableAction.append': '追加数据',
      'dump.tableAction.truncate': '截断后导入',
      'dump.tableAction.replace': '删除后重建',
      'dump.confirm': '我知道导入会修改数据库',
      'dump.confirmRequired': '导入前请先勾选确认项',
      'dump.writeRequired': '连接未开启写权限，请先编辑连接勾选「允许写操作」',
      'dump.start': '开始',
      'dump.starting': '启动中…',
      'dump.cancel': '取消任务',
      'dump.cancelFailed': '取消失败：{error}',
      'dump.error': '启动失败：{error}',
      'dump.started': '已启动「{name}」的 dmp 任务',
      'dump.jobs.empty': '还没有 dmp 任务',
      'dump.state.running': '运行中',
      'dump.state.succeeded': '成功',
      'dump.state.failed': '失败',
      'dump.state.cancelled': '已取消',
      'dump.exit': '退出码 {code}',
      'dump.log': '日志',
      'dump.filePath': '文件：{path}',
      'dump.jobStarted': '{time} 启动',
      'dump.busy': '该连接已有 dmp 任务在运行',
// @AI-End vC5d1 20261023 DSH
      'version.title': '插件版本',
      'version.local': '本地版本',
      'version.latest': '最新版本',
      'version.upToDate': '已是最新',
      'version.hasUpdate': '有新版本',
      'version.noRelease': '暂无发布版本',
      'version.upgrade': '升级',
      'version.upgrading': '升级中…',
      'version.done': '升级完成',
      'version.failed': '升级失败',
      'version.checkFailed': '检查失败',
      'version.centerMissing': '版本中心未启用',
      'version.confirm': '确认升级 dsh-database-tools 到最新版本？',
    };
    // @AI-End t7WqL 20261022 DSH

    // @AI-Begin p2NvX 20261022 DSH
    /** English copy mirroring every key in {@link zh}. */
    const en = {
      'panel.label': 'Database Tools',
      'panel.title': 'Database Tools',
      'panel.subtitle': 'Manage database connections, test reachability, and run SQL or Redis commands',
      'common.refresh': 'Refresh',
      'common.refreshing': 'Refreshing…',
      'common.retry': 'Retry',
      'common.loading': 'Loading…',
      'common.save': 'Save',
      'common.saving': 'Saving…',
      'common.cancel': 'Cancel',
      'common.edit': 'Edit',
      'common.delete': 'Delete',
      'common.test': 'Test',
      'common.testing': 'Testing…',
      'common.add': 'Add',
      'common.close': 'Close',
      'common.expand': 'Expand',
      'common.collapse': 'Collapse',
      'meta.connectionCount': '{count} connections',
      'connections.title': 'Connections',
      'connections.hint': 'Connections are read-only by default; enable "Allow write operations" before running writes. Collapsed cards show the type, name and read-only/writable state; click the caret to expand and click the name to switch the active SQL connection.',
      'connections.add': 'Add connection',
      'connections.empty': 'No database connection configured yet',
      'connections.emptyHint': 'Click "Add connection" and fill in host, port and account. The password goes to the local credential store, never to the connection list.',
      'connections.loading': 'Loading connections…',
      'connections.error': 'Could not load connections: {error}',
      'connections.noPassword': 'No password',
      'connections.hasPassword': 'Password saved',
      'connections.readonly': 'Read-only',
      'connections.writable': 'Writable',
      'connections.testOk': 'Connected ({version}, {latency} ms)',
      'connections.testOkNoVersion': 'Connected ({latency} ms)',
      'connections.testFail': 'Connection failed: {error}',
      'connections.deleted': 'Deleted connection "{name}"',
      'connections.deleteConfirm': 'Delete connection "{name}"? This cannot be undone and the stored password is removed too.',
      'connections.deleteFailed': 'Delete failed: {error}',
      'connections.active': 'Active SQL connection',
      'connections.activate': 'Use as active SQL connection',
      'driver.dm': 'DM',
      'driver.oracle': 'Oracle',
      'driver.mysql': 'MySQL',
      'driver.postgres': 'PostgreSQL',
      'driver.redis': 'Redis',
      'form.title.new': 'Add connection',
      'form.title.edit': 'Edit connection "{name}"',
      'form.type': 'Type',
      'form.name': 'Name',
      'form.namePlaceholder': 'e.g. local MySQL orders',
      'form.host': 'Host',
      'form.port': 'Port',
      'form.user': 'User',
      'form.userPlaceholder': 'Database account',
      'form.database': 'Database / service',
      'form.databaseHint.mysql': 'Database name, may be empty',
      'form.databaseHint.postgres': 'Database name, recommended',
      'form.databaseHint.oracle': 'Service name or SID',
      'form.databaseHint.dm': 'Service name or SID',
      'form.databaseHint.redis': 'Database index, 0 by default',
      'form.schema': 'Default schema',
      'form.schemaHint': 'Optional, used by Oracle / DM / PostgreSQL',
      'form.password': 'Password',
      'form.passwordPlaceholder': 'Enter password',
      'form.passwordSaved': 'Saved; leave empty to keep it',
      'form.passwordClear': 'Clear the stored password',
      'form.allowWrite': 'Allow write operations',
      'form.allowWriteHint': 'Turns on the "Run write script" button and lets the AI use db_execute.',
      'form.error.name': 'A connection name is required',
      'form.error.host': 'A host is required',
      'form.error.port': 'The port must be an integer between 1 and 65535',
      'form.error.save': 'Save failed: {error}',
      'form.testFirstSave': 'Save the connection before testing it',
      'form.saved': 'Saved connection "{name}"',
      'sql.title': 'SQL workbench',
      'sql.connection': 'Connection',
      'sql.selectConnection': 'Select a connection',
      'sql.maxRows': 'Row limit',
      'sql.maxRowsHint': '1–5000, 200 by default',
      'sql.placeholder.sql': '-- Type SQL, Ctrl+Enter to run\nSELECT * FROM your_table LIMIT 20;',
      'sql.placeholder.redis': 'GET key\nHGETALL hash\nSCAN 0 MATCH user:* COUNT 100',
      'sql.redisHint': 'Redis connection: one command per line, e.g. GET key / HGETALL hash / SCAN 0 MATCH user:* COUNT 100',
      'sql.shortcut': 'Ctrl+Enter to run',
      'sql.run': 'Run',
      'sql.running': 'Running…',
      'sql.writeRun': 'Run write script',
      'sql.writeConfirm': 'Connection "{name}" allows writes. Run this script? Write statements may modify or delete data.',
      'sql.empty': 'Type a statement first',
      'sql.noConnection': 'Select a connection in the list above first',
      'sql.readonlyHint': 'The active connection is read-only; write statements are rejected',
      'sql.writableHint': 'The active connection is writable; write statements need confirmation',
      'sql.invalidMaxRows': 'The row limit must be an integer between 1 and 5000',
      'sql.failed': 'Run failed: {error}',
      'result.title': 'Results',
      'result.summary': '{count} statements · {duration} total',
      'result.failedSummary': 'The script stopped at statement {index}',
      'result.card': 'Statement {index}',
      'result.kind.query': 'Query',
      'result.kind.update': 'Update',
      'result.kind.ddl': 'DDL',
      'result.kind.command': 'Command',
      'result.rows': '{count} rows returned',
      'result.affected': '{count} rows affected',
      'result.duration': '{duration}',
      'result.truncated': 'Truncated to the first {count} rows',
      'result.columns': '{count} columns',
      'result.noColumns': 'This statement returned no columns',
      'result.nullValue': 'NULL',
      'result.rowsShown': '{shown} of {total} rows shown',
      'result.error': 'Error',
      'result.errorAtIndex': 'Statement {index} failed',
      'result.empty': 'No results',
      'history.title': 'Recent runs',
      'history.count': '{count} runs',
      'history.empty': 'No run in this session yet',
      'history.hint': 'The last {limit} runs are kept in memory; click one to restore its statement',
      'history.item': '{time} · {connection}',
      'history.ok': 'ok',
      'history.fail': 'failed',
      'error.network': 'Request failed: {error}',
      'error.http': 'Request failed (HTTP {status})',
      'error.invalidResponse': 'Unexpected response payload',
// @AI-Begin wD8e4 20261023 DSH
      'dump.export': 'Export dmp',
      'dump.import': 'Import dmp',
      'dump.title.export': 'Export dmp · {name}',
      'dump.title.import': 'Import dmp · {name}',
      'dump.hint': 'A .dmp file is Dameng proprietary: dexp / dimp run in the background. You can close the panel and come back later to read the log.',
      'dump.pageTitle': 'Dameng dmp jobs',
      'dump.pageHint': 'dexp / dimp run in the background; expand a job to read its log',
      'dump.tools.ready': 'Tools ready: {binDir}',
      'dump.tools.missing': '{missing} not found. Install the Dameng client and set the plugin option dmBinDir, or copy dexp.exe / dimp.exe with the DLLs into vendor/dm8-client/bin inside the plugin.',
      'dump.tools.searched': 'Searched: {dirs}',
      'dump.mode': 'Export scope',
      'dump.mode.full': 'Whole database (FULL)',
      'dump.mode.schema': 'By schema',
      'dump.mode.table': 'By table',
      'dump.mode.all': 'Everything inside the dmp',
      'dump.schemas': 'Schemas',
      'dump.schemasPlaceholder': 'e.g. FRAMEWORK2_361, SYSDBA',
      'dump.tables': 'Tables',
      'dump.tablesPlaceholder': 'e.g. SYSDBA.T1, SYSDBA.T2',
      'dump.directory': 'Directory',
      'dump.directoryHint': 'Absolute path, created when missing; the dmp file and log go there',
      'dump.file': 'dmp file name',
      'dump.filePlaceholder': 'Leave empty to generate one, e.g. 361frame_20261023.dmp',
      'dump.importFileHint': 'Name of an existing .dmp file in the directory',
      'dump.tableAction': 'Existing tables',
      'dump.tableAction.skip': 'Skip existing tables',
      'dump.tableAction.append': 'Append rows',
      'dump.tableAction.truncate': 'Truncate then import',
      'dump.tableAction.replace': 'Drop and recreate',
      'dump.confirm': 'I understand the import modifies the database',
      'dump.confirmRequired': 'Tick the confirmation box before importing',
      'dump.writeRequired': 'This connection is read-only; enable "Allow write operations" first',
      'dump.start': 'Start',
      'dump.starting': 'Starting…',
      'dump.cancel': 'Cancel job',
      'dump.cancelFailed': 'Cancel failed: {error}',
      'dump.error': 'Start failed: {error}',
      'dump.started': 'Started a dmp job for "{name}"',
      'dump.jobs.empty': 'No dmp job yet',
      'dump.state.running': 'running',
      'dump.state.succeeded': 'succeeded',
      'dump.state.failed': 'failed',
      'dump.state.cancelled': 'cancelled',
      'dump.exit': 'exit code {code}',
      'dump.log': 'Log',
      'dump.filePath': 'File: {path}',
      'dump.jobStarted': 'started {time}',
      'dump.busy': 'A dmp job is already running for this connection',
// @AI-End wD8e4 20261023 DSH
      'version.title': 'Plugin version',
      'version.local': 'Local version',
      'version.latest': 'Latest version',
      'version.upToDate': 'Up to date',
      'version.hasUpdate': 'Update available',
      'version.noRelease': 'No release yet',
      'version.upgrade': 'Upgrade',
      'version.upgrading': 'Upgrading…',
      'version.done': 'Upgrade complete',
      'version.failed': 'Upgrade failed',
      'version.checkFailed': 'Check failed',
      'version.centerMissing': 'Version center is not enabled',
      'version.confirm': 'Upgrade dsh-database-tools to the latest version?',
    };
    // @AI-End p2NvX 20261022 DSH

    // @AI-Begin m9HqS 20261022 DSH
    /** Translate bound by `apply`; used only when the slot does not pass one. */
    let boundTranslate = null;

    /**
     * Interpolate one template string, mirroring the Client locale service.
     * @param template - dictionary template with `{name}` placeholders.
     * @param params - replacement values.
     * @returns the formatted string.
     */
    function fillTemplate(template, params) {
      if (params === undefined || params === null) return String(template);
      return String(template).replace(/\{(\w+)\}/g, (match, name) => (
        params[name] === undefined ? match : String(params[name])
      ));
    }

    /**
     * Translate one key through the bound service, falling back to the built-in
     * dictionaries and finally to the raw key.
     * @param key - dictionary key.
     * @param params - optional interpolation values.
     * @returns the localized text.
     */
    function fallbackTranslate(key, params) {
      const template = typeof boundTranslate === 'function'
        ? boundTranslate(key)
        : (zh[key] ?? en[key] ?? key);
      return fillTemplate(template ?? key, params);
    }

    /**
     * Resolve the translator for one render.
     * @param props - slot props; `t` is passed when the registration sets a locale.
     * @returns a `(key, params?) => string` translator.
     */
    function translateOf(props) {
      const base = props !== null && props !== undefined && typeof props.t === 'function'
        ? props.t
        : fallbackTranslate;
      return (key, params) => fillTemplate(base(key), params);
    }

    /** Whether one caught error is a caller abort. */
    function isAbort(error) {
      return error !== null && typeof error === 'object' && error.name === 'AbortError';
    }

    /** Read one error's message. */
    function messageOf(error) {
      return error instanceof Error ? error.message : String(error);
    }

    /** Format one integer with thousands separators. */
    function formatCount(value) {
      const number = Number(value);
      return Number.isFinite(number) ? Math.round(number).toLocaleString() : '0';
    }

    /** Format one duration in ms with a second-based fallback. */
    function formatDuration(value) {
      const number = Number(value);
      if (!Number.isFinite(number) || number < 0) return '0 ms';
      if (number < 1000) return `${Math.round(number)} ms`;
      return `${(number / 1000).toFixed(2)} s`;
    }

    /** Format one epoch timestamp as a local `HH:mm:ss` label. */
    function formatClock(value) {
      const number = Number(value);
      if (!Number.isFinite(number) || number <= 0) return '--:--:--';
      try {
        return new Date(number).toLocaleTimeString();
      } catch {
        return '--:--:--';
      }
    }

    /** First non-empty line of one script, for the history list. */
    function firstLineOf(sql) {
      const text = typeof sql === 'string' ? sql : '';
      const line = text.split(/\r?\n/).map((part) => part.trim()).find((part) => part !== '') ?? '';
      return line.length > 120 ? `${line.slice(0, 119)}…` : line;
    }

    /** Render one cell value as text; `null`/`undefined` map to the NULL marker. */
    function cellText(value) {
      if (value === null || value === undefined) return null;
      if (typeof value === 'object') {
        try {
          return JSON.stringify(value);
        } catch {
          return String(value);
        }
      }
      return String(value);
    }
    // @AI-End m9HqS 20261022 DSH

    // @AI-Begin v3LcD 20261022 DSH
    /**
     * Fetch and decode one plugin JSON route. `ok:false` payloads with HTTP 200 are
     * returned as-is when `allowFailure` is set (the Host reports SQL failures that
     * way); every other non-2xx/undecodable answer becomes a Chinese `Error`.
     * @param url - same-origin relative route.
     * @param options - `method`, `body`, `signal` and `allowFailure`.
     * @returns the decoded JSON payload.
     */
    async function requestJson(url, options) {
      const settings = options ?? {};
      const headers = { accept: 'application/json' };
      const init = { method: settings.method ?? 'GET', signal: settings.signal, headers, credentials: 'same-origin' };
      if (settings.body !== undefined) {
        headers['content-type'] = 'application/json';
        init.body = JSON.stringify(settings.body);
      }
      let response = null;
      try {
        response = await fetch(url, init);
      } catch (error) {
        if (isAbort(error)) throw error;
        throw new Error(fallbackTranslate('error.network', { error: messageOf(error) }));
      }
      let body = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      if (response.ok !== true) {
        const message = body !== null && typeof body === 'object' && typeof body.error === 'string' && body.error !== ''
          ? body.error
          : fallbackTranslate('error.http', { status: response.status });
        throw new Error(message);
      }
      if (body === null || typeof body !== 'object') throw new Error(fallbackTranslate('error.invalidResponse'));
      if (settings.allowFailure !== true && body.ok !== true) {
        throw new Error(typeof body.error === 'string' && body.error !== '' ? body.error : fallbackTranslate('error.invalidResponse'));
      }
      return body;
    }

    /** 本插件在版本中心里的名称。 */
    const VERSION_PLUGIN_NAME = 'dsh-database-tools';
    /** 版本中心（dsh-plugin-groups）提供的同源路由前缀。 */
    const VERSION_API_BASE = '/api/dsh-plugin-groups/versions';

    /** 判断宿主返回值是否为普通对象。 */
    function isRecord(value) {
      return value !== null && typeof value === 'object';
    }

    /** 以安全方式取出对象里的数组字段。 */
    function arrayOf(data, key) {
      if (!isRecord(data)) return [];
      const value = data[key];
      return Array.isArray(value) ? value : [];
    }

    /** 取可用的 fetch 实现：浏览器优先 window.fetch，其余环境回退到全局 fetch。 */
    function versionFetcher() {
      if (typeof window !== 'undefined' && window !== null && typeof window.fetch === 'function') {
        return window.fetch.bind(window);
      }
      if (typeof fetch === 'function') return fetch.bind(globalThis);
      return null;
    }

    /**
     * 请求版本中心 JSON 路由。
     * @param suffix - `/list` 或 `/upgrade`。
     * @param options - `{ method, body }`。
     * @returns 解析后的响应体；HTTP 非 2xx 时抛出异常。
     */
    async function requestVersionJson(suffix, options) {
      const fetcher = versionFetcher();
      if (fetcher === null) throw new Error('fetch unavailable');
      const opts = isRecord(options) ? options : {};
      const method = typeof opts.method === 'string' ? opts.method : 'GET';
      const init = { method, credentials: 'same-origin', headers: { accept: 'application/json' } };
      if (opts.body !== undefined) {
        init.headers['content-type'] = 'application/json';
        init.body = JSON.stringify(opts.body);
      }
      const response = await fetcher(`${VERSION_API_BASE}${suffix}`, init);
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (!isRecord(response) || response.ok !== true) {
        const status = isRecord(response) && typeof response.status === 'number' ? response.status : 0;
        const detail = isRecord(payload) && typeof payload.message === 'string' && payload.message !== ''
          ? payload.message
          : `HTTP ${status}`;
        const failure = new Error(detail);
        failure.status = status;
        throw failure;
      }
      return payload;
    }

    /** 版本升级运行态：放在组件外，面板关闭重开时升级中状态与结果不丢失。 */
    const versionUpgradeState = { phase: 'idle', message: '', version: '' };
    /** 订阅升级运行态变化的回调集合（同一时刻最多挂载一个版本卡片）。 */
    const versionUpgradeListeners = new Set();

    /** 更新升级运行态并通知已挂载的版本卡片。 */
    function publishVersionUpgrade(phase, message, version) {
      versionUpgradeState.phase = phase;
      versionUpgradeState.message = message;
      versionUpgradeState.version = version;
      versionUpgradeListeners.forEach((listener) => {
        try {
          listener(phase, message, version);
        } catch {
          // 单个监听器异常不应打断升级流程。
        }
      });
    }

    /**
     * 面板底部的插件版本卡片：展示本插件版本，有新版本时可一键升级。
     * 检测与升级由 dsh-plugin-groups 的版本中心路由完成，路由不可用时降级提示。
     */
    function VersionCard(props) {
      const t = translateOf(props);
      const [state, setState] = React.useState({ phase: 'loading', item: null });
      const [reload, setReload] = React.useState(0);
      const [upgrade, setUpgrade] = React.useState(() => ({
        phase: versionUpgradeState.phase,
        message: versionUpgradeState.message,
      }));

      React.useEffect(() => {
        const listener = (phase, message, version) => {
          setUpgrade({ phase, message });
          if (phase !== 'done') return;
          // 成功升级后先把旧条目改为已是最新，刷新期间按钮既不可见也不会被重复点击。
          setState((previous) => {
            if (!isRecord(previous.item)) return previous;
            const nextItem = Object.assign({}, previous.item, { hasUpdate: false });
            if (version !== '') nextItem.local = version;
            return { phase: 'refreshing', item: nextItem };
          });
          setReload((value) => value + 1);
        };
        versionUpgradeListeners.add(listener);
        return () => {
          versionUpgradeListeners.delete(listener);
        };
      }, []);

      React.useEffect(() => {
        let alive = true;
        setState((previous) => ({
          phase: previous.item === null ? 'loading' : 'refreshing',
          item: previous.item,
        }));
        // 刷新失败保留上一份可用结果；只有首次探测失败才降级为未启用。
        const fallback = (previous) => (isRecord(previous.item)
          ? { phase: 'ready', item: previous.item }
          : { phase: 'missing', item: null });
        requestVersionJson('/list', { method: 'GET' })
          .then((data) => {
            if (!alive) return;
            if (!isRecord(data) || data.ok !== true) {
              setState(fallback);
              return;
            }
            const plugins = arrayOf(data, 'plugins');
            const found = plugins.find((plugin) => isRecord(plugin) && plugin.name === VERSION_PLUGIN_NAME);
            setState({ phase: 'ready', item: found === undefined ? null : found });
          })
          .catch(() => {
            // 路由不存在（404）或请求异常时首次降级为「版本中心未启用」。
            if (!alive) return;
            setState(fallback);
          });
        return () => {
          alive = false;
        };
      }, [reload]);

      /** 二次确认后调用版本中心升级本插件；完成后由监听器刷新版本列表。 */
      const doUpgrade = () => {
        if (versionUpgradeState.phase === 'upgrading' || state.phase === 'refreshing') return;
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && window.confirm(t('version.confirm')) !== true) {
          return;
        }
        publishVersionUpgrade('upgrading', '', '');
        requestVersionJson('/upgrade', { method: 'POST', body: { name: VERSION_PLUGIN_NAME } })
          .then((data) => {
            const ok = isRecord(data) && data.ok === true;
            const message = isRecord(data) && typeof data.message === 'string' ? data.message : '';
            const version = isRecord(data) && typeof data.version === 'string' ? data.version : '';
            publishVersionUpgrade(ok ? 'done' : 'failed', message, ok ? version : '');
          })
          .catch((error) => {
            publishVersionUpgrade('failed', messageOf(error), '');
          });
      };

      const upgrading = upgrade.phase === 'upgrading';
      const refreshing = state.phase === 'refreshing';
      const resultTone = upgrade.phase === 'failed' ? 'error' : 'ok';
      const resultText = upgrade.phase === 'done'
        ? t('version.done') + (upgrade.message !== '' ? ` · ${upgrade.message}` : '')
        : (upgrade.phase === 'failed'
          ? t('version.failed') + (upgrade.message !== '' ? ` · ${upgrade.message}` : '')
          : '');

      if (state.phase === 'missing') {
        return h('div', { className: 'ddt-version', 'data-ddt-version': 'missing' },
          h('span', { className: 'ddt-versionTitle' }, t('version.title')),
          h('span', { className: 'ddt-versionState' }, t('version.centerMissing')),
          resultText !== ''
            ? h('span', { className: 'ddt-versionMsg', 'data-tone': resultTone, role: resultTone === 'error' ? 'alert' : 'status' }, resultText)
            : null);
      }
      if (state.phase === 'loading') {
        return h('div', { className: 'ddt-version', 'data-ddt-version': 'loading' },
          h('span', { className: 'ddt-versionTitle' }, t('version.title')),
          h('span', { className: 'ddt-versionState' }, t('common.loading')));
      }

      const item = isRecord(state.item) ? state.item : null;
      const local = item !== null && typeof item.local === 'string' && item.local !== '' ? item.local : '—';
      const latest = item !== null && typeof item.latest === 'string' && item.latest !== '' ? item.latest : '—';
      const hasUpdate = item !== null && item.hasUpdate === true;
      const itemMessage = item !== null && typeof item.message === 'string' ? item.message : '';
      const failedCheck = item !== null && item.state === 'error';
      const checkDetail = failedCheck && itemMessage !== '' ? itemMessage : '';
      const noRelease = item === null || item.state === 'no-release' || latest === '—';
      const statusKind = failedCheck ? 'error' : (hasUpdate ? 'update' : (noRelease ? 'none' : 'ok'));
      const statusText = failedCheck
        ? t('version.checkFailed')
        : (hasUpdate ? t('version.hasUpdate') : (noRelease ? t('version.noRelease') : t('version.upToDate')));

      return h('div', { className: 'ddt-version', 'data-ddt-version': 'ready' },
        h('span', { className: 'ddt-versionTitle' }, t('version.title')),
        h('span', { className: 'ddt-versionKv' },
          t('version.local'), ' ', h('span', { className: 'ddt-versionValue' }, local)),
        h('span', { className: 'ddt-versionKv' },
          t('version.latest'), ' ', h('span', { className: 'ddt-versionValue' }, latest)),
        h('span', { className: 'ddt-versionState', 'data-state': statusKind }, statusText),
        checkDetail !== ''
          ? h('span', { className: 'ddt-versionMsg', 'data-tone': 'error', role: 'alert' }, checkDetail)
          : null,
        resultText !== ''
          ? h('span', { className: 'ddt-versionMsg', 'data-tone': resultTone, role: resultTone === 'error' ? 'alert' : 'status' }, resultText)
          : null,
        h('span', { className: 'ddt-versionSpacer' }),
        hasUpdate
          ? h('button', {
            type: 'button',
            className: 'ddt-versionBtn',
            disabled: upgrading || refreshing,
            'aria-busy': upgrading ? 'true' : undefined,
            onClick: doUpgrade,
          }, upgrading ? t('version.upgrading') : t('version.upgrade'))
          : null);
    }

    /**
     * Normalize one connection record coming from `GET /connections`.
     * @param raw - host payload.
     * @returns the render-ready connection.
     */
    function normalizeConnection(raw) {
      const source = raw !== null && typeof raw === 'object' ? raw : {};
      const type = DRIVER_TYPES.includes(source.type) ? source.type : 'mysql';
      const port = Number(source.port);
      return {
        id: typeof source.id === 'string' ? source.id : '',
        name: typeof source.name === 'string' && source.name !== '' ? source.name : (typeof source.id === 'string' ? source.id : ''),
        type,
        kind: KIND_BY_TYPE[type] ?? 'sql',
        host: typeof source.host === 'string' ? source.host : '',
        port: Number.isFinite(port) && port > 0 ? port : DEFAULT_PORTS[type],
        user: typeof source.user === 'string' ? source.user : '',
        database: typeof source.database === 'string' ? source.database : '',
        schema: typeof source.schema === 'string' ? source.schema : '',
        allowWrite: source.allowWrite === true,
        passwordConfigured: source.passwordConfigured === true,
        note: typeof source.note === 'string' ? source.note : '',
      };
    }

    /** Build the `host:port/database` address shown on one connection card. */
    function addressOf(connection) {
      const database = connection.database === '' ? '' : `/${connection.database}`;
      return `${connection.host}:${connection.port}${database}`;
    }

    /** Normalize one `StatementResult` from a `RunResult` payload. */
    function normalizeStatement(raw) {
      const source = raw !== null && typeof raw === 'object' ? raw : {};
      const columns = Array.isArray(source.columns)
        ? source.columns.filter((column) => column !== null && typeof column === 'object').map((column) => ({
          name: typeof column.name === 'string' ? column.name : '',
          type: typeof column.type === 'string' ? column.type : '',
        }))
        : [];
      const rows = Array.isArray(source.rows)
        ? source.rows.map((row) => (Array.isArray(row) ? row : [row]))
        : [];
      const affected = source.affectedRows === null || source.affectedRows === undefined ? null : Number(source.affectedRows);
      return {
        sql: typeof source.sql === 'string' ? source.sql : '',
        kind: STATEMENT_KINDS.includes(source.kind) ? source.kind : 'query',
        columns,
        rows,
        rowCount: Number.isFinite(Number(source.rowCount)) ? Number(source.rowCount) : rows.length,
        affectedRows: Number.isFinite(affected) ? affected : null,
        truncated: source.truncated === true,
        durationMs: Number(source.durationMs) || 0,
        message: typeof source.message === 'string' ? source.message : '',
      };
    }

    /**
     * Normalize one `RunResult` returned by `POST /execute`.
     * @param body - host payload.
     * @param connection - the connection the panel sent (fallback labels).
     * @returns the render-ready run result.
     */
    function normalizeRun(body, connection) {
      const source = body !== null && typeof body === 'object' ? body : {};
      const failureRaw = source.failure;
      const failure = failureRaw !== null && typeof failureRaw === 'object' && Number.isFinite(Number(failureRaw.index))
        ? {
          index: Number(failureRaw.index),
          message: typeof failureRaw.message === 'string' && failureRaw.message !== ''
            ? failureRaw.message
            : fallbackTranslate('result.error'),
        }
        : null;
      return {
        ok: source.ok === true,
        connectionName: typeof source.connectionName === 'string' && source.connectionName !== ''
          ? source.connectionName
          : connection.name,
        kind: source.kind === 'redis' ? 'redis' : 'sql',
        results: Array.isArray(source.results) ? source.results.map(normalizeStatement) : [],
        failure,
        durationMs: Number(source.durationMs) || 0,
        warnings: Array.isArray(source.warnings) ? source.warnings.filter((item) => typeof item === 'string') : [],
        error: typeof source.error === 'string' ? source.error : '',
      };
    }

    /**
     * Validate one connection draft before it is posted.
     * @param t - translator.
     * @param draft - form values as strings.
     * @returns the first Chinese validation message, or null when valid.
     */
    function validateDraft(t, draft) {
      if (draft.name.trim() === '') return t('form.error.name');
      if (draft.host.trim() === '') return t('form.error.host');
      const port = Number(draft.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) return t('form.error.port');
      return null;
    }

    /** Build the form draft for one existing connection. */
    function draftOf(connection) {
      return {
        id: connection.id,
        name: connection.name,
        type: connection.type,
        host: connection.host,
        port: String(connection.port),
        user: connection.user,
        database: connection.database,
        schema: connection.schema,
        allowWrite: connection.allowWrite,
        password: '',
        clearPassword: false,
      };
    }

    /** Build an empty draft for a new connection. */
    function emptyDraft(type) {
      const chosen = DRIVER_TYPES.includes(type) ? type : 'mysql';
      return {
        id: '',
        name: '',
        type: chosen,
        host: '127.0.0.1',
        port: String(DEFAULT_PORTS[chosen]),
        user: '',
        database: '',
        schema: '',
        allowWrite: false,
        password: '',
        clearPassword: false,
      };
    }
    // @AI-End v3LcD 20261022 DSH

    // @AI-Begin qB2jT 20261022 DSH
    /** Stylesheet rendered inside the panel; unmounting the panel removes it. */
    const CSS_TEXT = [
      '.ddb-page{box-sizing:border-box;width:100%;min-width:0;height:100%;min-height:0;display:flex;flex-direction:column;overflow:hidden;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.6}',
      '.ddb-scroll{flex:1;min-height:0;overflow:auto;scrollbar-gutter:stable}',
      '.ddb-content{max-width:1120px;margin:0 auto;padding:0 clamp(20px,3vw,40px) 48px}',
      '.ddb-heading{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:16px;padding-top:28px;margin-bottom:18px}',
      '.ddb-heading h1{margin:0;font-size:20px;font-weight:500;line-height:28px}',
      '.ddb-subtitle{margin:2px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px}',
      '.ddb-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
      '.ddb-button{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l1);border-radius:15px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1;cursor:pointer;white-space:nowrap}',
      '.ddb-button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}',
      '.ddb-button:disabled{color:var(--dsw-alias-label-secondary);cursor:default}',
      '.ddb-button:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.ddb-button--primary{border-color:transparent;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}',
      '.ddb-button--primary:hover:not(:disabled){filter:brightness(1.08);background:var(--dsw-alias-brand-primary)}',
      '.ddb-button--primary:disabled{opacity:.55;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}',
      '.ddb-button--warn{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}',
      '.ddb-button--danger{color:var(--dsw-alias-state-error-primary)}',
      '.ddb-button--sm{height:26px;padding:0 10px;border-radius:13px;font-size:12px}',
      '.ddb-notice{display:flex;align-items:flex-start;gap:8px;margin-bottom:14px;padding:9px 12px;border:.5px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);font-size:13px}',
      '.ddb-notice--ok{color:var(--dsw-alias-state-success-primary)}',
      '.ddb-notice--error{color:var(--dsw-alias-state-error-primary)}',
      '.ddb-section{margin-bottom:22px}',
      '.ddb-sectionHead{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:10px}',
      '.ddb-sectionTitle{margin:0;font-size:15px;font-weight:500;line-height:24px}',
      '.ddb-sectionHint{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;flex:1 1 260px}',
      '.ddb-count{color:var(--dsw-alias-label-secondary);font-size:12px;white-space:nowrap}',
      '.ddb-sectionToggle{display:inline-flex;align-items:center;gap:8px;padding:0;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;cursor:pointer}',
      '.ddb-sectionToggle:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.ddb-sectionToggle:hover .ddb-sectionTitle{color:var(--dsw-alias-brand-primary)}',
      // Connection cards and the editor form.
      '.ddb-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(288px,1fr));gap:12px}',
      '.ddb-card{box-sizing:border-box;display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:.5px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}',
      '.ddb-card:hover{background:var(--dsw-alias-bg-layer-2)}',
      '.ddb-card[data-ddb-active="true"]{border-color:var(--dsw-alias-brand-primary);box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary)}',
      '.ddb-cardHead{display:flex;align-items:center;gap:6px;min-width:0;width:100%}',
      '.ddb-cardCaretButton{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;flex:0 0 20px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.ddb-cardCaretButton:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.ddb-cardCaretButton:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.ddb-cardCaret{display:inline-flex;align-items:center;justify-content:center;width:12px;flex:0 0 12px;color:inherit;font-size:10px;line-height:1;transition:transform .15s ease}',
      '.ddb-cardCaretButton[aria-expanded="true"] .ddb-cardCaret,.ddb-sectionToggle[aria-expanded="true"] .ddb-cardCaret{transform:rotate(90deg)}',
      '.ddb-cardSelect{display:flex;align-items:center;gap:8px;flex:1 1 auto;min-width:0;padding:0;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}',
      '.ddb-cardSelect:hover .ddb-cardName{color:var(--dsw-alias-brand-primary)}',
      '.ddb-cardSelect:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.ddb-cardStatus{margin-left:auto}',
      '.ddb-cardBody{display:flex;flex-direction:column;gap:8px;padding-top:2px}',
      '.ddb-badge{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11.5px;font-weight:600;letter-spacing:.02em;white-space:nowrap}',
      '.ddb-badge[data-ddb-type="dm"]{color:var(--dsw-alias-brand-primary)}',
      '.ddb-badge[data-ddb-type="oracle"]{color:var(--dsw-alias-state-warn-primary)}',
      '.ddb-badge[data-ddb-type="mysql"]{color:var(--dsw-alias-state-success-primary)}',
      '.ddb-badge[data-ddb-type="postgres"]{color:var(--dsw-alias-brand-primary)}',
      '.ddb-badge[data-ddb-type="redis"]{color:var(--dsw-alias-state-error-primary)}',
      '.ddb-cardName{font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ddb-cardAddress{margin:0;color:var(--dsw-alias-label-secondary);font-size:12.5px;font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;overflow-wrap:anywhere}',
      '.ddb-chips{display:flex;flex-wrap:wrap;gap:6px}',
      '.ddb-chip{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11.5px;white-space:nowrap}',
      '.ddb-chip--ok{color:var(--dsw-alias-state-success-primary)}',
      '.ddb-chip--warn{color:var(--dsw-alias-state-warn-primary)}',
      '.ddb-chip--active{background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}',
      '.ddb-cardFoot{margin-top:auto;display:flex;flex-wrap:wrap;align-items:center;gap:6px}',
      '.ddb-cardTest{margin:0;font-size:12px;overflow-wrap:anywhere}',
      '.ddb-cardTest--ok{color:var(--dsw-alias-state-success-primary)}',
      '.ddb-cardTest--error{color:var(--dsw-alias-state-error-primary)}',
      '.ddb-form{box-sizing:border-box;margin-bottom:22px;padding:16px 18px;border:.5px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}',
      '.ddb-form--dialog{margin:0;padding:0;border:0;border-radius:0;background:transparent}',
      '.ddb-modalBackdrop{position:fixed;inset:0;z-index:80;display:flex;align-items:flex-start;justify-content:center;padding:44px 16px 24px;background:rgba(8,11,16,.5);overflow:auto;overscroll-behavior:contain}',
      '.ddb-modal{box-sizing:border-box;width:min(760px,100%);padding:16px 18px;border:.5px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 20px 56px rgba(0,0,0,.3)}',
      '.ddb-modalHead{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px}',
      '.ddb-modalTitle{margin:0;font-size:15px;font-weight:500;line-height:24px}',
      '.ddb-modalClose{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;flex:0 0 26px;padding:0;border:.5px solid var(--dsw-alias-border-l1);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:15px;line-height:1;cursor:pointer}',
      '.ddb-modalClose:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.ddb-modalClose:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.ddb-formHead{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:12px}',
      '.ddb-formTitle{margin:0;font-size:15px;font-weight:500;line-height:24px}',
      '.ddb-formGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(224px,1fr));gap:12px}',
      '.ddb-field{display:flex;flex-direction:column;gap:4px;min-width:0}',
      '.ddb-label{color:var(--dsw-alias-label-secondary);font-size:12px}',
      '.ddb-input{box-sizing:border-box;width:100%;height:30px;padding:0 9px;border:.5px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}',
      '.ddb-input:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.ddb-input--mono{font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace}',
      '.ddb-textarea{box-sizing:border-box;width:100%;min-height:120px;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.55;resize:vertical}',
      '.ddb-textarea--mono{font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace}',
      '.ddb-textarea:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.ddb-hint{margin:0;color:var(--dsw-alias-label-secondary);font-size:11.5px}',
      '.ddb-checkRow{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:12px}',
      '.ddb-checkLabel{display:inline-flex;align-items:center;gap:6px;font-size:13px;cursor:pointer}',
      '.ddb-formActions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px}',
      '.ddb-formError{margin:10px 0 0;color:var(--dsw-alias-state-error-primary);font-size:12.5px}',
      '.ddb-formNotice{margin:10px 0 0;font-size:12.5px}',
// @AI-Begin zG2h6 20261023 DSH
      '.ddb-modal--dump{width:min(720px,100%)}',
      '.ddb-modalHint{margin:4px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}',
      '.ddb-check{display:flex;align-items:center;gap:8px;margin-top:12px;font-size:12.5px;cursor:pointer}',
      '.ddb-check input{width:14px;height:14px;margin:0}',
      '.ddb-dumpJobs{display:flex;flex-direction:column;gap:10px}',
      '.ddb-dumpJob{box-sizing:border-box;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}',
      '.ddb-dumpJobHead{display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
      '.ddb-dumpJobName{min-width:0;max-width:40%;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ddb-dumpJobPath{margin:6px 0 0;color:var(--dsw-alias-label-secondary);font-size:11.5px;overflow-wrap:anywhere}',
      '.ddb-dumpLog{margin:8px 0 0;padding:8px 10px;max-height:150px;overflow:auto;border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:11.5px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}',
// @AI-End zG2h6 20261023 DSH
      // Workbench, result cards and the in-memory history.
      '.ddb-workbench{box-sizing:border-box;margin-bottom:22px;padding:16px 18px;border:.5px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}',
      '.ddb-controls{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;margin-bottom:10px}',
      '.ddb-controls .ddb-field{flex:1 1 220px}',
      '.ddb-controls .ddb-field--narrow{flex:0 0 132px}',
      '.ddb-runRow{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:10px}',
      '.ddb-runHint{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px}',
      '.ddb-results{display:flex;flex-direction:column;gap:12px}',
      '.ddb-resultsHead{display:flex;flex-wrap:wrap;align-items:baseline;gap:10px;color:var(--dsw-alias-label-secondary);font-size:12.5px}',
      '.ddb-result{box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}',
      '.ddb-resultHead{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:9px 14px;border-bottom:.5px solid var(--dsw-alias-border-l1);font-size:12.5px}',
      '.ddb-resultIndex{font-weight:600}',
      '.ddb-kind{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11.5px}',
      '.ddb-resultCount{font-variant-numeric:tabular-nums}',
      '.ddb-meta{color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}',
      '.ddb-tableWrap{max-height:420px;overflow:auto}',
      '.ddb-table{width:100%;border-collapse:collapse;font-size:12.5px;font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace}',
      '.ddb-table th{position:sticky;top:0;z-index:1;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-weight:400;text-align:left;padding:6px 12px;border-bottom:.5px solid var(--dsw-alias-border-l1);white-space:nowrap}',
      '.ddb-table td{padding:5px 12px;border-bottom:.5px solid var(--dsw-alias-border-l1);white-space:nowrap;max-width:320px;overflow:hidden;text-overflow:ellipsis}',
      '.ddb-table tbody tr:last-child td{border-bottom:0}',
      '.ddb-table tbody tr:hover td{background:var(--dsw-alias-bg-layer-2)}',
      '.ddb-null{color:var(--dsw-alias-label-secondary);font-style:italic}',
      '.ddb-failure{box-sizing:border-box;border:.5px solid var(--dsw-alias-state-error-primary);border-radius:12px;background:var(--dsw-alias-bg-layer-1);padding:12px 14px}',
      '.ddb-failureHead{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12.5px;color:var(--dsw-alias-state-error-primary);font-weight:600}',
      '.ddb-failureText{margin:6px 0 0;font-size:12.5px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;white-space:pre-wrap}',
      '.ddb-empty{margin:0;padding:18px 0;color:var(--dsw-alias-label-secondary);font-size:13px;text-align:center}',
      '.ddb-skeleton{height:72px;border-radius:10px;background:var(--dsw-alias-bg-layer-2)}',
      '.ddb-historyList{display:flex;flex-direction:column;gap:6px}',
      '.ddb-historyItem{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;width:100%;padding:7px 10px;border:.5px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;text-align:left;cursor:pointer}',
      '.ddb-historyItem:hover{background:var(--dsw-alias-bg-layer-2)}',
      '.ddb-historyItem:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.ddb-historySql{flex:1 1 240px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace}',
      '.ddb-historyMeta{color:var(--dsw-alias-label-secondary);font-size:11.5px;white-space:nowrap}',
      // Version footer at the bottom of the panel.
      '.ddt-version{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;width:100%;min-width:0;margin-top:24px;padding:12px 0 0;border-top:1px solid var(--dsw-alias-border-l1);font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.ddt-versionTitle{font-weight:600;color:var(--dsw-alias-label-primary);white-space:nowrap}',
      '.ddt-versionKv{display:inline-flex;align-items:baseline;gap:4px;color:var(--dsw-alias-label-secondary);font-size:12px;font-variant-numeric:tabular-nums}',
      '.ddt-versionValue{color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}',
      '.ddt-versionState{min-width:0;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}',
      '.ddt-versionState[data-state="update"]{color:var(--dsw-alias-brand-primary)}',
      '.ddt-versionState[data-state="error"]{color:var(--dsw-alias-state-error-primary)}',
      '.ddt-versionMsg{min-width:0;overflow-wrap:anywhere}',
      '.ddt-versionMsg[data-tone="ok"]{color:var(--dsw-alias-brand-primary)}',
      '.ddt-versionMsg[data-tone="error"]{color:var(--dsw-alias-state-error-primary)}',
      '.ddt-versionSpacer{flex:1 1 auto}',
      '.ddt-versionBtn{display:inline-flex;align-items:center;justify-content:center;height:26px;padding:0 10px;border:1px solid transparent;border-radius:13px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);font:inherit;font-size:12px;line-height:1;cursor:pointer;white-space:nowrap}',
      '.ddt-versionBtn:hover:not(:disabled){filter:brightness(1.08)}',
      '.ddt-versionBtn:disabled{opacity:.55;cursor:default}',
      '.ddt-versionBtn:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '@media (max-width:560px){.ddt-version{align-items:flex-start;gap:4px 10px}.ddt-versionTitle{flex:1 1 100%}.ddt-versionSpacer{display:none}.ddt-versionBtn{height:24px;padding:0 8px}}',
      '@media (max-height:520px){.ddt-version{margin-top:16px;padding-top:8px;gap:2px 8px;font-size:11px}.ddt-versionBtn{height:24px;padding:0 8px}}',
    ].join('\n');

    /**
     * Render the panel stylesheet as one React element so it unmounts with the page.
     * @returns a `<style>` element.
     */
    function PanelStyles() {
      return h('style', { 'data-dsh-plugin-css': NS }, CSS_TEXT);
    }
    // @AI-End qB2jT 20261022 DSH

    // @AI-Begin rC6kU 20261022 DSH
    /**
     * Fetch the connection list once per mount and again on demand.
     * @returns the current state plus a `load()` trigger.
     */
    function useConnections() {
      const [state, setState] = React.useState({ phase: 'loading', list: [], error: null });
      const abortRef = React.useRef(null);
      const load = React.useCallback(() => {
        if (abortRef.current !== null) abortRef.current.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setState((previous) => ({
          phase: previous.list.length === 0 ? 'loading' : 'refreshing',
          list: previous.list,
          error: null,
        }));
        requestJson(API.connections, { signal: controller.signal })
          .then((body) => {
            const list = Array.isArray(body.connections) ? body.connections.map(normalizeConnection) : [];
            if (abortRef.current === controller) setState({ phase: 'ready', list, error: null });
          })
          .catch((error) => {
            if (isAbort(error)) return;
            if (abortRef.current === controller) {
              setState((previous) => ({ phase: 'error', list: previous.list, error: messageOf(error) }));
            }
          });
      }, []);
      React.useEffect(() => {
        load();
        return () => {
          if (abortRef.current !== null) abortRef.current.abort();
        };
      }, [load]);
      return { state, load };
    }

    /**
     * Hold one transient JSON POST (save / delete / test) so an unmount can abort it.
     * @returns a ref holding the in-flight AbortController.
     */
    function useAbortRef() {
      const abortRef = React.useRef(null);
      React.useEffect(() => () => {
        if (abortRef.current !== null) abortRef.current.abort();
      }, []);
      return abortRef;
    }
    // @AI-End rC6kU 20261022 DSH

    // @AI-Begin sD9wV 20261022 DSH
    /**
     * Render one connection card: type badge, name, address, mode and password
     * chips, plus the test / edit / delete actions.
     * @param props - translate function, connection, selection and callbacks.
     * @returns the card.
     */
    function ConnectionCard({ t, connection, active, expanded, testState, onSelect, onToggle, onEdit, onDelete, onTest, onExport, onImport }) {
      const test = testState ?? null;
      const testText = test === null
        ? ''
        : test.phase === 'testing'
          ? t('common.testing')
          : test.message;
      const modeLabel = connection.allowWrite ? t('connections.writable') : t('connections.readonly');
      const caret = h('span', { className: 'ddb-cardCaret', 'aria-hidden': true },
        h('svg', { width: 10, height: 10, viewBox: '0 0 10 10' },
          h('path', {
            d: 'M3 1.5 6.5 5 3 8.5',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.4,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          })));
      return h('article', {
        className: 'ddb-card',
        'data-ddb-connection': connection.id,
        'data-ddb-active': active ? 'true' : 'false',
        'data-ddb-expanded': expanded ? 'true' : 'false',
      },
      h('div', { className: 'ddb-cardHead' },
        h('button', {
          type: 'button',
          className: 'ddb-cardCaretButton',
          'data-ddb-action': 'toggle',
          'aria-expanded': expanded ? 'true' : 'false',
          'aria-label': expanded ? t('common.collapse') : t('common.expand'),
          title: expanded ? t('common.collapse') : t('common.expand'),
          onClick: () => onToggle(connection.id),
        }, caret),
        h('button', {
          type: 'button',
          className: 'ddb-cardSelect',
          'data-ddb-action': 'select',
          title: t('connections.activate'),
          onClick: () => onSelect(connection.id),
        },
        h('span', { className: 'ddb-badge', 'data-ddb-type': connection.type }, t(`driver.${connection.type}`)),
        h('span', { className: 'ddb-cardName', title: connection.name }, connection.name),
        h('span', {
          className: `ddb-chip ddb-cardStatus${connection.allowWrite ? ' ddb-chip--warn' : ''}`,
          'data-ddb-write': connection.allowWrite ? 'true' : 'false',
          title: modeLabel,
        }, modeLabel))),
      expanded
        ? h('div', { className: 'ddb-cardBody', 'data-ddb-expanded-body': 'true' },
          h('p', { className: 'ddb-cardAddress', title: addressOf(connection) }, addressOf(connection)),
          h('div', { className: 'ddb-chips' },
            h('span', { className: 'ddb-chip' },
              connection.passwordConfigured ? t('connections.hasPassword') : t('connections.noPassword')),
            connection.schema !== '' ? h('span', { className: 'ddb-chip' }, connection.schema) : null),
          testText !== ''
            ? h('p', {
              className: `ddb-cardTest${test.phase === 'testing' ? '' : test.ok ? ' ddb-cardTest--ok' : ' ddb-cardTest--error'}`,
              'data-ddb-test': test.phase,
            }, testText)
            : null,
          h('div', { className: 'ddb-cardFoot' },
            h('button', {
              type: 'button',
              className: 'ddb-button ddb-button--sm',
              'data-ddb-action': 'test',
              disabled: test !== null && test.phase === 'testing',
              onClick: () => onTest(connection),
            }, test !== null && test.phase === 'testing' ? t('common.testing') : t('common.test')),
            h('button', {
              type: 'button',
              className: 'ddb-button ddb-button--sm',
              'data-ddb-action': 'edit',
              onClick: () => onEdit(connection),
            }, t('common.edit')),
// @AI-Begin xE1f7 20261023 DSH
            connection.type === 'dm'
              ? h('button', {
                type: 'button',
                className: 'ddb-button ddb-button--sm',
                'data-ddb-action': 'export',
                title: t('dump.export'),
                onClick: () => onExport(connection),
              }, t('dump.export'))
              : null,
            connection.type === 'dm'
              ? h('button', {
                type: 'button',
                className: 'ddb-button ddb-button--sm',
                'data-ddb-action': 'import',
                title: connection.allowWrite ? t('dump.import') : t('dump.writeRequired'),
                disabled: connection.allowWrite !== true,
                onClick: () => onImport(connection),
              }, t('dump.import'))
// @AI-End xE1f7 20261023 DSH
              : null,
            h('button', {
              type: 'button',
              className: 'ddb-button ddb-button--sm ddb-button--danger',
              'data-ddb-action': 'delete',
              onClick: () => onDelete(connection),
            }, t('common.delete'))))
        : null);
    }

    /**
     * Render the create/edit form for one connection.
     * @param props - initial draft, password flag, busy flags, callbacks and messages.
     * @returns the form element.
     */
    function ConnectionForm({ t, initial, passwordConfigured, saving, testing, error, testMessage, onSave, onCancel, onTest }) {
      const [draft, setDraft] = React.useState(() => ({ ...initial }));
      const [localError, setLocalError] = React.useState(null);
      React.useEffect(() => {
        setDraft({ ...initial });
        setLocalError(null);
      }, [initial]);
      const patch = (changes) => setDraft((previous) => ({ ...previous, ...changes }));
      const onTypeChange = (type) => {
        patch({ type, port: String(DEFAULT_PORTS[type] ?? draft.port) });
      };
      const submit = () => {
        const message = validateDraft(t, draft);
        if (message !== null) {
          setLocalError(message);
          return;
        }
        setLocalError(null);
        const connection = {
          name: draft.name.trim(),
          type: draft.type,
          host: draft.host.trim(),
          port: Number(draft.port),
          user: draft.user.trim(),
          database: draft.database.trim(),
          schema: draft.schema.trim(),
          allowWrite: draft.allowWrite === true,
        };
        if (draft.id !== '') connection.id = draft.id;
        const password = draft.password;
        const payload = { connection };
        if (password !== '') payload.password = password;
        if (draft.clearPassword === true) payload.clearPassword = true;
        onSave(payload);
      };
      const shownError = localError ?? error;
      const databaseHint = t(`form.databaseHint.${draft.type}`);
      const passwordPlaceholder = passwordConfigured ? t('form.passwordSaved') : t('form.passwordPlaceholder');
      const dialogTitle = initial.id === '' ? t('form.title.new') : t('form.title.edit', { name: initial.name });
      React.useEffect(() => {
        const onKeyDown = (event) => {
          if (event.key === 'Escape' && !saving) {
            event.stopPropagation();
            onCancel();
          }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
      }, [onCancel, saving]);
      return h('div', {
        className: 'ddb-modalBackdrop',
        'data-ddb-modal': 'connection',
        onMouseDown: (event) => {
          if (event.target === event.currentTarget && !saving) onCancel();
        },
      },
      h('div', { className: 'ddb-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': dialogTitle },
        h('form', {
          className: 'ddb-form ddb-form--dialog',
          'data-ddb-form': 'connection',
          onSubmit: (event) => {
            event.preventDefault();
            submit();
          },
        },
        h('div', { className: 'ddb-modalHead' },
          h('h2', { className: 'ddb-modalTitle' }, dialogTitle),
          h('button', {
            type: 'button',
            className: 'ddb-modalClose',
            'data-ddb-action': 'form-close',
            title: t('common.close'),
            'aria-label': t('common.close'),
            onClick: () => onCancel(),
          }, '×')),
        h('div', { className: 'ddb-formGrid' },
          h('label', { className: 'ddb-field' },
            h('span', { className: 'ddb-label' }, t('form.type')),
            h('select', {
              className: 'ddb-input',
              value: draft.type,
              'data-ddb-field': 'type',
              onChange: (event) => onTypeChange(event.target.value),
            }, DRIVER_TYPES.map((type) => h('option', { key: type, value: type }, t(`driver.${type}`))))),
          h('label', { className: 'ddb-field' },
            h('span', { className: 'ddb-label' }, t('form.name')),
            h('input', {
              className: 'ddb-input',
              type: 'text',
              autoFocus: true,
              value: draft.name,
              placeholder: t('form.namePlaceholder'),
              'data-ddb-field': 'name',
              onChange: (event) => patch({ name: event.target.value }),
            })),
          h('label', { className: 'ddb-field' },
            h('span', { className: 'ddb-label' }, t('form.host')),
            h('input', {
              className: 'ddb-input ddb-input--mono',
              type: 'text',
              value: draft.host,
              placeholder: '127.0.0.1',
              'data-ddb-field': 'host',
              onChange: (event) => patch({ host: event.target.value }),
            })),
          h('label', { className: 'ddb-field' },
            h('span', { className: 'ddb-label' }, t('form.port')),
            h('input', {
              className: 'ddb-input ddb-input--mono',
              type: 'number',
              min: 1,
              max: 65535,
              value: draft.port,
              'data-ddb-field': 'port',
              onChange: (event) => patch({ port: event.target.value }),
            })),
          h('label', { className: 'ddb-field' },
            h('span', { className: 'ddb-label' }, t('form.user')),
            h('input', {
              className: 'ddb-input',
              type: 'text',
              value: draft.user,
              placeholder: t('form.userPlaceholder'),
              'data-ddb-field': 'user',
              onChange: (event) => patch({ user: event.target.value }),
            })),
          h('label', { className: 'ddb-field' },
            h('span', { className: 'ddb-label' }, t('form.password')),
            h('input', {
              className: 'ddb-input',
              type: 'password',
              value: draft.password,
              placeholder: passwordPlaceholder,
              autoComplete: 'new-password',
              'data-ddb-field': 'password',
              onChange: (event) => patch({ password: event.target.value }),
            })),
          h('label', { className: 'ddb-field' },
            h('span', { className: 'ddb-label' }, t('form.database')),
            h('input', {
              className: 'ddb-input ddb-input--mono',
              type: 'text',
              value: draft.database,
              placeholder: databaseHint,
              'data-ddb-field': 'database',
              onChange: (event) => patch({ database: event.target.value }),
            }),
            h('span', { className: 'ddb-hint' }, databaseHint)),
          h('label', { className: 'ddb-field' },
            h('span', { className: 'ddb-label' }, t('form.schema')),
            h('input', {
              className: 'ddb-input ddb-input--mono',
              type: 'text',
              value: draft.schema,
              'data-ddb-field': 'schema',
              onChange: (event) => patch({ schema: event.target.value }),
            }),
            h('span', { className: 'ddb-hint' }, t('form.schemaHint')))),
        h('div', { className: 'ddb-checkRow' },
          h('label', { className: 'ddb-checkLabel' },
            h('input', {
              type: 'checkbox',
              checked: draft.allowWrite === true,
              'data-ddb-field': 'allowWrite',
              onChange: (event) => patch({ allowWrite: event.target.checked }),
            }),
            t('form.allowWrite')),
          passwordConfigured
            ? h('label', { className: 'ddb-checkLabel' },
              h('input', {
                type: 'checkbox',
                checked: draft.clearPassword === true,
                'data-ddb-field': 'clearPassword',
                onChange: (event) => patch({ clearPassword: event.target.checked }),
              }),
              t('form.passwordClear'))
            : null),
        h('p', { className: 'ddb-hint' }, t('form.allowWriteHint')),
        shownError !== null && shownError !== ''
          ? h('p', { className: 'ddb-formError', 'data-ddb-form-error': 'true' }, shownError)
          : null,
        testMessage !== null && testMessage !== ''
          ? h('p', { className: 'ddb-formNotice', 'data-ddb-form-test': 'true' }, testMessage)
          : null,
        h('div', { className: 'ddb-formActions' },
          h('button', {
            type: 'button',
            className: 'ddb-button',
            'data-ddb-action': 'form-test',
            disabled: saving || testing || initial.id === '',
            title: initial.id === '' ? t('form.testFirstSave') : t('common.test'),
            onClick: () => onTest(),
          }, testing ? t('common.testing') : t('common.test')),
          h('button', {
            type: 'submit',
            className: 'ddb-button ddb-button--primary',
            'data-ddb-action': 'form-save',
            disabled: saving,
          }, saving ? t('common.saving') : t('common.save')),
          h('button', {
            type: 'button',
            className: 'ddb-button',
            'data-ddb-action': 'form-cancel',
            disabled: saving,
            onClick: () => onCancel(),
          }, t('common.cancel'))))));
    }
    // @AI-End sD9wV 20261022 DSH

    // @AI-Begin uG7yX 20261022 DSH
    /**
     * Render the status row and table of one successful statement.
     * @param props - translate function, 1-based index and normalized statement.
     * @returns the result card.
     */
    function StatementCard({ t, index, result }) {
      const rows = result.rows;
      const columns = result.columns;
      const hasAffected = result.affectedRows !== null && result.kind !== 'query' && result.kind !== 'command';
      const countText = hasAffected
        ? t('result.affected', { count: formatCount(result.affectedRows) })
        : t('result.rows', { count: formatCount(result.rowCount) });
      return h('article', {
        className: 'ddb-result',
        'data-ddb-result': 'ok',
        'data-ddb-statement': String(index),
      },
      h('header', { className: 'ddb-resultHead', 'data-ddb-status': 'ok' },
        h('span', { className: 'ddb-resultIndex' }, t('result.card', { index })),
        h('span', { className: 'ddb-kind' }, t(`result.kind.${result.kind}`)),
        h('span', { className: 'ddb-resultCount' }, countText),
        h('span', { className: 'ddb-meta' }, t('result.duration', { duration: formatDuration(result.durationMs) })),
        columns.length > 0 ? h('span', { className: 'ddb-meta' }, t('result.columns', { count: formatCount(columns.length) })) : null,
        result.truncated ? h('span', { className: 'ddb-chip ddb-chip--warn' }, t('result.truncated', { count: formatCount(rows.length) })) : null),
      columns.length === 0
        ? h('p', { className: 'ddb-empty' }, t('result.noColumns'))
        : h('div', { className: 'ddb-tableWrap' },
          h('table', { className: 'ddb-table' },
            h('thead', null, h('tr', null, columns.map((column, columnIndex) => h('th', {
              key: `${columnIndex}-${column.name}`,
              scope: 'col',
              title: column.type === '' ? column.name : `${column.name} · ${column.type}`,
            }, column.name)))),
            h('tbody', null, rows.map((row, rowIndex) => h('tr', { key: rowIndex },
              columns.map((column, columnIndex) => {
                const text = cellText(row[columnIndex]);
                return h('td', { key: `${rowIndex}-${columnIndex}`, title: text ?? undefined },
                  text === null ? h('span', { className: 'ddb-null' }, t('result.nullValue')) : text);
              })))))));
    }

    /**
     * Render one failed-statement card with the Host's Chinese message.
     * @param props - translate function and the failure record.
     * @returns the error card.
     */
    function FailureCard({ t, failure }) {
      return h('article', {
        className: 'ddb-failure',
        'data-ddb-result': 'error',
        'role': 'alert',
      },
      h('div', { className: 'ddb-failureHead', 'data-ddb-status': 'error' },
        h('span', null, t('result.error')),
        h('span', null, t('result.errorAtIndex', { index: failure.index + 1 }))),
      h('p', { className: 'ddb-failureText' }, failure.message));
    }

    /**
     * Render the in-memory run history; clicking one item restores its statement.
     * @param props - translate function, history items and the restore callback.
     * @returns the history section.
     */
    function HistoryList({ t, items, onRestore }) {
      const [open, setOpen] = React.useState(false);
      const caret = h('span', { className: 'ddb-cardCaret', 'aria-hidden': true },
        h('svg', { width: 10, height: 10, viewBox: '0 0 10 10' },
          h('path', {
            d: 'M3 1.5 6.5 5 3 8.5',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.4,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          })));
      return h('section', { className: 'ddb-section', 'data-ddb-history-open': open ? 'true' : 'false' },
        h('div', { className: 'ddb-sectionHead' },
          h('button', {
            type: 'button',
            className: 'ddb-sectionToggle',
            'data-ddb-action': 'history-toggle',
            'aria-expanded': open ? 'true' : 'false',
            title: open ? t('common.collapse') : t('common.expand'),
            onClick: () => setOpen(!open),
          },
          caret,
          h('span', { className: 'ddb-sectionTitle' }, t('history.title')),
          h('span', { className: 'ddb-chip' }, t('history.count', { count: formatCount(items.length) }))),
          h('p', { className: 'ddb-sectionHint' }, t('history.hint', { limit: HISTORY_LIMIT }))),
        open
          ? items.length === 0
            ? h('p', { className: 'ddb-empty' }, t('history.empty'))
            : h('div', { className: 'ddb-historyList', 'data-ddb-history-list': 'true' }, items.map((item) => h('button', {
              type: 'button',
              className: 'ddb-historyItem',
              key: item.key,
              'data-ddb-action': 'history',
              'data-ddb-history-ok': item.ok ? 'true' : 'false',
              title: item.sql,
              onClick: () => onRestore(item),
            },
            h('span', { className: 'ddb-historyMeta' }, t('history.item', { time: formatClock(item.at), connection: item.connectionName })),
            h('span', { className: 'ddb-historySql' }, item.summary),
            h('span', { className: 'ddb-chip' }, item.ok ? t('history.ok') : t('history.fail')))))
          : null);
    }
    // @AI-End uG7yX 20261022 DSH

    // @AI-Begin xD3kR 20261023 DSH
    /**
     * Render the export/import dialog of one Dameng connection.
     * @param props - mode, connection, tool status, defaults and callbacks.
     * @returns the modal element.
     */
    function DumpModal({ t, mode, connection, tools, defaultDir, busy, error, onSubmit, onCancel }) {
      const isImport = mode === 'import';
      const [draft, setDraft] = React.useState(() => ({
        // @AI-Begin wQ3nT 20261023 DSH
        // Default to a schema-level dump and prefill the connection's configured
        // schema, so the common case needs no typing at all.
        mode: 'schema',
        schemas: typeof connection.schema === 'string' ? connection.schema : '',
        // @AI-End wQ3nT 20261023 DSH
        tables: '',
        directory: defaultDir,
        file: '',
        tableAction: 'skip',
        confirm: false,
      }));
      const [localError, setLocalError] = React.useState(null);
      const patch = (changes) => setDraft((previous) => ({ ...previous, ...changes }));
      React.useEffect(() => {
        const onKeyDown = (event) => {
          if (event.key === 'Escape' && !busy) {
            event.stopPropagation();
            onCancel();
          }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
      }, [busy, onCancel]);
      const submit = () => {
        if (draft.mode === 'schema' && draft.schemas.trim() === '') {
          setLocalError(t('dump.schemas') + '：' + t('dump.schemasPlaceholder'));
          return;
        }
        if (draft.mode === 'table' && draft.tables.trim() === '') {
          setLocalError(t('dump.tables') + '：' + t('dump.tablesPlaceholder'));
          return;
        }
        if (isImport && draft.confirm !== true) {
          setLocalError(t('dump.confirmRequired'));
          return;
        }
        setLocalError(null);
        onSubmit({
          mode: draft.mode,
          schemas: draft.mode === 'schema' ? draft.schemas.trim() : '',
          tables: draft.mode === 'table' ? draft.tables.trim() : '',
          directory: draft.directory.trim(),
          file: draft.file.trim(),
          tableExistsAction: draft.tableAction,
          confirm: draft.confirm === true,
        });
      };
      const toolsReady = tools === null || tools.ready === true;
      const title = isImport ? t('dump.title.import', { name: connection.name }) : t('dump.title.export', { name: connection.name });
      const modeOptions = isImport
        ? [['all', t('dump.mode.all')], ['schema', t('dump.mode.schema')], ['table', t('dump.mode.table')]]
        : [['full', t('dump.mode.full')], ['schema', t('dump.mode.schema')], ['table', t('dump.mode.table')]];
      const field = (name, label, control, hint) => h('div', { className: 'ddb-field' },
        h('label', { className: 'ddb-label', htmlFor: 'ddb-dump-' + name }, label),
        control,
        hint === undefined || hint === null ? null : h('p', { className: 'ddb-hint' }, hint));
      return h('div', {
        className: 'ddb-modalBackdrop',
        'data-ddb-modal': 'dump',
        onMouseDown: (event) => {
          if (event.target === event.currentTarget && !busy) onCancel();
        },
      },
      h('div', { className: 'ddb-modal ddb-modal--dump', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div', { className: 'ddb-modalHead' },
          h('div', null,
            h('h2', { className: 'ddb-modalTitle' }, title),
            h('p', { className: 'ddb-modalHint' }, t('dump.hint'))),
          h('button', {
            type: 'button',
            className: 'ddb-modalClose',
            'data-ddb-action': 'dump-close',
            title: t('common.close'),
            disabled: busy,
            onClick: onCancel,
          }, '×')),
        h('form', {
          className: 'ddb-form ddb-form--dialog',
          'data-ddb-form': 'dump',
          onSubmit: (event) => {
            event.preventDefault();
            submit();
          },
        },
        toolsReady
          ? (tools === null ? null : h('p', { className: 'ddb-hint', 'data-ddb-dump-tools': 'ready' }, t('dump.tools.ready', { binDir: tools.binDir ?? '' })))
          : h('div', { className: 'ddb-notice ddb-notice--error', 'data-ddb-dump-tools': 'missing' },
            h('span', null, t('dump.tools.missing', { missing: tools.missing.join('、') })),
            h('span', { className: 'ddb-meta' }, t('dump.tools.searched', { dirs: (tools.searched ?? []).slice(0, 6).join('；') }))),
        h('div', { className: 'ddb-formGrid' },
          field('directory', t('dump.directory'), h('input', {
            id: 'ddb-dump-directory',
            className: 'ddb-input',
            value: draft.directory,
            'data-ddb-field': 'directory',
            onChange: (event) => patch({ directory: event.target.value }),
          }), t('dump.directoryHint')),
          field('file', t('dump.file'), h('input', {
            id: 'ddb-dump-file',
            className: 'ddb-input',
            value: draft.file,
            placeholder: isImport ? 'db.dmp' : t('dump.filePlaceholder'),
            'data-ddb-field': 'file',
            onChange: (event) => patch({ file: event.target.value }),
          }), isImport ? t('dump.importFileHint') : null)),
        h('div', { className: 'ddb-formGrid' },
          field('mode', t('dump.mode'), h('select', {
            id: 'ddb-dump-mode',
            className: 'ddb-input',
            value: draft.mode,
            'data-ddb-field': 'mode',
            onChange: (event) => patch({ mode: event.target.value }),
          }, modeOptions.map(([value, label]) => h('option', { key: value, value }, label))), null),
          draft.mode === 'schema'
            ? field('schemas', t('dump.schemas'), h('input', {
              id: 'ddb-dump-schemas',
              className: 'ddb-input',
              value: draft.schemas,
              placeholder: t('dump.schemasPlaceholder'),
              'data-ddb-field': 'schemas',
              onChange: (event) => patch({ schemas: event.target.value }),
            }), null)
            : draft.mode === 'table'
              ? field('tables', t('dump.tables'), h('input', {
                id: 'ddb-dump-tables',
                className: 'ddb-input',
                value: draft.tables,
                placeholder: t('dump.tablesPlaceholder'),
                'data-ddb-field': 'tables',
                onChange: (event) => patch({ tables: event.target.value }),
              }), null)
              : null),
        isImport
          ? h('div', { className: 'ddb-formGrid' },
            field('tableAction', t('dump.tableAction'), h('select', {
              id: 'ddb-dump-tableAction',
              className: 'ddb-input',
              value: draft.tableAction,
              'data-ddb-field': 'tableAction',
              onChange: (event) => patch({ tableAction: event.target.value }),
            }, ['skip', 'append', 'truncate', 'replace'].map((value) => {
              const actionKey = 'dump.tableAction.' + value;
              return h('option', { key: value, value }, t(actionKey));
            })), null))
          : null,
        isImport
          ? h('label', { className: 'ddb-check' },
            h('input', {
              type: 'checkbox',
              checked: draft.confirm === true,
              'data-ddb-field': 'confirm',
              onChange: (event) => patch({ confirm: event.target.checked }),
            }),
            h('span', null, t('dump.confirm')))
          : null,
        (localError ?? error) === null
          ? null
          : h('p', { className: 'ddb-formError', 'data-ddb-form-error': 'true' }, localError ?? error),
        h('div', { className: 'ddb-formActions' },
          h('button', {
            type: 'button',
            className: 'ddb-button',
            'data-ddb-action': 'dump-cancel',
            disabled: busy,
            onClick: onCancel,
          }, t('common.cancel')),
          h('button', {
            type: 'submit',
            className: 'ddb-button ddb-button--primary',
            'data-ddb-action': 'dump-start',
            disabled: busy || !toolsReady,
          }, busy ? t('dump.starting') : t('dump.start'))))));
    }

    /**
     * Render the collapsed list of Dameng dmp jobs.
     * @param props - jobs and the cancel callback.
     * @returns the section element.
     */
    function DumpJobs({ t, jobs, onCancelJob }) {
      const [open, setOpen] = React.useState(false);
      const running = jobs.filter((job) => job.state === 'running').length;
      const stateKey = (state) => 'dump.state.' + state;
      return h('section', { className: 'ddb-section', 'data-ddb-dump-jobs': open ? 'open' : 'closed' },
        h('div', { className: 'ddb-sectionHead' },
          h('button', {
            type: 'button',
            className: 'ddb-sectionToggle',
            'data-ddb-action': 'dump-jobs-toggle',
            'aria-expanded': open ? 'true' : 'false',
            title: open ? t('common.collapse') : t('common.expand'),
            onClick: () => setOpen((previous) => !previous),
          },
          h('span', { className: 'ddb-cardCaret', 'aria-hidden': true },
            h('svg', { width: 10, height: 10, viewBox: '0 0 10 10' },
              h('path', {
                d: 'M3 1.5 6.5 5 3 8.5',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.4,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              }))),
          h('span', { className: 'ddb-sectionTitle' }, t('dump.pageTitle')),
          h('span', { className: 'ddb-chip' }, formatCount(jobs.length))),
          running > 0 ? h('span', { className: 'ddb-chip ddb-chip--warn' }, t('dump.state.running') + ' ' + formatCount(running)) : null,
          h('p', { className: 'ddb-sectionHint' }, t('dump.pageHint'))),
        open
          ? (jobs.length === 0
            ? h('p', { className: 'ddb-empty' }, t('dump.jobs.empty'))
            : h('div', { className: 'ddb-dumpJobs' }, jobs.map((job) => h('article', {
              key: job.id,
              className: 'ddb-dumpJob',
              'data-ddb-job': job.id,
              'data-ddb-job-state': job.state,
            },
            h('div', { className: 'ddb-dumpJobHead' },
              h('span', { className: 'ddb-chip' }, job.kind === 'import' ? t('dump.import') : t('dump.export')),
              h('span', { className: 'ddb-dumpJobName', title: job.connectionName }, job.connectionName),
              h('span', { className: `ddb-chip${job.state === 'failed' ? ' ddb-chip--warn' : ''}` }, t(stateKey(job.state))),              h('span', { className: 'ddb-meta' }, formatDuration(job.durationMs ?? 0)),
              job.exitCode === null || job.exitCode === undefined ? null : h('span', { className: 'ddb-meta' }, t('dump.exit', { code: job.exitCode })),
              job.state === 'running'
                ? h('button', {
                  type: 'button',
                  className: 'ddb-button ddb-button--sm ddb-button--danger',
                  'data-ddb-action': 'dump-cancel-job',
                  onClick: () => onCancelJob(job),
                }, t('dump.cancel'))
                : null),
            h('p', { className: 'ddb-dumpJobPath', title: job.filePath }, t('dump.filePath', { path: job.filePath })),
            job.error === '' || job.error === undefined || job.error === null
              ? null
              : h('p', { className: 'ddb-cardTest ddb-cardTest--error' }, job.error),
            h('pre', { className: 'ddb-dumpLog', 'data-ddb-job-log': job.id }, job.log === '' ? t('dump.log') + '…' : job.log)))))
          : null);
    }
    // @AI-End xD3kR 20261023 DSH

    // @AI-Begin tF3xW 20261022 DSH
    /**
     * Render the SQL / Redis workbench: connection picker, row limit, statement
     * editor, and the run / write-run buttons.
     * @param props - translate function and the workbench state/handlers.
     * @returns the workbench section.
     */
    function SqlWorkbench({ t, connections, selected, sqlText, maxRowsText, running, runError, onChangeConnection, onChangeSql, onChangeMaxRows, onRun }) {
      const isRedis = selected !== null && selected.kind === 'redis';
      const placeholder = isRedis ? t('sql.placeholder.redis') : t('sql.placeholder.sql');
      const runDisabled = running || selected === null || sqlText.trim() === '';
      return h('section', { className: 'ddb-workbench', 'aria-label': t('sql.title') },
        h('div', { className: 'ddb-sectionHead' },
          h('h2', { className: 'ddb-sectionTitle' }, t('sql.title')),
          h('p', { className: 'ddb-sectionHint' }, isRedis ? t('sql.redisHint') : t('sql.shortcut'))),
        h('div', { className: 'ddb-controls' },
          h('label', { className: 'ddb-field' },
            h('span', { className: 'ddb-label' }, t('sql.connection')),
            h('select', {
              className: 'ddb-input',
              value: selected === null ? '' : selected.id,
              'data-ddb-field': 'connection',
              onChange: (event) => onChangeConnection(event.target.value),
            },
            h('option', { value: '' }, t('sql.selectConnection')),
            connections.map((connection) => h('option', { key: connection.id, value: connection.id },
              `${connection.name} · ${t(`driver.${connection.type}`)}`)))),
          h('label', { className: 'ddb-field ddb-field--narrow' },
            h('span', { className: 'ddb-label' }, t('sql.maxRows')),
            h('input', {
              className: 'ddb-input ddb-input--mono',
              type: 'number',
              min: 1,
              max: 5000,
              value: maxRowsText,
              'data-ddb-field': 'maxRows',
              onChange: (event) => onChangeMaxRows(event.target.value),
            }),
            h('span', { className: 'ddb-hint' }, t('sql.maxRowsHint')))),
        h('textarea', {
          className: 'ddb-textarea ddb-textarea--mono',
          value: sqlText,
          placeholder,
          spellCheck: false,
          'aria-label': isRedis ? t('sql.redisHint') : t('sql.placeholder.sql'),
          'data-ddb-field': 'sql',
          onChange: (event) => onChangeSql(event.target.value),
          onKeyDown: (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              onRun('read');
            }
          },
        }),
        h('div', { className: 'ddb-runRow' },
          h('button', {
            type: 'button',
            className: 'ddb-button ddb-button--primary',
            'data-ddb-action': 'run',
            disabled: runDisabled,
            onClick: () => onRun('read'),
          }, running ? t('sql.running') : t('sql.run')),
          selected !== null && selected.allowWrite
            ? h('button', {
              type: 'button',
              className: 'ddb-button ddb-button--warn',
              'data-ddb-action': 'run-write',
              disabled: runDisabled,
              onClick: () => onRun('write'),
            }, t('sql.writeRun'))
            : null,
          h('p', { className: 'ddb-runHint' },
            selected === null
              ? t('sql.noConnection')
              : selected.allowWrite ? t('sql.writableHint') : t('sql.readonlyHint')),
          selected !== null && selected.allowWrite ? h('span', { className: 'ddb-chip ddb-chip--warn' }, t('connections.writable')) : null),
        runError !== null && runError !== ''
          ? h('p', { className: 'ddb-formError', 'data-ddb-run-error': 'true' }, runError)
          : null);
    }
    // @AI-End tF3xW 20261022 DSH

    // @AI-Begin wK8aZ 20261022 DSH
    /**
     * Render the whole database panel: connection list, editor, workbench, results
     * and the in-memory run history.
     * @param props - slot props; `t` comes from the registration's `locale`.
     * @returns the panel page.
     */
    function DatabasePage(props) {
      const t = translateOf(props);
      const connectionsHook = useConnections();
      const postAbortRef = useAbortRef();
      const [notice, setNotice] = React.useState(null);
      const [editing, setEditing] = React.useState(null);
      const [saving, setSaving] = React.useState(false);
      const [formError, setFormError] = React.useState(null);
      const [formTestMessage, setFormTestMessage] = React.useState(null);
      const [formTesting, setFormTesting] = React.useState(false);
      const [cardTests, setCardTests] = React.useState({});
      const [selectedId, setSelectedId] = React.useState('');
      const [sqlText, setSqlText] = React.useState('');
      const [maxRowsText, setMaxRowsText] = React.useState('200');
      const [running, setRunning] = React.useState(false);
      const [runError, setRunError] = React.useState(null);
      const [runState, setRunState] = React.useState(null);
      const [history, setHistory] = React.useState([]);
      const [expandedIds, setExpandedIds] = React.useState({});
// @AI-Begin aH5j8 20261023 DSH
      const [dump, setDump] = React.useState({ tools: null, dumpDir: '', jobs: [] });
      const [dumpForm, setDumpForm] = React.useState(null);
      const [dumpBusy, setDumpBusy] = React.useState(false);
      const [dumpError, setDumpError] = React.useState(null);
      const refreshDump = () => requestJson(API.dmDumpStatus)
        .then((body) => setDump({
          tools: body.tools ?? null,
          dumpDir: typeof body.dumpDir === 'string' ? body.dumpDir : '',
          jobs: Array.isArray(body.jobs) ? body.jobs : [],
        }))
        .catch(() => {});
      React.useEffect(() => {
        refreshDump();
      }, []);
      const runningDumps = dump.jobs.filter((job) => job.state === 'running').length;
      React.useEffect(() => {
        if (runningDumps === 0 && dumpForm === null) return undefined;
        const timer = window.setInterval(refreshDump, 2500);
        return () => window.clearInterval(timer);
      }, [runningDumps, dumpForm]);
// @AI-End aH5j8 20261023 DSH

      const connections = connectionsHook.state.list;
      const selected = connections.find((connection) => connection.id === selectedId) ?? null;

      React.useEffect(() => {
        if (connections.length === 0) {
          if (selectedId !== '') setSelectedId('');
          return;
        }
        if (!connections.some((connection) => connection.id === selectedId)) setSelectedId(connections[0].id);
      }, [connections, selectedId]);

      const withAbort = (work) => {
        if (postAbortRef.current !== null) postAbortRef.current.abort();
        const controller = new AbortController();
        postAbortRef.current = controller;
        return work(controller.signal);
      };

      const saveConnection = (payload) => {
        setSaving(true);
        setFormError(null);
        withAbort((signal) => requestJson(API.save, { method: 'POST', body: payload, signal })
          .then((body) => {
            setEditing(null);
            setFormTestMessage(null);
            const saved = normalizeConnection(body.connection ?? {});
            setNotice({ kind: 'ok', text: t('form.saved', { name: saved.name }) });
            connectionsHook.load();
            if (saved.id !== '') setSelectedId(saved.id);
          })
          .catch((error) => {
            if (isAbort(error)) return;
            setFormError(t('form.error.save', { error: messageOf(error) }));
          })
          .finally(() => setSaving(false)));
      };

      const deleteConnection = (connection) => {
        if (typeof window.confirm === 'function'
          && !window.confirm(t('connections.deleteConfirm', { name: connection.name }))) return;
        setNotice(null);
        withAbort((signal) => requestJson(API.remove, { method: 'POST', body: { id: connection.id }, signal })
          .then(() => {
            setNotice({ kind: 'ok', text: t('connections.deleted', { name: connection.name }) });
            if (editing !== null && editing.id === connection.id) setEditing(null);
            connectionsHook.load();
          })
          .catch((error) => {
            if (isAbort(error)) return;
            setNotice({ kind: 'error', text: t('connections.deleteFailed', { error: messageOf(error) }) });
          }));
      };

      const testMessageOf = (body) => {
        const latency = Number(body.latencyMs);
        const latencyText = Number.isFinite(latency) && latency >= 0 ? formatCount(latency) : '0';
        if (body.ok === true) {
          const version = typeof body.serverVersion === 'string' ? body.serverVersion.trim() : '';
          return {
            ok: true,
            message: version === ''
              ? t('connections.testOkNoVersion', { latency: latencyText })
              : t('connections.testOk', { version, latency: latencyText }),
          };
        }
        const message = typeof body.message === 'string' && body.message !== '' ? body.message : t('result.error');
        return { ok: false, message: t('connections.testFail', { error: message }) };
      };

      const testConnection = (connection, signal) => requestJson(API.test, {
        method: 'POST',
        body: { id: connection.id },
        signal,
        allowFailure: true,
      }).then((body) => testMessageOf(body));

      const testCard = (connection) => {
        setCardTests((previous) => ({ ...previous, [connection.id]: { phase: 'testing' } }));
        withAbort((signal) => testConnection(connection, signal)
          .then((result) => setCardTests((previous) => ({
            ...previous,
            [connection.id]: { phase: 'done', ok: result.ok, message: result.message },
          })))
          .catch((error) => {
            if (isAbort(error)) return;
            setCardTests((previous) => ({
              ...previous,
              [connection.id]: { phase: 'done', ok: false, message: t('connections.testFail', { error: messageOf(error) }) },
            }));
          }));
      };

      const testFormConnection = () => {
        if (editing === null || editing.id === '') return;
        setFormTesting(true);
        setFormTestMessage(null);
        withAbort((signal) => testConnection({ id: editing.id, name: editing.name }, signal)
          .then((result) => setFormTestMessage(result.message))
          .catch((error) => {
            if (isAbort(error)) return;
            setFormTestMessage(t('connections.testFail', { error: messageOf(error) }));
          })
          .finally(() => setFormTesting(false)));
      };

      const pushHistory = (entry) => {
        setHistory((previous) => [entry, ...previous].slice(0, HISTORY_LIMIT));
      };

      const runScript = (mode) => {
        setRunError(null);
        if (selected === null) {
          setRunError(t('sql.noConnection'));
          return;
        }
        const sql = sqlText.trim();
        if (sql === '') {
          setRunError(t('sql.empty'));
          return;
        }
        const maxRows = Number(maxRowsText);
        if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > 5000) {
          setRunError(t('sql.invalidMaxRows'));
          return;
        }
        const write = mode === 'write' && selected.allowWrite;
        if (write && typeof window.confirm === 'function'
          && !window.confirm(t('sql.writeConfirm', { name: selected.name }))) return;
        setRunning(true);
        withAbort((signal) => requestJson(API.execute, {
          method: 'POST',
          body: { connectionId: selected.id, sql, maxRows, allowWrite: write },
          signal,
          allowFailure: true,
        })
          .then((body) => {
            const normalized = normalizeRun(body, selected);
            setRunState(normalized);
            pushHistory({
              key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              at: Date.now(),
              connectionName: normalized.connectionName,
              connectionId: selected.id,
              sql,
              summary: firstLineOf(sql),
              ok: normalized.failure === null && normalized.results.length > 0,
            });
          })
          .catch((error) => {
            if (isAbort(error)) return;
            setRunError(t('sql.failed', { error: messageOf(error) }));
          })
          .finally(() => setRunning(false)));
      };

      const openEditor = (connection) => {
        setFormError(null);
        setFormTestMessage(null);
        setEditing(connection === null ? emptyDraft('mysql') : draftOf(connection));
      };

      const toggleCard = (id) => {
        setExpandedIds((previous) => ({ ...previous, [id]: previous[id] !== true }));
      };

// @AI-Begin bJ8k2 20261023 DSH
      const openDump = (mode, connection) => {
        setDumpError(null);
        setDumpForm({ mode, connection });
        refreshDump();
      };

      const submitDump = (payload) => {
        if (dumpForm === null) return;
        const connection = dumpForm.connection;
        setDumpBusy(true);
        setDumpError(null);
        const url = dumpForm.mode === 'import' ? API.dmDumpImport : API.dmDumpExport;
        requestJson(url, { method: 'POST', body: { ...payload, connectionId: connection.id } })
          .then(() => {
            setDumpForm(null);
            setNotice({ kind: 'ok', text: t('dump.started', { name: connection.name }) });
            refreshDump();
          })
          .catch((error) => setDumpError(t('dump.error', { error: messageOf(error) })))
          .finally(() => setDumpBusy(false));
      };

      const cancelDumpJob = (job) => {
        requestJson(API.dmDumpCancel, { method: 'POST', body: { id: job.id } })
          .then(() => refreshDump())
          .catch((error) => setNotice({ kind: 'error', text: t('dump.cancelFailed', { error: messageOf(error) }) }));
      };
// @AI-End bJ8k2 20261023 DSH

      const restoreHistory = (item) => {
        setSqlText(item.sql);
        if (typeof item.connectionId === 'string' && item.connectionId !== '') setSelectedId(item.connectionId);
      };

      const refreshButton = h('button', {
        type: 'button',
        className: 'ddb-button',
        'data-ddb-action': 'refresh',
        onClick: () => {
          setNotice(null);
          connectionsHook.load();
        },
        disabled: connectionsHook.state.phase === 'loading' || connectionsHook.state.phase === 'refreshing',
      }, connectionsHook.state.phase === 'loading' || connectionsHook.state.phase === 'refreshing'
        ? t('common.refreshing')
        : t('common.refresh'));

      const header = h('header', { className: 'ddb-heading' },
        h('div', null,
          h('h1', null, t('panel.title')),
          h('p', { className: 'ddb-subtitle' }, t('panel.subtitle'))),
        h('div', { className: 'ddb-actions' },
          h('span', { className: 'ddb-count' }, t('meta.connectionCount', { count: formatCount(connections.length) })),
          refreshButton));

      const noticeNode = notice === null
        ? null
        : h('div', {
          className: `ddb-notice ddb-notice--${notice.kind === 'error' ? 'error' : 'ok'}`,
          'data-ddb-notice': notice.kind,
          role: 'status',
        }, h('span', null, notice.text));

      const errorBanner = connectionsHook.state.phase === 'error'
        ? h('div', { className: 'ddb-notice ddb-notice--error', 'data-ddb-connections-error': 'true' },
          h('span', null, t('connections.error', { error: connectionsHook.state.error ?? '' })),
          h('button', { type: 'button', className: 'ddb-button ddb-button--sm', onClick: () => connectionsHook.load() },
            t('common.retry')))
        : null;

      const listBody = connectionsHook.state.phase === 'loading' && connections.length === 0
        ? h('div', null, h('p', { className: 'ddb-empty' }, t('connections.loading')), h('div', { className: 'ddb-skeleton' }))
        : connectionsHook.state.phase === 'error' && connections.length === 0
          ? null
          : connections.length === 0
            ? h('div', null,
              h('p', { className: 'ddb-empty' }, t('connections.empty')),
              h('p', { className: 'ddb-hint', style: { textAlign: 'center' } }, t('connections.emptyHint')))
            : h('div', { className: 'ddb-cards' }, connections.map((connection) => h(ConnectionCard, {
            key: connection.id,
            t,
            connection,
            active: connection.id === selectedId,
            expanded: expandedIds[connection.id] === true,
            testState: cardTests[connection.id] ?? null,
            onSelect: setSelectedId,
            onToggle: toggleCard,
            onEdit: openEditor,
            onDelete: deleteConnection,
            onTest: testCard,
// @AI-Begin cK1l5 20261023 DSH
            onExport: (connection) => openDump('export', connection),
            onImport: (connection) => openDump('import', connection),
// @AI-End cK1l5 20261023 DSH
          })));

      const connectionsSection = h('section', { className: 'ddb-section', 'aria-label': t('connections.title') },
        h('div', { className: 'ddb-sectionHead' },
          h('h2', { className: 'ddb-sectionTitle' }, t('connections.title')),
          h('p', { className: 'ddb-sectionHint' }, t('connections.hint')),
          h('button', {
            type: 'button',
            className: 'ddb-button ddb-button--sm',
            'data-ddb-action': 'add',
            onClick: () => openEditor(null),
          }, t('connections.add'))),
        listBody);

      const editorNode = editing === null
        ? null
        : h(ConnectionForm, {
          t,
          initial: editing,
          passwordConfigured: connections.find((connection) => connection.id === editing.id)?.passwordConfigured === true,
          saving,
          testing: formTesting,
          error: formError,
          testMessage: formTestMessage,
          onSave: saveConnection,
          onCancel: () => {
            setEditing(null);
            setFormError(null);
            setFormTestMessage(null);
          },
          onTest: testFormConnection,
        });

      const workbench = h(SqlWorkbench, {
        t,
        connections,
        selected,
        sqlText,
        maxRowsText,
        running,
        runError,
        onChangeConnection: setSelectedId,
        onChangeSql: setSqlText,
        onChangeMaxRows: setMaxRowsText,
        onRun: runScript,
      });

      const resultsBody = runState === null
        ? h('p', { className: 'ddb-empty' }, t('result.empty'))
        : h('div', { className: 'ddb-results', 'data-ddb-results': 'true' },
          h('div', { className: 'ddb-resultsHead' },
            h('span', null, t('result.summary', {
              count: formatCount(runState.results.length + (runState.failure === null ? 0 : 1)),
              duration: formatDuration(runState.durationMs),
            })),
            h('span', { className: 'ddb-meta' }, runState.connectionName),
            runState.failure !== null
              ? h('span', { className: 'ddb-chip ddb-chip--warn' },
                t('result.failedSummary', { index: runState.failure.index + 1 }))
              : null,
            ...runState.warnings.map((warning, warningIndex) => h('span', {
              className: 'ddb-chip ddb-chip--warn',
              key: `warning-${warningIndex}`,
              title: warning,
            }, warning))),
          runState.results.map((result, index) => h(StatementCard, { key: `statement-${index}`, t, index: index + 1, result })),
          runState.failure === null ? null : h(FailureCard, { t, failure: runState.failure }));

      const resultsSection = h('section', { className: 'ddb-section', 'aria-label': t('result.title') },
        h('div', { className: 'ddb-sectionHead' },
          h('h2', { className: 'ddb-sectionTitle' }, t('result.title'))),
        resultsBody);

// @AI-Begin dL4m7 20261023 DSH
      const dumpJobsSection = dump.jobs.length === 0 && dumpForm === null
        ? null
        : h(DumpJobs, { t, jobs: dump.jobs, onCancelJob: cancelDumpJob });

      const dumpNode = dumpForm === null
        ? null
        : h(DumpModal, {
          t,
          mode: dumpForm.mode,
          connection: dumpForm.connection,
          tools: dump.tools,
          defaultDir: dump.dumpDir,
          busy: dumpBusy,
          error: dumpError,
          onSubmit: submitDump,
          onCancel: () => {
            if (dumpBusy) return;
            setDumpForm(null);
            setDumpError(null);
          },
        });
// @AI-End dL4m7 20261023 DSH

      const content = h('div', { className: 'ddb-content' },
        header,
        noticeNode,
        errorBanner,
        connectionsSection,
// @AI-Begin fN6q8 20261023 DSH
        dumpJobsSection,
// @AI-End fN6q8 20261023 DSH
        workbench,
        resultsSection,
        h(HistoryList, { t, items: history, onRestore: restoreHistory }),
        h(VersionCard, { t }));

      return h('section', { className: 'ddb-page', 'aria-label': t('panel.title'), 'data-dsh-panel': PANEL_ID },
        h(PanelStyles),
        h('div', { className: 'ddb-scroll' }, content),
        editorNode,
// @AI-Begin gP9r1 20261023 DSH
        dumpNode,
// @AI-End gP9r1 20261023 DSH
        );
    }
    // @AI-End wK8aZ 20261022 DSH

    // @AI-Begin vH4zY 20261022 DSH
    /**
     * Decorative database glyph for the sidebar row; the sidebar owns the label.
     * @param props - the sidebar's requested icon edge and selection flag.
     * @returns an inline SVG.
     */
    function DatabaseIcon({ size }) {
      const edge = typeof size === 'number' && Number.isFinite(size) ? size : 18;
      return h('svg', {
        width: edge,
        height: edge,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.3,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('ellipse', { cx: 8, cy: 4.2, rx: 5.1, ry: 2.1 }),
        h('path', { d: 'M2.9 4.2v3.6c0 1.2 2.3 2.1 5.1 2.1s5.1-.9 5.1-2.1V4.2' }),
        h('path', { d: 'M2.9 7.8v3.6c0 1.2 2.3 2.1 5.1 2.1s5.1-.9 5.1-2.1V7.8' }));
    }
    // @AI-End vH4zY 20261022 DSH

    // @AI-Begin w8Qn4 20261022 DSH
    /**
     * Mount the plugin surfaces: the client dictionary pair, the `main` panel, and
     * its global sidebar entry (`order: 35`). The shell pairs the two by the id.
     * @param ctx - Client root context.
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'database-tools: dictionaries');
      boundTranslate = ctx.locale.bind(NS);
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, DatabasePage));
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: PANEL_ORDER,
        locale: NS,
        label: () => boundTranslate('panel.label'),
      }, DatabaseIcon));
    }

    return { inject: ['slots', 'locale'], apply };
    // @AI-End w8Qn4 20261022 DSH
  },
});
