import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Me } from '../../../auth/me.ts';
import { Button, Buttons, fieldClass, Hint, Label, SwitchRow } from '../../../components/Controls.tsx';
import { Confirm } from '../../../components/Confirm.tsx';
import { whenWords } from '../../duties/requestWords.ts';
import { Card, Row } from '../../../components/Row.tsx';
import { Group } from '../../../components/Group.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useSheet } from '../../../components/useSheet.ts';
import { DatePick } from '../../../components/DatePick.tsx';
import { niceDay } from '../../../lib/dates.ts';
import { addDays, lastDayBefore, wallTime, type Day } from '../../../lib/meals.ts';
import { must, type StaffData } from './data.ts';
import { useNow } from '../../resident/mealsData.ts';
import type { Notice } from '../../house/houseData.ts';

/* Notices (003 §5, principle 5): every notice comes down on a date, set when it is posted, at
   most a year ahead. Only the office and housekeeping can mark one important, which nobody can
   switch off. Posting tells the house (migration 19). */

type Run = (w: () => Promise<unknown>, done?: string) => Promise<boolean>;

export function NoticesAdmin({
  client,
  me,
  s,
  run,
  busy,
  title = 'On the board now',
  first,
}: {
  client: SupabaseClient;
  me: Me;
  s: StaffData;
  run: Run;
  busy: boolean;
  /** The group's heading: "On the board now" for the office, "Up now" for the committee. */
  title?: string;
  /** Opens with the form to post a notice already on screen (Overview, Quick things). */
  first?: boolean;
}) {
  const form = useSheet<Notice | 'new'>(first ? 'new' : null);
  const down = useSheet<Notice>();
  const now = useNow();
  const live = s.notices.filter((n) => Date.parse(n.expires_at) > now.getTime());
  const mine = (n: Notice) => me.kind === 'admin' || n.created_by === me.accountId;
  const by = (n: Notice) => {
    const a = s.accounts.find((x) => x.id === n.created_by);
    return a?.kind === 'committee'
      ? 'House Committee'
      : (s.people.find((p) => p.id === a?.person_id)?.full_name.split(' ')[0] ?? 'The office');
  };
  return (
    <>
      <Buttons className="mt-gin">
        <Button onClick={() => form.show('new')}>Post a notice</Button>
      </Buttons>
      <Group title={title}>
        <Card>
          {live.map((n) => (
            <Row
              key={n.id}
              stripe={n.important ? 'var(--color-green)' : undefined}
              title={n.title}
              free
              subtitle={`${n.important ? 'Important · ' : ''}${by(n)} · ${whenWords(n.published_at, s.zone, now)}`}
              meta={`until ${niceDay(lastDayBefore(n.expires_at, s.zone))}`}
              actions={
                mine(n)
                  ? [
                      <Button key="e" kind="quiet" tiny disabled={busy} onClick={() => form.show(n)}>
                        Edit
                      </Button>,
                      <Button key="d" kind="quiet" tiny disabled={busy} onClick={() => down.show(n)}>
                        Take down
                      </Button>,
                    ]
                  : undefined
              }
            />
          ))}
          {live.length === 0 && (
            <div className="px-[15px] py-[13px] text-t4 leading-[1.45] text-mute">The board is empty.</div>
          )}
        </Card>
      </Group>
      <Sheet
        open={form.open}
        title={form.subject === 'new' ? 'Post a notice' : 'Edit notice'}
        onClose={form.close}
      >
        {form.subject && (
          <NoticeForm
            key={form.subject === 'new' ? 'new' : form.subject.id}
            client={client}
            me={me}
            today={s.today}
            zone={s.zone}
            n={form.subject === 'new' ? null : form.subject}
            run={run}
            busy={busy}
            onDone={form.close}
          />
        )}
      </Sheet>
      <Confirm
        open={down.open}
        title="Take it down?"
        label="Take it down"
        busy={busy}
        onClose={down.close}
        onYes={() => {
          const n = down.subject;
          if (!n) return;
          void run(
            async () =>
              must(
                await client.from('notices').update({ expires_at: new Date().toISOString() }).eq('id', n.id),
              ),
            'Taken down.',
          ).then(down.close);
        }}
      >
        It comes off every Today screen straight away.
      </Confirm>
    </>
  );
}

export function NoticeForm({
  client,
  me,
  today,
  zone,
  n = null,
  run,
  busy,
  onDone,
}: {
  client: SupabaseClient;
  me: Me;
  today: Day;
  zone: string;
  /** A notice already on the board, to change its words or the day it comes down. */
  n?: Notice | null;
  run: Run;
  busy: boolean;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(n?.title ?? '');
  const [body, setBody] = useState(n?.body ?? '');
  const [important, setImportant] = useState(n?.important ?? false);
  const [until, setUntil] = useState<Day>(n ? lastDayBefore(n.expires_at, zone) : addDays(today, 7));
  const canImportant = me.kind === 'admin' || me.kind === 'housekeeping';
  return (
    <>
      <Label htmlFor="notice-title">Title</Label>
      <input
        id="notice-title"
        className={fieldClass}
        maxLength={120}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Hot water off on Thursday morning"
      />
      <Label htmlFor="notice-body">Details</Label>
      <textarea
        id="notice-body"
        className={fieldClass}
        rows={3}
        maxLength={2000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      {canImportant && !n && (
        <div className="mt-4">
          <Card>
            <SwitchRow
              title="Important"
              subtitle="Reaches everyone and cannot be switched off. Use it sparingly."
              on={important}
              onChange={setImportant}
            />
          </Card>
        </div>
      )}
      <Label>Comes down at the end of</Label>
      <DatePick
        label="Comes down at the end of"
        value={until}
        today={today}
        min={today}
        days={366}
        onPick={(d) => d && setUntil(d)}
      />
      <Hint>Every notice comes down by itself, at most a year from now.</Hint>
      <Buttons className="mt-4">
        <Button
          disabled={!title.trim() || busy || until > addDays(today, 365)}
          onClick={() =>
            void run(
              async () =>
                must(
                  n
                    ? await client
                        .from('notices')
                        .update({
                          title: title.trim(),
                          body: body.trim(),
                          expires_at: wallTime(addDays(until, 1), '00:00', zone).toISOString(),
                        })
                        .eq('id', n.id)
                    : await client.from('notices').insert({
                        title: title.trim(),
                        body: body.trim(),
                        important: canImportant && important,
                        expires_at: wallTime(addDays(until, 1), '00:00', zone).toISOString(),
                        created_by: me.accountId,
                      }),
                ),
              n ? 'Saved.' : 'Posted. The house has been told.',
            ).then((ok) => ok && onDone())
          }
        >
          {n ? 'Save changes' : 'Post it'}
        </Button>
      </Buttons>
    </>
  );
}
