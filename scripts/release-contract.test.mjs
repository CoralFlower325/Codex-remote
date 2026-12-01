import { describe, expect, it } from 'vitest';
import { expectedFiles } from './attach-release-assets.mjs';
import { releaseLinks, syncReadme } from './sync-release-docs.mjs';
import { validateReleaseContract } from './release-contract.mjs';

function state() {
  const published = { remote: '0.2.24', manager: '0.2.3' };
  const links = releaseLinks(published);
  const table = `| Project | [**0.2.24**](${links.remote}) | runtime |
| Host | [**0.2.3**](${links.manager}) | installers |`;
  const guide = 'Remote 0.2.24 / Manager 0.2.3. [Downloads](update-downloads.md).';
  return {
    published,
    remoteVersion: '0.2.25',
    managerVersion: '0.2.4',
    locks: {
      'package-lock.json': { version: '0.2.25', packages: { '': { version: '0.2.25' } } },
      'desktop/package-lock.json': { version: '0.2.4', packages: { '': { version: '0.2.4' } } }
    },
    notes: "version: '0.2.25'\n管理器 0.2.4",
    docs: {
      'README.md': table,
      'README.zh-CN.md': table,
      'docs/guide.md': guide,
      'docs/guide.zh-CN.md': guide,
      'docs/desktop-manager.md': guide,
      'docs/desktop-manager.zh-CN.md': guide,
      'docs/maintainer-handoff.md': `[R](${links.remote}) [M](${links.manager})`,
      'docs/update-downloads.md': expectedFiles('manager', published.manager).map(name =>
        `[file](${links.manager.replace('/tag/', '/download/')}/${name})`).join('\n')
    },
    trustedKeyCount: 1,
    runtimeWorkflow: 'secrets.RELEASE_SIGNING_KEY',
    indexCrLfTypeScript: []
  };
}

describe('release contract', () => {
  it('accepts complete aligned metadata and rejects current-version drift', () => {
    expect(validateReleaseContract(state(), 'v0.2.25')).toEqual([]);
    const drifted = state();
    drifted.docs['docs/guide.md'] = 'Remote 0.2.23 pairs';
    expect(validateReleaseContract(drifted)).toContain(
      'docs/guide.md missing published component versions by the downloads link');
  });

  it('validates each tag against its own source and keeps binary links on the published version', () => {
    const s = state();
    expect(validateReleaseContract(s, 'manager-v0.2.4')).toEqual([]);
    expect(validateReleaseContract(s, 'manager-v0.2.25')).not.toEqual([]);
    s.docs['docs/update-downloads.md'] = s.docs['docs/update-downloads.md'].replace(/\.dmg\)/, '.exe)');
    expect(validateReleaseContract(s).some(message => message.includes('Missing official manager download:'))).toBe(true);
  });

  it('updates only the two release cells; preserves historical links, spelling and CRLF', () => {
    const s = state();
    const history = '[old](https://example.invalid/releases/tag/v0.1.0)';
    const before = s.docs['README.md'].replaceAll('\n', '\r\n') + '\r\n\r\n' + history;
    const next = syncReadme(before, { remote: '0.3.0', manager: '0.2.5' });
    expect(next).toContain('**0.3.0**');
    expect(next).toContain('/releases/tag/manager-v0.2.5');
    expect(next.endsWith(history)).toBe(true);
    expect(next.split('\r\n')).toHaveLength(before.split('\r\n').length);
    expect(syncReadme(next, { remote: '0.3.0', manager: '0.2.5' })).toBe(next);
    expect(() => syncReadme(before + '\n' + before, s.published)).toThrow('Duplicate');
    expect(() => syncReadme('No stable release table', s.published)).toThrow('Missing');
  });

  it('rejects tag, lock, release-note and signing drift', () => {
    const invalid = state();
    invalid.locks['package-lock.json'].version = '0.2.24';
    invalid.notes = "version: '0.2.24'\n管理器 0.2.3";
    invalid.trustedKeyCount = 0;
    invalid.runtimeWorkflow = '';
    invalid.indexCrLfTypeScript = ['src/client/example.test.ts'];
    expect(validateReleaseContract(invalid, 'v0.2.26')).toEqual(expect.arrayContaining([
      'package-lock.json version mismatch',
      'Release notes do not cover the source version',
      'No publisher trust root',
      'TypeScript files must use LF in the Git index: src/client/example.test.ts',
      'Release tag v0.2.26 does not match package version 0.2.25'
    ]));
  });
});
