// A gateway failure can implicate one managed route. A client DNS failure,
// timeout, auth challenge or wrong origin is not authority to restart anything.
export function routeFor(status, index) {
  if (status.sshTunnel?.managed && index === 0) return 'SshTunnel';
  return status.tunnel?.managed ? 'Tunnel' : null;
}

export function faults(status) {
  if (!status?.service?.enabled || ['conflict', 'unowned'].includes(status.state)) return [];
  const reasons = new Map();
  const ssh = status.sshTunnel;
  const cloud = status.tunnel;
  if (!status.service.running || !status.backend.ready) reasons.set('Server', 'local');
  else if (!status.desktop) reasons.set(status.desktopDebug.targetReady ? 'Server' : 'Desktop', 'bridge');
  if (cloud.managed && !cloud.ready && status.service.tunnelEnabled !== false) reasons.set('Tunnel', 'local');
  if (ssh?.managed && ssh.enabled && !ssh.conflict && !ssh.error && !ssh.ready) reasons.set('SshTunnel', 'local');
  if (status.backend.ready && status.desktop) {
    const entries = status.publicEntries || [];
    for (const [index, entry] of entries.entries()) {
      const route = routeFor(status, index);
      if (!route || reasons.has(route) || ![502, 503, 504, 521, 522, 523, 524, 530].includes(entry.httpStatus)) continue;
      if (route === 'SshTunnel' && (!ssh.enabled || ssh.conflict || ssh.error)) continue;
      if (route === 'Tunnel' && status.service.tunnelEnabled === false) continue;
      if (!entries.some((other, i) => other.reachable && routeFor(status, i) === route)) reasons.set(route, 'gateway');
    }
  }
  return [...reasons].map(([target, reason]) => ({ target, reason }));
}

export function createWatchdog() {
  const failures = new Map();
  let root;
  return {
    reset() { failures.clear(); },
    observe(status, now = Date.now()) {
      if (status.root !== root) { failures.clear(); root = status.root; }
      const current = faults(status);
      const plan = [];
      for (const [target, record] of failures) {
        if (!current.some(f => f.target === target)) {
          record.count = 0;
          if (now >= record.next) failures.delete(target);
        }
      }
      for (const { target, reason } of current) {
        const record = failures.get(target) || { count: 0, next: 0, attempts: 0 };
        if (record.reason !== reason) record.count = 0;
        record.reason = reason;
        failures.set(target, record);
        // Give the bridge and the native edge supervisor time to recover first.
        const threshold = target === 'Tunnel' && status.service.edgeRunning ? 5 : reason === 'local' ? 2 : 3;
        if (++record.count < threshold || now < record.next) continue;
        record.next = now + Math.min(300_000, 30_000 * 2 ** record.attempts++);
        record.count = 0;
        plan.push(target);
      }
      return plan;
    }
  };
}

export function recoverySummary(status) {
  if (!status.service.running || !status.backend.ready) return '本地服务未就绪，请查看服务日志。';
  if (!status.desktop) return status.desktopDebug.targetReady
    ? 'Desktop 可达，但会话读取未恢复。请检查两端版本及服务日志。'
    : 'Desktop 同步未恢复，请检查调试端口或手动恢复 Codex。';
  if (!status.passwordConfigured) return '请先设置 Remote 访问密码。';
  const entries = status.publicEntries || [];
  const good = entries.filter(entry => entry.reachable).length;
  const bad = entries.filter(entry => !entry.reachable && entry.state !== 'unknown' && entry.state !== 'unchecked');
  const missing = [status.tunnel.managed && !status.tunnel.ready && 'Cloudflare',
    status.sshTunnel?.managed && !status.sshTunnel.ready && 'SSH'].filter(Boolean);
  if (missing.length) return `${missing.join('、')} 隧道未就绪。`;
  if (!entries.length) return '本地服务已就绪，未配置公网入口。';
  if (good === entries.length) return `本机检查通过，${good} 个公网入口均可达。`;
  return `${good}/${entries.length} 个公网入口可达。${bad[0]?.detail || '其余入口待确认，请检查网络或代理后复检。'}`;
}
