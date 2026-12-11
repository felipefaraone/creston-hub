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
import { niceDay } from '../../lib/dates.ts';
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

/* Resident House (prototype `House`). Four parts, so the control fits a phone (11 Dec): People
   (her tutor, who to ask, staff, tutors, birthdays), Guides, Rosters (the week's reception and
   kitchen) and Laundry. Who to ask (H11) names people and lets her message staff in the app.
   Email and mobile show only for someone who chose to share them (change record 007; doc 05 §3).
   Misconduct and gendered violence go to the UNSW portal, and nothing about it is stored or
   counted here (hard boundary 1). */

type View = 'people' | 'guides' | 'rosters' | 'laundry';

const HEADS: Record<View, string> = {
  people: 'Who is who.',
  guides: 'How things work.',
  rosters: 'Who is on this week.',
  laundry: 'Book a machine.',
};
/** Older links (Diary, notifications) still land somewhere sensible. */
const OLD: Record<string, View> = { ask: 'people', birthdays: 'people', care: 'rosters' };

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
    (['people', 'guides', 'rosters', 'laundry'] as View[]).find((v) => v === link) ??
      (link ? OLD[link] : undefined) ??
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
            { value: 'guides', label: 'Guides' },
            { value: 'rosters', label: 'Rosters' },
            { value: 'laundry', label: 'Laundry' },
          ]}
        />
      </div>

      {view === 'people' && (
        <>
          <People h={h} me={me} onContact={contact.show} part="yours" />
          <WhoToAsk h={h} me={me} onContact={contact.show} />
          <People h={h} me={me} onContact={contact.show} part="everyone" />
          <Birthdays h={h} me={me} client={client} run={run} busy={busy} />
        </>
      )}
      {view === 'guides' && (
        <Guides h={h} me={me} client={client} run={run} busy={busy} onOpen={guide.show} />
      )}
      {view === 'rosters' && <Care h={h} me={me} />}
      {view === 'laundry' && me.personId && (
        <Laundry client={client} h={h} personId={me.personId} now={now} busy={busy} run={run} />
      )}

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

function People({
  h,
  me,
  onContact,
  part,
}: {
  h: HouseData;
  me: Me;
  onContact: (p: Person) => void;
  part: 'yours' | 'everyone';
}) {
  const mine = personOf(h, me.personId);
  const corridor = h.corridors.find((c) => c.id === mine?.corridor_id);
  const tutors = holders(h, 'tutor');
  const myTutor = tutors.find((t) => t.corridor_id && t.corridor_id === mine?.corridor_id);
  const staff = h.people
    .filter((p) => p.active && ['admin', 'housekeeping', 'cook'].includes(staffKind(h, p.id) ?? ''))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  if (part === 'yours') {
    if (me.kind !== 'resident') return null;
    return (
      <Group title="Yours">
        <Card>
          <Row
            stripe={corridor ? CORRIDOR[corridor.colour] : undefined}
            lead={myTutor ? <Face name={myTutor.full_name} path={myTutor.photo_path} /> : undefined}
            title={myTutor ? myTutor.full_name : 'No tutor yet'}
            subtitle={
              corridor ? `Your tutor and fire warden, ${corridor.name}` : 'Your tutor and fire warden'
            }
            chevron={!!myTutor}
            onClick={myTutor ? () => onContact(myTutor) : undefined}
          />
        </Card>
      </Group>
    );
  }
  return (
    <>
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
                title={t ? t.full_name : 'Nobody yet'}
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
    ['Meals, guests, the kitchen', 'Housekeeping', keeper],
    ['Duties, swaps, rosters', 'The office', office],
    ['Fees, your room, moving', 'The office', office],
    ['The car, formal matters', 'The dean', dean],
    ['Events, sport, house fund', 'House Committee', 'events'],
    ['Study, corridor, fire drills', 'Your tutor', tutor],
  ];
  const go = (href: string) => () => void window.open(href, href.startsWith('http') ? '_blank' : '_self');
  return (
    <Group title="Who to ask">
      <Card>
        <Row
          icon={<Icon n="phone" size={16} />}
          title="An emergency"
          subtitle="Police, fire, ambulance: call 000"
          chevron
          onClick={go('tel:000')}
        />
        <Row
          icon={<Icon n="phone" size={16} />}
          title="Locked out at night"
          subtitle="Ring the night phone, never a room"
          chevron={!!night}
          onClick={night ? go(`tel:${night.replace(/\s/g, '')}`) : undefined}
        />
        {/* Hard boundary 1: how she is never goes through the app. No message, no form, no
            record: the dean's name and where to find her, nothing to tap. */}
        <Row
          icon={<Icon n="hand" size={16} />}
          title="How you are"
          subtitle={dean ? `Talk to ${dean.full_name} in person` : 'Talk to the dean in person'}
        />
        <Row
          icon={<Icon n="link" size={16} />}
          title="Sexual misconduct"
          subtitle="Or gendered violence: UNSW portal"
          chevron
          onClick={go(UNSW_PORTAL)}
        />
        <Row
          icon={<Icon n="tool" size={16} />}
          title="Something is broken"
          subtitle="Goes to housekeeping"
          chevron
          onClick={() => navigate('/help/broken')}
        />
        {rows.map(([t, who, p]) => (
          <Row
            key={t}
            icon={<Icon n="chat" size={16} />}
            title={t}
            subtitle={p && p !== 'events' ? `${who}, ${p.full_name}` : who}
            chevron={!!p}
            onClick={p === 'events' ? () => navigate('/diary') : p ? () => onContact(p) : undefined}
          />
        ))}
      </Card>
    </Group>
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
  const shared = h.contacts.find((c) => c.person_id === person.id);
  const corridor = h.corridors.find((c) => c.id === person.corridor_id);
  const tel = shared?.mobile?.replace(/\s/g, '');
  return (
    <>
      <div className="flex items-center gap-3">
        <Face name={person.full_name} path={person.photo_path} size={56} />
        <div className="min-w-0">
          <p className="m-0 truncate text-t4 font-semibold text-body">{roleLine(h, person) || 'Resident'}</p>
          {corridor && <p className="m-0 truncate font-mono text-t5 text-mute">{corridor.name}</p>}
        </div>
      </div>
      {shared && (shared.email || tel) && (
        <div className="mt-4">
          <Card>
            {shared.email && (
              <Row
                icon={<Icon n="mail" size={16} />}
                title="Email"
                subtitle={shared.email}
                chevron
                onClick={() => void window.open(`mailto:${shared.email}`, '_self')}
              />
            )}
            {tel && (
              <Row
                icon={<Icon n="phone" size={16} />}
                title="Call"
                subtitle={shared.mobile!}
                chevron
                onClick={() => void window.open(`tel:${tel}`, '_self')}
              />
            )}
            {tel && (
              <Row
                icon={<Icon n="chat" size={16} />}
                title="Text"
                subtitle={shared.mobile!}
                chevron
                onClick={() => void window.open(`sms:${tel}`, '_self')}
              />
            )}
          </Card>
        </div>
      )}
      {!inbox ? (
        !shared && (
          <p className="mt-4 mb-0 text-t4 text-body">
            Find {first} {kind === 'cook' ? 'in the kitchen' : 'in person'}.
          </p>
        )
      ) : (
        <>
          <Label htmlFor="to-staff">Message {first} in the app</Label>
          <textarea
            id="to-staff"
            className={fieldClass}
            rows={3}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Hint>
            Goes to {inbox}, for {first}. Replies come to Help.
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
    g.review_due_on < h.today ? 'May be out of date' : `Updated ${niceDay(dayOf(g.updated_at, h.zone))}`;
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
                title="Settling in"
                subtitle={left === 0 ? 'All done' : `Your first two weeks: ${left} to go`}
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
      <Sheet open={list} title="Settling in" onClose={() => setList(false)}>
        <p className="m-0 mb-3 text-t4 text-body">
          {left === 0
            ? 'All done. Welcome home.'
            : `${left} of ${settling.length} to go. Tick each as you go.`}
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
        <Hint>Unsure about one? Ask your tutor.</Hint>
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
    ['reception', 'Reception', 'An hour at the front desk.'],
    ['kitchen_shift', 'Kitchen', 'Helping with dinner.'],
  ];
  return (
    <>
      {yours()}
      {rosters.map(([key, title, about]) => (
        <Group key={key} title={title}>
          <p data-hint className="m-0 mb-2 py-[2px] text-t4 text-mute">
            {about}
          </p>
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
            subtitle={reception ? 'The same hour every week' : 'The office sets it each term'}
          />
          <Row title={chore ? chore.title : 'No chore yet'} subtitle="Yours for the term, any day" />
          <Row
            title={
              kitchen
                ? `Kitchen, ${niceDay(kitchen.on_date)}${kitchen.starts_at ? ` at ${kitchen.starts_at.slice(0, 5)}` : ''}`
                : 'No kitchen shift coming up'
            }
            subtitle="Housekeeping writes it ahead"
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
    <Group title="Birthdays">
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
                      ? 'Your birthday'
                      : cake
                        ? mineCake
                          ? 'You have the cake'
                          : `${called(personOf(h, cake.person_id))} has the cake`
                        : 'No cake yet'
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
                    Just you, for {called(p)} on {niceDay(on)}. It shows on your Today.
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
      <Hint>One person per cake.</Hint>
    </Group>
  );
}
