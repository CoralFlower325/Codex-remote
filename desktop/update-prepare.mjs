import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { run } from './process.mjs';
import { installation, commandEnvironment } from './controller.mjs';
import { createUpdateProgress, updateError } from './update-progress.mjs';
import { assertManifestRuntimeNode, runtimeNames, runtimeNodeAbi, validateManifest,
  downloadAsset, unpackRuntime, sourceHash } from './runtime-package.mjs';
import { pendingUpdate } from './update-transaction.mjs';
import { compareVersions, versionPattern } from './release.mjs';
import { verifyRelease } from './release-signature.mjs';
import { regularFile, planFiles, hash, buildFileNames, runtimeNode, nodeToolchain,
  withNetworkRetry, removePreparation, mergeBuildInputs, installDependencies, npmCommand } from './update-inputs.mjs';

import { releaseRepository } from './release-identity.mjs';
// Only build inputs from the explicitly withdrawn 0.3.0 adapter qualify.
const withdrawnInputs = new Set([
  'scripts/build-desktop-shim.mjs', 'scripts/check-desktop-shim.mjs',
  'src/server/app-server-bridge.ts', 'src/server/app-server-bridge.test.ts', 'src/server/desktop-shim.ts',
  'src/server/remote-automations.ts', 'src/server/remote-automations.test.ts'
]);
const repository = `https://github.com/${releaseRepository}.git`;

// Preparation is side-effect free for the live installation: fetch, compare and
// build in an isolated directory before any service is stopped.
export async function prepareUpdate(directory, release, progress, execute = run, options = {}) {
  const info = await installation(directory);
  if (await pendingUpdate(info.root)) throw new Error('检测到未完成更新，请先恢复旧版。');
  if (!versionPattern.test(release.tag) || compareVersions(release.tag, info.version) <= 0) {
    throw new Error('没有可安装的新版本，请重新检查版本。');
  }
  const stage = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-remote-update-'));
  const report = createUpdateProgress(progress);
  const sourceFallback = (reason) => {
    const detail = `${reason}将使用隔离源码构建以保留现有行为。`;
    report.note(detail);
    report.output(`${detail}\n`);
  };
  let cache;
  try {
    const names = runtimeNames(release.version);
    const manifestAsset = release.assets?.find((asset) => asset.name === names.manifest);
    const archiveAsset = release.assets?.find((asset) => asset.name === names.archive);
    const identityAsset = manifestAsset ?? release.assets?.find(asset =>
      /^codex-remote-runtime-[\d.]+-(?:win32|darwin)-(?:x64|arm64)\.json$/.test(asset.name));
    if (!identityAsset || identityAsset.size > 8 * 1024 * 1024) throw new Error('正式签名清单尚未发布完整，已阻止未认证更新。');
    const identityFile = path.join(stage, 'release-identity.json');
    report.start('fetch');
    await withNetworkRetry(async () => {
      await fs.rm(identityFile, { force: true });
      await downloadAsset(identityAsset, identityFile, options);
    }, report);
    const identity = verifyRelease(JSON.parse(await fs.readFile(identityFile, 'utf8')), options.trustedKeys);
    if (identity.repository !== releaseRepository || identity.version !== release.version ||
        !/^[a-f0-9]{40}$/.test(identity.commit)) throw new Error('签名版本与所选发布不匹配。');
    if (manifestAsset || archiveAsset) {
      if (!manifestAsset || !archiveAsset) throw new Error('当前平台的运行包尚未发布完整，请稍后重新检查更新。');
      // A platform manifest is the signed release identity we just verified.
      const manifest = validateManifest(identity, release);
      report.finish('fetch');
      report.start('compare');
      const baseline = manifest.baselines[info.version];
      if (baseline) {
        const plan = [];
        const inputs = [];
        const custom = new Set();
        const names = new Set([...Object.keys(baseline), ...Object.keys(manifest.sources)]);
        for (const relative of names) {
          const local = await regularFile(info.root, relative);
          const localHash = local ? sourceHash(local) : null;
          const before = baseline[relative] || null;
          const after = manifest.sources[relative] || null;
          inputs.push({ relative, before: hash(local) });
          // Already applied target files are not local customizations. Keep
          // their input hashes so edits during preparation still block install.
          if (localHash === after) continue;
          if (localHash !== before && /^(?:src\/|public\/|scripts\/|package(?:-lock)?\.json$|tsconfig|vite)/.test(relative)) {
            custom.add(relative);
          }
          if (before === after) continue;
          const preserve = localHash !== before;
          if (preserve && !/^(?:AGENTS\.md|CLAUDE\.md|README(?:\.[\w-]+)?\.md|docs\/.+\.md)$/.test(relative)) {
            custom.add(relative);
          }
          plan.push({ relative, remove: !after, before: hash(local), ...(preserve ? { preserve: true } : {}) });
        }
        // An untracked local build input must also retain its behavior.
        const runtimeFiles = await buildFileNames(info.root);
        for (const relative of runtimeFiles) {
          if (names.has(relative)) continue;
          const withdrawn = withdrawnInputs.has(relative) && compareVersions(info.version, '0.3.1') >= 0
            && manifest.baselines['0.3.0']?.[relative];
          const bytes = withdrawn ? await regularFile(info.root, relative) : null;
          if (bytes && sourceHash(bytes) === withdrawn) {
            // installUpdate backs this up and rechecks the exact bytes before removal.
            plan.push({ relative, remove: true, before: hash(bytes) });
          } else custom.add(relative);
        }
        if (!custom.size) {
          const tools = await runtimeNode(execute);
          assertManifestRuntimeNode(manifest, runtimeNodeAbi(tools.version, tools.modules));
          report.finish('compare');
          report.start('runtime');
          const archive = path.join(stage, 'runtime.tar.gz');
          if (archiveAsset.size !== manifest.archive.size || archiveAsset.digest !== `sha256:${manifest.archive.sha256}`) {
            throw new Error('Release 与运行包清单的校验值不一致。');
          }
          await withNetworkRetry(async () => {
            await fs.rm(archive, { force: true });
            await downloadAsset(archiveAsset, archive, { ...options,
              progress: (loaded, total) => report.download(loaded, total) });
          }, report);
          report.finish('runtime');
          report.start('unpack');
          const payload = path.join(stage, 'payload');
          await unpackRuntime(archive, payload, manifest);
          const pkg = JSON.parse(await fs.readFile(path.join(payload, 'package.json'), 'utf8'));
          if (pkg.name !== 'codex-remote' || pkg.version !== release.version) throw new Error('Release version mismatch.');
          await execute(tools.node, ['scripts/check-runtime.mjs'], { cwd: payload, env: tools.env, timeout: 30_000, onLine: report.output });
          report.finish('unpack');
          return { info, stage, payload, plan, inputs, runtimeFiles, tools, commit: manifest.commit, release, execute, report, mode: 'runtime' };
        }
        const paths = [...custom].sort().slice(0, 8)
          .map((relative) => relative.replace(/[\x00-\x1f\x7f]/g, '?').slice(0, 160));
        sourceFallback(`检测到本机源码定制：${paths.join('、')}${custom.size > 8 ? `（另有 ${custom.size - 8} 项）` : ''}。`);
      } else sourceFallback(`安装版本 ${info.version} 不在运行包基线中。`);
    } else sourceFallback(`此版本未提供 ${process.platform}/${process.arch} 的运行包。`);
    report.start('fetch');
    const git = (args) => execute('git', ['-C', stage, ...args], { env: commandEnvironment(), timeout: 180_000 });
    await git(['init']);
    await git(['remote', 'add', 'origin', repository]);
    await withNetworkRetry(() => execute('git', ['-C', stage, 'fetch', '--depth=1', 'origin',
      `refs/tags/${release.tag}:refs/tags/${release.tag}`,
      `refs/tags/v${info.version}:refs/tags/v${info.version}`],
    { env: commandEnvironment(), timeout: 180_000, onLine: report.output }), report);
    await git(['checkout', '--detach', release.tag]);
    const commit = await git(['rev-parse', 'HEAD']);
    if (commit.trim() !== identity.commit) throw new Error('源码提交与发布者签名不一致，已阻止更新。');
    const pkg = JSON.parse(await fs.readFile(path.join(stage, 'package.json'), 'utf8'));
    if (pkg.name !== 'codex-remote' || pkg.version !== release.version) throw new Error('Release version mismatch.');
    report.finish('fetch');
    report.start('compare');
    const files = (await git(['diff', '--name-only', '--no-renames', `v${info.version}`, release.tag])).split('\n').filter(Boolean);
    // Read only public source files. Runtime data never enters the update plan.
    const readBase = async (file) => {
      const exists = await git(['ls-tree', '--name-only', `v${info.version}`, '--', file]);
      if (!exists) return null;
      return Buffer.from(await execute('git', ['-C', stage, 'show', `v${info.version}:${file}`],
        { env: commandEnvironment(), timeout: 30_000, raw: true }));
    };
    // Binary-safe git blobs are read separately, with no trimming or transcoding.
    const plan = await planFiles(info.root, stage, files, readBase);
    const retained = plan.filter((item) => item.preserve);
    if (retained.length) report.note(`将保留 ${retained.length} 份本机文档，并保存新版副本供对照。`);
    for (const item of plan) item.before = hash(await regularFile(info.root, item.relative));
    const inputs = await mergeBuildInputs(info.root, stage, plan);
    const tools = await nodeToolchain(execute);
    cache = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-remote-npm-'));
    // CLI configuration wins over project/user npmrc. The environment also
    // carries the same cache into lifecycle scripts and nested npm commands.
    for (const key of Object.keys(tools.env)) {
      if (key.toLowerCase() === 'npm_config_cache') delete tools.env[key];
    }
    tools.cache = cache;
    tools.env.npm_config_cache = cache;
    tools.env.npm_config_update_notifier = 'false';
    report.finish('compare');
    report.start('dependencies');
    await installDependencies(tools, stage, execute, report);
    report.finish('dependencies');
    for (const [key, args] of [['typecheck', ['run', 'typecheck']], ['test', ['test']], ['build', ['run', 'build']]]) {
      report.start(key);
      await execute(...npmCommand(tools, args, stage, report.output));
      report.finish(key);
    }
    report.start('offline');
    await installDependencies(tools, stage, execute, report, true);
    report.finish('offline');
    return { info, stage, plan, inputs, tools, commit, release, execute, report, mode: 'source' };
  } catch (error) {
    const cleaned = await removePreparation(stage, cache);
    const message = `${updateError(error)}\n尚未安装新版本，原有服务和文件保持原状。`;
    report.terminal('failed', '更新准备未完成',
      message + (cleaned ? '' : '\n部分临时文件未能清理，可稍后重试。'), error);
    throw new Error(message, { cause: error });
  }
}

