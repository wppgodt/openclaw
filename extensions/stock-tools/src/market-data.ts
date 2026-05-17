import type {
  MonitorSnapshot,
  QuoteSnapshot,
  ResolvedSymbol,
  StockAlert,
  StockModelSnapshot,
  StockSnapshot,
} from "./types.js";

const QUOTE_URL = "https://push2.eastmoney.com/api/qt/ulist.np/get";
const KLINE_URL = "https://push2his.eastmoney.com/api/qt/stock/kline/get";
const SEARCH_URL = "https://searchapi.eastmoney.com/api/suggest/get";
const SEARCH_TOKEN = "D43BF722C8E33BDC906FB84D85E326E8";
const SYMBOL_ALIASES: Record<string, string> = {
  银行ETF富国: "159887",
};

const DEFAULT_HEADERS = {
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0 Safari/537.36",
  referer: "https://quote.eastmoney.com/",
};

type EastmoneyQuoteRow = Record<string, unknown>;
type EastmoneyKlineRow = {
  time: string;
  open: number | null;
  close: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  amount: number | null;
  pctChange: number | null;
};

function nowText() {
  return new Date().toLocaleString("sv-SE", { hour12: false }).replace(",", "");
}

function toFloat(value: unknown): number | null {
  if (value === null || value === undefined || value === "" || value === "-" || value === "--") {
    return null;
  }
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

function sigmoid(value: number): number {
  if (value >= 0) {
    const z = Math.exp(-value);
    return 1 / (1 + z);
  }
  const z = Math.exp(value);
  return z / (1 + z);
}

function isCode(value: string): boolean {
  return /^\d{6}$/u.test(value.trim().toUpperCase().split(".")[0] ?? "");
}

function normalizeCode(value: string): string {
  const code = value.trim().toUpperCase().split(".")[0] ?? "";
  if (!isCode(code)) {
    throw new Error(`股票代码必须是 6 位数字：${value}`);
  }
  return code;
}

function normalizeSymbolName(value: string): string {
  return value.replace(/\s+/gu, "").toUpperCase();
}

function secid(code: string): string {
  if (code.startsWith("159")) {
    return `0.${code}`;
  }
  const market =
    code.startsWith("5") || code.startsWith("6") || code.startsWith("9") || code.startsWith("1")
      ? "1"
      : "0";
  return `${market}.${code}`;
}

async function requestJson<T>(url: string, params: Record<string, string>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(`${url}?${new URLSearchParams(params).toString()}`, {
        headers: DEFAULT_HEADERS,
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return (await response.json()) as T;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
    }
  }
  throw new Error(`request market API failed: ${String(lastError)}`);
}

export async function resolveSymbols(symbols: string[]): Promise<ResolvedSymbol[]> {
  const resolved: ResolvedSymbol[] = [];
  for (const symbol of symbols) {
    const raw = symbol.trim();
    if (!raw) {
      throw new Error("股票列表里有空项");
    }
    const aliasCode =
      SYMBOL_ALIASES[raw] ??
      Object.entries(SYMBOL_ALIASES).find(
        ([aliasName]) => normalizeSymbolName(aliasName) === normalizeSymbolName(raw),
      )?.[1];
    if (aliasCode) {
      const code = normalizeCode(aliasCode);
      resolved.push({ input: raw, code, secid: secid(code), name: raw });
      continue;
    }
    if (isCode(raw)) {
      const code = normalizeCode(raw);
      resolved.push({ input: raw, code, secid: secid(code), name: "" });
      continue;
    }

    const payload = await requestJson<{
      QuotationCodeTable?: { Data?: Array<Record<string, unknown>> };
    }>(SEARCH_URL, {
      input: raw,
      type: "14",
      token: SEARCH_TOKEN,
      count: "10",
    });
    const rows = payload.QuotationCodeTable?.Data ?? [];
    const candidates = rows.filter(
      (row) => row.Classify === "AStock" && isCode(String(row.Code ?? "")),
    );
    const exact = candidates.filter((row) => String(row.Name ?? "").trim() === raw);
    const target = exact.length > 0 ? exact : candidates;
    if (target.length === 0) {
      throw new Error(`无法解析股票名称：${raw}`);
    }
    if (target.length > 1 && exact.length === 0) {
      const names = target
        .slice(0, 5)
        .map((row) => `${String(row.Name ?? "")}(${String(row.Code ?? "")})`)
        .join("、");
      throw new Error(`股票名称存在歧义：${raw}。请改用 6 位代码。候选：${names}`);
    }
    const row = target[0]!;
    const code = String(row.Code ?? "");
    resolved.push({
      input: raw,
      code,
      secid: String(row.QuoteID ?? secid(code)),
      name: String(row.Name ?? raw),
    });
  }
  return resolved;
}

async function fetchQuotes(symbols: ResolvedSymbol[]): Promise<Map<string, QuoteSnapshot>> {
  const payload = await requestJson<{
    data?: { diff?: EastmoneyQuoteRow[] };
  }>(QUOTE_URL, {
    fltt: "2",
    invt: "2",
    fields: "f12,f14,f2,f3,f4,f5,f6,f15,f16,f17,f18",
    secids: symbols.map((item) => item.secid).join(","),
  });
  const result = new Map<string, QuoteSnapshot>();
  for (const raw of payload.data?.diff ?? []) {
    const code = String(raw.f12 ?? "");
    result.set(code, {
      input: code,
      code,
      secid: "",
      name: String(raw.f14 ?? ""),
      lastPrice: toFloat(raw.f2),
      pctChange: toFloat(raw.f3),
      priceChange: toFloat(raw.f4),
      volume: toFloat(raw.f5),
      amount: toFloat(raw.f6),
      high: toFloat(raw.f15),
      low: toFloat(raw.f16),
      open: toFloat(raw.f17),
      prevClose: toFloat(raw.f18),
    });
  }
  return result;
}

async function fetchKlines(
  secidValue: string,
  klt: 1 | 101,
  limit: number,
): Promise<EastmoneyKlineRow[]> {
  const payload = await requestJson<{
    data?: { klines?: string[] };
  }>(KLINE_URL, {
    secid: secidValue,
    fields1: "f1,f2,f3,f4,f5,f6",
    fields2: "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
    klt: String(klt),
    fqt: "1",
    end: "20500101",
    lmt: String(limit),
  });
  return (payload.data?.klines ?? [])
    .map((line) => line.split(","))
    .filter((parts) => parts.length >= 11)
    .map((parts) => ({
      time: parts[0] ?? "",
      open: toFloat(parts[1]),
      close: toFloat(parts[2]),
      high: toFloat(parts[3]),
      low: toFloat(parts[4]),
      volume: toFloat(parts[5]),
      amount: toFloat(parts[6]),
      pctChange: toFloat(parts[8]),
    }));
}

function mean(values: Array<number | null>): number | null {
  const filtered = values.filter((value): value is number => value !== null);
  if (filtered.length === 0) {
    return null;
  }
  return filtered.reduce((sum, value) => sum + value, 0) / filtered.length;
}

function stdev(values: Array<number | null>): number | null {
  const filtered = values.filter((value): value is number => value !== null);
  if (filtered.length < 2) {
    return null;
  }
  const avg = filtered.reduce((sum, value) => sum + value, 0) / filtered.length;
  const variance =
    filtered.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (filtered.length - 1);
  return Math.sqrt(variance);
}

function zscore(value: number | null, values: Array<number | null>, fallbackScale: number): number {
  if (value === null) {
    return 0;
  }
  const avg = mean(values) ?? 0;
  const sd = stdev(values) ?? fallbackScale;
  if (Math.abs(sd) <= 1e-9) {
    return 0;
  }
  return clamp((value - avg) / sd, -3, 3);
}

function safeReturn(cur: number | null, prev: number | null): number | null {
  if (cur === null || prev === null || prev === 0) {
    return null;
  }
  return (cur / prev - 1) * 100;
}

function rsi(closes: number[], period = 14): number | null {
  if (closes.length <= period) {
    return null;
  }
  const recent = closes.slice(-period - 1);
  const gains: number[] = [];
  const losses: number[] = [];
  for (let index = 1; index < recent.length; index += 1) {
    const diff = recent[index]! - recent[index - 1]!;
    gains.push(Math.max(diff, 0));
    losses.push(Math.max(-diff, 0));
  }
  const avgGain = gains.reduce((sum, value) => sum + value, 0) / period;
  const avgLoss = losses.reduce((sum, value) => sum + value, 0) / period;
  if (avgLoss <= 1e-12) {
    return 100;
  }
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function computeModel(
  quote: QuoteSnapshot,
  minute: EastmoneyKlineRow[],
  daily: EastmoneyKlineRow[],
): StockModelSnapshot {
  const price = quote.lastPrice;
  const dayHigh = quote.high;
  const dayLow = quote.low;
  const dayPct = quote.pctChange ?? 0;
  const volume = quote.volume;

  let intradayPosition = 0.5;
  if (price !== null && dayHigh !== null && dayLow !== null && dayHigh > dayLow) {
    intradayPosition = clamp((price - dayLow) / (dayHigh - dayLow), 0, 1);
  }

  const minuteCloses = minute
    .map((item) => item.close)
    .filter((value): value is number => value !== null);
  const dailyCloses = daily
    .map((item) => item.close)
    .filter((value): value is number => value !== null);
  if (price !== null && minuteCloses.length > 0) {
    minuteCloses[minuteCloses.length - 1] = price;
  }
  if (price !== null && dailyCloses.length > 0) {
    dailyCloses[dailyCloses.length - 1] = price;
  }

  const ret5m =
    minuteCloses.length >= 6 ? safeReturn(price, minuteCloses[minuteCloses.length - 6] ?? null) : null;
  const minuteReturns: Array<number | null> = [];
  const recentMinuteCloses = minuteCloses.slice(-90);
  for (let index = 1; index < recentMinuteCloses.length; index += 1) {
    minuteReturns.push(
      safeReturn(recentMinuteCloses[index] ?? null, recentMinuteCloses[index - 1] ?? null),
    );
  }
  const ret5z = zscore(ret5m, minuteReturns, 0.5);

  const dailyPcts = daily.slice(-60).map((item) => item.pctChange);
  const dayPctZ = zscore(dayPct, dailyPcts, 2);
  const dailyVolumes = daily.slice(-60).map((item) => item.volume);
  const volumeZ = zscore(volume, dailyVolumes, Math.max(volume ?? 1, 1));

  const rsi14 = rsi(dailyCloses, 14);
  let bollingerPosition = 0.5;
  if (dailyCloses.length >= 20 && price !== null) {
    const basis = dailyCloses.slice(-20);
    const mid = mean(basis) ?? price;
    const sd = stdev(basis) ?? 0;
    const lower = mid - 2 * sd;
    const upper = mid + 2 * sd;
    bollingerPosition = upper <= lower ? 0.5 : clamp((price - lower) / (upper - lower), 0, 1);
  }

  let rolling60dPosition = 0.5;
  if (dailyCloses.length > 0 && price !== null) {
    const recentDailyCloses = dailyCloses.slice(-60);
    const rollingHigh = Math.max(...recentDailyCloses);
    const rollingLow = Math.min(...recentDailyCloses);
    rolling60dPosition =
      rollingHigh <= rollingLow ? 0.5 : clamp((price - rollingLow) / (rollingHigh - rollingLow), 0, 1);
  }

  const offIntradayHighPct =
    dayHigh === null || dayHigh === 0 || price === null ? 0 : ((dayHigh - price) / dayHigh) * 100;
  const aboveIntradayLowPct =
    dayLow === null || dayLow === 0 || price === null ? 0 : ((price - dayLow) / dayLow) * 100;
  const rsiHigh = rsi14 === null ? 0 : clamp((rsi14 - 60) / 20, -1.5, 1.5);
  const rsiLow = rsi14 === null ? 0 : clamp((40 - rsi14) / 20, -1.5, 1.5);

  const highLogit =
    -1.15 +
    1.8 * (intradayPosition - 0.5) * 2 +
    0.75 * rolling60dPosition +
    0.55 * dayPctZ +
    0.4 * volumeZ +
    0.65 * rsiHigh +
    0.55 * (bollingerPosition - 0.5) * 2 -
    0.35 * ret5z -
    0.25 * Math.max(offIntradayHighPct - 0.6, 0);

  const lowLogit =
    -1.15 +
    1.8 * (0.5 - intradayPosition) * 2 +
    0.75 * (1 - rolling60dPosition) -
    0.55 * dayPctZ +
    0.35 * volumeZ +
    0.65 * rsiLow +
    0.55 * (0.5 - bollingerPosition) * 2 +
    0.35 * ret5z -
    0.25 * Math.max(aboveIntradayLowPct - 0.6, 0);

  const probHighPct = Math.round(sigmoid(highLogit) * 1000) / 10;
  const probLowPct = Math.round(sigmoid(lowLogit) * 1000) / 10;
  const confidence =
    minute.length >= 60 && daily.length >= 40 ? "high" : daily.length >= 20 ? "medium" : "low";
  let alert: StockAlert = "neutral";
  if (probHighPct >= 80) {
    alert = "strong_high_watch";
  } else if (probLowPct >= 80) {
    alert = "strong_low_watch";
  } else if (probHighPct >= 65) {
    alert = "high_watch";
  } else if (probLowPct >= 65) {
    alert = "low_watch";
  }

  return {
    probHighPct,
    probLowPct,
    alert,
    confidence,
    features: {
      intradayPosition: Math.round(intradayPosition * 10_000) / 10_000,
      rolling60dPosition: Math.round(rolling60dPosition * 10_000) / 10_000,
      dayPctZ: Math.round(dayPctZ * 10_000) / 10_000,
      volumeZ: Math.round(volumeZ * 10_000) / 10_000,
      rsi14: rsi14 === null ? null : Math.round(rsi14 * 100) / 100,
      bollingerPosition: Math.round(bollingerPosition * 10_000) / 10_000,
      return5mPct: ret5m === null ? null : Math.round(ret5m * 10_000) / 10_000,
      offIntradayHighPct: Math.round(offIntradayHighPct * 10_000) / 10_000,
      aboveIntradayLowPct: Math.round(aboveIntradayLowPct * 10_000) / 10_000,
    },
  };
}

export function formatDisplayName(name: string): string {
  return name.replace(/\s+/gu, " ").trim();
}

export function isStStock(name: string): boolean {
  return /^\*?ST/u.test(name.replace(/\s+/gu, "").toUpperCase());
}

export async function buildMonitorSnapshot(symbols: string[]): Promise<MonitorSnapshot> {
  const resolved = await resolveSymbols(symbols);
  const quotes = await fetchQuotes(resolved);
  const stocks: StockSnapshot[] = [];

  for (const item of resolved) {
    const quote = quotes.get(item.code);
    if (!quote) {
      throw new Error(`未找到实时行情：${item.input}(${item.code})`);
    }
    const minute = await fetchKlines(item.secid, 1, 120).catch(() => []);
    const daily = await fetchKlines(item.secid, 101, 90).catch(() => []);
    const name = formatDisplayName(quote.name || item.name || item.input);
    stocks.push({
      ...quote,
      input: item.input,
      secid: item.secid,
      name,
      model: computeModel(
        {
          ...quote,
          input: item.input,
          secid: item.secid,
          name,
        },
        minute,
        daily,
      ),
    });
  }

  stocks.sort(
    (left, right) =>
      Math.max(right.model.probHighPct, right.model.probLowPct) -
      Math.max(left.model.probHighPct, left.model.probLowPct),
  );

  return {
    timestamp: nowText(),
    stocks,
  };
}
