import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from '../registry.ts';
import type { Me } from '../../auth/me.ts';
import { Button, Buttons, Chip, Empty, fieldClass, Hint, Label, Title } from '../../components/Controls.tsx';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { niceDay } from '../../lib/dates.ts';
import { addDays, type Day } from '../../lib/meals.ts';
import { navigate } from '../../shell/route.ts';
import { shrinkPhoto } from '../../lib/photo.ts';
import { useRun } from './useRun.ts';
import { DutySheet } from './duties.tsx';
import { houseRefusal, typeOf, useHouse, type Duty, type House, type Request } from '../duties/data.ts';
import { ask } from '../duties/actions.ts';
import { RequestSheet } from '../duties/RequestSheet.tsx';
import { StatusChip } from '../duties/StatusChip.tsx';
import { isClosed, whenWords } from '../duties/requestWords.ts';

/* Resident Help (prototype `Ask`; 003 §5: renamed from Ask, requests phrased as questions). Each
   one goes to the right person and every reply comes back here. Wording stays as the prototype's
   until section 8 of the Proposal arrives. No misconduct or wellbeing intake, ever (hard boundary
   1): those route to the UNSW portal from Who to ask, and nothing is stored here. */

type Form = 'duty' | 'broken' | 'car' | 'meal' | 'other';

function linked(): Form | null {
  const want = window.location.pathname.replace(/^\/+/, '').split('/')[1];
  return want === 'meal' || want === 'broken' ? want : null;
}

const TITLES: Record<Form, string> = {
  duty: 'Which duty?',
  broken: 'Something is broken',
  car: 'Use of the car',
  meal: 'Feedback on a meal',
  other: 'Something else',
};

export function Help({ client, me }: ScreenProps) {
  const { data: h, failed, reload } = useHouse(client, { days: 21 });
  const { run, busy } = useRun(reload, houseRefusal);
  // /help/meal and /help/broken open that question straight away (Meals, Shortcuts; House, Who to ask).
  const form = useSheet<Form>(linked());
  useEffect(() => {
    if (linked()) navigate('/help', { replace: true });
  }, []);
  const duty = useSheet<Duty>();
  const open = useSheet<string>();

  if (!h) {
    return (
      <>
        <Title eyebrow="Help" title={failed ? 'Cannot connect' : 'What do you need?'} />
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

  const mine = h.requests.filter((r) => r.created_by === me.accountId || r.about_person_id === me.personId);
  const live = mine.filter((r) => !isClosed(r));
  const done = mine.filter(isClosed);
  const current = h.requests.find((r) => r.id === open.subject);

  const actions: [string, string, () => void][] = [
    [
      "I can't do my duty",
      'The house is asked for cover; the office, or housekeeping for the kitchen, confirms it.',
      () => form.show('duty'),
    ],
    [
      "I'll be away for a few days",
      'Takes you off the kitchen count. On the Meals screen.',
      () => navigate('/meals'),
    ],
    [
      'Can I bring a friend to a meal?',
      'Goes to housekeeping. On the Meals screen.',
      () => navigate('/meals'),
    ],
    ['Something is broken', 'Goes to housekeeping. You see every reply.', () => form.show('broken')],
    ['Can I use the car?', 'Goes to the dean, who says yes or no.', () => form.show('car')],
    [
      'I want to say something about a meal',
      'Goes to housekeeping, who runs the kitchen with the cook.',
      () => form.show('meal'),
    ],
    ['Something else', 'Goes to the office.', () => form.show('other')],
  ];

  return (
    <>
      <Title
        eyebrow="Help"
        title={
          live.length === 0
            ? 'What do you need?'
            : live.length === 1
              ? 'One thing in progress.'
              : `${live.length} things in progress.`
        }
        lede="Pick the one that fits. It goes to the right person and every reply comes back here."
      />
      <div className="mt-gin">
        <Card>
          {actions.map(([t, s, fn]) => (
            <Row key={t} title={t} subtitle={s} chevron onClick={fn} />
          ))}
        </Card>
      </div>

      {live.length > 0 && (
        <Group title="In progress">
          <Card>
            {live.map((r) => (
              <Row
                key={r.id}
                title={r.subject}
                subtitle={progress(h, r)}
                action={<StatusChip r={r} />}
                onClick={() => open.show(r.id)}
              />
            ))}
          </Card>
        </Group>
      )}
      <Group title="Finished">
        {done.length === 0 ? (
          <Empty>Nothing finished yet.</Empty>
        ) : (
          <Card>
            {done.map((r) => (
              <Row
                key={r.id}
                title={r.subject}
                subtitle={`Sent ${whenWords(r.created_at, h.zone)}`}
                action={<StatusChip r={r} />}
                onClick={() => open.show(r.id)}
              />
            ))}
          </Card>
        )}
      </Group>

      <Sheet open={form.open} title={form.subject ? TITLES[form.subject] : ''} onClose={form.close}>
        {form.subject === 'duty' && (
          <PickDuty
            h={h}
            me={me}
            onPick={(d) => {
              form.close();
              duty.show(d);
            }}
          />
        )}
        {form.subject && form.subject !== 'duty' && (
          <AskForm
            key={form.subject}
            client={client}
            me={me}
            h={h}
            form={form.subject}
            busy={busy}
            run={run}
            onDone={form.close}
          />
        )}
      </Sheet>
      <Sheet
        open={duty.open}
        title={duty.subject ? (typeOf(h, duty.subject)?.name ?? 'Duty') : ''}
        onClose={duty.close}
      >
        {duty.subject && (
          <DutySheet
            h={h}
            me={me}
            duty={duty.subject}
            client={client}
            run={run}
            busy={busy}
            onDone={duty.close}
            startAsking
          />
        )}
      </Sheet>
      <Sheet open={open.open} title={current?.subject ?? ''} onClose={open.close}>
        {current && (
          <RequestSheet client={client} me={me} h={h} r={current} run={run} busy={busy} onDone={open.close} />
        )}
      </Sheet>
    </>
  );
}

function progress(h: House, r: Request): string {
  if (r.kind === 'cover')
    return r.status === 'offered' ? 'Someone offered. Waiting for confirmation.' : 'Nobody has offered yet.';
  if (r.about_person_id) return 'A message for you';
  if (r.status === 'claimed') return 'Someone has picked it up';
  return `Sent ${whenWords(r.created_at, h.zone)}. Nobody has picked it up yet.`;
}

function PickDuty({ h, me, onPick }: { h: House; me: Me; onPick: (d: Duty) => void }) {
  const upcoming = h.duties
    .filter((d) => d.person_id === me.personId && d.on_date >= h.today && d.published_at)
    .sort((a, b) => (a.on_date + (a.starts_at ?? '99')).localeCompare(b.on_date + (b.starts_at ?? '99')));
  if (upcoming.length === 0)
    return <p className="m-0 text-t4 text-body">You have nothing coming up in the next three weeks.</p>;
  return (
    <>
      <p className="m-0 mb-3 text-t4 text-body">Pick the one you cannot do.</p>
      <Card>
        {upcoming.map((d) => (
          <Row
            key={d.id}
            title={typeOf(h, d)?.name ?? 'Duty'}
            meta={`${niceDay(d.on_date)}${d.starts_at ? ` ${d.starts_at.slice(0, 5)}` : ''}`}
            chevron
            onClick={() => onPick(d)}
          />
        ))}
      </Card>
    </>
  );
}

const PLACES = ['My room', 'A bathroom', 'Kitchenette', 'Laundry', 'Common room', 'Somewhere else'];
const HOURS = Array.from({ length: 16 }, (_, i) => `${String(i + 7).padStart(2, '0')}:00`);
const MEAL_NAMES = ['Breakfast', 'Lunch', 'Dinner'];

function AskForm({
  client,
  me,
  h,
  form,
  busy,
  run,
  onDone,
}: {
  client: SupabaseClient;
  me: Me;
  h: House;
  form: Exclude<Form, 'duty'>;
  busy: boolean;
  run: (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
  onDone: () => void;
}) {
  const [text, setText] = useState('');
  const [where, setWhere] = useState(PLACES[0]!);
  const [day, setDay] = useState<Day>(form === 'meal' ? h.today : addDays(h.today, 1));
  const [from, setFrom] = useState('10:00');
  const [back, setBack] = useState('12:00');
  const [meal, setMeal] = useState('Dinner');
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null);
  const [photoProblem, setPhotoProblem] = useState(false);
  const photo = shot?.blob ?? null;
  const preview = shot?.url ?? null;
  // The preview link is freed when the photo changes or the window closes.
  useEffect(() => () => void (shot && URL.revokeObjectURL(shot.url)), [shot]);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setPhotoProblem(false);
    try {
      const blob = await shrinkPhoto(file);
      setShot({ blob, url: URL.createObjectURL(blob) });
    } catch {
      setPhotoProblem(true);
    }
  };
  const week = Array.from({ length: 7 }, (_, i) => addDays(h.today, form === 'meal' ? -i : i));

  const send = () => {
    const body = text.trim();
    const [kind, subject, done] =
      form === 'broken'
        ? ([
            'broken',
            `${where}: ${body}`.slice(0, 120),
            'Sent to housekeeping. It is in Help if you want to follow it.',
          ] as const)
        : form === 'car'
          ? ([
              'car',
              `The car, ${niceDay(day)}, ${from} to ${back}`,
              'Asked. You will hear back in Help.',
            ] as const)
          : form === 'meal'
            ? ([
                'meal_feedback',
                `${meal}, ${niceDay(day)}`,
                'Sent to housekeeping. It is in Help if you want to follow it.',
              ] as const)
            : (['other', body.slice(0, 60), 'Sent. It is in Help if you want to follow it.'] as const);
    void run(
      () => ask(client, me.accountId, kind, subject, body, form === 'broken' ? photo : null),
      done,
    ).then((ok) => ok && onDone());
  };

  return (
    <>
      {form === 'car' && (
        <p className="m-0 mb-1 text-t4 text-body">
          The college car is for college business and the odd errand. The dean decides, and you see her answer
          here.
        </p>
      )}
      {form === 'broken' && (
        <>
          <Label>Where</Label>
          <Chips label="Where" items={PLACES} value={where} onPick={setWhere} />
        </>
      )}
      {(form === 'car' || form === 'meal') && (
        <>
          <Label>{form === 'car' ? 'Which day' : 'Which meal'}</Label>
          <Chips label="Day" items={week} value={day} onPick={setDay} word={niceDay} />
        </>
      )}
      {form === 'meal' && <Chips label="Meal" items={MEAL_NAMES} value={meal} onPick={setMeal} />}
      {form === 'car' && (
        <>
          <Label>From</Label>
          <Chips label="From" items={HOURS.slice(0, -1)} value={from} onPick={setFrom} />
          <Label>Back by</Label>
          <Chips label="Back by" items={HOURS.filter((t) => t > from)} value={back} onPick={setBack} />
        </>
      )}
      <Label htmlFor="ask-text">
        {form === 'broken'
          ? 'What is wrong'
          : form === 'car'
            ? 'What for'
            : form === 'meal'
              ? 'What would you like to say?'
              : 'What is it about?'}
      </Label>
      <textarea
        id="ask-text"
        className={fieldClass}
        rows={form === 'car' ? 2 : 4}
        maxLength={2000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={
          form === 'broken'
            ? 'The shower will not drain'
            : form === 'car'
              ? 'Picking up the retreat supplies'
              : form === 'meal'
                ? 'The curry was great. Could we have it again?'
                : ''
        }
      />
      {form === 'other' && (
        <Hint>
          It goes to the office. Anything about how you are: talk to the dean in person. Sexual misconduct or
          gendered violence: the UNSW portal in House, Who to ask. Neither goes through this app.
        </Hint>
      )}
      {form === 'broken' && (
        <>
          <Label>A photo helps, if you have one</Label>
          <div className="mt-[6px] flex flex-wrap items-center gap-[6px]">
            <label className="flex min-h-[42px] cursor-pointer items-center rounded-chip border border-rule bg-paper px-[11px] py-2 text-t4">
              {photo ? 'Change photo' : 'Add a photo'}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label={photo ? 'Change photo' : 'Add a photo'}
                onChange={(e) => void pick(e.target.files?.[0])}
              />
            </label>
            {photo && (
              <Chip on={false} onClick={() => setShot(null)}>
                Remove
              </Chip>
            )}
          </div>
          {photo && preview && (
            <img
              src={preview}
              alt="Your photo"
              className="mt-2 block max-h-[140px] rounded-box border border-rule"
            />
          )}
          {photoProblem && <Hint>That photo could not be read. Try another, or send without one.</Hint>}
        </>
      )}
      <Hint>
        {form === 'broken' || form === 'meal'
          ? 'Goes to housekeeping with your name on it, so she can reply to you here.'
          : 'You will see it here with whatever comes back.'}
      </Hint>
      <Buttons className="mt-4">
        <Button disabled={!text.trim() || (form === 'car' && back <= from) || busy} onClick={send}>
          {form === 'car' ? 'Ask' : 'Send'}
        </Button>
      </Buttons>
    </>
  );
}

function Chips<T extends string>({
  label,
  items,
  value,
  onPick,
  word,
}: {
  label: string;
  items: T[];
  value: T;
  onPick: (v: T) => void;
  word?: (v: T) => string;
}) {
  return (
    <div className="mt-[6px] flex flex-wrap gap-[6px]" role="group" aria-label={label}>
      {items.map((v) => (
        <Chip key={v} on={value === v} onClick={() => onPick(v)}>
          {word ? word(v) : v}
        </Chip>
      ))}
    </div>
  );
}
