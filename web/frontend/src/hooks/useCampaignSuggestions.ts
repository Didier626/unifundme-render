import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchPublicCampaigns } from '../api/public-campaigns.api';
import type { PublicCampaign } from '../api/public-campaigns.api';

/** Closing, editing or navigating invalidates both the debounce and any in-flight request. */
export function useCampaignSuggestions(input: string, enabled: boolean, locationKey: string) {
  const query = input.trim();
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(() => enabled && query.length >= 2 ? { query, locationKey, attempt } : null,
    [query, enabled, locationKey, attempt]);
  const [result, setResult] = useState<{
    request: NonNullable<typeof request>;
    data: PublicCampaign[];
    error: unknown;
  } | null>(null);

  useEffect(() => {
    if (!request) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetchPublicCampaigns({ q: request.query, limit: 5 }, controller.signal);
        if (active) setResult({ request, data: response.data, error: null });
      } catch (error) {
        if (active) setResult({ request, data: [], error });
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [request]);

  const current = request && result?.request === request ? result : null;
  return {
    open: request !== null,
    loading: request !== null && current === null,
    suggestions: current?.data ?? [],
    error: current?.error ?? null,
    retry: useCallback(() => setAttempt(value => value + 1), []),
  };
}
