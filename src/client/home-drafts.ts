import { v5 as fingerprint } from 'uuid';
import { pathKey } from './project-roots';
import type { createComposerDrafts, ComposerDraft } from './composer-drafts';
import type { ProjectInfo } from './types';

const destinationKey = 'codex-remote:home-destination:v1';
export interface HomeDestination { projectId: string; cwd: string }

export function readHomeDestination(): HomeDestination {
  try {
    const value = JSON.parse(sessionStorage.getItem(destinationKey) ?? 'null');
    if (value && typeof value.projectId === 'string' && value.projectId && typeof value.cwd === 'string') {
      return { projectId: value.projectId, cwd: value.cwd };
    }
  } catch { /* A missing destination must never select an arbitrary project. */ }
  return { projectId: '', cwd: '' };
}

export function rememberHomeDestination(value: HomeDestination) {
  try { sessionStorage.setItem(destinationKey, JSON.stringify(value)); } catch { /* Keep it in memory. */ }
}

export function homeDraftKey({ projectId, cwd }: HomeDestination) {
  return projectId ? `home:${fingerprint(JSON.stringify([projectId, pathKey(cwd)]), fingerprint.URL)}` : 'home';
}

export function homeProject({ projectId, cwd }: HomeDestination, projects: ProjectInfo[]) {
  return projects.find(project => project.id === projectId && project.roots.some(root => root.path === cwd));
}

export function hasHomeContent(draft: ComposerDraft) {
  return Boolean(draft.text || draft.attachments.length || draft.skills.length);
}

export function moveHomeDraft(drafts: ReturnType<typeof createComposerDrafts>, from: string, to: string) {
  if (from === to) return;
  const source = drafts.open(from);
  const target = drafts.open(to);
  const previous = source.get();
  if (previous.sending || target.get().sending || previous.attachments.some(entry => entry.status)) {
    throw new Error('请先处理原草稿的附件或等待发送完成。');
  }
  if (hasHomeContent(target.get())) throw new Error('目标项目已有草稿，请先处理当前内容。原草稿仍在原项目。');
  target.update(() => previous);
  source.update(() => ({ text: '', skills: [], attachments: [], sending: false }));
}
