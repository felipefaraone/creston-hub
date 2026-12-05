import { LoadFailed } from '../../components/Loading.tsx';
import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Button, Buttons, fieldClass, Hint, Label, State } from '../../components/Controls.tsx';
import { Card, Row } from '../../components/Row.tsx';
import { MonthCal, MonthNav } from '../../components/MonthCal.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { niceDay, monthOf } from '../../lib/dates.ts';
import { useRun } from '../resident/useRun.ts';
import {
  fullName,
  houseRefusal,
  personOf,
  useHouse,
  type Chore,
  type House,
  type Person,
} from '../duties/data.ts';

/* Chores (prototype `Chores`; 003 §3): one standing chore per resident for the term, no
   schedule, set by housekeeping. She sees it on Today. */

const must = (q: { error: unknown }) => {
  if (q.error) throw q.error;
};

const current = (h: House, personId: string) =>
  h.chores.find((c) => c.person_id === personId && c.starts_on <= h.today && h.today <= c.ends_on);

export function Chores({ client }: { client: SupabaseClient }) {
  const { data: h, failed, reload } = useHouse(client, { days: 1 });
  const { run, busy } = useRun(reload, houseRefusal);
  const sheet = useSheet<Person>();
  if (!h) return failed ? <LoadFailed reload={reload} /> : null;
  const residents = h.accounts
    .filter((a) => a.kind === 'resident' && a.person_id)
    .map((a) => personOf(h, a.person_id))
    .filter((p): p is Person => !!p?.active)
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  return (
    <div className="mt-gin">
      <Card>
        {residents.map((p) => {
          const c = current(h, p.id);
          return (
            <Row
              key={p.id}
              title={fullName(p)}
              subtitle={c ? `Hers until ${niceDay(c.ends_on)}` : 'Nothing to keep yet'}
              action={
                <State>
                  <span className="truncate">{c ? c.title : 'No chore'}</span>
                </State>
              }
              onClick={() => sheet.show(p)}
            />
          );
        })}
      </Card>
      <Sheet open={sheet.open} title={sheet.subject ? fullName(sheet.subject) : ''} onClose={sheet.close}>
        {sheet.subject && (
          <ChoreEditor
            key={sheet.subject.id}
            h={h}
            person={sheet.subject}
            chore={current(h, sheet.subject.id)}
            busy={busy}
            onSave={(title, until) => {
              const p = sheet.subject!;
              const c = current(h, p.id);
              void run(async () => {
                if (c) must(await client.from('chores').update({ title, ends_on: until }).eq('id', c.id));
                else
                  must(
                    await client
                      .from('chores')
                      .insert({ person_id: p.id, title, starts_on: h.today, ends_on: until }),
                  );
              }, 'Saved. She sees it on Today.').then((ok) => ok && sheet.close());
            }}
            onRemove={(c) =>
              void run(
                async () => must(await client.from('chores').delete().eq('id', c.id)),
                'Chore removed.',
              ).then((ok) => ok && sheet.close())
            }
          />
        )}
      </Sheet>
    </div>
  );
}

function ChoreEditor({
  h,
  person,
  chore,
  busy,
  onSave,
  onRemove,
}: {
  h: House;
  person: Person;
  chore: Chore | undefined;
  busy: boolean;
  onSave: (title: string, until: string) => void;
  onRemove: (c: Chore) => void;
}) {
  const [title, setTitle] = useState(chore?.title ?? '');
  const [until, setUntil] = useState<string | null>(chore?.ends_on ?? null);
  const [month, setMonth] = useState(monthOf(until ?? h.today));
  return (
    <>
      <Label htmlFor="chore-title">Chore</Label>
      <input
        id="chore-title"
        className={fieldClass}
        value={title}
        maxLength={80}
        placeholder="Tidy the common room"
        onChange={(e) => setTitle(e.target.value)}
      />
      <Label>Until</Label>
      <div className="mt-[6px]">
        <MonthNav month={month} onMonth={setMonth} min={monthOf(h.today)} />
        <MonthCal
          month={month}
          today={h.today}
          state={(d) => (d === until ? 'end' : 'none')}
          disabled={(d) => d < h.today}
          onPick={setUntil}
        />
      </div>
      <Hint>
        {until
          ? `${person.full_name.split(' ')[0]} keeps it until ${niceDay(until)}.`
          : 'Pick the last day, usually the end of term.'}
      </Hint>
      <Buttons className="mt-4">
        <Button disabled={!title.trim() || !until || busy} onClick={() => onSave(title.trim(), until!)}>
          Save
        </Button>
        {chore && (
          <Button kind="quiet" disabled={busy} onClick={() => onRemove(chore)}>
            Remove
          </Button>
        )}
      </Buttons>
    </>
  );
}
