import { useState } from 'react';
import type { ScreenProps } from '../registry.ts';
import { Seg, Title } from '../../components/Controls.tsx';
import { WeekRoster } from './Roster.tsx';
import { Chores } from './Chores.tsx';
import { LaundryAdmin } from './LaundryAdmin.tsx';
import { StaffEvents, StaffNotices } from './office/Screens.tsx';

/* Office Schedule (prototype `Rosters`, admin): reception and the night phone. Events and laundry
   views arrive with M4. */
export function Schedule(props: ScreenProps) {
  const [view, setView] = useState<'rosters' | 'events'>('rosters');
  return (
    <>
      <Title
        eyebrow="Schedule"
        title={view === 'rosters' ? 'Reception and the night phone.' : 'What is on.'}
        lede={
          view === 'rosters'
            ? "Tap a day to put someone on or take them off. The kitchen roster is housekeeping's."
            : 'Events residents see in their diary, and who is coming.'
        }
      />
      <div className="mt-gin">
        <Seg
          label="Schedule"
          value={view}
          onChange={setView}
          options={[
            { value: 'rosters', label: 'Rosters' },
            { value: 'events', label: 'Events' },
          ]}
        />
      </div>
      {view === 'rosters' ? (
        <WeekRoster client={props.client} keys={['reception', 'night_phone']} />
      ) : (
        <StaffEvents {...props} />
      )}
    </>
  );
}

/* Housekeeping House care (prototype `Rosters`, housekeeping): the kitchen roster and chores.
   Laundry arrives with M4. */
export function HouseCare(props: ScreenProps) {
  const { client } = props;
  const [view, setView] = useState<'kitchen' | 'chores' | 'laundry' | 'notices'>('kitchen');
  return (
    <>
      <Title
        eyebrow="House care"
        title={
          view === 'kitchen'
            ? 'Kitchen shifts.'
            : view === 'chores'
              ? 'One chore each, for the term.'
              : view === 'laundry'
                ? 'Who has a machine.'
                : 'What the house is told.'
        }
        lede={
          view === 'kitchen'
            ? 'Residents who help with dinner. Write it a month or two ahead, then publish.'
            : view === 'chores'
              ? 'Each resident keeps one area. Change it here and she sees it on Today.'
              : view === 'laundry'
                ? 'Free a slot when a machine is out of order or a booking is in the way.'
                : 'Hot water off, a change to dinner, anything the house should know.'
        }
      />
      <div className="mt-gin">
        <Seg
          label="House care"
          value={view}
          onChange={setView}
          options={[
            { value: 'kitchen', label: 'Kitchen' },
            { value: 'chores', label: 'Chores' },
            { value: 'laundry', label: 'Laundry' },
            { value: 'notices', label: 'Notices' },
          ]}
        />
      </div>
      {view === 'kitchen' && <WeekRoster client={client} keys={['kitchen_shift']} />}
      {view === 'chores' && <Chores client={client} />}
      {view === 'laundry' && <LaundryAdmin client={client} />}
      {view === 'notices' && <StaffNotices {...props} />}
    </>
  );
}
