import { useEffect, useState, useSyncExternalStore } from 'react';
import { installOffer, isStandalone, phoneKind, type InstallOffer } from './device.ts';
import { installPromptState, subscribeInstallPrompt } from './installPrompt.ts';

/** What the install card should offer on this device, kept up to date. */
export function useInstallOffer(): InstallOffer {
  const prompt = useSyncExternalStore(subscribeInstallPrompt, installPromptState);
  const [standalone, setStandalone] = useState(() => isStandalone(window));

  useEffect(() => {
    const media = window.matchMedia('(display-mode: standalone)');
    const update = () => setStandalone(isStandalone(window));
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  return installOffer({
    phone: phoneKind(navigator.userAgent),
    standalone,
    canPrompt: prompt.canPrompt,
    justInstalled: prompt.justInstalled,
  });
}
