import { useState } from 'react';

/** Which window is open and what it is about. The subject stays after closing, so the window
    keeps its content while the close animation plays. */
export function useSheet<T>() {
  const [subject, setSubject] = useState<T | null>(null);
  const [open, setOpen] = useState(false);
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
