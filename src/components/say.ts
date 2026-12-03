import { createContext, useContext } from 'react';

/* A short confirmation at the bottom of the screen; the provider is in Toast.tsx. */
export const Say = createContext<(message: string) => void>(() => {});

export function useSay(): (message: string) => void {
  return useContext(Say);
}
