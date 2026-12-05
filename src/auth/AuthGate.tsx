import { Notifications } from '../screens/Notifications.tsx';
import { Settings } from '../screens/Settings.tsx';
import { useEffect, useState } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase.ts';
import { SignIn } from './SignIn.tsx';
import { InstallCard, IphoneInstallFirst } from '../pwa/InstallCard.tsx';
import { useInstallOffer } from '../pwa/useInstallOffer.ts';
import { turnPushOff } from '../pwa/push.ts';
import type { InstallOffer } from '../pwa/device.ts';
import { loadMe, type Me } from './me.ts';
import { setFaceClient } from '../lib/faces.ts';
import { Shell } from '../shell/Shell.tsx';
import { KIND_LABEL } from '../shell/tabs.ts';
import { SCREENS } from '../screens/registry.ts';

/* Decides what to show: sign in, the app, or "access ended". */

const quiet =
  'inline-flex min-h-tap-sm items-center justify-center rounded-control border border-rule bg-paper px-[13px] text-t4 font-semibold text-body';

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[420px] flex-col justify-center px-5 py-10">
      <div className="font-mono text-t6 font-medium tracking-[0.1em] text-mute uppercase">Creston Hub</div>
      <h1 className="mt-2 mb-[5px] text-t1 leading-[1.13] font-semibold tracking-[-0.032em]">{title}</h1>
      {children}
    </main>
  );
}

/** For an account none of whose screens exist yet (G3: no empty tabs). */
function Holding({ me }: { me: Me }) {
  return (
    <>
      <h1 className="mt-2 mb-[5px] text-t1 leading-[1.13] font-semibold tracking-[-0.032em]">
        Hello, {me.nickname || me.fullName}
      </h1>
      <p className="m-0 text-t4 text-body">
        You are signed in as <span className="font-semibold">{KIND_LABEL[me.kind]}</span>. Your screens are on
        their way.
      </p>
    </>
  );
}

function SignedIn({
  client,
  session,
  offer,
}: {
  client: SupabaseClient;
  session: Session;
  offer: InstallOffer;
}) {
  // undefined while loading; null when there is truly no login row; 'error' when it could not be checked.
  const [me, setMe] = useState<Me | null | 'error' | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);

  // Photos load through this signed in client, and are forgotten when she signs out.
  useEffect(() => {
    setFaceClient(client);
    return () => setFaceClient(null);
  }, [client, session.user.id]);

  useEffect(() => {
    let live = true;
    loadMe(client, session.user.id).then(
      (m) => live && setMe(m),
      () => live && setMe('error'),
    );
    return () => {
      live = false;
    };
  }, [client, session.user.id, attempt]);

  // Push stops on this phone first, so the next person to sign in here never gets her notices.
  const signOut = () =>
    turnPushOff(client)
      .catch(() => undefined)
      .then(() => client.auth.signOut());

  if (me === undefined) {
    return (
      <Page title="One moment">
        <p className="m-0 text-t4 text-body">Opening Creston Hub.</p>
      </Page>
    );
  }

  // Could not check (no connection, server trouble): never tell her she has no access.
  if (me === 'error') {
    return (
      <Page title="Cannot connect">
        <p className="m-0 text-t4 text-body">
          Creston Hub could not be reached. Check your internet and try again.
        </p>
        <button
          type="button"
          className={`${quiet} mt-5 self-start`}
          onClick={() => {
            setMe(undefined);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </button>
      </Page>
    );
  }

  // No readable login row: she has left, or the office has not finished setting her up.
  if (me === null) {
    return (
      <Page title="No access">
        <p className="m-0 text-t4 text-body">
          Your access to Creston Hub has ended or is not set up yet. If you think this is a mistake, please
          ask the office.
        </p>
        <button type="button" className={`${quiet} mt-5 self-start`} onClick={signOut}>
          Sign out
        </button>
      </Page>
    );
  }

  return (
    <Shell
      client={client}
      me={me}
      screens={SCREENS}
      onSignOut={signOut}
      fallback={<Holding me={me} />}
      top={<InstallCard offer={offer} signedIn />}
      notifications={Notifications}
      profile={Settings}
    />
  );
}

// Remembers, for this browser tab only, that she chose to sign in in iPhone Safari anyway (I1).
const SIGN_IN_HERE = 'creston-hub:sign-in-here';

function readSignInHere(): boolean {
  try {
    return sessionStorage.getItem(SIGN_IN_HERE) === '1';
  } catch {
    return false;
  }
}

export function AuthGate() {
  const client = supabase;
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const offer = useInstallOffer();
  const [signInHere, setSignInHere] = useState(readSignInHere);

  useEffect(() => {
    if (!client) return;
    client.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = client.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [client]);

  if (!client) {
    return (
      <Page title="Not connected">
        <p className="m-0 text-t4 text-body">
          This copy of the app has no database settings yet. The two Supabase values must be added to the
          build settings.
        </p>
      </Page>
    );
  }
  if (session === undefined) return null;
  if (!session) {
    if (offer.kind === 'iphone' && !signInHere) {
      return (
        <IphoneInstallFirst
          onSignInHere={() => {
            try {
              sessionStorage.setItem(SIGN_IN_HERE, '1');
            } catch {
              /* Private mode: the choice lasts until the page closes. */
            }
            setSignInHere(true);
          }}
        />
      );
    }
    return (
      <SignIn client={client}>
        {offer.kind !== 'iphone' && <InstallCard offer={offer} signedIn={false} />}
      </SignIn>
    );
  }
  return <SignedIn client={client} session={session} offer={offer} />;
}
