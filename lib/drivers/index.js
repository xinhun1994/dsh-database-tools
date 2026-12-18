/**
 * Driver registry for `dsh-database-tools`.
 *
 * Each database lives in its own module so a missing optional driver only breaks
 * that one database: `loadDriver` imports lazily, caches the module, and turns a
 * failed import into a `DRIVER_UNAVAILABLE` error with an install hint.
 *
 * `registerDriver` exists for tests and for future embedders: it replaces the
 * loaded module for one type without touching the filesystem.
 */

// @AI-Begin iW6lF 20261022 DSH
/** Database types this plugin understands, in panel display order. */
export const DRIVER_TYPES = ['dm', 'oracle', 'mysql', 'postgres', 'redis'];

/** Default TCP port per database type. */
export const DRIVER_PORTS = { dm: 5236, oracle: 1521, mysql: 3306, postgres: 5432, redis: 6379 };

/** Chinese display label per database type. */
export const DRIVER_LABELS = {
  dm: '达梦',
  oracle: 'Oracle',
  mysql: 'MySQL',
  postgres: 'PostgreSQL',
  redis: 'Redis',
};

/** npm package that backs each type; `null` means the driver ships in this bundle. */
const DRIVER_PACKAGES = {
  dm: 'dmdb',
  oracle: 'oracledb',
  mysql: 'mysql2',
  postgres: 'pg',
  redis: null,
};

/** Module path per type, resolved relative to this file. */
const DRIVER_MODULES = {
  dm: './dm.js',
  oracle: './oracle.js',
  mysql: './mysql.js',
  postgres: './postgres.js',
  redis: './redis.js',
};

/** Type aliases accepted from configs, panels, and tool arguments. */
const TYPE_ALIASES = new Map([
  ['dm', 'dm'],
  ['dameng', 'dm'],
  ['达梦', 'dm'],
  ['oracle', 'oracle'],
  ['ora', 'oracle'],
  ['mysql', 'mysql'],
  ['mariadb', 'mysql'],
  ['postgres', 'postgres'],
  ['postgresql', 'postgres'],
  ['pg', 'postgres'],
  ['plsql', 'postgres'],
  ['redis', 'redis'],
]);
// @AI-End iW6lF 20261022 DSH

// @AI-Begin jX7mG 20261022 DSH
/**
 * Error raised when a driver package is missing or a type is unknown.
 * @property code - always `DRIVER_UNAVAILABLE` for missing packages.
 */
export class DriverUnavailableError extends Error {
  /**
   * @param message - Chinese explanation with the next step.
   * @param code - stable code, `DRIVER_UNAVAILABLE` by default.
   */
  constructor(message, code = 'DRIVER_UNAVAILABLE') {
    super(message);
    this.name = 'DriverUnavailableError';
    this.code = code;
  }
}

/**
 * Normalize one database type from config or user input.
 * @param value - raw type text such as `PostgreSQL` or `plsql`.
 * @returns the canonical type, or `null` for unknown input.
 */
export function normalizeType(value) {
  if (typeof value !== 'string') return null;
  const key = value.trim().toLowerCase();
  return TYPE_ALIASES.get(key) ?? null;
}

/**
 * Chinese label for one type, falling back to the raw value.
 * @param type - canonical or raw type.
 * @returns the display label.
 */
export function driverLabel(type) {
  const normalized = normalizeType(type);
  return normalized === null ? String(type) : DRIVER_LABELS[normalized];
}
// @AI-End jX7mG 20261022 DSH

// @AI-Begin kY8nH 20261022 DSH
/** Loaded driver modules, keyed by canonical type. */
const loadedModules = new Map();

/** Test / embedder overrides that win over the bundled modules. */
const overrideModules = new Map();

/**
 * Install one driver module for a type, replacing the bundled module.
 * Used by tests and by embedders that ship their own connection plumbing.
 * @param type - database type (alias allowed).
 * @param module - module with `connect(connection, secret, options)`.
 * @returns a disposer that restores the bundled module.
 */
export function registerDriver(type, module) {
  const canonical = normalizeType(type);
  if (canonical === null) throw new DriverUnavailableError('不支持的数据库类型：' + String(type), 'UNKNOWN_TYPE');
  if (module === null || typeof module !== 'object' || typeof module.connect !== 'function') {
    throw new DriverUnavailableError('注册的驱动缺少 connect() 方法：' + canonical, 'INVALID_DRIVER');
  }
  overrideModules.set(canonical, module);
  return () => {
    if (overrideModules.get(canonical) === module) overrideModules.delete(canonical);
  };
}

/**
 * Remove one override installed by {@link registerDriver}.
 * @param type - database type.
 */
export function unregisterDriver(type) {
  const canonical = normalizeType(type);
  if (canonical !== null) overrideModules.delete(canonical);
}

/**
 * Report whether one type can be used right now without importing the module.
 * @param type - database type.
 * @returns `bundled` (ships here), `ready` (module loadable), `missing`, or `unknown`.
 */
export function driverPresence(type) {
  const canonical = normalizeType(type);
  if (canonical === null) return 'unknown';
  if (overrideModules.has(canonical) || loadedModules.has(canonical)) return 'ready';
  const packageName = DRIVER_PACKAGES[canonical];
  if (packageName === null) return 'bundled';
  try {
    import.meta.resolve(packageName);
    return 'ready';
  } catch {
    return 'missing';
  }
}

/**
 * Load one driver module lazily.
 * @param type - database type (alias allowed).
 * @returns the driver module.
 * @throws DriverUnavailableError when the type is unknown or its package is missing.
 */
export async function loadDriver(type) {
  const canonical = normalizeType(type);
  if (canonical === null) {
    throw new DriverUnavailableError(
      '不支持的数据库类型：' + String(type) + '。当前支持：' + DRIVER_TYPES.map((entry) => DRIVER_LABELS[entry] + '(' + entry + ')').join('、') + '。',
      'UNKNOWN_TYPE',
    );
  }
  const override = overrideModules.get(canonical);
  if (override !== undefined) return override;
  const cached = loadedModules.get(canonical);
  if (cached !== undefined) return cached;
  const modulePath = DRIVER_MODULES[canonical];
  try {
    const loaded = await import(new URL(modulePath, import.meta.url).href);
    loadedModules.set(canonical, loaded);
    return loaded;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const packageName = DRIVER_PACKAGES[canonical];
    throw new DriverUnavailableError(
      '加载 ' + DRIVER_LABELS[canonical] + ' 驱动失败：' + detail
        + (packageName === null ? '' : '。请在插件目录执行 npm install 安装 ' + packageName + ' 后重试。'),
      'DRIVER_UNAVAILABLE',
    );
  }
}
// @AI-End kY8nH 20261022 DSH

// @AI-Begin lZ9pJ 20261022 DSH
/**
 * Whether one value looks like a usable driver session.
 * @param session - candidate returned by a driver module.
 * @returns true when `execute` and `close` are callable.
 */
function isSession(session) {
  return session !== null && typeof session === 'object'
    && typeof session.execute === 'function'
    && typeof session.close === 'function';
}

/**
 * Open one driver session for a stored connection.
 *
 * The returned session owns a live socket and must be closed by the caller; a
 * driver that throws here leaves nothing behind.
 * @param connection - stored connection record (no password).
 * @param secret - resolved password, `''` when none is configured.
 * @param options - plugin options forwarded to the driver (`maxRows`, `timeoutMs`).
 * @returns the driver session.
 * @throws DriverUnavailableError when the driver cannot be loaded or refuses the connection.
 */
export async function createSession(connection, secret, options = {}) {
  const driver = await loadDriver(connection === null || connection === undefined ? '' : connection.type);
  let session;
  try {
    session = await driver.connect(connection, typeof secret === 'string' ? secret : '', options);
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'DRIVER_UNAVAILABLE') throw error;
    const detail = (error instanceof Error ? error.message : String(error)).replace(/[。.;；\s]+$/, '');
    const hint = detail.includes('请检查') ? '' : '。请检查主机、端口、账号密码与数据库名，并确认数据库允许本机访问。';
    throw new DriverUnavailableError(
      '连接「' + (connection.name ?? connection.id ?? '') + '」失败：' + detail + hint,
      'CONNECT_FAILED',
    );
  }
  if (!isSession(session)) {
    throw new DriverUnavailableError('驱动没有返回可用的连接对象（缺少 execute/close）。', 'INVALID_DRIVER');
  }
  return session;
}

/**
 * Snapshot used by the health route: every type with its presence and kind.
 * @returns `{ dm: { type, label, presence, kind }, … }`.
 */
export function describeDrivers() {
  const result = {};
  for (const type of DRIVER_TYPES) {
    const loaded = overrideModules.get(type) ?? loadedModules.get(type);
    result[type] = {
      type,
      label: DRIVER_LABELS[type],
      kind: loaded !== undefined && typeof loaded.kind === 'string' ? loaded.kind : (type === 'redis' ? 'redis' : 'sql'),
      presence: driverPresence(type),
    };
  }
  return result;
}
// @AI-End lZ9pJ 20261022 DSH
