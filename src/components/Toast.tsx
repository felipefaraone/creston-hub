import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Say } from './say.ts';

/* A short confirmation at the bottom of the screen (.toast), shown for 2.8 seconds. */

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((m: string) => {
    clearTimeout(timer.current);
    setMessage(m);
    timer.current = setTimeout(() => setMessage(null), 2800);
  }, []);
  return (
    <Say.Provider value={say}>
      {children}
      <div aria-live="polite" role="status">
        {message && (
          <div className="fixed bottom-[100px] left-1/2 z-60 max-w-[88vw] -translate-x-1/2 rounded-box bg-ink px-[18px] py-3 text-center text-t4 font-medium text-on-ink desktop:bottom-7">
            {message}
          </div>
        )}
      </div>
    </Say.Provider>
  );
}
