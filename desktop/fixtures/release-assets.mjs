export function releaseAssets(version) {
  return [['win32', 'x64'], ['darwin', 'arm64']].flatMap(([platform, arch]) =>
    ['json', 'tar.gz'].map(ext => {
      const name = `codex-remote-runtime-${version}-${platform}-${arch}.${ext}`;
      return { name, size: 42, digest: 'sha256:' + '1'.repeat(64),
        browser_download_url: `https://github.com/CoralFlower325/Codex-remote/releases/download/v${version}/${name}` };
    }));
}
