import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Button, Buttons, fieldClass, Hint, Label } from '../../../components/Controls.tsx';
import { Card, Row } from '../../../components/Row.tsx';
import { Group } from '../../../components/Group.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { Confirm } from '../../../components/Confirm.tsx';
import { must } from './data.ts';

/* The committee's Google Calendar in the diary (M5, J4, H16). The calendar's secret address is
   given once and kept where nobody can read it from the app, not even whoever gave it: anyone
   holding it reads the whole calendar. Each hour the house's copy is brought in step. Events
   marked private in Google Calendar stay out. */

type Run = (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
type Status = { linked: boolean; pulled_at: string | null; pull_result: string | null };

const GOOGLE = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#\s]+\/[^/?#\s]+\/basic\.ics$/;

const when = (iso: string, zone: string) =>
  new Intl.DateTimeFormat('en-AU', {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

export function GoogleCalendar({
  client,
  zone,
  run,
  busy,
}: {
  client: SupabaseClient;
  zone: string;
  run: Run;
  busy: boolean;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [editing, setEditing] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [address, setAddress] = useState('');
  const refresh = useCallback(async () => {
    const { data } = await client.rpc('calendar_status');
    const row = (data as Status[] | null)?.[0];
    setStatus(row ?? { linked: false, pulled_at: null, pull_result: null });
  }, [client]);
  useEffect(() => {
    let live = true;
    void client.rpc('calendar_status').then(({ data }) => {
      const row = (data as Status[] | null)?.[0];
      if (live) setStatus(row ?? { linked: false, pulled_at: null, pull_result: null });
    });
    return () => {
      live = false;
    };
  }, [client]);
  if (!status) return null;
  const ok = GOOGLE.test(address.trim());
  const result = status.pulled_at
    ? `Last read ${when(status.pulled_at, zone)}: ${status.pull_result ?? ''}`
    : 'Read for the first time within the hour.';
  return (
    <Group title="Google Calendar">
      <Card>
        <Row
          title={status.linked ? 'Linked' : 'Not linked'}
          subtitle={
            status.linked
              ? result
              : 'Link the committee calendar and its events reach the diary by themselves.'
          }
        />
      </Card>
      <Buttons className="mt-2">
        <Button kind="quiet" disabled={busy} onClick={() => setEditing(true)}>
          {status.linked ? 'Change the address' : 'Link a calendar'}
        </Button>
        {status.linked && (
          <Button kind="quiet" disabled={busy} onClick={() => setUnlinking(true)}>
            Unlink
          </Button>
        )}
      </Buttons>
      <Sheet open={editing} title="Link a calendar" onClose={() => setEditing(false)}>
        <ol className="m-0 mb-3 list-decimal pl-5 text-t4 leading-[1.6] text-body">
          <li>Open Google Calendar on a computer.</li>
          <li>Settings, then the committee calendar on the left, then Integrate calendar.</li>
          <li>Copy the Secret address in iCal format and paste it below.</li>
        </ol>
        <Label htmlFor="gc-address">Secret address in iCal format</Label>
        <input
          id="gc-address"
          type="url"
          autoComplete="off"
          spellCheck={false}
          className={fieldClass}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
        />
        {address.trim() && !ok ? (
          <Hint>That is not the iCal address. It starts with calendar.google.com and ends in basic.ics.</Hint>
        ) : (
          <Hint>
            Kept where nobody can read it from the app, not even you. Events marked private in Google Calendar
            stay out of the diary.
          </Hint>
        )}
        <Buttons className="mt-4">
          <Button
            disabled={!ok || busy}
            onClick={() =>
              void run(async () => {
                must(await client.rpc('set_calendar_address', { address: address.trim() }));
                await refresh();
              }, 'Linked. Its events arrive within the hour.').then((done) => {
                if (done) {
                  setAddress('');
                  setEditing(false);
                }
              })
            }
          >
            Link
          </Button>
        </Buttons>
      </Sheet>
      <Confirm
        open={unlinking}
        title="Unlink the calendar?"
        label="Unlink"
        busy={busy}
        onClose={() => setUnlinking(false)}
        onYes={() =>
          void run(async () => {
            must(await client.rpc('set_calendar_address', { address: null }));
            await refresh();
          }, 'Unlinked.').then(() => setUnlinking(false))
        }
      >
        Its events still to come leave the diary, with who said they were going. Past ones stay.
      </Confirm>
    </Group>
  );
}
