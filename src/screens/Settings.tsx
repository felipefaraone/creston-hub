import { Loading } from '../components/Loading.tsx';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from './registry.ts';
import { Button, fieldClass, Hint, Label, Note, SwitchRow } from '../components/Controls.tsx';
import { Card, Row } from '../components/Row.tsx';
import { Select } from '../components/Select.tsx';
import { Icon } from '../components/Icon.tsx';
import { useRun } from './resident/useRun.ts';
import { DIETS, must, staffRefusal } from './staff/office/data.ts';
import { auMobile } from '../lib/phone.ts';
import { pushState, turnPushOff, turnPushOn, type PushState } from '../pwa/push.ts';
import { Face } from '../components/Face.tsx';
import { Cropper, FRAME } from '../components/Cropper.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { cropToJpeg, type Crop } from '../lib/crop.ts';
import { FACE_BUCKET, forgetFace } from '../lib/faces.ts';
import { KIND_LABEL } from '../shell/tabs.ts';
import { avatarColour } from '../shell/avatar.ts';
import { useSay } from '../components/say.ts';

/* Settings, ported from prototype v4.2 `Profile` ("A settings page, so it behaves like one: a
   short list of rows that each open one thing"). Her photo and name on top; under it Your details,
   Notifications, Set by the college and What we hold about you. On a computer the list sits beside
   the open section; on a phone each row opens its section in place, under it (Felipe, 11 Dec:
   a page per section felt like leaving), and several can be open at once so nothing above the
   row she tapped ever moves.

   Rules (003 §5): full name and email are the college record and the login, so read only; she sets
   what people call her, her mobile (an Australian mobile) and her birthday (day and month only,
   doc 05 §7). Seven notifications always on, three she can switch off (doc 16). Her photo: cropped
   on the phone, approved by the office, taken down by herself (H23). */

type Mine = {
  photo_path: string | null;
  waiting_photo: string | null;
  refused_photo: boolean;
  nickname: string | null;
  birthday_day: number | null;
  birthday_month: number | null;
  email: string | null;
  mobile: string | null;
  share_contact: boolean;
  room: string | null;
  tutor: string | null;
  tutorLabel: string;
  diets: string[];
  prefs: Record<string, boolean>;
};

const OPTIONAL: [string, string][] = [
  ['cover_requested', 'Someone needs cover'],
  ['diary_reminder', 'Your diary, the day before'],
  ['notice', 'Every notice'],
];

const ALWAYS = [
  'Roster published or duty moved',
  'Your duty is tomorrow',
  'Your cover is confirmed',
  'Housekeeping changed a meal',
  'A reply to something you asked',
  'An important notice',
  'A meal closes, not marked',
];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const UNSW_PORTAL = 'https://unsw.caseiq.app/portal';
const FORTNIGHT = 14 * 24 * 60 * 60 * 1000;

/** +61412345678 as she reads it: 0412 345 678. */
const show = (m: string | null) => (m ? `0${m.slice(3, 6)} ${m.slice(6, 9)} ${m.slice(9)}` : '');

/** Spaces go in as she types, so the number reads the way mobiles are written here. */
const asTyped = (s: string) => {
  const d = s.replace(/\D/g, '').replace(/^61/, '0').slice(0, 10);
  return [d.slice(0, 4), d.slice(4, 7), d.slice(7)].filter(Boolean).join(' ');
};

async function loadMine(client: SupabaseClient, personId: string | null, accountId: string): Promise<Mine> {
  const none = Promise.resolve({ data: null, error: null });
  const [p, q, d, diets, prefs, roles] = await Promise.all([
    personId
      ? client
          .from('people')
          .select('nickname, birthday_day, birthday_month, photo_path, corridor_id')
          .eq('id', personId)
          .maybeSingle()
      : none,
    personId
      ? client
          .from('photo_queue')
          .select('storage_path, status, submitted_at, reviewed_at')
          .eq('person_id', personId)
          .order('submitted_at', { ascending: false })
          .limit(5)
      : none,
    personId
      ? client
          .from('person_details')
          .select('email, mobile, room, share_contact')
          .eq('person_id', personId)
          .maybeSingle()
      : none,
    personId ? client.from('person_diets').select('diet').eq('person_id', personId) : none,
    client.from('notification_prefs').select('kind, enabled').eq('account_id', accountId),
    client.from('roles').select('id, label').eq('key', 'tutor').maybeSingle(),
  ]);
  for (const r of [p, q, d, diets, prefs, roles]) if (r.error) throw r.error;
  const pd = (p.data ?? {}) as Partial<Mine> & { corridor_id?: string | null };
  const dd = (d.data ?? {}) as Partial<Mine>;
  const role = roles.data as { id: string; label: string } | null;

  // Her resident tutor: whoever holds that role on her corridor (as House, Who to ask).
  let tutor: string | null = null;
  if (role && pd.corridor_id) {
    const holders = await client.from('person_roles').select('person_id').eq('role_id', role.id);
    if (holders.error) throw holders.error;
    const ids = (holders.data as { person_id: string }[]).map((h) => h.person_id);
    if (ids.length > 0) {
      const t = await client
        .from('people')
        .select('full_name')
        .in('id', ids)
        .eq('corridor_id', pd.corridor_id)
        .eq('active', true)
        .limit(1);
      if (t.error) throw t.error;
      tutor = (t.data as { full_name: string }[])[0]?.full_name ?? null;
    }
  }

  type Queued = { storage_path: string; status: string; submitted_at: string; reviewed_at: string | null };
  const queue = ((q.data ?? []) as Queued[])
    .slice()
    .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
  const waiting = queue.find((x) => x.status === 'pending');
  const latest = queue[0];
  return {
    photo_path: pd.photo_path ?? null,
    waiting_photo: waiting?.storage_path ?? null,
    // Said for a fortnight after the office said no, then dropped: old news is noise.
    refused_photo:
      !waiting &&
      latest?.status === 'rejected' &&
      !!latest.reviewed_at &&
      Date.now() - Date.parse(latest.reviewed_at) < FORTNIGHT,
    nickname: pd.nickname ?? null,
    birthday_day: pd.birthday_day ?? null,
    birthday_month: pd.birthday_month ?? null,
    email: dd.email ?? null,
    mobile: dd.mobile ?? null,
    share_contact: dd.share_contact ?? false,
    room: dd.room ?? null,
    tutor,
    tutorLabel: role?.label ?? 'Resident tutor',
    diets: ((diets.data ?? []) as { diet: string }[]).map((x) => x.diet),
    prefs: Object.fromEntries(
      ((prefs.data ?? []) as { kind: string; enabled: boolean }[]).map((x) => [x.kind, x.enabled]),
    ),
  };
}

type Section = 'details' | 'notifications' | 'college' | 'holding';
type Run = (w: () => Promise<unknown>, d?: string) => Promise<boolean>;

export function Settings({ client, me }: ScreenProps) {
  const [mine, setMine] = useState<Mine | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    try {
      setMine(await loadMine(client, me.personId, me.accountId));
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }, [client, me.personId, me.accountId]);
  useEffect(() => {
    let live = true;
    loadMine(client, me.personId, me.accountId).then(
      (m) => {
        if (!live) return;
        setMine(m);
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [client, me.personId, me.accountId]);
  const { run, busy } = useRun(reload, staffRefusal);

  const person = me.personId;
  const resident = me.kind === 'resident';
  const [section, setSection] = useState<Section>(person ? 'details' : 'notifications');
  // Phone only: the sections she has opened in place.
  const [opened, setOpened] = useState<Section[]>([]);
  const wide = useWide();
  const [photo, setPhoto] = useState(false);
  // What this phone can do, read once: switching sections must not fetch it again (it made the
  // section jump as the card popped in).
  const [phone, setPhone] = useState<PushState | null>(null);
  useEffect(() => {
    let live = true;
    pushState(client).then(
      (s) => live && setPhone(s),
      () => live && setPhone('unsupported'),
    );
    return () => {
      live = false;
    };
  }, [client]);

  if (!mine) return <Loading eyebrow="Settings" title={me.fullName} failed={failed} reload={reload} />;

  const optionalOn = OPTIONAL.filter(([k]) => mine.prefs[k] !== false).length;
  const items: [Section, string, string][] = [
    ...(person
      ? ([['details', 'Your details', 'Name, mobile, birthday']] as [Section, string, string][])
      : []),
    ['notifications', 'Notifications', `${ALWAYS.length} always on, ${optionalOn} of 3 optional`],
    ...(resident
      ? ([['college', 'Set by the college', 'Room, dietary code, tutor']] as [Section, string, string][])
      : []),
    ['holding', 'What we hold about you', 'What is kept and who sees it'],
  ];
  const title = items.find(([k]) => k === section)?.[1] ?? '';
  const shown = mine.waiting_photo ?? mine.photo_path;
  const body = (k: Section) => (
    <>
      {k === 'details' && person && (
        <Details
          key={`${mine.nickname}|${mine.mobile}|${mine.birthday_day}|${mine.birthday_month}`}
          client={client}
          personId={person}
          name={me.fullName}
          mine={mine}
          run={run}
          busy={busy}
        />
      )}
      {k === 'notifications' && (
        <NotificationsPanel
          client={client}
          accountId={me.accountId}
          mine={mine}
          phone={phone}
          setPhone={setPhone}
          run={run}
        />
      )}
      {k === 'college' && <College mine={mine} corridor={me.corridor} />}
      {k === 'holding' && <Holding resident={resident} />}
    </>
  );
  const under = resident ? (me.corridor?.name ?? KIND_LABEL.resident) : KIND_LABEL[me.kind];

  return (
    <>
      <div className="font-mono text-t6 font-medium tracking-[0.1em] text-mute uppercase">Settings</div>
      <div className="mt-gin flex items-center gap-4 desktop:pr-[60px]">
        {person ? (
          <button
            type="button"
            aria-label={shown ? 'Change your photo' : 'Add a photo'}
            className="relative inline-block flex-none border-0 bg-transparent p-0"
            onClick={() => setPhoto(true)}
          >
            <Face name={me.fullName} path={shown} colour={avatarColour(me)} size={76} />
            <span
              aria-hidden
              className="absolute -right-[2px] -bottom-[2px] grid size-[30px] place-items-center rounded-full border-2 border-paper bg-ink text-on-ink"
            >
              <Icon n="plus" size={15} />
            </span>
          </button>
        ) : (
          <Face name={me.fullName} colour={avatarColour(me)} size={76} label="HC" />
        )}
        <span className="min-w-0">
          <h1 className="m-0 text-t1 leading-[1.13] font-semibold tracking-[-0.032em]">{me.fullName}</h1>
          <p className="m-0 mt-[5px] text-t4 text-body">{under}</p>
        </span>
      </div>
      {mine.waiting_photo && <Note tone="wait">Your photo is with the office.</Note>}
      {mine.refused_photo && (
        <Note tone="no">That photo was not approved. Try a clear one of your face.</Note>
      )}

      <div className="mt-gin block items-start gap-[26px] desktop:grid desktop:grid-cols-[272px_1fr]">
        <nav aria-label="Settings">
          <Card>
            {items.map(([k, t, s]) => {
              const on = wide ? section === k : opened.includes(k);
              return (
                <div key={k} className="border-b border-line last:border-b-0">
                  <button
                    type="button"
                    aria-current={wide && on ? 'true' : undefined}
                    aria-expanded={wide ? undefined : on}
                    className={`flex min-h-row w-full items-center gap-[13px] border-0 px-[15px] py-[13px] text-left ${
                      wide && on ? 'bg-green-soft' : 'bg-transparent hover:bg-wash'
                    }`}
                    onClick={() =>
                      wide
                        ? setSection(k)
                        : setOpened((o) => (o.includes(k) ? o.filter((x) => x !== k) : [...o, k]))
                    }
                  >
                    <span className="min-w-0 flex-1">
                      <span
                        data-row-title
                        className={`block truncate text-t3 font-semibold tracking-[-0.012em] ${wide && on ? 'text-green' : ''}`}
                      >
                        {t}
                      </span>
                      <span
                        data-row-subtitle
                        className="mt-[3px] block truncate text-t4 leading-[1.45] text-mute"
                      >
                        {s}
                      </span>
                    </span>
                    <span
                      aria-hidden
                      className={`flex-none text-mute transition-transform duration-150 ${!wide && on ? 'rotate-90' : ''}`}
                    >
                      <Icon n="chev" size={15} />
                    </span>
                  </button>
                  {!wide && on && (
                    <div role="region" aria-label={t} className="border-t border-line px-[15px] pt-1 pb-4">
                      {body(k)}
                    </div>
                  )}
                </div>
              );
            })}
          </Card>
        </nav>
        {wide && (
          <section aria-label={title} className="rounded-card border border-rule bg-paper px-[15px] py-4">
            <h2 className="m-0 mb-3 text-t2 font-semibold tracking-[-0.022em]">{title}</h2>
            {body(section)}
          </section>
        )}
      </div>

      {person && (
        <PhotoSheets
          open={photo}
          onClose={() => setPhoto(false)}
          client={client}
          personId={person}
          mine={mine}
          run={run}
          busy={busy}
        />
      )}
    </>
  );
}

/** A heading inside a section (.head h3). */
function Head({ children }: { children: ReactNode }) {
  return <h3 className="m-0 mb-[2px] text-t2 font-semibold tracking-[-0.022em]">{children}</h3>;
}

function FieldError({ children }: { children: ReactNode }) {
  return (
    <span role="alert" className="mt-[6px] block text-t5 text-red">
      {children}
    </span>
  );
}

const readOnly = `${fieldClass} cursor-default bg-line text-mute`;

function Details({
  client,
  personId,
  name,
  mine,
  run,
  busy,
}: {
  client: SupabaseClient;
  personId: string;
  name: string;
  mine: Mine;
  run: Run;
  busy: boolean;
}) {
  const was = {
    nickname: mine.nickname ?? '',
    mobile: show(mine.mobile),
    day: mine.birthday_day ? String(mine.birthday_day) : '',
    month: mine.birthday_month ? String(mine.birthday_month) : '',
  };
  const [f, setF] = useState(was);
  const [tried, setTried] = useState(false);
  const [share, setShare] = useState(mine.share_contact);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const mobileOk = !f.mobile.trim() || auMobile(f.mobile) !== null;
  const birthdayOk = !!f.day === !!f.month;
  const dirty = JSON.stringify(f) !== JSON.stringify(was);
  // 2024 is a leap year, so 29 February can be picked.
  const daysIn = f.month ? new Date(2024, Number(f.month), 0).getDate() : 31;
  return (
    <>
      <Label htmlFor="st-name">Full name</Label>
      <input id="st-name" className={readOnly} value={name} readOnly />
      <Hint>The office can change it.</Hint>

      <Label htmlFor="st-nick">What people call you</Label>
      <input
        id="st-nick"
        className={fieldClass}
        maxLength={40}
        value={f.nickname}
        placeholder="The name you go by"
        onChange={(e) => set('nickname', e.target.value)}
      />

      <Label htmlFor="st-email">Email</Label>
      <input id="st-email" className={readOnly} value={mine.email ?? 'Not on file'} readOnly />
      <Hint>You sign in with this.</Hint>

      <Label htmlFor="st-mobile">Mobile</Label>
      <input
        id="st-mobile"
        inputMode="tel"
        autoComplete="tel"
        className={`${fieldClass} font-mono ${tried && !mobileOk ? 'border-red bg-no-bg' : ''}`}
        value={f.mobile}
        placeholder="04xx xxx xxx"
        onChange={(e) => set('mobile', asTyped(e.target.value))}
      />
      {tried && !mobileOk ? (
        <FieldError>An Australian mobile, ten digits starting with 04.</FieldError>
      ) : (
        <Hint>{share ? 'The house can see it.' : 'Only the office and housekeeping see it.'}</Hint>
      )}
      <div className="mt-3">
        <Card>
          <SwitchRow
            title="Share my contact details"
            subtitle="Email and mobile, with the house"
            on={share}
            onChange={(on) => {
              setShare(on);
              void run(
                async () =>
                  must(
                    await client
                      .from('person_details')
                      .update({ share_contact: on })
                      .eq('person_id', personId),
                  ),
                on ? 'The house can see them now.' : 'Hidden from the house.',
              ).then((ok) => !ok && setShare(!on));
            }}
          />
        </Card>
      </div>

      <Label>Birthday</Label>
      <div className="grid grid-cols-2 gap-3">
        <Select
          label="Birthday day"
          value={f.day}
          placeholder="Day"
          options={[
            ...(f.day ? [{ value: '', label: 'No day' }] : []),
            ...Array.from({ length: daysIn }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
          ]}
          onChange={(v) => set('day', v)}
        />
        <Select
          label="Birthday month"
          value={f.month}
          placeholder="Month"
          options={[
            ...(f.month ? [{ value: '', label: 'No month' }] : []),
            ...MONTHS.map((m, i) => ({ value: String(i + 1), label: m })),
          ]}
          onChange={(v) =>
            setF((x) => {
              const max = v ? new Date(2024, Number(v), 0).getDate() : 31;
              return { ...x, month: v, day: Number(x.day) > max ? '' : x.day };
            })
          }
        />
      </div>
      {tried && !birthdayOk && <FieldError>Pick a day and a month.</FieldError>}
      <Hint>Day and month only, never the year.</Hint>

      <div className="mt-[18px] flex flex-wrap items-center gap-2">
        <Button
          disabled={!dirty || busy}
          onClick={() => {
            setTried(true);
            if (!mobileOk || !birthdayOk) return;
            void run(async () => {
              must(
                await client
                  .from('people')
                  .update({
                    nickname: f.nickname.trim() || null,
                    birthday_day: f.day ? Number(f.day) : null,
                    birthday_month: f.month ? Number(f.month) : null,
                  })
                  .eq('id', personId),
              );
              must(
                await client
                  .from('person_details')
                  .update({ mobile: f.mobile.trim() ? auMobile(f.mobile) : null })
                  .eq('person_id', personId),
              );
            }, 'Saved.');
          }}
        >
          Save changes
        </Button>
      </div>
    </>
  );
}

const PHONE_WORDS: Record<PushState, string> = {
  unsupported: 'Not on this browser. See the bell.',
  'install-first': 'Add the app to your home screen first.',
  'not-set-up': 'Not switched on yet. See the bell.',
  blocked: "Blocked in this phone's settings.",
  on: 'This phone gets them.',
  off: 'This phone does not get them.',
};

function NotificationsPanel({
  client,
  accountId,
  mine,
  phone,
  setPhone,
  run,
}: {
  client: SupabaseClient;
  accountId: string;
  mine: Mine;
  phone: PushState | null;
  setPhone: (s: PushState) => void;
  run: Run;
}) {
  // The switch moves the moment she taps it; if the save fails it goes back.
  const [prefs, setPrefs] = useState(mine.prefs);
  const flip = (kind: string, on: boolean) => {
    setPrefs((p) => ({ ...p, [kind]: on }));
    void run(
      async () =>
        must(
          await client
            .from('notification_prefs')
            .upsert({ account_id: accountId, kind, enabled: on }, { onConflict: 'account_id,kind' }),
        ),
      on ? 'Switched on.' : 'Switched off.',
    ).then((ok) => {
      if (!ok) setPrefs((p) => ({ ...p, [kind]: !on }));
    });
  };
  return (
    <>
      <ThisPhone client={client} state={phone} setState={setPhone} />

      <div className="mt-[18px]">
        <Head>Your choice</Head>
        <p data-hint className="m-0 mb-2 text-t4 leading-[1.5] text-mute">
          Off means off.
        </p>
      </div>
      <div role="group" aria-label="Your choice">
        <Card>
          {OPTIONAL.map(([kind, label]) => (
            <SwitchRow
              key={kind}
              title={label}
              on={prefs[kind] !== false}
              onChange={(on) => flip(kind, on)}
            />
          ))}
        </Card>
      </div>

      <div className="mt-[18px]">
        <Head>Always on</Head>
        <p data-hint className="m-0 mb-2 text-t4 leading-[1.5] text-mute">
          These change your day, so they stay on.
        </p>
      </div>
      <div role="group" aria-label="Always on">
        <Card>
          {ALWAYS.map((t) => (
            <SwitchRow key={t} title={t} on disabled />
          ))}
        </Card>
      </div>
    </>
  );
}

function ThisPhone({
  client,
  state,
  setState,
}: {
  client: SupabaseClient;
  state: PushState | null;
  setState: (s: PushState) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const flip = (fn: () => Promise<PushState>) => {
    setBusy(true);
    setFailed(false);
    fn().then(
      (s) => {
        setState(s);
        setBusy(false);
      },
      () => {
        setFailed(true);
        setBusy(false);
      },
    );
  };
  // Drawn at full size while the phone is still being asked, so nothing below it moves.
  return (
    <div role="group" aria-label="This phone">
      <Head>This phone</Head>
      <div className="mt-2">
        <Card>
          {state === 'on' || state === 'off' ? (
            <SwitchRow
              title="Notifications on this phone"
              subtitle={failed ? 'That did not work. Try again.' : PHONE_WORDS[state]}
              on={state === 'on'}
              disabled={busy}
              onChange={(on) => flip(() => (on ? turnPushOn(client) : turnPushOff(client)))}
            />
          ) : (
            <Row
              title="Notifications on this phone"
              subtitle={state ? PHONE_WORDS[state] : 'Checking this phone.'}
            />
          )}
        </Card>
      </div>
    </div>
  );
}

function College({ mine, corridor }: { mine: Mine; corridor: { name: string; colour: string } | null }) {
  const place = [mine.room ? `Room ${mine.room}` : null, corridor?.name].filter(Boolean).join(', ');
  return (
    <>
      <p data-hint className="m-0 text-t4 text-body">
        The office changes these.
      </p>
      <div className="mt-gin">
        <Card>
          <Row title={place || 'No room recorded'} subtitle="To move rooms, ask the office" />
          <Row
            title={
              mine.diets.length > 0
                ? mine.diets.map((d) => DIETS.find(([k]) => k === d)?.[1] ?? d).join(', ')
                : 'No dietary code recorded'
            }
            subtitle="The kitchen sees it, never why"
          />
          <Row
            stripe={corridor ? `var(--color-${corridor.colour})` : undefined}
            title={mine.tutor ?? 'Nobody assigned yet'}
            subtitle="Your tutor and fire warden"
          />
        </Card>
      </div>
    </>
  );
}

/* Draft wording until the collection notice (doc 19) is agreed with the college; every sentence
   here states what the build does today (doc 15, doc 05 §6). Nothing about the UNSW portal is
   stored or counted: it is a plain link out (hard boundary 1). */
function Holding({ resident }: { resident: boolean }) {
  const p = 'm-0 text-t4 leading-[1.62] text-body';
  return (
    <>
      <p className={p}>
        Creston Hub holds your name, email and mobile, your birthday (day and month, never the year) and your
        photo once the office has approved it
        {resident
          ? ', your corridor and room, your duties, your meals and away dates, the names and any dietary code of guests you bring, your laundry bookings, the requests you send and the events you answer.'
          : ', the requests you handle and the notices you post.'}{' '}
        It is used to run the daily life of the college and nothing else.
      </p>
      <p className={`${p} mt-3`}>
        {resident
          ? 'The house sees your name, corridor, photo, birthday and duties. The kitchen, housekeeping and the office see your meals. Only the office and housekeeping see your room, and your email and mobile unless you choose to show them to the house.'
          : 'The house sees your name, role and photo. Only the office and housekeeping see your email and mobile, unless you choose to show them to the house.'}{' '}
        We keep this while you are at Creston and for twelve months after you leave.
      </p>
      <p className={`${p} mt-3`}>
        The app does not hold fees, payments or academic results, and nothing about your health beyond a
        dietary code, without the reason. Reports of sexual misconduct or gendered violence are not handled in
        this app. They go to the UNSW Gendered Violence Portal.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <a
          className="inline-flex min-h-tap items-center justify-center rounded-control border border-rule bg-paper px-4 text-t4 font-semibold tracking-[-0.01em] whitespace-nowrap text-body no-underline"
          href={UNSW_PORTAL}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open the UNSW portal
        </a>
      </div>
    </>
  );
}

const wideQuiet =
  'inline-flex min-h-tap w-full cursor-pointer items-center justify-center rounded-control border border-rule bg-paper px-4 text-t4 font-semibold tracking-[-0.01em] whitespace-nowrap text-body';

/* Her photo, in two windows as the prototype has them (`PhotoMenu`, then `Cropper`): first what
   makes a good photo and where to take it from, then the crop, with everything in one centred
   column the width of the picture. */
function PhotoSheets({
  open,
  onClose,
  client,
  personId,
  mine,
  run,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  client: SupabaseClient;
  personId: string;
  mine: Mine;
  run: Run;
  busy: boolean;
}) {
  const say = useSay();
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ url: string; bitmap: ImageBitmap } | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0, y: 0 });
  const drop = () => {
    if (picked) {
      URL.revokeObjectURL(picked.url);
      picked.bitmap.close();
    }
    setPicked(null);
  };
  const close = () => {
    drop();
    onClose();
  };
  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      setCrop({ zoom: 1, x: 0, y: 0 });
      setPicked({ url: URL.createObjectURL(file), bitmap });
    } catch {
      say('That photo could not be opened. Try another one.');
    }
  };
  const has = mine.waiting_photo ?? mine.photo_path;
  const file = (ref: typeof camera, label: string, front?: boolean) => (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      capture={front ? 'user' : undefined}
      aria-label={label}
      className="hidden"
      onChange={(e) => {
        void choose(e.target.files?.[0]);
        e.target.value = '';
      }}
    />
  );
  return (
    <Sheet open={open} title={picked ? 'Adjust your photo' : 'Profile photo'} onClose={close}>
      {!picked ? (
        <div className="flex w-full flex-col gap-2">
          <p className="m-0 text-t4 leading-[1.6] text-body">
            A clear, recent photo of your face, so people in the house know who you are.
          </p>
          <p className="m-0 mb-[6px] text-t4 leading-[1.5] text-mute">
            The office looks at every photo before the house sees it. Group shots, pets, cartoons and joke
            pictures are not approved.
          </p>
          {file(camera, 'Take a photo', true)}
          {file(library, 'Choose from your photos')}
          <button type="button" className={wideQuiet} disabled={busy} onClick={() => camera.current?.click()}>
            Take a photo
          </button>
          <button
            type="button"
            className={wideQuiet}
            disabled={busy}
            onClick={() => library.current?.click()}
          >
            Choose from your photos
          </button>
          {has && (
            <button
              type="button"
              className={wideQuiet}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  must(await client.rpc('remove_my_photo'));
                  if (mine.photo_path) forgetFace(mine.photo_path);
                }, 'Photo removed.').then((ok) => ok && close())
              }
            >
              Remove photo
            </button>
          )}
        </div>
      ) : (
        <>
          <p className="m-0 mb-[14px] text-center text-t4 leading-[1.5] text-mute">
            Drag to move. Slide to zoom. Your face inside the circle.
          </p>
          <Cropper
            src={picked.url}
            width={picked.bitmap.width}
            height={picked.bitmap.height}
            crop={crop}
            onChange={setCrop}
          />
          <div className="mx-auto mt-[18px] flex flex-col gap-2" style={{ maxWidth: FRAME }}>
            <Button
              className="w-full"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const blob = await cropToJpeg(picked.bitmap, crop, FRAME);
                  const path = `${personId}/${crypto.randomUUID()}.jpg`;
                  const up = await client.storage
                    .from(FACE_BUCKET)
                    .upload(path, blob, { contentType: 'image/jpeg', cacheControl: '600' });
                  if (up.error) throw up.error;
                  must(await client.rpc('submit_my_photo', { path }));
                }, 'Sent. The house sees it once the office has looked at it.').then((ok) => ok && close())
              }
            >
              Use this photo
            </Button>
            <Button kind="quiet" className="w-full" disabled={busy} onClick={drop}>
              Pick another
            </Button>
          </div>
        </>
      )}
    </Sheet>
  );
}

/** True on a computer (920px and wider), following the window as it is resized. */
function useWide(): boolean {
  const q = '(min-width: 920px)';
  const [wide, setWide] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}
