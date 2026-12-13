/* Showing what just changed (Felipe, 11 Dec): whatever appears because of her tap is marked for a
   moment with a soft green halo (.just-added, base.css), so she learns where things go. Never a
   whole screen: a new list after a change of view is not news. */

const QUIET_MS = 1600;

/** Elements worth marking among the nodes a change added: visible blocks, not the whole window. */
function worth(n: Node, within: HTMLElement): n is HTMLElement {
  if (!(n instanceof HTMLElement)) return false;
  if (n.closest('.just-added') || n.matches('[aria-live], [role="status"]')) return false;
  // A step by step window swaps the whole step: a new view, not an addition (13 Dec).
  if (n.closest('[data-no-flash]')) return false;
  const r = n.getBoundingClientRect();
  if (r.height < 12 || r.width < 40) return false;
  // Something that takes most of the window is a new view, not an addition to it.
  return r.height < within.getBoundingClientRect().height * 0.6;
}

export function mark(el: HTMLElement) {
  el.classList.remove('just-added');
  void el.offsetWidth; // restart the animation if it is already running
  el.classList.add('just-added');
  setTimeout(() => el.classList.remove('just-added'), QUIET_MS);
}

/** Marks the elements that a batch of DOM changes added inside `within`. */
export function flashAdded(changes: MutationRecord[], within: HTMLElement) {
  const added = changes.flatMap((c) => [...c.addedNodes]).filter((n) => worth(n, within));
  // Only the outermost of nested additions.
  for (const el of added) if (!added.some((o) => o !== el && o.contains(el))) mark(el);
}

/** After an action she took on a screen: watch the page briefly and mark the one, two or three
    list rows it added; if the first is out of sight, bring it into view. More rows than that means
    the view changed, and nothing is marked. Returns a function to call when the action is over:
    `true` if it worked (keep watching a moment longer, then mark), `false` to forget it. */
export function watchForNew(): (ok: boolean) => void {
  const rows: HTMLElement[] = [];
  const watch = new MutationObserver((changes) => {
    for (const c of changes)
      for (const n of c.addedNodes) {
        if (!(n instanceof HTMLElement)) continue;
        if (n.matches('[data-row]')) rows.push(n);
        else rows.push(...n.querySelectorAll<HTMLElement>('[data-row]'));
      }
  });
  watch.observe(document.body, { childList: true, subtree: true });
  return (ok) => {
    if (!ok) return watch.disconnect();
    setTimeout(() => {
      watch.disconnect();
      const live = rows.filter((r) => r.isConnected && !r.closest('[role="dialog"]'));
      if (live.length === 0 || live.length > 3) return;
      live.forEach(mark);
      const first = live[0]!;
      const r = first.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight)
        first.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 450);
  };
}
