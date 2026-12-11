import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from '../registry.ts';
import type { Me } from '../../auth/me.ts';
import {
  Button,
  Buttons,
  Chip,
  Empty,
  fieldClass,
  Hint,
  Label,
  Seg,
  Title,
} from '../../components/Controls.tsx';
import { DatePick, TimePick } from '../../components/DatePick.tsx';
import { Select } from '../../components/Select.tsx';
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
  meal: 'About a meal',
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
    ["I can't do my duty", 'The house is asked to cover it.', () => form.show('duty')],
    ["I'll be away for a few days", 'Takes you off the kitchen count.', () => navigate('/meals/away')],
    ['Can I bring a friend to a meal?', 'Housekeeping confirms it.', () => navigate('/meals/guest')],
    ['Something is broken', 'Goes to housekeeping.', () => form.show('broken')],
    ['Can I use the car?', 'The dean says yes or no.', () => form.show('car')],
    ['Something about a meal', 'Goes to housekeeping and the cook.', () => form.show('meal')],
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
        lede="Pick one. Every reply comes back here."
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
    return r.status === 'offered' ? 'Someone offered. Waiting to confirm.' : 'Nobody has offered yet.';
  if (r.about_person_id) return 'A message for you';
  if (r.status === 'claimed') return 'Someone has picked it up';
  return `Sent ${whenWords(r.created_at, h.zone)}. Not picked up yet.`;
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
const MEAL_NAMES = ['Breakfast', 'Lunch', 'Dinner'] as const;
/** Feedback reaches back two weeks: older than that, the kitchen cannot do much with it. */
const FEEDBACK_DAYS = 14;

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
  const [meal, setMeal] = useState<(typeof MEAL_NAMES)[number]>('Dinner');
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
        <p className="m-0 mb-1 text-t4 text-body">For college business and the odd errand.</p>
      )}
      {form === 'broken' && (
        <>
          <Label>Where</Label>
          <div className="mt-[6px]">
            <Select
              label="Where"
              value={where}
              options={PLACES.map((p) => ({ value: p, label: p }))}
              onChange={setWhere}
            />
          </div>
        </>
      )}
      {form === 'meal' && (
        <>
          <Label>Which day</Label>
          <div className="mt-[6px]">
            <DatePick
              label="Which day"
              value={day}
              today={h.today}
              back={FEEDBACK_DAYS}
              onPick={(d) => d && setDay(d)}
            />
          </div>
          <Label>Which meal</Label>
          <div className="mt-[6px]">
            <Seg
              label="Which meal"
              value={meal}
              onChange={setMeal}
              options={MEAL_NAMES.map((m) => ({ value: m, label: m }))}
            />
          </div>
        </>
      )}
      {form === 'car' && (
        <>
          <Label>Which day</Label>
          <div className="mt-[6px]">
            <DatePick
              label="Which day"
              value={day}
              today={h.today}
              days={60}
              onPick={(d) => d && setDay(d)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>From</Label>
              <div className="mt-[6px]">
                <TimePick
                  label="From"
                  value={from}
                  onPick={(t) => (setFrom(t), t >= back && setBack(later(t)))}
                />
              </div>
            </div>
            <div>
              <Label>Back by</Label>
              <div className="mt-[6px]">
                <TimePick label="Back by" value={back} after={from} onPick={setBack} />
              </div>
            </div>
          </div>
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
        <>
          <Hint>How you are: talk to the dean in person.</Hint>
          <Hint>Misconduct: the UNSW portal, under House.</Hint>
        </>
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
          {photoProblem && <Hint>That photo did not work. Try another.</Hint>}
        </>
      )}
      <Hint>
        {form === 'broken' || form === 'meal'
          ? 'Housekeeping replies to you here.'
          : 'Replies come back here.'}
      </Hint>
      <Buttons className="mt-4">
        <Button disabled={!text.trim() || (form === 'car' && back <= from) || busy} onClick={send}>
          {form === 'car' ? 'Ask' : 'Send'}
        </Button>
      </Buttons>
    </>
  );
}

/** An hour after a time, for "back by" (at most 23:00). */
const later = (t: string) => {
  const h = Math.min(Number(t.slice(0, 2)) + 1, 23);
  return `${String(h).padStart(2, '0')}:${t.slice(3, 5)}`;
};
