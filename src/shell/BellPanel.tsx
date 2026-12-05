import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { navigate } from './route.ts';
import { loadNotes, markRead, ZONE, type Note } from '../screens/notes.ts';
import { whenWords } from '../screens/duties/requestWords.ts';

/* The bell's panel on a computer (Felipe, 6 Dec: the usual pattern of GitHub, Slack, Linear):
   the latest few under the bell, Mark all read, and See all for the full page. On a phone the
   bell opens the page itself, as phone apps do. */

const LATEST = 8;

export function BellPanel({ client, onClose }: { client: SupabaseClient; onClose: () => void }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    loadNotes(client, LATEST).then(
      (n) => live && setNotes(n),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [client]);

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      // The bell itself toggles the panel; leave that tap to it.
      if (!box.current?.contains(t) && !t.closest('[data-bell]')) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [onClose]);

  const unread = (notes ?? []).filter((n) => !n.read_at);
  const open = async (n: Note) => {
    await markRead(client, n.read_at ? [] : [n.id]);
    onClose();
    navigate(n.link_path ?? '/notifications');
  };
  const quiet = 'px-4 py-[18px] text-t4 text-mute';

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Latest notifications"
      className="scrim-in absolute top-[52px] right-0 z-50 w-[380px] max-w-[calc(100vw-80px)] overflow-hidden rounded-card border border-rule bg-paper shadow-dropdown"
    >
      <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3">
        <h2 className="m-0 text-t3 font-semibold tracking-[-0.012em]">Notifications</h2>
        {unread.length > 0 && (
          <button
            type="button"
            className="min-h-tap-sm border-0 bg-transparent p-0 text-t4 font-semibold text-green underline underline-offset-[3px]"
            onClick={() =>
              void markRead(
                client,
                unread.map((n) => n.id),
              ).then(() => setNotes((all) => (all ?? []).map((n) => ({ ...n, read_at: n.read_at ?? 'now' }))))
            }
          >
            Mark all read
          </button>
        )}
      </div>
      <div className="max-h-[60vh] overflow-y-auto">
        {failed ? (
          <div className={quiet}>Cannot connect. Try again in a moment.</div>
        ) : !notes ? (
          <div className={quiet}>Loading.</div>
        ) : notes.length === 0 ? (
          <div className={quiet}>Nothing yet. Anything that needs you will show here.</div>
        ) : (
          notes.map((n) => (
            <button
              key={n.id}
              type="button"
              className="flex w-full items-start gap-[11px] border-0 border-b border-line bg-transparent px-4 py-3 text-left last:border-b-0 hover:bg-wash"
              onClick={() => void open(n)}
            >
              <span
                aria-hidden
                className="mt-[7px] size-2 flex-none rounded-full"
                style={{ background: n.read_at ? 'transparent' : 'var(--color-green)' }}
              />
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-t4 ${n.read_at ? 'font-medium' : 'font-semibold'}`}>
                  {n.title}
                </span>
                {n.body && <span className="mt-[2px] block truncate text-t4 text-mute">{n.body}</span>}
              </span>
              <span className="flex-none pt-px font-mono text-t5 whitespace-nowrap text-mute">
                {whenWords(n.created_at, ZONE)}
              </span>
            </button>
          ))
        )}
      </div>
      <button
        type="button"
        className="flex min-h-tap w-full items-center justify-center border-0 border-t border-rule bg-wash text-t4 font-semibold text-body hover:bg-line"
        onClick={() => {
          onClose();
          navigate('/notifications');
        }}
      >
        See all
      </button>
    </div>
  );
}
