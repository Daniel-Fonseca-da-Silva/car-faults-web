"use client";

import { useCallback, useEffect, useState } from "react";

// Like useState for a string, but the value is also kept in sessionStorage so
// it survives remounts such as a locale change (which swaps the [locale]
// route segment and unmounts the page's client components). The stored value
// is read after mount rather than in the initializer, so server and client
// render the same markup and hydration does not mismatch.
export function useSessionStringState(
  key: string,
  initialValue = ""
): [string, (next: string) => void] {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem(key);
      // Syncing from an external store (storage) on mount is the one case
      // where this effect is the right tool; see the comment above.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (stored !== null) setValue(stored);
    } catch {
      // Storage can be blocked (private mode, disabled cookies): keep the
      // in-memory value only.
    }
  }, [key]);

  const setPersistedValue = useCallback(
    (next: string) => {
      setValue(next);
      try {
        window.sessionStorage.setItem(key, next);
      } catch {
        // Ignored: see above.
      }
    },
    [key]
  );

  return [value, setPersistedValue];
}
