import fs from 'node:fs/promises';
import path from 'node:path';
import { parseEnv } from 'node:util';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { run } from './process.mjs';
import { parseSshTunnel, sshTunnelStatus } from './ssh-tunnel.mjs';

function publicOrigins(env) {
  const configured = [];
  for (const value of [env.PUBLIC_ORIGIN, ...(env.PUBLIC_ORIGINS || '').split(',')]) {
    const text = String(value || '').trim();
    if (!text) continue;
    const url = new URL(text);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
      throw new Error('PUBLIC_ORIGIN and PUBLIC_ORIGINS must contain HTTP(S) origins without credentials, paths, queries or fragments.');
    }
    configured.push(url.origin);
  }
  return [...new Set(configured)];
}

export async function installation(directory) {
  const root = await fs.realpath(directory);
  const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  if (pkg.name !== 'codex-remote') throw new Error('Please select a Codex Remote installation.');
  for (const file of [process.platform === 'darwin' ? 'scripts/remote-control-macos.sh' : 'scripts/remote-control-windows.ps1',
    'dist-server/server/index.js']) await fs.access(path.join(root, file));
  let env = {};
  try { env = parseEnv(await fs.readFile(path.join(root, '.env'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const port = Number(env.PORT || 4545);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT in .env.');
  const desktopDebugPorts = [...new Set([...String(env.CODEX_DESKTOP_DEBUG_PORT || 9229).split(',').map(Number), 9229])];
  const [desktopDebugPort] = desktopDebugPorts;
  if (desktopDebugPorts.some(port => !Number.isInteger(port) || port < 1 || port > 65535)) {
    throw new Error('Invalid CODEX_DESKTOP_DEBUG_PORT in .env.');
  }
  const publicUrls = publicOrigins(env);
  const sshTunnel = parseSshTunnel(env, port);
  return { root, version: pkg.version, localUrl: `http://127.0.0.1:${port}`,
    publicUrl: publicUrls[0] || '', publicUrls, desktopDebugPort, desktopDebugPorts, sshTunnel };
}

export async function tunnelMetricsPort(root) {
  try {
    const state = JSON.parse(await fs.readFile(path.join(root, 'data/tunnel-metrics.json'), 'utf8'));
    const port = Number(state.port);
    if (Number.isInteger(port) && port > 0 && port < 65536) return port;
  } catch { /* Older installations still use the legacy fixed port. */ }
  return 20241;
}

export function controlCommand(platform, root, action) {
  if (!['Start', 'Stop', 'Status'].includes(action)) throw new Error('Invalid action.');
  if (platform === 'win32') return ['powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(root, 'scripts/remote-control-windows.ps1'), '-Action', action,
    ...(action === 'Status' ? ['-Json'] : ['-NoBrowser'])]];
  if (platform === 'darwin') return ['/bin/bash',
    [path.join(root, 'scripts/remote-control-macos.sh'), action,
      action === 'Status' ? '--json' : '--no-browser']];
  throw new Error('The manager supports Windows and macOS.');
}

// The selected installation's .env remains authoritative, independent of the shell
// that launched the manager.
export function commandEnvironment() {
  const env = { ...process.env };
  for (const key of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'DOTENV_CONFIG_PATH',
    'PORT', 'HOST', 'PUBLIC_ORIGIN', 'PUBLIC_ORIGINS', 'DATA_DIR']) delete env[key];
  if (process.platform === 'darwin') env.PATH = `${env.PATH || ''}:/opt/homebrew/bin:/usr/local/bin`;
  return env;
}

export async function windowsServices(info, operation, targets = [], execute = run) {
  const script = fileURLToPath(new URL('./service-windows.ps1', import.meta.url))
    .replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
  const output = await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy',
    'Bypass', '-File', script, '-Root', info.root, '-Operation', operation,
    '-Port', new URL(info.localUrl).port || '80', ...(targets.length ? ['-Targets', targets.join(',')] : [])],
  { cwd: info.root, env: commandEnvironment(), timeout: operation === 'Status' ? 5000 : 14_000 });
  if (operation === 'Status') return JSON.parse(output);
}

async function observeServices(info, execute, platform, serviceCacheMs, sshCacheMs) {
  if (platform === 'win32' && await fs.stat(path.join(info.root, 'scripts/background-task-windows.mjs'))
    .then(stat => stat.isFile(), () => false)) {
    const result = await windowsServices(info, 'Status', [], execute);
    if (result.compatible) return [result.service, { ...info.sshTunnel, ...result.ssh }];
  }
  return Promise.all([
    serviceStatus(info, execute, platform, { cacheMs: serviceCacheMs }),
    sshTunnelStatus(info, execute, platform, { cacheMs: sshCacheMs })
  ]);
}

const serviceStatusCaches = new WeakMap();

export async function serviceStatus(info, execute = run, platform = process.platform, { cacheMs = 0 } = {}) {
  const key = `${platform}\0${info.root}`;
  let cache = serviceStatusCaches.get(execute);
  if (!cache) { cache = new Map(); serviceStatusCaches.set(execute, cache); }
  const cached = cache.get(key);
  if (cacheMs > 0 && cached && Date.now() - cached.at <= cacheMs) return cached.value;
  const [file, args] = controlCommand(platform, info.root, 'Status');
  const options = { cwd: info.root, env: commandEnvironment(), timeout: 6500 };
  const script = fileURLToPath(new URL(platform === 'win32' ? './status-windows.ps1' : './status-macos.sh', import.meta.url))
    .replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
  const bundled = platform === 'win32'
    ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Root', info.root] : [script, info.root];
  let selectedStatus = null;
  try {
    selectedStatus = JSON.parse(await execute(file, args, options));
    if (selectedStatus.running || selectedStatus.conflict) {
      cache.set(key, { at: Date.now(), value: selectedStatus });
      return selectedStatus;
    }
  } catch { /* Older selected installations may not support JSON status. */ }
  // Managed runtimes may have versioned executable names. If the selected
  // installation reports stopped, cross-check the current read-only ownership
  // probe so a stale script cannot turn a healthy process into an unowned port.
  if (platform === 'win32') {
    try {
      const bundledStatus = JSON.parse(await execute(file, bundled, options));
      const result = bundledStatus.running || bundledStatus.conflict ? bundledStatus : selectedStatus || bundledStatus;
      cache.set(key, { at: Date.now(), value: result });
      return result;
    }
    catch { /* Fall through to the selected installation for older managers. */ }
  }
  if (selectedStatus) {
    cache.set(key, { at: Date.now(), value: selectedStatus });
    return selectedStatus;
  }
  // Earlier releases lack structured status. The bundled fallback only reads
  // ownership/process state; mutations still use the selected host's controls.
  const result = JSON.parse(await execute(file, bundled, options));
  cache.set(key, { at: Date.now(), value: result });
  return result;
}

export async function probe(url, json = true, fetcher = fetch, timeout = 2500) {
  const started = Date.now();
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(timeout), redirect: 'error',
      cache: 'no-store' });
    if (!response.ok) return { reachable: false, ms: Date.now() - started, body: null,
      failure: 'http', httpStatus: response.status };
    const body = json ? await response.json() : null;
    return { reachable: true, ms: Date.now() - started, body };
  } catch (error) {
    return { reachable: false, ms: Date.now() - started, body: null,
      failure: ['TimeoutError', 'AbortError'].includes(error.name) ? 'timeout' : 'network' };
  }
}

export function publicDiagnosis(result) {
  if (externalEntry(result) && (result.body.codex !== 'ready' || result.body.transport !== 'desktop' ||
    result.body.sessionReady === false || result.body.passwordConfigured === false)) {
    return { state: 'not-ready', detail: '公网已连到 Remote，但 Desktop 同步或访问密码尚未就绪。' };
  }
  if (externalEntry(result)) return { state: 'reachable', detail: '公网健康接口响应正常。' };
  if (!result) return { state: 'unconfigured', detail: '未配置公网入口。' };
  if (result.failure === 'http') return { state: 'http-error',
    detail: result.httpStatus === 502
      ? '公网入口返回 HTTP 502；若静态页面仍可打开，请检查反向隧道和上游 API 转发。'
      : `公网入口返回 HTTP ${result.httpStatus}，需要检查隧道或上游代理。` };
  if (result.failure === 'timeout') return { state: 'unknown', detail: '本次探测超时，尚不能确认公网入口故障。可复检，或从其他设备打开入口。' };
  if (result.reachable) return { state: 'unexpected', detail: '入口已响应，但不是预期的 Remote 健康接口，请检查域名指向。' };
  return { state: 'unknown', detail: '本机未能完成公网请求，可能与 DNS、代理或网络有关。可复检，或从其他设备打开入口。' };
}

export function projectPublicEntries(info, results) {
  return info.publicUrls.map((url, index) => {
    const result = results[index];
    return { url, configured: true, ms: result?.ms ?? null, httpStatus: result?.httpStatus ?? null,
      reachable: publicDiagnosis(result).state === 'reachable', ...publicDiagnosis(result) };
  });
}

export async function probePublicEntries(info, fetcher = fetch, timeout = 2500) {
  const results = await Promise.all(info.publicUrls.map(url => probe(`${url}/health`, true, fetcher, timeout)));
  return projectPublicEntries(info, results);
}

function uncheckedPublicEntries(info) {
  return info.publicUrls.map(url => ({ url, configured: true, reachable: false, ms: null, httpStatus: null,
    state: 'unchecked', detail: '公网入口正在后台检测，本机服务与修复操作不受影响。' }));
}

export function mergePublicEntries(status, publicEntries) {
  const publicEntry = publicEntries[0] ?? { configured: false, reachable: false, ...publicDiagnosis(null) };
  const next = { ...status, publicEntries, publicEntry };
  if (next.state === 'healthy' && publicEntries.some(entry =>
    ['http-error', 'unexpected', 'not-ready'].includes(entry.state))) next.state = 'degraded';
  return { ...next, diagnostics: diagnostics(next) };
}

export function portListening(localUrl) {
  return new Promise((resolve) => {
    const url = new URL(localUrl);
    const socket = net.createConnection({ host: '127.0.0.1', port: Number(url.port) });
    const finish = (listening) => { socket.destroy(); resolve(listening); };
    socket.setTimeout(1000, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

export function summarize(service, local, tunnel, sshTunnel = {}, canonicalPublic = null) {
  if (service.conflict) return 'conflict';
  if (!service.running && (local.reachable || local.listening)) return 'unowned';
  if (local.reachable && local.body?.ok === true) {
    if (local.body.sessionReady === false || local.body.codex !== 'ready' || local.body.transport !== 'desktop' ||
      local.body.passwordConfigured !== true || (service.tunnelManaged && !tunnel.reachable) ||
      (sshTunnel.managed && !sshTunnel.ready) ||
      (sshTunnel.managed && canonicalPublic &&
        ['http-error', 'unexpected'].includes(canonicalPublic.state))) return 'degraded';
    return 'healthy';
  }
  return service.running ? 'degraded' : 'stopped';
}

export function externalEntry(result) {
  return Boolean(result?.reachable && result.body?.ok === true &&
    ['starting', 'ready', 'restarting', 'offline'].includes(result.body?.codex) &&
    typeof result.body?.transport === 'string');
}

export function diagnostics(status) {
  if (status.state === 'conflict') return ['系统服务属于另一个安装目录，请检查所选目录。'];
  if (status.state === 'unowned') return ['本机端口被其他服务占用，请先解决端口归属。'];
  if (status.state === 'stopped') return [];
  if (!status.backend.ready) return ['Remote 本地健康接口未就绪，请检查当前安装的服务错误日志。'];
  const messages = [];
  if (status.sessionReady === false && status.desktopDebug.targetReady) {
    messages.push('调试页面可达，但无法读取会话。正在重新连接 Desktop，请确认已安装新版 Remote 后端。');
  } else if (!status.desktop) {
    const address = `127.0.0.1:${status.desktopDebug.port}`;
    if (!status.desktopDebug.reachable) {
      messages.push(`普通启动的 Codex Desktop 没有开放调试端点 ${address}，因此 Remote 无法同步会话。可在管理器点击“重启 Codex 并恢复”；Remote 服务无需重启。`);
    } else if (!status.desktopDebug.targetReady) {
      messages.push(`调试端点 ${address} 可达，但未找到 Codex Desktop 页面，请确认端口配置及 Desktop 是否已加载。`);
    } else messages.push('Desktop 调试页面可达，但原生会话桥尚未连接；Remote 会自动重试。');
  }
  if (!status.passwordConfigured) messages.push('尚未设置 Remote 访问密码，请在安装目录运行 npm run set-password。');
  if (status.tunnel.managed && !status.tunnel.ready) messages.push('受管隧道尚未就绪，请检查隧道状态。');
  if (status.sshTunnel?.managed && !status.sshTunnel.ready) {
    messages.push(status.sshTunnel.error ||
      '受管 SSH 反向隧道未运行；国内入口会显示静态页面，但 API 与实时连接不可用。');
  }
  if (status.sshTunnel?.managed && status.publicEntry?.state === 'http-error' &&
      status.publicEntry.httpStatus === 502) {
    messages.push('主入口返回 HTTP 502；请检查反向 SSH 隧道及其服务端监听端口。');
  }
  for (const [index, entry] of (status.publicEntries || []).entries()) {
    if (['http-error', 'unexpected', 'not-ready'].includes(entry.state) &&
        !(index === 0 && status.sshTunnel?.managed && entry.httpStatus === 502)) {
      messages.push(`${index ? `备用入口 ${index}` : '主入口'}：${entry.detail}`);
    }
  }
  return messages;
}

export function startupReady(status, requireDesktop = true) {
  return status.service.running && !['conflict', 'unowned', 'stopped'].includes(status.state) &&
    status.backend.ready && status.passwordConfigured &&
    (!status.tunnel.managed || status.tunnel.ready) &&
    (!status.sshTunnel?.managed || status.sshTunnel.ready) &&
    (!requireDesktop || status.desktop);
}

export async function health(directory, execute = run, platform = process.platform, fetcher = fetch,
  { publicTimeout = 5000, includePublic = true, serviceCacheMs = 0, sshCacheMs = 0 } = {}) {
  const info = await installation(directory);
  const services = observeServices(info, execute, platform, serviceCacheMs, sshCacheMs);
  const publicPromise = includePublic ? probePublicEntries(info, fetcher, publicTimeout)
    : Promise.resolve(uncheckedPublicEntries(info));
  const [[service, sshTunnel], tunnelPort, local, listening, publicEntries] = await Promise.all([
    services,
    tunnelMetricsPort(info.root),
    probe(`${info.localUrl}/health`, true, fetcher),
    portListening(info.localUrl),
    publicPromise
  ]);
  const desktop = local.body?.sessionReady !== false && local.body?.codex === 'ready' && local.body?.transport === 'desktop';
  const [tunnel, ports] = await Promise.all([
    service.tunnelManaged && service.edgeRunning !== false
      ? probe(`http://127.0.0.1:${tunnelPort}/ready`, false, fetcher, 900) : { reachable: false },
    local.body?.ok === true && !desktop ? Promise.all(info.desktopDebugPorts.map(async port => {
      const result = await probe(`http://127.0.0.1:${port}/json/list`, true, fetcher, 800);
      return { port, reachable: result.reachable, targetReady: Array.isArray(result.body) &&
        result.body.some(target => target?.type === 'page' && target.url?.startsWith('app://-/index.html')) };
    })) : []
  ]);
  const debug = ports.find(p => p.targetReady) || ports.find(p => p.reachable);
  const publicEntry = publicEntries[0] ?? { configured: false, reachable: false, ...publicDiagnosis(null) };
  // Do not forward the binary path or any other health response fields.
  const status = { ...info, checkedAt: Date.now(), service,
    backend: { reachable: local.reachable, ready: local.body?.ok === true, ms: local.ms },
    desktop, sessionReady: local.body?.sessionReady ?? null,
    desktopDebug: debug || { port: info.desktopDebugPort, reachable: desktop, targetReady: desktop },
    passwordConfigured: local.body?.passwordConfigured === true,
    tunnel: { managed: Boolean(service.tunnelManaged), ready: tunnel.reachable },
    sshTunnel,
    publicEntries,
    publicEntry,
    state: summarize(service, { ...local, listening }, tunnel, sshTunnel, publicEntry) };
  return mergePublicEntries(status, publicEntries);
}

export async function control(directory, action, execute = run, platform = process.platform) {
  const info = await installation(directory);
  const status = await serviceStatus(info, execute, platform);
  if (status.conflict) throw new Error('The system service belongs to another installation.');
  if (action === 'Start' && !status.running) {
    if (await portListening(info.localUrl)) throw new Error('This port already has an unmanaged backend. Stop it before starting.');
  }
  const [file, args] = controlCommand(platform, info.root, action);
  await execute(file, args, { cwd: info.root, env: commandEnvironment(), timeout: 120_000 });
}
