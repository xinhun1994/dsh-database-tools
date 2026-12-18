/**
 * Minimal DSH shell for the panel preview.
 *
 * Boots every definition the mock `window.__ModuleLoader__` collected (passing a
 * `require('react')` shim), provides the tiny `slots` / `locale` services the
 * plugin injects, then renders a sidebar + main area exactly like the real shell
 * so the registered `sidebar.panellist` and `main` slots are exercised for real.
 */
// @AI-Begin cW8yF 20261022 DSH
(function () {
  'use strict';

  const React = window.React;
  const ReactDOM = window.ReactDOM;
  const h = React.createElement;

  /** Namespace the panel registers its dictionaries under. */
  const NS = 'dsh-database-tools';

  /** Registered slot entries, keyed by slot name then entry key/id. */
  const registry = { main: {}, 'sidebar.panellist': {} };
  /** Dictionary pairs registered by `ctx.locale.register`, keyed by namespace. */
  const dictionaries = {};
  /** Locale the fake `locale.bind()` translator resolves against. */
  const localeState = { locale: 'zh' };

  /** Fill `{name}` placeholders, mirroring the Client locale service. */
  function fillTemplate(template, params) {
    if (params === undefined || params === null) return String(template);
    return String(template).replace(/\{(\w+)\}/g, (match, key) => (
      params[key] === undefined ? match : String(params[key])
    ));
  }

  /** Resolve one dictionary entry out of the active locale. */
  function lookup(namespace, localeName, key) {
    const pair = dictionaries[namespace] ?? { zh: {}, en: {} };
    const dictionary = pair[localeName] ?? pair.zh ?? {};
    return dictionary[key] ?? key;
  }

  /** Look one key up in the namespace dictionary of the active fake locale. */
  function translateFor(namespace) {
    return (key, params) => fillTemplate(lookup(namespace, localeState.locale, key), params);
  }

  /** The `slots` service: `inject` runs the registrar against the live registry. */
  const slots = {
    inject(name, register) {
      if (typeof register === 'function') register();
    },
    register(definition, Component) {
      const source = definition !== null && typeof definition === 'object' ? definition : {};
      const key = source.key ?? source.id ?? '';
      const name = source.name ?? '';
      if (registry[name] === undefined) registry[name] = {};
      registry[name][key] = { definition: source, Component };
      return source;
    },
  };

  /** The `locale` service: register the dictionary pair, bind a namespace. */
  const locale = {
    register(namespace, pair) {
      dictionaries[namespace] = pair;
      return () => {};
    },
    bind(namespace) {
      return (key, params) => fillTemplate(lookup(namespace, localeState.locale, key), params);
    },
  };

  /** Remaining services the panel may probe; all optional and inert here. */
  const ctx = {
    effect(setup) {
      const dispose = typeof setup === 'function' ? setup() : setup;
      return typeof dispose === 'function' ? dispose : () => {};
    },
    get() {
      return undefined;
    },
    slots,
    locale,
  };

  /** Boot every collected plugin definition against the fake context. */
  function bootPlugins() {
    const definitions = Array.isArray(window.__dshPluginDefs) ? window.__dshPluginDefs : [];
    const booted = [];
    for (const definition of definitions) {
      const plugin = definition.factory((name) => (name === 'react' ? React : undefined));
      if (plugin !== null && typeof plugin === 'object' && typeof plugin.apply === 'function') {
        plugin.apply(ctx);
        booted.push(definition.id);
      }
    }
    return booted;
  }

  /** A labelled toggle button pair for the preview toolbar. */
  function ToggleGroup({ label, options, value, onChange }) {
    return h(React.Fragment, null,
      h('span', null, label),
      options.map((option) => h('button', {
        type: 'button',
        key: option.value,
        'data-dsh-toggle': option.kind,
        'data-dsh-value': option.value,
        'aria-pressed': value === option.value,
        onClick: () => onChange(option.value),
      }, option.label)));
  }

  /** The preview shell: toolbar, sidebar entry list, and the active `main` panel. */
  function Harness({ booted }) {
    const [theme, setTheme] = React.useState('light');
    const [localeName, setLocaleName] = React.useState('zh');
    const entries = React.useMemo(() => Object.entries(registry['sidebar.panellist']), []);
    const [panelId, setPanelId] = React.useState(entries.length === 0 ? '' : entries[0][0]);

    React.useEffect(() => {
      document.documentElement.dataset.theme = theme;
    }, [theme]);

    // The fake shell's bound translator resolves against this value, so the
    // sidebar label switches language together with the panel copy.
    localeState.locale = localeName;
    const t = translateFor(NS);

    const labelOf = (entry) => {
      const definition = entry.definition;
      if (typeof definition.label === 'function') {
        try {
          const text = definition.label();
          if (typeof text === 'string' && text !== '') return text;
        } catch {
          // fall through to the dictionary label
        }
      }
      return t('panel.label');
    };

    const activeMain = registry.main[panelId];

    return h('div', { className: 'harness-frame' },
      h('div', { className: 'harness-bar', 'data-dsh-harness-bar': '' },
        h('strong', null, '面板独立预览'),
        h('span', null, `已加载：${booted.join(', ') || '无'}`),
        h(ToggleGroup, {
          label: '主题',
          value: theme,
          onChange: setTheme,
          options: [
            { kind: 'theme', value: 'light', label: '亮色' },
            { kind: 'theme', value: 'dark', label: '暗色' },
          ],
        }),
        h(ToggleGroup, {
          label: '语言',
          value: localeName,
          onChange: setLocaleName,
          options: [
            { kind: 'locale', value: 'zh', label: '中文' },
            { kind: 'locale', value: 'en', label: 'English' },
          ],
        })),
      h('div', { className: 'harness-shell', 'data-dsh-shell': '' },
        h('div', { className: 'harness-sidebar', 'data-dsh-sidebar': '' },
          h('div', { className: 'harness-sidebarLabel' }, '面板'),
          h('div', { 'data-dsh-panellist': '' }, entries.map(([key, entry]) => h('button', {
            type: 'button',
            className: 'harness-entry',
            key,
            'data-dsh-sidebar-entry': key,
            'aria-pressed': panelId === key,
            onClick: () => setPanelId(key),
          },
          entry.Component === undefined ? null : h(entry.Component, { size: 18 }),
          h('span', null, labelOf(entry)))))),
        h('div', { className: 'harness-main', 'data-dsh-main': '' },
          activeMain === undefined
            ? h('div', { className: 'harness-missing' }, '没有注册 main 面板（检查 client.js 的 slots.inject）')
            : h(activeMain.Component, { t, locale: localeName }))));
  }

  /** Boot, then render the shell once React is on the page. */
  function main() {
    if (React === undefined || ReactDOM === undefined) {
      document.getElementById('app').textContent = 'React 未加载：请通过 serve.mjs 打开本页，不要直接双击 index.html。';
      return;
    }
    const booted = bootPlugins();
    window.__dshHarness = { registry, dictionaries, localeState };
    ReactDOM.createRoot(document.getElementById('app')).render(h(Harness, { booted }));
    window.__dshHarnessReady = true;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', main);
  else main();
})();
// @AI-End cW8yF 20261022 DSH
