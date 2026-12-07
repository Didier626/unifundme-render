import { useEffect, useRef } from 'react';

/** Use inside content mounted separately for each opening of a modal. */
export function useModalSession(onClose: () => void) {
  const active = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeCallback = useRef(onClose);

  useEffect(() => { closeCallback.current = onClose; }, [onClose]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);

  const close = () => {
    if (!active.current) return;
    active.current = false;
    if (timer.current !== null) clearTimeout(timer.current);
    closeCallback.current();
  };

  return {
    isActive: () => active.current,
    close,
    closeAfter: (delay: number) => {
      if (!active.current) return;
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(close, delay);
    },
  };
}
