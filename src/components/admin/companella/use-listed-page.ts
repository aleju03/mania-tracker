import { useCallback, useEffect, useRef, useState } from "react";

/**
 * One page of an admin list, by filter and page (`scope`) and by search. A
 * scope opened before shows its last answer while it loads again, and a search
 * keeps the list it narrows until the answer is in; anything else has no
 * `page` yet, so the list can show that it is loading. `fetchPage` has to
 * change with the scope and the query, and only with them.
 */
export function useListedPage<P>(scope: string, query: string, fetchPage: () => Promise<P>) {
  const key = `${scope}?${query}`;
  const [pages, setPages] = useState<Record<string, P>>({});
  const [last, setLast] = useState({ scope, key });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const requestRef = useRef(0);

  /** `changed` after an action, which leaves the other scopes' answers out of date. */
  const load = useCallback(async (changed = false) => {
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const page = await fetchPage();
      if (request !== requestRef.current) return;
      setPages((current) => ({ ...(changed ? {} : current), [key]: page }));
      setLast({ scope, key });
      setFailed(false);
    } catch {
      if (request === requestRef.current) setFailed(true);
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [fetchPage, scope, key]);

  useEffect(() => { void load(); }, [load]);

  const own = pages[key];
  const page = own ?? (last.scope === scope ? pages[last.key] : undefined);
  return { page, loading, failed, narrowing: own === undefined && page !== undefined && loading, load };
}
