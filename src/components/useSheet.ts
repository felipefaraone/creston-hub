import { useState } from 'react';

/** Which window is open and what it is about. The subject stays after closing, so the window
    keeps its content while the close animation plays. */
export function useSheet<T>(first: T | null = null) {
  // `first` opens the window straight away, for a screen reached by a link that names it.
  const [subject, setSubject] = useState<T | null>(first);
  const [open, setOpen] = useState(first !== null);
  return {
    subject,
    open,
    show: (v: T) => {
      setSubject(v);
      setOpen(true);
    },
    close: () => setOpen(false),
  };
}
