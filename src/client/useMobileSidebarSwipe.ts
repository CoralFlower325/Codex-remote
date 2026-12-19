import { useEffect, useRef, type RefObject } from 'react';
import { SidebarSwipe, sidebarSwipeSettings } from './sidebar-swipe';

const excludedTargets = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .composer, pre, '
  + 'dialog, [role="dialog"], [role="menu"], .terminal-panel, .inspector, .inspector-backdrop, .task-menu, [data-sidebar-swipe-ignore]';

const blockingSurfaces = 'dialog[open], [aria-modal="true"], .pending-expanded, .task-menu form, '
  + '.inspector-backdrop, .queue-menu-backdrop, .slash-menu-backdrop, .composer-menu-dismiss:not(.is-exiting)';

export function useMobileSidebarSwipe(rootRef: RefObject<HTMLElement | null>, mobile: boolean,
  open: boolean, onOpenChange: (open: boolean) => void) {
  const suppressClickUntil = useRef(0);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !mobile) return;
    const gesture = new SidebarSwipe();
    let touchId: number | null = null;
    let backdropTap: Touch | null = null;
    const reset = () => { gesture.cancel(); touchId = null; backdropTap = null; };
    const moved = (start: Touch, touch: Touch) => Math.hypot(
      touch.clientX - start.clientX, touch.clientY - start.clientY) >= sidebarSwipeSettings.directionThreshold;
    const start = (event: TouchEvent) => {
      reset();
      suppressClickUntil.current = 0;
      const touch = event.touches[0];
      const target = event.target;
      if (event.touches.length !== 1 || !touch || !(target instanceof Element) ||
        target.closest(excludedTargets) || root.ownerDocument.querySelector(blockingSurfaces) ||
        root.ownerDocument.getSelection()?.toString()) return;
      const eligible = !open || Boolean(target.closest('#workspace-sidebar, .mobile-backdrop'));
      if (gesture.begin(touch.clientX, touch.clientY, open, eligible)) {
        touchId = touch.identifier;
        if (open && target.closest('.mobile-backdrop')) backdropTap = touch;
      }
    };
    const move = (event: TouchEvent) => {
      if (touchId === null) return;
      const touch = Array.from(event.touches).find(value => value.identifier === touchId);
      if (event.touches.length !== 1 || !touch || !event.cancelable ||
        root.ownerDocument.getSelection()?.toString()) { reset(); return; }
      if (backdropTap && moved(backdropTap, touch)) backdropTap = null;
      if (gesture.move(touch.clientX, touch.clientY)) {
        event.preventDefault();
        suppressClickUntil.current = Date.now() + sidebarSwipeSettings.clickSuppressionMs;
      }
    };
    const end = (event: TouchEvent) => {
      if (touchId === null) return;
      const touch = Array.from(event.changedTouches).find(value => value.identifier === touchId);
      if (!touch || root.ownerDocument.querySelector(blockingSurfaces) ||
        root.ownerDocument.getSelection()?.toString()) { reset(); return; }
      // A tap during momentum scrolling can end without a browser click.
      const dismiss = backdropTap && !moved(backdropTap, touch) && event.cancelable;
      gesture.move(touch.clientX, touch.clientY);
      const result = gesture.finish();
      reset();
      if (result.consumed || dismiss) {
        if (event.cancelable) event.preventDefault();
        suppressClickUntil.current = Date.now() + sidebarSwipeSettings.clickSuppressionMs;
      }
      if (dismiss) onOpenChange(false);
      else if (result.open !== null) onOpenChange(result.open);
    };
    const cancel = () => { reset(); };
    const click = (event: MouseEvent) => {
      if (event.detail !== 0 && Date.now() < suppressClickUntil.current) {
        suppressClickUntil.current = 0;
        event.preventDefault();
        event.stopPropagation();
      }
    };
    root.addEventListener('touchstart', start, { passive: true, capture: true });
    root.addEventListener('touchmove', move, { passive: false, capture: true });
    root.addEventListener('touchend', end, { passive: false, capture: true });
    root.addEventListener('touchcancel', cancel, { passive: true, capture: true });
    root.addEventListener('click', click, true);
    return () => {
      reset();
      root.removeEventListener('touchstart', start, true);
      root.removeEventListener('touchmove', move, true);
      root.removeEventListener('touchend', end, true);
      root.removeEventListener('touchcancel', cancel, true);
      root.removeEventListener('click', click, true);
    };
  }, [rootRef, mobile, open, onOpenChange]);
}
