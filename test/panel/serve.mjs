/**
 * Zero-dependency static server for the `dsh-database-tools` panel preview.
 *
 * Serves the harness page plus the plugin's real `client.js` and maps local
 * React 18 UMD development builds from an existing install onto `/vendor/...`,
 * so the preview needs no CDN and no bundled `node_modules`.
 *
 * Usage:
 *   node test/panel/serve.mjs
 *   node test/panel/serve.mjs --port 47821
 *   node test/panel/serve.mjs --react-umd <dir with react.development.js + react-dom.development.js>
 *
 * Environment overrides: DSH_DB_PANEL_PORT, DSH_REACT_UMD_DIR.
 */
// @AI-Begin vT5rN 20261022 DSH
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(HERE, '..', '..');
const HOST = '127.0.0.1';

/** MIME table for the handful of extensions the harness serves. */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.map': 'application/json; charset=utf-8',
};

/** Read `--flag value` from argv, falling back to an environment variable. */
function cliOption(flag, envName, fallback) {
  const index = process.argv.indexOf(flag);
  if (index >= 0 && index + 1 < process.argv.length) return process.argv[index + 1];
  const fromEnv = process.env[envName];
  return typeof fromEnv === 'string' && fromEnv !== '' ? fromEnv : fallback;
}

/** Whether one path exists (never throws for odd drives/ACLs). */
function exists(target) {
  try {
    return existsSync(target);
  } catch {
    return false;
  }
}

/** First existing path of a candidate list. */
function firstExisting(candidates) {
  return candidates.find((candidate) => candidate !== '' && exists(candidate)) ?? '';
}

/**
 * Locate the React / ReactDOM UMD development builds.
 * @returns `{ react, reactDom, source }` or null when no install could be found.
 */
function resolveReactBundles() {
  const explicitDir = cliOption('--react-umd', 'DSH_REACT_UMD_DIR', '');
  if (explicitDir !== '') {
    const react = path.join(explicitDir, 'react.development.js');
    const reactDom = path.join(explicitDir, 'react-dom.development.js');
    if (exists(react) && exists(reactDom)) return { react, reactDom, source: `--react-umd ${explicitDir}` };
    return null;
  }

  const roots = [
    path.join(PLUGIN_ROOT, 'node_modules'),
    path.join(HERE, 'node_modules'),
    path.join(os.homedir(), '.dsh', 'profiles', 'node_modules'),
    path.join(process.env.APPDATA ?? '', 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'node_modules'),
    'D:\\ai-product\\deepseek-harness\\node_modules',
    'D:\\ai-product\\deepseek-harness\\apps\\web\\node_modules',
  ].filter((root) => root !== '');

  for (const root of roots) {
    const react = path.join(root, 'react', 'umd', 'react.development.js');
    const reactDom = path.join(root, 'react-dom', 'umd', 'react-dom.development.js');
    if (exists(react) && exists(reactDom)) return { react, reactDom, source: root };

    const pnpm = path.join(root, '.pnpm');
    if (!exists(pnpm)) continue;
    let entries = [];
    try {
      entries = readdirSync(pnpm);
    } catch {
      continue;
    }
    const reactEntry = entries.find((name) => /^react@\d/.test(name));
    const domEntry = entries.find((name) => /^react-dom@\d/.test(name));
    if (reactEntry === undefined || domEntry === undefined) continue;
    const pnpmReact = path.join(pnpm, reactEntry, 'node_modules', 'react', 'umd', 'react.development.js');
    const pnpmReactDom = path.join(pnpm, domEntry, 'node_modules', 'react-dom', 'umd', 'react-dom.development.js');
    if (exists(pnpmReact) && exists(pnpmReactDom)) {
      return { react: pnpmReact, reactDom: pnpmReactDom, source: `${pnpm} (${reactEntry}, ${domEntry})` };
    }
  }
  return null;
}

/** Resolve one URL path to a concrete file, or '' when it is not part of the harness. */
function resolveFile(urlPath, reactBundles) {
  if (urlPath === '/' || urlPath === '/index.html') return path.join(HERE, 'index.html');
  if (urlPath === '/client.js') return path.join(PLUGIN_ROOT, 'client.js');
  if (urlPath === '/harness.js') return path.join(HERE, 'harness.js');
  if (urlPath === '/mock-api.js') return path.join(HERE, 'mock-api.js');
  if (urlPath === '/vendor/react.development.js') return reactBundles === null ? '' : reactBundles.react;
  if (urlPath === '/vendor/react-dom.development.js') return reactBundles === null ? '' : reactBundles.reactDom;
  return '';
}

/** Send one UTF-8 text body. */
function sendText(response, status, text, contentType) {
  response.writeHead(status, {
    'content-type': contentType ?? 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(text);
}

/** Start the HTTP server on the first free port at or above `startPort`. */
async function listen(server, startPort) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const port = startPort + attempt;
    const result = await new Promise((resolve) => {
      const onError = (error) => {
        server.removeListener('listening', onListening);
        resolve({ ok: false, code: error.code });
      };
      const onListening = () => {
        server.removeListener('error', onError);
        resolve({ ok: true, port });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, HOST);
    });
    if (result.ok) return result.port;
    if (result.code !== 'EADDRINUSE') throw new Error(`无法监听 ${HOST}:${port}（${result.code}）`);
  }
  throw new Error(`端口 ${startPort}–${startPort + 7} 都被占用，请用 --port 指定其他端口`);
}

async function main() {
  const startPort = Number(cliOption('--port', 'DSH_DB_PANEL_PORT', '47821'));
  if (!Number.isInteger(startPort) || startPort < 1024 || startPort > 65535) {
    throw new Error('--port / DSH_DB_PANEL_PORT 必须是 1024–65535 之间的整数');
  }
  const reactBundles = resolveReactBundles();
  if (reactBundles === null) {
    console.error('[panel] 找不到 React 18 UMD 开发版（react.development.js / react-dom.development.js）。');
    console.error('[panel] 用 --react-umd <目录> 或环境变量 DSH_REACT_UMD_DIR 指向同时包含这两个文件的目录。');
    process.exitCode = 1;
    return;
  }

  const server = createServer(async (request, response) => {
    const urlPath = (request.url ?? '/').split('?')[0];
    const file = resolveFile(urlPath, reactBundles);
    if (file === '') {
      console.log(`[panel] 404 ${request.method} ${urlPath}`);
      sendText(response, 404, `404 ${urlPath}\n可访问：/、/client.js、/mock-api.js、/harness.js、/vendor/*`);
      return;
    }
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error('not a file');
      const body = await readFile(file);
      const contentType = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
      response.writeHead(200, { 'content-type': contentType, 'cache-control': 'no-store' });
      response.end(body);
    } catch (error) {
      console.log(`[panel] 404 ${request.method} ${urlPath}（${error instanceof Error ? error.message : String(error)}）`);
      sendText(response, 404, `404 ${urlPath}（${error instanceof Error ? error.message : String(error)}）`);
    }
  });

  const port = await listen(server, startPort);
  const url = `http://${HOST}:${port}/`;
  console.log('[panel] dsh-database-tools 面板预览已启动');
  console.log(`[panel] 页面：${url}`);
  console.log(`[panel] client.js：${path.join(PLUGIN_ROOT, 'client.js')}`);
  console.log(`[panel] React UMD：${reactBundles.react}`);
  console.log(`[panel] ReactDOM UMD：${reactBundles.reactDom}`);
  console.log(`[panel] React 来源：${reactBundles.source}`);
  console.log('[panel] Ctrl+C 停止');

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error(`[panel] 启动失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
// @AI-End vT5rN 20261022 DSH
