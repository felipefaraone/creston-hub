import type { ScreenProps } from '../registry.ts';
import { Title } from '../../components/Controls.tsx';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { navigate } from '../../shell/route.ts';
import { addDays, mondayOf } from '../../lib/meals.ts';
import { greeting } from '../../lib/dates.ts';
import { calledName } from '../../auth/me.ts';
import { useNow } from '../resident/mealsData.ts';
import { useKitchenData } from './kitchenData.ts';
import { CountBoxes } from './Counts.tsx';
import { useHouse, typeOf, fullName, personOf } from '../duties/data.ts';
import { useStaff } from './office/data.ts';

/* Office Overview (prototype `Overview`): what needs the office today, each line opening the screen
   where it is done, and the day's meal numbers. Nothing here is new data; it gathers what the other
   screens hold so gaps are seen before they become problems (PP3, PP4). */

export function Overview({ client, me }: ScreenProps) {
  const now = useNow();
  const house = useHouse(client, { week: 0, days: 14 });
  const staff = useStaff(client);
  const kitchen = useKitchenData(client, false);
  const h = house.data;
  const s = staff.data;
  if (!h || !s)
    return <Title eyebrow="Overview" title={`${greeting(now, 'Australia/Sydney')}, ${calledName(me)}.`} />;

  const open = h.requests.filter((r) => ['open', 'offered', 'claimed'].includes(r.status));
  const nobody = open.filter((r) => !r.owner && r.kind !== 'cover');
  const offered = open.filter((r) => r.kind === 'cover' && r.status === 'offered' && r.route_to === 'admin');
  const asking = open.filter((r) => r.kind === 'cover' && r.status === 'open' && r.route_to === 'admin');
  const mine = (key: string) => h.duties.filter((d) => typeOf(h, d)?.key === key);
  const drafts = [...mine('reception'), ...mine('night_phone')].filter((d) => !d.published_at);
  const nextMonday = addDays(mondayOf(h.today), 7);
  const nightTonight = mine('night_phone').find((d) => d.on_date === h.today && d.published_at);
  const invited = s.invitations.filter((i) => !i.accepted_at);
  const overdue = s.guides.filter((g) => g.review_due_on < h.today);
  const committee = s.accounts.some((a) => a.kind === 'committee');

  const lines: [string, string, string][] = [];
  if (!nightTonight)
    lines.push(['Nobody is on the night phone tonight', 'Put someone on and publish.', '/schedule']);
  if (offered.length)
    lines.push([
      `${offered.length} cover${offered.length > 1 ? 's' : ''} to confirm`,
      'Someone offered. Confirm and the roster changes.',
      '/requests',
    ]);
  if (asking.length)
    lines.push([
      `${asking.length} cover${asking.length > 1 ? 's' : ''} nobody has offered for`,
      'The house has been asked.',
      '/requests',
    ]);
  if (nobody.length)
    lines.push([
      `${nobody.length} request${nobody.length > 1 ? 's' : ''} nobody has taken on`,
      'Take one on so the resident knows.',
      '/requests',
    ]);
  if (drafts.length)
    lines.push([
      `${drafts.length} dut${drafts.length > 1 ? 'ies' : 'y'} not published`,
      drafts.some((d) => d.on_date >= nextMonday) ? 'Including next week.' : 'This week.',
      '/schedule',
    ]);
  if (invited.length)
    lines.push([
      `${invited.length} invited, not signed in yet`,
      'They sign in with their email and a code.',
      '/house',
    ]);
  if (overdue.length)
    lines.push([
      `${overdue.length} guide${overdue.length > 1 ? 's' : ''} due for review`,
      'Residents see a warning on them.',
      '/house',
    ]);
  if (!committee)
    lines.push(['The House Committee login is not set up', 'Invite it from House, People.', '/house']);

  return (
    <>
      <Title
        eyebrow="Overview"
        title={
          lines.length === 0
            ? 'Nothing needs you.'
            : lines.length === 1
              ? 'One thing needs you.'
              : `${lines.length} things need you.`
        }
        lede={`${greeting(now, h.zone)}, ${calledName(me)}.`}
      />
      {lines.length > 0 && (
        <Group title="Needs you">
          <Card>
            {lines.map(([t, sub, path]) => (
              <Row key={t} title={t} subtitle={sub} chevron onClick={() => navigate(path)} />
            ))}
          </Card>
        </Group>
      )}
      <Group title="Tonight">
        <Card>
          <Row
            title={
              nightTonight
                ? `${fullName(personOf(h, nightTonight.person_id))} is on the night phone`
                : 'Nobody is on the night phone'
            }
            chevron
            onClick={() => navigate('/schedule')}
          />
        </Card>
      </Group>
      {kitchen.data && (
        <Group title="Meals today">
          <CountBoxes data={kitchen.data} day={kitchen.data.today} />
        </Group>
      )}
    </>
  );
}
