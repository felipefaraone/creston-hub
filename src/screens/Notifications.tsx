import { Loading } from '../components/Loading.tsx';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from './registry.ts';
import { Title } from '../components/Controls.tsx';
import { Card, Row } from '../components/Row.tsx';
import { Group } from '../components/Group.tsx';
import { navigate } from '../shell/route.ts';
import { whenWords } from './duties/requestWords.ts';

/* Notifications (prototype `Inbox`): everything the app has told her, newest first. Opening one
   marks it read and goes where it points. Push to the phone arrives with M5; until then this is
   where they wait (doc 16). */

type Note = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link_path: string | null;
  created_at: string;
  read_at: string | null;
};

const ZONE = 'Australia/Sydney';

async function loadNotes(client: SupabaseClient): Promise<Note[]> {
  const q = await client
    .from('notifications')
    .select('id, kind, title, body, link_path, created_at, read_at')
    .order('created_at', { ascending: false })
    .limit(100);
  if (q.error) throw q.error;
  return q.data as Note[];
}

export function Notifications({ client }: ScreenProps) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let live = true;
    loadNotes(client).then(
      (n) => {
        if (!live) return;
        setNotes(n);
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [client, round]);

  if (!notes)
    return (
      <Loading
        eyebrow="Notifications"
        title="Notifications"
        failed={failed}
        reload={() => setRound((r) => r + 1)}
      />
    );
  const unread = notes.filter((n) => !n.read_at);
  const read = notes.filter((n) => n.read_at);

  const markRead = async (ids: string[]) => {
    if (ids.length === 0) return;
    await client.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
    window.dispatchEvent(new Event('creston:notes'));
  };
  const open = async (n: Note) => {
    await markRead(n.read_at ? [] : [n.id]);
    if (n.link_path) navigate(n.link_path);
    else setRound((r) => r + 1);
  };

  return (
    <>
      <Title
        eyebrow="Notifications"
        title={
          unread.length === 0
            ? 'You are up to date.'
            : unread.length === 1
              ? 'One thing to look at.'
              : `${unread.length} things to look at.`
        }
        lede="Anything that needs you, and anything the house told you."
      />
      {unread.length > 0 && (
        <Group
          title="New"
          action="Mark all read"
          onAction={() => void markRead(unread.map((n) => n.id)).then(() => setRound((r) => r + 1))}
        >
          <Card>
            {unread.map((n) => (
              <Row
                key={n.id}
                stripe="var(--color-green)"
                title={n.title}
                subtitle={n.body ?? undefined}
                meta={whenWords(n.created_at, ZONE)}
                onClick={() => void open(n)}
              />
            ))}
          </Card>
        </Group>
      )}
      <Group title="Earlier">
        {read.length === 0 ? (
          <p className="m-0 text-t4 text-mute">Nothing yet.</p>
        ) : (
          <Card>
            {read.map((n) => (
              <Row
                key={n.id}
                title={n.title}
                subtitle={n.body ?? undefined}
                meta={whenWords(n.created_at, ZONE)}
                onClick={() => void open(n)}
              />
            ))}
          </Card>
        )}
      </Group>
    </>
  );
}
