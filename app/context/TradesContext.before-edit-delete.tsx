"use client";

import {
  createContext,
  useCallback,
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

export type AddTradesResult = {
  success: boolean;
  added: number;
  skipped: number;
  error?: string;
};

type TradesContextType = {
  trades: Trade[];
  storageLoaded: boolean;
  syncing: boolean;
  syncError: string | null;

  addTrade: (trade: Trade) => void;

  addTrades: (
    newTrades: Trade[]
  ) => Promise<AddTradesResult>;

  setTrades: (trades: Trade[]) => void;

  clearTrades: () => void;
};

const TradesContext = createContext<
  TradesContextType | undefined
>(undefined);

function n(value: unknown): number {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return 0;
  }

  const result = Number(value);

  return Number.isFinite(result) ? result : 0;
}

function optionalNumber(value: unknown) {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return undefined;
  }

  return n(value);
}

function cloudRowToTrade(
  row: CloudTradeRow
): Trade {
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

function createSourceKey(trade: Trade) {
  if (trade.sourceKey) {
    return trade.sourceKey;
  }

  const random =
    typeof crypto !== "undefined" &&
    "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()
          .toString(36)
          .slice(2)}`;

  return `edgelog-${String(trade.id)}-${random}`;
}

function prepareTrade(trade: Trade): Trade {
  return {
    ...trade,
    sourceKey: createSourceKey(trade),
  };
}

function tradeToCloudRow(
  trade: Trade,
  userId: string
) {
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
    gross_profit: n(
      trade.grossProfit ?? trade.profit
    ),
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

function localKey(userId: string) {
  return `trades:${userId}`;
}

export function TradesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [trades, setTradesState] =
    useState<Trade[]>([]);

  const [storageLoaded, setStorageLoaded] =
    useState(false);

  const [syncing, setSyncing] =
    useState(false);

  const [syncError, setSyncError] =
    useState<string | null>(null);

  const activeUserId =
    useRef<string | null>(null);

  const tradesRef =
    useRef<Trade[]>([]);

  const busyRef =
    useRef(false);

  const authGeneration =
    useRef(0);

  const setVisibleTrades = useCallback(
    (nextTrades: Trade[]) => {
      tradesRef.current = nextTrades;
      setTradesState(nextTrades);
    },
    []
  );

  useEffect(() => {
    let cancelled = false;

    const supabase = createClient();

    async function loadTrades() {
      const generation =
        ++authGeneration.current;

      setStorageLoaded(false);
      setSyncError(null);

      try {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError) {
          throw userError;
        }

        if (
          cancelled ||
          generation !== authGeneration.current
        ) {
          return;
        }

        if (!user) {
          activeUserId.current = null;
          setVisibleTrades([]);
          return;
        }

        activeUserId.current = user.id;

        const { data, error } = await supabase
          .from("trades")
          .select("*")
          .eq("user_id", user.id)
          .order("trade_date", {
            ascending: true,
          });

        if (error) {
          throw error;
        }

        if (
          cancelled ||
          generation !== authGeneration.current ||
          activeUserId.current !== user.id
        ) {
          return;
        }

        const cloudTrades = (
          (data || []) as CloudTradeRow[]
        ).map(cloudRowToTrade);

        const key = localKey(user.id);
        const backupKey =
          `trades_precloud_backup:${user.id}`;

        try {
          const oldLocal =
            localStorage.getItem(key);

          if (
            oldLocal &&
            !localStorage.getItem(backupKey)
          ) {
            localStorage.setItem(
              backupKey,
              oldLocal
            );
          }

          localStorage.setItem(
            key,
            JSON.stringify(cloudTrades)
          );
        } catch (storageError) {
          console.warn(
            "Local backup unavailable:",
            storageError
          );
        }

        setVisibleTrades(cloudTrades);

        console.info(
          `Loaded ${cloudTrades.length} cloud trades.`
        );
      } catch (error) {
        console.error(
          "Trade loading failed:",
          error
        );

        if (
          !cancelled &&
          generation === authGeneration.current
        ) {
          const userId =
            activeUserId.current;

          let fallback: Trade[] = [];

          if (userId) {
            try {
              const saved =
                localStorage.getItem(
                  localKey(userId)
                );

              const parsed = saved
                ? JSON.parse(saved)
                : [];

              if (Array.isArray(parsed)) {
                fallback = parsed;
              }
            } catch (storageError) {
              console.error(
                "Fallback loading failed:",
                storageError
              );
            }
          }

          setVisibleTrades(fallback);

          setSyncError(
            "Cloud loading failed. Local data may be displayed."
          );
        }
      } finally {
        if (
          !cancelled &&
          generation === authGeneration.current
        ) {
          setStorageLoaded(true);
        }
      }
    }

    void loadTrades();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (!session?.user) {
          authGeneration.current += 1;
          activeUserId.current = null;

          setVisibleTrades([]);
          setStorageLoaded(true);
          setSyncError(null);

          return;
        }

        void loadTrades();
      }
    );

    return () => {
      cancelled = true;
      authGeneration.current += 1;
      subscription.unsubscribe();
    };
  }, [setVisibleTrades]);

  const addTrades = useCallback(
    async (
      newTrades: Trade[]
    ): Promise<AddTradesResult> => {
      if (
        !storageLoaded ||
        !activeUserId.current
      ) {
        return {
          success: false,
          added: 0,
          skipped: 0,
          error:
            "Trades are not ready. Please sign in and wait for loading.",
        };
      }

      if (busyRef.current) {
        return {
          success: false,
          added: 0,
          skipped: 0,
          error:
            "Another save is in progress. Please wait.",
        };
      }

      if (!Array.isArray(newTrades)) {
        return {
          success: false,
          added: 0,
          skipped: 0,
          error: "Invalid trade list.",
        };
      }

      if (newTrades.length === 0) {
        return {
          success: true,
          added: 0,
          skipped: 0,
        };
      }

      busyRef.current = true;
      setSyncing(true);
      setSyncError(null);

      const expectedUserId =
        activeUserId.current;

      const expectedGeneration =
        authGeneration.current;

      try {
        const supabase = createClient();

        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (
          userError ||
          !user ||
          user.id !== expectedUserId ||
          expectedGeneration !==
            authGeneration.current
        ) {
          throw new Error(
            "Authentication changed. Import cancelled."
          );
        }

        const prepared =
          newTrades.map(prepareTrade);

        const seen = new Set<string>();

        const unique = prepared.filter(
          (trade) => {
            const key = trade.sourceKey;

            if (!key || seen.has(key)) {
              return false;
            }

            seen.add(key);
            return true;
          }
        );

        const { data: existing, error: readError } =
          await supabase
            .from("trades")
            .select("source_key")
            .eq("user_id", user.id);

        if (readError) {
          throw readError;
        }

        const existingKeys = new Set(
          (existing || [])
            .map((row) => row.source_key)
            .filter(Boolean)
        );

        const toInsert = unique.filter(
          (trade) =>
            !existingKeys.has(trade.sourceKey)
        );

        const skipped =
          newTrades.length - toInsert.length;

        if (toInsert.length === 0) {
          return {
            success: true,
            added: 0,
            skipped,
          };
        }

        if (
          expectedGeneration !==
            authGeneration.current ||
          activeUserId.current !== user.id
        ) {
          throw new Error(
            "User changed before saving."
          );
        }

        const rows = toInsert.map(
          (trade) =>
            tradeToCloudRow(
              trade,
              user.id
            )
        );

        // INSERT ONLY.
        // Never update or delete existing rows.
        const { data: inserted, error: insertError } =
          await supabase
            .from("trades")
            .insert(rows)
            .select("*");

        if (insertError) {
          throw insertError;
        }

        const savedRows =
          (inserted || []) as CloudTradeRow[];

        if (
          savedRows.length !==
          toInsert.length
        ) {
          throw new Error(
            "The database did not confirm every inserted trade. Check Supabase before retrying."
          );
        }

        if (
          expectedGeneration !==
            authGeneration.current ||
          activeUserId.current !== user.id
        ) {
          throw new Error(
            "The account changed during saving. Check Supabase before retrying."
          );
        }

        const savedTrades =
          savedRows.map(cloudRowToTrade);

        const current =
          tradesRef.current;

        const currentKeys = new Set(
          current
            .map((trade) => trade.sourceKey)
            .filter(Boolean)
        );

        const additions =
          savedTrades.filter(
            (trade) =>
              !currentKeys.has(trade.sourceKey)
          );

        const updated = [
          ...current,
          ...additions,
        ];

        setVisibleTrades(updated);

        try {
          localStorage.setItem(
            localKey(user.id),
            JSON.stringify(updated)
          );
        } catch (storageError) {
          console.warn(
            "Local backup failed:",
            storageError
          );
        }

        console.info(
          `Confirmed ${savedRows.length} new trades in Supabase.`
        );

        return {
          success: true,
          added: savedRows.length,
          skipped,
        };
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unknown synchronization error.";

        console.error(
          "Trade saving failed:",
          error
        );

        setSyncError(message);

        return {
          success: false,
          added: 0,
          skipped: 0,
          error: message,
        };
      } finally {
        busyRef.current = false;
        setSyncing(false);
      }
    },
    [
      storageLoaded,
      setVisibleTrades,
    ]
  );

  function addTrade(trade: Trade) {
    void addTrades([trade]).then(
      (result) => {
        if (!result.success) {
          console.error(
            "Trade was not saved:",
            result.error
          );
        }
      }
    );
  }

  function setTrades(newTrades: Trade[]) {
    // Legacy compatibility:
    // Only insert records not already in the cloud.
    // Never replace or delete existing records.

    if (!Array.isArray(newTrades)) {
      return;
    }

    void addTrades(newTrades);
  }

  function clearTrades() {
    alert(
      "Clear All Trades is disabled to protect your Supabase records."
    );
  }

  return (
    <TradesContext.Provider
      value={{
        trades,
        storageLoaded,
        syncing,
        syncError,
        addTrade,
        addTrades,
        setTrades,
        clearTrades,
      }}
    >
      {children}
    </TradesContext.Provider>
  );
}

export function useTrades() {
  const context =
    useContext(TradesContext);

  if (!context) {
    throw new Error(
      "useTrades must be used inside TradesProvider"
    );
  }

  return context;
}