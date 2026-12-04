import { useState } from 'react';
import type { ScreenProps } from '../../registry.ts';
import { Button, Buttons, Seg, Title } from '../../../components/Controls.tsx';
import { useRun } from '../../resident/useRun.ts';
import { staffRefusal, useStaff } from './data.ts';
import { PeopleAdmin } from './People.tsx';
import { NoticesAdmin } from './Notices.tsx';
import { EventsAdmin, GuidesAdmin, HouseRules } from './Content.tsx';

/* Office House (prototype `StaffHouse`): people and invitations, notices, guides, house rules.
   Committee Events and Board (prototype `HCEvents`, `HCBoard`). */

function useStaffScreen(client: ScreenProps['client']) {
  const { data, failed, reload } = useStaff(client);
  const { run, busy } = useRun(reload, staffRefusal);
  return { s: data, failed, reload, run, busy };
}

function Loading({
  eyebrow,
  failed,
  reload,
}: {
  eyebrow: string;
  failed: boolean;
  reload: () => Promise<boolean>;
}) {
  return (
    <>
      <Title eyebrow={eyebrow} title={failed ? 'Cannot connect' : eyebrow} />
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

type OfficeView = 'people' | 'notices' | 'guides' | 'rules';
const OFFICE_HEADS: Record<OfficeView, string> = {
  people: 'Who is in the house.',
  notices: 'What the house is told.',
  guides: 'How things work here.',
  rules: 'House rules.',
};

export function OfficeHouse({ client, me }: ScreenProps) {
  const { s, failed, reload, run, busy } = useStaffScreen(client);
  const [view, setView] = useState<OfficeView>('people');
  if (!s) return <Loading eyebrow="House" failed={failed} reload={reload} />;
  return (
    <>
      <Title eyebrow="House" title={OFFICE_HEADS[view]} />
      <div className="mt-gin">
        <Seg
          label="House"
          value={view}
          onChange={setView}
          options={[
            { value: 'people', label: 'People' },
            { value: 'notices', label: 'Notices' },
            { value: 'guides', label: 'Guides' },
            { value: 'rules', label: 'House rules' },
          ]}
        />
      </div>
      {view === 'people' && <PeopleAdmin client={client} s={s} run={run} busy={busy} />}
      {view === 'notices' && <NoticesAdmin client={client} me={me} s={s} run={run} busy={busy} />}
      {view === 'guides' && <GuidesAdmin client={client} s={s} run={run} busy={busy} />}
      {view === 'rules' && <HouseRules client={client} s={s} run={run} busy={busy} />}
    </>
  );
}

export function StaffEvents({ client, me }: ScreenProps) {
  const { s, failed, reload, run, busy } = useStaffScreen(client);
  if (!s) return <Loading eyebrow="Events" failed={failed} reload={reload} />;
  return <EventsAdmin client={client} me={me} s={s} run={run} busy={busy} />;
}

export function CommitteeEvents(props: ScreenProps) {
  return (
    <>
      <Title
        eyebrow="Events"
        title="What the committee puts on."
        lede="Residents see these in their diary and say if they are coming."
      />
      <StaffEvents {...props} />
    </>
  );
}

export function CommitteeBoard({ client, me }: ScreenProps) {
  const { s, failed, reload, run, busy } = useStaffScreen(client);
  if (!s) return <Loading eyebrow="Board" failed={failed} reload={reload} />;
  return (
    <>
      <Title
        eyebrow="Board"
        title="What the house is told."
        lede="Notices come down by themselves on the date you pick."
      />
      <NoticesAdmin client={client} me={me} s={s} run={run} busy={busy} />
    </>
  );
}

export function StaffNotices({ client, me }: ScreenProps) {
  const { s, failed, reload, run, busy } = useStaffScreen(client);
  if (!s) return <Loading eyebrow="Notices" failed={failed} reload={reload} />;
  return <NoticesAdmin client={client} me={me} s={s} run={run} busy={busy} />;
}
