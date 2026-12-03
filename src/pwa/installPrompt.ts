/* Android's own "Install app" offer (beforeinstallprompt).

   Chrome on Android fires it once, early, often before React has drawn anything, so it is
   caught here as soon as the app loads and kept until the Install button is pressed.
   iPhones never fire it: there the card shows the steps instead. */

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export type InstallPromptState = { canPrompt: boolean; justInstalled: boolean };

let waiting: InstallPromptEvent | null = null;
let state: InstallPromptState = { canPrompt: false, justInstalled: false };
const listeners = new Set<() => void>();

function set(next: Partial<InstallPromptState>) {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn());
}

export function listenForInstallPrompt(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    // Keep it for our own button instead of the browser's mini bar.
    e.preventDefault();
    waiting = e as InstallPromptEvent;
    set({ canPrompt: true });
  });
  window.addEventListener('appinstalled', () => {
    waiting = null;
    set({ canPrompt: false, justInstalled: true });
  });
}

export function subscribeInstallPrompt(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function installPromptState(): InstallPromptState {
  return state;
}

/** Shows Android's install dialog. The offer can be used only once. */
export async function promptInstall(): Promise<void> {
  const e = waiting;
  if (!e) return;
  waiting = null;
  set({ canPrompt: false });
  await e.prompt();
  const choice = await e.userChoice;
  if (choice.outcome === 'accepted') set({ justInstalled: true });
}
