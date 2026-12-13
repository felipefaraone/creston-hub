import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Me } from '../../auth/me.ts';
import { Button, Buttons, fieldClass, Hint, Label } from '../../components/Controls.tsx';
import {
  accountName,
  called,
  fullName,
  personOf,
  staffName,
  type House,
  type Message,
  type Request,
  staffStarted,
} from './data.ts';
import { claim, close, confirmCover, PHOTO_BUCKET, sendMessage, withdrawRequest } from './actions.ts';
import { whenWords } from './requestWords.ts';
import { StatusChip } from './StatusChip.tsx';

/* One request and its conversation (prototype `ReqSheet`). Staff take it on, reply and close;
   for cover they confirm whoever offered. The resident adds to it or withdraws while it is open.
   The conversation is only for the asker and staff (doc 15). */

type Run = (write: () => Promise<unknown>, done?: string) => Promise<boolean>;

export function RequestSheet({
  client,
  me,
  h,
  r,
  run,
  busy,
  onDone,
}: {
  client: SupabaseClient;
  me: Me;
  h: House;
  r: Request;
  run: Run;
  busy: boolean;
  onDone: () => void;
}) {
  const staff = me.kind === 'admin' || me.kind === 'housekeeping';
  const [thread, setThread] = useState<Message[] | null>(null);
  const [text, setText] = useState('');
  const [round, setRound] = useState(0);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const closed = r.status === 'done' || r.status === 'declined' || r.status === 'withdrawn';
  const askerName = r.about_person_id
    ? fullName(personOf(h, r.about_person_id))
    : accountName(h, r.created_by);
  const duty = r.assignment_id ? h.duties.find((d) => d.id === r.assignment_id) : undefined;
  // Her account is gone: she has left, so a reply would reach nobody.
  const gone = askerName === 'Someone who has left';
  const first = askerName.split(' ')[0];

  useEffect(() => {
    let live = true;
    client
      .from('request_messages')
      .select('id, request_id, author, body, created_at')
      .eq('request_id', r.id)
      .order('created_at')
      .then(({ data }) => live && setThread((data as Message[] | null) ?? []));
    return () => {
      live = false;
    };
  }, [client, r.id, round]);

  // A private link that works for two minutes: the photo is never public (migration 18).
  useEffect(() => {
    if (!r.photo_path) return;
    let live = true;
    client.storage
      .from(PHOTO_BUCKET)
      .createSignedUrl(r.photo_path, 120)
      .then(({ data }) => live && setPhotoUrl(data?.signedUrl ?? null));
    return () => {
      live = false;
    };
  }, [client, r.photo_path]);

  const write = (fn: () => Promise<unknown>, done: string, then?: () => void) =>
    void run(fn, done).then((ok) => {
      if (!ok) return;
      setText('');
      setRound((n) => n + 1);
      then?.();
    });

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 text-t3 font-semibold tracking-[-0.012em]">{r.subject}</span>
        <StatusChip r={r} />
      </div>
      <p className="mt-[5px] mb-0 truncate font-mono text-t5 text-mute">
        {r.about_person_id
          ? `${accountName(h, r.created_by).split(' ')[0]} to ${first}`
          : `${askerName} to ${staffName(r.route_to).toLowerCase()}`}{' '}
        · {whenWords(r.created_at, h.zone)}
      </p>

      {/* Who has it, first, as a strip: the one decision before anything else (13 Dec). */}
      {staff && !closed && r.kind !== 'cover' && (
        <div className="mt-3 flex min-h-[52px] items-center justify-between gap-3 rounded-box bg-wash px-[13px] py-2">
          <span className="text-t4 text-body">
            {!r.owner && !staffStarted(r)
              ? 'Nobody has this yet.'
              : r.owner === me.accountId
                ? 'You have this one.'
                : r.owner
                  ? `${accountName(h, r.owner)} has this one.`
                  : 'Being handled.'}
          </span>
          {!r.owner && !staffStarted(r) && (
            <Button
              tiny
              disabled={busy}
              onClick={() => write(() => claim(client, me.accountId, r), 'It is yours now.')}
            >
              Take it on
            </Button>
          )}
        </div>
      )}

      {r.body && <Bubble who={r.about_person_id ? accountName(h, r.created_by) : askerName} text={r.body} />}
      {r.photo_path && photoUrl && (
        <img
          src={photoUrl}
          alt="Photo sent with the report"
          className="mt-3 block max-h-[220px] rounded-box border border-rule"
        />
      )}
      {(thread ?? []).map((m) => (
        <Bubble
          key={m.id}
          who={accountName(h, m.author)}
          when={whenWords(m.created_at, h.zone)}
          text={m.body}
        />
      ))}

      {r.kind === 'cover' && staff && r.status === 'offered' && r.covered_by_person_id && (
        <Buttons className="mt-4">
          <Button
            disabled={busy}
            onClick={() =>
              write(
                () => confirmCover(client, r),
                `Confirmed. The roster now shows ${called(personOf(h, r.covered_by_person_id))}, and both have been told.`,
                onDone,
              )
            }
          >
            Confirm {called(personOf(h, r.covered_by_person_id))} and update the roster
          </Button>
        </Buttons>
      )}
      {r.kind === 'cover' && staff && r.status === 'open' && (
        <Hint>
          The house has been asked. When someone offers, confirm her here.
          {duty ? ` Until then ${called(personOf(h, duty.person_id))} still has it.` : ''}
        </Hint>
      )}

      {!closed && (r.kind !== 'cover' || staff) && gone && staff && (
        <Hint>She has left, so a reply would reach nobody.</Hint>
      )}
      {!closed && (r.kind !== 'cover' || staff) && !(gone && staff) && (
        <>
          <Label htmlFor="reply">{staff ? `Reply to ${first}` : 'Add something'}</Label>
          <textarea
            id="reply"
            className={fieldClass}
            rows={3}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {/* Send belongs to the message, so it sits under it, on the right (13 Dec). */}
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-t5 text-mute">
              {staff ? 'Her lock screen only says there is a reply.' : ''}
            </span>
            <Button
              tiny
              disabled={!text.trim() || busy}
              onClick={() => write(() => sendMessage(client, me.accountId, r.id, text), 'Sent.')}
            >
              Send
            </Button>
          </div>
        </>
      )}

      {/* Ending it is a separate decision, so it has its own footer, apart from the reply. */}
      {staff && !closed && r.kind !== 'cover' && (
        <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
          {!staffStarted(r) && (
            <Button
              kind="quiet"
              tiny
              className="text-red"
              disabled={busy}
              onClick={() =>
                write(
                  async () => {
                    if (text.trim()) await sendMessage(client, me.accountId, r.id, text);
                    await close(client, r, 'declined');
                  },
                  gone ? 'Declined.' : 'Declined. She has been told.',
                  onDone,
                )
              }
            >
              {r.kind === 'car' ? 'Say no' : 'Decline'}
            </Button>
          )}
          <Button
            kind="quiet"
            tiny
            disabled={busy}
            onClick={() =>
              write(
                async () => {
                  if (text.trim()) await sendMessage(client, me.accountId, r.id, text);
                  await close(client, r, 'done');
                },
                gone ? 'Closed.' : 'Closed. She has been told.',
                onDone,
              )
            }
          >
            {r.kind === 'broken' ? 'Fixed, close it' : 'Done, close it'}
          </Button>
        </div>
      )}

      {!staff &&
        !closed &&
        r.created_by === me.accountId &&
        (r.status === 'open' || r.status === 'offered') && (
          <Buttons className="mt-3">
            <Button
              kind="quiet"
              disabled={busy}
              onClick={() => write(() => withdrawRequest(client, r), 'Withdrawn.', onDone)}
            >
              {r.kind === 'cover'
                ? 'Never mind, I can do it'
                : r.kind === 'guest'
                  ? 'Cancel the guest'
                  : 'Withdraw this'}
            </Button>
          </Buttons>
        )}
      {r.status === 'done' && <Hint>Closed. Nothing else to do.</Hint>}
      {r.status === 'declined' && <Hint>Declined. You can always send a new one.</Hint>}
      {r.status === 'withdrawn' && <Hint>Withdrawn. Nobody is working on it.</Hint>}
    </>
  );
}

function Bubble({ who, when, text }: { who: string; when?: string; text: string }) {
  return (
    <div className="mt-3 rounded-box border border-rule bg-wash px-[13px] py-[11px] text-t4 leading-[1.5] whitespace-pre-wrap">
      <span className="mb-[3px] block font-mono text-t6 tracking-[0.06em] text-mute uppercase">
        {who}
        {when ? ` · ${when}` : ''}
      </span>
      {text}
    </div>
  );
}
