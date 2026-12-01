import { List, LoaderCircle, X } from 'lucide-react';
import { createPortal, flushSync } from 'react-dom';
import { Fragment, memo, useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { OutlineTurn } from '../../shared/thread-outline';
import { navigationLocations } from '../thread-navigation';

export interface NavigationTarget {
  turnId: string;
  itemId: string;
}

interface Props {
  turns: OutlineTurn[];
  streamRef: RefObject<HTMLDivElement | null>;
  innerRef: RefObject<HTMLDivElement | null>;
  busy: boolean;
  error: string | null;
  onNavigate: (target: NavigationTarget) => void;
}

// Keep these dimensions in sync with the fixed marks and padding in reference-layout.css.
const markHeight = 13, railPadding = 8, overscan = 8;
type RailWindow = { start: number; end: number };
function visibleMarks(rail: HTMLElement): RailWindow {
  if (!rail.clientWidth) return { start: 0, end: 0 };
  return { start: Math.max(0, Math.floor((rail.scrollTop - railPadding) / markHeight) - overscan),
    end: Math.ceil((rail.scrollTop + rail.clientHeight - railPadding) / markHeight) + overscan };
}

export const ThreadNavigation = memo(function ThreadNavigation({ turns, streamRef, innerRef, busy, error, onNavigate }: Props) {
  const locations = navigationLocations(turns);
  const rows = locations.rows;
  const getEntry = (index: number) => {
    const row = rows[index];
    if (!row) return null;
    const turn = turns[row.turn]!;
    return { ...turn.messages[row.message]!, turnId: turn.id, key: row.key };
  };
  const [current, setCurrent] = useState('');
  const [hovered, setHovered] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ index: number; x: number; y: number } | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileTriggerTarget, setMobileTriggerTarget] = useState<HTMLElement | null>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const mobileRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const buttonsRef = useRef(new Map<string, HTMLButtonElement>());
  const [railWindow, setRailWindow] = useState<RailWindow>({ start: 0, end: 48 });
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const measureRail = (rail: HTMLElement) => {
    const next = visibleMarks(rail);
    setRailWindow(value => value.start === next.start && value.end === next.end ? value : next);
  };
  const hasRows = rows.length > 0;
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    measureRail(rail);
    const resized = new ResizeObserver(() => measureRail(rail));
    resized.observe(rail);
    return () => resized.disconnect();
  }, [hasRows]);
  const previewId = useId();

  useEffect(() => {
    setMobileTriggerTarget(streamRef.current?.closest('.thread-screen')
      ?.querySelector<HTMLElement>('[data-thread-navigation-slot]') ?? null);
  }, []);

  useEffect(() => {
    const stream = streamRef.current;
    const inner = innerRef.current;
    if (!stream || !inner) return;
    let frame = 0;
    let needsMeasure = true;
    let anchors: Array<{ key: string; top: number }> = [];
    const measure = () => {
      const origin = stream.getBoundingClientRect().top - stream.scrollTop;
      anchors = [...inner.querySelectorAll<HTMLElement>('[data-user-key]')].map(node =>
        ({ key: node.dataset.userKey!, top: node.getBoundingClientRect().top - origin }));
      // A bounded page may start inside an assistant response.
      const first = inner.querySelector<HTMLElement>('[data-turn-id]');
      if (first && (!anchors.length || anchors[0]!.top > first.getBoundingClientRect().top - origin)) {
        const key = locations.lastByTurn.get(first.dataset.turnId!);
        if (key) anchors.unshift({ key, top: first.getBoundingClientRect().top - origin });
      }
      update();
    };
    const update = () => {
      const position = stream.scrollTop + Math.min(120, stream.clientHeight * .22);
      let low = 0, high = anchors.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (anchors[middle]!.top <= position) low = middle + 1;
        else high = middle;
      }
      const anchor = anchors[Math.max(0, low - 1)];
      if (anchor) setCurrent(value => value === anchor.key ? value : anchor.key);
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (needsMeasure) { needsMeasure = false; measure(); }
        else update();
      });
    };
    const changed = () => { needsMeasure = true; schedule(); };
    const observer = new ResizeObserver(changed);
    const mutations = new MutationObserver(changed);
    observer.observe(inner);
    mutations.observe(inner, { childList: true, subtree: true });
    stream.addEventListener('scroll', schedule, { passive: true });
    schedule();
    return () => { cancelAnimationFrame(frame); observer.disconnect(); mutations.disconnect(); stream.removeEventListener('scroll', schedule); };
  }, [locations, innerRef, streamRef]);

  const currentIndex = locations.byKey.get(current) ?? -1;
  useEffect(() => {
    const active = buttonsRef.current.get(current);
    const rail = railRef.current;
    if (!active || !rail) return;
    if (rail.matches(':hover') || rail.contains(document.activeElement)) return;
    if (active.offsetTop < rail.scrollTop || active.offsetTop + active.offsetHeight > rail.scrollTop + rail.clientHeight) {
      rail.scrollTop = active.offsetTop - rail.clientHeight / 2;
      measureRail(rail);
    }
  }, [current, currentIndex]);

  useEffect(() => {
    if (!mobileOpen) { mobileRef.current?.close(); return; }
    mobileRef.current?.showModal();
    // Keep the first control from receiving an opening-time focus ring.
    // Keyboard navigation still gives each button its normal visible focus.
    mobileRef.current?.focus({ preventScroll: true });
    const frame = requestAnimationFrame(() => {
      mobileRef.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [mobileOpen]);

  const showPreview = (index: number, button: HTMLButtonElement) => {
    const rect = button.getBoundingClientRect();
    setHovered(index);
    setPreview({ index, x: rect.right + 10, y: Math.max(12, Math.min(rect.top - 28, window.innerHeight - 150)) });
  };
  const navigate = (index: number) => {
    const entry = getEntry(index);
    if (!entry) return;
    setPreview(null);
    setHovered(null);
    setMobileOpen(false);
    onNavigate(entry);
  };
  if (!hasRows) return null;
  const previewEntry = preview ? getEntry(preview.index) : null;
  const mounted = new Set<number>();
  if (railWindow.end > 0) {
    for (let i = railWindow.start; i < Math.min(rows.length, railWindow.end); i++) mounted.add(i);
    mounted.add(Math.max(0, currentIndex)); // Preserve the tab stop when scrolling away from the current turn.
    const focused = focusedKey === null ? undefined : locations.byKey.get(focusedKey);
    if (focused !== undefined) mounted.add(focused);
  }
  const marks = [...mounted].sort((a, b) => a - b);
  const spacer = (count: number) => count > 0 ? <div aria-hidden="true" style={{ height: count * markHeight }} /> : null;
  const focusMark = (index: number) => {
    const key = rows[index]!.key;
    const rail = railRef.current;
    if (!buttonsRef.current.has(key) && rail) {
      rail.scrollTop = railPadding + index * markHeight - rail.clientHeight / 2;
      // A real destination must be mounted before the browser can move focus.
      flushSync(() => measureRail(rail));
    }
    buttonsRef.current.get(key)?.focus();
  };
  return <>
    <nav className="thread-navigation" aria-label="对话回合" aria-busy={busy}>
      <div className="thread-navigation-rail" ref={railRef} onMouseLeave={() => { setHovered(null); setPreview(null); }}
        onScroll={event => { setPreview(null); measureRail(event.currentTarget); }}>
        {marks.map((index, position) => {
          const entry = getEntry(index)!;
          return <Fragment key={entry.key}>{spacer(index - (marks[position - 1] ?? -1) - 1)}
          <button type="button"
          ref={node => { if (node) buttonsRef.current.set(entry.key, node); else buttonsRef.current.delete(entry.key); }} data-key={entry.key}
          className={`thread-navigation-mark${entry.key === current ? ' is-current' : ''}`}
          style={{ '--mark-width': hovered === null ? undefined : `${Math.max(8, 32 - Math.abs(index - hovered) * 7)}px` } as React.CSSProperties}
          aria-label={`第 ${index + 1} 轮：${entry.prompt.slice(0, 80)}`}
          aria-current={entry.key === current ? 'location' : undefined}
          tabIndex={index === Math.max(0, currentIndex) ? 0 : -1}
          aria-describedby={preview?.index === index ? previewId : undefined}
          onMouseEnter={event => showPreview(index, event.currentTarget)}
          onFocus={event => { setFocusedKey(entry.key); showPreview(index, event.currentTarget); }}
          onBlur={() => { setFocusedKey(null); setHovered(null); setPreview(null); }}
          onClick={() => navigate(index)}
          onKeyDown={event => {
            if (event.key === 'Escape') { setHovered(null); setPreview(null); return; }
            const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1
              : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : null;
            if (next !== null) { event.preventDefault(); focusMark(Math.max(0, Math.min(rows.length - 1, next))); }
          }}><span /></button></Fragment>;
        })}
        {spacer(rows.length - (marks.at(-1) ?? -1) - 1)}
      </div>
      {busy && <LoaderCircle className="spin navigation-loading" size={13} aria-label="正在定位" />}
    </nav>
    {previewEntry && preview && createPortal(<div id={previewId} role="tooltip" className="thread-navigation-preview"
      style={{ left: preview.x, top: preview.y }}>
      <div className="navigation-prompt">{previewEntry.prompt}</div>
      {previewEntry.reply && <div className="navigation-reply">{previewEntry.reply}</div>}
    </div>, document.body)}
    {(() => {
      const trigger = <button type="button" ref={triggerRef}
        className={`thread-navigation-mobile icon-button composer-circle-button${mobileTriggerTarget ? ' thread-navigation-mobile--composer' : ''}`}
        aria-label="对话回合" aria-haspopup="dialog" aria-expanded={mobileOpen}
        onClick={() => setMobileOpen(true)}>
        {busy ? <LoaderCircle size={17} className="spin" /> : <List size={18} />}
      </button>;
      return mobileTriggerTarget ? createPortal(trigger, mobileTriggerTarget) : trigger;
    })()}
    <dialog ref={mobileRef} className="thread-navigation-dialog" aria-label="对话回合" tabIndex={-1}
      onCancel={() => setMobileOpen(false)}
      onClose={() => { setMobileOpen(false); triggerRef.current?.focus(); }}
      onClick={event => { if (event.target === event.currentTarget) setMobileOpen(false); }}>
      <div className="navigation-dialog-header"><span>对话回合</span>
        <button type="button" className="icon-button navigation-dialog-close" aria-label="关闭" onClick={() => setMobileOpen(false)}><X size={18} /></button>
      </div>
      {error && <p className="navigation-error" role="status">部分回合未能加载，请重新打开会话。</p>}
      <div className="navigation-dialog-list">{mobileOpen && rows.map((_, index) => {
        const entry = getEntry(index)!;
        return (
        <button type="button" key={entry.key} aria-current={entry.key === current ? 'location' : undefined}
          onClick={() => navigate(index)}>
          <span className="navigation-index">{index + 1}</span>
          <span><span className="navigation-prompt">{entry.prompt}</span>
            {entry.reply && <span className="navigation-reply">{entry.reply}</span>}</span>
        </button>); })}</div>
    </dialog>
  </>;
});
