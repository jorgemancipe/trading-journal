"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import {
  DEFAULT_VIEW,
  filterByView,
  readView,
  resolveView,
  saveView,
  subscribeView,
} from "../../lib/accountView";
import { useAccountNames } from "../../lib/accountNames";
import { findExtraCopies, findMiscalculated, findReplaced } from "../../lib/tradeCheck";
import { riskFromStop } from "../../lib/risk";
import { createClient } from "../../lib/supabase/client";

/*
 * EDGELOG TRADE CONTEXT
 *
 * Existing functionality:
 * - Cloud loading
 * - Manual trade insertion
 * - DAS CSV insertion
 * - Duplicate source-key protection
 * - Local safety backup
 *
 * New functionality:
 * - Individual trade updating
 * - Individual trade deletion
 * - Test-environment restriction
 * - Confirmed database operations
 *
 * Bulk deletion remains disabled.
 */

const TEST_SUPABASE_HOST =
  "jtzpalufdlhiqrwqzruj.supabase.co";


/** Supabase returns at most 1,000 rows per request; read every page. */
const PAGE_SIZE = 1000;
const INSERT_SIZE = 500;

async function fetchAllPages<Row>(
  page: (
    from: number,
    to: number
  ) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
): Promise<{ data: Row[]; error: { message: string } | null }> {
  const rows: Row[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) return { data: rows, error };
    const batch = (data || []) as Row[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }

  return { data: rows, error: null };
}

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
  // Exit time (New York), saved for imported trades; used by trade charts.
  exitDate?: string;
  // Review grade: A+, A, B, C or D (empty = not graded).
  grade?: string;
};

export type TradeReview = {
  strategy: string;
  grade: string;
  notes: string;
  // Stop price: a number sets it (and the trade's dollar risk), null clears
  // it, undefined leaves stop and risk unchanged.
  stop?: number | null;
};

export type ReviewResult = TradeMutationResult & {
  // True when the grade could not be saved because supabase/trades_grade.sql
  // has not been run yet (setup and notes were still saved).
  gradeNotSaved?: boolean;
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
  // Present once supabase/trades_exit_date.sql has been run.
  exit_date?: string | null;
  // Present once supabase/trades_grade.sql has been run.
  grade?: string | null;
};

export type AddTradesResult = {
  success: boolean;
  added: number;
  skipped: number;
  error?: string;
};

export type TradeMutationResult = {
  success: boolean;
  error?: string;
};

export type FixTradesResult = TradeMutationResult & {
  removed: number;
  corrected: number;
};

type TradesContextType = {
  // Trades of the accounts chosen in the account bar. Pages use this one.
  trades: Trade[];
  // Every trade, whatever is chosen. For duplicate checks and totals by account.
  allTrades: Trade[];
  // See lib/accountView.ts.
  view: string;
  setView: (view: string) => void;
  storageLoaded: boolean;
  syncing: boolean;
  syncError: string | null;

  canManageTrades: boolean;

  addTrade: (trade: Trade) => void;

  addTrades: (
    newTrades: Trade[]
  ) => Promise<AddTradesResult>;

  updateTrade: (
    trade: Trade
  ) => Promise<TradeMutationResult>;

  // Saves only the review fields (setup, grade, notes). Allowed in
  // production: it never changes prices, quantities or P&L.
  reviewTrade: (
    tradeId: string,
    review: TradeReview
  ) => Promise<ReviewResult>;

  deleteTrade: (
    tradeId: string
  ) => Promise<TradeMutationResult>;

  // Settings > Trade check. Removes extra copies and corrects miscalculated
  // profit. It works out the list again itself, so nothing else can be changed.
  fixTrades: () => Promise<FixTradesResult>;

  // The trades saved in the cloud right now (another browser may have added
  // some). Null if they can't be read.
  readSavedTrades: () => Promise<Trade[] | null>;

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

  return Number.isFinite(result)
    ? result
    : 0;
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

function isValidUUID(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
}

function isTestEnvironment(): boolean {
  const rawUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (!rawUrl) {
    return false;
  }

  try {
    const url = new URL(rawUrl);

    return (
      url.protocol === "https:" &&
      url.hostname === TEST_SUPABASE_HOST &&
      (url.pathname === "/" ||
        url.pathname === "") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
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
    exitDate: row.exit_date || undefined,
    grade: row.grade || undefined,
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
    ...(trade.exitDate ? { exit_date: trade.exitDate } : {}),
  };
}

/** True when Supabase rejected a row because exit_date doesn't exist yet. */
export const REVIEW_GRADES = ["A+", "A", "B", "C", "D"];

function missingExitDateColumn(error: { message?: string } | null) {
  return Boolean(error?.message && error.message.includes("exit_date"));
}

/*
 * Updates intentionally exclude:
 * - id
 * - user_id
 * - source_key
 * - source
 *
 * This preserves the identity and provenance
 * of an existing trading record.
 */
function tradeToUpdateRow(trade: Trade) {
  return {
    trade_date: trade.date,
    symbol: trade.symbol.trim().toUpperCase(),
    side: trade.side || null,
    direction: trade.direction || null,
    quantity: trade.quantity,
    entry: trade.entry,
    exit: trade.exit,
    profit: trade.profit,
    gross_profit:
      trade.grossProfit ?? trade.profit,
    fees: trade.fees ?? 0,
    commission: trade.commission ?? 0,
    risk: trade.risk,
    stop_price: trade.stop ?? null,
    target_price: trade.target ?? null,
    strategy: trade.strategy || null,
    broker: trade.broker || null,
    account: trade.account || null,
    route: trade.route || null,
    notes: trade.notes || null,
    screenshot_url: trade.screenshotUrl || null,
    is_open: Boolean(trade.open),
  };
}

function validateTradeForUpdate(
  trade: Trade
): string | null {
  if (!isValidUUID(trade.id)) {
    return "Invalid Supabase trade ID.";
  }

  if (
    !trade.symbol ||
    !trade.symbol.trim()
  ) {
    return "A trade symbol is required.";
  }

  if (
    !trade.date ||
    !Number.isFinite(
      new Date(trade.date).getTime()
    )
  ) {
    return "A valid trade date is required.";
  }

  if (
    !Number.isFinite(trade.quantity) ||
    !Number.isInteger(trade.quantity) ||
    trade.quantity <= 0
  ) {
    return "Quantity must be a positive whole number.";
  }

  if (
    !Number.isFinite(trade.entry) ||
    trade.entry <= 0
  ) {
    return "Entry price must be greater than zero.";
  }

  if (
    !Number.isFinite(trade.exit) ||
    (trade.open
      ? trade.exit < 0
      : trade.exit <= 0)
  ) {
    return "Invalid exit price.";
  }

  const numericValues = [
    trade.profit,
    trade.risk,
    trade.grossProfit ?? trade.profit,
    trade.fees ?? 0,
    trade.commission ?? 0,
    trade.stop ?? 0,
    trade.target ?? 0,
  ];

  if (
    numericValues.some(
      (value) => !Number.isFinite(value)
    )
  ) {
    return "Trade contains an invalid number.";
  }

  if (
    trade.risk < 0 ||
    (trade.fees ?? 0) < 0 ||
    (trade.commission ?? 0) < 0 ||
    (trade.stop ?? 0) < 0 ||
    (trade.target ?? 0) < 0
  ) {
    return "Risk, fees, stop, and target cannot be negative.";
  }

  return null;
}

function localKey(userId: string) {
  return `trades:${userId}`;
}

export function TradesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [allTrades, setTradesState] =
    useState<Trade[]>([]);

  const savedView = useSyncExternalStore(
    subscribeView,
    readView,
    () => DEFAULT_VIEW
  );

  const accountNames = useAccountNames();
  const view = resolveView(savedView, allTrades, accountNames);

  const trades = useMemo(
    () => filterByView(allTrades, view),
    [allTrades, view]
  );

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

  const canManageTrades =
    isTestEnvironment();

  const setVisibleTrades = useCallback(
    (nextTrades: Trade[]) => {
      tradesRef.current = nextTrades;
      setTradesState(nextTrades);
    },
    []
  );

  const saveLocalSnapshot = useCallback(
    (
      userId: string,
      nextTrades: Trade[]
    ) => {
      try {
        localStorage.setItem(
          localKey(userId),
          JSON.stringify(nextTrades)
        );
      } catch (storageError) {
        console.warn(
          "Local backup failed:",
          storageError
        );
      }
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
          generation !==
            authGeneration.current
        ) {
          return;
        }

        if (!user) {
          activeUserId.current = null;
          setVisibleTrades([]);
          return;
        }

        activeUserId.current = user.id;

        const { data, error } = await fetchAllPages<CloudTradeRow>(
          (from, to) =>
            supabase
              .from("trades")
              .select("*")
              .eq("user_id", user.id)
              .order("trade_date", { ascending: true })
              .order("id", { ascending: true })
              .range(from, to)
        );

        if (error) {
          throw error;
        }

        if (
          cancelled ||
          generation !==
            authGeneration.current ||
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
          generation ===
            authGeneration.current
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
          generation ===
            authGeneration.current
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

  /*
   * Existing insert-only saving.
   * This behavior is preserved.
   */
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

        const {
          data: existing,
          error: readError,
        } = await fetchAllPages<{ source_key: string | null }>(
          (from, to) =>
            supabase
              .from("trades")
              .select("source_key, id")
              .eq("user_id", user.id)
              .order("id", { ascending: true })
              .range(from, to)
        );

        if (readError) {
          throw readError;
        }

        const existingKeys = new Set<string | null | undefined>(
          (existing || [])
            .map((row) => row.source_key)
            .filter(Boolean)
        );

        const toInsert = unique.filter(
          (trade) =>
            !existingKeys.has(trade.sourceKey)
        );

        const skipped =
          newTrades.length -
          toInsert.length;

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

        // In parts: Supabase answers with at most 1,000 rows at a time.
        const savedRows: CloudTradeRow[] = [];
        let saveProblem: unknown = null;

        for (let start = 0; start < rows.length; start += INSERT_SIZE) {
          const part = rows.slice(start, start + INSERT_SIZE);

          let {
            data: inserted,
            error: insertError,
          } = await supabase
            .from("trades")
            .insert(part)
            .select("*");

          // Before supabase/trades_exit_date.sql is run, save without the
          // exit time instead of failing.
          if (missingExitDateColumn(insertError)) {
            const withoutExit = part.map(
              // eslint-disable-next-line @typescript-eslint/no-unused-vars
              ({ exit_date, ...rest }: Record<string, unknown>) => rest
            );

            ({ data: inserted, error: insertError } = await supabase
              .from("trades")
              .insert(withoutExit)
              .select("*"));
          }

          savedRows.push(...((inserted || []) as CloudTradeRow[]));

          if (insertError) {
            saveProblem = insertError;
            break;
          }

          if ((inserted || []).length !== part.length) {
            saveProblem = new Error(
              "The database did not confirm every inserted trade. Check Supabase before retrying."
            );
            break;
          }
        }

        if (saveProblem && savedRows.length === 0) {
          throw saveProblem;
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

        saveLocalSnapshot(
          user.id,
          updated
        );

        console.info(
          `Confirmed ${savedRows.length} new trades in Supabase.`
        );

        if (saveProblem) {
          console.error("Trade saving stopped early:", saveProblem);
          const message = `Only ${savedRows.length} of ${toInsert.length} trades were saved. Refresh EdgeLog and import again: saved trades are skipped.`;
          setSyncError(message);
          return {
            success: false,
            added: savedRows.length,
            skipped,
            error: message,
          };
        }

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
      saveLocalSnapshot,
    ]
  );

  /*
   * New: update one existing trade.
   *
   * Available only in EdgeLog-Test.
   */
  const updateTrade = useCallback(
    async (
      updatedTrade: Trade
    ): Promise<TradeMutationResult> => {
      if (!isTestEnvironment()) {
        return {
          success: false,
          error:
            "Trade editing is disabled outside EdgeLog-Test.",
        };
      }

      if (
        !storageLoaded ||
        !activeUserId.current
      ) {
        return {
          success: false,
          error:
            "Trading records are not ready.",
        };
      }

      if (busyRef.current) {
        return {
          success: false,
          error:
            "Another database operation is in progress.",
        };
      }

      const validationError =
        validateTradeForUpdate(updatedTrade);

      if (validationError) {
        return {
          success: false,
          error: validationError,
        };
      }

      const tradeId =
        String(updatedTrade.id);

      const existingTrade =
        tradesRef.current.find(
          (trade) =>
            String(trade.id) === tradeId
        );

      if (!existingTrade) {
        return {
          success: false,
          error:
            "The selected trade was not found. Refresh EdgeLog before editing.",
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
            "Authentication changed. Update cancelled."
          );
        }

        if (!isTestEnvironment()) {
          throw new Error(
            "Test environment verification failed."
          );
        }

        const changes =
          tradeToUpdateRow(updatedTrade);

        const {
          data: updatedRows,
          error: updateError,
        } = await supabase
          .from("trades")
          .update(changes)
          .eq("id", tradeId)
          .eq("user_id", user.id)
          .select("*");

        if (updateError) {
          throw updateError;
        }

        const confirmedRows =
          (updatedRows || []) as CloudTradeRow[];

        if (confirmedRows.length !== 1) {
          throw new Error(
            "Supabase did not confirm exactly one updated trade. Check the database before retrying."
          );
        }

        if (
          expectedGeneration !==
            authGeneration.current ||
          activeUserId.current !== user.id
        ) {
          throw new Error(
            "Account changed during updating. Refresh EdgeLog."
          );
        }

        const confirmedTrade =
          cloudRowToTrade(confirmedRows[0]);

        const nextTrades =
          tradesRef.current.map(
            (trade) =>
              String(trade.id) === tradeId
                ? confirmedTrade
                : trade
          );

        setVisibleTrades(nextTrades);

        saveLocalSnapshot(
          user.id,
          nextTrades
        );

        return {
          success: true,
        };
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unknown update error.";

        console.error(
          "Trade update failed:",
          error
        );

        setSyncError(message);

        return {
          success: false,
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
      saveLocalSnapshot,
    ]
  );

  const reviewTrade = useCallback(
    async (
      tradeId: string,
      review: TradeReview
    ): Promise<ReviewResult> => {
      if (!storageLoaded || !activeUserId.current) {
        return { success: false, error: "Trading records are not ready." };
      }

      const grade = review.grade.trim();
      if (grade && !REVIEW_GRADES.includes(grade)) {
        return { success: false, error: "Grade must be A+, A, B, C or D." };
      }

      const expectedUserId = activeUserId.current;
      const expectedGeneration = authGeneration.current;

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
          expectedGeneration !== authGeneration.current
        ) {
          throw new Error("Authentication changed. Review not saved.");
        }

        const base: Record<string, string | number | null> = {
          strategy: review.strategy.trim().slice(0, 80) || null,
          notes: review.notes.trim().slice(0, 4000) || null,
        };

        if (review.stop !== undefined) {
          const current = tradesRef.current.find((trade) => String(trade.id) === tradeId);
          if (!current) throw new Error("Trade not found. Refresh EdgeLog.");
          if (review.stop === null) {
            base.stop_price = null;
            base.risk = 0;
          } else {
            if (!(review.stop > 0) || review.stop === Number(current.entry)) {
              throw new Error("The stop must be a price above 0 and different from the entry.");
            }
            base.stop_price = review.stop;
            base.risk = riskFromStop(current, review.stop);
          }
        }

        let gradeNotSaved = false;
        let result = await supabase
          .from("trades")
          .update({ ...base, grade: grade || null })
          .eq("id", tradeId)
          .eq("user_id", user.id)
          .select("*");

        if (result.error?.message?.includes("grade")) {
          // Grade column not created yet: save the rest.
          gradeNotSaved = true;
          result = await supabase
            .from("trades")
            .update(base)
            .eq("id", tradeId)
            .eq("user_id", user.id)
            .select("*");
        }

        if (result.error) throw result.error;

        const rows = (result.data || []) as CloudTradeRow[];
        if (rows.length !== 1) {
          throw new Error("Supabase did not confirm the review. Refresh EdgeLog and try again.");
        }

        if (activeUserId.current !== user.id) {
          throw new Error("Account changed. Refresh EdgeLog.");
        }

        const confirmed = cloudRowToTrade(rows[0]);
        const nextTrades = tradesRef.current.map((trade) =>
          String(trade.id) === tradeId ? confirmed : trade
        );
        setVisibleTrades(nextTrades);
        saveLocalSnapshot(user.id, nextTrades);

        return { success: true, gradeNotSaved };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Review could not be saved.";
        console.error("Trade review failed:", error);
        return { success: false, error: message };
      }
    },
    [storageLoaded, setVisibleTrades, saveLocalSnapshot]
  );

  /*
   * New: delete one existing trade.
   *
   * Available only in EdgeLog-Test.
   *
   * Confirmation must be requested by
   * the calling UI before invoking this.
   */
  const deleteTrade = useCallback(
    async (
      tradeId: string
    ): Promise<TradeMutationResult> => {
      if (!isTestEnvironment()) {
        return {
          success: false,
          error:
            "Trade deletion is disabled outside EdgeLog-Test.",
        };
      }

      if (!isValidUUID(tradeId)) {
        return {
          success: false,
          error:
            "Invalid Supabase trade ID.",
        };
      }

      if (
        !storageLoaded ||
        !activeUserId.current
      ) {
        return {
          success: false,
          error:
            "Trading records are not ready.",
        };
      }

      if (busyRef.current) {
        return {
          success: false,
          error:
            "Another database operation is in progress.",
        };
      }

      const existingTrade =
        tradesRef.current.find(
          (trade) =>
            String(trade.id) === tradeId
        );

      if (!existingTrade) {
        return {
          success: false,
          error:
            "The selected trade was not found.",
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
            "Authentication changed. Deletion cancelled."
          );
        }

        if (!isTestEnvironment()) {
          throw new Error(
            "Test environment verification failed."
          );
        }

        const {
          data: deletedRows,
          error: deleteError,
        } = await supabase
          .from("trades")
          .delete()
          .eq("id", tradeId)
          .eq("user_id", user.id)
          .select("id");

        if (deleteError) {
          throw deleteError;
        }

        if (
          !deletedRows ||
          deletedRows.length !== 1 ||
          deletedRows[0].id !== tradeId
        ) {
          throw new Error(
            "Supabase did not confirm deletion of exactly one trade. Check the database before retrying."
          );
        }

        if (
          expectedGeneration !==
            authGeneration.current ||
          activeUserId.current !== user.id
        ) {
          throw new Error(
            "Account changed during deletion. Refresh EdgeLog."
          );
        }

        const nextTrades =
          tradesRef.current.filter(
            (trade) =>
              String(trade.id) !== tradeId
          );

        setVisibleTrades(nextTrades);

        saveLocalSnapshot(
          user.id,
          nextTrades
        );

        return {
          success: true,
        };
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unknown deletion error.";

        console.error(
          "Trade deletion failed:",
          error
        );

        setSyncError(message);

        return {
          success: false,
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
      saveLocalSnapshot,
    ]
  );

  const readSavedTrades = useCallback(async (): Promise<Trade[] | null> => {
    const userId = activeUserId.current;
    if (!userId) return null;
    const supabase = createClient();
    const { data, error } = await fetchAllPages<CloudTradeRow>((from, to) =>
      supabase
        .from("trades")
        .select("*")
        .eq("user_id", userId)
        .order("trade_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    );
    if (error || activeUserId.current !== userId) return null;
    return ((data || []) as CloudTradeRow[]).map(cloudRowToTrade);
  }, []);

  const fixTrades = useCallback(async (): Promise<FixTradesResult> => {
    let removed = 0;
    let corrected = 0;

    if (!storageLoaded || !activeUserId.current) {
      return { success: false, removed, corrected, error: "Trading records are not ready." };
    }
    if (busyRef.current) {
      return { success: false, removed, corrected, error: "Another database operation is in progress." };
    }

    busyRef.current = true;
    setSyncing(true);
    const expectedUserId = activeUserId.current;

    const show = (nextTrades: Trade[]) => {
      setVisibleTrades(nextTrades);
      saveLocalSnapshot(expectedUserId, nextTrades);
    };

    try {
      const supabase = createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError || !user || user.id !== expectedUserId) {
        throw new Error("Authentication changed. Nothing more was changed.");
      }

      const extras = new Set(findExtraCopies(tradesRef.current).map((item) => item.extra));
      const outdated = findReplaced(tradesRef.current.filter((trade) => !extras.has(trade)));
      const extraIds = [...extras, ...outdated.map((item) => item.trade)].map((trade) => String(trade.id));
      for (let i = 0; i < extraIds.length; i += 50) {
        const batch = extraIds.slice(i, i + 50);
        const { data, error } = await supabase
          .from("trades")
          .delete()
          .in("id", batch)
          .eq("user_id", user.id)
          .select("id");
        if (error) throw error;
        const gone = new Set((data || []).map((row) => String(row.id)));
        removed += gone.size;
        if (activeUserId.current !== user.id) throw new Error("Account changed. Refresh EdgeLog.");
        show(tradesRef.current.filter((trade) => !gone.has(String(trade.id))));
        if (gone.size !== batch.length) {
          throw new Error("Supabase did not confirm every removal. Refresh EdgeLog and check again.");
        }
      }

      for (const item of findMiscalculated(tradesRef.current)) {
        const { data, error } = await supabase
          .from("trades")
          .update({ gross_profit: item.gross, profit: item.net })
          .eq("id", String(item.trade.id))
          .eq("user_id", user.id)
          .select("*");
        if (error) throw error;
        const rows = (data || []) as CloudTradeRow[];
        if (rows.length !== 1) throw new Error("Supabase did not confirm a correction. Refresh EdgeLog and check again.");
        if (activeUserId.current !== user.id) throw new Error("Account changed. Refresh EdgeLog.");
        const confirmed = cloudRowToTrade(rows[0]);
        show(tradesRef.current.map((trade) => (String(trade.id) === String(confirmed.id) ? confirmed : trade)));
        corrected++;
      }

      return { success: true, removed, corrected };
    } catch (error) {
      const message =
        error && typeof error === "object" && "message" in error
          ? String((error as { message: unknown }).message)
          : "Unknown error.";
      console.error("Trade check failed:", error);
      return { success: false, removed, corrected, error: message };
    } finally {
      busyRef.current = false;
      setSyncing(false);
    }
  }, [storageLoaded, setVisibleTrades, saveLocalSnapshot]);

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
    /*
     * Legacy compatibility.
     *
     * Only inserts new records.
     * Never replaces the entire cloud list.
     */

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
        allTrades,
        view,
        setView: saveView,
        storageLoaded,
        syncing,
        syncError,
        canManageTrades,
        addTrade,
        addTrades,
        updateTrade,
        reviewTrade,
        deleteTrade,
        fixTrades,
        readSavedTrades,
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