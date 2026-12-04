import type { Day } from '../../lib/meals.ts';
import { longDate } from '../../lib/dates.ts';
import { fullName, personOf, timeWords, typeOf, type House } from './data.ts';

/* The WhatsApp digest (change record 005 §1, hard boundary 6): the office shares the day's
   published duties to the house group with one tap. Names and duties only. Never rooms, never
   chores (their titles are typed by staff and could name a room), never birthday cakes (a
   birthday is personal, doc 05 §7), never anything a resident wrote. Drafts are left out so the
   group never sees a roster the office has not published. */

export function digestText(
  h: Pick<House, 'types' | 'people' | 'duties'>,
  day: Day,
  link: string,
): string | null {
  const today = h.duties
    .filter((d) => d.on_date === day && d.published_at && typeOf(h, d)?.key !== 'cake')
    .sort(
      (a, b) =>
        (typeOf(h, a)?.sort ?? 0) - (typeOf(h, b)?.sort ?? 0) ||
        (a.starts_at ?? '').localeCompare(b.starts_at ?? ''),
    );
  if (today.length === 0) return null;
  const blocks: string[] = [];
  let current = '';
  for (const d of today) {
    const name = typeOf(h, d)?.name ?? 'Duty';
    if (name !== current) {
      blocks.push(`\n*${name}*`);
      current = name;
    }
    const t = timeWords(d);
    blocks.push(t ? `${fullName(personOf(h, d.person_id))}, ${t}` : fullName(personOf(h, d.person_id)));
  }
  return [`Creston duties, ${longDate(day)}`, ...blocks, '', `Your own day is in Creston Hub: ${link}`].join(
    '\n',
  );
}

export const whatsAppLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
