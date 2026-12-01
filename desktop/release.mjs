import { assetEndpoints, releaseEndpoints } from './release-source.mjs';
export const versionPattern = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
async function cancelResponse(response) {
  try { await response?.body?.cancel?.(); } catch {}
}

export function compareVersions(a, b) {
  const x = versionPattern.exec(a); const y = versionPattern.exec(b);
  if (!x || !y) throw new Error('Unsupported version format.');
  for (let i = 1; i < 4; i++) if (+x[i] !== +y[i]) return +x[i] > +y[i] ? 1 : -1;
  return 0;
}

function completeRuntime(assets, version, platform, arch) {
  const hasPair = (target, cpu) => ['json', 'tar.gz'].every(extension => {
    const name = `codex-remote-runtime-${version}-${target}-${cpu}.${extension}`;
    const matches = assets.filter(asset => asset?.name === name);
    if (matches.length !== 1) return false;
    const [asset] = matches;
    if (!Number.isSafeInteger(asset.size) || asset.size <= 0 || !/^sha256:[\da-f]{64}$/.test(asset.digest)
      || extension === 'json' && asset.size > 8 * 1024 * 1024) return false;
    try { return assetEndpoints(asset)[1].endsWith(`/v${version}/${name}`); } catch { return false; }
  });
  if (platform === 'win32' && arch === 'x64' || platform === 'darwin' && arch === 'arm64') {
    return hasPair(platform, arch);
  }
  // Other supported source installs still need a published signed identity.
  return hasPair('win32', 'x64') || hasPair('darwin', 'arm64');
}

export async function latestRelease(installedVersion, fetcher = fetch, platform = process.platform, arch = process.arch) {
  let failure;
  for (const endpoint of releaseEndpoints) {
    let response;
    try {
      response = await fetcher(endpoint, { headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(15_000), redirect: 'error' });
      if (!response.ok) {
        throw new Error(`Release check failed (HTTP ${response.status}).`);
      }
      const data = await response.json();
      if (!versionPattern.test(data.tag_name) || data.draft || data.prerelease) throw new Error('Invalid stable release.');
      const version = data.tag_name.replace(/^v/, '');
      const available = compareVersions(version, installedVersion) > 0;
      if (available && !completeRuntime(Array.isArray(data.assets) ? data.assets : [], version, platform, arch)) {
        throw new Error('此版本的运行包或签名清单尚未发布完整，请稍后重新检查。');
      }
      return { version, tag: data.tag_name,
        notes: String(data.body || '').slice(0, 16_000),
        assets: Array.isArray(data.assets) ? data.assets.map(({ name, size, digest, browser_download_url }) =>
          ({ name, size, digest, browser_download_url })) : [],
        available };
    } catch (error) {
      // A malformed response can leave a custom fetcher's body open. Release
      // source fallback must release it before trying the next endpoint.
      await cancelResponse(response);
      failure = error;
    }
  }
  throw failure;
}

