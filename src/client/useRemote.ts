import { useWorkspaceDirectory } from './useWorkspaceDirectory';
import { historyConfig } from './history-config';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { v4 as randomUUID } from 'uuid';

import type { ClientRpcMethod, ServerMessage } from '../shared/protocol';
import { projectTurnTiming, runtimeTurnError, type TurnTiming } from '../shared/turn-timing';
import { nativeRpcErrorMessage } from '../shared/native-error';
import type { OutlineTurn } from '../shared/thread-outline';
import { permissionProfileId, permissionProfileUpdate, type PermissionProfile, type PermissionSettings } from '../shared/permissions';
import { api, HttpError, isAbortedRequest, ReadRequests } from './api';
import { beginForegroundRead, constrainedNetwork, prioritizeInteraction, yieldToInteraction } from './background-work';
import { readDeviceWorkspace, saveDeviceWorkspace, readDeviceChat, saveDeviceChat, removeDeviceChat } from './device-snapshots';
import { provisionalHistory, provisionalThread, type OpenThreadPage } from './loading-snapshots';
import { RemoteConnection, type RemoteChannel } from './remote-connection';
import { activeTurnIdFromTimings, isThreadWriterConflict, isUnusableThreadError, itemKey, mergeEmbeddedTurnItems, mergeLatestHistoryItems, mergeOlderHistoryItems, mergeOlderTurnTimings, mergeTurnTimings, reconcileActiveTurnId, reconcileOptimisticUserMessages, upsertItem } from './remote-state';
import type {
  BridgeStatus,
  ServerRequest,
  Thread,
  ThreadGoal,
  ThreadHistoryPage,
  ThreadItem,
  Turn
} from './types';
import type { WorkspaceBootstrap } from './types';
import type { CollaborationMode, ComposerAttachment, ContextUsage, McpStatus, ReviewTarget, SkillInfo, SkillsResult } from './types';
import { turnInput } from './slash-commands';
import type { QueuedSubmission } from './queued-messages';
import { loadedOutline, mergeOutlineTurns } from './thread-navigation';
import type { ChatEventListener, ChatTransport } from './chat-transport';
import { isTaskThread } from '../shared/thread-source';
import { type EarlierResponse, EarlierPageChain, invalidateAfterCompaction, prepareHistoryPage } from './history-prefetch';
import { streamFlushDelayMs } from './streaming-refresh';
import type { BeforeHistoryCommit } from './history-scroll';
import { markStartup } from './startup';
import { parseThreadGoal, goalUpdateParams, type GoalUpdate } from './goal';
import { replaceInterruptedMessage, type UserMessage } from './message-edit';
import { useErrorNotices } from './error-notices';
import { clearActionIntents } from './action-intents';
import { clearComposerDraftContext } from './composer-drafts';
import { applyHistoryWindow, historyPageQuery } from './history-window-controller';
import { HISTORY_WINDOW_LIMIT } from './history-window';
import { tierPatch } from './service-tier';
import type { CreateThreadOptions, RemoteController, ThreadSettingsPatch } from './remote-contracts';
import { RemoteRequestRegistry } from './remote-request-registry';
import {
  DesktopModelDefaults,
  EMPTY_DESKTOP_MODEL_DEFAULTS,
  desktopModelDefaultsFromConfig
} from './new-thread-defaults';

interface PendingServerResponse {
  resolve: () => void;
  reject: (error: Error) => void;
  timeout: number;
  promise: Promise<void>;
}

interface UseRemoteOptions {
  authenticated: boolean;
  onAuthExpired?: () => void;
  bootstrap: WorkspaceBootstrap | null;
  bootstrapRequest?: Promise<WorkspaceBootstrap | null> | undefined;
}

export function useRemote({
  authenticated,
  onAuthExpired,
  bootstrap,
  bootstrapRequest
}: UseRemoteOptions): RemoteController {
  const [connected, setConnected] = useState(false);
  const [connectionError, setConnectionError] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>({ status: 'offline' });
  const [permissionProfiles, setPermissionProfiles] = useState<PermissionProfile[]>([]);
  const [defaultPermissionProfile, setDefaultPermissionProfile] = useState<string | null>(null);
  const [desktopModelDefaults, setDesktopModelDefaults] = useState<DesktopModelDefaults>(EMPTY_DESKTOP_MODEL_DEFAULTS);
  const [desktopModelDefaultsLoading, setDesktopModelDefaultsLoading] = useState(false);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [selectionRevision, setSelectionRevision] = useState(0);
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [activeThread, setActiveThread] = useState<Thread | null>(null);
  const [activeGoal, setActiveGoal] = useState<ThreadGoal | null>(null);
  const goalRevisionRef = useRef(0);
  const [items, setItems] = useState<ThreadItem[]>([]);
  const [turnTimings, setTurnTimings] = useState<Record<string, TurnTiming>>({});
  const [tokenUsage, setTokenUsage] = useState<Record<string, ContextUsage>>({});
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [hasNewerHistory, setHasNewerHistory] = useState(false);
  const [viewingHistory, setViewingHistory] = useState(false);
  const [loadingLaterHistory, setLoadingLaterHistory] = useState(false);
  const [revealingHistory, setRevealingHistory] = useState(false);
  const [outlineTurns, setOutlineTurns] = useState<OutlineTurn[]>([]);
  const [indexedThread, setIndexedThread] = useState<string | null>(null);
  const [outlineError, setOutlineError] = useState<string | null>(null);
  const [questionCounts, setQuestionCounts] = useState<Record<string, number>>({});
  const [serverRequests, setServerRequests] = useState<ServerRequest[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [historySnapshot, setHistorySnapshot] = useState<'loading' | 'failed' | null>(null);
  const [threadReady, setThreadReady] = useState(false);
  const [verifiedThreadId, setVerifiedThreadId] = useState<string | null>(null);
  const [timedThreadId, setTimedThreadId] = useState<string | null>(null);
  const { errors, lastError, setLastError, dismissError, resolveError } = useErrorNotices();
  const [threadResumeError, setThreadResumeError] = useState<string | null>(null);
  const resumeFailureRef = useRef<string | null>(null);
  const [messageEditPending, setMessageEditPending] = useState(false);
  const messageEditRef = useRef(false);
  const editSelectionRef = useRef(0);
  const socketRef = useRef<RemoteChannel | null>(null);
  const requestRegistryRef = useRef(new RemoteRequestRegistry());
  const pendingServerResponsesRef = useRef(new Map<string, PendingServerResponse>());
  const refreshThreadsTimerRef = useRef<number | null>(null);
  const activeThreadRef = useRef<string | null>(null);
  const activeTurnIdRef = useRef<string | null>(null);
  const turnRevisionRef = useRef(0);
  const itemsRef = useRef(items);
  const olderHistoryCursorRef = useRef<string | null>(null);
  const newerHistoryCursorRef = useRef<string | null>(null);
  const viewingHistoryRef = useRef(false);
  const historyReadingRef = useRef({ threadId: '', reading: false });
  // A latest-tail read must not commit into a different history window.
  const historyRevisionRef = useRef(0);
  const pendingRevealRef = useRef<{ version: number; wasViewing: boolean } | null>(null);
  const turnsCursorRef = useRef<string | null>(null);
  const turnTimingsRef = useRef(turnTimings);
  const selectionVersionRef = useRef(0);
  const historyRefreshRef = useRef<Promise<void> | null>(null);
  const historyRefreshNextRef = useRef<{ threadId: string; version: number } | null>(null);
  const lastHistoryReadRef = useRef(0);
  const connectionRef = useRef<RemoteConnection | null>(null);
  const newThreadsRef = useRef(new Set<string>());
  const permissionRequestVersionRef = useRef(0);
  const loadingHistoryRef = useRef(false);
  const streamFlushTimerRef = useRef<number | null>(null);
  const agentDeltasRef = useRef(new Map<string, string>());
  const commandDeltasRef = useRef(new Map<string, string>());
  const disposedRef = useRef(false);
  const authExpiredRef = useRef(onAuthExpired);
  const initializedRef = useRef(false);
  const historyCacheRef = useRef(new Map<string, ThreadHistoryPage>());
  const navigationRevisionRef = useRef(0);
  const navigationCacheRef = useRef(new Map<string, { threadId: string; turnId: string; savedAt: number;
    page: Pick<ThreadHistoryPage, 'items' | 'nextCursor'> & { newerCursor: string | null } }>());
  const verifiedThreadRef = useRef<string | null>(null);
  const timedThreadRef = useRef<string | null>(null);
  const openingThreadRef = useRef<{
    threadId: string; version: number; reconcile: boolean; settled: Promise<void>
  } | null>(null);
  const resumedThreadRef = useRef<{ threadId: string; version: number; socket: RemoteChannel | null } | null>(null);
  const threadMetadataRevisionRef = useRef(0);
  const threadMetadataFieldsRef = useRef(new Map<string, { revision: number; value: unknown }>());
  const threadSettingsRevisionRef = useRef(new Map<string, number>());
  const historySnapshotRef = useRef(historySnapshot);
  const timingErrorRef = useRef<string | null>(null);
  const lastRecoveryRef = useRef(0);
  const additionalThreadsRef = useRef<string[]>([]);
  const threadWatchersRef = useRef(new Map<string, string[]>());
  const eventListenersRef = useRef(new Set<ChatEventListener>());
  const dirtyThreadIdsRef = useRef(new Set<string>());
  const replayCursorRef = useRef<{ epoch: string; sequence: number } | null>(bootstrap?.cursor ?? null);
  const outlineRefreshRef = useRef<(() => void) | null>(null);
  const historyRequestsRef = useRef(new ReadRequests());
  const permissionRequestsRef = useRef(new ReadRequests());
  const earlierChainRef = useRef(new EarlierPageChain());
  const clearEarlierPages = useCallback(() => earlierChainRef.current.clear(), []);

  const directory = useWorkspaceDirectory({ bootstrap, disposedRef, authExpiredRef, setLastError });
  const { threads, threadsLoading, models, projects, showArchived } = directory.state;
  const {
    refreshThreads,
    restartTaskRead,
    retryThreadsIfNeeded,
    recoverTaskRead,
    refreshMetadata,
    refreshProjects,
    setMetadataRecovery,
    requestMetadataRecovery,
    toggleArchivedMode,
    isArchived,
    getThreads,
    getThread,
    appendThread,
    replaceThread,
    updateThread,
    removeThread,
    restoreThreadsIfEmpty,
    hasSeenNative,
    markNativeSeen,
    replaceCatalog,
    restoreProjectsIfEmpty,
    metadataVersion,
    metadataFailed,
    metadataError,
    disposeReads
  } = directory.commands;

  activeThreadRef.current = activeThreadId;
  itemsRef.current = items;
  turnTimingsRef.current = turnTimings;
  activeTurnIdRef.current = activeTurnId;
  verifiedThreadRef.current = verifiedThreadId;
  timedThreadRef.current = timedThreadId;
  historySnapshotRef.current = historySnapshot;
  authExpiredRef.current = () => { clearComposerDraftContext(); clearActionIntents(); onAuthExpired?.(); };

  useEffect(() => {
    if (!activeThreadId || activeThread?.id === activeThreadId) return;
    const listed = threads.find(thread => thread.id === activeThreadId);
    if (listed) setActiveThread(provisionalThread(listed));
  }, [activeThreadId, activeThread?.id, threads]);

  const rpc = useCallback(<T,>(method: ClientRpcMethod, params: unknown = {}): Promise<T> => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Remote connection is not ready.'));
    }
    return requestRegistryRef.current.request<T>(socket, method, params);
  }, []);

  const watchThread = useCallback((threadId: string | null) => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: 'thread.watch', threadId,
        additionalThreadIds: additionalThreadsRef.current }));
    }
  }, []);

  const chatTransport = useMemo<ChatTransport>(() => ({
    rpc,
    subscribe(listener) {
      eventListenersRef.current.add(listener);
      return () => { eventListenersRef.current.delete(listener); };
    },
    watch(threadIds, owner) {
      if (threadIds.length) threadWatchersRef.current.set(owner, threadIds);
      else threadWatchersRef.current.delete(owner);
      additionalThreadsRef.current = [...new Set([...threadWatchersRef.current.values()].flat())];
      watchThread(activeThreadRef.current);
    }
  }), [rpc, watchThread]);

  const reconnect = useCallback(() => {
    if (!authenticated) return;
    setLastError(null);
    restartTaskRead();
    requestMetadataRecovery(true);
    historyRequestsRef.current.cancel();
    clearEarlierPages();
    connectionRef.current?.reconnect();
  }, [authenticated, clearEarlierPages, requestMetadataRecovery, restartTaskRead]);

  const fetchHistoryPage = useCallback(async (threadId: string, before: string | null = null, direction: 'before' | 'after' = 'before') => {
    const query = historyPageQuery(threadId, before, direction);
    return historyRequestsRef.current.get<ThreadHistoryPage>(`/api/thread/history?${query.toString()}`);
  }, []);

  const refreshPermissions = useCallback(async (cwd?: string) => {
    const version = ++permissionRequestVersionRef.current;
    const query = new URLSearchParams(cwd ? { cwd } : {});
    const path = `/api/permissions?${query}`;
    if (!permissionRequestsRef.current.has(path)) permissionRequestsRef.current.cancel();
    setDesktopModelDefaultsLoading(true);
    setDesktopModelDefaults(EMPTY_DESKTOP_MODEL_DEFAULTS);
    try {
      const result = await permissionRequestsRef.current.get<{
        data: PermissionProfile[];
        defaultProfile: string | null;
        defaults?: unknown;
      }>(path);
      if (version !== permissionRequestVersionRef.current) return;
      setPermissionProfiles(result.data);
      setDefaultPermissionProfile(result.defaultProfile);
      setDesktopModelDefaults(desktopModelDefaultsFromConfig(result.defaults));
    } catch (error) {
      if (!isAbortedRequest(error)) throw error;
    } finally {
      if (version === permissionRequestVersionRef.current) setDesktopModelDefaultsLoading(false);
    }
  }, []);

  const clearStreamingDeltas = useCallback(() => {
    if (streamFlushTimerRef.current !== null) {
      window.clearTimeout(streamFlushTimerRef.current);
      streamFlushTimerRef.current = null;
    }
    agentDeltasRef.current.clear();
    commandDeltasRef.current.clear();
  }, []);

  const flushStreamingDeltas = useCallback(() => {
    if (streamFlushTimerRef.current !== null) {
      window.clearTimeout(streamFlushTimerRef.current);
      streamFlushTimerRef.current = null;
    }
    const agentDeltas = new Map(agentDeltasRef.current);
    const commandDeltas = new Map(commandDeltasRef.current);
    agentDeltasRef.current.clear();
    commandDeltasRef.current.clear();
    if (agentDeltas.size === 0 && commandDeltas.size === 0) return;

    setItems((current) => {
      let next = current;
      // While browsing history, deltas for items outside the retained
      // window are dropped. Resolve the membership test once per flush
      // instead of rescanning the whole window for every delta.
      const retainedKeys = viewingHistoryRef.current && agentDeltas.size > 0
        ? new Set(current.map(item => itemKey(item))) : null;
      for (const [key, delta] of agentDeltas) {
        const [turnId, itemId] = JSON.parse(key) as [string, string];
        if (retainedKeys && !retainedKeys.has(key)) continue;
        next = upsertItem(
          next,
          {
            type: 'agentMessage',
            id: itemId,
            turnId,
            text: delta
          } as ThreadItem,
          true,
          turnTimingsRef.current
        );
      }
      if (commandDeltas.size > 0) {
        next = next.map((item) =>
          item.type === 'commandExecution' && commandDeltas.has(itemKey(item))
            ? {
                ...item,
                aggregatedOutput: `${item.aggregatedOutput ?? ''}${commandDeltas.get(itemKey(item)) ?? ''}`
              }
            : item
        );
      }
      return next;
    });
  }, []);

  const queueStreamingDelta = useCallback(
    (kind: 'agent' | 'command', itemId: string, delta: string, turnId: string) => {
      const target = kind === 'agent' ? agentDeltasRef.current : commandDeltasRef.current;
      const key = itemKey({ id: itemId, turnId });
      target.set(key, `${target.get(key) ?? ''}${delta}`);
      if (streamFlushTimerRef.current !== null) return;
      streamFlushTimerRef.current = window.setTimeout(() => {
        streamFlushTimerRef.current = null;
        flushStreamingDeltas();
      }, streamFlushDelayMs({
        hidden: document.visibilityState === 'hidden',
        constrained: constrainedNetwork(),
        readingHistory: historyReadingRef.current.threadId === activeThreadRef.current &&
          historyReadingRef.current.reading
      }));
    },
    [flushStreamingDeltas]
  );

  const recordThreadMetadata = useCallback((threadId: string, patch: Partial<Thread>) => {
    if (activeThreadRef.current !== threadId) return;
    const revision = ++threadMetadataRevisionRef.current;
    for (const [key, value] of Object.entries(patch)) threadMetadataFieldsRef.current.set(key, { revision, value });
  }, []);

  const openThread = useCallback(
    async (
      threadId: string,
      options: { silent?: boolean; preserveHistory?: boolean; force?: boolean } = {}
    ) => {
      if (options.silent && activeThreadRef.current !== threadId) return;
      if (options.silent && (viewingHistoryRef.current ||
          (historyReadingRef.current.threadId === threadId && historyReadingRef.current.reading))) return;
      if (!options.silent && !options.force && activeThreadRef.current === threadId &&
          (openingThreadRef.current?.threadId === threadId ||
            verifiedThreadRef.current === threadId && timedThreadRef.current === threadId &&
              historySnapshotRef.current === null && !viewingHistoryRef.current &&
              resumedThreadRef.current?.threadId === threadId &&
              resumedThreadRef.current.version === selectionVersionRef.current &&
              resumedThreadRef.current.socket === socketRef.current &&
              socketRef.current?.readyState === WebSocket.OPEN)) return;
      historyRevisionRef.current += 1;
      const isNew = newThreadsRef.current.has(threadId);
      const archived = getThread(threadId)?.archived;
      const query = new URLSearchParams({
        threadId, mode: isNew ? 'new' : archived ? 'read' : 'resume', fresh: '1'
      });
      const path = `/api/thread/open?${query}`;
      const cachedPage = historyCacheRef.current.get(threadId);
      const cached = cachedPage ? provisionalHistory(cachedPage) : undefined;
      const sameThread = activeThreadRef.current === threadId;
      if (!options.silent) {
        editSelectionRef.current += 1;
        prioritizeInteraction();
        clearEarlierPages();
        selectionVersionRef.current += 1;
        setSelectionRevision(selectionVersionRef.current);
        historyRefreshNextRef.current = null;
        if (!historyRequestsRef.current.has(path)) historyRequestsRef.current.cancel();
        pendingRevealRef.current = null;
        historyReadingRef.current = { threadId, reading: false };
        viewingHistoryRef.current = false;
        newerHistoryCursorRef.current = null;
        setViewingHistory(false);
        setHasNewerHistory(false);
        setLoadingLaterHistory(false);
        setRevealingHistory(false);
        if (activeThreadRef.current !== threadId) setOutlineTurns([]);
        activeThreadRef.current = threadId;
        watchThread(threadId);
        setActiveThreadId(threadId);
        const listed = getThread(threadId);
        if (!sameThread) setActiveThread(listed ? provisionalThread(listed) : null);
        if (!sameThread) {
          setThreadReady(false);
          resumedThreadRef.current = null;
          threadMetadataFieldsRef.current.clear();
        }
        setVerifiedThreadId(null);
        verifiedThreadRef.current = null;
        setTimedThreadId(null);
        timedThreadRef.current = null;
        timingErrorRef.current = null;
        if (!sameThread) setItems([]);
        setHistorySnapshot(isNew ? null : 'loading');
        const timings = sameThread ? turnTimingsRef.current : {};
        turnTimingsRef.current = timings;
        setTurnTimings(timings);
        turnsCursorRef.current = null;
        olderHistoryCursorRef.current = null;
        setHasMoreHistory(false);
        const restoredActiveTurnId = sameThread
          ? activeTurnIdFromTimings(activeTurnIdRef.current, timings)
          : null;
        setActiveTurnId(restoredActiveTurnId);
        activeTurnIdRef.current = restoredActiveTurnId;
        if (!sameThread) { goalRevisionRef.current++; setActiveGoal(null); }
      }
      const version = selectionVersionRef.current;
      const historyRevision = historyRevisionRef.current;
      let settleOpening = () => {};
      const opening = !options.silent ? { threadId, version, reconcile: false,
        settled: new Promise<void>(resolve => { settleOpening = resolve; }) } : null;
      if (opening) openingThreadRef.current = opening;
      let baseline = options.silent || sameThread ? itemsRef.current : [];
      const timingBaseline = turnTimingsRef.current;
      const metadataRevision = threadMetadataRevisionRef.current;
      const turnRevision = turnRevisionRef.current;
      let nativeArrived = false;
      let nativeTimingArrived = false;
      let historyFailed = false;
      let savedPreview: Awaited<ReturnType<typeof readDeviceChat>> = null;
      let stalePreview: { thread: Thread; page: ThreadHistoryPage } | null = null;
      const currentSelection = () => version === selectionVersionRef.current && activeThreadRef.current === threadId &&
        (!options.silent || historyRevision === historyRevisionRef.current);
      const preview = (thread: Thread, page: ThreadHistoryPage) => {
        if (!currentSelection() || options.silent || nativeArrived) return;
        const display = provisionalHistory(page);
        const previousBaseline = new Map(baseline.map(item => [itemKey(item), item]));
        baseline = display.items.map(entry => ({ ...entry.item, turnId: entry.turnId,
          startedAtMs: entry.startedAtMs, completedAtMs: entry.completedAtMs }));
        setActiveThread(provisionalThread(thread));
        const projected = baseline;
        setItems(current => mergeLatestHistoryItems(projected,
          current.filter(item => previousBaseline.get(itemKey(item)) !== item)));
        if (!nativeTimingArrived && timedThreadRef.current !== threadId) {
          setTurnTimings(Object.fromEntries(display.turns.map(turn => [turn.id, turn])));
        }
        setLoadingThread(false);
        setHistorySnapshot('loading');
        markStartup('chat-snapshot');
      };
      const fallback = () => {
        if (!currentSelection() || nativeArrived || sameThread) return;
        const listed = getThread(threadId);
        if (stalePreview) preview(stalePreview.thread, stalePreview.page);
        else if (cached && listed) preview(listed, cached);
        else if (savedPreview) preview(savedPreview.thread, savedPreview.page);
        setHistorySnapshot('failed');
      };
      if (options.silent) flushStreamingDeltas();
      else clearStreamingDeltas();
      if (!options.silent) {
        loadingHistoryRef.current = false;
        setLoadingHistory(false);
      }
      if (!options.silent) {
        setLoadingThread(!sameThread || itemsRef.current.length === 0);
      }
      if (!options.silent) void readDeviceChat(threadId).then(saved => {
        savedPreview = saved;
        if (historyFailed) fallback();
      });
      setLastError(null);
      const endForeground = options.silent ? () => {} : beginForegroundRead();
      type TimingPage = Pick<ThreadHistoryPage, 'turns' | 'turnsCursor' | 'activeTurnId'> & {
        snapshot?: { stale: boolean; savedAt: number }
      };
      const timingPath = `/api/thread/timings?${new URLSearchParams({ threadId, fresh: '1' })}`;
      const timings: Promise<TimingPage> = isNew ? Promise.resolve({
        turns: [], turnsCursor: null, activeTurnId: null
      }) : historyRequestsRef.current.get<TimingPage>(timingPath, historyConfig.readTimeoutMs, 3).then(page =>
        page.snapshot?.stale ? historyRequestsRef.current.get<TimingPage>(timingPath, historyConfig.readTimeoutMs, 3) : page);
      void timings.then(page => {
        if (!currentSelection()) return;
        if (page.snapshot?.stale) throw new Error('Native turn metadata is still synchronizing. Please retry.');
        const firstTimingPage = timedThreadRef.current !== threadId;
        nativeTimingArrived = true;
        setTurnTimings(current => {
          const next = mergeTurnTimings(current, page.turns, timingBaseline);
          turnTimingsRef.current = next;
          return next;
        });
        if (turnRevisionRef.current === turnRevision && (firstTimingPage || options.silent)) {
          const active = reconcileActiveTurnId(activeTurnIdRef.current, turnTimingsRef.current, page);
          activeTurnIdRef.current = active;
          setActiveTurnId(active);
        }
        if (firstTimingPage) turnsCursorRef.current = page.turnsCursor;
        timedThreadRef.current = threadId;
        setTimedThreadId(threadId);
        const previousError = timingErrorRef.current;
        timingErrorRef.current = null;
        if (previousError) setLastError(current => current === previousError ? null : current);
      }).catch(error => {
        if (error instanceof HttpError && error.status === 401) authExpiredRef.current?.();
        else if (!isAbortedRequest(error) && currentSelection() && timedThreadRef.current !== threadId) {
          const message = error instanceof Error ? error.message : String(error);
          timingErrorRef.current = message;
          setHistorySnapshot('failed');
          setLastError(message);
        }
      });
      try {
        let response = await historyRequestsRef.current.get<OpenThreadPage & {
          result: { thread: Thread; collaborationMode?: CollaborationMode } & PermissionSettings
        }>(path, historyConfig.readTimeoutMs, 3);
        if (response.snapshot?.stale) {
          stalePreview = { thread: response.result.thread, page: response };
          if (opening) opening.reconcile = false;
          response = await historyRequestsRef.current.get(path, historyConfig.readTimeoutMs, 3);
        }
        // Resume can attach while the first HTTP read is still in flight. Read
        // its fresh tail before revealing either version of that selection.
        if (opening?.reconcile && currentSelection()) {
          opening.reconcile = false;
          response = await historyRequestsRef.current.get(path, historyConfig.readTimeoutMs, 3);
        }
        if (!currentSelection()) return;
        nativeArrived = true;
        const { result, ...page } = response;
        const liveMetadata = Object.fromEntries([...threadMetadataFieldsRef.current]
          .filter(([, field]) => field.revision > metadataRevision).map(([key, field]) => [key, field.value]));
        const thread = {
          ...result.thread, permissionProfile: permissionProfileId(result), archived: Boolean(archived),
          ...(result.collaborationMode ? { collaborationMode: result.collaborationMode } : {}),
          ...liveMetadata
        };
        const historyItems = page.items.map((entry) => ({
          ...entry.item, turnId: entry.turnId,
          startedAtMs: entry.startedAtMs, completedAtMs: entry.completedAtMs
        }));
        if (version !== selectionVersionRef.current || activeThreadRef.current !== threadId) return;
        historyCacheRef.current.delete(threadId);
        historyCacheRef.current.set(threadId, page);
        if (historyCacheRef.current.size > 5) historyCacheRef.current.delete(historyCacheRef.current.keys().next().value!);
        flushStreamingDeltas();
        const historyKeys = new Set(historyItems.map(itemKey));
        const preserveHistory =
          Boolean(options.preserveHistory) && baseline.some((item) => historyKeys.has(itemKey(item)));
        setActiveThreadId(threadId);
        // thread/read has no service tier. Keep the native resume/settings
        // receipt across background history refreshes, only for this thread.
        setActiveThread(current => current?.id === threadId ? { ...tierPatch(current.serviceTier), ...thread } : thread);
        setVerifiedThreadId(threadId);
        verifiedThreadRef.current = threadId;
        setHistorySnapshot(page.snapshot?.stale || timingErrorRef.current || page.continuationError ? 'failed' : null);
        if (page.continuationError) setLastError(page.continuationError);
        lastHistoryReadRef.current = Date.now();
        if (!page.timingsPending && turnRevisionRef.current === turnRevision) {
          const active = reconcileActiveTurnId(activeTurnIdRef.current, turnTimingsRef.current, page);
          activeTurnIdRef.current = active;
          setActiveTurnId(active);
        }
        setTurnTimings((current) => {
          const timings = mergeTurnTimings(current, page.turns, timingBaseline);
          turnTimingsRef.current = timings;
          return timings;
        });
        if (!page.timingsPending && !options.preserveHistory) turnsCursorRef.current = page.turnsCursor;
        setItems((current) => {
          if (preserveHistory) return mergeLatestHistoryItems(current, historyItems, baseline);
          const baselineById = new Map(baseline.map((item) => [itemKey(item), item]));
          const liveItems = current.filter((item) => baselineById.get(itemKey(item)) !== item);
          const currentById = new Map(current.map(item => [itemKey(item), item]));
          const stable = historyItems.map(item => {
            const previous = currentById.get(itemKey(item));
            return previous && JSON.stringify(previous) === JSON.stringify(item) ? previous : item;
          });
          return mergeLatestHistoryItems(stable, liveItems);
        });
        markStartup('chat');
        if (!preserveHistory) {
          if (olderHistoryCursorRef.current !== page.nextCursor) clearEarlierPages();
          olderHistoryCursorRef.current = page.nextCursor;
          setHasMoreHistory(page.nextCursor !== null);
        }
      } catch (error) {
        if (isAbortedRequest(error)) return;
        if (error instanceof HttpError && error.status === 401) {
          authExpiredRef.current?.();
          return;
        }
        if (currentSelection()) {
          if (options.silent) setHistorySnapshot('failed');
          if (verifiedThreadRef.current !== threadId) {
            historyFailed = true;
            fallback();
            setHistorySnapshot('failed');
          }
          const message = error instanceof Error ? error.message : String(error);
          setLastError(message);
          if (isUnusableThreadError(error)) {
            activeThreadRef.current = null;
            watchThread(null);
            setActiveThreadId(null);
            setActiveThread(null);
            setActiveTurnId(null);
            activeTurnIdRef.current = null;
            setItems([]);
            olderHistoryCursorRef.current = null;
            setHasMoreHistory(false);
          }
        }
        throw error;
      } finally {
        endForeground();
        if (openingThreadRef.current === opening) openingThreadRef.current = null;
        settleOpening();
        if (version === selectionVersionRef.current) {
          if (!options.silent) setLoadingHistory(false);
          if (!options.silent) setLoadingThread(false);
        }
      }
    },
    [clearEarlierPages, clearStreamingDeltas, flushStreamingDeltas, getThread, metadataError, watchThread]
  );

  useEffect(() => {
    setThreadResumeError(null);
    if (!authenticated || !connected || bridgeStatus.status !== 'ready' || !activeThreadId || showArchived) {
      setThreadReady(false);
      return;
    }
    if (newThreadsRef.current.has(activeThreadId)) { setThreadReady(true); return; }
    const threadId = activeThreadId;
    const version = selectionVersionRef.current;
    let stopped = false;
    let attempts = 0;
    let retryTimer: number | undefined;
    let resumeError: string | null = null;
    const socket = socketRef.current;
    const currentSelection = () => !stopped && socketRef.current === socket &&
      activeThreadRef.current === threadId && selectionVersionRef.current === version;
    setThreadReady(false);
    const resume = () => {
      if (!currentSelection()) return;
      attempts++;
      const metadataRevision = threadMetadataRevisionRef.current;
      // Only rejoin this existing subscription; never retry turn or model actions.
      void rpc<{ thread: Thread; serviceTier?: string | null } & PermissionSettings>('thread/resume', {
        threadId, excludeTurns: true
      }).then(result => {
        if (!currentSelection()) return;
        const liveMetadata = Object.fromEntries([...threadMetadataFieldsRef.current]
          .filter(([, field]) => field.revision > metadataRevision).map(([key, field]) => [key, field.value]));
        const thread = { ...result.thread, ...tierPatch(result.serviceTier), permissionProfile: permissionProfileId(result), ...liveMetadata };
        if (thread.serviceTier !== undefined) recordThreadMetadata(threadId, tierPatch(thread.serviceTier));
        resumedThreadRef.current = { threadId, version, socket };
        setActiveThread(current => current?.id === threadId ? { ...current, ...thread } : current);
        setThreadReady(true);
        setThreadResumeError(null);
        resolveError(resumeFailureRef.current);
        resumeFailureRef.current = null;
        // The initial read can finish before the native subscription is attached.
        if (!viewingHistoryRef.current &&
            !(historyReadingRef.current.threadId === threadId && historyReadingRef.current.reading)) {
          const opening = openingThreadRef.current;
          if (opening?.threadId === threadId && opening.version === version) opening.reconcile = true;
          else void openThread(threadId, { silent: true, preserveHistory: true }).catch(() => undefined);
        }
        if (resumeError) setLastError(current => current === resumeError
          ? metadataError('models') ?? metadataError('projects') ?? null : current);
        markStartup('chat-interactive');
      }).catch(error => {
        if (!currentSelection()) return;
        resumeError = error instanceof Error ? error.message : String(error);
        resumeFailureRef.current = resumeError;
        setThreadResumeError(resumeError);
        setLastError(resumeError);
        if (attempts < 3 && !isThreadWriterConflict(error)) retryTimer = window.setTimeout(resume, 500 * 2 ** (attempts - 1));
      });
    };
    resume();
    return () => { stopped = true; window.clearTimeout(retryTimer); };
  }, [authenticated, bridgeStatus.status, connected, activeThreadId, selectionRevision, showArchived, rpc, openThread, recordThreadMetadata]);

  const loadEarlierPage = useCallback(async (
    threadId: string, cursor: string, version: number, signal: AbortSignal, lookahead: number
  ): Promise<EarlierResponse> => {
    const historyRevision = historyRevisionRef.current;
    const turnRevision = turnRevisionRef.current;
    const query = historyPageQuery(threadId, cursor, 'before');
    if (lookahead && query.has('before')) query.set('lookahead', String(lookahead));
    const [page, initialTimings] = await Promise.all([
      api<EarlierResponse>(`/api/thread/history?${query}`, { signal, cache: 'no-store', timeoutMs: historyConfig.readTimeoutMs }),
      timedThreadRef.current === threadId ? Promise.resolve(null)
        : historyRequestsRef.current.get<Pick<ThreadHistoryPage, 'turns' | 'turnsCursor' | 'activeTurnId'>>(
          `/api/thread/timings?${new URLSearchParams({ threadId, fresh: '1' })}`, historyConfig.readTimeoutMs, 3)
    ]);
    signal.throwIfAborted();
    if (page.continuationError) throw new Error(page.continuationError);
    if (initialTimings && timedThreadRef.current !== threadId &&
        version === selectionVersionRef.current && historyRevision === historyRevisionRef.current &&
        activeThreadRef.current === threadId) {
      setTurnTimings(current => {
        const next = mergeOlderTurnTimings(current, initialTimings.turns);
        turnTimingsRef.current = next;
        return next;
      });
      if (turnRevisionRef.current === turnRevision) {
        const active = reconcileActiveTurnId(activeTurnIdRef.current, turnTimingsRef.current, initialTimings);
        activeTurnIdRef.current = active;
        setActiveTurnId(active);
      }
      turnsCursorRef.current = initialTimings.turnsCursor;
      timedThreadRef.current = threadId;
      setTimedThreadId(threadId);
      const previousError = timingErrorRef.current;
      timingErrorRef.current = null;
      if (previousError) setLastError(current => current === previousError ? null : current);
    }
    const prepared = await prepareHistoryPage(
      async () => page,
      async turnsCursor => {
        const result = await historyRequestsRef.current.get<Pick<ThreadHistoryPage, 'turns' | 'turnsCursor'>>(
          `/api/thread/timings?${new URLSearchParams({ threadId, cursor: turnsCursor })}`, historyConfig.readTimeoutMs, 3);
        return { data: result.turns, nextCursor: result.turnsCursor };
      },
      { ...turnTimingsRef.current, ...Object.fromEntries(initialTimings?.turns.map(turn => [turn.id, turn]) ?? []) },
      initialTimings ? initialTimings.turnsCursor : turnsCursorRef.current, signal
    );
    return initialTimings ? { ...prepared, turns: [...initialTimings.turns, ...prepared.turns] } : prepared;
  }, []);

  const prefetchEarlierHistory = useCallback(async (travellingUp = false) => {
    const thread = activeThreadRef.current;
    const cursor = olderHistoryCursorRef.current;
    const version = selectionVersionRef.current;
    if (!thread || !cursor || loadingHistoryRef.current) return;
    await earlierChainRef.current.warm(version, thread, cursor, travellingUp,
      (at, signal, ahead) => loadEarlierPage(thread, at, version, signal, ahead))
      .catch(() => { /* Foreground will retry at the same cursor. */ });
  }, [loadEarlierPage]);

  // The cursor advances before React publishes the prepended items. Another
  // wheel event can arrive in that gap, still targeting the previous head.
  // Admit the next page only once the rendered window has caught up.
  const displayedHead = items[0];
  const loadEarlierHistory = useCallback(async (beforeCommit?: BeforeHistoryCommit) => {
    if (itemsRef.current[0] !== displayedHead) return;
    const threadId = activeThreadRef.current;
    const cursor = olderHistoryCursorRef.current;
    const version = selectionVersionRef.current;
    if (!threadId || cursor === null || loadingHistoryRef.current) return;
    historyRevisionRef.current += 1;
    const historyRevision = historyRevisionRef.current;
    loadingHistoryRef.current = true;
    setLoadingHistory(true);
    try {
      const page = await earlierChainRef.current.read(version, threadId, cursor,
        (at, signal, ahead) => loadEarlierPage(threadId, at, version, signal, ahead), 3);
      if (beforeCommit && !await beforeCommit()) return;
      if (threadId !== activeThreadRef.current || version !== selectionVersionRef.current ||
          cursor !== olderHistoryCursorRef.current || historyRevision !== historyRevisionRef.current) return;
      const olderItems = page.items.map((entry) => ({
        ...entry.item, turnId: entry.turnId,
        startedAtMs: entry.startedAtMs, completedAtMs: entry.completedAtMs
      }));
      turnsCursorRef.current = page.turnsCursor;
      if (page.turns.length > 0) setTurnTimings((current) => {
        const next = mergeOlderTurnTimings(current, page.turns);
        turnTimingsRef.current = next;
        return next;
      });
      const window = applyHistoryWindow(mergeOlderHistoryItems(olderItems, itemsRef.current), 'older',
        { older: page.nextCursor, newer: newerHistoryCursorRef.current });
      itemsRef.current = window.items;
      setItems(window.items);
      olderHistoryCursorRef.current = window.older;
      newerHistoryCursorRef.current = window.newer;
      earlierChainRef.current.commit(version, threadId, cursor);
      setHasMoreHistory(window.older !== null);
      setHasNewerHistory(window.newer !== null);
      if (window.newer !== null) { viewingHistoryRef.current = true; setViewingHistory(true); }
    } catch (error) {
      if (version === selectionVersionRef.current && !isAbortedRequest(error)) {
        setLastError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (version === selectionVersionRef.current) {
        loadingHistoryRef.current = false;
        setLoadingHistory(false);
      }
    }
  }, [displayedHead, loadEarlierPage]);

  const loadLaterHistory = useCallback(async (beforeCommit?: BeforeHistoryCommit) => {
    const threadId = activeThreadRef.current;
    const cursor = newerHistoryCursorRef.current;
    const version = selectionVersionRef.current;
    if (!threadId || !cursor || loadingHistoryRef.current) return;
    historyRevisionRef.current += 1;
    const historyRevision = historyRevisionRef.current;
    loadingHistoryRef.current = true;
    setLoadingLaterHistory(true);
    try {
      const page = await fetchHistoryPage(threadId, cursor, 'after');
      if (beforeCommit && !await beforeCommit()) return;
      if (version !== selectionVersionRef.current || threadId !== activeThreadRef.current ||
          historyRevision !== historyRevisionRef.current) return;
      const later = page.items.map(entry => ({ ...entry.item, turnId: entry.turnId,
        startedAtMs: entry.startedAtMs, completedAtMs: entry.completedAtMs }));
      const window = applyHistoryWindow(mergeLatestHistoryItems(itemsRef.current, later), 'newer',
        { older: olderHistoryCursorRef.current, newer: page.nextCursor });
      itemsRef.current = window.items;
      setItems(window.items);
      if (olderHistoryCursorRef.current !== window.older) clearEarlierPages();
      olderHistoryCursorRef.current = window.older;
      newerHistoryCursorRef.current = window.newer;
      setHasMoreHistory(window.older !== null);
      setHasNewerHistory(window.newer !== null);
    } catch (error) {
      if (version === selectionVersionRef.current && !isAbortedRequest(error)) {
        setLastError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (version === selectionVersionRef.current) {
        loadingHistoryRef.current = false;
        setLoadingLaterHistory(false);
      }
    }
  }, [fetchHistoryPage, clearEarlierPages]);

  const setHistoryReading = useCallback((threadId: string, reading: boolean) => {
    if (activeThreadRef.current !== threadId) return;
    const previous = historyReadingRef.current;
    if (previous.threadId !== threadId || previous.reading !== reading) historyRevisionRef.current += 1;
    historyReadingRef.current = { threadId, reading };
    // Returning to the latest must not wait out the slow reading cadence:
    // whatever accumulated while the reader was away lands immediately.
    if (previous.threadId === threadId && previous.reading && !reading) flushStreamingDeltas();
  }, [flushStreamingDeltas]);

  useEffect(() => {
    if (items.length <= HISTORY_WINDOW_LIMIT || viewingHistoryRef.current) return;
    const reading = historyReadingRef.current.threadId === activeThreadRef.current && historyReadingRef.current.reading;
    const window = applyHistoryWindow(items, reading ? 'older' : 'newer',
      { older: olderHistoryCursorRef.current, newer: newerHistoryCursorRef.current }, HISTORY_WINDOW_LIMIT, !reading);
    if (!window.trimmed) return;
    historyRevisionRef.current += 1;
    if (olderHistoryCursorRef.current !== window.older) clearEarlierPages();
    olderHistoryCursorRef.current = window.older;
    itemsRef.current = window.items;
    setItems(window.items);
    setHasMoreHistory(window.older !== null);
    if (reading && window.newer !== null) {
      newerHistoryCursorRef.current = window.newer;
      setHasNewerHistory(true);
      viewingHistoryRef.current = true;
      setViewingHistory(true);
    }
    const turns = new Set(window.items.map(item => item.turnId));
    setTurnTimings(current => Object.fromEntries(Object.entries(current).filter(([id]) => turns.has(id))));
  }, [clearEarlierPages, items]);

  const revealHistory = useCallback(async (turnId: string, itemId: string): Promise<boolean> => {
    const threadId = activeThreadRef.current;
    if (!threadId) return false;
    const wasViewing = viewingHistoryRef.current;
    const version = ++selectionVersionRef.current;
    clearEarlierPages();
    historyRequestsRef.current.cancel();
    pendingRevealRef.current = { version, wasViewing };
    clearStreamingDeltas();
    viewingHistoryRef.current = true;
    setViewingHistory(true);
    setRevealingHistory(true);
    loadingHistoryRef.current = true;
    setLoadingThread(false);
    setHistorySnapshot(null);
    setLoadingHistory(false);
    setLoadingLaterHistory(false);
    try {
      const query = new URLSearchParams({ threadId, turnId, itemId });
      const cacheKey = query.toString();
      const revision = navigationRevisionRef.current;
      const cached = navigationCacheRef.current.get(cacheKey);
      const startedAt = performance.now();
      const page = cached && Date.now() - cached.savedAt < historyConfig.navigationCacheMs ? cached.page
        : await historyRequestsRef.current.get<Pick<ThreadHistoryPage, 'items' | 'nextCursor'> & { newerCursor: string | null }>(
          `/api/thread/around?${query}`);
      if (version !== selectionVersionRef.current || threadId !== activeThreadRef.current) return false;
      navigationCacheRef.current.delete(cacheKey);
      if (revision === navigationRevisionRef.current) {
        navigationCacheRef.current.set(cacheKey, { threadId, turnId, savedAt: Date.now(), page });
      }
      if (navigationCacheRef.current.size > historyConfig.navigationCacheWindows) navigationCacheRef.current.delete(navigationCacheRef.current.keys().next().value!);
      console.debug('[turn-navigation] window ready', { cached: page === cached?.page,
        count: page.items.length, elapsedMs: Math.round(performance.now() - startedAt) });
      const windowItems = page.items.map(entry => ({ ...entry.item, turnId: entry.turnId,
        startedAtMs: entry.startedAtMs, completedAtMs: entry.completedAtMs }));
      setItems(windowItems);
      olderHistoryCursorRef.current = page.nextCursor;
      newerHistoryCursorRef.current = page.newerCursor;
      setHasMoreHistory(page.nextCursor !== null);
      setHasNewerHistory(page.newerCursor !== null);
      return windowItems.some(item => item.turnId === turnId && item.id === itemId);
    } catch (error) {
      if (version === selectionVersionRef.current) {
        viewingHistoryRef.current = wasViewing;
        setViewingHistory(wasViewing);
        setLastError(error instanceof Error ? error.message : String(error));
      }
      return false;
    } finally {
      if (version === selectionVersionRef.current) {
        pendingRevealRef.current = null;
        loadingHistoryRef.current = false;
        setRevealingHistory(false);
      }
    }
  }, [clearStreamingDeltas]);

  const cancelHistoryReveal = useCallback(() => {
    const pending = pendingRevealRef.current;
    if (!pending) return;
    editSelectionRef.current += 1;
    selectionVersionRef.current += 1;
    historyRequestsRef.current.cancel();
    clearEarlierPages();
    pendingRevealRef.current = null;
    viewingHistoryRef.current = pending.wasViewing;
    setViewingHistory(pending.wasViewing);
    loadingHistoryRef.current = false;
    setRevealingHistory(false);
  }, []);

  const returnToLatest = useCallback(async () => {
    const threadId = activeThreadRef.current;
    if (threadId) await openThread(threadId, { force: true });
  }, [openThread]);

  useEffect(() => {
    if (!authenticated) return;
    let stopped = false;
    void readDeviceWorkspace().then(saved => {
      if (stopped || !saved) return;
      if (!hasSeenNative('threads')) {
        restoreThreadsIfEmpty(saved.threads);
        markStartup('tasks-device');
      }
      if (!hasSeenNative('projects')) restoreProjectsIfEmpty(saved.projects);
    });
    return () => { stopped = true; };
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated || showArchived || !hasSeenNative('threads')) return;
    const timer = window.setTimeout(() => { void saveDeviceWorkspace(getThreads(), projects); }, 700);
    return () => window.clearTimeout(timer);
  }, [authenticated, showArchived, threads, projects]);

  useEffect(() => {
    if (!authenticated || !activeThread || activeThread.id !== verifiedThreadId ||
      activeThread.id !== timedThreadId || showArchived) return;
    const timer = window.setTimeout(() => {
      if (activeThreadRef.current !== activeThread.id || verifiedThreadRef.current !== activeThread.id) return;
      void saveDeviceChat(activeThread, {
        items: items.slice(-40).map(item => ({
          item, turnId: item.turnId ?? '', startedAtMs: item.startedAtMs ?? null, completedAtMs: item.completedAtMs ?? null
        })),
        turns: Object.values(turnTimings), activeTurnId, nextCursor: null, turnsCursor: null
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [authenticated, activeThread, verifiedThreadId, timedThreadId, showArchived, items, turnTimings, activeTurnId]);

  useEffect(() => {
    setOutlineTurns(current => mergeOutlineTurns(current, loadedOutline(items, turnTimings)));
  }, [items, turnTimings]);

  useEffect(() => {
    if (!authenticated || !activeThreadId || showArchived || newThreadsRef.current.has(activeThreadId)) {
      setActiveGoal(null);
      return;
    }
    const controller = new AbortController();
    const revision = ++goalRevisionRef.current;
    const threadId = activeThreadId;
    const startedAt = performance.now();
    console.debug('[thread-dock] goal read started', { connected });
    void api<{ goal: unknown }>(`/api/thread/dock/goal?${new URLSearchParams({ threadId })}`, {
      cache: 'no-store', signal: controller.signal, timeoutMs: historyConfig.readTimeoutMs
    }).then(result => {
      console.debug('[thread-dock] goal read finished', { elapsedMs: performance.now() - startedAt, present: Boolean(result.goal) });
      if (!controller.signal.aborted && goalRevisionRef.current === revision && activeThreadRef.current === threadId) {
        setActiveGoal(parseThreadGoal(result));
      }
    }).catch(error => {
      if (controller.signal.aborted || isAbortedRequest(error)) return;
      if (error instanceof HttpError && error.status === 401) authExpiredRef.current?.();
      else console.warn('[thread-dock] could not read thread goal', error);
    });
    return () => controller.abort();
  }, [activeThreadId, authenticated, connected, showArchived]);

  useEffect(() => {
    if (!activeThreadId) return;
    const controller = new AbortController();
    const threadId = activeThreadId;
    setIndexedThread(null);
    setOutlineError(null);
    const readPage = async (cursor: string | null) => {
        await yieldToInteraction(controller.signal);
        const timingBaseline = turnTimingsRef.current;
        const query = new URLSearchParams({ threadId, ...(cursor ? { cursor } : {}) });
        const page: { turns: OutlineTurn[]; nextCursor: string | null } = await api(
          `/api/thread/outline?${query}`, { cache: 'no-store', signal: controller.signal });
        if (controller.signal.aborted || threadId !== activeThreadRef.current) return null;
        setOutlineTurns(current => mergeOutlineTurns(current, page.turns, true));
        setTurnTimings(current => {
          const next = { ...current };
          for (const { messages: _messages, ...timing } of page.turns) {
            const existing = next[timing.id];
            if (!existing) next[timing.id] = timing;
            else if (existing.status === 'inProgress' && existing === timingBaseline[timing.id]) {
              next[timing.id] = existing.errorWillRetry && existing.error && timing.status === 'inProgress'
                ? { ...timing, error: existing.error, errorWillRetry: true } : timing;
            }
          }
          return next;
        });
        return page.nextCursor;
    };
    const failed = (error: unknown) => {
      if (!controller.signal.aborted) setOutlineError(error instanceof Error ? error.message : String(error));
    };
    let headRequest: Promise<unknown> | null = null;
    outlineRefreshRef.current = () => {
      if (headRequest) return;
      headRequest = readPage(null).catch(failed).finally(() => { headRequest = null; });
    };
    void (async () => {
      let cursor: string | null = null;
      const seen = new Set<string>();
      do {
        cursor = await readPage(cursor);
        if (controller.signal.aborted || threadId !== activeThreadRef.current) return;
        if (cursor && seen.has(cursor)) throw new Error('回合目录分页重复。');
        if (cursor) seen.add(cursor);
      } while (cursor);
      setIndexedThread(threadId);
    })().catch(failed);
    return () => { controller.abort(); outlineRefreshRef.current = null; };
  }, [activeThreadId]);

  const closeThread = useCallback(() => {
    editSelectionRef.current += 1;
    selectionVersionRef.current += 1;
    historyRevisionRef.current += 1;
    clearEarlierPages();
    historyRequestsRef.current.cancel();
    activeThreadRef.current = null;
    watchThread(null);
    clearStreamingDeltas();
    olderHistoryCursorRef.current = null;
    newerHistoryCursorRef.current = null;
    historyReadingRef.current = { threadId: '', reading: false };
    viewingHistoryRef.current = false;
    setViewingHistory(false);
    setHasNewerHistory(false);
    setLoadingLaterHistory(false);
    setRevealingHistory(false);
    setOutlineTurns([]);
    loadingHistoryRef.current = false;
    setActiveThreadId(null);
    setActiveThread(null);
    setActiveGoal(null);
    setActiveTurnId(null);
    setItems([]);
    setTurnTimings({});
    turnTimingsRef.current = {};
    turnsCursorRef.current = null;
    setHasMoreHistory(false);
    setLoadingHistory(false);
    setLoadingThread(false);
    setHistorySnapshot(null);
    setThreadReady(false);
    setVerifiedThreadId(null);
    setTimedThreadId(null);
    verifiedThreadRef.current = null;
    timedThreadRef.current = null;
    openingThreadRef.current = null;
    resumedThreadRef.current = null;
  }, [clearStreamingDeltas, watchThread]);

  const createThread = useCallback(
    async (options: CreateThreadOptions = {}) => {
      clearStreamingDeltas();
      const result = await rpc<{ thread: Thread; serviceTier?: string | null } & PermissionSettings>('thread/start', {
        ...(options.cwd ? { cwd: options.cwd } : {}),
        ...(options.projectId ? { projectId: options.projectId } : {}),
        ...(options.model ? { model: options.model } : {}),
        ...tierPatch(options.serviceTier),
        ...(options.permissions ? permissionProfileUpdate(options.permissions) : {})
      });
      newThreadsRef.current.add(result.thread.id);
      let thread = { ...result.thread, ...tierPatch(result.serviceTier), permissionProfile: permissionProfileId(result) };
      if (options.effort || options.collaborationMode) {
        try {
          await rpc('thread/settings/update', {
            threadId: thread.id,
            ...(options.effort ? { effort: options.effort } : {}),
            ...(options.collaborationMode ? { collaborationMode: options.collaborationMode } : {})
          });
          thread = {
            ...thread,
            ...(options.effort ? { reasoningEffort: options.effort } : {}),
            ...(options.collaborationMode ? { collaborationMode: options.collaborationMode } : {})
          };
        } catch {
          setLastError('聊天已经创建，附加设置未确认。已保留此聊天；首轮发送仍会携带所选模型档位，不会另建聊天。');
        }
      }
      appendThread(thread);
      editSelectionRef.current += 1;
      selectionVersionRef.current += 1;
      historyRevisionRef.current += 1;
      clearEarlierPages();
      historyRequestsRef.current.cancel();
      activeThreadRef.current = thread.id;
      watchThread(thread.id);
      setActiveThreadId(result.thread.id);
      setActiveThread(thread);
      setHistorySnapshot(null);
      setThreadReady(true);
      setVerifiedThreadId(thread.id);
      verifiedThreadRef.current = thread.id;
      setTimedThreadId(thread.id);
      olderHistoryCursorRef.current = null;
      newerHistoryCursorRef.current = null;
      historyReadingRef.current = { threadId: thread.id, reading: false };
      viewingHistoryRef.current = false;
      setViewingHistory(false);
      setHasNewerHistory(false);
      setLoadingLaterHistory(false);
      setRevealingHistory(false);
      setOutlineTurns([]);
      loadingHistoryRef.current = false;
      setActiveTurnId(null);
      setItems([]);
      setTurnTimings({});
      turnTimingsRef.current = {};
      turnsCursorRef.current = null;
      setHasMoreHistory(false);
      setLoadingHistory(false);
      return thread;
    },
    [clearStreamingDeltas, rpc, watchThread]
  );

  const insertOptimisticUserMessage = useCallback((item: ThreadItem) => {
    setItems(current => {
      const next = upsertItem(current, item, false, turnTimingsRef.current);
      itemsRef.current = next;
      return next;
    });
  }, []);

  const removeOptimisticUserMessage = useCallback((id: string) => {
    setItems(current => {
      const next = current.filter(item => !(item.type === 'userMessage' &&
        item.id === id && item.optimistic));
      itemsRef.current = next;
      return next;
    });
  }, []);

  const sendTurn = useCallback(
    async (threadId: string, text: string, settings: ThreadSettingsPatch = {}, attachments: ComposerAttachment[] = [], skills: SkillInfo[] = []) => {
      const clean = text.trim();
      if (!clean && attachments.length === 0 && skills.length === 0) return;

      const input = turnInput(clean, attachments, skills);
      const clientUserMessageId = randomUUID();
      // Mirror steerTurn's optimistic chain for an existing, currently open
      // chat: show the user's message immediately and let the native echo
      // reconcile it by clientUserMessageId. Brand-new chats keep the
      // established path because their item list is not mounted yet.
      const optimistic: ThreadItem | null =
        activeThreadRef.current === threadId && !newThreadsRef.current.has(threadId)
          ? { type: 'userMessage', id: clientUserMessageId, content: input,
              startedAtMs: Date.now(), optimistic: 'sending' }
          : null;
      if (optimistic) insertOptimisticUserMessage(optimistic);
      try {
        if (!newThreadsRef.current.has(threadId)) await rpc('thread/resume', { threadId, excludeTurns: true });
        const result = await rpc<{ turn: TurnTiming }>('turn/start', {
          threadId,
          input,
          clientUserMessageId,
          ...(settings.model ? { model: settings.model } : {}),
          ...tierPatch(settings.serviceTier),
          ...(settings.effort ? { effort: settings.effort } : {}),
          ...(settings.permissions ? permissionProfileUpdate(settings.permissions) : {}),
          ...(settings.collaborationMode ? { collaborationMode: settings.collaborationMode } : {})
        });
        newThreadsRef.current.delete(threadId);
        if (result.turn?.id && activeThreadRef.current === threadId) {
          turnRevisionRef.current += 1;
          activeTurnIdRef.current = result.turn.id;
          setActiveTurnId(result.turn.id);
          setTurnTimings((current) => ({ ...current, [result.turn.id]: projectTurnTiming(result.turn) }));
          // Attach the answered turn to the optimistic send so its native
          // echo upserts in place when it carries the native item id.
          if (optimistic) setItems(current => {
            const next = current.map(item => item.type === 'userMessage' &&
              item.id === clientUserMessageId && item.optimistic
              ? { ...item, turnId: result.turn!.id, optimistic: 'unconfirmed' as const } : item);
            itemsRef.current = next;
            return next;
          });
        }
        return result.turn?.id;
      } catch (error) {
        if (optimistic) removeOptimisticUserMessage(clientUserMessageId);
        throw error;
      }
    },
    [rpc]
  );

  const setThreadSettings = useCallback(
    async (threadId: string, settings: ThreadSettingsPatch) => {
      if (settings.cwd && activeThreadRef.current === threadId && activeTurnIdRef.current) {
        throw new Error('请等待当前轮次结束后再切换根目录。');
      }
      const revision = (threadSettingsRevisionRef.current.get(threadId) ?? 0) + 1;
      threadSettingsRevisionRef.current.set(threadId, revision);
      await rpc('thread/settings/update', {
        threadId, ...settings,
        ...(settings.permissions ? permissionProfileUpdate(settings.permissions) : {})
      });
      // A native settings event emitted while this RPC was in flight is newer
      // than the acknowledgement and must win.
      if (threadSettingsRevisionRef.current.get(threadId) !== revision) return;
      const patch: Partial<Thread> = {
        ...(settings.cwd !== undefined ? { cwd: settings.cwd } : {}),
        ...(settings.model !== undefined ? { model: settings.model } : {}),
        ...(settings.effort !== undefined ? { reasoningEffort: settings.effort } : {}),
        ...(settings.permissions !== undefined ? { permissionProfile: settings.permissions } : {}),
        ...(settings.collaborationMode !== undefined ? { collaborationMode: settings.collaborationMode } : {})
      };
      recordThreadMetadata(threadId, patch);
      updateThread(threadId, thread => ({ ...thread, ...patch }));
      setActiveThread((current) =>
        current?.id === threadId
          ? { ...current, ...patch }
          : current
      );
    },
    [rpc, recordThreadMetadata]
  );

  const renameThread = useCallback(async (threadId: string, name: string) => {
    await rpc('thread/name/set', { threadId, name });
    recordThreadMetadata(threadId, { name });
    updateThread(threadId, thread => ({ ...thread, name }));
    setActiveThread((current) => current?.id === threadId ? { ...current, name } : current);
  }, [rpc, recordThreadMetadata]);

  const archiveThread = useCallback(async (threadId: string, archived: boolean) => {
    await rpc(archived ? 'thread/archive' : 'thread/unarchive', { threadId });
    if (activeThreadRef.current === threadId) closeThread();
    await refreshThreads();
  }, [closeThread, refreshThreads, rpc]);

  const toggleArchived = useCallback(async () => {
    closeThread();
    await toggleArchivedMode();
  }, [closeThread, toggleArchivedMode]);

  const listSkills = useCallback(async (cwd?: string): Promise<SkillsResult> => {
    const result = await rpc<{ data: Array<{ skills: SkillInfo[]; errors: SkillsResult['errors'] }> }>(
      'skills/list', { ...(cwd ? { cwds: [cwd] } : {}) }
    );
    return {
      skills: [...new Map(result.data.flatMap((entry) => entry.skills).map((skill) => [skill.path, skill])).values()],
      errors: result.data.flatMap((entry) => entry.errors)
    };
  }, [rpc]);

  const listModes = useCallback(() => rpc<{ data: Array<{ mode: string | null }> }>('collaborationMode/list'), [rpc]);

  const listMcp = useCallback(async (threadId?: string) => {
    const data: McpStatus[] = [];
    let cursor: string | null = null;
    do {
      const page: { data: McpStatus[]; nextCursor?: string | null } = await rpc('mcpServerStatus/list', {
        limit: 100, detail: 'toolsAndAuthOnly', ...(cursor ? { cursor } : {}), ...(threadId ? { threadId } : {})
      });
      data.push(...page.data);
      cursor = page.nextCursor ?? null;
    } while (cursor);
    return data;
  }, [rpc]);

  const compactThread = useCallback(async (threadId: string) => {
    await rpc('thread/compact/start', { threadId });
  }, [rpc]);

  const reviewThread = useCallback(async (threadId: string, target: ReviewTarget) => {
    const result = await rpc<{ turn: { id: string } }>('review/start', { threadId, target, delivery: 'inline' });
    if (activeThreadRef.current === threadId && result.turn?.id) {
      turnRevisionRef.current += 1;
      activeTurnIdRef.current = result.turn.id;
      setActiveTurnId(result.turn.id);
    }
  }, [rpc]);

  const forkThread = useCallback(async (threadId: string, lastTurnId?: string) => {
    const result = await rpc<{ thread: Thread }>('thread/fork', {
      threadId, excludeTurns: true, deferGoalContinuation: true, ...(lastTurnId ? { lastTurnId } : {})
    });
    appendThread(result.thread);
    await openThread(result.thread.id);
    await refreshThreads();
  }, [rpc, openThread, refreshThreads]);

  const resetRevertedHistory = useCallback((threadId: string) => {
    historyCacheRef.current.delete(threadId);
    void removeDeviceChat(threadId);
    if (activeThreadRef.current !== threadId) return;
    selectionVersionRef.current += 1;
    historyRevisionRef.current += 1;
    turnRevisionRef.current += 1;
    historyRequestsRef.current.cancel();
    clearEarlierPages();
    navigationCacheRef.current.clear();
    clearStreamingDeltas();
    setItems([]);
    itemsRef.current = [];
    setTurnTimings({});
    turnTimingsRef.current = {};
    setOutlineTurns([]);
    setActiveTurnId(null);
    activeTurnIdRef.current = null;
    turnsCursorRef.current = null;
    olderHistoryCursorRef.current = null;
    newerHistoryCursorRef.current = null;
    historyReadingRef.current = { threadId, reading: false };
    viewingHistoryRef.current = false;
    setViewingHistory(false);
    setHasNewerHistory(false);
    setHasMoreHistory(false);
    setLoadingHistory(false);
    loadingHistoryRef.current = false;
    setLoadingLaterHistory(false);
    setRevealingHistory(false);
    pendingRevealRef.current = null;
  }, [clearStreamingDeltas]);

  const editInterruptedMessage = useCallback(async (threadId: string, item: UserMessage, text: string,
    settings: ThreadSettingsPatch = {}) => {
    if (messageEditRef.current) throw new Error('消息正在更新，请等待操作完成。');
    const selection = editSelectionRef.current;
    const channel = socketRef.current;
    const current = () => activeThreadRef.current === threadId && !activeTurnIdRef.current &&
      editSelectionRef.current === selection && socketRef.current === channel &&
      !isArchived() && channel?.readyState === WebSocket.OPEN;
    if (!current() || viewingHistoryRef.current) throw new Error('请等待任务停止并返回最新消息后再编辑。');
    messageEditRef.current = true; setMessageEditPending(true);
    try {
      const result = await replaceInterruptedMessage(rpc, threadId, item, text, {
        ...(settings.model ? { model: settings.model } : {}),
        ...(settings.effort ? { effort: settings.effort } : {}),
        ...(settings.permissions ? permissionProfileUpdate(settings.permissions) : {}),
        ...(settings.collaborationMode ? { collaborationMode: settings.collaborationMode } : {})
      }, current, () => resetRevertedHistory(threadId));
      if (result.turn?.id && activeThreadRef.current === threadId) {
        turnRevisionRef.current += 1;
        activeTurnIdRef.current = result.turn.id;
        setActiveTurnId(result.turn.id);
        setTurnTimings(value => ({ ...value, [result.turn.id]: projectTurnTiming(result.turn) }));
      }
      void refreshThreads().catch(() => undefined);
    } finally {
      messageEditRef.current = false; setMessageEditPending(false);
      if (activeThreadRef.current === threadId) void openThread(threadId, { silent: true }).catch(() => undefined);
    }
  }, [rpc, resetRevertedHistory, refreshThreads, openThread, isArchived]);

  const refreshActiveHistory = useCallback(() => {
    const threadId = activeThreadRef.current;
    if (!threadId || viewingHistoryRef.current ||
        (historyReadingRef.current.threadId === threadId && historyReadingRef.current.reading)) return;
    historyRefreshNextRef.current = { threadId, version: selectionVersionRef.current };
    if (historyRefreshRef.current) return;
    historyRefreshRef.current = (async () => {
      while (historyRefreshNextRef.current) {
        const opening = openingThreadRef.current;
        if (opening) { await opening.settled; continue; }
        const next = historyRefreshNextRef.current;
        historyRefreshNextRef.current = null;
        if (!next) continue;
        if (activeThreadRef.current !== next.threadId || selectionVersionRef.current !== next.version ||
            viewingHistoryRef.current ||
            (historyReadingRef.current.threadId === next.threadId && historyReadingRef.current.reading) ||
            disposedRef.current) continue;
        await openThread(next.threadId, { silent: true, preserveHistory: true }).catch(() => undefined);
      }
    })().finally(() => { historyRefreshRef.current = null; });
  }, [openThread]);

  const steerTurn = useCallback(
    async (threadId: string, turnId: string, text: string, attachments: ComposerAttachment[] = [], skills: SkillInfo[] = []) => {
      const clientUserMessageId = randomUUID();
      const input = turnInput(text, attachments, skills);
      // Question answers must stay in their native question dock until the
      // bridge confirms them; inserting them as user rows would hide a
      // failed answer and discard its retry state.
      const optimisticUserMessage = !/^<send_user_message_question_reply>/.test(text.trim());
      const optimistic: ThreadItem = {
        type: 'userMessage',
        id: clientUserMessageId,
        turnId,
        content: input,
        startedAtMs: Date.now(),
        optimistic: 'sending'
      };
      if (optimisticUserMessage) insertOptimisticUserMessage(optimistic);
      try {
        await rpc('turn/steer', { threadId, expectedTurnId: turnId, clientUserMessageId, input });
      } catch (error) {
        if (optimisticUserMessage) removeOptimisticUserMessage(clientUserMessageId);
        throw error;
      }
    },
    [rpc]
  );

  const steerQueued = useCallback(
    async (threadId: string, turnId: string, message: QueuedSubmission) => {
      // Reuse the queued submission's own clientUserMessageId so the native
      // echo reconciles with this optimistic row instead of duplicating it.
      // Queued inputs are composer submissions, never question replies, so
      // steerTurn's question-envelope exception does not apply here.
      const optimistic: ThreadItem = {
        type: 'userMessage',
        id: message.clientUserMessageId,
        turnId,
        content: message.input,
        startedAtMs: Date.now(),
        optimistic: 'sending'
      };
      insertOptimisticUserMessage(optimistic);
      try {
        await rpc('turn/steer', {
          threadId, expectedTurnId: turnId,
          clientUserMessageId: message.clientUserMessageId, input: message.input
        });
      } catch (error) {
        removeOptimisticUserMessage(message.clientUserMessageId);
        throw error;
      }
    },
    [rpc]
  );

  const setGoal = useCallback(async (threadId: string, update: GoalUpdate) => {
    const params = goalUpdateParams(threadId, update);
    const revision = ++goalRevisionRef.current;
    console.debug('[thread-dock] goal update started', { status: update.status, editing: update.objective !== undefined });
    const result = await rpc<{ goal: unknown }>('thread/goal/set', params);
    const goal = parseThreadGoal(result);
    if (!goal || goal.threadId !== threadId) throw new Error('Invalid goal update response.');
    if (activeThreadRef.current === threadId && goalRevisionRef.current === revision) setActiveGoal(goal);
    console.debug('[thread-dock] goal update finished', { status: goal.status });
  }, [rpc]);

  const clearGoal = useCallback(async (threadId: string) => {
    const revision = ++goalRevisionRef.current;
    console.debug('[thread-dock] goal clear started');
    const result = await rpc<{ cleared: boolean }>('thread/goal/clear', { threadId, origin: 'user' });
    if (typeof result.cleared !== 'boolean') throw new Error('Invalid goal clear response.');
    if (activeThreadRef.current === threadId && goalRevisionRef.current === revision) setActiveGoal(null);
    console.debug('[thread-dock] goal clear finished', { cleared: result.cleared });
  }, [rpc]);

  const interruptTurn = useCallback(
    async (threadId: string, turnId: string) => {
      await rpc('turn/interrupt', { threadId, turnId });
    },
    [rpc]
  );

  const scheduleThreadRefresh = useCallback((threadId?: string) => {
    dirtyThreadIdsRef.current.add(threadId || '*');
    if (refreshThreadsTimerRef.current) window.clearTimeout(refreshThreadsTimerRef.current);
    refreshThreadsTimerRef.current = window.setTimeout(() => {
      refreshThreadsTimerRef.current = null;
      const ids = [...dirtyThreadIdsRef.current];
      dirtyThreadIdsRef.current.clear();
      void (async () => {
        await yieldToInteraction();
        if (ids.includes('*')) { await refreshThreads(); return; }
        for (const threadId of ids) {
          const { thread } = await rpc<{ thread: Thread }>('thread/read', { threadId, includeTurns: false });
          if (isTaskThread(thread) && Boolean(thread.archived) === isArchived()) {
            replaceThread(thread);
          } else {
            removeThread(thread.id);
          }
        }
      })().catch(() => undefined);
    }, 800);
  }, [isArchived, refreshThreads, removeThread, replaceThread, rpc]);

  const rejectPendingServerResponses = useCallback((error: Error) => {
    for (const pending of pendingServerResponsesRef.current.values()) {
      window.clearTimeout(pending.timeout);
      pending.reject(error);
    }
    pendingServerResponsesRef.current.clear();
  }, []);

  const respondToRequest = useCallback((request: ServerRequest, result: unknown): Promise<void> => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Remote connection is not ready.'));
    }

    if (!connected || bridgeStatus.status !== 'ready' || request.stale || !serverRequests.includes(request)) {
      return Promise.reject(new Error('审批尚未重新确认，请等待连接恢复。'));
    }
    const key = requestKey(request.requestId);
    const existing = pendingServerResponsesRef.current.get(key);
    if (existing) return existing.promise;

    let finish!: () => void;
    let fail!: (error: Error) => void;
    const promise = new Promise<void>((resolve, reject) => { finish = resolve; fail = reject; });
    {
      const resolve = finish;
      const reject = fail;
      const timeout = window.setTimeout(() => {
        pendingServerResponsesRef.current.delete(key);
        reject(new Error('Approval response was not acknowledged.'));
      }, 10_000);
      pendingServerResponsesRef.current.set(key, { resolve, reject, timeout, promise });
      try {
        socket.send(
          JSON.stringify({
            type: 'server.request.respond',
            requestId: request.requestId,
            result
          })
        );
      } catch (error) {
        window.clearTimeout(timeout);
        pendingServerResponsesRef.current.delete(key);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }
    return promise;
  }, [connected, bridgeStatus.status, serverRequests]);

  useEffect(() => {
    disposedRef.current = false;
    if (!authenticated) return;
    let stopped = false;
    let initialThreadsLoaded = false;
    const loadInitialThreads = (page?: NonNullable<WorkspaceBootstrap['threads']>) => {
      if (initialThreadsLoaded) return Promise.resolve(getThreads());
      return refreshThreads(isArchived() ? undefined : page).then(result => {
        initialThreadsLoaded = true;
        return result;
      });
    };
    const reportInitialFailure = (error: unknown) => {
      if (!stopped && !isAbortedRequest(error)) setLastError(error instanceof Error ? error.message : String(error));
    };
    const bootstrapTimer = window.setTimeout(() => {
      if (!stopped) void loadInitialThreads().catch(reportInitialFailure);
    }, 1500);
    const snapshotRequest = Promise.resolve(bootstrap ?? bootstrapRequest ?? null).then(snapshot => {
      if (stopped) return null;
      if (!hasSeenNative('models') && metadataVersion('models') === 0 && snapshot?.models) {
        markNativeSeen('models');
        replaceCatalog('models', snapshot.models.data ?? []);
      }
      if (!hasSeenNative('projects') && metadataVersion('projects') === 0 && snapshot?.projects) {
        markNativeSeen('projects');
        replaceCatalog('projects', snapshot.projects.data ?? []);
      }
      if (snapshot?.cursor && !replayCursorRef.current) replayCursorRef.current = snapshot.cursor;
      return snapshot;
    });
    // Catalogs must not wait for a working realtime route or for each other.
    let metadataTimer: number | undefined;
    const metadataSnapshot = Promise.race([
      snapshotRequest.catch(() => null),
      new Promise<null>(resolve => { metadataTimer = window.setTimeout(() => resolve(null), 1500); })
    ]).finally(() => window.clearTimeout(metadataTimer));
    const loadMetadata = async (kind: 'models' | 'projects') => {
      try {
        const snapshot = await metadataSnapshot;
        if (stopped || snapshot?.[kind] || metadataVersion(kind) > 0) return;
        await refreshMetadata(kind);
      } catch (error) {
        if (error instanceof HttpError && error.status === 401) authExpiredRef.current?.();
        else if (!stopped && !isAbortedRequest(error)) setLastError(error instanceof Error ? error.message : String(error));
      }
    };
    const recoverMetadata = (force = false) => {
      if (stopped || document.visibilityState !== 'visible' || !navigator.onLine) return;
      for (const kind of ['models', 'projects'] as const) {
        if (force || !hasSeenNative(kind) || metadataFailed(kind)) {
          void refreshMetadata(kind).catch(reportInitialFailure);
        }
      }
    };
    setMetadataRecovery(recoverMetadata);
    void loadMetadata('models');
    void loadMetadata('projects');
    // HTTP can populate and page tasks while the socket is still connecting.
    void snapshotRequest.then(snapshot => {
      window.clearTimeout(bootstrapTimer);
      if (!stopped) return loadInitialThreads(snapshot?.threads ?? undefined);
    }).catch(reportInitialFailure);
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const connection = new RemoteConnection({
      url: `${protocol}//${window.location.host}/ws`,
      httpFallback: '/api/connection',
      readyType: 'sync.ready',
      onSocket: (socket) => { socketRef.current = socket; },
      onOpen: () => {
        const cursor = replayCursorRef.current;
        socketRef.current?.send(JSON.stringify({ type: 'sync.resume',
          epoch: cursor?.epoch ?? null, after: cursor?.sequence ?? 0,
          threadId: activeThreadRef.current, additionalThreadIds: additionalThreadsRef.current }));
      },
      onMessage: (message) => {
        if (message.type !== 'sync.ready') { handleMessage(message); return; }
        replayCursorRef.current = { epoch: message.epoch, sequence: message.sequence };
        lastRecoveryRef.current = Date.now();
        setConnected(true);
        setConnectionError(false);
        markStartup('connected');
        watchThread(activeThreadRef.current);
        const initial = !initializedRef.current;
        if (!initial && !message.resumed) {
          recoverMetadata(true);
        } else recoverMetadata(!initial);
        retryThreadsIfNeeded();
        const threadId = activeThreadRef.current;
        if (threadId && openingThreadRef.current?.threadId !== threadId && (!message.resumed ||
            verifiedThreadRef.current !== threadId || timedThreadRef.current !== threadId)) {
          void openThread(threadId, { silent: true, preserveHistory: true }).catch(() => undefined);
        }
        if (message.resumed && initializedRef.current) return;
        const socket = socketRef.current;
        void (async () => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const snapshot = initial ? await Promise.race([
            snapshotRequest,
            new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 1500); })
          ]).finally(() => clearTimeout(timer)) : null;
          if (stopped || socketRef.current !== socket) return;
          const results = await Promise.allSettled([
            initial ? loadInitialThreads(snapshot?.threads ?? undefined) : refreshThreads()
          ]);
          if (socketRef.current === socket && results.every(result => result.status === 'fulfilled')) {
            initializedRef.current = true;
          }
        })();
        outlineRefreshRef.current?.();
      },
      onDisconnect: (error) => {
        if ('status' in error && error.status === 401) { authExpiredRef.current?.(); return; }
        setConnected(false);
        setServerRequests(current => current.map(request => ({ ...request, stale: true })));
        setConnectionError(true);
        flushStreamingDeltas();
        requestRegistryRef.current.rejectAll(error);
        rejectPendingServerResponses(error);
      }
    });
    connectionRef.current = connection;
    let tasksWereHidden = document.visibilityState !== 'visible';
    let tasksWereOffline = !navigator.onLine;
    const recoverTasks = (event: Event) => {
      let resumed = false;
      if (event.type === 'offline') { tasksWereOffline = true; return; }
      if (event.type === 'online') {
        resumed = tasksWereOffline;
        tasksWereOffline = false;
      }
      if (event.type === 'visibilitychange') {
        resumed = tasksWereHidden && document.visibilityState === 'visible';
        tasksWereHidden = document.visibilityState !== 'visible';
      }
      if (stopped || document.visibilityState !== 'visible' || !navigator.onLine) return;
      recoverMetadata();
      recoverTaskRead(resumed);
    };
    window.addEventListener('online', recoverTasks);
    window.addEventListener('offline', recoverTasks);
    window.addEventListener('focus', recoverTasks);
    document.addEventListener('visibilitychange', recoverTasks);
    connection.start();
    return () => {
      stopped = true;
      window.clearTimeout(bootstrapTimer);
      window.clearTimeout(metadataTimer);
      disposeReads();
      window.removeEventListener('online', recoverTasks);
      window.removeEventListener('offline', recoverTasks);
      window.removeEventListener('focus', recoverTasks);
      document.removeEventListener('visibilitychange', recoverTasks);
      disposedRef.current = true;
      editSelectionRef.current += 1;
      clearEarlierPages();
      selectionVersionRef.current += 1;
      permissionRequestVersionRef.current += 1;
      historyRequestsRef.current.cancel();
      permissionRequestsRef.current.cancel();
      if (refreshThreadsTimerRef.current) window.clearTimeout(refreshThreadsTimerRef.current);
      clearStreamingDeltas();
      connection.dispose();
      if (connectionRef.current === connection) connectionRef.current = null;
      requestRegistryRef.current.rejectAll(new Error('Remote connection closed.'));
      rejectPendingServerResponses(new Error('Remote connection closed.'));
    };
  }, [authenticated, bootstrap, bootstrapRequest, clearStreamingDeltas, disposeReads, flushStreamingDeltas,
    openThread, recoverTaskRead, refreshMetadata, refreshThreads, rejectPendingServerResponses, retryThreadsIfNeeded,
    rpc, setMetadataRecovery, watchThread]);

  useEffect(() => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      watchThread(activeThreadId);
    }
  }, [activeThreadId, connected]);

  useEffect(() => {
    if (!authenticated || !connected) return;
    const recover = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastHistoryReadRef.current >= 15_000) {
        lastHistoryReadRef.current = now;
        refreshActiveHistory();
      }
      if (now - lastRecoveryRef.current >= 300_000) {
        lastRecoveryRef.current = now;
        void refreshThreads().catch(() => undefined);
      }
    };
    const timer = window.setInterval(recover, 300_000);
    window.addEventListener('focus', recover);
    document.addEventListener('visibilitychange', recover);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', recover);
      document.removeEventListener('visibilitychange', recover);
    };
  }, [authenticated, connected, refreshActiveHistory, refreshThreads]);

  function handleMessage(message: ServerMessage): void {
    if (message.sequence != null && message.epoch && replayCursorRef.current?.epoch !== message.epoch) {
      replayCursorRef.current = { epoch: message.epoch, sequence: 0 };
    }
    if (message.sequence != null && replayCursorRef.current) {
      if (message.sequence <= replayCursorRef.current.sequence) return;
      replayCursorRef.current.sequence = message.sequence;
    }
    if (message.type === 'rpc.result') {
      requestRegistryRef.current.resolve(message.id, message.result);
      return;
    }

    if (message.type === 'rpc.error') {
      requestRegistryRef.current.reject(message.id,
        Object.assign(new Error(nativeRpcErrorMessage(message.error)),
          Number.isInteger(message.error.code) ? { code: message.error.code } : {}));
      return;
    }

    if (message.type === 'bridge.status') {
      if (message.status !== 'ready') setServerRequests(current => current.map(request => ({ ...request, stale: true })));
      setBridgeStatus({ status: message.status, ...(message.message ? { message: message.message } : {}) });
      if (message.status === 'ready' && replayCursorRef.current) {
        lastRecoveryRef.current = 0;
        requestMetadataRecovery(true);
      }
      return;
    }

    if (message.type === 'questions.snapshot') {
      setQuestionCounts(Object.fromEntries(Object.entries(message.counts ?? {}).filter(([id, count]) =>
        id && Number.isSafeInteger(count) && count > 0)));
      return;
    }

    if (message.type === 'server.request.snapshot') {
      setServerRequests(
        message.requests.map((request) => ({
          requestId: request.requestId,
          method: request.method,
          params: request.params as Record<string, unknown>
        }))
      );
      return;
    }

    if (message.type === 'server.request') {
      setServerRequests((current) => [
        ...current.filter((entry) => requestKey(entry.requestId) !== requestKey(message.requestId)),
        { requestId: message.requestId, method: message.method, params: message.params as Record<string, unknown> }
      ]);
      return;
    }

    if (message.type === 'server.request.resolved') {
      const key = requestKey(message.requestId);
      const pending = pendingServerResponsesRef.current.get(key);
      if (pending) {
        window.clearTimeout(pending.timeout);
        pending.resolve();
        pendingServerResponsesRef.current.delete(key);
      }
      setServerRequests((current) => current.filter((entry) => requestKey(entry.requestId) !== key));
      return;
    }

    if (message.type === 'server.request.failed') {
      const key = requestKey(message.requestId);
      const pending = pendingServerResponsesRef.current.get(key);
      if (pending) {
        window.clearTimeout(pending.timeout);
        pending.reject(new Error(message.error.message));
        pendingServerResponsesRef.current.delete(key);
      }
      // The originating approval card handles the rejected promise.
      return;
    }

    if (message.type === 'event') {
      handleCodexEvent(message.method, message.params as Record<string, unknown>);
      return;
    }

    if (message.type === 'error') {
      setLastError(message.error.message);
    }
  }

  function ingestTurnItems(turnId: string, incoming: ThreadItem[] | undefined, timing: TurnTiming): void {
    setItems(current => mergeEmbeddedTurnItems(current, turnId, incoming, viewingHistoryRef.current,
      { ...turnTimingsRef.current, [turnId]: timing }));
  }

  function handleCodexEvent(method: string, params: Record<string, unknown>): void {
    if (params.threadId === activeThreadRef.current) {
      setTurnTimings(current => viewingHistoryRef.current && typeof params.turnId === 'string' && !current[params.turnId]
        ? current : runtimeTurnError(current, method, params));
    }
    for (const listener of eventListenersRef.current) listener(method, params);
    const eventThread = params.thread as Thread | undefined;
    const eventThreadId = String(params.threadId ?? eventThread?.id ?? '');
    if (/^(thread|turn|item)\//.test(method)) {
      navigationRevisionRef.current++;
      const turnId = params.turnId ?? (params.turn as { id?: string } | undefined)?.id;
      for (const [key, entry] of navigationCacheRef.current) {
        if (entry.threadId === eventThreadId && (!turnId || entry.turnId === turnId)) navigationCacheRef.current.delete(key);
      }
    }
    if (eventThread?.ephemeral || eventThreadId !== activeThreadRef.current && additionalThreadsRef.current.includes(eventThreadId)) return;
    if (method === 'thread/tokenUsage/updated') {
      const threadId = String(params.threadId ?? '');
      const usage = params.tokenUsage as ContextUsage | undefined;
      if (threadId && usage) setTokenUsage((current) => ({ ...current, [threadId]: usage }));
    }
    if (method === 'remote/connected') {
      scheduleThreadRefresh();
      refreshActiveHistory();
      requestMetadataRecovery(true);
    }
    if (method === 'thread/compacted') {
      // Compaction rewrote this thread's history: pages prepared or cached
      // against the pre-compaction cursors must never be served again. The
      // silent refresh below skips the selection-change cleanup, so drop
      // them here, with the same joint clear as every other invalidation.
      // Advancing the history revision also rejects a page the chain had
      // already handed to the foreground but that has not committed yet:
      // clearing cannot abort a taken promise, the revision check can.
      const threadId = String(params.threadId ?? '');
      if (threadId) invalidateAfterCompaction(threadId, {
        ...(threadId === activeThreadRef.current ? { chain: earlierChainRef.current } : {}),
        historyCache: historyCacheRef.current
      }, {
        advanceHistoryRevision: () => {
          if (threadId === activeThreadRef.current) historyRevisionRef.current += 1;
        },
        removeDeviceSnapshot: (id) => { void removeDeviceChat(id); }
      });
      if (threadId === activeThreadRef.current) refreshActiveHistory();
    }
    if (method === 'thread/reverted') {
      resetRevertedHistory(eventThreadId);
      scheduleThreadRefresh();
      if (eventThreadId === activeThreadRef.current && !messageEditRef.current) {
        void openThread(eventThreadId, { silent: true }).catch(() => undefined);
      }
    }
    if (method === 'thread/goal/updated') {
      const threadId = String(params.threadId ?? '');
      if (threadId === activeThreadRef.current) { goalRevisionRef.current++; setActiveGoal(parseThreadGoal(params)); }
    }
    if (method === 'thread/goal/cleared') {
      const threadId = String(params.threadId ?? '');
      if (threadId === activeThreadRef.current) { goalRevisionRef.current++; setActiveGoal(null); }
    }
    if (method === 'thread/started') {
      const thread = params.thread as Thread | undefined;
      if (thread && isTaskThread(thread) && !isArchived()) appendThread(thread);
    }

    if (method.startsWith('project/')) {
      void yieldToInteraction().then(refreshProjects).catch(() => undefined);
    }
    if (method === 'thread/unarchived') scheduleThreadRefresh(String(params.threadId ?? ''));

    if (method === 'thread/status/changed') {
      const threadId = String(params.threadId ?? '');
      const status = params.status as Thread['status'] | undefined;
      if (threadId && status) {
        recordThreadMetadata(threadId, { status });
        if (!getThread(threadId)) scheduleThreadRefresh(threadId);
        updateThread(threadId, thread => ({ ...thread, status }));
        setActiveThread((current) => (current?.id === threadId ? { ...current, status } : current));
        if (threadId === activeThreadRef.current && status.type !== 'active') {
          const current = activeTurnIdRef.current;
          const active = activeTurnIdFromTimings(current, turnTimingsRef.current);
          if (active !== current) {
            turnRevisionRef.current += 1;
            activeTurnIdRef.current = active;
            setActiveTurnId(active);
          }
        }
      }
    }

    if (method === 'thread/name/updated') {
      const threadId = String(params.threadId ?? '');
      const name = typeof params.threadName === 'string' ? params.threadName : typeof params.name === 'string' ? params.name : null;
      if (threadId) {
        recordThreadMetadata(threadId, { name });
        updateThread(threadId, thread => ({ ...thread, name }));
        setActiveThread((current) => (current?.id === threadId ? { ...current, name } : current));
      }
    }

    if (method === 'thread/settings/updated') {
      const threadId = String(params.threadId ?? '');
      const settings = params.threadSettings as
        | ({ cwd?: string; model?: string; effort?: string | null; serviceTier?: string | null; collaborationMode?: CollaborationMode } & PermissionSettings)
        | undefined;
      if (threadId && settings) {
        threadSettingsRevisionRef.current.set(threadId,
          (threadSettingsRevisionRef.current.get(threadId) ?? 0) + 1);
        const hasPermissionSettings = 'activePermissionProfile' in settings ||
          'sandboxPolicy' in settings || 'sandbox' in settings ||
          'default_permissions' in settings || 'sandbox_mode' in settings;
        const patch: Partial<Thread> = {
          ...(settings.cwd !== undefined ? { cwd: settings.cwd } : {}),
          ...(settings.model !== undefined ? { model: settings.model } : {}),
          ...(settings.effort !== undefined ? { reasoningEffort: settings.effort } : {}),
          ...tierPatch(settings.serviceTier),
          ...(settings.collaborationMode !== undefined ? { collaborationMode: settings.collaborationMode } : {}),
          ...(hasPermissionSettings ? { permissionProfile: permissionProfileId(settings) } : {})
        };
        recordThreadMetadata(threadId, patch);
        updateThread(threadId, thread => ({ ...thread, ...patch }));
        setActiveThread((current) =>
          current?.id === threadId
            ? { ...current, ...patch }
            : current
        );
      }
    }

    if (method === 'thread/project/updated') {
      const threadId = String(params.threadId ?? '');
      const projectId =
        typeof params.projectId === 'string' ? params.projectId : null;
      if (threadId) {
        recordThreadMetadata(threadId, { projectId });
        updateThread(threadId, thread => ({ ...thread, projectId }));
        setActiveThread((current) => (current?.id === threadId ? { ...current, projectId } : current));
      }
    }

    if (method === 'thread/archived' || method === 'thread/deleted') {
      const threadId = String(params.threadId ?? '');
      if (threadId) {
        historyCacheRef.current.delete(threadId);
        void removeDeviceChat(threadId);
        removeThread(threadId);
        if (threadId === activeThreadRef.current) closeThread();
      }
    }

    if (method === 'serverRequest/resolved') {
      const requestId = params.requestId as string | number | undefined;
      if (requestId !== undefined) {
        const key = requestKey(requestId);
        setServerRequests((current) => current.filter((entry) => requestKey(entry.requestId) !== key));
      }
    }

    if (method === 'item/started' && params.threadId === activeThreadRef.current) {
      const item = params.item as ThreadItem | undefined;
      if (item?.id) {
        setItems((current) => {
          const reconciled = reconcileOptimisticUserMessages(current, [item], String(params.turnId ?? ''));
          return viewingHistoryRef.current && !reconciled.some(entry =>
            itemKey(entry) === itemKey({ id: item.id, turnId: String(params.turnId ?? '') })) ? reconciled
            : upsertItem(reconciled, { ...item, turnId: String(params.turnId ?? ''),
              startedAtMs: params.startedAtMs as number | null ?? null }, false, turnTimingsRef.current);
        });
      }
    }

    if (method === 'turn/started' && params.threadId === activeThreadRef.current) {
      const turn = params.turn as Turn | undefined;
      if (turn?.id) {
        turnRevisionRef.current += 1;
        activeTurnIdRef.current = turn.id;
        setActiveTurnId(turn.id);
        const { items: turnItems, ...timing } = turn;
        setTurnTimings((current) => ({ ...current, [turn.id]: projectTurnTiming(timing) }));
        ingestTurnItems(turn.id, turnItems, projectTurnTiming(timing));
      }
    }
    if (method === 'turn/started') scheduleThreadRefresh(String(params.threadId ?? ''));

    if (method === 'item/completed' && params.threadId === activeThreadRef.current) {
      const item = params.item as ThreadItem | undefined;
      if (item?.id) {
        flushStreamingDeltas();
        setItems((current) => {
          const reconciled = reconcileOptimisticUserMessages(current, [item], String(params.turnId ?? ''));
          return viewingHistoryRef.current && !reconciled.some(entry =>
            itemKey(entry) === itemKey({ id: item.id, turnId: String(params.turnId ?? '') })) ? reconciled
            : upsertItem(reconciled, { ...item, turnId: String(params.turnId ?? ''),
              completedAtMs: params.completedAtMs as number | null ?? null }, false, turnTimingsRef.current);
        });
      }
    }

    if (method === 'item/agentMessage/delta' && params.threadId === activeThreadRef.current) {
      const itemId = String(params.itemId ?? '');
      const delta = String(params.delta ?? '');
      if (itemId && delta) queueStreamingDelta('agent', itemId, delta, String(params.turnId ?? ''));
    }

    if (method === 'item/commandExecution/outputDelta' && params.threadId === activeThreadRef.current) {
      const itemId = String(params.itemId ?? '');
      const delta = String(params.delta ?? '');
      if (itemId && delta) queueStreamingDelta('command', itemId, delta, String(params.turnId ?? ''));
    }

    if (method === 'turn/completed') {
      const threadId = String(params.threadId ?? '');
      if (threadId === activeThreadRef.current) {
        flushStreamingDeltas();
        const turn = params.turn as Turn | undefined;
        if (turn?.id) {
          const { items: turnItems, ...timing } = turn;
          setTurnTimings((current) => ({ ...current, [turn.id]: projectTurnTiming(timing) }));
          ingestTurnItems(turn.id, turnItems, projectTurnTiming(timing));
        }
        turnRevisionRef.current += 1;
        if (turn?.id === activeTurnIdRef.current) {
          activeTurnIdRef.current = null;
          setActiveTurnId(null);
        }
        refreshActiveHistory();
      }
      scheduleThreadRefresh(threadId);
      if (threadId === activeThreadRef.current) outlineRefreshRef.current?.();
    }
  }

  const status = useMemo(() => {
    if (!authenticated) return 'authenticated' as const;
    if (!connected) return 'disconnected' as const;
    if (bridgeStatus.status === 'ready') return 'ready' as const;
    return bridgeStatus.status;
  }, [authenticated, bridgeStatus.status, connected]);

  return {
    authenticated,
    connected,
    connectionError,
    chatTransport,
    status,
    bridgeStatus,
    threads,
    threadsLoading,
    models,
    permissionProfiles,
    defaultPermissionProfile,
    desktopModelDefaults,
    desktopModelDefaultsLoading,
    refreshPermissions,
    projects,
    projectsReady: hasSeenNative('projects'),
    activeThreadId,
    activeTurnId,
    activeThread,
    activeGoal,
    setGoal,
    clearGoal,
    items,
    turnTimings,
    contextUsage: activeThreadId ? tokenUsage[activeThreadId] : undefined,
    hasMoreHistory,
    loadingHistory,
    hasNewerHistory,
    newerHistoryCursor: newerHistoryCursorRef.current,
    viewingHistory,
    loadingLaterHistory,
    revealingHistory,
    outlineTurns,
    outlineError,
    outlineLoading: activeThreadId !== indexedThread && !outlineError,
    serverRequests,
    questionCounts,
    loadingThread,
    historySnapshot,
    // Render text independently; actions require fresh metadata, timings and
    // the native subscription, including after a failed or stale read.
    threadReady: threadReady && verifiedThreadId === activeThreadId && timedThreadId === activeThreadId &&
      historySnapshot === null,
    showArchived,
    threadResumeError,
    retryThreadResume: () => { setThreadResumeError(null); setSelectionRevision(value => value + 1); },
    errors,
    dismissError,
    lastError,
    messageEditPending,
    editInterruptedMessage,
    reconnect,
    refreshThreads,
    refreshProjects,
    openThread,
    loadEarlierHistory,
    prefetchEarlierHistory,
    loadLaterHistory,
    revealHistory,
    cancelHistoryReveal,
    returnToLatest,
    setHistoryReading,
    closeThread,
    createThread,
    isNewThread: activeThreadId ? newThreadsRef.current.has(activeThreadId) : false,
    listSkills,
    listModes,
    listMcp,
    compactThread,
    reviewThread,
    forkThread,
    sendTurn,
    setThreadSettings,
    renameThread,
    archiveThread,
    toggleArchived,
    steerTurn,
    steerQueued,
    interruptTurn,
    respondToRequest,
    setLastError
  };
}

function requestKey(requestId: string | number): string {
  return String(requestId);
}
