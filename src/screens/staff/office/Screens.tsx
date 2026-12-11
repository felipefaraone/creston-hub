import type { ScreenProps } from '../../registry.ts';
import { Button, Buttons, Title } from '../../../components/Controls.tsx';
import { useRun } from '../../resident/useRun.ts';
import { staffRefusal, useStaff } from './data.ts';
import { NoticesAdmin } from './Notices.tsx';
import { EventsAdmin } from './Content.tsx';
import { GoogleCalendar } from './GoogleCalendar.tsx';
import { Card, Row } from '../../../components/Row.tsx';
import { Group } from '../../../components/Group.tsx';

/* Events for the office and the committee, the committee's Board, and housekeeping's notices
   (prototype `HCEvents`, `HCBoard`). The office's House is in OfficeHouse.tsx. */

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

export function StaffEvents({ client, me }: ScreenProps) {
  const { s, failed, reload, run, busy } = useStaffScreen(client);
  if (!s) return <Loading eyebrow="Events" failed={failed} reload={reload} />;
  return <EventsAdmin client={client} me={me} s={s} run={run} busy={busy} />;
}

export function CommitteeEvents(props: ScreenProps) {
  return (
    <>
      <Title eyebrow="House Committee" title="Socials and sport." lede="Every event goes in every diary." />
      <StaffEvents {...props} />
    </>
  );
}

export function CommitteeBoard({ client, me }: ScreenProps) {
  const { s, failed, reload, run, busy } = useStaffScreen(client);
  if (!s) return <Loading eyebrow="House Committee" failed={failed} reload={reload} />;
  return (
    <>
      <Title eyebrow="House Committee" title="The board." lede="Every notice comes down on its date." />
      <NoticesAdmin client={client} me={me} s={s} run={run} busy={busy} title="Up now" />
    </>
  );
}

/* The committee's Google Calendar, its own tab as in prototype v4.2 (`HCCal`): how it works in
   three steps, then the link. The address is the calendar's secret iCal address, kept where
   nobody can read it back (H24). */
export function CommitteeCalendar({ client }: ScreenProps) {
  const { s, failed, reload, run, busy } = useStaffScreen(client);
  if (!s) return <Loading eyebrow="House Committee" failed={failed} reload={reload} />;
  return (
    <>
      <Title
        eyebrow="House Committee"
        title="Keep using Google Calendar."
        lede="Connect it once; events flow in."
      />
      <Group title="How it works">
        <Card>
          <Row at="1" title="Paste its secret address" subtitle="Settings, Integrate calendar, iCal" />
          <Row at="2" title="Events appear in the app" subtitle="Private events stay out" />
          <Row at="3" title="It stays in step" subtitle="Checked hourly, never written back" />
        </Card>
      </Group>
      <GoogleCalendar client={client} zone={s.zone} run={run} busy={busy} />
    </>
  );
}

export function StaffNotices({ client, me }: ScreenProps) {
  const { s, failed, reload, run, busy } = useStaffScreen(client);
  if (!s) return <Loading eyebrow="Notices" failed={failed} reload={reload} />;
  return <NoticesAdmin client={client} me={me} s={s} run={run} busy={busy} />;
}
