"use client";

import { useEffect, useState } from "react";
import { createClient } from "./supabase/client";

/**
 * The default "Risk Per Trade" from Settings (Supabase user_settings, with
 * the browser copy as a fallback). 0 means no default risk is set.
 */
function readLocal(): number {
  try {
    const stored = JSON.parse(window.localStorage.getItem("riskSettings") || "null");
    const value = Number(stored?.riskPerTrade);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function useDefaultRisk(): number {
  const [risk, setRisk] = useState(0);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      const local = readLocal();
      if (active && local > 0) setRisk((current) => current || local);
    });

    void (async () => {
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;
        const { data } = await supabase
          .from("user_settings")
          .select("risk_per_trade")
          .eq("user_id", user.id)
          .maybeSingle();
        const value = Number(data?.risk_per_trade);
        if (active && Number.isFinite(value) && value > 0) setRisk(value);
      } catch {
        // Keep the browser copy.
      }
    })();

    // Other panels also save "riskSettings" (some without a risk amount);
    // only a real amount may replace the current value.
    const onUpdate = () => {
      const local = readLocal();
      if (local > 0) setRisk(local);
    };
    window.addEventListener("riskUpdated", onUpdate);
    return () => {
      active = false;
      window.removeEventListener("riskUpdated", onUpdate);
    };
  }, []);

  return risk;
}
