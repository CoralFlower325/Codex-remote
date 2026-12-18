import { List, LoaderCircle, Search, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { memo, useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import type { OutlineTurn } from '../../shared/thread-outline';
import { visibleMessage } from '../reading-anchor';
import { loadedMessageMatches } from '../message-search';
import type { ThreadSession, ReadingTarget } from '../thread-session';
import type { ThreadItem } from '../types';
import { itemKey } from '../remote-state';

// The outline contains short, whitespace-normalized excerpts, not a full
// Markdown document. Keep native text and navigation identifiers intact.
function replyExcerpt(text: string): string {
  const prose = text.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  return /^\|.*\|\s*\|[ :|-]*-{3}/.test(prose)
    ? prose.replace(/\|\s*:?-{3,}:?\s*/g, '').replace(/\s*\|+\s*/g, ' · ').replace(/^ · | · $/g, '')
    : prose;
}

// Start close to the match so the two-line clamp cannot hide a late hit.
function searchExcerpt(text: string, needle: string) {
  if (!needle) return text;
  const start = text.toLowerCase().indexOf(needle);
  if (start < 0) return text;
  const end = start + needle.length;
  return <>{start > 12 ? `…${text.slice(start - 10, start)}` : text.slice(0, start)}
    <mark>{text.slice(start, end)}</mark>{text.slice(end)}</>;
}

export type NavigationTarget = ReadingTarget;

interface Props {
  items?: ThreadItem[];
  searchState?: ThreadSession['search'] | undefined;
  outlineLoading?: boolean;
  partialBody?: boolean;
  turns: OutlineTurn[];
  streamRef: RefObject<HTMLDivElement | null>;
  innerRef: RefObject<HTMLDivElement | null>;
  busy: boolean;
  error: string | null;
  onNavigate: (target: NavigationTarget) => void;
}

export const ThreadNavigation = memo(function ThreadNavigation({ turns, streamRef, innerRef, busy, error, onNavigate,
  items = [], searchState, outlineLoading, partialBody }: Props) {
  const entries = useMemo(() => turns.flatMap(turn => turn.messages.map(message =>
    ({ ...message, reply: replyExcerpt(message.reply), turnId: turn.id, key: itemKey({ id: message.itemId, turnId: turn.id }) }))), [turns]);
  const { byKey, byTurn } = useMemo(() => {
    const byKey = new Map<string, number>();
    const byTurn = new Map<string, string>();
    entries.forEach((entry, index) => {
      byKey.set(entry.key, index);
      byTurn.set(entry.turnId, entry.key);
    });
    return { byKey, byTurn };
  }, [entries]);
  const [current, setCurrent] = useState('');
  const [hovered, setHovered] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ index: number; x: number; y: number } | null>(null);
  const [indexOpen, setIndexOpen] = useState(false);
  const [composerSlot, setComposerSlot] = useState<HTMLElement | null>(null);
  const [query, setQuery] = useState(searchState?.query ?? '');
  const [body, setBody] = useState(searchState?.body ?? false);
  const [selected, setSelected] = useState(searchState?.selected ?? '');
  const [origin, setOrigin] = useState(searchState?.origin ?? null);
  const partial = outlineLoading || Boolean(error);
  function changeQuery(text: string) {
    const anchor = text.trim() ? origin ?? visibleMessage(streamRef.current, innerRef.current) : null;
    setOrigin(anchor);
    setQuery(text);
    setSelected('');
    if (searchState) Object.assign(searchState, { query: text, origin: anchor, selected: '' });
  }
  const railRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const activeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previewId = useId();

  useEffect(() => {
    setComposerSlot(streamRef.current?.closest('.thread-screen')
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
        const entry = byTurn.get(first.dataset.turnId!);
        if (entry) anchors.unshift({ key: entry, top: first.getBoundingClientRect().top - origin });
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
  }, [byTurn, innerRef, streamRef]);

  useEffect(() => {
    const active = buttonsRef.current[byKey.get(current) ?? 0];
    const rail = railRef.current;
    if (!active || !rail) return;
    const previous = activeButtonRef.current;
    activeButtonRef.current = active;
    if (previous && previous !== active) {
      previous.tabIndex = -1;
      previous.classList.remove('is-current');
      previous.removeAttribute('aria-current');
    }
    const first = buttonsRef.current[0];
    if (first && first !== active) first.tabIndex = -1;
    active.tabIndex = 0;
    active.classList.add('is-current');
    active.setAttribute('aria-current', 'location');
    if (rail.matches(':hover') || rail.contains(document.activeElement)) return;
    if (active.offsetTop < rail.scrollTop || active.offsetTop + active.offsetHeight > rail.scrollTop + rail.clientHeight) {
      rail.scrollTop = active.offsetTop - rail.clientHeight / 2;
    }
  }, [current, byKey]);

  useEffect(() => {
    if (!indexOpen) { dialogRef.current?.close(); return; }
    dialogRef.current?.showModal();
    // Keep the first control from receiving an opening-time focus ring.
    // Keyboard navigation still gives each button its normal visible focus.
    if (query && !window.matchMedia('(pointer: coarse)').matches) {
      dialogRef.current?.querySelector('input')?.focus({ preventScroll: true });
    } else dialogRef.current?.focus({ preventScroll: true });
    const frame = requestAnimationFrame(() => {
      dialogRef.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [indexOpen]);

  const showPreview = (index: number, button: HTMLButtonElement) => {
    const rect = button.getBoundingClientRect();
    setHovered(index);
    setPreview({ index, x: rect.right + 10, y: Math.max(12, Math.min(rect.top - 28, window.innerHeight - 150)) });
  };
  const navigate = (index: number) => {
    const entry = entries[index];
    if (!entry) return;
    setPreview(null);
    setHovered(null);
    setIndexOpen(false);
    onNavigate(entry);
  };
  // Current location changes on every few scroll frames. Keep the rail mounted;
  // only its previous and next active controls need to change.
  const marks = useMemo(() => entries.map((entry, index) => <button type="button" key={entry.key}
    ref={node => { buttonsRef.current[index] = node; }} data-key={entry.key}
    className="thread-navigation-mark"
    style={{ '--mark-width': hovered === null ? undefined : `${Math.max(8, 32 - Math.abs(index - hovered) * 7)}px` } as React.CSSProperties}
    aria-label={`${partial ? '已加载的回合' : `第 ${index + 1} 轮`}：${entry.prompt.slice(0, 80)}`}
    tabIndex={index === 0 ? 0 : -1}
    aria-describedby={preview?.index === index ? previewId : undefined}
    onMouseEnter={event => showPreview(index, event.currentTarget)}
    onFocus={event => showPreview(index, event.currentTarget)}
    onBlur={() => { setHovered(null); setPreview(null); }}
    onClick={() => navigate(index)}
    onKeyDown={event => {
      if (event.key === 'Escape') { setHovered(null); setPreview(null); return; }
      const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1
        : event.key === 'Home' ? 0 : event.key === 'End' ? entries.length - 1 : null;
      if (next !== null) { event.preventDefault(); buttonsRef.current[Math.max(0, Math.min(entries.length - 1, next))]?.focus(); }
    }}><span /></button>), [entries, hovered, preview?.index, previewId, onNavigate, partial]);
  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!indexOpen) return [];
    if (needle && body) return loadedMessageMatches(items, needle);
    return entries.flatMap((entry, index) =>
      !needle || entry.prompt.toLowerCase().includes(needle) || entry.reply.toLowerCase().includes(needle)
        ? [{ entry, index }] : []);
  }, [entries, indexOpen, needle, body, items]);
  const at = needle && selected ? matches.findIndex(({ entry }) => entry.key === selected) : -1;
  function choose(index: number) {
    const match = matches[index];
    if (!match) return;
    if (needle) {
      setSelected(match.entry.key);
      if (searchState) searchState.selected = match.entry.key;
    }
    setIndexOpen(false);
    onNavigate(match.entry);
  }
  function step(direction: number) {
    choose(at < 0 ? direction > 0 ? 0 : matches.length - 1 : (at + direction + matches.length) % matches.length);
  }
  if (!entries.length && (!searchState || !items.length)) return null;
  const previewEntry = preview ? entries[preview.index] : null;
  return <>
    <nav className="thread-navigation" aria-label="对话回合" aria-busy={busy}>
      <div className="thread-navigation-rail" ref={railRef} onMouseLeave={() => { setHovered(null); setPreview(null); }}
        onScroll={() => setPreview(null)}>
        {marks}
      </div>
      {busy && <LoaderCircle className="spin navigation-loading" size={13} aria-label="正在定位" />}
    </nav>
    {previewEntry && preview && createPortal(<div id={previewId} role="tooltip" className="thread-navigation-preview"
      style={{ left: preview.x, top: preview.y }}>
      <div className="navigation-position">{!partial && `第 ${preview.index + 1} 轮 · `}已加载 {entries.length} 轮</div>
      <div className="navigation-prompt">{previewEntry.prompt}</div>
      {previewEntry.reply && <div className="navigation-reply">{previewEntry.reply}</div>}
    </div>, document.body)}
    {(() => {
      const trigger = <button type="button" ref={triggerRef}
        className={`thread-navigation-mobile icon-button composer-circle-button${composerSlot ? ' thread-navigation-mobile--composer' : ''}`}
        aria-label="对话回合" title="浏览与搜索对话回合" aria-haspopup="dialog" aria-expanded={indexOpen}
        onClick={() => setIndexOpen(true)}>
        {busy ? <LoaderCircle size={17} className="spin" /> : <List size={18} />}
      </button>;
      return composerSlot ? createPortal(trigger, composerSlot) : trigger;
    })()}
    <dialog ref={dialogRef} className="thread-navigation-dialog" aria-label="对话回合" tabIndex={-1}
      onCancel={() => setIndexOpen(false)}
      onClose={() => { setIndexOpen(false); triggerRef.current?.focus({ preventScroll: true }); }}
      onClick={event => { if (event.target === event.currentTarget) setIndexOpen(false); }}>
      <div className="navigation-dialog-header"><strong>对话回合</strong>
        <span className="navigation-position" role="status">
          {needle ? `${at >= 0 ? `${at + 1} / ` : '匹配 '}${matches.length} ${body ? '条' : '轮'}` : `已加载 ${entries.length} 轮`}
        </span>
        <button type="button" className="icon-button navigation-dialog-close" aria-label="关闭" onClick={() => setIndexOpen(false)}><X size={18} /></button>
      </div>
      <label className="navigation-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" value={query} onChange={event => changeQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            // Native search fields clear on Escape before the dialog can dismiss.
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setIndexOpen(false);
              return;
            }
            if (!needle || event.key !== 'Enter' || !matches.length) return;
            event.preventDefault();
            event.stopPropagation();
            step(event.shiftKey ? -1 : 1);
          }}
          aria-label={body ? "搜索已加载正文" : "搜索回合摘要"} placeholder={body ? "搜索已加载正文" : "搜索提问或回答摘要"} />
      </label>
      <div className="navigation-controls">
        <button type="button" aria-label="搜索已加载正文模式" aria-pressed={body} onClick={() => {
          setBody(!body); setSelected('');
          if (searchState) Object.assign(searchState, { body: !body, selected: '' });
        }}>{body ? '切回摘要' : '查已加载正文'}</button>
        {needle && <>
          <button type="button" disabled={!matches.length} onClick={() => step(-1)}>上一个</button>
          <button type="button" disabled={!matches.length} onClick={() => step(1)}>下一个</button>
          <button type="button" onClick={() => changeQuery('')}>清除</button>
          {origin && <button type="button" onClick={() => { setIndexOpen(false); onNavigate(origin); }}>回到搜索前</button>}
        </>}
      </div>
      {body ? <p className="navigation-scope" role="status">{partialBody ? '仅搜索已加载的提问和回答，未覆盖全部历史。' : '搜索当前会话已加载的提问和回答。'}</p>
        : outlineLoading && <p className="navigation-scope" role="status">正在加载回合摘要，已载入 {entries.length} 轮，结果还不完整。</p>}
      {error && <p className="navigation-error" role="status">部分回合未能加载，请重新打开会话。</p>}
      <div className="navigation-dialog-list" key={`${body}:${needle}`}>{matches.map(({ entry, index }, position) =>
        <button type="button" key={entry.key} aria-current={entry.key === (at >= 0 ? selected : current) ? 'location' : undefined}
          onClick={() => choose(position)}>
          <span className="navigation-index">{index < 0 || partial ? "·" : index + 1}</span>
          <span><span className="navigation-prompt">{searchExcerpt(entry.prompt, needle)}</span>
            {entry.reply && <span className="navigation-reply">{searchExcerpt(entry.reply, needle)}</span>}</span>
        </button>)}</div>
      {needle && !matches.length && <p role="status" className="navigation-empty">
        {body ? '已加载的正文中没有匹配。' : outlineLoading ? '正在搜索更早的回合…' :
          error ? '已加载的摘要中暂未找到匹配。' : '摘要中没有匹配。可继续查已加载正文。'}
      </p>}
    </dialog>
  </>;
});
