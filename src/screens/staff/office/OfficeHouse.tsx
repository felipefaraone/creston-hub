import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from '../../registry.ts';
import { Button, Hint, IconActions, IconButton, Seg, State, Title } from '../../../components/Controls.tsx';
import { Card, Row } from '../../../components/Row.tsx';
import { Group } from '../../../components/Group.tsx';
import { Table } from '../../../components/Table.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { Confirm } from '../../../components/Confirm.tsx';
import { useSheet } from '../../../components/useSheet.ts';
import { linkedPart, navigate } from '../../../shell/route.ts';
import { useRun } from '../../resident/useRun.ts';
import { KIND_WORD, must, staffRefusal, useStaff, type StaffData } from './data.ts';
import { InviteForm, PersonEditor } from './People.tsx';
import { NoticesAdmin } from './Notices.tsx';
import { GuideEditor, GuidesAdmin, HouseRules } from './Content.tsx';
import type { Guide, Person } from '../../house/houseData.ts';

/* Office House, ported from prototype v4.2 `StaffHouse`: Residents, Staff and roles, House rules,
   Guides, Notices, Settling in. The prototype "admits" a resident into a room; the build invites
   her by email (L2), so "Admit someone" opens the invitation, and a resident who has not signed
   in yet shows as INVITED. Marking someone as left is deactivation (doc 05 §5).
   Room and mobile are private details (doc 05 §3): only the office and housekeeping see them. */

type Run = (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
/* Four parts so the control fits a phone (11 Dec): People (residents, then staff and roles),
   Notices, Guides (with the settling in list) and Rules. */
type View = 'people' | 'notices' | 'guides' | 'rules';
const VIEWS: { value: View; label: string }[] = [
  { value: 'people', label: 'People' },
  { value: 'notices', label: 'Notices' },
  { value: 'guides', label: 'Guides' },
  { value: 'rules', label: 'Rules' },
];
/** Older links still land in the right part. */
const OLD: Record<string, View> = {
  residents: 'people',
  team: 'people',
  settling: 'guides',
  post: 'notices',
};

export function OfficeHouse({ client, me }: ScreenProps) {
  const { data: s, failed, reload } = useStaff(client);
  const { run, busy } = useRun(reload, staffRefusal);
  // /house/guides and the like open that segment; /house/post opens Notices with the form up.
  const [link] = useState(linkedPart);
  const [view, setView] = useState<View>(
    VIEWS.find((v) => v.value === link)?.value ?? (link ? OLD[link] : undefined) ?? 'people',
  );
  useEffect(() => {
    if (link) navigate('/house', { replace: true });
  }, [link]);
  if (!s)
    return (
      <>
        <Title eyebrow="The house" title={failed ? 'Cannot connect' : 'The house.'} />
        {failed && (
          <div className="mt-5">
            <Button kind="quiet" tiny onClick={() => void reload()}>
              Try again
            </Button>
          </div>
        )}
      </>
    );
  const stale = s.guides.filter((g) => g.review_due_on < s.today).length;
  return (
    <>
      <Title
        eyebrow="The house"
        title={
          stale === 0
            ? 'Everything is current.'
            : stale === 1
              ? 'One guide needs a look.'
              : `${stale} guides need a look.`
        }
        lede="People, the board, guides and rules."
      />
      <div className="mt-gin">
        <Seg label="House" value={view} onChange={setView} options={VIEWS} />
      </div>
      {view === 'people' && (
        <>
          <Residents client={client} s={s} run={run} busy={busy} />
          <Team client={client} s={s} run={run} busy={busy} />
        </>
      )}
      {view === 'rules' && <HouseRules client={client} s={s} run={run} busy={busy} />}
      {view === 'guides' && (
        <>
          <GuidesAdmin client={client} s={s} run={run} busy={busy} />
          <Settling client={client} s={s} run={run} busy={busy} />
        </>
      )}
      {view === 'notices' && (
        <NoticesAdmin client={client} me={me} s={s} run={run} busy={busy} first={link === 'post'} />
      )}
    </>
  );
}

type Shared = { client: SupabaseClient; s: StaffData; run: Run; busy: boolean };

const kindOf = (s: StaffData, p: Person) =>
  s.accounts.find((a) => a.person_id === p.id)?.kind ??
  s.invitations.find((i) => i.person_id === p.id && !i.accepted_at)?.kind;
const invited = (s: StaffData, p: Person) =>
  s.invitations.some((i) => i.person_id === p.id && !i.accepted_at);
const status = (s: StaffData, p: Person, gone: string) =>
  !p.active ? (
    <State>{gone}</State>
  ) : invited(s, p) ? (
    <State tone="wait">Invited</State>
  ) : (
    <State tone="go">Here</State>
  );
/** On a phone only the unusual status shows; "here" is what most rows would say. */
const unusual = (s: StaffData, p: Person, gone: string) =>
  !p.active || invited(s, p) ? status(s, p, gone) : undefined;
const roomOf = (s: StaffData, p: Person) => s.details.find((d) => d.person_id === p.id)?.room ?? '';
const corridorOf = (s: StaffData, p: Person) => s.corridors.find((c) => c.id === p.corridor_id)?.name ?? '';
/** A resident tutor lives on her own corridor, so she is not shown as her own tutor (13 Dec). */
const tutorWords = (s: StaffData, p: Person) => {
  const t = tutorOf(s, p.corridor_id);
  return !t ? 'Not assigned' : t.id === p.id ? 'She is the tutor' : t.full_name;
};
/** "Ana, Bea and Cleo". */
const andWords = (xs: string[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
const byName = (a: Person, b: Person) => a.full_name.localeCompare(b.full_name);

/** The resident tutor of a corridor: whoever holds that role and lives on it. */
function tutorOf(s: StaffData, corridorId: string | null): Person | undefined {
  const role = s.roles.find((r) => r.key === 'tutor');
  if (!role || !corridorId) return undefined;
  const holders = new Set(s.personRoles.filter((r) => r.role_id === role.id).map((r) => r.person_id));
  return s.people.find((p) => p.active && holders.has(p.id) && p.corridor_id === corridorId);
}

/** One window for a person, shared by both tables. */
function PersonSheet({
  client,
  s,
  run,
  busy,
  sheet,
}: Shared & { sheet: ReturnType<typeof useSheet<string>> }) {
  const current = s.people.find((p) => p.id === sheet.subject);
  return (
    <Sheet open={sheet.open} title={current?.full_name ?? ''} onClose={sheet.close}>
      {current && (
        <PersonEditor
          key={current.id}
          client={client}
          s={s}
          p={current}
          run={run}
          busy={busy}
          onDone={sheet.close}
        />
      )}
    </Sheet>
  );
}

const rowClick = (open: () => void) => ({
  tabIndex: 0,
  className: 'cursor-pointer hover:bg-wash',
  onClick: open,
  onKeyDown: (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  },
});

function Residents({ client, s, run, busy }: Shared) {
  const person = useSheet<string>();
  const invite = useSheet<'new'>();
  const list = s.people
    .filter((p) => kindOf(s, p) === 'resident')
    .sort((a, b) => Number(b.active) - Number(a.active) || byName(a, b));
  return (
    <>
      <Group title="Living here" action="Admit someone" onAction={() => invite.show('new')}>
        <Table
          label="Residents"
          head={['Name', 'Room', 'Corridor', 'Resident tutor', 'Status']}
          phone={
            list.length === 0 ? (
              <Row title="Nobody yet. Admit the first resident." />
            ) : (
              list.map((p) => (
                <Row
                  key={p.id}
                  title={p.full_name}
                  free
                  subtitle={
                    [roomOf(s, p) && `Room ${roomOf(s, p)}`, corridorOf(s, p)].filter(Boolean).join(' · ') ||
                    'No room yet'
                  }
                  freeSubtitle
                  faded={!p.active}
                  action={unusual(s, p, 'Left')}
                  onClick={() => person.show(p.id)}
                />
              ))
            )
          }
        >
          {list.map((p) => (
            <tr key={p.id} {...rowClick(() => person.show(p.id))} style={{ opacity: p.active ? 1 : 0.45 }}>
              <td className="font-semibold">{p.full_name}</td>
              <td className="font-mono tabular-nums">{roomOf(s, p)}</td>
              <td>{corridorOf(s, p)}</td>
              <td className="text-mute">{tutorWords(s, p)}</td>
              <td>{status(s, p, 'Left')}</td>
            </tr>
          ))}
          {list.length === 0 && (
            <tr>
              <td colSpan={5} className="text-mute">
                Nobody yet. Admit the first resident.
              </td>
            </tr>
          )}
        </Table>
        <Hint>Marking someone as left signs her out at once.</Hint>
      </Group>
      <Sheet open={invite.open} title="Admit a resident" onClose={invite.close}>
        {invite.subject && (
          <InviteForm client={client} kinds={['resident']} run={run} busy={busy} onDone={invite.close} />
        )}
      </Sheet>
      <PersonSheet client={client} s={s} run={run} busy={busy} sheet={person} />
    </>
  );
}

function Team({ client, s, run, busy }: Shared) {
  const person = useSheet<string>();
  const invite = useSheet<'new'>();
  const holders = (roleId: string) => {
    const ids = new Set(s.personRoles.filter((r) => r.role_id === roleId).map((r) => r.person_id));
    return s.people.filter((p) => p.active && ids.has(p.id)).sort(byName);
  };
  const corridor = (p: Person) => s.corridors.find((c) => c.id === p.corridor_id)?.name;
  const rolesOf = (p: Person) =>
    s.personRoles
      .filter((r) => r.person_id === p.id)
      .map((r) => s.roles.find((x) => x.id === r.role_id)?.label)
      .filter(Boolean);
  const team = s.people
    .filter((p) => {
      const k = kindOf(s, p);
      return k !== undefined && k !== 'resident';
    })
    .sort((a, b) => Number(b.active) - Number(a.active) || byName(a, b));
  const committee = team.some((p) => kindOf(s, p) === 'committee' && p.active);
  return (
    <>
      <Group title="Who holds what" action="Add someone" onAction={() => invite.show('new')}>
        <Card>
          {s.roles.map((r) => {
            const hs = holders(r.id);
            return (
              <Row
                key={r.id}
                title={r.label}
                // One holder: her full name (and corridor, for a tutor). Several: first names only,
                // so the line never runs out of room (13 Dec); the residents list has who is where.
                subtitle={
                  hs.length === 0
                    ? 'Nobody holds this. Residents see nobody to ask.'
                    : hs.length === 1
                      ? r.key === 'tutor' && corridor(hs[0]!)
                        ? `${hs[0]!.full_name} · ${corridor(hs[0]!)}`
                        : hs[0]!.full_name
                      : andWords(hs.map((p) => p.full_name.split(' ')[0]!))
                }
                freeSubtitle
                action={hs.length === 0 ? <State tone="wait">Empty</State> : undefined}
              />
            );
          })}
        </Card>
        <Hint>Tap a name to give or take a role.</Hint>
      </Group>
      <Group title="The team">
        <Table
          label="The team"
          head={['Name', 'Login and roles', 'Email', 'Status']}
          phone={team.map((p) => (
            <Row
              key={p.id}
              title={p.full_name}
              free
              subtitle={[KIND_WORD[kindOf(s, p) ?? ''], ...rolesOf(p)].join(' · ')}
              freeSubtitle
              faded={!p.active}
              action={unusual(s, p, 'Gone')}
              onClick={() => person.show(p.id)}
            />
          ))}
        >
          {team.map((p) => (
            <tr key={p.id} {...rowClick(() => person.show(p.id))} style={{ opacity: p.active ? 1 : 0.45 }}>
              <td className="font-semibold">{p.full_name}</td>
              <td className="text-mute">{[KIND_WORD[kindOf(s, p) ?? ''], ...rolesOf(p)].join(' · ')}</td>
              <td className="text-mute">{s.details.find((d) => d.person_id === p.id)?.email ?? ''}</td>
              <td>{status(s, p, 'Gone')}</td>
            </tr>
          ))}
        </Table>
        {!committee && <Hint>No committee login yet. Invite one above.</Hint>}
      </Group>
      <Sheet open={invite.open} title="Add someone to the team" onClose={invite.close}>
        {invite.subject && (
          <InviteForm
            client={client}
            kinds={['admin', 'housekeeping', 'cook', 'committee']}
            run={run}
            busy={busy}
            onDone={invite.close}
          />
        )}
      </Sheet>
      <PersonSheet client={client} s={s} run={run} busy={busy} sheet={person} />
    </>
  );
}

/* Settling in (prototype, "The list every new resident gets" and "How the current intake is
   going"). A step is a guide marked as a settling in task (H17); residents tick it under House,
   Guides. Removing a step takes it off the list and keeps the guide. */
function Settling({ client, s, run, busy }: Shared) {
  const edit = useSheet<Guide | 'new'>();
  const remove = useSheet<Guide>();
  const steps = s.guides.filter((g) => g.settling_task);
  const residents = s.people.filter((p) => p.active && kindOf(s, p) === 'resident').sort(byName);
  const done = (p: Person) => new Set(s.ticks.filter((t) => t.person_id === p.id).map((t) => t.guide_id));
  return (
    <>
      <Group title="The list every new resident gets" action="Add a step" onAction={() => edit.show('new')}>
        <Card>
          {steps.map((g) => (
            <Row
              key={g.id}
              title={g.title}
              subtitle={g.body_md.split('\n')[0] ?? ''}
              action={
                <IconActions>
                  <IconButton icon="pencil" label={`Edit ${g.title}`} onClick={() => edit.show(g)} />
                  <IconButton
                    icon="trash"
                    danger
                    label={`Remove ${g.title}`}
                    disabled={busy}
                    onClick={() => remove.show(g)}
                  />
                </IconActions>
              }
            />
          ))}
          {steps.length === 0 && (
            <div className="px-[15px] py-[13px] text-t4 leading-[1.45] text-mute">
              No steps yet. Add the first one.
            </div>
          )}
        </Card>
        <Hint>Residents tick these off under House, Guides.</Hint>
      </Group>
      {steps.length > 0 && (
        <Group title="How the current intake is going">
          <Table
            label="Settling in progress"
            head={['Name', 'Room', { text: 'Done', right: true }, 'Still to do']}
            phone={residents.map((p) => {
              const d = done(p);
              const left = steps.filter((g) => !d.has(g.id));
              return (
                <Row
                  key={p.id}
                  title={p.full_name}
                  free
                  subtitle={left.length ? `Next: ${left[0]!.title}` : 'All done'}
                  freeSubtitle
                  meta={`${steps.length - left.length} of ${steps.length}`}
                />
              );
            })}
          >
            {residents.map((p) => {
              const d = done(p);
              const left = steps.filter((g) => !d.has(g.id));
              return (
                <tr key={p.id}>
                  <td className="font-semibold">{p.full_name}</td>
                  <td className="font-mono tabular-nums">
                    {s.details.find((x) => x.person_id === p.id)?.room ?? ''}
                  </td>
                  <td className="text-right font-mono font-medium tabular-nums">
                    {steps.length - left.length} of {steps.length}
                  </td>
                  <td className="text-mute">
                    {left
                      .map((g) => g.title)
                      .slice(0, 2)
                      .join(', ') || 'nothing'}
                  </td>
                </tr>
              );
            })}
          </Table>
        </Group>
      )}
      <Sheet
        open={edit.open}
        title={edit.subject === 'new' ? 'Add a step' : (edit.subject?.title ?? '')}
        onClose={edit.close}
      >
        {edit.subject && (
          <GuideEditor
            key={edit.subject === 'new' ? 'new' : edit.subject.id}
            client={client}
            s={s}
            g={edit.subject === 'new' ? null : edit.subject}
            step
            run={run}
            busy={busy}
            onDone={edit.close}
          />
        )}
      </Sheet>
      <Confirm
        open={remove.open}
        title="Remove this step?"
        label="Remove it"
        busy={busy}
        onClose={remove.close}
        onYes={() => {
          const g = remove.subject;
          if (!g) return;
          void run(
            async () => must(await client.from('guides').update({ settling_task: false }).eq('id', g.id)),
            'Removed from the list. The guide itself stays under Guides.',
          ).then(remove.close);
        }}
      >
        It comes off every resident's settling in list. The guide stays under Guides.
      </Confirm>
    </>
  );
}
