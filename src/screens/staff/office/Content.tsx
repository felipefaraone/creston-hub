import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Me } from '../../../auth/me.ts';
import { Button, Buttons, Empty, fieldClass, Hint, Label, SwitchRow } from '../../../components/Controls.tsx';
import { Card, Row } from '../../../components/Row.tsx';
import { Group } from '../../../components/Group.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useSheet } from '../../../components/useSheet.ts';
import { DatePick, TimePick } from '../../../components/DatePick.tsx';
import { Select } from '../../../components/Select.tsx';
import { whenWords } from '../../duties/requestWords.ts';
import { isTime } from '../../../lib/time.ts';
import { clockWords, niceDay } from '../../../lib/dates.ts';
import { addDays, dayIn, wallTime, type Day } from '../../../lib/meals.ts';
import { must, type StaffData } from './data.ts';
import { useNow } from '../../resident/mealsData.ts';
import { Cakes } from './Cakes.tsx';
import { Table } from '../../../components/Table.tsx';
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
  const now = useNow();
  const stale = s.guides.filter((g) => g.review_due_on < s.today);
  const current = s.guides.filter((g) => g.review_due_on >= s.today && !g.settling_task);
  return (
    <>
      {stale.length > 0 && (
        <Group title="Needs review">
          <Card>
            {stale.map((g) => (
              <Row
                key={g.id}
                title={g.title}
                subtitle={`Review was due ${niceDay(g.review_due_on)}`}
                actions={[
                  <Button
                    key="ok"
                    kind="quiet"
                    tiny
                    disabled={busy}
                    aria-label={`${g.title} is still right`}
                    onClick={() =>
                      void run(
                        async () =>
                          must(
                            await client
                              .from('guides')
                              .update({ review_due_on: addDays(s.today, 180) })
                              .eq('id', g.id),
                          ),
                        'Marked as current.',
                      )
                    }
                  >
                    Still right
                  </Button>,
                  <Button
                    key="edit"
                    kind="quiet"
                    tiny
                    aria-label={`Edit ${g.title}`}
                    onClick={() => edit.show(g)}
                  >
                    Edit
                  </Button>,
                ]}
              />
            ))}
          </Card>
        </Group>
      )}
      <Group title="All guides" action="Write a new one" onAction={() => edit.show('new')}>
        {current.length === 0 ? (
          <Empty>No guides yet.</Empty>
        ) : (
          <Card>
            {current.map((g) => (
              <Row
                key={g.id}
                title={g.title}
                subtitle={[g.category, g.body_md.trim() ? null : 'not written yet']
                  .filter(Boolean)
                  .join(' · ')}
                meta={whenWords(g.updated_at, s.zone, now)}
                chevron
                onClick={() => edit.show(g)}
              />
            ))}
          </Card>
        )}
      </Group>
      <Sheet
        open={edit.open}
        title={edit.subject === 'new' ? 'New guide' : (edit.subject?.title ?? '')}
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

export function GuideEditor({
  client,
  s,
  g,
  step = false,
  run,
  busy,
  onDone,
}: {
  client: SupabaseClient;
  s: StaffData;
  g: Guide | null;
  /** A new settling in step, from the Settling in segment. */
  step?: boolean;
  run: Run;
  busy: boolean;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(g?.title ?? '');
  const [category, setCategory] = useState(g?.category ?? '');
  const [body, setBody] = useState(g?.body_md ?? '');
  const [settling, setSettling] = useState(g?.settling_task ?? step);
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
      <div className="mt-4">
        <Card>
          <SwitchRow
            title="Settling in task"
            subtitle="New residents tick it off under House, Guides."
            on={settling}
            onChange={setSettling}
          />
        </Card>
      </div>
      <Label>Check it again by</Label>
      <DatePick
        label="Check it again by"
        value={review}
        today={s.today}
        min={s.today}
        days={400}
        onPick={(d) => d && setReview(d)}
      />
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
  const office = me.kind === 'admin';
  const ddmm = (iso: string) => {
    const d = dayIn(new Date(iso), s.zone);
    return `${d.slice(8)}/${d.slice(5, 7)}`;
  };
  return (
    <>
      <Buttons className="mt-gin">
        <Button onClick={() => edit.show('new')}>{office ? 'Add an event' : 'Put on an event'}</Button>
      </Buttons>
      {office && <Cakes client={client} s={s} run={run} busy={busy} />}
      {office ? (
        <Group title="The programme">
          {upcoming.length === 0 ? (
            <Empty>Nothing on yet.</Empty>
          ) : (
            <Table label="The programme" head={['Event', 'When', 'Where', { text: 'Coming', right: true }]}>
              {upcoming.map((e) => {
                const open = canEdit(e) ? () => edit.show(e) : undefined;
                return (
                  <tr
                    key={e.id}
                    tabIndex={open ? 0 : undefined}
                    className={open ? 'cursor-pointer hover:bg-wash' : undefined}
                    onClick={open}
                    onKeyDown={(k) => {
                      if (open && (k.key === 'Enter' || k.key === ' ')) {
                        k.preventDefault();
                        open();
                      }
                    }}
                  >
                    <td className="font-semibold">
                      {e.title}
                      <span className="block font-mono text-t5 font-normal text-mute">
                        {e.source !== 'app'
                          ? 'from Google Calendar'
                          : e.rsvp_required
                            ? 'people say if they are coming'
                            : 'nothing to answer'}
                      </span>
                    </td>
                    <td className="font-mono tabular-nums">
                      {ddmm(e.starts_at)}
                      <span className="block text-t5 text-mute">
                        {e.all_day ? 'All day' : hm(e.starts_at)}
                      </span>
                    </td>
                    <td className="text-mute">{e.location ?? ''}</td>
                    <td className="text-right font-mono font-medium tabular-nums">
                      {e.rsvp_required ? coming(e) : ''}
                    </td>
                  </tr>
                );
              })}
            </Table>
          )}
          <Hint>Google Calendar events are read only.</Hint>
        </Group>
      ) : (
        <Group title="Coming up">
          {upcoming.length === 0 ? (
            <Empty>Nothing on yet.</Empty>
          ) : (
            <Card>
              {upcoming.map((e) => (
                <Row
                  key={e.id}
                  title={e.title}
                  subtitle={[
                    niceDay(dayIn(new Date(e.starts_at), s.zone)),
                    e.all_day ? 'All day' : clockWords(hm(e.starts_at)),
                    e.location,
                    e.source !== 'app' ? 'from Google Calendar' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  meta={e.rsvp_required ? `${coming(e)} yes` : undefined}
                  chevron={canEdit(e)}
                  onClick={canEdit(e) ? () => edit.show(e) : undefined}
                />
              ))}
            </Card>
          )}
          <Hint>Posted as House Committee.</Hint>
        </Group>
      )}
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

const LINK_LABELS = ['More information', 'Book a place', 'Pay here', 'Sign up'];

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
  // What to do beyond turning up (change record 007): a page elsewhere to book or pay (nothing is
  // paid in the app, hard boundary 2), a reply-by date and who to ask.
  const [url, setUrl] = useState(e?.more_url ?? '');
  const [urlLabel, setUrlLabel] = useState(e?.more_label ?? LINK_LABELS[0]!);
  const [replyBy, setReplyBy] = useState<Day | null>(e?.reply_by ?? null);
  const [organiser, setOrganiser] = useState(e?.organiser_id ?? '');
  const urlOk = !url.trim() || /^https:\/\/\S+$/.test(url.trim());
  const timesOk = isTime(start) && (!end.trim() || (isTime(end) && end > start));
  const people = s.people.filter((p) => p.active).sort((a, b) => a.full_name.localeCompare(b.full_name));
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
      <DatePick
        label="Day"
        value={day}
        today={s.today}
        min={s.today}
        days={300}
        onPick={(d) => d && setDay(d)}
      />
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label>Starts</Label>
          <TimePick label="Starts" value={start} onPick={setStart} />
        </div>
        <div>
          <Label>Ends</Label>
          <TimePick label="Ends" value={end} after={start} none="No end time" onPick={setEnd} />
        </div>
      </div>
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
      <Label htmlFor="e-url">Link to book, pay or read more</Label>
      <input
        id="e-url"
        className={`${fieldClass} ${urlOk ? '' : 'border-red bg-no-bg'}`}
        inputMode="url"
        maxLength={500}
        value={url}
        placeholder="https://"
        onChange={(x) => setUrl(x.target.value)}
      />
      {urlOk ? <Hint>Optional. Nothing is paid in the app.</Hint> : <Hint>It must start with https://</Hint>}
      {url.trim() && (
        <>
          <Label>The link says</Label>
          <Select
            label="The link says"
            value={urlLabel}
            options={LINK_LABELS.map((l) => ({ value: l, label: l }))}
            onChange={setUrlLabel}
          />
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label>Reply by</Label>
          <DatePick
            label="Reply by"
            value={replyBy}
            today={s.today}
            min={s.today}
            days={300}
            none="No date"
            onPick={setReplyBy}
          />
        </div>
        <div>
          <Label>Who to ask</Label>
          <Select
            label="Who to ask"
            value={organiser}
            placeholder="Nobody"
            options={[
              { value: '', label: 'Nobody' },
              ...people.map((p) => ({ value: p.id, label: p.full_name })),
            ]}
            onChange={setOrganiser}
          />
        </div>
      </div>
      <div className="mt-4">
        <Card>
          <SwitchRow
            title="Ask who is coming"
            subtitle="Yes or no, in their diary"
            on={rsvp}
            onChange={setRsvp}
          />
        </Card>
      </div>
      <Buttons className="mt-4">
        <Button
          disabled={!title.trim() || !timesOk || !urlOk || busy}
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
                  more_url: url.trim() || null,
                  more_label: url.trim() ? urlLabel : null,
                  reply_by: replyBy,
                  organiser_id: organiser || null,
                };
                must(
                  e
                    ? await client.from('events').update(row).eq('id', e.id)
                    : await client.from('events').insert({ ...row, created_by: me.accountId }),
                );
              },
              e ? 'Saved.' : 'It is in every diary.',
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
/* House rules, laid out as prototype v4.2 has them (`StaffHouse`, rules): a group per subject, a
   row per rule with one sentence under it, and the value in a dropdown at the end of the row.
   Picking a value saves it; the database checks every value (doc 17) and refuses a wrong one. */
type Rule = { key: string; label: string; kind: 'text'; hint: string };
type Deadline = { days_before: number; at: string };

const DAYS_BEFORE = [
  { value: '0', label: 'Same day' },
  { value: '1', label: 'Day before' },
  { value: '2', label: '2 days before' },
];
const MEALS: [string, string, string][] = [
  ['meal.breakfast.closes', 'Breakfast', 'Set for the count'],
  ['meal.packed_lunch.closes', 'Packed lunch', 'Time to make it'],
  ['meal.lunch.closes', 'Lunch', 'In the dining room'],
  ['meal.dinner.closes', 'Dinner', 'And late dinner'],
];
const NIGHT_PHONE: Rule = {
  key: 'night_phone.number',
  label: 'Night phone number',
  kind: 'text',
  hint: 'Leave empty to hide the Call button',
};

const numbers = (list: number[], current: unknown, words: (n: number) => string) => {
  const all = typeof current === 'number' && !list.includes(current) ? [...list, current] : list;
  return all.sort((a, b) => a - b).map((n) => ({ value: String(n), label: words(n) }));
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
  const save = (key: string, next: unknown) =>
    void run(async () => {
      const q = await client.from('settings').update({ value: next }).eq('key', key).select('key');
      must(q);
      if (!q.data?.length)
        throw Object.assign(new Error('Only the office can change house rules'), { code: '42501' });
    }, 'Changed. It applies everywhere now.');
  const time = (k: string) => String(value(k) ?? '').slice(0, 5);
  const phone = String(value(NIGHT_PHONE.key) ?? '');
  return (
    <>
      <Group title="Meal deadlines">
        <Card>
          {MEALS.map(([key, label, about]) => {
            const d = (value(key) ?? { days_before: 0, at: '09:00' }) as Deadline;
            return (
              <Row
                key={key}
                title={label}
                subtitle={about}
                actions={[
                  <Select
                    key="d"
                    shape="state"
                    label={`${label} closes`}
                    disabled={busy}
                    value={String(d.days_before)}
                    options={DAYS_BEFORE}
                    onChange={(v) => save(key, { days_before: Number(v), at: d.at })}
                  />,
                  <TimePick
                    key="t"
                    shape="state"
                    label={`${label} closes at`}
                    disabled={busy}
                    value={d.at}
                    onPick={(t) => save(key, { days_before: d.days_before, at: t })}
                  />,
                ]}
              />
            );
          })}
          <Row
            title="Meal reminder"
            subtitle="If nothing is marked"
            action={
              <Select
                shape="state"
                label="Meal reminder"
                disabled={busy}
                value={String(value('meal.reminder_minutes_before_close') ?? '')}
                options={numbers(
                  [15, 30, 45, 60, 90, 120],
                  value('meal.reminder_minutes_before_close'),
                  (n) => `${n} minutes`,
                )}
                onChange={(v) => save('meal.reminder_minutes_before_close', Number(v))}
              />
            }
          />
        </Card>
        <Hint>The whole app follows these.</Hint>
      </Group>
      <Group title="Guests at a meal">
        <Card>
          <Row
            title="Guest notice"
            subtitle="Days ahead to ask"
            action={
              <Select
                shape="state"
                label="Guest notice"
                disabled={busy}
                value={String(value('guest.notice_days') ?? '')}
                options={numbers([0, 1, 2, 3, 7], value('guest.notice_days'), (n) =>
                  n === 0
                    ? 'Same day'
                    : n === 1
                      ? 'Day before'
                      : n === 7
                        ? 'Week before'
                        : `${n} days before`,
                )}
                onChange={(v) => save('guest.notice_days', Number(v))}
              />
            }
          />
        </Card>
      </Group>
      <Group title="Duties">
        <Card>
          <Row
            title="Duty reminder"
            subtitle="The evening before"
            action={
              <TimePick
                shape="state"
                label="Duty reminder"
                disabled={busy}
                value={time('duty.reminder_time')}
                after="11:59"
                onPick={(t) => save('duty.reminder_time', t)}
              />
            }
          />
        </Card>
      </Group>
      <Group title="Laundry">
        <Card>
          <Row
            title="Booking hours"
            subtitle="First and last slot"
            actions={[
              <TimePick
                key="o"
                shape="state"
                label="Laundry opens"
                disabled={busy}
                value={time('laundry.opens')}
                onPick={(t) => save('laundry.opens', t)}
              />,
              <TimePick
                key="c"
                shape="state"
                label="Laundry closes"
                disabled={busy}
                value={time('laundry.closes')}
                after={time('laundry.opens')}
                onPick={(t) => save('laundry.closes', t)}
              />,
            ]}
          />
          <Row
            title="Book ahead"
            subtitle="Days from today"
            action={
              <Select
                shape="state"
                label="Laundry days ahead"
                disabled={busy}
                value={String(value('laundry.max_days_ahead') ?? '')}
                options={numbers([3, 7, 14, 21, 31], value('laundry.max_days_ahead'), (n) => `${n} days`)}
                onChange={(v) => save('laundry.max_days_ahead', Number(v))}
              />
            }
          />
          <Row
            title="Bookings each"
            subtitle="A fair share"
            action={
              <Select
                shape="state"
                label="Laundry bookings each"
                disabled={busy}
                value={String(value('laundry.max_future_bookings') ?? '')}
                options={numbers([1, 2, 3, 4, 5, 7], value('laundry.max_future_bookings'), (n) =>
                  n === 1 ? '1 booking' : `${n} bookings`,
                )}
                onChange={(v) => save('laundry.max_future_bookings', Number(v))}
              />
            }
          />
        </Card>
      </Group>
      <Group title="Night phone">
        <Card>
          <Row
            title={phone || 'No number set'}
            subtitle={phone ? 'Rung after the doors close' : 'No Call button until set'}
            action={
              <Button kind="quiet" tiny onClick={() => edit.show(NIGHT_PHONE)}>
                Change
              </Button>
            }
          />
        </Card>
      </Group>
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
  const [text, setText] = useState(v === undefined || v === null ? '' : String(v));
  return (
    <>
      <Label htmlFor="rule-value">{r.label}</Label>
      <input
        id="rule-value"
        className={fieldClass}
        inputMode="tel"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Hint>{r.hint}.</Hint>
      <Buttons className="mt-4">
        <Button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const q = await client
                .from('settings')
                .update({ value: text.trim() })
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
