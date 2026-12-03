import { useEffect, useState } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase.ts';
import { SignIn } from './SignIn.tsx';
import { InstallCard, IphoneInstallFirst } from '../pwa/InstallCard.tsx';
import { useInstallOffer } from '../pwa/useInstallOffer.ts';
import type { InstallOffer } from '../pwa/device.ts';

/* Decides what to show: sign in, the temporary signed in screen, or "access ended".
   The temporary screen is disposable: the real screens arrive in M2. */

type Account = { kind: string; person: { full_name: string; nickname: string | null } | null };

const KIND_LABEL: Record<string, string> = {
  resident: 'Resident',
  admin: 'Office',
  housekeeping: 'Housekeeping',
  cook: 'Kitchen',
  committee: 'House Committee',
};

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
  const [account, setAccount] = useState<Account | null | 'error' | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    client
      .from('accounts')
      .select('kind, person:people(full_name, nickname)')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!live) return;
        setAccount(error ? 'error' : ((data as Account | null) ?? null));
      });
    return () => {
      live = false;
    };
  }, [client, session.user.id, attempt]);

  const signOut = (
    <button type="button" className={`${quiet} mt-5 self-start`} onClick={() => client.auth.signOut()}>
      Sign out
    </button>
  );

  if (account === undefined) {
    return (
      <Page title="One moment">
        <p className="m-0 text-t4 text-body">Opening Creston Hub.</p>
      </Page>
    );
  }

  // Could not check (no connection, server trouble): never tell her she has no access.
  if (account === 'error') {
    return (
      <Page title="Cannot connect">
        <p className="m-0 text-t4 text-body">
          Creston Hub could not be reached. Check your internet and try again.
        </p>
        <button
          type="button"
          className={`${quiet} mt-5 self-start`}
          onClick={() => {
            setAccount(undefined);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </button>
      </Page>
    );
  }

  // No readable login row: she has left, or the office has not finished setting her up.
  if (account === null) {
    return (
      <Page title="No access">
        <p className="m-0 text-t4 text-body">
          Your access to Creston Hub has ended or is not set up yet. If you think this is a mistake, please
          ask the office.
        </p>
        {signOut}
      </Page>
    );
  }

  const name = account.person?.nickname || account.person?.full_name || 'House Committee';
  return (
    <Page title={`Hello, ${name}`}>
      <p className="m-0 text-t4 text-body">
        You are signed in as <span className="font-semibold">{KIND_LABEL[account.kind] ?? account.kind}</span>
        . The app's screens arrive here next.
      </p>
      {signOut}
      <InstallCard offer={offer} signedIn />
    </Page>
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
