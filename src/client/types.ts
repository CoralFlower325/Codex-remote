import type { TurnTiming } from '../shared/turn-timing';
import type { CatalogSnapshot } from '../shared/catalog';

export interface ThreadStatus {
  type: 'notLoaded' | 'idle' | 'systemError' | 'active';
  activeFlags?: Array<{ type: string }>;
}

export type ThreadGoalStatus = 'active' | 'paused' | 'blocked' | 'usageLimited' | 'budgetLimited' | 'complete';

export interface ThreadGoal {
  threadId: string;
  objective: string;
  status: ThreadGoalStatus;
  tokenBudget: number | null;
  tokensUsed: number;
  timeUsedSeconds: number;
  createdAt: number;
  updatedAt: number;
}

export interface Thread {
  id: string;
  sessionId?: string;
  forkedFromId?: string | null;
  parentThreadId?: string | null;
  threadSource?: string | null;
  name: string | null;
  preview: string;
  cwd: string;
  projectId: string | null;
  model: string | null;
  modelProvider: string;
  reasoningEffort: string | null;
  serviceTier?: string | null;
  createdAt: number;
  updatedAt: number;
  status: ThreadStatus;
  source?: unknown;
  agentNickname?: string | null;
  agentRole?: string | null;
  archived?: boolean;
  ephemeral?: boolean;
  permissionProfile?: string | null;
  collaborationMode?: CollaborationMode | null;
  gitInfo?: { branch?: string | null; sha?: string | null; originUrl?: string | null } | null;
  turns?: Turn[];
}

export interface Turn extends TurnTiming {
  items: ThreadItem[];
}

export type ThreadItem = (
  | { type: 'userMessage'; id: string; content: Array<{ type: string; text?: string; name?: string; path?: string; url?: string }> }
  | { type: 'agentMessage'; id: string; text: string; phase?: 'commentary' | 'partial_answer' | 'final_answer' | null; delivery?: string | null;
      questions?: Array<{ title: string; options: string[] | null }> | null }
  | { type: 'reasoning'; id: string; summary: string[]; content: string[] }
  | {
      type: 'commandExecution';
      id: string;
      command: string;
      cwd: string;
      status: 'inProgress' | 'completed' | 'failed' | 'declined';
      aggregatedOutput: string | null;
      exitCode: number | null;
      durationMs: number | null;
    }
  | { type: 'fileChange'; id: string; status: 'inProgress' | 'completed' | 'failed' | 'declined'; changes: FileChange[] }
  | { type: 'plan'; id: string; text: string }
  | { type: 'mcpToolCall'; id: string; server: string; tool: string; status: string; arguments: unknown; result: unknown; error: unknown }
  | { type: 'dynamicToolCall'; id: string; tool: string; status: string; arguments: unknown; contentItems: unknown }
  | { type: 'webSearch'; id: string; query?: string }
  | { type: 'imageView'; id: string; path: string }
  | { type: 'imageGeneration'; id: string }
  | { type: 'contextCompaction'; id: string }
  | {
      type: 'collabAgentToolCall'; id: string;
      tool: 'spawnAgent' | 'sendInput' | 'resumeAgent' | 'wait' | 'closeAgent' | 'sendMessage' |
        'followupTask' | 'interruptAgent' | 'listAgents';
      status: 'inProgress' | 'completed' | 'failed' | 'interrupted';
      senderThreadId: string; receiverThreadIds: string[];
      prompt: string | null; model: string | null; reasoningEffort: string | null;
      agentsStates: Record<string, { status: SubagentStatus; message: string | null } | undefined>;
    }
  | { type: 'subAgentActivity'; id: string; kind: 'started' | 'interacted' | 'interrupted' | 'completed';
      agentThreadId: string; agentPath: string; model: string | null; reasoningEffort: string | null }
) & { turnId?: string; startedAtMs?: number | null; completedAtMs?: number | null; detailsDeferred?: boolean;
  optimistic?: 'sending' | 'unconfirmed' };

export type SubagentStatus = 'pendingInit' | 'running' | 'interrupted' | 'completed' | 'errored' | 'shutdown' | 'notFound';

export interface FileChange {
  path: string;
  diff?: string;
  kind?: string | { type: string; move_path?: string | null };
}

export interface ComposerImageAttachment {
  id: string;
  name: string;
  url: string;
  kind?: 'image';
  status?: 'reading' | 'failed';
  file?: File;
  error?: string;
}

export interface ComposerDocumentAttachment {
  id: string;
  name: string;
  url: string;
  kind: 'document';
  path: string;
  size?: number;
  uploadId?: string;
  status?: 'uploading' | 'failed';
  file?: File;
  error?: string;
}

export type ComposerAttachment = ComposerImageAttachment | ComposerDocumentAttachment;

export interface CollaborationMode {
  mode: 'default' | 'plan';
  settings: { model: string; reasoning_effort: string | null; developer_instructions: string | null };
}

export interface SkillInfo {
  name: string;
  path: string;
  description: string;
  shortDescription?: string;
  enabled: boolean;
  interface?: { displayName?: string; shortDescription?: string };
}

export interface SkillsResult {
  skills: SkillInfo[];
  errors: Array<{ path: string; message: string }>;
}

export type ReviewTarget =
  | { type: 'uncommittedChanges' }
  | { type: 'baseBranch'; branch: string }
  | { type: 'commit'; sha: string; title: string | null }
  | { type: 'custom'; instructions: string };

export interface McpStatus {
  name: string;
  authStatus: string;
  runtimeStatus?: string | null;
  tools: Record<string, unknown>;
  toolsError?: string | null;
}

export interface ContextUsage {
  last: { totalTokens: number };
  modelContextWindow?: number | null;
}

export interface ThreadHistoryItemEntry {
  turnId: string;
  item: ThreadItem;
  startedAtMs: number | null;
  completedAtMs: number | null;
}

export interface ThreadHistoryPage {
  continuationError?: string;
  items: ThreadHistoryItemEntry[];
  nextCursor: string | null;
  activeTurnId: string | null;
  turns: TurnTiming[];
  turnsCursor: string | null;
}

export interface ModelInfo {
  id: string;
  model: string;
  modelProvider?: string;
  provider?: string;
  displayName: string;
  description: string;
  isDefault: boolean;
  hidden: boolean;
  supportedReasoningEfforts?: Array<{ reasoningEffort: string; description?: string }>;
  defaultReasoningEffort?: string;
  serviceTiers?: Array<{ id: string; name?: string; description?: string }>;
  additionalSpeedTiers?: string[];
}

export interface ProjectInfo {
  id: string;
  name: string;
  roots: Array<{ path: string }>;
  position?: number;
  createdAt?: number;
  updatedAt?: number;
}

export interface WorkspaceBootstrap {
  cursor?: { epoch: string; sequence: number };
  threads: { data: Thread[]; nextCursor: string | null; snapshot?: { stale: boolean; savedAt: number } } | null;
  models: CatalogSnapshot<ModelInfo> | null;
  projects: CatalogSnapshot<ProjectInfo> | null;
}

export interface ServerRequest {
  stale?: boolean;
  requestId: string | number;
  method: string;
  params: Record<string, unknown>;
}

export interface BridgeStatus {
  status: 'starting' | 'ready' | 'restarting' | 'offline';
  message?: string;
}

export interface DesktopWindowStatus {
  available: boolean;
  title: string | null;
  url: string | null;
  composerFound: boolean;
  composerText: string;
}
