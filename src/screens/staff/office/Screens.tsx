import type { ScreenProps } from '../../registry.ts';
import { Button, Buttons, Title } from '../../../components/Controls.tsx';
import { useRun } from '../../resident/useRun.ts';
import { staffRefusal, useStaff } from './data.ts';
import { NoticesAdmin } from './Notices.tsx';
import { EventsAdmin } from './Content.tsx';
import { GoogleCalendar } from './GoogleCalendar.tsx';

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

/* The committee's Google Calendar, its own tab as in prototype v4.2 (`HCCal`). Since 13 Dec one
   connection card: what it does, its state and the next step; the how-to steps live in the window
   that links it. The address is the calendar's secret iCal address, kept where
   nobody can read it back (H24). */
export function CommitteeCalendar({ client }: ScreenProps) {
  const { s, failed, reload, run, busy } = useStaffScreen(client);
  if (!s) return <Loading eyebrow="House Committee" failed={failed} reload={reload} />;
  return (
    <>
      <Title
        eyebrow="House Committee"
        title="Keep using Google Calendar."
        lede="Link it once; its events reach the diary."
      />
      <GoogleCalendar client={client} zone={s.zone} run={run} busy={busy} />
    </>
  );
}

export function StaffNotices({ client, me }: ScreenProps) {
  const { s, failed, reload, run, busy } = useStaffScreen(client);
  if (!s) return <Loading eyebrow="Notices" failed={failed} reload={reload} />;
  return <NoticesAdmin client={client} me={me} s={s} run={run} busy={busy} />;
}
