import { useEffect, useState } from 'react';
import { linkedPart, navigate } from '../../shell/route.ts';
import type { ScreenProps } from '../registry.ts';
import { Seg, Title } from '../../components/Controls.tsx';
import { WeekRoster } from './Roster.tsx';
import { Chores } from './Chores.tsx';
import { LaundryAdmin } from './LaundryAdmin.tsx';
import { StaffEvents, StaffNotices } from './office/Screens.tsx';

/* Office Schedule, as prototype v4.2 has it (`Rosters`, admin): Rosters (reception and the night
   phone), Events (birthdays and their cakes, the programme) and Laundry. The office reads the
   laundry list; freeing a slot is housekeeping's (003 §5, doc 15). */
type Part = 'rosters' | 'events' | 'laundry';
const PARTS: { value: Part; label: string }[] = [
  { value: 'rosters', label: 'Rosters' },
  { value: 'events', label: 'Events' },
  { value: 'laundry', label: 'Laundry' },
];
const HEADS: Record<Part, [string, string]> = {
  rosters: [
    'Reception and the night phone.',
    "Tap any cell to change it. The kitchen roster is housekeeping's.",
  ],
  events: ['What is on.', 'Events residents see, who has said yes, and who has each birthday cake.'],
  laundry: [
    'Who has the machines.',
    'Residents book their own. Housekeeping frees a slot when a machine is out of order.',
  ],
};

export function Schedule(props: ScreenProps) {
  const [link] = useState(linkedPart);
  const [view, setView] = useState<Part>(PARTS.find((p) => p.value === link)?.value ?? 'rosters');
  useEffect(() => {
    if (link) navigate('/schedule', { replace: true });
  }, [link]);
  return (
    <>
      <Title eyebrow="Schedule" title={HEADS[view][0]} lede={HEADS[view][1]} />
      <div className="mt-gin">
        <Seg label="Schedule" value={view} onChange={setView} options={PARTS} />
      </div>
      {view === 'rosters' && <WeekRoster client={props.client} keys={['reception', 'night_phone']} />}
      {view === 'events' && <StaffEvents {...props} />}
      {view === 'laundry' && <LaundryAdmin client={props.client} canFree={false} />}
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
            { value: 'kitchen', label: 'Kitchen roster' },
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
