export type MonitorIntervalMinutes = 1 | 5 | 10;

export type MonitorCommand =
  | { kind: "help" }
  | { kind: "status" }
  | { kind: "stop" }
  | { kind: "restart" }
  | { kind: "tick"; sessionId?: string }
  | { kind: "start"; intervalMinutes: MonitorIntervalMinutes; symbols: string[] };

export type ResolvedSymbol = {
  input: string;
  code: string;
  secid: string;
  name: string;
};

export type QuoteSnapshot = {
  input: string;
  code: string;
  secid: string;
  name: string;
  lastPrice: number | null;
  pctChange: number | null;
  priceChange: number | null;
  volume: number | null;
  amount: number | null;
  high: number | null;
  low: number | null;
  open: number | null;
  prevClose: number | null;
};

export type StockModelFeatures = {
  intradayPosition: number;
  rolling60dPosition: number;
  dayPctZ: number;
  volumeZ: number;
  rsi14: number | null;
  bollingerPosition: number;
  return5mPct: number | null;
  offIntradayHighPct: number;
  aboveIntradayLowPct: number;
};

export type StockAlert =
  | "strong_high_watch"
  | "high_watch"
  | "strong_low_watch"
  | "low_watch"
  | "neutral";

export type StockModelSnapshot = {
  probHighPct: number;
  probLowPct: number;
  alert: StockAlert;
  confidence: "low" | "medium" | "high";
  features: StockModelFeatures;
};

export type StockSnapshot = QuoteSnapshot & {
  model: StockModelSnapshot;
};

export type MonitorSnapshot = {
  timestamp: string;
  stocks: StockSnapshot[];
};

export type MonitorSessionState = {
  sessionKey: string;
  sessionId?: string;
  intervalMinutes: MonitorIntervalMinutes;
  symbols: string[];
  running: boolean;
  mode?: "webchat-cron" | "direct-timer";
  route?:
    | {
        kind: "webchat";
        channel: "webchat";
      }
    | {
        kind: "direct";
        channel: string;
        to: string;
        accountId?: string;
        threadId?: string | number;
      };
  startedAt?: string;
  lastUpdatedAt?: string;
  lastResult?: MonitorSnapshot;
};

export type ThsAccountField = {
  label: string;
  value?: number | string | null;
  raw?: string;
};

export type ThsAccountPayload =
  | {
      ok: true;
      source: string;
      timestamp: string;
      summary: Record<string, ThsAccountField>;
    }
  | {
      ok: false;
      source: string;
      timestamp: string;
      error_code: string;
      reason: string;
    };
