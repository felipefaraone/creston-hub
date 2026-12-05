import { useEffect, useState } from 'react';
import { linkedPart, navigate } from '../../shell/route.ts';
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
import { Card, Row } from '../../components/Row.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { useRun } from '../resident/useRun.ts';
import {
  accountName,
  fullName,
  houseRefusal,
  personOf,
  useHouse,
  type House,
  type Person,
  type Request,
  staffStarted,
} from '../duties/data.ts';
import { RequestSheet } from '../duties/RequestSheet.tsx';
import { StatusChip } from '../duties/StatusChip.tsx';
import { isClosed, KIND_LABEL, whenWords } from '../duties/requestWords.ts';

/* Requests inbox for the office and housekeeping (prototype `Requests`). Whoever takes one on puts
   her name on it, so nothing sits in the middle waiting for somebody else to notice. Housekeeping
   sees only her inbox (doc 15). Covers are confirmed here. */

type Filter = 'mine' | 'free' | 'open' | 'done';

const must = (q: { error: unknown }) => {
  if (q.error) throw q.error;
};

export function Requests({ client, me }: ScreenProps) {
  const { data: h, failed, reload } = useHouse(client, { days: 21 });
  const { run, busy } = useRun(reload, houseRefusal);
  const [filter, setFilter] = useState<Filter>('open');
  // /requests/<id> opens that request; /requests/message opens a new message (from Overview).
  const [link] = useState(linkedPart);
  const sheet = useSheet<string>(link && link !== 'message' ? link : null);
  const writing = useSheet<'message'>(link === 'message' ? 'message' : null);
  useEffect(() => {
    if (link) navigate('/requests', { replace: true });
  }, [link]);
  const hk = me.kind === 'housekeeping';

  if (!h) {
    return (
      <>
        <Title eyebrow="Requests" title={failed ? 'Cannot connect' : 'Requests'} />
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

  const inbox = h.requests.filter((r) => (hk ? r.route_to === 'housekeeping' : true));
  const open = inbox.filter((r) => !isClosed(r));
  const list =
    filter === 'mine'
      ? open.filter((r) => r.owner === me.accountId || (staffStarted(r) && r.created_by === me.accountId))
      : filter === 'free'
        ? open.filter((r) => !r.owner && !staffStarted(r))
        : filter === 'done'
          ? inbox.filter(isClosed)
          : open;
  const current = h.requests.find((r) => r.id === sheet.subject);

  return (
    <>
      <Title
        eyebrow="Requests"
        title={
          list.length === 0
            ? 'Nothing here.'
            : list.length === 1
              ? 'One request.'
              : `${list.length} requests.`
        }
        lede={
          hk
            ? 'Guests, meals, repairs and cover for kitchen shifts. Whoever takes one puts her name on it.'
            : 'Cover, the car, messages and anything else. Whoever takes one puts her name on it.'
        }
      />
      <div className="mt-gin">
        <Card>
          <Row
            title="Message a resident"
            subtitle="Her reply comes back here."
            chevron
            onClick={() => writing.show('message')}
          />
        </Card>
      </div>
      <div className="mt-gin">
        <Seg
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'mine', label: 'Mine' },
            { value: 'free', label: 'Nobody has these' },
            { value: 'open', label: 'All open' },
            { value: 'done', label: 'Finished' },
          ]}
        />
      </div>
      <div className="mt-gin">
        {list.length === 0 ? (
          <Empty>Nothing here.</Empty>
        ) : (
          <Card>
            {list.map((r) => (
              <Row
                key={r.id}
                title={r.subject}
                subtitle={line(h, r)}
                action={<StatusChip r={r} />}
                onClick={() => sheet.show(r.id)}
              />
            ))}
          </Card>
        )}
      </div>

      <Sheet
        open={sheet.open}
        title={current ? capital(KIND_LABEL[current.kind]) : 'Request'}
        onClose={sheet.close}
      >
        {current && (
          <RequestSheet
            client={client}
            me={me}
            h={h}
            r={current}
            run={run}
            busy={busy}
            onDone={sheet.close}
          />
        )}
      </Sheet>
      <Sheet open={writing.open} title="Message a resident" onClose={writing.close}>
        {writing.subject && (
          <MessageForm client={client} me={me} h={h} busy={busy} run={run} onDone={writing.close} />
        )}
      </Sheet>
    </>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function line(h: House, r: Request): string {
  const who = r.about_person_id
    ? `To ${fullName(personOf(h, r.about_person_id))}`
    : accountName(h, r.created_by);
  const extra =
    r.kind === 'cover'
      ? r.covered_by_person_id
        ? `${fullName(personOf(h, r.covered_by_person_id))} offered`
        : 'nobody has offered'
      : r.kind === 'car'
        ? 'for the dean'
        : r.owner
          ? `${accountName(h, r.owner)} has it`
          : null;
  return [who, extra, whenWords(r.created_at, h.zone)].filter(Boolean).join(' · ');
}

function MessageForm({
  client,
  me,
  h,
  busy,
  run,
  onDone,
}: {
  client: SupabaseClient;
  me: Me;
  h: House;
  busy: boolean;
  run: (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
  onDone: () => void;
}) {
  const [to, setTo] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const residents = h.accounts
    .filter((a) => a.kind === 'resident' && a.person_id)
    .map((a) => personOf(h, a.person_id))
    .filter((p): p is Person => !!p?.active)
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  return (
    <>
      <Label>To</Label>
      <div className="mt-[6px] flex flex-wrap gap-[6px]" role="group" aria-label="Resident">
        {residents.map((p) => (
          <Chip key={p.id} on={to === p.id} onClick={() => setTo(p.id)}>
            {fullName(p)}
          </Chip>
        ))}
      </div>
      <Label htmlFor="msg-subject">About</Label>
      <input
        id="msg-subject"
        className={fieldClass}
        value={subject}
        maxLength={80}
        placeholder="Your towels"
        onChange={(e) => setSubject(e.target.value)}
      />
      <Label htmlFor="msg-body">Message</Label>
      <textarea
        id="msg-body"
        className={fieldClass}
        rows={4}
        maxLength={2000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <Hint>She is told she has a message, without what it says. Her reply comes back to your Requests.</Hint>
      <Buttons className="mt-4">
        <Button
          disabled={!to || !subject.trim() || !body.trim() || busy}
          onClick={() =>
            void run(
              async () =>
                must(
                  await client.from('requests').insert({
                    kind: 'message',
                    status: 'open',
                    created_by: me.accountId,
                    about_person_id: to,
                    route_to: me.kind === 'housekeeping' ? 'housekeeping' : 'admin',
                    subject: subject.trim(),
                    body: body.trim(),
                  }),
                ),
              'Sent. She has been told.',
            ).then((ok) => ok && onDone())
          }
        >
          Send
        </Button>
      </Buttons>
    </>
  );
}
