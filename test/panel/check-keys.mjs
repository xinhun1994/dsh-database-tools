/**
 * Static self-check for the `dsh-database-tools` client half.
 *
 * Loads `client.js` in a fake `window`, runs `apply(ctx)` against stub services
 * and then verifies:
 *   1. `zh` and `en` expose exactly the same key set (and the same `{placeholder}`
 *      set per key);
 *   2. every literal `t('...')` key used in the source exists in both dictionaries;
 *   3. the dynamic key families (`driver.*`, `form.databaseHint.*`, `result.kind.*`)
 *      cover every value that can be produced;
 *   4. the sidebar entry is registered with `order: 35` and the `main` panel key
 *      equals `PANEL_ID`.
 *
 * Usage: node test/panel/check-keys.mjs
 */
// @AI-Begin xD4pQ 20261022 DSH
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_FILE = path.resolve(HERE, '..', '..', 'client.js');

/** Extract the `{name}` placeholder set of one template. */
function placeholdersOf(template) {
  const found = new Set();
  const pattern = /\{(\w+)\}/g;
  let match = pattern.exec(template);
  while (match !== null) {
    found.add(match[1]);
    match = pattern.exec(template);
  }
  return found;
}

/** Compare two sets and describe the difference. */
function diffSets(left, right) {
  const onlyLeft = [...left].filter((item) => !right.has(item));
  const onlyRight = [...right].filter((item) => !left.has(item));
  return { onlyLeft, onlyRight };
}

/** Load the plugin through a fake module loader and return its dictionaries/slots. */
async function bootPlugin() {
  const source = await readFile(CLIENT_FILE, 'utf8');
  /** Definitions handed to `window.__ModuleLoader__.load`. */
  const definitions = [];
  const fakeWindow = {
    __ModuleLoader__: {
      load(definition) {
        definitions.push(definition);
      },
    },
  };
  // The plugin bundle is a classic script: only `window` is a free variable.
  // eslint-disable-next-line no-new-func
  new Function('window', source)(fakeWindow);
  if (definitions.length !== 1) throw new Error(`期望正好一次 __ModuleLoader__.load，实际 ${definitions.length} 次`);

  const dictionaries = {};
  const slotEntries = [];
  const ctx = {
    effect(setup) {
      const dispose = typeof setup === 'function' ? setup() : undefined;
      return typeof dispose === 'function' ? dispose : () => {};
    },
    get: () => undefined,
    locale: {
      register(namespace, pair) {
        dictionaries[namespace] = pair;
        return () => {};
      },
      bind: (namespace) => (key) => (dictionaries[namespace]?.zh ?? {})[key] ?? key,
    },
    slots: {
      inject: (name, register) => register(),
      register(definition, Component) {
        slotEntries.push({ definition, Component });
        return definition;
      },
    },
  };

  const plugin = definitions[0].factory((name) => {
    if (name !== 'react') throw new Error(`未预期的依赖：${name}`);
    return { createElement: () => null, Fragment: {} };
  });
  if (!Array.isArray(plugin.inject) || plugin.inject.join(',') !== 'slots,locale') {
    throw new Error(`inject 期望 ['slots','locale']，实际 ${JSON.stringify(plugin.inject)}`);
  }
  plugin.apply(ctx);
  return { id: definitions[0].id, dictionaries, slotEntries, source };
}

/** Run every check and collect failures. */
async function main() {
  const failures = [];
  const { id, dictionaries, slotEntries, source } = await bootPlugin();

  if (id !== 'dsh-database-tools') failures.push(`__ModuleLoader__.load id 期望 dsh-database-tools，实际 ${id}`);

  const pair = dictionaries['dsh-database-tools'];
  if (pair === undefined) {
    failures.push('未注册 NS=dsh-database-tools 的字典');
  } else {
    const zhKeys = new Set(Object.keys(pair.zh ?? {}));
    const enKeys = new Set(Object.keys(pair.en ?? {}));
    const keyDiff = diffSets(zhKeys, enKeys);
    for (const key of keyDiff.onlyLeft) failures.push(`zh 有但 en 缺少的 key：${key}`);
    for (const key of keyDiff.onlyRight) failures.push(`en 有但 zh 缺少的 key：${key}`);
    for (const key of zhKeys) {
      if (!enKeys.has(key)) continue;
      const zhPlaceholders = placeholdersOf(String(pair.zh[key]));
      const enPlaceholders = placeholdersOf(String(pair.en[key]));
      const placeholderDiff = diffSets(zhPlaceholders, enPlaceholders);
      for (const name of placeholderDiff.onlyLeft) failures.push(`key ${key} 的占位符 {${name}} 只在 zh 中存在`);
      for (const name of placeholderDiff.onlyRight) failures.push(`key ${key} 的占位符 {${name}} 只在 en 中存在`);
    }

    // Every literal t('key') / fallbackTranslate('key') in the source must exist.
    const literalPattern = /(?<![\w$.])(?:t|fallbackTranslate)\(\s*'([a-zA-Z][\w.]*)'/g;
    const literals = new Set();
    let match = literalPattern.exec(source);
    while (match !== null) {
      literals.add(match[1]);
      match = literalPattern.exec(source);
    }
    for (const key of literals) {
      if (!zhKeys.has(key)) failures.push(`源码使用的 key 不在字典中：${key}`);
    }

    // Dynamic key families: every produced suffix must exist in both dictionaries.
    const families = {
      'driver.': ['dm', 'oracle', 'mysql', 'postgres', 'redis'],
      'form.databaseHint.': ['dm', 'oracle', 'mysql', 'postgres', 'redis'],
      'result.kind.': ['query', 'update', 'ddl', 'command'],
      'dump.state.': ['running', 'succeeded', 'failed', 'cancelled'],
      'dump.tableAction.': ['skip', 'append', 'truncate', 'replace'],
    };
    for (const [prefix, suffixes] of Object.entries(families)) {
      for (const suffix of suffixes) {
        const key = `${prefix}${suffix}`;
        if (!zhKeys.has(key)) failures.push(`动态 key 缺失（zh）：${key}`);
        if (!enKeys.has(key)) failures.push(`动态 key 缺失（en）：${key}`);
      }
    }
  }

  const sidebar = slotEntries.find((entry) => entry.definition.name === 'sidebar.panellist');
  const main = slotEntries.find((entry) => entry.definition.name === 'main');
  if (sidebar === undefined) failures.push('未注册 sidebar.panellist');
  else {
    if (sidebar.definition.id !== 'database-tools') failures.push(`侧栏 id 期望 database-tools，实际 ${sidebar.definition.id}`);
    if (sidebar.definition.order !== 35) failures.push(`侧栏 order 期望 35，实际 ${sidebar.definition.order}`);
    if (typeof sidebar.Component !== 'function') failures.push('侧栏入口没有渲染组件');
  }
  if (main === undefined) failures.push('未注册 main 面板');
  else {
    if (main.definition.key !== 'database-tools') failures.push(`main key 期望 database-tools，实际 ${main.definition.key}`);
    if (main.definition.locale !== 'dsh-database-tools') failures.push('main 面板未绑定 locale 命名空间');
    if (typeof main.Component !== 'function') failures.push('main 面板没有渲染组件');
  }

  if (source.includes('console.log(')) failures.push('client.js 中残留 console.log');

  if (failures.length > 0) {
    console.error(`[check-keys] 未通过（${failures.length} 项）：`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exitCode = 1;
    return;
  }
  console.log('[check-keys] 通过：zh/en 键集一致、占位符一致、源码 key 全部覆盖、动态 key 完整、slots 注册正确。');
  console.log(`[check-keys] zh keys=${Object.keys(pair.zh).length}，en keys=${Object.keys(pair.en).length}`);
}

main().catch((error) => {
  console.error(`[check-keys] 执行失败：${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
// @AI-End xD4pQ 20261022 DSH
