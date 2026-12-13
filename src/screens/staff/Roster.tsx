import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Button,
  Buttons,
  Empty,
  Hint,
  IconActions,
  IconButton,
  Label,
  Seg,
} from '../../components/Controls.tsx';
import { Select } from '../../components/Select.tsx';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Icon } from '../../components/Icon.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { Confirm } from '../../components/Confirm.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { clockWords, longDate, niceDay, shortDate, shortWeekday, weekFrom } from '../../lib/dates.ts';
import type { Day } from '../../lib/meals.ts';
import { navigate } from '../../shell/route.ts';
import { useRun } from '../resident/useRun.ts';
import {
  called,
  fullName,
  hhmm,
  houseRefusal,
  personOf,
  timeWords,
  typeOf,
  useHouse,
  type Duty,
  type DutyKey,
  type DutyType,
  type House,
} from '../duties/data.ts';
import { copyWeek, publish, putOn, takeOff } from './rosterActions.ts';

/* A week's roster (prototype `Rosters`, `CellEditor`; 003 §3). The office writes reception and
   the night phone; housekeeping writes kitchen shifts. Everything added is a draft until
   published; publishing tells each person on it once (migration 17). Taking a published duty off
   tells her at once. The automatic generator stays deferred (B4). */

/** Start times offered per duty, from the prototype [A] until Creston confirms. The night phone
    has no time: it runs from when the doors close until they open. */
const SLOTS: Record<string, string[]> = {
  reception: ['10:00', '11:00', '17:00', '18:00'],
  kitchen_shift: ['17:30', '19:30'],
  night_phone: [],
};
/** Reception is an hour (003 §3). Other shifts have no set length yet [A]. */
const LENGTH_MIN: Record<string, number> = { reception: 60 };

const th =
  'border-b border-rule px-[11px] py-[11px] text-left font-mono text-t6 font-medium tracking-[0.08em] whitespace-nowrap text-mute uppercase';
const td = 'border-b border-l border-line p-0 align-top text-t4 [tr:last-child_&]:border-b-0';

type Cell = { type: DutyType; day: Day };

export function WeekRoster({ client, keys }: { client: SupabaseClient; keys: DutyKey[] }) {
  const [week, setWeek] = useState(0);
  const { data: h, failed, reload } = useHouse(client, { week, days: 7 });
  const { run, busy } = useRun(reload, houseRefusal);
  const cell = useSheet<Cell>();
  const [asking, setAsking] = useState<'publish' | 'copy' | null>(null);
  const [picked, setPicked] = useState<Day | null>(null);

  if (!h) {
    return failed ? (
      <Buttons className="mt-5">
        <Button kind="quiet" tiny onClick={() => void reload()}>
          Try again
        </Button>
      </Buttons>
    ) : null;
  }

  const types = h.types.filter((t) => keys.includes(t.key));
  const days = weekFrom(h.from);
  // On a phone one day shows at a time: the one picked, else today, else the Monday.
  const day = picked && days.includes(picked) ? picked : days.includes(h.today) ? h.today : days[0]!;
  const onDay = (t: DutyType, d: Day) => mine.filter((x) => x.duty_type_id === t.id && x.on_date === d);
  const who = (x: Duty) =>
    [
      called(personOf(h, x.person_id)),
      x.starts_at ? clockWords(hhmm(x.starts_at)!) : null,
      x.published_at ? null : 'draft',
    ]
      .filter(Boolean)
      .join(', ');
  const mine = h.duties.filter((d) => types.some((t) => t.id === d.duty_type_id));
  const drafts = mine.filter((d) => !d.published_at);
  const covers = h.requests.filter(
    (r) =>
      r.kind === 'cover' &&
      (r.status === 'open' || r.status === 'offered') &&
      types.some((t) => t.confirmed_by === r.route_to),
  );

  return (
    <>
      <div className="mt-gin flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Earlier week"
          className="grid size-tap place-items-center rounded-box border border-rule bg-paper text-body"
          onClick={() => setWeek(week - 1)}
        >
          <Icon n="chevl" />
        </button>
        <span className="text-t3 font-semibold">Week of {longDate(h.from).replace(/^\w+ /, '')}</span>
        <button
          type="button"
          aria-label="Later week"
          className="grid size-tap place-items-center rounded-box border border-rule bg-paper text-body"
          onClick={() => setWeek(week + 1)}
        >
          <Icon n="chev" />
        </button>
      </div>

      {/* No sideways scrolling (Felipe, 13 Dec): the week grid shows only where it fits; anywhere
          narrower the roster is one day at a time, picked from a strip of the week. */}
      <div className="@container mt-gin">
        <div className="@min-[760px]:hidden">
          <div role="group" aria-label="Day" className="grid grid-cols-7 gap-1">
            {days.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={d === day}
                aria-label={niceDay(d)}
                className={`flex h-[52px] flex-col items-center justify-center rounded-box border text-t5 ${
                  d === day
                    ? 'border-green bg-green text-paper'
                    : 'border-rule bg-paper text-body hover:bg-wash'
                }`}
                onClick={() => setPicked(d)}
              >
                <span className="font-semibold">{shortWeekday(d).slice(0, 2)}</span>
                <span className={`font-mono ${d === h.today && d !== day ? 'text-green' : ''}`}>
                  {shortDate(d).split(' ')[0]}
                </span>
              </button>
            ))}
          </div>
          <div
            data-roster-day={day}
            className="mt-3 overflow-hidden rounded-card border border-rule bg-paper"
          >
            {types.map((t) => {
              const on = onDay(t, day);
              return (
                <Row
                  key={t.id}
                  title={t.name}
                  subtitle={on.length ? on.map(who).join(' · ') : 'Not filled'}
                  freeSubtitle
                  chevron
                  onClick={() => cell.show({ type: t, day })}
                />
              );
            })}
          </div>
        </div>
        <div className="overflow-hidden rounded-card border border-rule bg-paper @max-[760px]:hidden">
          <table aria-label="Roster" className="w-full table-fixed border-collapse">
            <thead>
              <tr>
                <th className={`${th} w-[120px]`}>Duty</th>
                {days.map((d) => (
                  <th key={d} className={`${th} ${d === h.today ? 'bg-green-soft' : ''}`}>
                    {shortWeekday(d)} <span className="text-faint">{shortDate(d).split(' ')[0]}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.id}>
                  <td className="border-b border-line px-[11px] py-3 align-top text-t4 font-semibold [tr:last-child_&]:border-b-0">
                    {t.name}
                  </td>
                  {days.map((day) => {
                    const on = mine.filter((d) => d.duty_type_id === t.id && d.on_date === day);
                    return (
                      <td key={day} className={`${td} ${day === h.today ? 'bg-green-soft' : ''}`}>
                        <button
                          type="button"
                          aria-label={`${t.name}, ${niceDay(day)}`}
                          className="block min-h-[56px] w-full border-0 bg-transparent px-[11px] py-3 text-left text-inherit hover:bg-wash"
                          onClick={() => cell.show({ type: t, day })}
                        >
                          {on.length === 0 ? (
                            <span className="text-faint">not filled</span>
                          ) : (
                            on.map((d) => (
                              <span key={d.id} className="mb-[6px] block last:mb-0">
                                <span className="block truncate font-semibold">
                                  {called(personOf(h, d.person_id))}
                                </span>
                                <span className="block font-mono text-t6 text-mute">
                                  {[
                                    d.starts_at ? clockWords(hhmm(d.starts_at)!) : null,
                                    d.published_at ? null : 'draft',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              </span>
                            ))
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Hint>
        {drafts.length === 0
          ? mine.length === 0
            ? 'Nothing on this week yet. Tap a day to put someone on.'
            : 'Everything this week is published.'
          : `${drafts.length} ${drafts.length === 1 ? 'duty is' : 'duties are'} not published yet. Nobody sees them until you publish.`}
      </Hint>
      <Buttons className="mt-[14px]">
        <Button disabled={drafts.length === 0 || busy} onClick={() => setAsking('publish')}>
          Publish this week
        </Button>
        <Button kind="quiet" disabled={mine.length === 0 || busy} onClick={() => setAsking('copy')}>
          Copy into next week
        </Button>
      </Buttons>

      <Group title="Cover">
        {covers.length === 0 ? (
          <Empty>
            No cover requests. When someone cannot do a duty it shows here, the house is asked, and you
            confirm whoever offers.
          </Empty>
        ) : (
          <Card>
            {covers.map((r) => {
              const duty = h.duties.find((d) => d.id === r.assignment_id);
              return (
                <Row
                  key={r.id}
                  title={r.subject.replace(/^Cover for /, '')}
                  free
                  subtitle={`${duty ? fullName(personOf(h, duty.person_id)).split(' ')[0] : 'She'} asked. ${
                    r.covered_by_person_id
                      ? `${fullName(personOf(h, r.covered_by_person_id)).split(' ')[0]} offered.`
                      : 'No offer yet.'
                  }`}
                  chevron
                  onClick={() => navigate('/requests')}
                />
              );
            })}
          </Card>
        )}
      </Group>

      <Sheet
        open={cell.open}
        title={cell.subject ? `${cell.subject.type.name} · ${niceDay(cell.subject.day)}` : ''}
        onClose={cell.close}
      >
        {cell.subject && (
          <CellEditor
            h={h}
            cell={cell.subject}
            busy={busy}
            onPut={(personId, start) =>
              void run(
                () =>
                  putOn(
                    client,
                    cell.subject!.type,
                    cell.subject!.day,
                    personId,
                    start,
                    LENGTH_MIN[cell.subject!.type.key],
                  ),
                `${called(personOf(h, personId))} is on. Publish to tell her.`,
              )
            }
            onTakeOff={(d) =>
              void run(
                () => takeOff(client, d),
                d.published_at
                  ? `${called(personOf(h, d.person_id))} is off it and has been told.`
                  : `${called(personOf(h, d.person_id))} is off it.`,
              )
            }
          />
        )}
      </Sheet>

      <Confirm
        open={asking === 'publish'}
        title="Publish this week?"
        label="Publish it"
        busy={busy}
        onClose={() => setAsking(null)}
        onYes={() => {
          setAsking(null);
          void run(() => publish(client, drafts), 'Published. Everyone on it has been told.');
        }}
      >
        Everyone on the roster is told once, and their duties show on their Today.
      </Confirm>
      <Confirm
        open={asking === 'copy'}
        title="Copy into next week?"
        label="Copy it"
        busy={busy}
        onClose={() => setAsking(null)}
        onYes={() => {
          setAsking(null);
          void run(() => copyWeek(client, mine), 'Copied. Change what you need, then publish it.').then(
            (ok) => ok && setWeek(week + 1),
          );
        }}
      >
        The same people, a week later, as drafts. Anything already there stays. Nobody is told until you
        publish.
      </Confirm>
    </>
  );
}

function CellEditor({
  h,
  cell,
  busy,
  onPut,
  onTakeOff,
}: {
  h: House;
  cell: Cell;
  busy: boolean;
  onPut: (personId: string, start: string | null) => void;
  onTakeOff: (d: Duty) => void;
}) {
  const slots = SLOTS[cell.type.key] ?? [];
  const [who, setWho] = useState<string | null>(null);
  const [start, setStart] = useState<string | null>(slots[0] ?? null);
  const [dropping, setDropping] = useState<Duty | null>(null);
  const on = h.duties.filter((d) => d.duty_type_id === cell.type.id && d.on_date === cell.day);
  const residents = h.accounts
    .filter((a) => a.kind === 'resident' && a.person_id)
    .map((a) => personOf(h, a.person_id))
    .filter((p) => p?.active)
    .sort((a, b) => a!.full_name.localeCompare(b!.full_name));

  return (
    <>
      <p className="m-0 font-mono text-t5 text-mute">{longDate(cell.day)}</p>
      <div className="mt-3">
        <Card>
          {on.length === 0 ? (
            <Row title="Nobody on it yet" />
          ) : (
            on.map((d) => (
              <Row
                key={d.id}
                title={fullName(personOf(h, d.person_id))}
                subtitle={[timeWords(d), d.published_at ? 'published' : 'draft'].filter(Boolean).join(' · ')}
                action={
                  <IconActions>
                    <IconButton
                      icon="trash"
                      danger
                      label={`Take ${fullName(personOf(h, d.person_id))} off`}
                      disabled={busy}
                      onClick={() => (d.published_at ? setDropping(d) : onTakeOff(d))}
                    />
                  </IconActions>
                }
              />
            ))
          )}
        </Card>
      </div>

      {dropping && (
        <div className="mt-3 rounded-box border border-rule bg-wash px-[13px] py-[11px] text-t4 leading-[1.5]">
          {fullName(personOf(h, dropping.person_id))} is told straight away that{' '}
          {typeOf(h, dropping)?.name.toLowerCase()} on {niceDay(dropping.on_date)} is no longer hers.
          <Buttons className="mt-3">
            <Button
              tiny
              disabled={busy}
              onClick={() => {
                onTakeOff(dropping);
                setDropping(null);
              }}
            >
              Take her off
            </Button>
            <Button tiny kind="quiet" onClick={() => setDropping(null)}>
              Keep her on
            </Button>
          </Buttons>
        </div>
      )}

      {/* A dropdown, not a chip per resident: the house is twenty five (13 Dec). */}
      <Label>Put someone on</Label>
      <div className="mt-[6px]">
        <Select
          label="Put someone on"
          value={who ?? ''}
          placeholder="Choose a resident"
          options={residents.map((p) => ({
            value: p!.id,
            label: fullName(p),
            disabled: on.some((d) => d.person_id === p!.id),
          }))}
          onChange={(v) => setWho(v || null)}
        />
      </div>
      {slots.length > 0 && (
        <>
          <Label>Starts</Label>
          <div className="mt-[6px]">
            <Seg
              label="Start time"
              value={start ?? slots[0]!}
              onChange={setStart}
              options={slots.map((t) => ({ value: t, label: clockWords(t) }))}
            />
          </div>
        </>
      )}
      <Buttons className="mt-4">
        <Button
          disabled={!who || busy}
          onClick={() => {
            onPut(who!, slots.length ? start : null);
            setWho(null);
          }}
        >
          Put her on
        </Button>
      </Buttons>
      <Hint>A new duty is a draft until you publish the week.</Hint>
    </>
  );
}
