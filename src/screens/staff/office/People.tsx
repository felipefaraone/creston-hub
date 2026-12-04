import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Button, Buttons, Chip, fieldClass, Hint, Label, Note, Seg } from '../../../components/Controls.tsx';
import { Card, Row } from '../../../components/Row.tsx';
import { Group } from '../../../components/Group.tsx';
import { Face } from '../../../components/Face.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useSheet } from '../../../components/useSheet.ts';
import { DIETS, KIND_WORD, must, type StaffData } from './data.ts';
import type { Person } from '../../house/houseData.ts';

/* The office's people (prototype `StaffHouse`, People): who is in the house, invitations, and
   leaving. Inviting replaces the SQL used until M3. Marking someone as left is deactivation
   (doc 05 §5): she loses access at once and her future duties, laundry and devices are cleared.
   Room and mobile are private details (doc 05 §3): only the office and housekeeping see them. */

type Run = (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
type Filter = 'residents' | 'staff' | 'left';

const KINDS: [string, string][] = [
  ['resident', 'Resident'],
  ['admin', 'Office'],
  ['housekeeping', 'Housekeeping'],
  ['cook', 'Cook'],
  ['committee', 'House Committee'],
];

export function PeopleAdmin({
  client,
  s,
  run,
  busy,
}: {
  client: SupabaseClient;
  s: StaffData;
  run: Run;
  busy: boolean;
}) {
  const [filter, setFilter] = useState<Filter>('residents');
  const person = useSheet<string>();
  const invite = useSheet<'new'>();
  const kindOf = (p: Person) =>
    s.accounts.find((a) => a.person_id === p.id)?.kind ??
    s.invitations.find((i) => i.person_id === p.id && !i.accepted_at)?.kind;
  const list = s.people.filter((p) =>
    filter === 'left'
      ? !p.active
      : p.active && (filter === 'residents' ? kindOf(p) === 'resident' : kindOf(p) !== 'resident'),
  );
  const line = (p: Person) => {
    const d = s.details.find((x) => x.person_id === p.id);
    const c = s.corridors.find((x) => x.id === p.corridor_id);
    const waiting = s.invitations.some((i) => i.person_id === p.id && !i.accepted_at);
    return [
      filter === 'staff' ? KIND_WORD[kindOf(p) ?? ''] : null,
      c?.name,
      d?.room ? `room ${d.room}` : null,
      waiting ? 'invited, not signed in yet' : null,
    ]
      .filter(Boolean)
      .join(' · ');
  };
  const committee =
    s.accounts.some((a) => a.kind === 'committee') ||
    s.invitations.some((i) => i.kind === 'committee' && !i.accepted_at);
  const current = s.people.find((p) => p.id === person.subject);
  return (
    <>
      <Buttons className="mt-gin">
        <Button onClick={() => invite.show('new')}>Invite someone</Button>
      </Buttons>
      {!committee && <Hint>The House Committee login has not been invited yet.</Hint>}
      {s.photos.length > 0 && <PhotosToApprove client={client} s={s} run={run} busy={busy} />}
      <div className="mt-gin">
        <Seg
          label="People"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'residents', label: 'Residents' },
            { value: 'staff', label: 'Staff' },
            { value: 'left', label: 'Left' },
          ]}
        />
      </div>
      <div className="mt-gin">
        {list.length === 0 ? (
          <p className="m-0 text-t4 text-mute">Nobody here.</p>
        ) : (
          <Card>
            {list.map((p) => (
              <Row
                key={p.id}
                lead={<Face name={p.full_name} path={p.photo_path} colour={colourOf(s, p)} />}
                title={p.full_name}
                subtitle={line(p)}
                chevron
                onClick={() => person.show(p.id)}
              />
            ))}
          </Card>
        )}
      </div>
      <Sheet open={invite.open} title="Invite someone" onClose={invite.close}>
        {invite.subject && <InviteForm client={client} run={run} busy={busy} onDone={invite.close} />}
      </Sheet>
      <Sheet open={person.open} title={current?.full_name ?? ''} onClose={person.close}>
        {current && (
          <PersonEditor
            key={current.id}
            client={client}
            s={s}
            p={current}
            run={run}
            busy={busy}
            onDone={person.close}
          />
        )}
      </Sheet>
    </>
  );
}

function InviteForm({
  client,
  run,
  busy,
  onDone,
}: {
  client: SupabaseClient;
  run: Run;
  busy: boolean;
  onDone: () => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [kind, setKind] = useState('resident');
  const committee = kind === 'committee';
  return (
    <>
      <Label>Who</Label>
      <div className="mt-[6px] flex flex-wrap gap-[6px]" role="group" aria-label="Kind">
        {KINDS.map(([k, l]) => (
          <Chip key={k} on={kind === k} onClick={() => setKind(k)}>
            {l}
          </Chip>
        ))}
      </div>
      {!committee && (
        <>
          <Label htmlFor="inv-name">Full name, as on the college record</Label>
          <input
            id="inv-name"
            className={fieldClass}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </>
      )}
      <Label htmlFor="inv-email">Email</Label>
      <input
        id="inv-email"
        type="email"
        autoCapitalize="none"
        className={fieldClass}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <Hint>
        {committee
          ? 'One shared login for the committee. Hand it over to the new committee each year.'
          : 'She signs in with this email and a code, no password. Nothing is sent until she opens the app.'}
      </Hint>
      <Buttons className="mt-4">
        <Button
          disabled={(!committee && !name.trim()) || !/^\S+@\S+\.\S+$/.test(email.trim()) || busy}
          onClick={() =>
            void run(
              async () =>
                must(
                  await client.rpc('invite_member', {
                    email: email.trim().toLowerCase(),
                    full_name: committee ? 'House Committee' : name.trim(),
                    kind,
                  }),
                ),
              'Invited. She can sign in with her email now.',
            ).then((ok) => ok && onDone())
          }
        >
          Invite
        </Button>
      </Buttons>
    </>
  );
}

function PersonEditor({
  client,
  s,
  p,
  run,
  busy,
  onDone,
}: {
  client: SupabaseClient;
  s: StaffData;
  p: Person;
  run: Run;
  busy: boolean;
  onDone: () => void;
}) {
  const d = s.details.find((x) => x.person_id === p.id);
  const [room, setRoom] = useState(d?.room ?? '');
  const [day, setDay] = useState(p.birthday_day ? String(p.birthday_day) : '');
  const [month, setMonth] = useState(p.birthday_month ? String(p.birthday_month) : '');
  const [leaving, setLeaving] = useState(false);
  const roles = new Set(s.personRoles.filter((r) => r.person_id === p.id).map((r) => r.role_id));
  const diets = new Set(s.diets.filter((x) => x.person_id === p.id).map((x) => x.diet));
  const invitation = s.invitations.find((i) => i.person_id === p.id && !i.accepted_at);
  const resident = (s.accounts.find((a) => a.person_id === p.id)?.kind ?? invitation?.kind) === 'resident';

  const saveBasics = () =>
    void run(async () => {
      const dd = Number(day);
      const mm = Number(month);
      const birthday =
        day && month
          ? { birthday_day: dd, birthday_month: mm }
          : { birthday_day: null, birthday_month: null };
      must(await client.from('people').update(birthday).eq('id', p.id));
      must(
        await client
          .from('person_details')
          .upsert({ person_id: p.id, room: room.trim() || null }, { onConflict: 'person_id' }),
      );
    }, 'Saved.');

  return (
    <>
      <p className="m-0 font-mono text-t5 text-mute">
        {[d?.email, p.active ? null : 'Has left'].filter(Boolean).join(' · ')}
      </p>
      {invitation && <Note tone="wait">Invited as {KIND_WORD[invitation.kind]}, not signed in yet.</Note>}

      {p.active && (
        <>
          <Label>Corridor</Label>
          <div className="mt-[6px] flex flex-wrap gap-[6px]" role="group" aria-label="Corridor">
            {s.corridors.map((c) => (
              <Chip
                key={c.id}
                on={p.corridor_id === c.id}
                disabled={busy}
                onClick={() =>
                  void run(
                    async () =>
                      must(
                        await client
                          .from('people')
                          .update({ corridor_id: p.corridor_id === c.id ? null : c.id })
                          .eq('id', p.id),
                      ),
                    'Saved.',
                  )
                }
              >
                {c.name}
              </Chip>
            ))}
          </div>
          <Label htmlFor="p-room">Room</Label>
          <input
            id="p-room"
            className={fieldClass}
            maxLength={12}
            value={room}
            onChange={(e) => setRoom(e.target.value)}
          />
          <Label>Birthday, day and month only</Label>
          <div className="mt-[6px] grid grid-cols-2 gap-2">
            <input
              aria-label="Day"
              inputMode="numeric"
              className={fieldClass}
              placeholder="Day"
              value={day}
              onChange={(e) => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
            />
            <input
              aria-label="Month"
              inputMode="numeric"
              className={fieldClass}
              placeholder="Month"
              value={month}
              onChange={(e) => setMonth(e.target.value.replace(/\D/g, '').slice(0, 2))}
            />
          </div>
          <Buttons className="mt-3">
            <Button tiny disabled={busy} onClick={saveBasics}>
              Save
            </Button>
          </Buttons>

          <Label>Role tags</Label>
          <div className="mt-[6px] flex flex-wrap gap-[6px]" role="group" aria-label="Role tags">
            {s.roles.map((r) => (
              <Chip
                key={r.id}
                on={roles.has(r.id)}
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    must(
                      roles.has(r.id)
                        ? await client.from('person_roles').delete().eq('person_id', p.id).eq('role_id', r.id)
                        : await client.from('person_roles').insert({ person_id: p.id, role_id: r.id }),
                    ),
                  )
                }
              >
                {r.label}
              </Chip>
            ))}
          </div>
          <Hint>Tags show people in Who to ask. They never change what someone can do.</Hint>

          {resident && (
            <>
              <Label>Dietary code</Label>
              <div className="mt-[6px] flex flex-wrap gap-[6px]" role="group" aria-label="Dietary code">
                {DIETS.map(([k, l]) => (
                  <Chip
                    key={k}
                    on={diets.has(k)}
                    disabled={busy}
                    onClick={() =>
                      void run(async () =>
                        must(
                          diets.has(k)
                            ? await client.from('person_diets').delete().eq('person_id', p.id).eq('diet', k)
                            : await client.from('person_diets').insert({ person_id: p.id, diet: k }),
                        ),
                      )
                    }
                  >
                    {l}
                  </Chip>
                ))}
              </div>
              <Hint>A code only, never the reason. The kitchen sees it next to her name.</Hint>
            </>
          )}

          <div className="mt-6 border-t border-rule pt-4">
            {invitation && (
              <Buttons>
                <Button
                  kind="quiet"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      async () => must(await client.rpc('cancel_invitation', { invitation: invitation.id })),
                      'Invitation cancelled.',
                    ).then((ok) => ok && onDone())
                  }
                >
                  Cancel the invitation
                </Button>
              </Buttons>
            )}
            {!invitation &&
              (leaving ? (
                <Note tone="no">
                  {p.full_name} loses access at once. Her future duties, laundry and devices are cleared. Her
                  records stay for the retention period.
                  <Buttons className="mt-3">
                    <Button
                      tiny
                      disabled={busy}
                      onClick={() =>
                        void run(
                          async () =>
                            must(
                              await client
                                .from('people')
                                .update({ active: false, deactivated_at: new Date().toISOString() })
                                .eq('id', p.id),
                            ),
                          'Marked as left. Her access has ended.',
                        ).then((ok) => ok && onDone())
                      }
                    >
                      Yes, she has left
                    </Button>
                    <Button tiny kind="quiet" onClick={() => setLeaving(false)}>
                      Cancel
                    </Button>
                  </Buttons>
                </Note>
              ) : (
                <Buttons>
                  <Button kind="ghost" onClick={() => setLeaving(true)}>
                    She has left the college
                  </Button>
                </Buttons>
              ))}
          </div>
        </>
      )}
    </>
  );
}

const CORRIDOR_COLOUR: Record<string, string> = {
  yellow: 'var(--color-yellow)',
  red: 'var(--color-red)',
  blue: 'var(--color-blue)',
};

function colourOf(s: StaffData, p: Person): string {
  const c = s.corridors.find((x) => x.id === p.corridor_id);
  return c ? (CORRIDOR_COLOUR[c.colour] ?? 'var(--color-ink)') : 'var(--color-ink)';
}

/* Photos waiting for the office (M5). Yes puts it up for the house at once; no leaves her photo
   as it was. Either way the file she sent is removed by the nightly cleanup once it is not used. */
function PhotosToApprove({
  client,
  s,
  run,
  busy,
}: {
  client: SupabaseClient;
  s: StaffData;
  run: Run;
  busy: boolean;
}) {
  return (
    <Group title="Photos to approve">
      <Card>
        {s.photos.map((q) => {
          const p = s.people.find((x) => x.id === q.person_id);
          const name = p?.full_name ?? 'Someone';
          return (
            <div
              key={q.id}
              className="flex items-center gap-[13px] border-b border-line px-[15px] py-[13px] last:border-b-0"
            >
              <Face name={name} path={q.storage_path} size={72} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-t3 font-semibold">{name}</div>
                <div className="mt-[3px] text-t4 text-mute">
                  A clear face, and nothing you would not hang in the hall.
                </div>
                <Buttons className="mt-2">
                  <Button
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
                  </Button>
                  <Button
                    tiny
                    kind="quiet"
                    disabled={busy}
                    aria-label={`Do not use the photo of ${name}`}
                    onClick={() =>
                      void run(
                        async () => must(await client.rpc('review_photo', { queued: q.id, approve: false })),
                        'Not used. Tell her why, if it helps.',
                      )
                    }
                  >
                    Not this one
                  </Button>
                </Buttons>
              </div>
            </div>
          );
        })}
      </Card>
    </Group>
  );
}
