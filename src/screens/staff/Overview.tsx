import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from '../registry.ts';
import { Button, Buttons, Empty, Hint, Seg, State, Title } from '../../components/Controls.tsx';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Tiles } from '../../components/Table.tsx';
import { Icon } from '../../components/Icon.tsx';
import { Face } from '../../components/Face.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { Confirm } from '../../components/Confirm.tsx';
import { navigate } from '../../shell/route.ts';
import { addDays, mondayOf } from '../../lib/meals.ts';
import { clockWords, longDate, niceDay } from '../../lib/dates.ts';
import { useNow } from '../resident/mealsData.ts';
import { useRun } from '../resident/useRun.ts';
import { deadlineSentences } from '../resident/mealCopy.ts';
import { neverSetUp, useKitchenData } from './kitchenData.ts';
import { useHouse, typeOf, accountName, called, personOf, staffStarted } from '../duties/data.ts';
import { StatusChip } from '../duties/StatusChip.tsx';
import { KIND_LABEL, whenWords } from '../duties/requestWords.ts';
import { must, staffRefusal, useStaff, type StaffData } from './office/data.ts';
import { digestText, whatsAppLink } from '../duties/digest.ts';
import type { House } from '../duties/data.ts';

/* Office Overview, ported from prototype v4.2 `Overview`: the date, one headline, five numbers,
   then what is hers, what nobody has picked up, and what nobody owns so somebody should look
   (PP3, PP4). Photos waiting on her, quick things, and the share to the house WhatsApp (005 §1).
   Nothing here is new data; each row opens the screen where the thing is done. */

export function Overview({ client, me }: ScreenProps) {
  const now = useNow();
  const house = useHouse(client, { week: 0, days: 14 });
  const staff = useStaff(client);
  const kitchen = useKitchenData(client, false);
  const { run, busy } = useRun(staff.reload, staffRefusal);
  const [looking, setLooking] = useState(false);
  const h = house.data;
  const s = staff.data;
  if (!h || !s) return <Title eyebrow="Overview" title="Overview" />;

  const open = h.requests.filter((r) => ['open', 'offered', 'claimed'].includes(r.status));
  const mine = open.filter((r) => r.owner === me.accountId);
  const offers = open.filter((r) => r.kind === 'cover' && r.status === 'offered' && r.route_to === 'admin');
  const free = open.filter((r) => !r.owner && !staffStarted(r) && !offers.includes(r));

  // Gaps: a day from today to Sunday with nobody on reception, or nobody on the night phone.
  const sunday = addDays(mondayOf(h.today), 6);
  const days: string[] = [];
  for (let d = h.today; d <= sunday; d = addDays(d, 1)) days.push(d);
  const office = h.types.filter((t) => t.key === 'reception' || t.key === 'night_phone');
  const gaps = office
    .flatMap((t) =>
      days
        .filter((d) => !h.duties.some((x) => x.duty_type_id === t.id && x.on_date === d))
        .map((d) => [t.name, d] as const),
    )
    // Soonest first: tonight's empty night phone matters more than Sunday's reception.
    .sort((a, b) => a[1].localeCompare(b[1]));
  const drafts = h.duties.filter(
    (d) =>
      ['reception', 'night_phone'].includes(typeOf(h, d)?.key ?? '') &&
      !d.published_at &&
      d.on_date >= h.today,
  );
  const notSetUp = kitchen.data ? neverSetUp(kitchen.data, kitchen.data.today) : [];
  const stale = s.guides.filter((g) => g.review_due_on < h.today);
  const invited = s.invitations.filter((i) => !i.accepted_at);
  const committee =
    s.accounts.some((a) => a.kind === 'committee') || invited.some((i) => i.kind === 'committee');
  const nothing =
    notSetUp.length + gaps.length + stale.length + drafts.length + invited.length === 0 && committee;

  const head =
    mine.length === 0
      ? free.length + offers.length === 0
        ? 'Nothing needs you.'
        : 'Nothing is yours yet.'
      : mine.length === 1
        ? 'One thing is yours.'
        : `${mine.length} things are yours.`;
  const from = (r: (typeof open)[number]) => accountName(h, r.created_by);

  return (
    <>
      <Title
        eyebrow={`${longDate(h.today)} · as at ${clockWords(now.toLocaleTimeString('en-GB', { timeZone: h.zone, hour: '2-digit', minute: '2-digit' }))}`}
        title={head}
        lede={
          free.length > 0
            ? `${free.length} ${free.length === 1 ? "request has nobody's name on it" : "requests have nobody's name on them"}.`
            : 'Everything open has somebody looking after it.'
        }
      />
      <div className="mt-gin">
        <Tiles
          items={[
            [mine.length, 'yours to answer'],
            [free.length + offers.length, 'nobody has picked up'],
            [gaps.length, "gaps in this week's roster"],
            [notSetUp.length, 'have not set up their meals'],
            [stale.length, 'guides out of date'],
          ]}
        />
      </div>
      <Hint>Counts for right now. {kitchen.data ? deadlineSentences(kitchen.data.settings) : ''}</Hint>

      <Group title="Yours">
        {mine.length === 0 ? (
          <Empty>You have not taken anything on. Pick something up below.</Empty>
        ) : (
          <Card>
            {mine.map((r) => (
              <Row
                key={r.id}
                stripe="var(--color-green)"
                title={r.subject}
                subtitle={`${from(r)} · ${whenWords(r.created_at, h.zone, now)}`}
                action={<StatusChip r={r} />}
                onClick={() => navigate(`/requests/${r.id}`)}
              />
            ))}
          </Card>
        )}
      </Group>

      <Group
        title="Nobody has picked these up"
        action={free.length > 0 ? 'See all requests' : undefined}
        onAction={() => navigate('/requests')}
      >
        {free.length === 0 && offers.length === 0 ? (
          <Empty>Everything has a name on it.</Empty>
        ) : (
          <Card>
            {offers.map((r) => (
              <Row
                key={r.id}
                title={`Confirm ${called(personOf(h, r.covered_by_person_id))} for ${r.subject.toLowerCase()}`}
                subtitle={`${from(r)} asked for cover and ${called(personOf(h, r.covered_by_person_id))} offered`}
                action={<State tone="wait">Confirm</State>}
                onClick={() => navigate(`/requests/${r.id}`)}
              />
            ))}
            {free.map((r) => (
              <Row
                key={r.id}
                title={r.subject}
                subtitle={`${from(r)} · ${KIND_LABEL[r.kind].toLowerCase()} · ${whenWords(r.created_at, h.zone, now)}`}
                action={<State>{r.kind === 'cover' ? 'Look' : 'Take it on'}</State>}
                onClick={() => navigate(`/requests/${r.id}`)}
              />
            ))}
          </Card>
        )}
      </Group>

      <Group title="Nobody owns these, so somebody should look">
        <Card>
          {notSetUp.length > 0 && (
            <Row
              title={`${notSetUp.length} ${notSetUp.length === 1 ? 'resident has' : 'residents have'} not set up their meals`}
              subtitle={`${notSetUp
                .slice(0, 4)
                .map((p) => p.nickname ?? p.full_name.split(' ')[0])
                .join(', ')} · the kitchen is not cooking for them`}
              action={<State>Look</State>}
              onClick={() => setLooking(true)}
            />
          )}
          {gaps.slice(0, 3).map(([name, d]) => (
            <Row
              key={`${name}${d}`}
              stripe="var(--color-warn)"
              title={`${name} on ${niceDay(d).split(' ')[0]} has nobody on it`}
              subtitle={niceDay(d)}
              action={<State>Fill it</State>}
              onClick={() => navigate('/schedule')}
            />
          ))}
          {drafts.length > 0 && (
            <Row
              title={`${drafts.length} ${drafts.length === 1 ? 'duty is' : 'duties are'} not published`}
              subtitle="Nobody else sees a duty until the week is published."
              action={<State>Publish</State>}
              onClick={() => navigate('/schedule')}
            />
          )}
          {stale.map((g) => (
            <Row
              key={g.id}
              title={`${g.title} is out of date`}
              subtitle={`Review was due ${niceDay(g.review_due_on)}`}
              action={<State>Review</State>}
              onClick={() => navigate('/house/guides')}
            />
          ))}
          {invited.length > 0 && (
            <Row
              title={`${invited.length} invited, not signed in yet`}
              subtitle="They sign in with their email and a code."
              action={<State>Look</State>}
              onClick={() => navigate('/house')}
            />
          )}
          {!committee && (
            <Row
              title="The House Committee login is not set up"
              subtitle="One shared login for events and the board."
              action={<State>Invite</State>}
              onClick={() => navigate('/house/team')}
            />
          )}
          {nothing && (
            <div className="px-[15px] py-[13px] text-t4 leading-[1.45] text-mute">Nothing to fix.</div>
          )}
        </Card>
      </Group>

      {s.photos.length > 0 && <PhotosWaiting client={client} s={s} run={run} busy={busy} />}

      <Group title="Quick things">
        <Card>
          <Row
            icon={<Icon n="bell" size={17} />}
            title="Post a notice"
            subtitle="The board. It must have a date to come down."
            chevron
            onClick={() => navigate('/house/post')}
          />
          <Row
            icon={<Icon n="chat" size={17} />}
            title="Message someone"
            subtitle="One resident at a time. She reads it under Help."
            chevron
            onClick={() => navigate('/requests/message')}
          />
        </Card>
      </Group>

      <HouseWhatsApp h={h} />

      <Sheet open={looking} title="Not set up for meals" onClose={() => setLooking(false)}>
        <p className="m-0 text-t4 text-body">
          These residents have no usual week and nothing marked for today, so the kitchen is not cooking for
          them. Most likely they have just arrived.
        </p>
        <div className="mt-gin">
          <Card>
            {notSetUp.map((p) => (
              <Row key={p.id} title={p.full_name} action={<State tone="wait">Nothing set</State>} />
            ))}
          </Card>
        </div>
        <Buttons className="mt-4">
          <Button onClick={() => navigate('/requests/message')}>Message a resident</Button>
        </Buttons>
      </Sheet>
    </>
  );
}

/* Photos waiting on the office (prototype, "Photos waiting on you"; H23). Yes puts it up for the
   house at once. No asks first: she is told it was not approved and what a good one looks like,
   never why this one failed, because that starts an argument rather than getting a better photo. */
function PhotosWaiting({
  client,
  s,
  run,
  busy,
}: {
  client: SupabaseClient;
  s: StaffData;
  run: (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
  busy: boolean;
}) {
  const [refusing, setRefusing] = useState<string | null>(null);
  const nameOf = (id: string) => s.people.find((x) => x.id === id)?.full_name ?? 'Someone';
  const refused = s.photos.find((q) => q.id === refusing);
  return (
    <Group title="Photos waiting on you">
      <Card>
        {s.photos.map((q) => {
          const name = nameOf(q.person_id);
          return (
            <Row
              key={q.id}
              lead={<Face name={name} path={q.storage_path} size={72} />}
              title={name}
              subtitle="Nobody in the house can see it yet."
              actions={[
                <Button
                  key="yes"
                  kind="quiet"
                  tiny
                  disabled={busy}
                  aria-label={`Approve the photo of ${name}`}
                  onClick={() =>
                    void run(
                      async () => must(await client.rpc('review_photo', { queued: q.id, approve: true })),
                      'Approved. The house sees it now.',
                    )
                  }
                >
                  Approve
                </Button>,
                <Button
                  key="no"
                  kind="quiet"
                  tiny
                  disabled={busy}
                  aria-label={`Do not use the photo of ${name}`}
                  onClick={() => setRefusing(q.id)}
                >
                  Not this one
                </Button>,
              ]}
            />
          );
        })}
      </Card>
      <Confirm
        open={!!refused}
        title="Not approve this photo?"
        label="Do not approve"
        busy={busy}
        onClose={() => setRefusing(null)}
        onYes={() => {
          const q = refused;
          if (!q) return;
          void run(
            async () => must(await client.rpc('review_photo', { queued: q.id, approve: false })),
            'Done. Her profile says it was not approved.',
          ).then(() => setRefusing(null));
        }}
      >
        {refused
          ? `${nameOf(refused.person_id)} sees that it was not approved and what a good one looks like. She is never told why this one failed.`
          : ''}
      </Confirm>
    </Group>
  );
}

/* The digest for the house WhatsApp group (change record 005 §1). The office sees exactly what
   will be sent before sharing it; WhatsApp then asks which chat. */
function HouseWhatsApp({ h }: { h: House }) {
  const [which, setWhich] = useState<'today' | 'tomorrow'>('today');
  const [copied, setCopied] = useState(false);
  const day = which === 'today' ? h.today : addDays(h.today, 1);
  const text = digestText(h, day, window.location.origin);
  return (
    <Group title="For the house WhatsApp">
      <Seg
        label="Which day"
        value={which}
        onChange={(v) => {
          setWhich(v);
          setCopied(false);
        }}
        options={[
          { value: 'today', label: 'Today' },
          { value: 'tomorrow', label: 'Tomorrow' },
        ]}
      />
      <div className="mt-2">
        <Card>
          <pre
            aria-label="Message to share"
            className="m-0 px-4 py-3 font-sans text-t4 whitespace-pre-wrap text-body"
          >
            {text ?? 'No duties published for that day yet.'}
          </pre>
        </Card>
      </div>
      {text && (
        <Buttons className="mt-2">
          <Button onClick={() => window.open(whatsAppLink(text), '_blank', 'noopener')}>
            Share to WhatsApp
          </Button>
          <Button
            kind="quiet"
            onClick={() =>
              navigator.clipboard.writeText(text).then(
                () => setCopied(true),
                () => setCopied(false),
              )
            }
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </Buttons>
      )}
    </Group>
  );
}
