// These preferences and drafts live only as long as the authenticated workspace.
// ThreadScreen and its docks remount when switching chats or reading history.
export function createThreadSession() {
  return {
    reading: null as ReadingTarget | null,
    search: { query: '', body: false, selected: '', origin: null as ReadingTarget | null },
    steeringTurn: null as string | null,
    questions: new Map<string, QuestionDraft>()
  };
}

export type ThreadSession = ReturnType<typeof createThreadSession>;
export interface QuestionDraft {
  answers: Record<string, string>;
  working: boolean;
  submitted: boolean;
  error: string | null;
  refresh?: (() => void) | undefined;
}

export interface ReadingTarget {
  turnId: string;
  itemId: string;
  offset?: number;
}
