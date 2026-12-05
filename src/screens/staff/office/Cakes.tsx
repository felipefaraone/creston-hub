import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Button, Hint } from '../../../components/Controls.tsx';
import { Card, Row } from '../../../components/Row.tsx';
import { Group } from '../../../components/Group.tsx';
import { Select } from '../../../components/Select.tsx';
import { addDays, type Day } from '../../../lib/meals.ts';
import { nextBirthday, type Person } from '../../house/houseData.ts';
import { must, type StaffData } from './data.ts';

/* Birthdays and their cakes for the office, ported from prototype v4.2 `StaffEvents`: first the
   birthdays with nobody on the cake ("this is the one that gets missed", F-cake, principle 2: one
   named person per cake), then every birthday coming up with who has it. A cake is a published
   duty of type cake about the birthday girl (migration 19); whoever is put on it is told. */

type Run = (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
type Cake = { id: string; person_id: string; about_person_id: string | null; on_date: Day };

const AHEAD = 120;
const ddmm = (d: Day) => `${d.slice(8)}/${d.slice(5, 7)}`;

async function fetchCakes(
  client: SupabaseClient,
  today: Day,
): Promise<{ type: string | null; cakes: Cake[] }> {
  const t = await client.from('duty_types').select('id').eq('key', 'cake').maybeSingle();
  if (t.error) throw t.error;
  const type = (t.data as { id: string } | null)?.id ?? null;
  if (!type) return { type, cakes: [] };
  const q = await client
    .from('assignments')
    .select('id, person_id, about_person_id, on_date')
    .eq('duty_type_id', type)
    .gte('on_date', today);
  if (q.error) throw q.error;
  return { type, cakes: (q.data ?? []) as Cake[] };
}

export function Cakes({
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
  const [data, setData] = useState<{ type: string | null; cakes: Cake[] } | null>(null);
  const load = useCallback(
    () =>
      fetchCakes(client, s.today).then(
        (d) => setData(d),
        () => setData((d) => d),
      ),
    [client, s.today],
  );
  useEffect(() => {
    let live = true;
    fetchCakes(client, s.today).then(
      (d) => live && setData(d),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [client, s.today]);
  if (!data) return null;

  const residents = s.people.filter(
    (p) =>
      p.active &&
      (s.accounts.find((a) => a.person_id === p.id)?.kind ??
        s.invitations.find((i) => i.person_id === p.id && !i.accepted_at)?.kind) === 'resident',
  );
  const until = addDays(s.today, AHEAD);
  const birthdays = residents
    .map((p) => ({ p, on: nextBirthday(p, s.today) }))
    .filter((b): b is { p: Person; on: Day } => !!b.on && b.on <= until)
    .sort((a, b) => a.on.localeCompare(b.on));
  const cakeOf = (b: { p: Person; on: Day }) =>
    data.cakes.find((c) => c.about_person_id === b.p.id && c.on_date === b.on);
  const name = (id: string) => s.people.find((p) => p.id === id)?.full_name ?? 'Someone';
  const first = (id: string) => {
    const p = s.people.find((x) => x.id === id);
    return p?.nickname ?? p?.full_name.split(' ')[0] ?? 'She';
  };
  const noCake = birthdays.filter((b) => !cakeOf(b));

  return (
    <>
      {noCake.length > 0 && data.type && (
        <Group title="Birthdays with nobody on the cake">
          <Card>
            {noCake.map((b) => (
              <Row
                key={b.p.id}
                stripe="var(--color-red)"
                at={ddmm(b.on)}
                title={b.p.full_name}
                subtitle="Nobody has the cake. This is the one that gets missed."
                action={
                  <Select
                    shape="state"
                    label={`Cake for ${b.p.full_name}`}
                    disabled={busy}
                    value=""
                    placeholder="Put her on"
                    options={residents
                      .filter((q) => q.id !== b.p.id)
                      .sort((x, y) => x.full_name.localeCompare(y.full_name))
                      .map((q) => ({ value: q.id, label: q.full_name }))}
                    onChange={(who) =>
                      void run(
                        async () =>
                          must(
                            await client.from('assignments').insert({
                              duty_type_id: data.type,
                              person_id: who,
                              about_person_id: b.p.id,
                              on_date: b.on,
                              published_at: new Date().toISOString(),
                            }),
                          ),
                        `${first(who)} is on it and has been told.`,
                      ).then(load)
                    }
                  />
                }
              />
            ))}
          </Card>
          <Hint>One name per birthday. Shared between everyone is how it has been missed before.</Hint>
        </Group>
      )}
      <Group title="Birthdays coming up">
        <Card>
          {birthdays.map((b) => {
            const c = cakeOf(b);
            return (
              <Row
                key={b.p.id}
                at={ddmm(b.on)}
                title={b.p.full_name}
                subtitle={c ? `${name(c.person_id)} is on the cake` : 'Nobody on the cake'}
                action={
                  c ? (
                    <Button
                      kind="quiet"
                      tiny
                      disabled={busy}
                      aria-label={`Take ${name(c.person_id)} off the cake for ${b.p.full_name}`}
                      onClick={() =>
                        void run(
                          async () => must(await client.from('assignments').delete().eq('id', c.id)),
                          'Taken off.',
                        ).then(load)
                      }
                    >
                      Take off
                    </Button>
                  ) : undefined
                }
              />
            );
          })}
          {birthdays.length === 0 && (
            <div className="px-[15px] py-[13px] text-t4 leading-[1.45] text-mute">
              No birthdays in the next four months. Add them on a resident's record.
            </div>
          )}
        </Card>
      </Group>
    </>
  );
}
