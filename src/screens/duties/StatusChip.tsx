import type { Request } from './data.ts';
import { STATUS_WORD } from './requestWords.ts';

/** A request's state, as a small chip (124px in rows, 003 §6). */
export function StatusChip({ r }: { r: Pick<Request, 'status'> }) {
  const tone =
    r.status === 'done'
      ? 'border-ok-line bg-ok-bg text-ok'
      : r.status === 'declined' || r.status === 'withdrawn'
        ? 'border-rule bg-wash text-mute'
        : r.status === 'open'
          ? 'border-warn-line bg-warn-bg text-warn'
          : 'border-green-line bg-green-soft text-green';
  return (
    <span
      className={`inline-flex min-h-[28px] flex-none items-center justify-center rounded-chip border px-[10px] font-mono text-t6 font-medium tracking-[0.06em] uppercase ${tone}`}
    >
      {STATUS_WORD[r.status]}
    </span>
  );
}
