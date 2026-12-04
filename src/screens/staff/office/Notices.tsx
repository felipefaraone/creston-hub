import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Me } from '../../../auth/me.ts';
import { Button, Buttons, Chip, fieldClass, Hint, Label } from '../../../components/Controls.tsx';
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
}: {
  client: SupabaseClient;
  me: Me;
  s: StaffData;
  run: Run;
  busy: boolean;
}) {
  const posting = useSheet<'new'>();
  const now = useNow().getTime();
  const live = s.notices.filter((n) => Date.parse(n.expires_at) > now);
  const gone = s.notices.filter((n) => Date.parse(n.expires_at) <= now).slice(0, 10);
  const mine = (n: Notice) => me.kind === 'admin' || n.created_by === me.accountId;
  const row = (n: Notice) => (
    <Row
      key={n.id}
      stripe={n.important ? 'var(--color-green)' : undefined}
      title={n.title}
      subtitle={`${n.important ? 'Important · ' : ''}up until ${niceDay(lastDayBefore(n.expires_at, s.zone))}`}
      action={
        mine(n) && Date.parse(n.expires_at) > now ? (
          <Button
            kind="quiet"
            tiny
            disabled={busy}
            onClick={() =>
              void run(
                async () =>
                  must(
                    await client
                      .from('notices')
                      .update({ expires_at: new Date().toISOString() })
                      .eq('id', n.id),
                  ),
                'Taken down.',
              )
            }
          >
            Take down
          </Button>
        ) : undefined
      }
    />
  );
  return (
    <>
      <Buttons className="mt-gin">
        <Button onClick={() => posting.show('new')}>Post a notice</Button>
      </Buttons>
      <Group title="Up now">
        {live.length === 0 ? (
          <p className="m-0 text-t4 text-mute">Nothing up.</p>
        ) : (
          <Card>{live.map(row)}</Card>
        )}
      </Group>
      {gone.length > 0 && (
        <Group title="Came down">
          <Card>{gone.map(row)}</Card>
        </Group>
      )}
      <Sheet open={posting.open} title="Post a notice" onClose={posting.close}>
        {posting.subject && (
          <NoticeForm
            client={client}
            me={me}
            today={s.today}
            zone={s.zone}
            run={run}
            busy={busy}
            onDone={posting.close}
          />
        )}
      </Sheet>
    </>
  );
}

export function NoticeForm({
  client,
  me,
  today,
  zone,
  run,
  busy,
  onDone,
}: {
  client: SupabaseClient;
  me: Me;
  today: Day;
  zone: string;
  run: Run;
  busy: boolean;
  onDone: () => void;
}) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [important, setImportant] = useState(false);
  const [until, setUntil] = useState<Day>(addDays(today, 7));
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
      {canImportant && (
        <div className="mt-3 flex flex-wrap gap-[6px]">
          <Chip on={important} onClick={() => setImportant(!important)}>
            Important
          </Chip>
        </div>
      )}
      {canImportant && (
        <Hint>Important notices reach everyone and cannot be switched off. Use them sparingly.</Hint>
      )}
      <Label>Comes down at the end of</Label>
      <DatePick value={until} today={today} min={today} onPick={setUntil} />
      <Hint>Every notice comes down by itself, at most a year from now.</Hint>
      <Buttons className="mt-4">
        <Button
          disabled={!title.trim() || busy || until > addDays(today, 365)}
          onClick={() =>
            void run(
              async () =>
                must(
                  await client.from('notices').insert({
                    title: title.trim(),
                    body: body.trim(),
                    important: canImportant && important,
                    expires_at: wallTime(addDays(until, 1), '00:00', zone).toISOString(),
                    created_by: me.accountId,
                  }),
                ),
              'Posted. The house has been told.',
            ).then((ok) => ok && onDone())
          }
        >
          Post it
        </Button>
      </Buttons>
    </>
  );
}
