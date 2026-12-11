import { lastDayBefore } from '../../lib/meals.ts';
import type { Me } from '../../auth/me.ts';
import { Banner, BannerText } from '../../components/Banner.tsx';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { clockWords, niceDay } from '../../lib/dates.ts';
import { navigate } from '../../shell/route.ts';
import { called, cakeFor, nextBirthday, personOf, type HouseData, type Notice } from '../house/houseData.ts';

/* Today, from the house (M4): birthdays and her cake, her laundry today, and live notices,
   important first. Notices come down by themselves when they expire (principle 5). */

export function BirthdayBanner({ h, me }: { h: HouseData; me: Me }) {
  const today = h.people.filter((p) => p.active && nextBirthday(p, h.today) === h.today);
  const myCakes = h.assignments.filter(
    (a) =>
      a.person_id === me.personId &&
      a.on_date === h.today &&
      h.types.find((t) => t.id === a.duty_type_id)?.key === 'cake',
  );
  if (today.length === 0 && myCakes.length === 0) return null;
  return (
    <Banner
      icon="events"
      title={
        today.length
          ? `It is ${today.map((p) => called(p)).join(' and ')}'s birthday today`
          : 'You are on the cake today'
      }
    >
      {myCakes.map((a) => (
        <BannerText key={a.id}>You are on the cake for {called(personOf(h, a.about_person_id))}.</BannerText>
      ))}
      {today.map((p) => {
        const cake = cakeFor(h, p.id, h.today);
        return cake && cake.person_id !== me.personId ? (
          <BannerText key={p.id}>{called(personOf(h, cake.person_id))} has the cake.</BannerText>
        ) : null;
      })}
    </Banner>
  );
}

export function LaundryRows({ h, me }: { h: HouseData; me: Me }) {
  const mine = h.bookings.filter((b) => b.person_id === me.personId && b.on_date === h.today);
  return (
    <>
      {mine.map((b) => (
        <Row
          key={b.id}
          stripe="var(--color-ink)"
          at={b.starts_at.slice(0, 5)}
          title={b.machine === 'washer' ? 'Washer' : 'Dryer'}
          subtitle={`Until ${clockWords(b.ends_at.slice(0, 5))}. The machine is yours.`}
          chevron
          onClick={() => navigate('/house')}
        />
      ))}
    </>
  );
}

export function Notices({ h, onOpen }: { h: HouseData; onOpen: (n: Notice) => void }) {
  if (h.notices.length === 0) return null;
  const list = [...h.notices].sort((a, b) => Number(b.important) - Number(a.important));
  const by = (n: Notice) => {
    const a = h.accounts.find((x) => x.id === n.created_by);
    return a?.kind === 'committee'
      ? 'House Committee'
      : (personOf(h, a?.person_id)?.full_name ?? 'The office');
  };
  return (
    <Group title="Notices">
      <Card>
        {list.map((n) => (
          <Row
            key={n.id}
            stripe={n.important && !h.reads.includes(n.id) ? 'var(--color-green)' : undefined}
            title={n.title}
            free
            subtitle={by(n)}
            meta={`until ${niceDay(lastDayBefore(n.expires_at, h.zone)).split(' ').slice(1).join(' ')}`}
            onClick={() => onOpen(n)}
          />
        ))}
      </Card>
    </Group>
  );
}
