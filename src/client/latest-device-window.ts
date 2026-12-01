/** A numbered selection can return to the same chat after visiting an older window. */
export function maySaveLatestDeviceWindow(threadId: string, selection: number, live: {
  selection: number; active: string | null; verified: string | null; timed: string | null;
  viewingHistory: boolean; newerCursor: string | null; provisional: 'loading' | 'failed' | null;
}): boolean {
  return selection === live.selection && threadId === live.active && threadId === live.verified &&
    threadId === live.timed && !live.viewingHistory && live.newerCursor === null && live.provisional === null;
}
