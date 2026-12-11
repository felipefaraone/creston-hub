import { DIET_LABEL } from '../../lib/diets.ts';
import { useState } from 'react';
import type { ScreenProps } from '../registry.ts';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Button, Buttons, Hint, Seg, Title } from '../../components/Controls.tsx';
import { longDate, niceDay } from '../../lib/dates.ts';
import { addDays } from '../../lib/meals.ts';
import { useNow, zoneOf } from '../resident/mealsData.ts';
import { deadlineSentences } from '../resident/mealCopy.ts';
import { CountBoxes, NamesTable, PrintDay, WeekCounts } from './Counts.tsx';
import { useKitchenData } from './kitchenData.ts';
import { cookTodayLede } from './kitchenCopy.ts';

/* The cook's screens (prototype `KTaday`, `KWeek`), M2 item 6. Read only: the cook has no inbox
   and changes nothing (003 §2); housekeeping changes names. The cook cannot read away dates
   (doc 05 §3), so away periods show only as numbers. Kitchen shift helpers arrive with duties in M3. */

function Loading({ eyebrow, failed, reload }: { eyebrow: string; failed: boolean; reload: () => void }) {
  return (
    <>
      <Title eyebrow={eyebrow} title={failed ? 'Cannot connect' : 'One moment'} />
      {failed && (
        <Buttons className="mt-5">
          <Button kind="quiet" tiny onClick={reload}>
            Try again
          </Button>
        </Buttons>
      )}
    </>
  );
}

export function CookToday({ client }: ScreenProps) {
  const { data, failed, reload } = useKitchenData(client, false);
  const now = useNow();
  const [which, setWhich] = useState<'today' | 'tomorrow'>('today');
  if (!data) return <Loading eyebrow="Today" failed={failed} reload={reload} />;
  const zone = zoneOf(data.settings);
  const day = which === 'today' ? data.today : addDays(data.today, 1);
  return (
    <>
      <Title
        eyebrow={longDate(day)}
        title={which === 'today' ? "Today's names." : "Tomorrow's names."}
        lede={
          which === 'today'
            ? cookTodayLede(data.settings, now, data.today, zone)
            : deadlineSentences(data.settings)
        }
      />
      <div className="mt-gin print:hidden">
        <Seg
          label="Which day"
          value={which}
          onChange={setWhich}
          options={[
            { value: 'today', label: 'Today' },
            { value: 'tomorrow', label: 'Tomorrow' },
          ]}
        />
      </div>
      <PrintDay />
      <CountBoxes data={data} day={day} />
      <NamesTable data={data} day={day} />
      <Hint>
        If a name looks wrong, housekeeping can change it. Dietary needs show under each name; the reason
        never does.
      </Hint>
    </>
  );
}

export function CookWeek({ client }: ScreenProps) {
  const { data, failed, reload } = useKitchenData(client, false);
  if (!data) return <Loading eyebrow="This week" failed={failed} reload={reload} />;
  const host = (id: string) =>
    data.residents.find((r) => r.id === id)?.full_name.split(' ')[0] ?? 'a resident';
  return (
    <>
      <Title
        eyebrow="This week"
        title="What is coming."
        lede="So you can order and prep ahead. Numbers firm up as each day closes."
      />
      <WeekCounts data={data} />
      <Group title="Guests this week">
        {data.guests.length === 0 ? (
          <div className="rounded-banner border border-dashed border-rule bg-paper px-4 py-[18px] text-t4 text-mute">
            Nobody has booked a guest.
          </div>
        ) : (
          <Card>
            {data.guests.map((g) => (
              <Row
                key={g.id}
                title={`${g.guest_names ?? 'Guest'}, with ${host(g.host_person_id)}`}
                subtitle={`${niceDay(g.on_date)}, ${g.meal}${g.diet ? `, ${DIET_LABEL[g.diet]}` : ''}`}
                action={
                  <span className="inline-flex min-h-tap-sm items-center justify-center rounded-control border border-ok-line bg-ok-bg px-[13px] text-t4 font-semibold whitespace-nowrap text-ok">
                    Counted
                  </span>
                }
              />
            ))}
          </Card>
        )}
      </Group>
    </>
  );
}
