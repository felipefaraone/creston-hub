import { addDays, dayOf, mondayOf } from '../../lib/meals.ts';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from '../registry.ts';
import type { Me } from '../../auth/me.ts';
import { Button, Buttons, Empty, fieldClass, Hint, Label, Seg, Title } from '../../components/Controls.tsx';
import { Icon } from '../../components/Icon.tsx';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { longDate, niceDay } from '../../lib/dates.ts';
import { linkedPart, navigate } from '../../shell/route.ts';
import { useRun } from '../resident/useRun.ts';
import { useNow } from '../resident/mealsData.ts';
import { ask } from '../duties/actions.ts';
import {
  cakeFor,
  called,
  holders,
  houseRefusal,
  nextBirthday,
  personOf,
  rolesOf,
  useHouseData,
  type Guide,
  type HouseData,
  type Person,
} from './houseData.ts';
import { Laundry } from './Laundry.tsx';
import { GuideBody } from './GuideBody.tsx';
import { Face } from '../../components/Face.tsx';

/* Resident House (prototype `House`): People, Who to ask, Guides, House care, Laundry, Birthdays.
   Who to ask (H11) shows names and roles and lets her message staff in the app; no staff mobile is
   shown in v1 (doc 05 §3, decision H12). Misconduct and gendered violence go to the UNSW portal,
   and nothing about it is stored or counted here (hard boundary 1). */

type View = 'people' | 'ask' | 'guides' | 'care' | 'laundry' | 'birthdays';

const HEADS: Record<View, string> = {
  people: 'Who everyone is.',
  ask: 'Who to ask for what.',
  guides: 'How things work here.',
  care: 'Your part in keeping the house.',
  laundry: 'Book a machine.',
  birthdays: 'Birthdays.',
};

const UNSW_PORTAL = 'https://unsw.caseiq.app/portal';

const CORRIDOR: Record<string, string> = {
  yellow: 'var(--color-yellow)',
  red: 'var(--color-red)',
  blue: 'var(--color-blue)',
};

export function House({ client, me }: ScreenProps) {
  const { data: h, failed, reload } = useHouseData(client, me.personId);
  const { run, busy } = useRun(reload, houseRefusal);
  const now = useNow();
  // /house/laundry and the like open that segment (Diary, Booked by you).
  const [link] = useState(linkedPart);
  const [view, setView] = useState<View>(
    (['people', 'ask', 'guides', 'care', 'laundry', 'birthdays'] as View[]).find((v) => v === link) ??
      'people',
  );
  useEffect(() => {
    if (link) navigate('/house', { replace: true });
  }, [link]);
  const contact = useSheet<Person>();
  const guide = useSheet<Guide>();

  if (!h) {
    return (
      <>
        <Title eyebrow="The house" title={failed ? 'Cannot connect' : 'The house.'} />
        {failed && (
          <Buttons className="mt-5">
            <Button kind="quiet" tiny onClick={() => void reload()}>
              Try again
            </Button>
          </Buttons>
        )}
      </>
    );
  }

  return (
    <>
      <Title eyebrow="The house" title={HEADS[view]} />
      <div className="mt-gin">
        <Seg
          label="House"
          value={view}
          onChange={setView}
          options={[
            { value: 'people', label: 'People' },
            { value: 'ask', label: 'Who to ask' },
            { value: 'guides', label: 'Guides' },
            { value: 'care', label: 'House care' },
            { value: 'laundry', label: 'Laundry' },
            { value: 'birthdays', label: 'Birthdays' },
          ]}
        />
      </div>

      {view === 'people' && <People h={h} me={me} onContact={contact.show} />}
      {view === 'ask' && <WhoToAsk h={h} me={me} onContact={contact.show} />}
      {view === 'guides' && (
        <Guides h={h} me={me} client={client} run={run} busy={busy} onOpen={guide.show} />
      )}
      {view === 'care' && <Care h={h} me={me} />}
      {view === 'laundry' && me.personId && (
        <Laundry client={client} h={h} personId={me.personId} now={now} busy={busy} run={run} />
      )}
      {view === 'birthdays' && <Birthdays h={h} me={me} client={client} run={run} busy={busy} />}

      <Sheet
        open={contact.open}
        title={contact.subject ? contact.subject.full_name : ''}
        onClose={contact.close}
      >
        {contact.subject && (
          <Contact
            key={contact.subject.id}
            h={h}
            me={me}
            person={contact.subject}
            client={client}
            run={run}
            busy={busy}
            onDone={contact.close}
          />
        )}
      </Sheet>
      <Sheet open={guide.open} title={guide.subject?.title ?? ''} onClose={guide.close}>
        {guide.subject && <GuideBody g={guide.subject} today={h.today} zone={h.zone} />}
      </Sheet>
    </>
  );
}

const staffKind = (h: HouseData, personId: string) => h.accounts.find((a) => a.person_id === personId)?.kind;

function roleLine(h: HouseData, p: Person): string {
  const labels = rolesOf(h, p.id).map((r) => r.label);
  const kind = staffKind(h, p.id);
  if (labels.length === 0 && kind === 'housekeeping') labels.push('Housekeeping');
  if (labels.length === 0 && kind === 'cook') labels.push('Cook');
  if (labels.length === 0 && kind === 'admin') labels.push('Office');
  return labels.join(' · ');
}

function People({ h, me, onContact }: { h: HouseData; me: Me; onContact: (p: Person) => void }) {
  const mine = personOf(h, me.personId);
  const corridor = h.corridors.find((c) => c.id === mine?.corridor_id);
  const tutors = holders(h, 'tutor');
  const myTutor = tutors.find((t) => t.corridor_id && t.corridor_id === mine?.corridor_id);
  const staff = h.people
    .filter((p) => p.active && ['admin', 'housekeeping', 'cook'].includes(staffKind(h, p.id) ?? ''))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  return (
    <>
      <Group title="Yours">
        <Card>
          <Row
            stripe={corridor ? CORRIDOR[corridor.colour] : undefined}
            lead={myTutor ? <Face name={myTutor.full_name} path={myTutor.photo_path} /> : undefined}
            title={myTutor ? myTutor.full_name : 'No resident tutor assigned'}
            subtitle="Your resident tutor and fire warden. Find her on your corridor."
            chevron={!!myTutor}
            onClick={myTutor ? () => onContact(myTutor) : undefined}
          />
          {corridor && <Row title={corridor.name} subtitle="Your corridor." />}
        </Card>
      </Group>
      <Group title="Staff">
        {staff.length === 0 ? (
          <Empty>The office has not added staff yet.</Empty>
        ) : (
          <Card>
            {staff.map((p) => (
              <Row
                key={p.id}
                lead={<Face name={p.full_name} path={p.photo_path} />}
                title={p.full_name}
                subtitle={roleLine(h, p)}
                chevron
                onClick={() => onContact(p)}
              />
            ))}
          </Card>
        )}
      </Group>
      <Group title="Resident tutors">
        <Card>
          {h.corridors.map((c) => {
            const t = tutors.find((x) => x.corridor_id === c.id);
            return (
              <Row
                key={c.id}
                stripe={CORRIDOR[c.colour]}
                lead={
                  t ? <Face name={t.full_name} path={t.photo_path} colour={CORRIDOR[c.colour]} /> : undefined
                }
                title={t ? t.full_name : 'Not assigned'}
                subtitle={c.name}
                chevron={!!t}
                onClick={t ? () => onContact(t) : undefined}
              />
            );
          })}
        </Card>
      </Group>
    </>
  );
}

function WhoToAsk({ h, me, onContact }: { h: HouseData; me: Me; onContact: (p: Person) => void }) {
  const night =
    typeof h.settings['night_phone.number'] === 'string' ? (h.settings['night_phone.number'] as string) : '';
  const dean = holders(h, 'dean')[0];
  const mine = personOf(h, me.personId);
  const tutor = holders(h, 'tutor').find((t) => t.corridor_id && t.corridor_id === mine?.corridor_id);
  const office = h.people.find(
    (p) => p.active && staffKind(h, p.id) === 'admin' && !rolesOf(h, p.id).some((r) => r.key === 'dean'),
  );
  const keeper = h.people.find((p) => p.active && staffKind(h, p.id) === 'housekeeping');
  const rows: [string, string, Person | undefined | 'events'][] = [
    ['A meal, a guest, something in the kitchen', 'Housekeeping', keeper],
    ['A duty, a swap, the roster', 'The office', office],
    ['Fees, your room, moving in or out', 'The office', office],
    ['The car, a formal matter, anything about the college', 'The dean', dean],
    ['An event, sport, the house fund', 'House Committee', 'events'],
    ['Study, your corridor, a fire drill', 'Your resident tutor', tutor],
  ];
  const state =
    'inline-flex min-h-tap-sm w-full items-center justify-center rounded-control border border-rule bg-paper px-[13px] text-t4 font-semibold text-body';
  return (
    <>
      <Group title="Day to day">
        <Card>
          <Row
            title="Something is broken"
            subtitle="Goes to housekeeping. You see every reply in Help."
            action={
              <button type="button" className={state} onClick={() => navigate('/help/broken')}>
                Report it
              </button>
            }
          />
          <Row
            title="Locked out after the doors close"
            subtitle="Ring the resident on night duty. Never reception, never another room."
            action={
              night ? (
                <a className={state} href={`tel:${night.replace(/\s/g, '')}`}>
                  Call
                </a>
              ) : undefined
            }
          />
          {/* Hard boundary 1: how she is never goes through the app. No message, no form, no
              record: the dean's name and where to find her, nothing to tap. */}
          <Row
            title="Anything about how you are"
            subtitle={
              dean
                ? `Talk to the dean, ${dean.full_name}, in person. Nothing about it goes through this app.`
                : 'Talk to the dean in person. Nothing about it goes through this app.'
            }
          />
          <Row
            title="An emergency"
            subtitle="Police, fire or ambulance. Call 000 straight away."
            action={
              <a className={state} href="tel:000">
                Call 000
              </a>
            }
          />
          <Row
            title="Sexual misconduct or gendered violence"
            subtitle="Goes to UNSW, not this app. Anonymous if you want. Nothing is recorded here."
            action={
              <a className={state} href={UNSW_PORTAL} target="_blank" rel="noopener noreferrer">
                UNSW portal
              </a>
            }
          />
        </Card>
      </Group>
      <Group title="Everything else">
        <Card>
          {rows.map(([t, who, p]) => (
            <Row
              key={t}
              title={t}
              subtitle={p && p !== 'events' ? `${who}, ${p.full_name}` : who}
              chevron={!!p}
              onClick={p === 'events' ? () => navigate('/diary') : p ? () => onContact(p) : undefined}
            />
          ))}
        </Card>
      </Group>
    </>
  );
}

function Contact({
  h,
  me,
  person,
  client,
  run,
  busy,
  onDone,
}: {
  h: HouseData;
  me: Me;
  person: Person;
  client: SupabaseClient;
  run: (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
  busy: boolean;
  onDone: () => void;
}) {
  const [text, setText] = useState('');
  const first = called(person);
  const kind = staffKind(h, person.id);
  // Messages in the app go to an inbox, never to a person: the office's (both admins read it) or
  // housekeeping's. Tutors and the cook have none, so the sheet says where to find them instead.
  const inbox = kind === 'housekeeping' ? 'housekeeping' : kind === 'admin' ? 'the office' : null;
  return (
    <>
      <p className="m-0 font-mono text-t5 text-mute">{roleLine(h, person) || 'Resident tutor'}</p>
      {!inbox ? (
        <p className="mt-3 mb-0 text-t4 leading-[1.5] text-body">
          {first} has no messages in the app. Find {kind === 'cook' ? 'her in the kitchen' : 'her in person'},
          or use Help for anything the office or housekeeping should know.
        </p>
      ) : (
        <>
          <Label htmlFor="to-staff">Your message, for {first}</Label>
          <textarea
            id="to-staff"
            className={fieldClass}
            rows={4}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Hint>
            It goes to {inbox}, marked for {first}, with your name on it. The reply comes back to you in Help.
            Anything about how you are: talk to the dean in person, not here.
          </Hint>
          <Buttons className="mt-4">
            <Button
              disabled={!text.trim() || busy}
              onClick={() =>
                void run(
                  () =>
                    ask(
                      client,
                      me.accountId,
                      'other',
                      `For ${person.full_name}`.slice(0, 120),
                      text,
                      null,
                      kind === 'housekeeping' ? 'housekeeping' : 'admin',
                    ),
                  `Sent to ${inbox}, for ${first}.`,
                ).then((ok) => ok && onDone())
              }
            >
              Send
            </Button>
          </Buttons>
        </>
      )}
    </>
  );
}

function Guides({
  h,
  me,
  client,
  run,
  busy,
  onOpen,
}: {
  h: HouseData;
  me: Me;
  client: SupabaseClient;
  run: (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
  busy: boolean;
  onOpen: (g: Guide) => void;
}) {
  const settling = h.guides.filter((g) => g.settling_task);
  const done = new Set(h.ticks.map((t) => t.guide_id));
  const left = settling.filter((g) => !done.has(g.id)).length;
  const others = h.guides.filter((g) => !g.settling_task);
  const fresh = (g: Guide) =>
    g.review_due_on < h.today
      ? 'Due for review, may be out of date'
      : `Updated ${niceDay(dayOf(g.updated_at, h.zone))}`;
  const [list, setList] = useState(false);
  const toggle = (g: Guide) =>
    void run(async () => {
      const q = done.has(g.id)
        ? await client.from('guide_ticks').delete().eq('guide_id', g.id).eq('person_id', me.personId!)
        : await client.from('guide_ticks').insert({ guide_id: g.id, person_id: me.personId });
      if (q.error) throw q.error;
    });
  const showSettling = settling.length > 0 && me.kind === 'resident';
  return (
    <>
      <Group title="How things work">
        {others.length === 0 && !showSettling ? (
          <Empty>No guides yet. The office adds them.</Empty>
        ) : (
          <Card>
            {showSettling && (
              <Row
                title="Settling in: your first two weeks"
                subtitle={left === 0 ? 'All done' : `${left} of ${settling.length} still to do`}
                meta={left > 0 ? `${left} left` : undefined}
                chevron
                onClick={() => setList(true)}
              />
            )}
            {others.map((g) => (
              <Row
                key={g.id}
                title={g.title}
                subtitle={[g.category, fresh(g)].filter(Boolean).join(' · ')}
                chevron
                onClick={() => onOpen(g)}
              />
            ))}
          </Card>
        )}
      </Group>
      {/* The settling in list (prototype `SettlingIn`): tick each one here; nothing on Today (003 §5). */}
      <Sheet open={list} title="Settling in: your first two weeks" onClose={() => setList(false)}>
        <p className="m-0 mb-3 text-t4 text-body">
          {left === 0
            ? 'All done. Welcome home.'
            : `${left} of ${settling.length} to go. Tick each one as you sort it.`}
        </p>
        {settling.map((g) => {
          const ticked = done.has(g.id);
          return (
            <div
              key={g.id}
              className="mt-[7px] flex min-h-[48px] w-full items-center gap-3 rounded-control border border-rule bg-paper px-[14px] py-2"
            >
              <button
                type="button"
                aria-pressed={ticked}
                aria-label={`${g.title}: ${ticked ? 'done' : 'not yet'}`}
                disabled={busy}
                className={`grid size-[26px] flex-none cursor-pointer place-items-center rounded-mark border-[1.5px] text-on-ink ${
                  ticked ? 'border-green bg-green' : 'border-rule bg-paper'
                }`}
                onClick={() => toggle(g)}
              >
                {ticked && <Icon n="check" size={14} />}
              </button>
              <span className="min-w-0 flex-1">
                <span
                  className={`block truncate text-t4 font-semibold tracking-[-0.012em] ${
                    ticked ? 'text-mute line-through' : ''
                  }`}
                >
                  {g.title}
                </span>
                <span className="mt-[3px] block truncate text-t4 leading-[1.45] text-mute">
                  {g.body_md.split('\n')[0] ?? ''}
                </span>
              </span>
              {!ticked && (
                <Button
                  kind="quiet"
                  tiny
                  onClick={() => {
                    setList(false);
                    onOpen(g);
                  }}
                >
                  Open
                </Button>
              )}
            </div>
          );
        })}
        <Hint>Updated by the office. Ask your resident tutor if anything here is unclear.</Hint>
      </Sheet>
    </>
  );
}

function Care({ h, me }: { h: HouseData; me: Me }) {
  const type = (key: string) => h.types.find((t) => t.key === key)?.id;
  const next = (key: string) =>
    h.assignments
      .filter(
        (a) =>
          a.duty_type_id === type(key) &&
          a.person_id === me.personId &&
          a.on_date >= h.today &&
          a.published_at,
      )
      .sort((a, b) => a.on_date.localeCompare(b.on_date))[0];
  const reception = next('reception');
  const kitchen = next('kitchen_shift');
  const chore = h.chores.find((c) => c.person_id === me.personId && c.starts_on <= h.today);
  const monday = mondayOf(h.today);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  // The week's rosters, for everyone to read (prototype, House care; doc 05 §4: rosters are open
  // to the house). Published duties only. The night phone is on Today, not here.
  const rosters: [string, string, string][] = [
    ['reception', 'Reception', 'An hour at the front desk, the same day and time every week.'],
    [
      'kitchen_shift',
      'Kitchen',
      'Help in the kitchen for dinner. Housekeeping writes this roster a month or two ahead.',
    ],
  ];
  return (
    <>
      {yours()}
      {rosters.map(([key, title, about]) => (
        <Group key={key} title={title}>
          <p className="m-0 mb-2 py-[2px] text-t4 text-mute">{about}</p>
          <Card>
            {week.map((d) => {
              const on = h.assignments
                .filter((x) => x.duty_type_id === type(key) && x.on_date === d && x.published_at)
                .sort((x, y) => (x.starts_at ?? '').localeCompare(y.starts_at ?? ''));
              return (
                <div
                  key={d}
                  className={`flex min-h-row items-start gap-[13px] border-b border-line px-[15px] py-[13px] last:border-b-0 ${
                    d === h.today ? 'bg-wash' : ''
                  }`}
                >
                  <span className="min-w-[62px] flex-none pt-px font-mono text-t4 font-semibold">
                    {niceDay(d).split(' ').slice(0, 2).join(' ')}
                  </span>
                  <span className="min-w-0 flex-1">
                    {on.length === 0 ? (
                      <span className="block text-t4 leading-[1.45] text-mute">Nobody on it</span>
                    ) : (
                      on.map((x) => (
                        <span key={x.id} className="block truncate text-t3 font-medium tracking-[-0.012em]">
                          {personOf(h, x.person_id)?.full_name ?? 'Someone'}
                          {x.starts_at && (
                            <span className="font-mono text-t5 text-mute"> {x.starts_at.slice(0, 5)}</span>
                          )}
                        </span>
                      ))
                    )}
                  </span>
                </div>
              );
            })}
          </Card>
        </Group>
      ))}
    </>
  );

  function yours() {
    return (
      <Group title="Yours">
        <Card>
          <Row
            title={
              reception
                ? `Reception, ${niceDay(reception.on_date)}${reception.starts_at ? ` at ${reception.starts_at.slice(0, 5)}` : ''}`
                : 'No reception slot yet'
            }
            subtitle={
              reception
                ? 'The same hour every week for the term.'
                : 'The office sets it at the start of term.'
            }
          />
          <Row
            title={chore ? chore.title : 'No chore yet'}
            subtitle="Your chore for the term. No set day, just keep it in order."
          />
          <Row
            title={
              kitchen
                ? `Kitchen, ${niceDay(kitchen.on_date)}${kitchen.starts_at ? ` at ${kitchen.starts_at.slice(0, 5)}` : ''}`
                : 'No kitchen shift coming up'
            }
            subtitle="Housekeeping writes the kitchen roster a month or two ahead."
          />
        </Card>
      </Group>
    );
  }
}

function Birthdays({
  h,
  me,
  client,
  run,
  busy,
}: {
  h: HouseData;
  me: Me;
  client: SupabaseClient;
  run: (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
  busy: boolean;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const residents = new Set(h.accounts.filter((a) => a.kind === 'resident').map((a) => a.person_id));
  const list = h.people
    .filter((p) => p.active && p.birthday_day && residents.has(p.id))
    .map((p) => ({ p, on: nextBirthday(p, h.today)! }))
    .sort((a, b) => a.on.localeCompare(b.on));
  return (
    <Group title="Coming up">
      {list.length === 0 ? (
        <Empty>No birthdays on file yet.</Empty>
      ) : (
        <Card>
          {list.map(({ p, on }) => {
            const cake = cakeFor(h, p.id, on);
            const mineCake = cake?.person_id === me.personId;
            const self = p.id === me.personId;
            return (
              <div key={p.id}>
                <Row
                  at={`${on.slice(8)}/${on.slice(5, 7)}`}
                  lead={<Face name={p.full_name} path={p.photo_path} />}
                  title={p.full_name}
                  subtitle={
                    self
                      ? 'Your birthday. Someone else does your cake.'
                      : cake
                        ? mineCake
                          ? 'You have the cake.'
                          : `${called(personOf(h, cake.person_id))} has the cake.`
                        : 'Nobody is on the cake yet.'
                  }
                  action={
                    me.kind !== 'resident' || self ? undefined : mineCake &&
                      cake?.created_by === me.accountId &&
                      on > h.today ? (
                      <Button
                        kind="quiet"
                        tiny
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            const q = await client.rpc('give_up_cake', { assignment: cake!.id });
                            if (q.error) throw q.error;
                          }, 'Given up. Someone else can take it.')
                        }
                      >
                        Give it up
                      </Button>
                    ) : !cake ? (
                      <Button kind="quiet" tiny onClick={() => setAsking(p.id)}>
                        I'll do the cake
                      </Button>
                    ) : undefined
                  }
                />
                {asking === p.id && (
                  <div className="border-b border-line bg-wash px-[15px] py-3 text-t4">
                    You would be the one person responsible for {called(p)}'s cake on {longDate(on)}. It goes
                    on your Today that morning.
                    <Buttons className="mt-3">
                      <Button
                        tiny
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            const q = await client.rpc('take_cake', { birthday_person: p.id });
                            if (q.error) throw q.error;
                          }, 'You have the cake.').then(() => setAsking(null))
                        }
                      >
                        I'll do it
                      </Button>
                      <Button tiny kind="quiet" onClick={() => setAsking(null)}>
                        Not now
                      </Button>
                    </Buttons>
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}
      <Hint>One person per cake, so it never falls between two people.</Hint>
    </Group>
  );
}
