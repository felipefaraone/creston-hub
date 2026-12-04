import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Me } from '../../../auth/me.ts';
import { Button, Buttons, Chip, fieldClass, Hint, Label } from '../../../components/Controls.tsx';
import { Card, Row } from '../../../components/Row.tsx';
import { Group } from '../../../components/Group.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useSheet } from '../../../components/useSheet.ts';
import { DatePick } from '../../../components/DatePick.tsx';
import { isTime } from '../../../lib/time.ts';
import { clockWords, longDate, niceDay } from '../../../lib/dates.ts';
import { addDays, dayIn, wallTime, type Day } from '../../../lib/meals.ts';
import { must, type StaffData } from './data.ts';
import { useNow } from '../../resident/mealsData.ts';
import { GoogleCalendar } from './GoogleCalendar.tsx';
import type { Guide, HouseEvent } from '../../house/houseData.ts';

/* Guides, events and house rules for staff (prototype `GuideEditor`, `StaffEvents`, `EventEditor`,
   House rules). Guides carry a review date shown to readers (principle 5). Events are put on by the
   office and the committee in their own name; imported calendar events are read only. Settings are
   checked by the database, and a refusal says why (doc 17). */

type Run = (w: () => Promise<unknown>, done?: string) => Promise<boolean>;

const slugOf = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'guide';

// ---- guides -------------------------------------------------------------------------------

export function GuidesAdmin({
  client,
  s,
  run,
  busy,
}: {
  client: SupabaseClient;
  s: StaffData;
  run: Run;
  busy: boolean;
}) {
  const edit = useSheet<Guide | 'new'>();
  return (
    <>
      <Buttons className="mt-gin">
        <Button onClick={() => edit.show('new')}>Write a guide</Button>
      </Buttons>
      <Group title="Guides">
        {s.guides.length === 0 ? (
          <p className="m-0 text-t4 text-mute">No guides yet.</p>
        ) : (
          <Card>
            {s.guides.map((g) => (
              <Row
                key={g.id}
                stripe={g.review_due_on < s.today ? 'var(--color-warn)' : undefined}
                title={g.title}
                subtitle={[
                  g.settling_task ? 'Settling in' : g.category,
                  g.review_due_on < s.today
                    ? `review was due ${niceDay(g.review_due_on)}`
                    : `review by ${niceDay(g.review_due_on)}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                chevron
                onClick={() => edit.show(g)}
              />
            ))}
          </Card>
        )}
      </Group>
      <Sheet
        open={edit.open}
        title={edit.subject === 'new' ? 'Write a guide' : (edit.subject?.title ?? '')}
        onClose={edit.close}
      >
        {edit.subject && (
          <GuideEditor
            key={edit.subject === 'new' ? 'new' : edit.subject.id}
            client={client}
            s={s}
            g={edit.subject === 'new' ? null : edit.subject}
            run={run}
            busy={busy}
            onDone={edit.close}
          />
        )}
      </Sheet>
    </>
  );
}

function GuideEditor({
  client,
  s,
  g,
  run,
  busy,
  onDone,
}: {
  client: SupabaseClient;
  s: StaffData;
  g: Guide | null;
  run: Run;
  busy: boolean;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(g?.title ?? '');
  const [category, setCategory] = useState(g?.category ?? '');
  const [body, setBody] = useState(g?.body_md ?? '');
  const [settling, setSettling] = useState(g?.settling_task ?? false);
  const [review, setReview] = useState<Day>(
    g && g.review_due_on >= s.today ? g.review_due_on : addDays(s.today, 180),
  );
  return (
    <>
      <Label htmlFor="g-title">Title</Label>
      <input
        id="g-title"
        className={fieldClass}
        maxLength={120}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <Label htmlFor="g-cat">Section</Label>
      <input
        id="g-cat"
        className={fieldClass}
        maxLength={40}
        value={category}
        onChange={(e) => setCategory(e.target.value)}
        placeholder="Living here"
      />
      <Label htmlFor="g-body">Text</Label>
      <textarea
        id="g-body"
        className={fieldClass}
        rows={8}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <Hint>A blank line starts a new paragraph. Lines starting with "- " become a list.</Hint>
      <div className="mt-3 flex flex-wrap gap-[6px]">
        <Chip on={settling} onClick={() => setSettling(!settling)}>
          Settling in task
        </Chip>
      </div>
      <Label>Check it again by</Label>
      <DatePick value={review} today={s.today} min={s.today} onPick={setReview} />
      <Hint>Residents see when it was updated, and a warning once this date has passed.</Hint>
      <Buttons className="mt-4">
        <Button
          disabled={!title.trim() || busy}
          onClick={() =>
            void run(async () => {
              const row = {
                title: title.trim(),
                category: category.trim() || null,
                body_md: body,
                settling_task: settling,
                review_due_on: review,
              };
              must(
                g
                  ? await client.from('guides').update(row).eq('id', g.id)
                  : await client.from('guides').insert({
                      ...row,
                      slug: `${slugOf(title)}-${Date.now().toString(36)}`,
                      sort: s.guides.length + 1,
                    }),
              );
            }, 'Saved. Residents see it now.').then((ok) => ok && onDone())
          }
        >
          Save
        </Button>
      </Buttons>
    </>
  );
}

// ---- events -------------------------------------------------------------------------------

export function EventsAdmin({
  client,
  me,
  s,
  run,
  busy,
}: {
  client: SupabaseClient;
  me: Me;
  s: StaffData;
  run: Run;
  busy: boolean;
}) {
  const edit = useSheet<HouseEvent | 'new'>();
  const now = useNow().getTime();
  const hm = (iso: string) =>
    new Intl.DateTimeFormat('en-AU', {
      timeZone: s.zone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(iso));
  const canEdit = (e: HouseEvent) =>
    e.source === 'app' && (me.kind === 'admin' || e.created_by === me.accountId);
  const coming = (e: HouseEvent) => s.rsvps.filter((r) => r.event_id === e.id && r.response === 'yes').length;
  // Loaded from a week back for the diary; only what has not finished is "coming up".
  const upcoming = s.events.filter((e) => Date.parse(e.ends_at ?? e.starts_at) >= now - 3 * 3600_000);
  return (
    <>
      <Buttons className="mt-gin">
        <Button onClick={() => edit.show('new')}>Put on an event</Button>
      </Buttons>
      <GoogleCalendar client={client} zone={s.zone} run={run} busy={busy} />
      <Group title="Coming up">
        {upcoming.length === 0 ? (
          <p className="m-0 text-t4 text-mute">Nothing on yet.</p>
        ) : (
          <Card>
            {upcoming.map((e) => (
              <Row
                key={e.id}
                at={niceDay(dayIn(new Date(e.starts_at), s.zone))
                  .split(' ')
                  .slice(1)
                  .join(' ')}
                title={e.title}
                subtitle={[
                  e.all_day ? 'All day' : clockWords(hm(e.starts_at)),
                  e.location,
                  e.rsvp_required ? `${coming(e)} going` : null,
                  e.source !== 'app' ? 'from Google Calendar' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                chevron={canEdit(e)}
                onClick={canEdit(e) ? () => edit.show(e) : undefined}
              />
            ))}
          </Card>
        )}
      </Group>
      <Sheet
        open={edit.open}
        title={edit.subject === 'new' ? 'Put on an event' : (edit.subject?.title ?? '')}
        onClose={edit.close}
      >
        {edit.subject && (
          <EventEditor
            key={edit.subject === 'new' ? 'new' : edit.subject.id}
            client={client}
            me={me}
            s={s}
            e={edit.subject === 'new' ? null : edit.subject}
            hm={hm}
            run={run}
            busy={busy}
            onDone={edit.close}
          />
        )}
      </Sheet>
    </>
  );
}

function EventEditor({
  client,
  me,
  s,
  e,
  hm,
  run,
  busy,
  onDone,
}: {
  client: SupabaseClient;
  me: Me;
  s: StaffData;
  e: HouseEvent | null;
  hm: (iso: string) => string;
  run: Run;
  busy: boolean;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(e?.title ?? '');
  const [day, setDay] = useState<Day>(e ? dayIn(new Date(e.starts_at), s.zone) : addDays(s.today, 7));
  const [start, setStart] = useState(e ? hm(e.starts_at) : '18:00');
  const [end, setEnd] = useState(e?.ends_at ? hm(e.ends_at) : '');
  const [location, setLocation] = useState(e?.location ?? '');
  const [details, setDetails] = useState(e?.details ?? '');
  const [rsvp, setRsvp] = useState(e?.rsvp_required ?? false);
  const timesOk = isTime(start) && (!end.trim() || (isTime(end) && end > start));
  return (
    <>
      <Label htmlFor="e-title">Title</Label>
      <input
        id="e-title"
        className={fieldClass}
        maxLength={120}
        value={title}
        onChange={(x) => setTitle(x.target.value)}
      />
      <Label>Day</Label>
      <DatePick value={day} today={s.today} min={s.today} onPick={setDay} />
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor="e-start">Starts</Label>
          <input
            id="e-start"
            className={fieldClass}
            value={start}
            onChange={(x) => setStart(x.target.value)}
            placeholder="18:00"
          />
        </div>
        <div>
          <Label htmlFor="e-end">Ends (optional)</Label>
          <input
            id="e-end"
            className={fieldClass}
            value={end}
            onChange={(x) => setEnd(x.target.value)}
            placeholder="21:00"
          />
        </div>
      </div>
      <Hint>Times like 18:00, on {longDate(day)}.</Hint>
      <Label htmlFor="e-where">Where</Label>
      <input
        id="e-where"
        className={fieldClass}
        maxLength={120}
        value={location}
        onChange={(x) => setLocation(x.target.value)}
        placeholder="Dining room"
      />
      <Label htmlFor="e-details">Details</Label>
      <textarea
        id="e-details"
        className={fieldClass}
        rows={3}
        maxLength={2000}
        value={details}
        onChange={(x) => setDetails(x.target.value)}
      />
      <div className="mt-3 flex flex-wrap gap-[6px]">
        <Chip on={rsvp} onClick={() => setRsvp(!rsvp)}>
          Ask who is coming
        </Chip>
      </div>
      <Buttons className="mt-4">
        <Button
          disabled={!title.trim() || !timesOk || busy}
          onClick={() =>
            void run(
              async () => {
                const row = {
                  title: title.trim(),
                  starts_at: wallTime(day, start.trim(), s.zone).toISOString(),
                  ends_at: end.trim() ? wallTime(day, end.trim(), s.zone).toISOString() : null,
                  location: location.trim() || null,
                  details: details.trim() || null,
                  rsvp_required: rsvp,
                };
                must(
                  e
                    ? await client.from('events').update(row).eq('id', e.id)
                    : await client.from('events').insert({ ...row, created_by: me.accountId }),
                );
              },
              e ? 'Saved.' : 'It is on. Residents see it in their diary.',
            ).then((ok) => ok && onDone())
          }
        >
          Save
        </Button>
        {e && (
          <Button
            kind="quiet"
            disabled={busy}
            onClick={() =>
              void run(
                async () => must(await client.from('events').delete().eq('id', e.id)),
                'Event removed.',
              ).then((ok) => ok && onDone())
            }
          >
            Remove it
          </Button>
        )}
      </Buttons>
    </>
  );
}

// ---- house rules --------------------------------------------------------------------------

type Rule = { key: string; label: string; kind: 'deadline' | 'time' | 'int' | 'text'; hint: string };

const RULES: Rule[] = [
  {
    key: 'meal.breakfast.closes',
    label: 'Breakfast closes',
    kind: 'deadline',
    hint: 'Days before, and a time',
  },
  {
    key: 'meal.packed_lunch.closes',
    label: 'Packed lunch closes',
    kind: 'deadline',
    hint: 'Days before, and a time',
  },
  { key: 'meal.lunch.closes', label: 'Lunch closes', kind: 'deadline', hint: 'Days before, and a time' },
  {
    key: 'meal.dinner.closes',
    label: 'Dinner and late dinner close',
    kind: 'deadline',
    hint: 'Days before, and a time',
  },
  {
    key: 'meal.reminder_minutes_before_close',
    label: 'Meal reminder, minutes before closing',
    kind: 'int',
    hint: '5 to 240',
  },
  { key: 'guest.notice_days', label: 'Guests, days of notice', kind: 'int', hint: '0 to 30' },
  {
    key: 'duty.reminder_time',
    label: 'Duty reminder, the evening before at',
    kind: 'time',
    hint: 'A time between 12:00 and 23:55',
  },
  { key: 'laundry.opens', label: 'Laundry opens', kind: 'time', hint: 'A time like 07:00' },
  { key: 'laundry.closes', label: 'Laundry closes', kind: 'time', hint: 'A time like 22:30' },
  { key: 'laundry.max_days_ahead', label: 'Laundry, days ahead she can book', kind: 'int', hint: '1 to 31' },
  {
    key: 'laundry.max_future_bookings',
    label: 'Laundry, bookings one resident can hold',
    kind: 'int',
    hint: '1 to 31',
  },
  {
    key: 'night_phone.number',
    label: 'Night phone number',
    kind: 'text',
    hint: 'Leave empty to hide the Call button',
  },
];

const show = (r: Rule, v: unknown): string => {
  if (r.kind === 'deadline' && v && typeof v === 'object') {
    const d = v as { days_before: number; at: string };
    return `${d.days_before === 0 ? 'on the day' : d.days_before === 1 ? 'the day before' : `${d.days_before} days before`} at ${clockWords(d.at)}`;
  }
  if (r.kind === 'time' && typeof v === 'string') return clockWords(v);
  if (typeof v === 'string') return v || 'empty';
  return v === undefined || v === null ? 'not set' : String(v);
};

export function HouseRules({
  client,
  s,
  run,
  busy,
}: {
  client: SupabaseClient;
  s: StaffData;
  run: Run;
  busy: boolean;
}) {
  const edit = useSheet<Rule>();
  const value = (k: string) => s.settings.find((x) => x.key === k)?.value;
  return (
    <>
      <Group title="House rules">
        <Card>
          {RULES.map((r) => (
            <Row
              key={r.key}
              title={r.label}
              subtitle={show(r, value(r.key))}
              chevron
              onClick={() => edit.show(r)}
            />
          ))}
        </Card>
      </Group>
      <Hint>A change applies everywhere at once, including what residents read on screen.</Hint>
      <Sheet open={edit.open} title={edit.subject?.label ?? ''} onClose={edit.close}>
        {edit.subject && (
          <RuleEditor
            key={edit.subject.key}
            client={client}
            r={edit.subject}
            v={value(edit.subject.key)}
            run={run}
            busy={busy}
            onDone={edit.close}
          />
        )}
      </Sheet>
    </>
  );
}

function RuleEditor({
  client,
  r,
  v,
  run,
  busy,
  onDone,
}: {
  client: SupabaseClient;
  r: Rule;
  v: unknown;
  run: Run;
  busy: boolean;
  onDone: () => void;
}) {
  const dl =
    r.kind === 'deadline' && v && typeof v === 'object' ? (v as { days_before: number; at: string }) : null;
  const [days, setDays] = useState(dl?.days_before ?? 0);
  const [text, setText] = useState(
    r.kind === 'deadline' ? (dl?.at ?? '09:00') : v === undefined || v === null ? '' : String(v),
  );
  const next = (): unknown =>
    r.kind === 'deadline'
      ? { days_before: days, at: text.trim() }
      : r.kind === 'int'
        ? Number(text)
        : text.trim();
  const valid = r.kind === 'int' ? /^\d+$/.test(text.trim()) : r.kind === 'text' ? true : isTime(text);
  return (
    <>
      {r.kind === 'deadline' && (
        <>
          <Label>Closes</Label>
          <div className="mt-[6px] flex flex-wrap gap-[6px]" role="group" aria-label="Days before">
            {[0, 1, 2].map((n) => (
              <Chip key={n} on={days === n} onClick={() => setDays(n)}>
                {n === 0 ? 'On the day' : n === 1 ? 'The day before' : '2 days before'}
              </Chip>
            ))}
          </div>
        </>
      )}
      <Label htmlFor="rule-value">{r.kind === 'deadline' ? 'At' : 'Value'}</Label>
      <input
        id="rule-value"
        className={fieldClass}
        value={text}
        onChange={(e) => setText(e.target.value)}
        inputMode={r.kind === 'int' ? 'numeric' : undefined}
      />
      <Hint>{r.hint}.</Hint>
      <Buttons className="mt-4">
        <Button
          disabled={!valid || busy}
          onClick={() =>
            void run(async () => {
              const q = await client
                .from('settings')
                .update({ value: next() })
                .eq('key', r.key)
                .select('key');
              must(q);
              if (!q.data?.length)
                throw Object.assign(new Error('Only the office can change house rules'), { code: '42501' });
            }, 'Saved. It applies now.').then((ok) => ok && onDone())
          }
        >
          Save
        </Button>
      </Buttons>
    </>
  );
}
