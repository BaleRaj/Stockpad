"use client";
// components/useApi.ts — load JSON for a screen.
// - Pass null to skip loading.
// - A newer request always wins: a slow older response can never overwrite fresh data.
// - reload() fetches the same URL again (after saving something) without blanking the screen.

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/lib/api-client";
import { useUI } from "./ui";

export function useApi<T>(url: string | null) {
  const { toast } = useUI();
  const [state, setState] = useState<{ url: string | null; data: T | null }>({ url: null, data: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!url) return;
    let current = true;
    api<T>(url).then(
      data => { if (current) setState({ url, data }); },
      e => { if (current) { setState(s => ({ url, data: s.data })); toast(errorText(e), "error"); } },
    );
    return () => { current = false; };
  }, [url, tick, toast]);

  const reload = useCallback(() => setTick(t => t + 1), []);
  return { data: state.data, loading: state.url !== url, reload };
}
