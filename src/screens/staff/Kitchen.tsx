import { niceDay } from '../../lib/dates.ts';
import { Loading } from '../../components/Loading.tsx';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from '../registry.ts';
import {
  Button,
  Buttons,
  fieldClass,
  Hint,
  IconActions,
  IconButton,
  Label,
  Seg,
  Title,
} from '../../components/Controls.tsx';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Icon } from '../../components/Icon.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { WeekdayHead } from '../../components/MonthCal.tsx';
import { addMonths, longDate, MONTHS, monthCells, monthOf } from '../../lib/dates.ts';
import { dayIn, type Day } from '../../lib/meals.ts';
import { useRun } from '../resident/useRun.ts';
import { nextBirthday, type Person } from '../house/houseData.ts';
import { DIETS, must, staffRefusal } from './office/data.ts';

/* The kitchen calendar for the cook and housekeeping (prototype `KCal`): feast days, birthdays and
   kitchen shifts on a month. Housekeeping keeps the feast days. Housekeeping's Residents tab
   (prototype `RoomCheck`): who lives where, dietary codes, and the move in and move out checklists,
   which only housekeeping sees (003 §5). */

type Feast = { id: string; on_date: Day; name: string };
type Shift = { id: string; person_id: string; on_date: Day; starts_at: string | null; duty_type_id: string };
type Cal = {
  today: Day;
  zone: string;
  feasts: Feast[];
  people: Person[];
  shifts: Shift[];
  kitchenType: string | null;
};

async function loadCal(client: SupabaseClient): Promise<Cal> {
  const tzq = await client.from('settings').select('value').eq('key', 'college.timezone').maybeSingle();
  const zone = typeof tzq.data?.value === 'string' ? (tzq.data.value as string) : 'Australia/Sydney';
  const today = dayIn(new Date(), zone);
  const [feasts, people, types, shifts] = await Promise.all([
    client.from('feasts').select('id, on_date, name').order('on_date'),
    client
      .from('people')
      .select('id, full_name, nickname, active, corridor_id, birthday_day, birthday_month'),
    client.from('duty_types').select('id, key'),
    client
      .from('assignments')
      .select('id, person_id, on_date, starts_at, duty_type_id')
      .gte('on_date', `${today.slice(0, 7)}-01`),
  ]);
  for (const q of [feasts, people, types, shifts]) if (q.error) throw q.error;
  const kitchenType =
    (types.data as { id: string; key: string }[]).find((t) => t.key === 'kitchen_shift')?.id ?? null;
  return {
    today,
    zone,
    feasts: feasts.data as Feast[],
    people: people.data as Person[],
    shifts: (shifts.data as Shift[]).filter((s) => s.duty_type_id === kitchenType),
    kitchenType,
  };
}

function useLoad<T>(client: SupabaseClient, load: (c: SupabaseClient) => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    try {
      setData(await load(client));
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }, [client, load]);
  useEffect(() => {
    let live = true;
    load(client).then(
      (d) => {
        if (!live) return;
        setData(d);
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [client, load]);
  return { data, failed, reload };
}

export function KitchenCalendar({ client, me }: ScreenProps) {
  const { data: c, failed, reload } = useLoad(client, loadCal);
  const { run, busy } = useRun(reload, staffRefusal);
  const [month, setMonth] = useState<string | null>(null);
  const [sel, setSel] = useState<Day | null>(null);
  const adding = useSheet<Day>();
  if (!c) return <Loading eyebrow="Calendar" title="The kitchen's month." failed={failed} reload={reload} />;
  const shown = month ?? monthOf(c.today);
  const day = sel ?? c.today;
  const keeper = me.kind === 'housekeeping';
  const birthdays = (d: Day) =>
    c.people.filter((p) => p.active && p.birthday_day && nextBirthday(p, d) === d);
  const name = (id: string) => c.people.find((p) => p.id === id)?.full_name ?? 'Someone';
  return (
    <>
      <Title
        eyebrow="Calendar"
        title="The kitchen's month."
        lede="Feast days, birthdays and who helps with dinner."
      />
      <div className="mt-gin flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Earlier month"
          className="grid size-tap place-items-center rounded-box border border-rule bg-paper"
          onClick={() => setMonth(addMonths(shown, -1))}
        >
          <Icon n="chevl" />
        </button>
        <span className="text-t3 font-semibold">
          {MONTHS[Number(shown.slice(5, 7)) - 1]} {shown.slice(0, 4)}
        </span>
        <button
          type="button"
          aria-label="Later month"
          className="grid size-tap place-items-center rounded-box border border-rule bg-paper"
          onClick={() => setMonth(addMonths(shown, 1))}
        >
          <Icon n="chev" />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-7 gap-[3px] rounded-card border border-rule bg-paper p-3">
        <WeekdayHead />
        {monthCells(shown).map((d, i) => {
          if (!d) return <div key={`x${i}`} className="h-[46px]" />;
          const f = c.feasts.some((x) => x.on_date === d);
          const b = birthdays(d).length > 0;
          return (
            <button
              key={d}
              type="button"
              data-day={d}
              aria-label={longDate(d)}
              aria-pressed={d === day}
              onClick={() => setSel(d)}
              className={`flex h-[46px] flex-col items-center justify-center gap-[3px] rounded-chip font-mono text-t4 ${d === day ? 'bg-ink text-on-ink' : d === c.today ? 'bg-green-soft text-green' : 'text-body hover:bg-wash'}`}
            >
              {Number(d.slice(8, 10))}
              <span className="flex h-[5px] gap-[2px]">
                {f && <i className="size-[5px] rounded-full bg-green" />}
                {b && <i className="size-[5px] rounded-full bg-cake" />}
              </span>
            </button>
          );
        })}
      </div>
      <Group
        title={longDate(day)}
        action={keeper ? 'Add a feast day' : undefined}
        onAction={() => adding.show(day)}
      >
        <Card>
          {c.feasts
            .filter((f) => f.on_date === day)
            .map((f) => (
              <Row
                key={f.id}
                title={f.name}
                subtitle="Feast day"
                action={
                  keeper ? (
                    <IconActions>
                      <IconButton
                        icon="trash"
                        danger
                        label={`Remove ${f.name}`}
                        disabled={busy}
                        onClick={() =>
                          void run(
                            async () => must(await client.from('feasts').delete().eq('id', f.id)),
                            'Removed.',
                          )
                        }
                      />
                    </IconActions>
                  ) : undefined
                }
              />
            ))}
          {birthdays(day).map((p) => (
            <Row key={p.id} title={`${p.full_name}'s birthday`} subtitle="Cake" />
          ))}
          {c.shifts
            .filter((s) => s.on_date === day)
            .map((s) => (
              <Row
                key={s.id}
                at={s.starts_at?.slice(0, 5)}
                title={name(s.person_id)}
                subtitle="Helping with dinner"
              />
            ))}
          {c.feasts.every((f) => f.on_date !== day) &&
            birthdays(day).length === 0 &&
            c.shifts.every((s) => s.on_date !== day) && <Row title="Nothing on" />}
        </Card>
      </Group>
      <Sheet open={adding.open} title="Add a feast day" onClose={adding.close}>
        {adding.subject && (
          <FeastForm client={client} day={adding.subject} run={run} busy={busy} onDone={adding.close} />
        )}
      </Sheet>
    </>
  );
}

function FeastForm({
  client,
  day,
  run,
  busy,
  onDone,
}: {
  client: SupabaseClient;
  day: Day;
  run: (w: () => Promise<unknown>, d?: string) => Promise<boolean>;
  busy: boolean;
  onDone: () => void;
}) {
  const [name, setName] = useState('');
  return (
    <>
      <p className="m-0 font-mono text-t5 text-mute">{longDate(day)}</p>
      <Label htmlFor="feast-name">Name</Label>
      <input
        id="feast-name"
        className={fieldClass}
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Ash Wednesday. No meat."
      />
      <Buttons className="mt-4">
        <Button
          disabled={!name.trim() || busy}
          onClick={() =>
            void run(
              async () => must(await client.from('feasts').insert({ on_date: day, name: name.trim() })),
              'Added. The cook sees it.',
            ).then((ok) => ok && onDone())
          }
        >
          Add
        </Button>
      </Buttons>
    </>
  );
}

// ---- housekeeping residents ----------------------------------------------------------------

/* The prototype's nineteen items, grouped by where she stands to check them (12 Dec): a
   checklist reads faster as short lists by area than as one cloud of chips. The words are what is
   stored, so they do not change. */
const ROOM_AREAS: [string, string[]][] = [
  ['Room', ['Keys', 'Door', 'Walls', 'Carpet', 'Blinds', 'Heater', 'Box fan', 'Desk', 'Cupboards']],
  ['On the walls', ['Decorations: print, icon, crucifix']],
  ['Bed', ['Pillow', 'Mattress skirting', 'Doona', 'Sheets', 'Blanket', 'Bed lamp']],
  ['Bathroom', ['Towels', 'Towel rack', 'Shower and sink']],
];
const ROOM_ITEMS = ROOM_AREAS.flatMap(([, items]) => items);

type Check = {
  id: string;
  person_id: string;
  kind: 'move_in' | 'move_out';
  checked_on: Day;
  items: string[];
};
type Res = {
  today: Day;
  people: Person[];
  rooms: Record<string, string | null>;
  diets: { person_id: string; diet: string }[];
  checks: Check[];
  residentIds: Set<string>;
};

async function loadResidents(client: SupabaseClient): Promise<Res> {
  const [people, accounts, details, diets, checks, tz] = await Promise.all([
    client
      .from('people')
      .select('id, full_name, nickname, active, corridor_id, birthday_day, birthday_month')
      .eq('active', true)
      .order('full_name'),
    client.rpc('kitchen_residents'),
    client.from('person_details').select('person_id, room'),
    client.from('person_diets').select('person_id, diet'),
    client
      .from('room_checks')
      .select('id, person_id, kind, checked_on, items')
      .order('checked_on', { ascending: false }),
    client.from('settings').select('value').eq('key', 'college.timezone').maybeSingle(),
  ]);
  for (const q of [people, accounts, details, diets, checks]) if (q.error) throw q.error;
  const zone = typeof tz.data?.value === 'string' ? (tz.data.value as string) : 'Australia/Sydney';
  return {
    today: dayIn(new Date(), zone),
    people: people.data as Person[],
    residentIds: new Set((accounts.data as { id: string }[]).map((r) => r.id)),
    rooms: Object.fromEntries(
      (details.data as { person_id: string; room: string | null }[]).map((d) => [d.person_id, d.room]),
    ),
    diets: diets.data as { person_id: string; diet: string }[],
    checks: checks.data as Check[],
  };
}

export function KeeperResidents({ client }: ScreenProps) {
  const { data: r, failed, reload } = useLoad(client, loadResidents);
  const { run, busy } = useRun(reload, staffRefusal);
  const sheet = useSheet<Person>();
  if (!r) return <Loading eyebrow="Residents" title="Who lives where." failed={failed} reload={reload} />;
  const list = r.people.filter((p) => r.residentIds.has(p.id));
  const dietWord = (id: string) =>
    r.diets
      .filter((d) => d.person_id === id)
      .map((d) => DIETS.find(([k]) => k === d.diet)?.[1])
      .join(', ');
  return (
    <>
      <Title
        eyebrow="Residents"
        title="Who lives where."
        lede="Rooms, dietary codes, and the move in and move out checks."
      />
      <div className="mt-gin">
        <Card>
          {list.map((p) => (
            <Row
              key={p.id}
              title={p.full_name}
              subtitle={[r.rooms[p.id] ? `Room ${r.rooms[p.id]}` : 'No room yet', dietWord(p.id)]
                .filter(Boolean)
                .join(' · ')}
              chevron
              onClick={() => sheet.show(p)}
            />
          ))}
        </Card>
      </div>
      <Sheet open={sheet.open} title={sheet.subject?.full_name ?? ''} onClose={sheet.close}>
        {sheet.subject && (
          <RoomCheck key={sheet.subject.id} client={client} r={r} p={sheet.subject} run={run} busy={busy} />
        )}
      </Sheet>
    </>
  );
}

function RoomCheck({
  client,
  r,
  p,
  run,
  busy,
}: {
  client: SupabaseClient;
  r: Res;
  p: Person;
  run: (w: () => Promise<unknown>, d?: string) => Promise<boolean>;
  busy: boolean;
}) {
  const [side, setSide] = useState<'move_in' | 'move_out'>('move_in');
  const check = r.checks.find((c) => c.person_id === p.id && c.kind === side);
  const ticked = new Set(check?.items ?? []);
  const save = (items: string[]) =>
    void run(async () =>
      must(
        check
          ? await client.from('room_checks').update({ items }).eq('id', check.id)
          : await client
              .from('room_checks')
              .insert({ person_id: p.id, kind: side, checked_on: r.today, items }),
      ),
    );
  return (
    <>
      <Seg
        label="Check"
        value={side}
        onChange={setSide}
        options={[
          { value: 'move_in', label: 'Moving in' },
          { value: 'move_out', label: 'Moving out' },
        ]}
      />
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-t4 font-semibold text-body">
          {ticked.size} of {ROOM_ITEMS.length} checked
        </span>
        <button
          type="button"
          className="border-0 bg-transparent p-0 text-t4 font-semibold text-green disabled:text-faint"
          disabled={busy || ticked.size === ROOM_ITEMS.length}
          onClick={() => save(ROOM_ITEMS)}
        >
          All fine
        </button>
      </div>
      <div className="mt-2 h-[6px] overflow-hidden rounded-full bg-line" aria-hidden>
        <div
          className="h-full rounded-full bg-green transition-[width] duration-200"
          style={{ width: `${(ticked.size / ROOM_ITEMS.length) * 100}%` }}
        />
      </div>
      <div role="group" aria-label="Items">
        {ROOM_AREAS.map(([area, items]) => (
          <div key={area}>
            <p className="mt-4 mb-[6px] font-mono text-t6 tracking-[0.12em] text-mute uppercase">{area}</p>
            <div className="overflow-hidden rounded-card border border-rule bg-paper">
              {items.map((item) => {
                const on = ticked.has(item);
                return (
                  <button
                    key={item}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    disabled={busy}
                    onClick={() => save(on ? [...ticked].filter((x) => x !== item) : [...ticked, item])}
                    className="flex min-h-[48px] w-full items-center gap-3 border-0 border-b border-line bg-transparent px-[15px] text-left last:border-b-0 hover:bg-wash"
                  >
                    <span
                      aria-hidden
                      className={`grid size-[22px] flex-none place-items-center rounded-[6px] border-[1.5px] ${
                        on ? 'border-green bg-green text-on-ink' : 'border-faint bg-paper'
                      }`}
                    >
                      {on && <Icon n="check" size={14} />}
                    </span>
                    <span className={`truncate text-t4 ${on ? 'text-mute line-through' : 'text-body'}`}>
                      {item}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {/* Always there, so ticking the first item adds nothing to the window. */}
      <Hint>{check ? `Started ${niceDay(check.checked_on)}. Saved as you go.` : 'Saved as you go.'}</Hint>
      <Hint>Only housekeeping sees these.</Hint>
    </>
  );
}
