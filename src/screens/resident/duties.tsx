import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Banner, BannerText } from '../../components/Banner.tsx';
import { Button, Buttons, fieldClass, Hint, Label } from '../../components/Controls.tsx';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { longDate } from '../../lib/dates.ts';
import { navigate } from '../../shell/route.ts';
import type { Me } from '../../auth/me.ts';
import {
  called,
  dayLabel,
  dutyWords,
  fullName,
  personOf,
  staffName,
  timeWords,
  typeOf,
  type Duty,
  type House,
  type Request,
  untimed,
} from '../duties/data.ts';
import { askForCover, offerCover, withdrawRequest } from '../duties/actions.ts';

/* Resident duties on Today (prototype `Today`, `DutySheet`; 003 §3). Cover: she asks, the house
   offers, whoever writes that roster confirms. The duty is hers until then. */

import { coverFor, LIVE, stripeFor } from './dutyHelpers.ts';

export type Run = (write: () => Promise<unknown>, done?: string) => Promise<boolean>;

/** Other residents' duties that need cover and she could take. */
export function CoverBanners({
  h,
  me,
  client,
  run,
  busy,
}: {
  h: House;
  me: Me;
  client: SupabaseClient;
  run: Run;
  busy: boolean;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const open = h.requests.filter(
    (r) => r.kind === 'cover' && r.status === 'open' && r.created_by !== me.accountId,
  );
  return (
    <>
      {open.map((r) => {
        const duty = h.duties.find((d) => d.id === r.assignment_id);
        if (!duty || duty.on_date < h.today) return null;
        const type = typeOf(h, duty);
        const who = called(personOf(h, duty.person_id));
        return (
          <Banner key={r.id} icon="swap" title={`${who} needs cover`}>
            <BannerText>{dutyWords(duty, type)}</BannerText>
            {asking === r.id ? (
              <>
                <BannerText>
                  You would be down for it. {staffName(type?.confirmed_by ?? 'admin')} confirms before the
                  roster changes.
                </BannerText>
                <Buttons className="mt-[11px]">
                  <Button
                    tiny
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => offerCover(client, r),
                        `Offered. ${staffName(type?.confirmed_by ?? 'admin')} confirms it.`,
                      ).then(() => setAsking(null))
                    }
                  >
                    Yes, offer to take it
                  </Button>
                  <Button tiny kind="quiet" onClick={() => setAsking(null)}>
                    Not now
                  </Button>
                </Buttons>
              </>
            ) : (
              <Buttons className="mt-[11px]">
                <Button tiny onClick={() => setAsking(r.id)}>
                  I can take it
                </Button>
              </Buttons>
            )}
          </Banner>
        );
      })}
    </>
  );
}

/** Rows for her duties on one day, for "Your day". */
export function DutyRows({
  h,
  me,
  day,
  onOpen,
}: {
  h: House;
  me: Me;
  day: string;
  onOpen: (d: Duty) => void;
}) {
  const rows = h.duties
    .filter((d) => d.person_id === me.personId && d.on_date === day)
    .sort((a, b) => (a.starts_at ?? '99').localeCompare(b.starts_at ?? '99'))
    .map((d) => {
      const cover = coverFor(h, d, me.accountId);
      return (
        <Row
          key={d.id}
          stripe={stripeFor(me)}
          at={d.starts_at ? d.starts_at.slice(0, 5) : untimed(h, d).at}
          title={typeOf(h, d)?.name ?? 'Duty'}
          subtitle={cover ? coverLine(h, cover) : (timeWords(d) ?? untimed(h, d).words)}
          chevron
          onClick={() => onOpen(d)}
        />
      );
    });
  return <>{rows}</>;
}

function coverLine(h: House, r: Request): string {
  if (r.status === 'open') return 'You asked for cover. Still yours until someone offers.';
  return `${called(personOf(h, r.covered_by_person_id))} offered. Still yours until it is confirmed.`;
}

/** The window for one of her duties: what it is, and cover. */
export function DutySheet({
  h,
  me,
  duty,
  client,
  run,
  busy,
  onDone,
  startAsking = false,
}: {
  h: House;
  me: Me;
  duty: Duty;
  client: SupabaseClient;
  run: Run;
  busy: boolean;
  onDone: () => void;
  /** Opened from Help's "I can't do my duty": straight to asking. */
  startAsking?: boolean;
}) {
  const [asking, setAsking] = useState(startAsking);
  const [why, setWhy] = useState('');
  const type = typeOf(h, duty);
  const confirmer = staffName(type?.confirmed_by ?? 'admin');
  const cover = coverFor(h, duty, me.accountId);
  const past = duty.on_date < h.today;
  // A cake she took herself she gives up herself, before the day (H15); any other duty goes
  // through cover.
  const ownCake = type?.key === 'cake' && duty.created_by === me.accountId && duty.on_date > h.today;

  return (
    <>
      <p className="m-0 font-mono text-t5 text-mute">
        {[longDate(duty.on_date), timeWords(duty) ?? (type?.key === 'cake' ? untimed(h, duty).words : null)]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {ownCake && !cover ? (
        <>
          <Hint>You took this one yourself, so you can give it up here until the day before.</Hint>
          <Buttons className="mt-3">
            <Button
              kind="quiet"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const q = await client.rpc('give_up_cake', { assignment: duty.id });
                  if (q.error) throw q.error;
                }, 'Given up. Someone else can take it.').then((ok) => ok && onDone())
              }
            >
              Give it up
            </Button>
          </Buttons>
        </>
      ) : cover ? (
        <>
          <div className="mt-[14px] rounded-box border border-rule bg-wash px-[13px] py-[11px] text-t4 leading-[1.5]">
            <span className="block font-mono text-t6 tracking-[0.1em] text-mute uppercase">Cover</span>
            {cover.status === 'open'
              ? `The house has been asked. Nobody has offered yet, so it is still yours. If nobody offers, ${confirmer.toLowerCase()} will sort it out.`
              : `${fullName(personOf(h, cover.covered_by_person_id))} offered. ${confirmer} is confirming it. Until then it is still yours.`}
          </div>
          {cover.status === 'open' && (
            <Buttons className="mt-3">
              <Button
                kind="quiet"
                disabled={busy}
                onClick={() =>
                  void run(() => withdrawRequest(client, cover), 'Withdrawn. It is still yours.').then(onDone)
                }
              >
                Never mind, I can do it
              </Button>
            </Buttons>
          )}
        </>
      ) : past ? null : !asking ? (
        <Buttons className="mt-[18px]">
          <Button kind="ghost" onClick={() => setAsking(true)}>
            I can't do this
          </Button>
        </Buttons>
      ) : (
        <>
          <Label htmlFor="cover-why">Why, briefly (optional)</Label>
          <input
            id="cover-why"
            className={fieldClass}
            value={why}
            maxLength={300}
            onChange={(e) => setWhy(e.target.value)}
            placeholder="Exam that afternoon"
          />
          <Hint>
            Everyone in the house is told and anyone can offer. Only {confirmer.toLowerCase()} sees why.{' '}
            {confirmer} confirms the first offer and the roster changes by itself. Until then the duty is
            still yours.
          </Hint>
          <Buttons className="mt-[14px]">
            <Button
              disabled={busy}
              onClick={() =>
                void run(
                  () => askForCover(client, me.accountId, duty, why),
                  'Asked. The house has been told.',
                ).then((ok) => ok && onDone())
              }
            >
              Ask for cover
            </Button>
          </Buttons>
        </>
      )}
    </>
  );
}

/** Who has the night phone tonight. Residents need the number after the doors close (P8). */
export function NightPhone({ h }: { h: House }) {
  const night = h.duties.find((d) => d.on_date === h.today && typeOf(h, d)?.key === 'night_phone');
  return (
    <Group title="Tonight">
      <Card>
        <Row
          title={
            night
              ? `${fullName(personOf(h, night.person_id))} is on the night phone`
              : 'Nobody is on the night phone yet'
          }
          subtitle="After the doors close, ring the night phone, never reception."
          action={
            h.nightPhone ? (
              <a
                className="inline-flex min-h-tap-sm items-center justify-center rounded-control border border-rule bg-paper px-[13px] text-t4 font-semibold text-body"
                href={`tel:${h.nightPhone.replace(/\s/g, '')}`}
              >
                Call
              </a>
            ) : undefined
          }
        />
      </Card>
    </Group>
  );
}

/** Her duties after today, within the week shown. */
export function LaterThisWeek({ h, me, onOpen }: { h: House; me: Me; onOpen: (d: Duty) => void }) {
  const later = h.duties
    .filter((d) => d.person_id === me.personId && d.on_date > h.today)
    .sort((a, b) => (a.on_date + (a.starts_at ?? '99')).localeCompare(b.on_date + (b.starts_at ?? '99')));
  if (later.length === 0) return null;
  return (
    <Group title="Later this week">
      <Card>
        {later.map((d) => {
          const cover = coverFor(h, d, me.accountId);
          return (
            <Row
              key={d.id}
              stripe={stripeFor(me)}
              title={typeOf(h, d)?.name ?? 'Duty'}
              subtitle={
                cover
                  ? coverLine(h, cover)
                  : typeOf(h, d)?.key === 'cake'
                    ? `${dayLabel(d.on_date, h.today)}, ${untimed(h, d).words.replace(/^For /, 'for ')}`
                    : dayLabel(d.on_date, h.today)
              }
              meta={d.starts_at ? d.starts_at.slice(0, 5) : undefined}
              chevron
              onClick={() => onOpen(d)}
            />
          );
        })}
      </Card>
    </Group>
  );
}

/** Her requests still waiting on someone. */
export function Waiting({ h, me }: { h: House; me: Me }) {
  const mine = h.requests.filter(
    (r) => r.created_by === me.accountId && r.kind !== 'cover' && LIVE.includes(r.status),
  );
  if (mine.length === 0) return null;
  return (
    <Group title="Waiting on someone" action="All in Help" onAction={() => navigate('/help')}>
      <Card>
        {mine.map((r) => (
          <Row
            key={r.id}
            title={r.subject}
            subtitle={
              r.status === 'claimed'
                ? `${staffName(r.route_to)} has picked it up`
                : 'Nobody has picked it up yet'
            }
            chevron
            onClick={() => navigate('/help')}
          />
        ))}
      </Card>
    </Group>
  );
}

/** Her standing chore for the term (003 §3). */
export function YourChore({ h, me }: { h: House; me: Me }) {
  const chore = h.chores.find(
    (c) => c.person_id === me.personId && c.starts_on <= h.today && h.today <= c.ends_on,
  );
  if (!chore) return null;
  return (
    <Group title="Your chore">
      <Card>
        <Row title={chore.title} subtitle="Yours for the term. No set day, just keep it in order." />
      </Card>
    </Group>
  );
}
