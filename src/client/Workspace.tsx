import {
  CircleAlert,
  Menu,
  PanelRight,
  PanelLeft,
  PanelBottom,
  SlidersHorizontal,
  Info,
  MoreHorizontal,
  Pencil,
  Archive,
  ArchiveRestore,
  Check,
  X
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { api } from './api';
import { UnconfirmedActions } from './components/UnconfirmedActions';
import { ComposerDrafts, createBrowserComposerDrafts } from './components/ComposerDrafts';
import { Inspector } from './components/Inspector';
import { WorkspacePanels } from './components/WorkspacePanels';
import { Sidebar } from './components/Sidebar';
import { CommandDialog, type CommandDialogState } from './components/CommandDialog';
import { displayThreadTitle } from './remote-state';
import { useRemote } from './useRemote';
import type { ComposerAttachment, SkillInfo, WorkspaceBootstrap } from './types';
import { findModelInfo, modelDisplayName, reasoningLabel, reasoningOptionsForModel } from './workspace-model';
import { collaborationMode, slashCommands, type SlashCommandId } from './slash-commands';
import { permissionLabel } from '../shared/permissions';
import type { ChatInput } from './queued-messages';
import { PreviewLinks } from './components/PreviewLinks';
import { SubagentsContext } from './components/Subagents';
import { useSubagentChats } from './useSubagentChats';
import { subagentChatStatus, type Subagent } from './subagents';
import './subagents.css';
import type { PreviewTarget } from '../shared/file-preview';
import { markStartup } from './startup';
import { unlinkDeviceNotifications } from './push-notifications';
import { toggleInspectorLauncher, type InspectorView } from './inspector-state';
import { SummaryPanel } from './components/SummaryPanel';
import { useSideChats } from './useSideChats';
import { useWorkspaceLocation } from './useWorkspaceLocation';
import { ProjectRootPicker } from './components/ProjectRootPicker';
import { readProjectRoots, rememberProjectRoot, selectedProjectRoot, threadProject } from './project-roots';
import { clearComposerDraftContext, sendTransferredComposerDraft, type ComposerInput } from './composer-drafts';
import { clearActionIntents } from './action-intents';
import { projectRemoteViews } from './remote-contracts';
import {
  hasHomeContent, homeDraftKey, homeProject, moveHomeDraft, readHomeDestination, rememberHomeDestination
} from './home-drafts';
import { HomeView } from './components/HomeView';
import { fastTier, resolveSpeed, tierLabel, tierPatch, type ComposerSpeed, type SpeedChoice } from './service-tier';
import { createThreadSession, type ThreadSession } from './thread-session';
import { ThreadScreen } from './components/ThreadScreen';
import { useResponsiveLayout } from './useResponsiveLayout';
import {
  EMPTY_DESKTOP_MODEL_DEFAULTS,
  newThreadEffortLabel,
  newThreadControlModelLabel,
  newThreadModelLabel,
  newThreadOverrides,
  newThreadSelection
} from './new-thread-defaults';
import './styles/audit-followup.css';

interface WorkspaceProps {
  authenticated: boolean;
  onAuthExpired: (notice?: string) => void;
  bootstrap: WorkspaceBootstrap | null;
  bootstrapRequest?: Promise<WorkspaceBootstrap | null> | undefined;
  startupError?: string | null;
  onStartupRetry?: () => void;
}
const TerminalPanel = lazy(() => import('./components/TerminalPanel'));

export function Workspace({ authenticated, onAuthExpired, bootstrap, bootstrapRequest,
  startupError, onStartupRetry }: WorkspaceProps) {
  const remote = useRemote({ authenticated, onAuthExpired, bootstrap, bootstrapRequest });
  const views = projectRemoteViews(remote);
  const [composerDrafts] = useState(createBrowserComposerDrafts);
  useEffect(() => { markStartup('shell'); }, []);
  const layout = useResponsiveLayout();
  const [search, setSearch] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const titleTrigger = useRef<HTMLButtonElement>(null);
  const [inspectorTab, setInspectorTab] = useState('');
  const [toolRequest, setToolRequest] = useState(0);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorView, setInspectorView] = useState<InspectorView>('changes');
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [destination, setDestination] = useState(readHomeDestination);
  const [previousDraft, setPreviousDraft] = useState<{ key: string; name: string } | null>(null);
  const selectedProjectId = destination.projectId;
  const homeKey = homeDraftKey(destination);
  const [projectRoots, setProjectRoots] = useState(() => readProjectRoots());
  const [changingRoot, setChangingRoot] = useState(false);
  const [terminalRootRequest, setTerminalRootRequest] = useState<string | null>(null);
  const [newTaskModel, setNewTaskModel] = useState('');
  const [newTaskEffort, setNewTaskEffort] = useState('');
  const [newSpeed, setNewSpeed] = useState<SpeedChoice>('follow');
  const [speedSelection, setSpeedSelection] = useState<{ id: string; choice: SpeedChoice } | null>(null);
  const [newTaskPermissions, setNewTaskPermissions] = useState('');
  const [composerFocusRequest, setComposerFocusRequest] = useState(0);
  const [taskMenuOpen, setTaskMenuOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState<string | null>(null);
  const [newTaskMode, setNewTaskMode] = useState<'default' | 'plan'>('default');
  const pendingPlans = useRef(new Map<string, {
    turnId: string; mode: 'default' | 'plan'; model: string; effort: string; title: string;
  }>());
  const [planRevision, refreshPlans] = useState(0);
  const [commandDialog, setCommandDialog] = useState<CommandDialogState | null>(null);
  const [commandNotice, setCommandNotice] = useState<string | null>(null);
  const [archiveNotice, setArchiveNotice] = useState<{ threadId: string; archived: boolean; busy: boolean } | null>(null);
  const [sideChatRequest, setSideChatRequest] = useState<{ id: number; input?: ChatInput; chatId?: string } | null>(null);
  const sideChats = useSideChats(remote.chatTransport, remote.connected);
  const [summaryPinned, setSummaryPinned] = useState(() => {
    try { return localStorage.getItem('summary-panel-pinned') === 'true'; } catch { return false; }
  });
  const [summaryOverlayOpen, setSummaryOverlayOpen] = useState(false);
  const changeMobileSidebar = useCallback((open: boolean) => {
    if (open) {
      setTaskMenuOpen(false);
      setInspectorOpen(false);
      setSummaryOverlayOpen(false);
    }
    setSidebarOpen(open);
  }, []);
  useEffect(() => {
    if (!sideChats.adoptionRequest) return;
    setSideChatRequest({
      id: sideChats.adoptionRequest.id,
      chatId: sideChats.adoptionRequest.chatId
    });
    setInspectorOpen(true);
    setSummaryOverlayOpen(false);
  }, [sideChats.adoptionRequest]);
  const mainRef = useRef<HTMLElement>(null);
  const [mainWidth, setMainWidth] = useState(0);
  const summaryInline = layout === 'desktop' && mainWidth >= 1096;
  const summaryOpen = !inspectorOpen && Boolean(remote.activeThread) && (summaryInline ? summaryPinned : summaryOverlayOpen);
  const [draftRequest, setDraftRequest] = useState<{ threadId: string; id: number; text: string } | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => { if (entry) setMainWidth(entry.contentRect.width); });
    if (mainRef.current) observer.observe(mainRef.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { setSummaryOverlayOpen(false); }, [remote.activeThreadId, summaryInline]);
  useEffect(() => { setDraftRequest(null); }, [remote.activeThreadId]);
  function closeSummary() {
    if (summaryInline) {
      setSummaryPinned(false);
      try { localStorage.setItem('summary-panel-pinned', 'false'); } catch { /* Keep the control usable. */ }
    }
    setSummaryOverlayOpen(false);
  }
  function insertSummaryDraft(text: string) {
    if (!remote.activeThreadId) return;
    setDraftRequest(previous => ({ threadId: remote.activeThreadId!, id: (previous?.id ?? 0) + 1, text }));
    setSummaryOverlayOpen(false);
  }
  const [previewRequest, setPreviewRequest] = useState<{ id: number; target: PreviewTarget } | null>(null);
  const navigate = useWorkspaceLocation({
    mobile: layout === 'mobile', inspectorOpen, setInspectorOpen,
    authenticated, activeThreadId: remote.activeThreadId, showArchived: remote.showArchived,
    openThread: remote.openThread, closeThread: remote.closeThread, toggleArchived: remote.toggleArchived,
    onError: error => remote.setLastError(error instanceof Error ? error.message : String(error))
  });
  const subagentChats = useSubagentChats(remote.chatTransport, remote.connected, remote.activeThread?.id);
  const [selectedSubagent, setSelectedSubagent] = useState<{ id: number; threadId: string } | null>(null);
  const openSubagent = useCallback((agent: Subagent) => {
    subagentChats.open(agent);
    setSelectedSubagent(previous => ({ id: (previous?.id ?? 0) + 1, threadId: agent.threadId }));
    setInspectorOpen(true);
    setSummaryOverlayOpen(false);
  }, [subagentChats.open]);
  const subagentsContext = useMemo(() => ({ open: openSubagent,
    states: Object.fromEntries(subagentChats.chats.map(chat => [chat.id, subagentChatStatus(chat)])),
    threads: [...remote.threads, ...subagentChats.directory, ...subagentChats.chats.flatMap(chat => chat.thread ? [chat.thread] : [])]
  }), [openSubagent, remote.threads, subagentChats.directory, subagentChats.chats]);
  const openPreview = useCallback((target: PreviewTarget) => {
    setPreviewRequest(previous => ({ id: (previous?.id ?? 0) + 1, target }));
    setInspectorOpen(true);
    setSummaryOverlayOpen(false);
  }, []);

  const activeThread = remote.activeThread;
  const [sessions] = useState(() => new Map<string, ThreadSession>());
  function sessionFor(id: string) {
    if (!sessions.has(id)) sessions.set(id, createThreadSession());
    return sessions.get(id)!;
  }
  const desktopDefaults = remote.desktopModelDefaults ?? EMPTY_DESKTOP_MODEL_DEFAULTS;
  const inheritedModel = desktopDefaults.model ?? '';
  const inheritedEffort = desktopDefaults.reasoningEffort ?? '';
  const effectiveModel = activeThread ? activeThread.model || inheritedModel : newTaskModel || inheritedModel;
  const activeModelInfo = findModelInfo(remote.models, effectiveModel, activeThread?.modelProvider) ?? undefined;
  const activeEffort = activeThread ? activeThread.reasoningEffort ?? '' : newTaskEffort || inheritedEffort;
  const effectivePermissions = activeThread?.permissionProfile || newTaskPermissions || remote.defaultPermissionProfile || '';
  const currentProject = activeThread ? threadProject(activeThread, remote.projects)
    : remote.projects.find(project => project.id === selectedProjectId);
  const verifiedProject = homeProject(destination, remote.projects);
  const destinationBlocked = Boolean(selectedProjectId && (!verifiedProject || !remote.projectsReady));
  const permissionCwd = activeThread?.cwd || (verifiedProject ? destination.cwd : undefined);
  const effectiveMode = activeThread ? activeThread.collaborationMode?.mode ?? 'default' : newTaskMode;
  const hasSavedThread = Boolean(activeThread) && !remote.isNewThread && !remote.showArchived && remote.threadReady;
  const speed: ComposerSpeed = {
    choice: !activeThread ? newSpeed : speedSelection?.id === activeThread.id ? speedSelection.choice
      : activeThread.serviceTier == null ? activeThread.serviceTier === null ? 'standard' : 'follow'
        : ['priority', 'fast'].includes(activeThread.serviceTier) ? 'fast' : 'follow',
    confirmed: activeThread?.serviceTier,
    desktop: remote.desktopModelDefaultsLoading ? undefined : desktopDefaults.serviceTier,
    onChange: async choice => {
      if (!activeThread) {
        resolveSpeed(choice, activeModelInfo);
        setNewSpeed(choice);
        return;
      }
      const serviceTier = resolveSpeed(choice, activeModelInfo, { desktop: speed.desktop });
      await remote.setThreadSettings(activeThread.id, tierPatch(serviceTier));
      setSpeedSelection({ id: activeThread.id, choice });
    }
  };
  function homeOverrides() {
    return { ...newThreadOverrides(newTaskModel, newTaskEffort), ...tierPatch(resolveSpeed(newSpeed, activeModelInfo)) };
  }
  const commandProps = {
    speed,
    onCommand: runCommand,
    loadSkills: () => remote.listSkills(permissionCwd),
    skillScope: permissionCwd ?? '',
    hasSavedThread,
    mode: effectiveMode
  };

  const finishPlan = useCallback((id: string, turnId?: string) => {
    const pending = pendingPlans.current.get(id);
    if (!pending || (turnId !== undefined && pending.turnId !== turnId)) return;
    // Take ownership before dispatch: a completion event and an idle snapshot can coincide.
    pendingPlans.current.delete(id);
    refreshPlans(value => value + 1);
    const { mode, model, effort, title } = pending;
    void remote.setThreadSettings(id, { collaborationMode: collaborationMode(mode, model, effort) })
      .then(() => setCommandNotice(`${title}：${mode === 'plan' ? '已切换到计划模式' : '已退出计划模式'}`))
      .catch(error => remote.setLastError(`${title}：${error instanceof Error ? error.message : String(error)}`));
  }, [remote.setThreadSettings, remote.setLastError]);
  useEffect(() => {
    const transport = remote.chatTransport;
    return transport.subscribe((method, params) => {
      const turn = params.turn as { id?: string } | undefined;
      if (method === 'turn/completed' && turn?.id && typeof params.threadId === 'string') {
        finishPlan(params.threadId, turn.id);
      }
    });
  }, [remote.chatTransport, finishPlan]);
  useEffect(() => {
    const transport = remote.chatTransport;
    const watched = [...pendingPlans.current.keys()];
    if (!watched.length) return;
    transport.watch(watched, 'deferred-mode');
    return () => transport.watch([], 'deferred-mode');
  }, [planRevision, remote.chatTransport]);
  useEffect(() => {
    if (activeThread && remote.connected && remote.threadReady && !remote.activeTurnId &&
        !remote.showArchived && !remote.viewingHistory) finishPlan(activeThread.id);
  }, [planRevision, activeThread?.id, remote.connected, remote.threadReady, remote.activeTurnId,
    remote.showArchived, remote.viewingHistory, finishPlan]);

  useEffect(() => {
    if (!commandNotice) return;
    const timer = window.setTimeout(() => setCommandNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [commandNotice]);

  useEffect(() => {
    if (!archiveNotice || archiveNotice.busy) return;
    const timer = window.setTimeout(() => setArchiveNotice(null), 10000);
    return () => window.clearTimeout(timer);
  }, [archiveNotice]);

  const archiveThread = useCallback(async (threadId: string, archived: boolean) => {
    await remote.archiveThread(threadId, archived);
    setArchiveNotice({ threadId, archived, busy: false });
  }, [remote.archiveThread]);

  async function undoArchive() {
    if (!archiveNotice || archiveNotice.busy) return;
    const notice = archiveNotice;
    setArchiveNotice({ ...notice, busy: true });
    try {
      await remote.archiveThread(notice.threadId, !notice.archived);
      setArchiveNotice(current => current?.threadId === notice.threadId ? null : current);
    } catch (error) {
      showError(error);
      setArchiveNotice(current => current?.threadId === notice.threadId ? { ...notice, busy: false } : current);
    }
  }

  useEffect(() => {
    if (remote.connected) {
      void remote.refreshPermissions(permissionCwd).catch((error: Error) => remote.setLastError(error.message));
    }
  }, [remote.connected, remote.refreshPermissions, permissionCwd]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && taskMenuOpen && !event.defaultPrevented) {
        event.preventDefault();
        setTaskMenuOpen(false); setRenameDraft(null);
        titleTrigger.current?.focus({ preventScroll: true });
        return;
      }
      if (event.defaultPrevented || event.target instanceof Element && event.target.closest('dialog[open]')) return;
      const editing = event.target instanceof Element &&
        event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), .terminal-screen');
      if (editing) return;
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        beginNewTask();
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        if (layout === 'mobile') changeMobileSidebar(!sidebarOpen);
        else setSidebarCollapsed((value) => !value);
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'j') {
        event.preventDefault(); setTerminalOpen((value) => !value);
      }
      if (event.key === 'Escape') {
        setInspectorOpen(false);
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [layout, taskMenuOpen, sidebarOpen, changeMobileSidebar, remote.showArchived, remote.closeThread, remote.toggleArchived]);

  const showError = useCallback((error: unknown) => {
    remote.setLastError(error instanceof Error ? error.message : String(error));
  }, [remote.setLastError]);

  function selectDestination(projectId: string, root?: string) {
    const project = remote.projects.find(entry => entry.id === projectId);
    const next = { projectId, cwd: root ?? selectedProjectRoot(project, projectRoots) ?? '' };
    if (homeDraftKey(next) === homeKey) return;
    const source = composerDrafts.open(homeKey).get();
    const name = remote.projects.find(entry => entry.id === selectedProjectId)?.name ?? (selectedProjectId ? '原项目' : '无项目');
    setPreviousDraft(hasHomeContent(source) && !source.sending ? { key: homeKey, name } : null);
    setDestination(next);
    rememberHomeDestination(next);
    setNewTaskPermissions('');
    setNewTaskModel('');
    setNewSpeed('follow');
    setNewTaskEffort('');
    setNewTaskMode('default');
    setComposerFocusRequest(value => value + 1);
  }

  function beginNewTask(projectId?: string) {
    navigate({ threadId: null, archived: false });
    remote.setLastError(null);
    if (projectId !== undefined) selectDestination(projectId);
    setSidebarOpen(false);
    setNewTaskMode('default');
    setNewTaskModel('');
    setNewSpeed('follow');
    setNewTaskEffort('');
    setCommandDialog(null);
    setComposerFocusRequest((value) => value + 1);
  }

  function selectThread(threadId: string) {
    setSidebarOpen(false);
    setInspectorOpen(false);
    setTaskMenuOpen(false);
    setRenameDraft(null);
    navigate({ threadId, archived: remote.showArchived });
  }

  async function changeModel(model: string) {
    const info = findModelInfo(remote.models, model || inheritedModel, activeThread?.modelProvider);
    if (!activeThread) {
      const selection = newThreadSelection(newTaskModel, newTaskEffort, model, newTaskEffort, desktopDefaults);
      if (newSpeed === 'fast' && !fastTier(info)) setNewSpeed('follow');
      setNewTaskModel(selection.model);
      setNewTaskEffort(selection.effort);
      if (newTaskEffort && !reasoningOptionsForModel(info).some(option => option.value === newTaskEffort)) {
        setNewTaskEffort('');
      }
      return;
    }
    const effort = activeThread.reasoningEffort &&
      reasoningOptionsForModel(info).some(option => option.value === activeThread.reasoningEffort)
      ? activeThread.reasoningEffort : null;
    const resetSpeed = !fastTier(info) && (speed.choice === 'fast' || ['priority', 'fast'].includes(activeThread.serviceTier ?? ''));
    await remote.setThreadSettings(activeThread.id, {
      model, effort, ...(resetSpeed ? { serviceTier: null } : {}),
      ...(activeThread.collaborationMode ? { collaborationMode: collaborationMode(effectiveMode, model, effort) } : {})
    });
    if (resetSpeed) setSpeedSelection({ id: activeThread.id, choice: 'standard' });
  }

  async function changeEffort(effort: string) {
    if (!activeThread) {
      const selection = newThreadSelection(newTaskModel, newTaskEffort, newTaskModel, effort, desktopDefaults);
      setNewTaskEffort(selection.effort);
      return;
    }
    await remote.setThreadSettings(activeThread.id, {
      effort: effort || null,
      ...(activeThread.collaborationMode
        ? { collaborationMode: collaborationMode(effectiveMode, effectiveModel, effort || null) } : {})
    });
  }

  async function changePermissions(permissions: string) {
    if (!activeThread) {
      setNewTaskPermissions(permissions);
      return;
    }
    await remote.setThreadSettings(activeThread.id, { permissions });
  }

  async function changeRoot(cwd: string) {
    if (!currentProject || changingRoot || remote.activeTurnId || !currentProject.roots.some(root => root.path === cwd)) return;
    setChangingRoot(true);
    setTerminalRootRequest(cwd);
    remote.setLastError(null);
    try {
      if (activeThread) await remote.setThreadSettings(activeThread.id, { cwd });
      const next = rememberProjectRoot(undefined, projectRoots, currentProject, cwd);
      setProjectRoots(next);
      if (!activeThread) selectDestination(currentProject.id, cwd);
    } catch (error) {
      setTerminalRootRequest(current => current === cwd ? null : current);
      showError(error);
    }
    finally { setChangingRoot(false); }
  }

  async function runCommand(command: SlashCommandId, argument: string) {
    const definition = slashCommands.find((entry) => entry.id === command)!;
    if (definition.needsThread && !hasSavedThread) throw new Error('先打开一个已保存的聊天。');
    if (definition.idleOnly && remote.activeTurnId) throw new Error('请等待当前任务结束。');
    if (argument && !['rename', 'review', 'plan', 'goal'].includes(command)) throw new Error(`/${command} 不接受参数。`);
    remote.setLastError(null);
    if (command === 'new') beginNewTask(activeThread?.projectId ?? selectedProjectId);
    else if (command === 'plan') {
      const mode = argument === 'off' ? 'default' : argument === 'on' || argument ? 'plan' : effectiveMode === 'plan' ? 'default' : 'plan';
      const available = await remote.listModes();
      if (!available.data.some((entry) => entry.mode === mode)) throw new Error('当前 Codex 没有提供该协作模式。');
      if (!effectiveModel) throw new Error('请先选择可用模型。');
      if (activeThread && remote.activeTurnId) {
        pendingPlans.current.set(activeThread.id, { turnId: remote.activeTurnId, mode, model: effectiveModel,
          effort: activeEffort, title: displayThreadTitle(activeThread) });
        refreshPlans(value => value + 1);
        setCommandNotice(mode === 'plan' ? '当前任务结束后切换到计划模式' : '当前任务结束后退出计划模式');
      } else if (activeThread) await remote.setThreadSettings(activeThread.id, {
        collaborationMode: collaborationMode(mode, effectiveModel, activeEffort)
      });
      else setNewTaskMode(mode);
    } else if (command === 'goal') {
      const objective = argument.trim();
      if (!objective) throw new Error('请输入要持续追求的目标内容。');
      if (activeThread) {
        await remote.setGoal(activeThread.id, { objective, status: 'active' });
      } else {
        const { project, cwd } = checkedDestination();
        const thread = await remote.createThread({
          ...(cwd ? { cwd } : {}),
          ...(project?.id ? { projectId: project.id } : {}),
          ...homeOverrides(),
          ...(newTaskMode === 'plan'
            ? { collaborationMode: collaborationMode('plan', effectiveModel, activeEffort || null) } : {}),
          ...(effectivePermissions ? { permissions: effectivePermissions } : {})
        });
        await remote.setGoal(thread.id, { objective, status: 'active' });
      }
      setCommandNotice('目标已启动');
    } else if (command === 'compact') {
      await remote.compactThread(activeThread!.id);
      setCommandNotice('已请求压缩上下文');
    } else if (command === 'review') setCommandDialog({ type: 'review', instructions: argument });
    else if (command === 'fork') await remote.forkThread(activeThread!.id);
    else if (command === 'rename') {
      if (argument) await remote.renameThread(activeThread!.id, argument);
      else { setTaskMenuOpen(true); setRenameDraft(displayThreadTitle(activeThread!)); }
    } else if (command === 'diff') { setInspectorView('changes'); setInspectorOpen(true); }
    else if (command === 'status' || command === 'mcp') setCommandDialog({ type: command });
  }

  function checkedDestination() {
    if (destinationBlocked) throw new Error('原项目或目录尚未确认，请重新选择项目。');
    return { project: verifiedProject, cwd: verifiedProject ? destination.cwd : undefined };
  }

  async function submitHome(text: string, attachments: ComposerAttachment[], skills: SkillInfo[], submitted?: ComposerInput) {
    const { project, cwd } = checkedDestination();
    setPreviousDraft(null);
    const overrides = homeOverrides();
    const thread = await remote.createThread({
      ...(cwd ? { cwd } : {}),
      ...(project?.id ? { projectId: project.id } : {}),
      ...overrides,
      ...(newTaskMode === 'plan'
        ? { collaborationMode: collaborationMode('plan', effectiveModel, activeEffort || null) } : {}),
      ...(effectivePermissions ? { permissions: effectivePermissions } : {})
    });
    setSpeedSelection({ id: thread.id, choice: newSpeed });
    setNewSpeed('follow');
    await sendTransferredComposerDraft(composerDrafts, homeKey, thread.id, submitted ?? { text, attachments, skills },
      async () => {
        await remote.sendTurn(thread.id, text, {
          ...overrides,
          ...(newTaskMode === 'plan'
            ? { collaborationMode: collaborationMode('plan', effectiveModel, activeEffort || null) } : {})
        }, attachments, skills);
      });
  }

  async function submitThread(text: string, attachments: ComposerAttachment[], skills: SkillInfo[]) {
    if (!activeThread) return;
    if (remote.activeTurnId) {
      await remote.steerTurn(activeThread.id, remote.activeTurnId, text, attachments, skills);
      return;
    }
    await remote.sendTurn(activeThread.id, text, {
      ...(effectiveModel ? { model: effectiveModel } : {}),
      ...(activeEffort ? { effort: activeEffort } : {}),
      ...(activeThread.collaborationMode ? { collaborationMode: collaborationMode(effectiveMode, effectiveModel, activeEffort) } : {})
    }, attachments, skills);
  }

  function openSideChat(input: ChatInput) {
    setSideChatRequest({ id: Date.now(), input });
    setInspectorOpen(true);
  }

  const loggingOut = useRef(false);
  async function logout() {
    if (loggingOut.current) return;
    loggingOut.current = true;
    const unlinked = await unlinkDeviceNotifications().then(() => true, () => false);
    try {
      await api('/api/auth/logout', { method: 'POST', timeoutMs: 8000 });
      clearComposerDraftContext();
      clearActionIntents();
      onAuthExpired(unlinked ? '已退出登录。' : '已退出登录。未能确认通知解绑，请在浏览器设置中检查此网站的通知权限。');
    } catch (error) {
      showError(`退出登录未确认：${error instanceof Error ? error.message : String(error)}${unlinked ? '' : '；通知解绑也未确认。'}`);
    } finally { loggingOut.current = false; }
  }

  const title = activeThread ? displayThreadTitle(activeThread) : '新任务';

  return (
    <ComposerDrafts value={composerDrafts}>
    <SubagentsContext.Provider value={subagentsContext}>
    <PreviewLinks cwd={permissionCwd ?? ''} onOpen={openPreview}>
    <WorkspacePanels layout={layout} sidebarCollapsed={sidebarCollapsed} sidebarOpen={sidebarOpen}
      onSidebarOpenChange={changeMobileSidebar} inspectorOpen={inspectorOpen}>
      <Sidebar
        remote={remote}
        activeThreadCwd={activeThread?.cwd}
        activeThreadId={remote.activeThreadId}
        layout={layout}
        open={sidebarOpen}
        collapsed={sidebarCollapsed}
        search={search}
        onSearchChange={setSearch}
        onClose={() => setSidebarOpen(false)}
        onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
        onNewTask={beginNewTask}
        onSelectThread={(threadId) => void selectThread(threadId)}
        onArchiveThread={archiveThread}
        onLogout={() => void logout()}
      />

      {layout === 'mobile' && sidebarOpen && (
        <button type="button" className="mobile-backdrop" aria-label="关闭侧边栏" onClick={() => setSidebarOpen(false)} />
      )}

      <main ref={mainRef} className="workspace-main" id="main-content">
        <header className={`workspace-header${activeThread ? '' : ' workspace-header--home'}`}>
          <div className="workspace-header-start">
            {layout === 'mobile' && (
              <button
                type="button"
                className="icon-button"
                onClick={() => changeMobileSidebar(!sidebarOpen)}
                aria-expanded={sidebarOpen} aria-controls="workspace-sidebar"
                title="打开任务列表"
                aria-label="打开任务列表"
              >
                <Menu size={18} />
              </button>
            )}
            {activeThread && (
              <button
                type="button"
                className="workspace-title" ref={titleTrigger} aria-expanded={taskMenuOpen}
                onClick={() => { setSidebarOpen(false); setTaskMenuOpen((value) => !value); setRenameDraft(null); }}
                aria-label={`任务操作：${title}`}
                title={activeThread.cwd}
              >
                <strong>{title}</strong>
                <span className="workspace-path">{activeThread.cwd}</span>
              </button>
            )}
            {!activeThread && <div className="workspace-title"><strong>{title}</strong>
              <span className="workspace-path">{permissionCwd}</span></div>}
          </div>
          <div className="workspace-header-actions">
            {activeThread && (
              <div className="task-menu-anchor">
                <button type="button" className="icon-button" aria-label="任务操作" title="任务操作"
                  aria-expanded={taskMenuOpen} onClick={() => { setSidebarOpen(false); setTaskMenuOpen((value) => !value); setRenameDraft(null); }}>
                  <MoreHorizontal size={19} />
                </button>
                {taskMenuOpen && (
                  <>
                    <button type="button" className="task-menu-dismiss" aria-label="关闭任务菜单" onClick={() => setTaskMenuOpen(false)} />
                    <div className="task-menu">
                      <div className="task-identity"><strong>{title}</strong><span>{activeThread.cwd}</span></div>
                      {renameDraft !== null ? (
                        <form onSubmit={(event) => {
                          event.preventDefault();
                          const name = renameDraft.trim();
                          if (!name) return;
                          void remote.renameThread(activeThread.id, name).then(() => { setTaskMenuOpen(false); setRenameDraft(null); }).catch(showError);
                        }}>
                          <input aria-label="任务名称" value={renameDraft} autoFocus onChange={(event) => setRenameDraft(event.target.value)} />
                          <button type="submit" className="icon-button" aria-label="保存任务名称"><Check size={16} /></button>
                        </form>
                      ) : (
                        <button type="button" onClick={() => setRenameDraft(displayThreadTitle(activeThread))}><Pencil size={15} />重命名</button>
                      )}
                      <button type="button" onClick={() => {
                        setTaskMenuOpen(false);
                        void archiveThread(activeThread.id, !remote.showArchived).catch(showError);
                      }}>
                        {remote.showArchived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                        {remote.showArchived ? '取消归档' : '归档任务'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            {layout === 'desktop' && <button type="button" className="icon-button" aria-label={sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'}
              title="切换侧边栏" aria-pressed={!sidebarCollapsed}
              onClick={() => setSidebarCollapsed((value) => !value)}><PanelLeft size={16} /></button>}
            {layout === 'desktop' && <><button type="button" className="icon-button" aria-label="终端" title="终端"
              aria-pressed={terminalOpen} onClick={() => setTerminalOpen((value) => !value)}><PanelBottom size={16} /></button>
            <button type="button" className="icon-button" aria-label="工作目录" title="工作目录"
              aria-pressed={inspectorOpen && inspectorTab === 'files'} onClick={() => {
                setInspectorView('files'); setToolRequest(n => n + 1); setInspectorOpen(value => inspectorTab === 'files' ? !value : true);
              }}><Info size={16} /></button></>}
            {activeThread && <button type="button" className="icon-button" aria-label="切换摘要面板固定状态"
              title="切换摘要面板固定状态" aria-pressed={summaryOpen} aria-haspopup={!summaryInline ? 'dialog' : undefined}
              onClick={event => {
                setSidebarOpen(false);
                event.currentTarget.focus({ preventScroll: true });
                setInspectorOpen(false);
                if (summaryInline) {
                  const next = !summaryPinned;
                  setSummaryPinned(next);
                  try { localStorage.setItem('summary-panel-pinned', String(next)); } catch { /* Optional preference. */ }
                } else setSummaryOverlayOpen(value => !value);
              }}><SlidersHorizontal size={16} /></button>}
            <button
              type="button"
              className={`icon-button${inspectorOpen && inspectorTab !== 'files' ? ' is-active' : ''}`}
              onClick={() => {
                setSidebarOpen(false);
                const next = toggleInspectorLauncher(inspectorOpen && inspectorTab === 'launcher', inspectorView);
                setToolRequest(n => n + 1);
                setInspectorView(next.view);
                setInspectorOpen(next.open);
              }}
              aria-label="打开工具" title="打开工具"
              aria-pressed={inspectorOpen && inspectorTab !== 'files'}
            >
              <PanelRight size={16} aria-hidden="true" />
            </button>
          </div>
        </header>
        {currentProject && <ProjectRootPicker project={currentProject} cwd={permissionCwd}
          busy={changingRoot} disabled={!remote.connected || Boolean(remote.activeTurnId) || remote.showArchived ||
            Boolean(activeThread && (!remote.threadReady || remote.messageEditPending))}
          onChange={cwd => void changeRoot(cwd)} />}

        {(startupError || remote.connectionError) && (
          <div className="connection-banner" role="status">
            <span>Reconnecting</span>
            {(startupError ? onStartupRetry : remote.reconnect) && <button type="button"
              onClick={startupError ? onStartupRetry : remote.reconnect}>Retry</button>}
          </div>
        )}
        {remote.connected && remote.bridgeStatus.status !== 'ready' && <div className="connection-banner" role="status">
          <span>主机未连接</span>
          <details><summary>详情</summary><div>{remote.bridgeStatus.message || 'Desktop 调试连接尚未就绪，请在主机检查 Codex 是否运行以及调试端口设置。'}
          <a href="https://github.com/CoralFlower325/Codex-remote/blob/main/docs/guide.zh-CN.md"
            target="_blank" rel="noreferrer">查看主机连接步骤</a></div></details>
          <button type="button" onClick={remote.reconnect}>重新检查</button>
        </div>}
        {authenticated && <UnconfirmedActions title={id => {
          const thread = remote.threads.find(item => item.id === id);
          return thread ? displayThreadTitle(thread) : sideChats.chats.find(chat => chat.threadId === id)?.title;
        }} />}
        {(remote.errors?.length || remote.lastError) && !startupError && !remote.connectionError && (
          <div className="workspace-errors" role="region" aria-label="操作错误">
          {(remote.errors?.length ? remote.errors : [{ id: 'current', message: remote.lastError! }]).map(error =>
          <div className="error-banner" role="alert" key={error.id}>
            <CircleAlert size={16} aria-hidden="true" />
            <span>{error.message}{/版本|更新/.test(error.message) && <a className="update-recovery-link"
              href="/update.html" target="_blank" rel="noreferrer">打开更新恢复页</a>}</span>
            <button type="button" onClick={() => remote.dismissError ? remote.dismissError(error.id) : remote.setLastError(null)}
              aria-label="关闭错误提示">
              <X size={15} aria-hidden="true" />
            </button>
          </div>)}
          </div>
        )}
        {commandNotice && <div className="command-notice" role="status">{commandNotice}</div>}
        {archiveNotice && <div className="command-notice archive-notice" role="status">
          <span>{archiveNotice.archived ? '聊天已归档' : '聊天已恢复'}</span>
          <button type="button" disabled={archiveNotice.busy} onClick={() => void undoArchive()}>
            <ArchiveRestore size={14} aria-hidden="true" />{archiveNotice.busy ? '正在撤销' : '撤销'}
          </button>
          <button type="button" className="icon-button" title="关闭提示" aria-label="关闭归档提示"
            disabled={archiveNotice.busy} onClick={() => setArchiveNotice(null)}><X size={14} /></button>
        </div>}

        {!activeThread && destinationBlocked && <div className="command-notice" role="status">
          {remote.projectsReady ? '原项目或目录已不可用，请重新选择项目。' : '正在核对原项目和目录…'}
          <button type="button" onClick={() => selectDestination('')}>改为无项目</button>
        </div>}
        {!activeThread && previousDraft && <div className="command-notice home-draft-choice" role="status">
          <span>草稿仍在「{previousDraft.name}」</span>
          <button type="button" disabled={destinationBlocked} onClick={() => {
            try { moveHomeDraft(composerDrafts, previousDraft.key, homeKey); setPreviousDraft(null); }
            catch (error) { showError(error); }
          }}>带到此项目</button>
          <button type="button" onClick={() => setPreviousDraft(null)}>留在原项目</button>
        </div>}
        {activeThread ? (
          <ThreadScreen
            session={sessionFor(activeThread.id)}
            key={activeThread.id}
            connection={views.connection}
            directory={views.directory}
            permissions={views.permissions}
            conversation={views.conversation}
            attention={views.attention}
            actions={remote}
            thread={activeThread}
            layout={layout}
            model={effectiveModel}
            effort={activeEffort}
            permissionsValue={effectivePermissions}
            cwdChanging={changingRoot}
            onPermissionsChange={changePermissions}
            onModelChange={changeModel}
            onEffortChange={changeEffort}
            onSubmit={submitThread}
            onError={showError}
            commandProps={commandProps}
            onOpenSideChat={openSideChat}
            insertRequest={draftRequest?.threadId === activeThread.id ? draftRequest : null}
          />
        ) : (
          <HomeView
            draftKey={homeKey}
            destinationBlocked={destinationBlocked}
            layout={layout}
            connection={views.connection}
            directory={views.directory}
            permissions={views.permissions}
            selectedProjectId={selectedProjectId}
            model={newTaskModel}
            effort={newTaskEffort}
            inheritedModel={inheritedModel}
            inheritedEffort={inheritedEffort}
            modelLabel={newThreadModelLabel(remote.models, newTaskModel, desktopDefaults,
              remote.desktopModelDefaultsLoading)}
            controlModelLabel={newThreadControlModelLabel(remote.models, newTaskModel, desktopDefaults,
              remote.desktopModelDefaultsLoading)}
            effortLabel={newThreadEffortLabel(remote.models, newTaskEffort, newTaskModel, desktopDefaults,
              remote.desktopModelDefaultsLoading)}
            desktopModelDefaults={desktopDefaults}
            desktopModelDefaultsLoading={remote.desktopModelDefaultsLoading}
            permissionsValue={effectivePermissions}
            cwdChanging={changingRoot}
            onPermissionsChange={changePermissions}
            focusRequest={composerFocusRequest}
            onProjectChange={selectDestination}
            onModelChange={changeModel}
            onEffortChange={changeEffort}
            onSubmit={submitHome}
            onError={showError}
            commandProps={commandProps}
          />
        )}
        {terminalOpen && <Suspense fallback={<div className="terminal-loading" role="status">加载终端…</div>}>
          <TerminalPanel key={permissionCwd ?? 'host-home'} cwd={permissionCwd} onClose={() => setTerminalOpen(false)}
            startAtCwd={terminalRootRequest === permissionCwd}
            onDirectoryOpened={cwd => setTerminalRootRequest(current => current === cwd ? null : current)} />
        </Suspense>}
        <SummaryPanel key={`summary:${activeThread?.id ?? 'empty'}`} connection={views.connection}
          conversation={views.conversation} open={summaryOpen} pinned={summaryPinned}
          inline={summaryInline} onClose={closeSummary}
          sideChats={sideChats.chats.filter(chat => chat.sourceThreadId === activeThread?.id)}
          onSideChat={chatId => {
            setSideChatRequest(previous => ({ id: (previous?.id ?? 0) + 1, ...(chatId ? { chatId } : {}) }));
            setSummaryOverlayOpen(false); setInspectorOpen(true);
          }}
          onDraft={insertSummaryDraft} onServers={() => { setSummaryOverlayOpen(false); setCommandDialog({ type: 'mcp' }); }} />
      </main>

      <Inspector
        open={inspectorOpen}
        view={inspectorView} toolRequest={toolRequest} onTabChange={setInspectorTab}
        onTerminal={() => { setInspectorOpen(false); setTerminalOpen(value => !value); }}
        layout={layout}
        thread={activeThread}
        items={remote.items}
        onClose={() => setInspectorOpen(false)}
        connection={views.connection}
        directory={views.directory}
        attention={views.attention}
        actions={remote}
        cwd={permissionCwd}
        sideChatRequest={sideChatRequest}
        previewRequest={previewRequest}
        subagentChats={subagentChats}
        subagentRequest={selectedSubagent}
        sideChats={sideChats}
      />
      {commandDialog && <CommandDialog key={`${activeThread?.id ?? 'home'}:${commandDialog.type}`}
        state={commandDialog}
        status={[
          { label: '连接', value: remote.connected ? remote.bridgeStatus.status : 'disconnected' },
          { label: '聊天', value: activeThread ? displayThreadTitle(activeThread) : '新聊天' },
          { label: '模型', value: modelDisplayName(remote.models, effectiveModel) },
          { label: '推理强度', value: reasoningLabel(activeModelInfo, activeEffort) },
          { label: '桌面速度', value: tierLabel(activeThread?.serviceTier) },
          { label: '模式', value: effectiveMode === 'plan' ? '计划' : '默认' },
          { label: '权限', value: permissionLabel(effectivePermissions) },
          { label: '工作目录', value: permissionCwd ?? '' },
          { label: '上下文', value: remote.contextUsage
            ? `${remote.contextUsage.last.totalTokens.toLocaleString()} / ${remote.contextUsage.modelContextWindow?.toLocaleString() ?? '—'} tokens` : '暂无用量' }
        ]}
        loadMcp={() => remote.listMcp(activeThread?.id)}
        onReview={async (target) => {
          if (!hasSavedThread || !activeThread) throw new Error('请先打开一个已保存的聊天。');
          if (remote.activeTurnId) throw new Error('请等待当前任务结束。');
          await remote.reviewThread(activeThread.id, target);
        }}
        onClose={() => { setCommandDialog(null); setComposerFocusRequest((value) => value + 1); }}
      />}
    </WorkspacePanels>
    </PreviewLinks>
    </SubagentsContext.Provider>
    </ComposerDrafts>
  );
}
