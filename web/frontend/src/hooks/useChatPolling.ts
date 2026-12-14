import { useEffect } from 'react';

const POLL_INTERVAL_MS = 5000;

export function useChatPolling(enabled: boolean, refresh: () => Promise<void> | undefined) {
  useEffect(() => {
    if (!enabled) return;

    let stopped = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout>;

    const schedule = () => {
      if (!stopped && document.visibilityState !== 'hidden') {
        timer = setTimeout(() => void poll(), POLL_INTERVAL_MS);
      }
    };

    async function poll() {
      clearTimeout(timer);
      if (running || document.visibilityState === 'hidden') return;
      running = true;
      try {
        await refresh();
      } finally {
        running = false;
        schedule();
      }
    }

    const resume = () => { void poll(); };
    schedule();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [enabled, refresh]);
}
