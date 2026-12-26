import { useEffect, useState } from "react";

import { getBanhammerCount } from "./banhammer";

/* The count behind the Banhammer badge on the admin menu. Same shape as
   banned-users-alert.ts; the page publishes it as cases are decided. */

const POLL_MS = 5 * 60_000;

let current = 0;
let inFlight: Promise<void> | null = null;
const listeners = new Set<(count: number) => void>();

function publish(next: number): void {
  current = next;
  for (const listener of listeners) listener(next);
}

export function publishBanhammerAlert(count: number): void {
  publish(count);
}

export function refreshBanhammerAlert(): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = getBanhammerCount()
    .then((count) => publish(count))
    .catch(() => {})
    .finally(() => { inFlight = null; });
  return inFlight;
}

export function useBanhammerAlert(enabled: boolean): number {
  const [count, setCount] = useState(current);

  useEffect(() => {
    if (!enabled) {
      setCount(0);
      return;
    }
    setCount(current);
    listeners.add(setCount);
    void refreshBanhammerAlert();

    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refreshBanhammerAlert();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshBanhammerAlert();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      listeners.delete(setCount);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled]);

  return enabled ? count : 0;
}
