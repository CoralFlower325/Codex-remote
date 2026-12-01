import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { releaseRepository } from '../desktop/release-identity.mjs';
import { signedFixture } from './test-release-signing.mjs';
import { attachCandidates, channelForTag, expectedFiles, pendingAssets, readCandidates } from './attach-release-assets.mjs';

const roots = [];
afterEach(async () => { for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true }); });
const temp = async () => { const root = await fs.mkdtemp(path.join(os.tmpdir(), 'remote-release-check-')); roots.push(root); return root; };
const commit = 'a'.repeat(40), version = '1.2.3', runtime = 'v' + version, manager = 'manager-v' + version;
const sha = content => createHash('sha256').update(content).digest('hex');

async function runtimeFiles() {
  const root = await temp(), keys = {};
  for (const [platform,arch] of [['win32','x64'],['darwin','arm64']]) {
    const dir = path.join(root, platform === 'win32' ? 'Windows' : 'macOS');
    await fs.mkdir(dir);
    const name = 'codex-remote-runtime-' + version + '-' + platform + '-' + arch;
    const content = Buffer.from(platform + arch);
    const proof = signedFixture({ format: 1, repository: releaseRepository, version, platform, arch, commit,
      archive: { size: content.length, sha256: sha(content) } });
    Object.assign(keys, proof.keys);
    await fs.writeFile(path.join(dir, name + '.json'), JSON.stringify(proof.signed));
    await fs.writeFile(path.join(dir, name + '.tar.gz'), content);
  }
  return { root, keys };
}

describe('validated independent release attachment', () => {
  it('requires every signed archive and matches the tag commit, key and archive bytes', async () => {
    const { root, keys } = await runtimeFiles();
    expect((await readCandidates(root, runtime, commit, keys)).map(item => item.name)).toEqual(expectedFiles('runtime', version));
    await expect(readCandidates(root, runtime, 'b'.repeat(40), keys)).rejects.toThrow('tag, platform or archive');
    await expect(readCandidates(root, runtime, commit, {})).rejects.toThrow();
    const archive = path.join(root, 'macOS', expectedFiles('runtime', version).at(-1));
    await fs.writeFile(archive, 'damaged');
    await expect(readCandidates(root, runtime, commit, keys)).rejects.toThrow('tag, platform or archive');
    await fs.unlink(archive);
    await expect(readCandidates(root, runtime, commit, keys)).rejects.toThrow('incomplete');
  });
  it('accepts only all three nonempty manager packages and rejects alternate release channels', async () => {
    const root = await temp();
    const names = expectedFiles('manager', version);
    for (const os of ['Windows', 'macOS']) await fs.mkdir(path.join(root, os));
    const installedPath = name => path.join(root, name.endsWith('.exe') ? 'Windows' : 'macOS', name);
    for (const name of names) await fs.writeFile(installedPath(name), name);
    expect((await readCandidates(root, manager, commit)).map(item=>item.name)).toEqual(names);
    await fs.writeFile(path.join(root, 'unexpected.exe'), 'other');
    await expect(readCandidates(root, manager, commit)).rejects.toThrow('Unexpected');
    await fs.unlink(path.join(root, 'unexpected.exe'));
    const misplaced = path.join(root, 'Windows', names[1]);
    await fs.rename(installedPath(names[1]), misplaced);
    await expect(readCandidates(root, manager, commit)).rejects.toThrow('incomplete');
    await fs.rename(misplaced, installedPath(names[1]));
    await fs.writeFile(installedPath(names[0]), '');
    await expect(readCandidates(root, manager, commit)).rejects.toThrow('size');
    for (const bad of ['main','manager-v1.0', 'v1.0.0-beta','v01.0.0']) expect(() => channelForTag(bad)).toThrow();
  });
  it('never replaces same-name assets, mutates published pages or changes a prerelease', async () => {
    const file = { name:'manager.exe',file:'local.exe',size:2,digest:'sha256:'+sha('ok') };
    const asset = { ...file, state:'uploaded' };
    const release = { tagName:manager, isDraft:false, isPrerelease:false, assets:[asset] };
    const upload = vi.fn();
    expect(await attachCandidates(manager, [file], () => release, upload)).toBe(0);
    for (const state of [{isDraft:false,assets:[]},{isPrerelease:true},{tagName:runtime},
      {isDraft:true,assets:[{ ...asset, digest:'other' }]},{isDraft:true,assets:[asset,asset]},
      {isDraft:true,assets:[{ ...asset, state:'starter' }]}]) {
      await expect(attachCandidates(manager, [file], () => ({ ...release,...state }), upload)).rejects.toThrow();
    }
    expect(upload).not.toHaveBeenCalled();
  });
  it('resumes only missing draft assets, verifies the response and never replays an uncertain upload', async () => {
    const names = expectedFiles('manager', version);
    const files = names.map(name => ({ name, file:'/tmp/'+name, size:7, digest:'sha256:'+sha(name) }));
    const assets = files.map(file=>({...file,state:'uploaded'}));
    let published = assets.slice(0,1);
    const getRelease = () => ({ tagName:manager, isDraft:true, isPrerelease:false, assets:published });
    const upload = vi.fn(async pending => {
      expect(pending).toEqual(files.slice(1).map(file=>file.file));
      published = assets; throw new Error('network after GitHub accepted');
    });
    expect(await attachCandidates(manager,files,getRelease,upload)).toBe(2);
    expect(await attachCandidates(manager,files,getRelease,upload)).toBe(0);
    expect(upload).toHaveBeenCalledOnce();
    published = [];
    const partial = vi.fn(async () => { published = assets.slice(0,1); throw new Error('interrupted'); });
    await expect(attachCandidates(manager,files,getRelease,partial)).rejects.toThrow('interrupted');
    expect(partial).toHaveBeenCalledOnce();
    expect(pendingAssets(manager,files,getRelease()).length).toBe(2);
  });
});
