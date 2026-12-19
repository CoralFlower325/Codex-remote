import { Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

type Page = 'approvals' | 'questions' | 'queue' | 'goal';
type Panels = Record<Page, { count: number; content: ReactNode }>;
const labels = { approvals: '审批', questions: '提问', queue: '待发', goal: '目标' };
const order: Page[] = ['approvals', 'questions', 'queue', 'goal'];

// Keep inactive forms mounted. Each panel owns its input and scroll position.
export function PendingDock({ panels }: { panels: Panels }) {
  const available = order.filter(key => panels[key].count > 0);
  const [selected, select] = useState<Page | null>();
  const shown = selected === null ? null : selected && available.includes(selected) ? selected : available[0];
  const [expanded, expand] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    if (!shown) { expand(false); return; }
    function close(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault(); event.stopPropagation(); expand(false);
    }
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [shown, expanded]);
  return <div className={`thread-pending${expanded && shown ? ' pending-expanded' : ''}`}>
    {available.length > 0 && <div className="pending-switch" role="group" aria-label="会话待办">
      {available.map(key => <button type="button" key={key} aria-expanded={key === shown}
        onClick={() => select(shown === key ? null : key)}>{labels[key]} {panels[key].count}</button>)}
      {shown && <button type="button" className="pending-expand" onClick={() => expand(!expanded)}
        aria-label={expanded ? '还原待办' : '展开待办详情'}>
        {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
      </button>}
    </div>}
    {order.map(key => <div key={key} className="pending-pane" hidden={key !== shown || !panels[key].count}>
      {panels[key].content}
    </div>)}
  </div>;
}
