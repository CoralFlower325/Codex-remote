/** A single immutable replacement from the native event path.
 * Both keys are weak: projection must not keep evicted chat windows or intermediate frames alive. */
const replacements = new WeakMap<object, WeakMap<object, number>>();

export function recordItemReplacement<T>(previous: T[], next: T[], index: number): T[] {
  let children = replacements.get(previous);
  if (!children) { children = new WeakMap(); replacements.set(previous, children); }
  children.set(next, index);
  return next;
}

export function replacementIndex(previous: unknown[], next: unknown[]) {
  return replacements.get(previous)?.get(next);
}
