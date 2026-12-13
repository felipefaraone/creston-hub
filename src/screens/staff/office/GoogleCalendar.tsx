import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Button, Buttons, fieldClass, Hint, Label, State } from '../../../components/Controls.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Group } from '../../../components/Group.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { Confirm } from '../../../components/Confirm.tsx';
import { must } from './data.ts';
import { clockWords } from '../../../lib/dates.ts';

/* The committee's Google Calendar in the diary (M5, J4, H16). The calendar's secret address is
   given once and kept where nobody can read it from the app, not even whoever gave it: anyone
   holding it reads the whole calendar. Each hour the house's copy is brought in step. Events
   marked private in Google Calendar stay out. */

type Run = (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
type Status = { linked: boolean; pulled_at: string | null; pull_result: string | null };

const GOOGLE = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#\s]+\/[^/?#\s]+\/basic\.ics$/;

/** "Sun 13 Dec, 7pm": the day, then the time the Australian way. */
const when = (iso: string, zone: string) => {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat('en-AU', {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(d)
    .replace(',', '');
  const hm = new Intl.DateTimeFormat('en-AU', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
  return `${day}, ${clockWords(hm)}`;
};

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
  // The hourly read writes "12 events" when it worked, and its reason when it did not.
  const failing = status.linked && !!status.pull_result && !/^\d+ events/.test(status.pull_result);
  const result = status.pulled_at
    ? `Last read ${when(status.pulled_at, zone)}${failing ? '' : ` · ${status.pull_result ?? ''}`}`
    : 'Read for the first time within the hour.';
  const paste = async () => {
    try {
      setAddress((await navigator.clipboard.readText()).trim());
    } catch {
      // The browser said no; she pastes into the field by hand.
    }
  };
  return (
    <Group title="Connection" label="Google Calendar">
      {/* One card for the connection, as good integration screens have it (13 Dec): what it is,
          its state, and the one thing to do next, all in the same place. */}
      <div className="overflow-hidden rounded-card border border-rule bg-paper">
        {/* The status sits beside the name; the line under it runs the full width (13 Dec). */}
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-[13px] gap-y-[3px] px-[15px] py-[15px]">
          <span
            aria-hidden
            className="row-span-2 grid size-11 place-items-center rounded-box border border-rule bg-wash text-green"
          >
            <Icon n="events" size={22} />
          </span>
          <span data-row-title className="block truncate text-t3 font-semibold">
            Google Calendar
          </span>
          {failing ? (
            <State tone="wait">Not reading</State>
          ) : status.linked ? (
            <State tone="go">Linked</State>
          ) : (
            <State>Not linked</State>
          )}
          <span data-row-subtitle className="col-span-2 block truncate text-t4 text-mute">
            {status.linked ? result : 'Committee events in the diary'}
          </span>
        </div>
        {failing && (
          <p className="m-0 border-t border-line px-[15px] py-3 text-t4 text-warn">
            Google said: {status.pull_result}. Check the address is still the secret one, then change it.
          </p>
        )}
        {!status.linked && (
          <ul className="m-0 list-none border-t border-line px-[15px] py-3">
            {['Read only: nothing is written back', 'Private events stay out', 'Checked every hour'].map(
              (t) => (
                <li key={t} className="flex items-center gap-[10px] py-[3px] text-t4 text-body">
                  <span className="flex-none text-ok">
                    <Icon n="check" size={16} />
                  </span>
                  {t}
                </li>
              ),
            )}
          </ul>
        )}
        <div className="flex flex-wrap gap-2 border-t border-line px-[15px] py-3">
          {status.linked ? (
            <>
              <Button kind="quiet" tiny disabled={busy} onClick={() => setEditing(true)}>
                Change the address
              </Button>
              <Button
                kind="quiet"
                tiny
                className="text-red"
                disabled={busy}
                onClick={() => setUnlinking(true)}
              >
                Unlink
              </Button>
            </>
          ) : (
            <Button className="max-tablet:w-full" disabled={busy} onClick={() => setEditing(true)}>
              Link Google Calendar
            </Button>
          )}
        </div>
      </div>
      <Sheet open={editing} title="Link Google Calendar" onClose={() => setEditing(false)}>
        <ol className="m-0 mb-4 list-none p-0">
          {[
            {
              t: 'Open its settings',
              s: 'On a computer: the phone app does not have this.',
              a: (
                <a
                  href="https://calendar.google.com/calendar/r/settings"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex min-h-tap-sm items-center gap-2 rounded-control border border-rule bg-paper px-[13px] text-t4 font-semibold text-ink no-underline"
                >
                  Open Google Calendar settings <Icon n="link" size={15} />
                </a>
              ),
            },
            { t: 'Pick the committee calendar', s: 'On the left, then Integrate calendar.' },
            { t: 'Copy its secret address', s: 'The one marked "in iCal format". Paste it below.' },
          ].map((step, i) => (
            <li key={step.t} className="flex gap-3 pb-4 last:pb-0">
              <span className="grid size-7 flex-none place-items-center rounded-full bg-ink font-mono text-t5 font-semibold text-on-ink">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 pt-[3px]">
                <span className="block text-t4 font-semibold">{step.t}</span>
                <span className="block text-t4 text-mute">{step.s}</span>
                {step.a}
              </span>
            </li>
          ))}
        </ol>
        <Label htmlFor="gc-address">Secret address in iCal format</Label>
        <div className="flex gap-2">
          <input
            id="gc-address"
            type="url"
            autoComplete="off"
            spellCheck={false}
            className={`${fieldClass} min-w-0 flex-1`}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="https://calendar.google.com/…/basic.ics"
          />
          {'clipboard' in navigator && 'readText' in navigator.clipboard && (
            <Button kind="quiet" tiny className="flex-none" onClick={() => void paste()}>
              Paste
            </Button>
          )}
        </div>
        {address.trim() && !ok ? (
          <Hint>That is not the iCal address. It starts with calendar.google.com and ends in basic.ics.</Hint>
        ) : ok ? (
          <p className="mt-2 mb-0 flex items-center gap-2 text-t4 font-semibold text-ok">
            <Icon n="check" size={16} /> That is the right kind of address.
          </p>
        ) : (
          <Hint>Kept where nobody can read it from the app, not even you.</Hint>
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
