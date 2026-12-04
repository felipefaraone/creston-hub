import { useState } from 'react';
import type { ScreenProps } from '../registry.ts';
import { Seg, Title } from '../../components/Controls.tsx';
import { WeekRoster } from './Roster.tsx';
import { Chores } from './Chores.tsx';

/* Office Schedule (prototype `Rosters`, admin): reception and the night phone. Events and laundry
   views arrive with M4. */
export function Schedule({ client }: ScreenProps) {
  return (
    <>
      <Title
        eyebrow="Schedule"
        title="Reception and the night phone."
        lede="Tap a day to put someone on or take them off. The kitchen roster is housekeeping's."
      />
      <WeekRoster client={client} keys={['reception', 'night_phone']} />
    </>
  );
}

/* Housekeeping House care (prototype `Rosters`, housekeeping): the kitchen roster and chores.
   Laundry arrives with M4. */
export function HouseCare({ client }: ScreenProps) {
  const [view, setView] = useState<'kitchen' | 'chores'>('kitchen');
  return (
    <>
      <Title
        eyebrow="House care"
        title={view === 'kitchen' ? 'Kitchen shifts.' : 'One chore each, for the term.'}
        lede={
          view === 'kitchen'
            ? 'Residents who help with dinner. Write it a month or two ahead, then publish.'
            : 'Each resident keeps one area. Change it here and she sees it on Today.'
        }
      />
      <div className="mt-gin">
        <Seg
          label="House care"
          value={view}
          onChange={setView}
          options={[
            { value: 'kitchen', label: 'Kitchen roster' },
            { value: 'chores', label: 'Chores' },
          ]}
        />
      </div>
      {view === 'kitchen' ? (
        <WeekRoster client={client} keys={['kitchen_shift']} />
      ) : (
        <Chores client={client} />
      )}
    </>
  );
}
