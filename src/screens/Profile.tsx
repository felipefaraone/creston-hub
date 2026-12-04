import { Loading } from '../components/Loading.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from './registry.ts';
import { Button, Buttons, Chip, fieldClass, Hint, Label, Title } from '../components/Controls.tsx';
import { Card, Row } from '../components/Row.tsx';
import { Group } from '../components/Group.tsx';
import { useRun } from './resident/useRun.ts';
import { DIETS, must, staffRefusal } from './staff/office/data.ts';
import { auMobile } from '../lib/phone.ts';
import { pushState, turnPushOff, turnPushOn, type PushState } from '../pwa/push.ts';
import { Face } from '../components/Face.tsx';
import { Cropper, FRAME } from '../components/Cropper.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { cropToJpeg, type Crop } from '../lib/crop.ts';
import { FACE_BUCKET, forgetFace } from '../lib/faces.ts';

/* Profile (prototype `Profile`; 003 §5): her full name and email are the college record and the
   login, so they are read only; she sets what people call her, her mobile and her birthday (day
   and month only, doc 05 §7). Notifications: seven always on, three she can switch off (doc 16).
   Her photo (M5): she crops it on the phone, the office approves it, she can take it down. */

type Mine = {
  photo_path: string | null;
  waiting_photo: string | null;
  nickname: string | null;
  birthday_day: number | null;
  birthday_month: number | null;
  email: string | null;
  mobile: string | null;
  diets: string[];
  prefs: Record<string, boolean>;
};

const OPTIONAL: [string, string, string][] = [
  ['cover_requested', 'Someone needs cover', 'When another resident asks the house to cover a duty.'],
  ['diary_reminder', 'Events tomorrow', 'The evening before an event you said yes to.'],
  ['notice', 'Ordinary notices', 'Important notices always reach you.'],
];

const ALWAYS = [
  'Your roster is published or a duty moves',
  'A duty tomorrow',
  'A cover is confirmed',
  'Housekeeping changes one of your meals',
  'A reply to one of your requests',
  'An important notice',
  'A meal is about to close and you have nothing marked',
];

const show = (m: string | null) => (m ? `0${m.slice(3, 6)} ${m.slice(6, 9)} ${m.slice(9)}` : '');

async function loadMine(client: SupabaseClient, personId: string | null, accountId: string): Promise<Mine> {
  const [p, q, d, diets, prefs] = await Promise.all([
    personId
      ? client
          .from('people')
          .select('nickname, birthday_day, birthday_month, photo_path')
          .eq('id', personId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    personId
      ? client.from('photo_queue').select('storage_path').eq('person_id', personId).eq('status', 'pending')
      : Promise.resolve({ data: [], error: null }),
    personId
      ? client.from('person_details').select('email, mobile').eq('person_id', personId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    personId
      ? client.from('person_diets').select('diet').eq('person_id', personId)
      : Promise.resolve({ data: [], error: null }),
    client.from('notification_prefs').select('kind, enabled').eq('account_id', accountId),
  ]);
  for (const r of [p, q, d, diets, prefs]) if (r.error) throw r.error;
  const pd = (p.data ?? {}) as Partial<Mine>;
  const dd = (d.data ?? {}) as Partial<Mine>;
  return {
    photo_path: pd.photo_path ?? null,
    waiting_photo: ((q.data ?? []) as { storage_path: string }[])[0]?.storage_path ?? null,
    nickname: pd.nickname ?? null,
    birthday_day: pd.birthday_day ?? null,
    birthday_month: pd.birthday_month ?? null,
    email: dd.email ?? null,
    mobile: dd.mobile ?? null,
    diets: ((diets.data ?? []) as { diet: string }[]).map((x) => x.diet),
    prefs: Object.fromEntries(
      ((prefs.data ?? []) as { kind: string; enabled: boolean }[]).map((x) => [x.kind, x.enabled]),
    ),
  };
}

export function Profile({ client, me }: ScreenProps) {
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

  if (!mine) return <Loading eyebrow="Profile" title={me.fullName} failed={failed} reload={reload} />;
  return (
    <>
      <Title
        eyebrow="Profile"
        title={me.fullName}
        lede="Your name and email are the college record. Ask the office to change them."
      />
      {me.personId && (
        <Photo client={client} personId={me.personId} name={me.fullName} mine={mine} run={run} busy={busy} />
      )}
      {me.personId && (
        <Details
          key={`${mine.nickname}${mine.mobile}${mine.birthday_day}`}
          client={client}
          personId={me.personId}
          mine={mine}
          run={run}
          busy={busy}
        />
      )}
      {mine.diets.length > 0 && (
        <Group title="Dietary code">
          <Card>
            <Row
              title={mine.diets.map((d) => DIETS.find(([k]) => k === d)?.[1] ?? d).join(', ')}
              subtitle="Set by the office. The kitchen sees it next to your name."
            />
          </Card>
        </Group>
      )}
      <ThisPhone client={client} />
      <Group title="Notifications you can switch off">
        <Card>
          {OPTIONAL.map(([kind, title, sub]) => {
            const on = mine.prefs[kind] !== false;
            return (
              <Row
                key={kind}
                title={title}
                subtitle={sub}
                action={
                  <Button
                    kind={on ? 'primary' : 'quiet'}
                    tiny
                    aria-pressed={on}
                    aria-label={`${title}: ${on ? 'on' : 'off'}`}
                    disabled={busy}
                    onClick={() =>
                      void run(
                        async () =>
                          must(
                            await client
                              .from('notification_prefs')
                              .upsert(
                                { account_id: me.accountId, kind, enabled: !on },
                                { onConflict: 'account_id,kind' },
                              ),
                          ),
                        on ? 'Switched off.' : 'Switched on.',
                      )
                    }
                  >
                    {on ? 'On' : 'Off'}
                  </Button>
                }
              />
            );
          })}
        </Card>
      </Group>
      <Group title="Always on">
        <Card>
          {ALWAYS.map((t) => (
            <Row key={t} title={t} />
          ))}
        </Card>
      </Group>
      <Hint>On an iPhone, notifications reach the app only once it is on your home screen.</Hint>
    </>
  );
}

function Details({
  client,
  personId,
  mine,
  run,
  busy,
}: {
  client: SupabaseClient;
  personId: string;
  mine: Mine;
  run: (w: () => Promise<unknown>, d?: string) => Promise<boolean>;
  busy: boolean;
}) {
  const [nickname, setNickname] = useState(mine.nickname ?? '');
  const [mobile, setMobile] = useState(show(mine.mobile));
  const [day, setDay] = useState(mine.birthday_day ? String(mine.birthday_day) : '');
  const [month, setMonth] = useState<number | null>(mine.birthday_month);
  const mobileOk = !mobile.trim() || auMobile(mobile) !== null;
  const dayOk =
    (!day && !month) || (/^\d{1,2}$/.test(day) && Number(day) >= 1 && Number(day) <= 31 && month !== null);
  return (
    <Group title="Your details">
      <Card>
        <Row title="Email" subtitle={mine.email ?? 'Not on file'} />
      </Card>
      <Label htmlFor="pf-nick">What people call you</Label>
      <input
        id="pf-nick"
        className={fieldClass}
        maxLength={40}
        value={nickname}
        onChange={(e) => setNickname(e.target.value)}
      />
      <Label htmlFor="pf-mobile">Mobile</Label>
      <input
        id="pf-mobile"
        inputMode="tel"
        className={fieldClass}
        value={mobile}
        onChange={(e) => setMobile(e.target.value)}
        placeholder="0412 345 678"
      />
      {!mobileOk && <Hint>An Australian mobile, like 0412 345 678.</Hint>}
      <Label htmlFor="pf-day">Birthday</Label>
      <input
        id="pf-day"
        inputMode="numeric"
        aria-label="Birthday day"
        className={fieldClass}
        value={day}
        onChange={(e) => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
        placeholder="Day"
      />
      <div className="mt-2 flex flex-wrap gap-[6px]" role="group" aria-label="Birthday month">
        {['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m, i) => (
          <Chip key={m} on={month === i + 1} onClick={() => setMonth(month === i + 1 ? null : i + 1)}>
            {m}
          </Chip>
        ))}
      </div>
      <Hint>Day and month only. Someone takes the cake on the day.</Hint>
      <Buttons className="mt-4">
        <Button
          disabled={!mobileOk || !dayOk || busy}
          onClick={() =>
            void run(async () => {
              must(
                await client
                  .from('people')
                  .update({
                    nickname: nickname.trim() || null,
                    birthday_day: day ? Number(day) : null,
                    birthday_month: day ? month : null,
                  })
                  .eq('id', personId),
              );
              must(
                await client
                  .from('person_details')
                  .update({ mobile: mobile.trim() ? auMobile(mobile) : null })
                  .eq('person_id', personId),
              );
            }, 'Saved.')
          }
        >
          Save
        </Button>
      </Buttons>
    </Group>
  );
}

const PHONE_WORDS: Record<PushState, string> = {
  unsupported: 'This browser cannot show notifications. Everything still waits under the bell.',
  'install-first':
    'On iPhone and iPad, add Creston Hub to your home screen first, then turn notifications on from there.',
  'not-set-up': 'Notifications to phones are not switched on yet. Everything waits under the bell.',
  blocked: "Notifications are blocked in this phone's settings. Allow them for Creston Hub there.",
  on: 'This phone gets your notifications.',
  off: 'This phone does not get your notifications yet.',
};

function ThisPhone({ client }: { client: SupabaseClient }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    pushState(client).then(
      (s) => live && setState(s),
      () => live && setState('unsupported'),
    );
    return () => {
      live = false;
    };
  }, [client]);
  if (!state) return null;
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
  return (
    <Group title="This phone">
      <Card>
        <Row
          title={state === 'on' ? 'Notifications on' : 'Notifications'}
          subtitle={failed ? 'That did not work. Check your connection and try again.' : PHONE_WORDS[state]}
          action={
            state === 'on' ? (
              <Button kind="quiet" tiny disabled={busy} onClick={() => flip(() => turnPushOff(client))}>
                Turn off
              </Button>
            ) : state === 'off' ? (
              <Button tiny disabled={busy} onClick={() => flip(() => turnPushOn(client))}>
                Turn on
              </Button>
            ) : undefined
          }
        />
      </Card>
    </Group>
  );
}

function Photo({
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
  run: (w: () => Promise<unknown>, d?: string) => Promise<boolean>;
  busy: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ url: string; bitmap: ImageBitmap } | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0, y: 0 });
  const [unreadable, setUnreadable] = useState(false);
  const close = () => {
    if (picked) {
      URL.revokeObjectURL(picked.url);
      picked.bitmap.close();
    }
    setPicked(null);
  };
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setUnreadable(false);
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      setCrop({ zoom: 1, x: 0, y: 0 });
      setPicked({ url: URL.createObjectURL(file), bitmap });
    } catch {
      setUnreadable(true);
    }
  };
  const shown = mine.waiting_photo ?? mine.photo_path;
  const status = mine.waiting_photo
    ? 'Waiting for the office. The house sees it once they say yes.'
    : mine.photo_path
      ? 'The house sees this next to your name.'
      : 'No photo yet. The house sees your initials.';
  return (
    <Group title="Your photo">
      <Card>
        <Row
          lead={<Face name={name} path={shown} size={56} />}
          title={mine.waiting_photo ? 'Waiting for the office' : mine.photo_path ? 'Your photo' : 'No photo'}
          subtitle={status}
        />
      </Card>
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Choose a photo"
        className="hidden"
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Buttons className="mt-2">
        <Button kind="quiet" disabled={busy} onClick={() => input.current?.click()}>
          {shown ? 'Choose another photo' : 'Choose a photo'}
        </Button>
        {shown && (
          <Button
            kind="quiet"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                must(await client.rpc('remove_my_photo'));
                if (mine.photo_path) forgetFace(mine.photo_path);
              }, 'Taken down.')
            }
          >
            Take it down
          </Button>
        )}
      </Buttons>
      {unreadable && <Hint>That photo could not be opened. Try a JPEG or a screenshot of it.</Hint>}
      <Sheet open={!!picked} title="Your photo" onClose={close}>
        {picked && (
          <>
            <Cropper
              src={picked.url}
              width={picked.bitmap.width}
              height={picked.bitmap.height}
              crop={crop}
              onChange={setCrop}
            />
            <Hint>Your face, clearly. The office looks at it before the house does.</Hint>
            <Buttons className="mt-4">
              <Button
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
                  }, 'Sent to the office.').then((ok) => ok && close())
                }
              >
                Send to the office
              </Button>
            </Buttons>
          </>
        )}
      </Sheet>
    </Group>
  );
}
