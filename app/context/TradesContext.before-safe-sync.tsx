"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { createClient } from "../../lib/supabase/client";

export type Trade = {
  id: number | string;
  date: string;
  symbol: string;
  side: string;
  quantity: number;
  entry: number;
  exit: number;
  strategy: string;
  profit: number;
  risk: number;

  direction?: string;
  grossProfit?: number;
  broker?: string;
  account?: string;
  route?: string;
  stop?: number;
  target?: number;
  notes?: string;
  screenshotUrl?: string;
  source?: string;
  sourceKey?: string;
  fees?: number;
  commission?: number;
  open?: boolean;
};

type CloudTradeRow = {
  id: string;
  trade_date: string;
  symbol: string;
  side: string | null;
  direction: string | null;
  quantity: number | string | null;
  entry: number | string | null;
  exit: number | string | null;
  profit: number | string | null;
  gross_profit: number | string | null;
  fees: number | string | null;
  commission: number | string | null;
  risk: number | string | null;
  stop_price: number | string | null;
  target_price: number | string | null;
  strategy: string | null;
  broker: string | null;
  account: string | null;
  route: string | null;
  source: string | null;
  source_key: string | null;
  notes: string | null;
  screenshot_url: string | null;
  is_open: boolean | null;
};

type TradesContextType = {
  trades: Trade[];
  addTrade: (trade: Trade) => void;
  clearTrades: () => void;
  setTrades: (trades: Trade[]) => void;
};

const TradesContext = createContext<TradesContextType | undefined>(undefined);

function n(value: unknown) {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

function optionalNumber(value: unknown) {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }

  return n(value);
}

function cloudRowToTrade(row: CloudTradeRow): Trade {
  return {
    id: row.id,
    date: row.trade_date,
    symbol: row.symbol || "UNKNOWN",
    side: row.side || "",
    direction: row.direction || undefined,
    quantity: n(row.quantity),
    entry: n(row.entry),
    exit: n(row.exit),
    profit: n(row.profit),
    grossProfit: n(row.gross_profit),
    fees: n(row.fees),
    commission: n(row.commission),
    risk: n(row.risk),
    stop: optionalNumber(row.stop_price),
    target: optionalNumber(row.target_price),
    strategy: row.strategy || "",
    broker: row.broker || undefined,
    account: row.account || undefined,
    route: row.route || undefined,
    source: row.source || undefined,
    sourceKey: row.source_key || undefined,
    notes: row.notes || undefined,
    screenshotUrl: row.screenshot_url || undefined,
    open: Boolean(row.is_open),
  };
}

function makeSourceKey(trade: Trade, index: number) {
  if (trade.sourceKey) {
    return trade.sourceKey;
  }

  const uniquePart =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`;

  return `edgelog-${String(trade.id)}-${uniquePart}`;
}

function prepareTrades(trades: Trade[]) {
  return trades.map((trade, index) => ({
    ...trade,
    sourceKey: makeSourceKey(trade, index),
  }));
}

function tradeToCloudRow(trade: Trade, userId: string) {
  return {
    user_id: userId,
    source_key: trade.sourceKey,
    trade_date: trade.date,
    symbol: trade.symbol || "UNKNOWN",
    side: trade.side || null,
    direction: trade.direction || null,
    quantity: n(trade.quantity),
    entry: n(trade.entry),
    exit: n(trade.exit),
    profit: n(trade.profit),
    gross_profit: n(trade.grossProfit ?? trade.profit),
    fees: n(trade.fees),
    commission: n(trade.commission),
    risk: n(trade.risk),
    stop_price: trade.stop ?? null,
    target_price: trade.target ?? null,
    strategy: trade.strategy || null,
    broker: trade.broker || null,
    account: trade.account || null,
    route: trade.route || null,
    source: trade.source || "EDGELOG_APP",
    notes: trade.notes || null,
    screenshot_url: trade.screenshotUrl || null,
    is_open: Boolean(trade.open),
  };
}

export function TradesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [trades, setTradesState] = useState<Trade[]>([]);
  const [storageLoaded, setStorageLoaded] = useState(false);
  const syncSequence = useRef(0);
  const activeLocalKey = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();

    async function loadTradesForCurrentUser() {
      setStorageLoaded(false);

      try {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (!user) {
  activeLocalKey.current = null;

  if (!cancelled) {
    setTradesState([]);
    setStorageLoaded(true);
  }

  return;
}

if (userError) {
  throw userError;
}
        const userLocalKey = `trades:${user.id}`;
        const userBackupKey = `trades_precloud_backup:${user.id}`;
        activeLocalKey.current = userLocalKey;

        let userLocalFallback: Trade[] = [];

        try {
          const savedForUser = localStorage.getItem(userLocalKey);

          if (savedForUser) {
            const parsed = JSON.parse(savedForUser);

            if (Array.isArray(parsed)) {
              userLocalFallback = parsed;
            }
          }
        } catch (localError) {
          console.error("Failed to load the user-specific local fallback:", localError);
        }

        const { data, error } = await supabase
          .from("trades")
          .select("*")
          .order("trade_date", { ascending: true });

        if (error) {
          throw error;
        }

        if (!cancelled) {
          const cloudTrades = ((data || []) as CloudTradeRow[]).map(
            cloudRowToTrade
          );

          if (
            !localStorage.getItem(userBackupKey) &&
            userLocalFallback.length > 0
          ) {
            localStorage.setItem(
              userBackupKey,
              JSON.stringify(userLocalFallback)
            );
          }

          setTradesState(cloudTrades);
          localStorage.setItem(userLocalKey, JSON.stringify(cloudTrades));
          console.info(
            `Loaded ${cloudTrades.length} trades from Supabase cloud storage for the signed-in user.`
          );
        }
      } catch (error) {
        console.error(
          "Cloud trade loading failed. EdgeLog is using the signed-in user's local fallback:",
          error
        );

        if (!cancelled) {
          const fallbackKey = activeLocalKey.current;
          let fallbackTrades: Trade[] = [];

          if (fallbackKey) {
            try {
              const saved = localStorage.getItem(fallbackKey);
              const parsed = saved ? JSON.parse(saved) : [];
              fallbackTrades = Array.isArray(parsed) ? parsed : [];
            } catch (localError) {
              console.error("Failed to read the user-specific fallback:", localError);
            }
          }

          setTradesState(fallbackTrades);
        }
      } finally {
        if (!cancelled) {
          setStorageLoaded(true);
        }
      }
    }

    void loadTradesForCurrentUser();

    const {
  data: { subscription },
} = supabase.auth.onAuthStateChange(
  (_event, session) => {
    if (!session?.user) {
      activeLocalKey.current = null;
      setTradesState([]);
      setStorageLoaded(true);
      return;
    }

    void loadTradesForCurrentUser();
  }
);
    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!storageLoaded || !activeLocalKey.current) return;

    try {
      localStorage.setItem(activeLocalKey.current, JSON.stringify(trades));
    } catch (error) {
      console.error("Failed to save the user-specific local backup:", error);
    }
  }, [trades, storageLoaded]);

  async function syncCloudSnapshot(nextTrades: Trade[]) {
    const sequence = ++syncSequence.current;

    try {
      const supabase = createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw userError || new Error("No authenticated user was found.");
      }

      const rows = nextTrades.map((trade) => tradeToCloudRow(trade, user.id));

      if (rows.length > 0) {
        const { error: upsertError } = await supabase.from("trades").upsert(rows, {
          onConflict: "user_id,source_key",
        });

        if (upsertError) {
          throw upsertError;
        }
      }

      // A newer state change started while this request was running.
      // Stop this older sync before it can delete rows from the newer snapshot.
      if (sequence !== syncSequence.current) {
        return;
      }

      const { data: existingRows, error: existingError } = await supabase
        .from("trades")
        .select("id, source_key");

      if (existingError) {
        throw existingError;
      }

      const desiredKeys = new Set(
        nextTrades.map((trade) => trade.sourceKey).filter(Boolean)
      );

      const idsToDelete = (existingRows || [])
        .filter((row) => !row.source_key || !desiredKeys.has(row.source_key))
        .map((row) => row.id);

      // Check again immediately before the destructive step.
      if (sequence !== syncSequence.current) {
        return;
      }

      if (idsToDelete.length > 0) {
        const { error: deleteError } = await supabase
          .from("trades")
          .delete()
          .in("id", idsToDelete);

        if (deleteError) {
          throw deleteError;
        }
      }

      if (sequence === syncSequence.current) {
        console.info(`Synced ${nextTrades.length} trades to Supabase.`);
      }
    } catch (error) {
      console.error(
        "Cloud trade sync failed. The local backup was preserved:",
        error
      );
    }
  }

  function addTrade(trade: Trade) {
    setTradesState((previousTrades) => {
      const nextTrades = prepareTrades([...previousTrades, trade]);
      void syncCloudSnapshot(nextTrades);
      return nextTrades;
    });
  }

  function clearTrades() {
    if (!confirm("Delete ALL trades from EdgeLog and Supabase?")) {
      return;
    }

    setTradesState([]);

    if (activeLocalKey.current) {
      localStorage.removeItem(activeLocalKey.current);
    }

    void syncCloudSnapshot([]);
  }

  function setTrades(newTrades: Trade[]) {
    const nextTrades = prepareTrades(
      Array.isArray(newTrades) ? newTrades : []
    );

    setTradesState(nextTrades);
    void syncCloudSnapshot(nextTrades);
  }

  return (
    <TradesContext.Provider
      value={{
        trades,
        addTrade,
        clearTrades,
        setTrades,
      }}
    >
      {children}
    </TradesContext.Provider>
  );
}

export function useTrades() {
  const context = useContext(TradesContext);

  if (!context) {
    throw new Error("useTrades must be used inside TradesProvider");
  }

  return context;
}
