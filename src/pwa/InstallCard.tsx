import type { ReactNode } from 'react';
import type { InstallOffer } from './device.ts';
import { promptInstall } from './installPrompt.ts';

/* Home screen install (M1 step 5). On iPhone, push notifications only reach an app added to
   the home screen, so the card is a product feature, not polish (doc 13).

   The iPhone steps need a check on a real iPhone: Safari moved the Share button in recent iOS
   versions, so the copy names both places. */

const primary =
  'inline-flex min-h-tap w-full items-center justify-center rounded-control border border-ink bg-ink px-4 text-t4 font-semibold tracking-[-0.01em] text-on-ink';
const link =
  'min-h-tap-sm border-0 bg-transparent p-0 text-t4 font-semibold text-green underline underline-offset-3';

function IphoneSteps() {
  return (
    <ol className="m-0 mt-4 flex list-none flex-col gap-3 p-0" aria-label="How to add Creston Hub">
      {[
        <>
          Tap the <span className="font-semibold">Share</span> button. In Safari it is at the bottom of the
          screen, or inside the <span className="font-semibold">three dots</span> menu next to the address.
        </>,
        <>
          Scroll down and tap <span className="font-semibold">Add to Home Screen</span>.
        </>,
        <>
          Tap <span className="font-semibold">Add</span>, then open Creston Hub from its new icon.
        </>,
      ].map((step, i) => (
        <li key={i} className="flex gap-3 text-t4 leading-[1.5] text-body">
          <span
            aria-hidden="true"
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-green-soft font-mono text-t5 font-medium text-green"
          >
            {i + 1}
          </span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      data-install-card
      className="mt-6 rounded-card border border-rule bg-paper px-gin py-[18px]"
    >
      <h2 className="m-0 text-t2 leading-[1.25] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
      {children}
    </section>
  );
}

/** The card inside a screen: on the sign in screen (Android) and once signed in in a browser. */
export function InstallCard({ offer, signedIn }: { offer: InstallOffer; signedIn: boolean }) {
  if (offer.kind === 'none') return null;

  if (offer.kind === 'installed') {
    return (
      <Card title="Installed">
        <p className="m-0 mt-2 text-t4 leading-[1.5] text-body">
          Open Creston Hub from its icon on your home screen.
        </p>
      </Card>
    );
  }

  if (offer.kind === 'iphone') {
    return (
      <Card title="Add Creston Hub to your home screen">
        <p className="m-0 mt-2 text-t4 leading-[1.5] text-body">
          On iPhone, reminders such as a meal about to close only arrive once Creston Hub is on your home
          screen.
        </p>
        <IphoneSteps />
        {signedIn && (
          <p className="m-0 mt-4 text-t4 leading-[1.5] text-mute">You will sign in once more in the app.</p>
        )}
      </Card>
    );
  }

  return (
    <Card title="Install Creston Hub">
      <p className="m-0 mt-2 text-t4 leading-[1.5] text-body">
        Install it so it opens like an app and can send you reminders, such as a meal about to close.
      </p>
      {offer.canPrompt ? (
        <button type="button" className={`${primary} mt-4`} onClick={() => void promptInstall()}>
          Install
        </button>
      ) : (
        <p className="m-0 mt-3 text-t4 leading-[1.5] text-body">
          Open your browser menu and tap <span className="font-semibold">Install app</span> or{' '}
          <span className="font-semibold">Add to Home screen</span>.
        </p>
      )}
    </Card>
  );
}

/** Decision I1: in iPhone Safari, adding to the home screen comes before signing in, because a
    sign in made in Safari does not carry over to the home screen app. */
export function IphoneInstallFirst({ onSignInHere }: { onSignInHere: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[420px] flex-col justify-center px-5 py-10">
      <div className="font-mono text-t6 font-medium tracking-[0.1em] text-mute uppercase">Creston Hub</div>
      <h1 className="mt-2 mb-[5px] text-t1 leading-[1.13] font-semibold tracking-[-0.032em]">
        Add Creston Hub to your home screen
      </h1>
      <p className="m-0 text-t4 leading-[1.5] text-body">
        Do this first, then sign in from the app. On iPhone, reminders such as a meal about to close only
        arrive once Creston Hub is on your home screen.
      </p>
      <IphoneSteps />
      <div className="mt-6">
        <button type="button" className={link} onClick={onSignInHere}>
          Sign in here instead
        </button>
        <p className="m-0 mt-1 text-t5 leading-[1.5] text-mute">
          A sign in here does not carry over to the home screen app.
        </p>
      </div>
    </main>
  );
}
