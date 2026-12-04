import { dayOf } from '../../lib/meals.ts';
import { Note } from '../../components/Controls.tsx';
import { niceDay } from '../../lib/dates.ts';
import type { Guide } from './houseData.ts';

/* A guide, as plain paragraphs and lists. Freshness is shown to the reader (principle 5): when it
   was updated, and a warning once its review date has passed. */
export function GuideBody({ g, today, zone }: { g: Guide; today: string; zone: string }) {
  const blocks = g.body_md.trim() ? g.body_md.trim().split(/\n\s*\n/) : [];
  return (
    <div className="text-t4 leading-[1.6] text-body">
      {g.review_due_on < today && (
        <Note tone="wait">
          This guide was due for review on {niceDay(g.review_due_on)}. Some of it may be out of date.
        </Note>
      )}
      {blocks.length === 0 ? (
        <p className="m-0">This one has not been written yet. Ask your resident tutor for now.</p>
      ) : (
        blocks.map((b, i) => {
          const lines = b.split('\n');
          if (lines.every((l) => /^\s*[-*] /.test(l))) {
            return (
              <ul key={i} className="my-3 pl-5">
                {lines.map((l, j) => (
                  <li key={j}>{l.replace(/^\s*[-*] /, '')}</li>
                ))}
              </ul>
            );
          }
          return (
            <p key={i} className="my-3">
              {b.replace(/^#+\s*/, '')}
            </p>
          );
        })
      )}
      <p className="mt-4 mb-0 font-mono text-t5 text-mute">
        Updated {niceDay(dayOf(g.updated_at, zone))} · review by {niceDay(g.review_due_on)}
      </p>
    </div>
  );
}
