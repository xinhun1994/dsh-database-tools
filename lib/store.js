// @AI-Begin hT4q9 20261022 DSH
/**
 * Connection-list persistence for the dsh-database-tools bundle.
 *
 * The list is a JSON file (`connections.json`) that never contains a password:
 * secrets are stored through the Host `credentials` service under a name derived
 * from the connection id (`passwordRefFor`). Writes are atomic (tmp + rename),
 * the file is chmod 600 on POSIX, and a corrupt file is backed up as
 * `.corrupt-<ts>.json` before the store starts from an empty list.
 *
 * @module dsh-database-tools/lib/store
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
// @AI-End hT4q9 20261022 DSH

// @AI-Begin pZ6m2 20261022 DSH
/** On-disk list format version written by this store. */
export const STORE_VERSION = 1;

/** Connection id shape: `db-` plus eight lowercase hex digits. */
const ID_PATTERN = /^db-[0-9a-f]{8}$/;

/** Credential names must be valid POSIX shell variable names. */
const CREDENTIAL_REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Ports used when neither the record nor the driver registry supplies one. */
const FALLBACK_PORTS = { dm: 5236, oracle: 1521, mysql: 3306, postgres: 5432, redis: 6379 };

/** Driver types accepted when no registry list was passed in. */
const FALLBACK_TYPES = ['dm', 'oracle', 'mysql', 'postgres', 'redis'];

/** Driver labels used when no registry labels were passed in. */
const FALLBACK_LABELS = { dm: '达梦', oracle: 'Oracle', mysql: 'MySQL', postgres: 'PostgreSQL', redis: 'Redis' };

/** Largest accepted connection name length. */
const MAX_NAME_LENGTH = 64;

/** Largest accepted host / database / schema / user length. */
const MAX_FIELD_LENGTH = 256;
// @AI-End pZ6m2 20261022 DSH

// @AI-Begin rB8n5 20261022 DSH
/**
 * Validation or persistence failure carrying an HTTP-friendly status so the
 * routes can answer 400/404/500 without re-classifying the message.
 */
export class StoreError extends Error {
  /**
   * @param message - Chinese, actionable error message.
   * @param code - stable machine-readable code.
   * @param status - suggested HTTP status code.
   */
  constructor(message, code = 'INVALID_CONNECTION', status = 400) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
    this.status = status;
  }
}
// @AI-End rB8n5 20261022 DSH

// @AI-Begin kY3w7 20261022 DSH
/**
 * Resolve the default list location: `<DSH_HOME>/dsh-database-tools/connections.json`
 * with `DSH_HOME` falling back to `~/.dsh`.
 * @returns the absolute default file path.
 */
export function defaultConnectionsFile() {
  const configured = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : '';
  const home = configured === '' ? path.join(os.homedir(), '.dsh') : configured;
  return path.join(home, 'dsh-database-tools', 'connections.json');
}

/**
 * Resolve the effective list location from plugin config.
 * @param configured - `connectionsFile` config value, possibly empty.
 * @returns the absolute file path.
 */
export function resolveConnectionsFile(configured) {
  const value = typeof configured === 'string' ? configured.trim() : '';
  if (value === '') return defaultConnectionsFile();
  return path.resolve(value);
}
// @AI-End kY3w7 20261022 DSH

// @AI-Begin vD9s4 20261022 DSH
/**
 * Derive the credential name of one connection: `DSH_DB_<ID>_PASSWORD` where the
 * id keeps only letters and digits, uppercased. `db-1a2b3c4d` becomes
 * `DSH_DB_1A2B3C4D_PASSWORD`.
 * @param id - connection id.
 * @returns the credential name, or an empty string when nothing is left to use.
 */
export function passwordRefFor(id) {
  const raw = String(id ?? '').trim().toLowerCase();
  // The `db-` prefix is the id namespace, not part of the credential stem:
  // `db-1a2b3c4d` must become `DSH_DB_1A2B3C4D_PASSWORD`.
  const stem = raw.startsWith('db-') || raw.startsWith('db_') ? raw.slice(3) : raw;
  const cleaned = stem.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (cleaned === '') return '';
  const ref = 'DSH_DB_' + cleaned + '_PASSWORD';
  return CREDENTIAL_REF_PATTERN.test(ref) ? ref : '';
}

/**
 * Whether one string is a legal credential name.
 * @param value - candidate credential name.
 * @returns true when the name is a POSIX shell variable name.
 */
export function isCredentialRef(value) {
  return typeof value === 'string' && CREDENTIAL_REF_PATTERN.test(value);
}
// @AI-End vD9s4 20261022 DSH

// @AI-Begin nF2j8 20261022 DSH
/**
 * Normalize the many shapes `credentials.resolve` may return.
 * @param resolved - value returned by the credential service.
 * @returns the secret presence flag, its value, and the source label.
 */
function resolvedSecret(resolved) {
  if (resolved === undefined || resolved === null) return { present: false, value: '', source: 'none' };
  if (typeof resolved === 'string') return { present: true, value: resolved, source: 'stored' };
  if (typeof resolved !== 'object') return { present: false, value: '', source: 'none' };
  let value = '';
  if (typeof resolved.value === 'string') value = resolved.value;
  else if (typeof resolved.secret === 'string') value = resolved.secret;
  else if (typeof resolved.password === 'string') value = resolved.password;
  const source = typeof resolved.source === 'string' && resolved.source !== '' ? resolved.source : 'stored';
  return { present: true, value, source };
}

/**
 * Whether one object is a plain JSON object (not an array or null).
 * @param value - candidate value.
 * @returns true for plain objects.
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Turn an unknown error into a Chinese message.
 * @param error - thrown value.
 * @returns the readable message.
 */
function messageOf(error) {
  if (error instanceof Error && typeof error.message === 'string' && error.message !== '') return error.message;
  return String(error);
}
// @AI-End nF2j8 20261022 DSH

// @AI-Begin xG7c3 20261022 DSH
/**
 * Validate one store instance's resolved options.
 * @param options - factory options.
 * @returns the normalized options.
 */
function normalizeOptions(options) {
  const source = isPlainObject(options) ? options : {};
  const types = Array.isArray(source.types) && source.types.length > 0 ? source.types.slice() : FALLBACK_TYPES.slice();
  const ports = isPlainObject(source.ports) ? { ...FALLBACK_PORTS, ...source.ports } : { ...FALLBACK_PORTS };
  const labels = isPlainObject(source.labels) ? { ...FALLBACK_LABELS, ...source.labels } : { ...FALLBACK_LABELS };
  return {
    file: resolveConnectionsFile(source.file),
    credentials: isPlainObject(source.credentials) || typeof source.credentials === 'object' ? source.credentials ?? null : null,
    types,
    ports,
    labels,
    defaultAllowWrite: source.defaultAllowWrite === true,
    logger: isPlainObject(source.logger) ? source.logger : null,
  };
}

/**
 * Read one bounded string field from user input.
 * @param value - raw value.
 * @param label - Chinese field label used in the error message.
 * @param options - `required` and `max` bounds.
 * @returns the trimmed string.
 */
function textField(value, label, options = {}) {
  const max = typeof options.max === 'number' ? options.max : MAX_FIELD_LENGTH;
  if (value === undefined || value === null) {
    if (options.required === true) throw new StoreError('请填写' + label);
    return '';
  }
  if (typeof value !== 'string') {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    throw new StoreError(label + '必须是字符串');
  }
  const trimmed = value.trim();
  if (options.required === true && trimmed === '') throw new StoreError('请填写' + label);
  if (trimmed.length > max) throw new StoreError(label + '太长（最多 ' + max + ' 个字符）');
  return trimmed;
}
// @AI-End xG7c3 20261022 DSH

// @AI-Begin wJ5t6 20261022 DSH
/**
 * Build one validated record from user input, keeping immutable fields of an
 * existing record.
 * @param input - partial connection from a tool call or a route body.
 * @param existing - the record being updated, or null for a create.
 * @param context - store options (`types`, `ports`, `defaultAllowWrite`).
 * @returns the normalized record.
 */
function buildRecord(input, existing, context) {
  const raw = isPlainObject(input) ? input : {};
  const type = textField(raw.type !== undefined ? raw.type : existing?.type, '连接类型', { required: true, max: 32 });
  if (!context.types.includes(type)) throw new StoreError('不支持的连接类型「' + type + '」，可选：' + context.types.join('/'));
  const id = existing === null ? 'db-' + crypto.randomBytes(4).toString('hex') : existing.id;
  if (!ID_PATTERN.test(id)) throw new StoreError('连接 id 非法：' + id, 'INVALID_ID');
  const name = textField(raw.name !== undefined ? raw.name : existing?.name, '连接名称', { required: true, max: MAX_NAME_LENGTH });
  const host = textField(raw.host !== undefined ? raw.host : existing?.host, '主机地址', { required: true });
  let port = raw.port !== undefined ? raw.port : existing?.port;
  if (port === undefined || port === null || port === '') port = context.ports[type];
  if (typeof port === 'string' && /^\d+$/.test(port.trim())) port = Number(port.trim());
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new StoreError('端口必须是 1-65535 之间的整数');
  }
  const user = textField(raw.user !== undefined ? raw.user : existing?.user, '用户名', { max: MAX_FIELD_LENGTH });
  const database = textField(raw.database !== undefined ? raw.database : existing?.database, '库名/服务名', { max: MAX_FIELD_LENGTH });
  const schema = textField(raw.schema !== undefined ? raw.schema : existing?.schema, '默认 schema', { max: MAX_FIELD_LENGTH });
  let options = raw.options !== undefined ? raw.options : existing?.options;
  if (options !== undefined && options !== null && !isPlainObject(options)) throw new StoreError('附加参数必须是 JSON 对象');
  if (!isPlainObject(options)) options = {};
  let allowWrite = raw.allowWrite !== undefined ? raw.allowWrite : existing?.allowWrite;
  if (allowWrite === undefined || allowWrite === null) allowWrite = context.defaultAllowWrite;
  if (typeof allowWrite !== 'boolean') throw new StoreError('「允许写操作」必须是布尔值');
  const now = Date.now();
  return {
    id,
    name,
    type,
    host,
    port,
    user,
    database,
    schema,
    options: { ...options },
    allowWrite,
    passwordRef: passwordRefFor(id),
    createdAt: existing === null ? now : existing.createdAt,
    updatedAt: now,
  };
}

/**
 * Rebuild one record read from disk, dropping anything that is not part of the
 * record shape (including any stray password field a hand-edited file may hold).
 * @param raw - parsed JSON entry.
 * @param context - store options.
 * @returns the record, or null when the entry is unusable.
 */
function readStoredRecord(raw, context) {
  if (!isPlainObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim().toLowerCase() : '';
  if (!ID_PATTERN.test(id)) return null;
  const type = typeof raw.type === 'string' ? raw.type.trim() : '';
  if (!context.types.includes(type)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name === '') return null;
  const host = typeof raw.host === 'string' ? raw.host.trim() : '';
  if (host === '') return null;
  const port = Number(raw.port);
  const now = Date.now();
  return {
    id,
    name,
    type,
    host,
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : context.ports[type] ?? FALLBACK_PORTS[type] ?? 0,
    user: typeof raw.user === 'string' ? raw.user : '',
    database: typeof raw.database === 'string' ? raw.database : '',
    schema: typeof raw.schema === 'string' ? raw.schema : '',
    options: isPlainObject(raw.options) ? { ...raw.options } : {},
    allowWrite: raw.allowWrite === true,
    passwordRef: passwordRefFor(id),
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
  };
}

/**
 * Project one record onto the stored JSON shape; the credential name is derived
 * from the id, so it is not written to disk.
 * @param record - connection record.
 * @returns the JSON-safe entry.
 */
function toStoredRecord(record) {
  return {
    id: record.id,
    name: record.name,
    type: record.type,
    host: record.host,
    port: record.port,
    user: record.user,
    database: record.database,
    schema: record.schema,
    options: { ...record.options },
    allowWrite: record.allowWrite,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
// @AI-End wJ5t6 20261022 DSH

// @AI-Begin bQ9k2 20261022 DSH
/**
 * Create the connection store backed by one JSON file and the Host credential
 * service.
 * @param options - `{ file, credentials, types, ports, labels, defaultAllowWrite, logger }`.
 * @returns the store API used by the tools and the routes.
 */
export function createConnectionStore(options) {
  const config = normalizeOptions(options);
  const state = {
    records: [],
    loaded: false,
    lock: Promise.resolve(),
    warnings: [],
  };

  /**
   * Read one record clone so callers cannot mutate store state by accident.
   * @param record - stored record.
   * @returns the clone.
   */
  function clone(record) {
    return { ...record, options: { ...record.options } };
  }

  /**
   * Run one state-changing task after the previous one settled.
   * @param task - async task.
   * @returns the task result.
   */
  function withLock(task) {
    const run = state.lock.then(task, task);
    state.lock = run.then(() => undefined, () => undefined);
    return run;
  }

  /**
   * Move a corrupt list aside so the plugin can still start.
   * @param reason - why the file could not be used.
   * @returns the backup path, or an empty string when the copy failed.
   */
  async function backupCorrupt(reason) {
    const stamp = Date.now();
    const target = config.file + '.corrupt-' + stamp + '.json';
    try {
      await fs.copyFile(config.file, target);
      state.warnings.push('连接清单损坏，已备份到 ' + path.basename(target) + '：' + reason);
      return target;
    } catch (error) {
      state.warnings.push('连接清单损坏且备份失败：' + messageOf(error));
      return '';
    }
  }

  /**
   * Load the list from disk once; a missing file is an empty list, a corrupt one
   * is backed up and replaced by an empty list.
   */
  async function load() {
    if (state.loaded) return;
    state.loaded = true;
    let raw;
    try {
      raw = await fs.readFile(config.file, 'utf8');
    } catch (error) {
      if (error !== null && typeof error === 'object' && error.code === 'ENOENT') {
        state.records = [];
        return;
      }
      throw new StoreError('无法读取连接清单 ' + config.file + '：' + messageOf(error), 'STORE_UNREADABLE', 500);
    }
    let parsed;
    try {
      parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
    } catch (error) {
      await backupCorrupt('JSON 解析失败（' + messageOf(error) + '）');
      state.records = [];
      return;
    }
    if (!isPlainObject(parsed) || !Array.isArray(parsed.connections)) {
      await backupCorrupt('缺少 connections 数组');
      state.records = [];
      return;
    }
    const records = [];
    for (const entry of parsed.connections) {
      const record = readStoredRecord(entry, config);
      if (record !== null) records.push(record);
    }
    state.records = records;
  }

  /**
   * Write the whole list atomically (tmp file + rename) with owner-only mode.
   */
  async function persist() {
    const body = JSON.stringify({ version: STORE_VERSION, connections: state.records.map(toStoredRecord) }, null, 2) + '\n';
    const folder = path.dirname(config.file);
    await fs.mkdir(folder, { recursive: true });
    const tmp = config.file + '.tmp-' + process.pid + '-' + crypto.randomBytes(4).toString('hex');
    await fs.writeFile(tmp, body, { mode: 0o600 });
    try {
      await fs.chmod(tmp, 0o600);
    } catch {
      // Windows has no POSIX mode; the write itself already succeeded.
    }
    await fs.rename(tmp, config.file);
    try {
      await fs.chmod(config.file, 0o600);
    } catch {
      // Same as above: best effort only.
    }
  }

  /**
   * Resolve one credential name without letting a broken source block a query.
   * @param ref - credential name.
   * @returns presence, value and source.
   */
  async function readSecretByRef(ref) {
    if (!isCredentialRef(ref) || config.credentials === null || typeof config.credentials.resolve !== 'function') {
      return { present: false, value: '', source: 'none' };
    }
    try {
      return resolvedSecret(await config.credentials.resolve(ref));
    } catch (error) {
      config.logger?.warn?.('dsh-database-tools: 读取凭证失败 ' + ref + '：' + messageOf(error));
      return { present: false, value: '', source: 'error' };
    }
  }

  /**
   * Store one secret; the value never reaches the list file.
   * @param record - target connection.
   * @param password - plaintext secret.
   */
  async function writeSecret(record, password) {
    if (!isCredentialRef(record.passwordRef)) throw new StoreError('无法为连接生成合法凭证名', 'INVALID_CREDENTIAL_REF', 500);
    if (config.credentials === null || typeof config.credentials.set !== 'function') {
      throw new StoreError('凭证服务不可用，无法保存密码', 'CREDENTIALS_UNAVAILABLE', 500);
    }
    try {
      await config.credentials.set(record.passwordRef, password);
    } catch (error) {
      throw new StoreError('保存密码失败：' + messageOf(error), 'CREDENTIAL_WRITE_FAILED', 500);
    }
  }

  /**
   * Forget one stored secret, tolerating credential services without `unset`.
   * @param record - target connection.
   * @returns whether a removal call was accepted.
   */
  async function clearSecret(record) {
    if (!isCredentialRef(record.passwordRef) || config.credentials === null) return false;
    const credentials = config.credentials;
    try {
      if (typeof credentials.unset === 'function') {
        await credentials.unset(record.passwordRef);
        return true;
      }
      if (typeof credentials.delete === 'function') {
        await credentials.delete(record.passwordRef);
        return true;
      }
      if (typeof credentials.set === 'function') {
        await credentials.set(record.passwordRef, '');
        return true;
      }
    } catch (error) {
      config.logger?.warn?.('dsh-database-tools: 删除凭证失败 ' + record.passwordRef + '：' + messageOf(error));
    }
    return false;
  }

  /**
   * Find one record by id or name, case-insensitive.
   * @param reference - connection id or name.
   * @returns the record clone, or null.
   */
  async function get(reference) {
    await load();
    const value = typeof reference === 'string' ? reference.trim().toLowerCase() : '';
    if (value === '') return null;
    const found = state.records.find((record) => record.id === value || record.name.toLowerCase() === value);
    return found === undefined ? null : clone(found);
  }

  /**
   * List every record.
   * @returns the record clones in file order.
   */
  async function list() {
    await load();
    return state.records.map(clone);
  }

  /**
   * Project one record for the tools and the routes; the password value is never
   * part of the projection.
   * @param record - connection record.
   * @returns the public connection object.
   */
  async function toPublic(record) {
    const secret = await readSecretByRef(record.passwordRef);
    const label = config.labels[record.type] ?? record.type;
    return {
      id: record.id,
      name: record.name,
      type: record.type,
      label,
      typeLabel: label,
      host: record.host,
      port: record.port,
      user: record.user,
      database: record.database,
      schema: record.schema,
      allowWrite: record.allowWrite,
      passwordConfigured: secret.present,
      passwordSource: secret.source,
      note: record.allowWrite ? '允许写操作' : '只读',
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  /**
   * List every record as public connections.
   * @returns the public connection objects.
   */
  async function listPublic() {
    const records = await list();
    const rows = [];
    for (const record of records) rows.push(await toPublic(record));
    return rows;
  }

  /**
   * Report one connection's credential state without revealing the value.
   * @param reference - connection id or name.
   * @returns the credential status, or null when the connection is unknown.
   */
  async function passwordStatus(reference) {
    const record = await get(reference);
    if (record === null) return null;
    const secret = await readSecretByRef(record.passwordRef);
    return {
      configured: secret.present,
      writable: config.credentials !== null && typeof config.credentials.set === 'function',
      source: secret.source,
    };
  }

  /**
   * Resolve the plaintext secret of one record; failures degrade to an empty
   * password because some servers accept passwordless logins.
   * @param record - connection record.
   * @returns the secret string.
   */
  async function readSecret(record) {
    if (!isPlainObject(record)) return '';
    const secret = await readSecretByRef(record.passwordRef);
    return secret.value;
  }

  /**
   * Create or update one connection, optionally writing its password.
   * @param input - partial connection.
   * @param changes - `{ password, clearPassword }` credential-side changes.
   * @returns `{ created, record, connection }`.
   */
  async function save(input, changes = {}) {
    return withLock(async () => {
      await load();
      const raw = isPlainObject(input) ? input : {};
      const requestedId = typeof raw.id === 'string' ? raw.id.trim().toLowerCase() : '';
      const existing = requestedId === '' ? null : state.records.find((record) => record.id === requestedId) ?? null;
      if (requestedId !== '' && existing === null) {
        throw new StoreError('连接不存在，无法更新：' + requestedId, 'NOT_FOUND', 404);
      }
      const record = buildRecord(raw, existing, config);
      const clash = state.records.find((row) => row.id !== record.id && row.name.toLowerCase() === record.name.toLowerCase());
      if (clash !== undefined) throw new StoreError('连接名称「' + record.name + '」已被使用，请换一个名称', 'NAME_TAKEN');
      if (changes.clearPassword === true) await clearSecret(record);
      if (typeof changes.password === 'string' && changes.password !== '') await writeSecret(record, changes.password);
      if (existing === null) state.records.push(record);
      else state.records[state.records.indexOf(existing)] = record;
      await persist();
      return { created: existing === null, record: clone(record), connection: await toPublic(record) };
    });
  }

  /**
   * Delete one connection and forget its password.
   * @param reference - connection id.
   * @returns whether a record was removed.
   */
  async function remove(reference) {
    return withLock(async () => {
      await load();
      const value = typeof reference === 'string' ? reference.trim().toLowerCase() : '';
      const index = state.records.findIndex((record) => record.id === value || record.name.toLowerCase() === value);
      if (index < 0) return false;
      const [record] = state.records.splice(index, 1);
      await clearSecret(record);
      await persist();
      return true;
    });
  }

  /**
   * Forget the in-memory list so the next call re-reads the file.
   */
  async function reload() {
    state.loaded = false;
    state.records = [];
    await load();
  }

  return {
    /** Absolute path of the JSON list. */
    get file() {
      return config.file;
    },
    /** Options this store was created with. */
    get config() {
      return config;
    },
    /** Non-fatal problems seen while reading the list. */
    get warnings() {
      return state.warnings.slice();
    },
    load,
    reload,
    list,
    listPublic,
    get,
    save,
    remove,
    readSecret,
    passwordStatus,
    setPassword: async (reference, password) => {
      const record = await get(reference);
      if (record === null) throw new StoreError('连接不存在：' + reference, 'NOT_FOUND', 404);
      await writeSecret(record, password);
      return true;
    },
    clearPassword: async (reference) => {
      const record = await get(reference);
      if (record === null) throw new StoreError('连接不存在：' + reference, 'NOT_FOUND', 404);
      return clearSecret(record);
    },
  };
}
// @AI-End bQ9k2 20261022 DSH
