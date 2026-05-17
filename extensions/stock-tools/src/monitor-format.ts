import { formatDisplayName, isStStock } from "./market-data.js";
import type { MonitorSessionState, MonitorSnapshot, StockAlert, StockSnapshot } from "./types.js";

function formatPrice(value: number | null): string {
  return value === null ? "--" : value.toFixed(2);
}

function formatPct(value: number | null, digits = 2): string {
  return value === null ? "--" : `${value >= 0 ? "+" : ""}${value.toFixed(digits)}%`;
}

function formatRatio(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function formatAlertLabel(alert: StockAlert): string {
  switch (alert) {
    case "strong_high_watch":
      return "🔴 强高位观察";
    case "high_watch":
      return "🔴 高位观察";
    case "strong_low_watch":
      return "🟢 强低位观察";
    case "low_watch":
      return "🟢 低位观察";
    default:
      return "⚪ 中性观察";
  }
}

function compactAlertLabel(alert: StockAlert): string {
  switch (alert) {
    case "strong_high_watch":
      return "强高位提示";
    case "high_watch":
      return "高位观察";
    case "strong_low_watch":
      return "强低位提示";
    case "low_watch":
      return "低位观察";
    default:
      return "中性";
  }
}

function limitTag(stock: StockSnapshot): string {
  if (stock.pctChange === null) {
    return "";
  }
  const limit = isStStock(stock.name) ? 4.9 : 9.9;
  if (stock.pctChange >= limit) {
    return " 🔺";
  }
  if (stock.pctChange <= -limit) {
    return " ❗";
  }
  return "";
}

function describeWatch(stock: StockSnapshot): string[] {
  const isHigh = stock.model.probHighPct >= stock.model.probLowPct;
  const lines: string[] = [];
  const rsi = stock.model.features.rsi14;
  const dayPos = formatRatio(stock.model.features.intradayPosition);
  const rollingPos = formatRatio(stock.model.features.rolling60dPosition);
  const bollPos = formatRatio(stock.model.features.bollingerPosition);
  const isSt = isStStock(stock.name);
  const upLimit = isSt ? 4.9 : 9.9;
  const downLimit = isSt ? -4.9 : -9.9;

  if (isHigh) {
    lines.push(
      `${formatDisplayName(stock.name)} - ${
        stock.pctChange !== null && stock.pctChange >= upLimit ? "涨停，高位信号极强" : "高位信号"
      }`,
    );
    lines.push(`现价 ${formatPrice(stock.lastPrice)}，涨幅 ${formatPct(stock.pctChange)}`);
    lines.push(`日内位置 ${dayPos}，近 60 日位置 ${rollingPos}`);
    if (rsi !== null) {
      lines.push(`RSI ${rsi.toFixed(2)}${rsi >= 85 ? " 严重超买" : rsi >= 70 ? " 超买" : ""}`);
    }
    lines.push(`布林带位置偏上 (${bollPos})`);
    return lines;
  }

  lines.push(
    `${formatDisplayName(stock.name)} - ${
      stock.pctChange !== null && stock.pctChange <= downLimit ? "跌停，低位信号极强" : "低位信号"
    }`,
  );
  lines.push(`现价 ${formatPrice(stock.lastPrice)}，跌幅 ${formatPct(stock.pctChange)}`);
  if (rsi !== null) {
    lines.push(`RSI ${rsi.toFixed(2)}${rsi <= 15 ? " 严重超卖" : rsi <= 30 ? " 超卖" : ""}`);
  }
  lines.push(`近 60 日位置 ${rollingPos}`);
  lines.push(`日内位置 ${dayPos}，布林带位置偏下 (${bollPos})`);
  return lines;
}

function formatTargets(snapshot: MonitorSnapshot): string {
  return snapshot.stocks
    .map((stock) => {
      const normalizedName = formatDisplayName(stock.name);
      return stock.input === stock.code || /^\d{6}$/u.test(stock.input)
        ? `${stock.code}(${normalizedName})`
        : normalizedName;
    })
    .join("、");
}

function formatStockSummaryLine(stock: StockSnapshot): string {
  return [
    `${formatDisplayName(stock.name)} ${stock.code}`,
    `现价 ${formatPrice(stock.lastPrice)}`,
    `涨跌 ${formatPct(stock.pctChange)}${limitTag(stock)}`,
    `高点 ${stock.model.probHighPct.toFixed(1)}%`,
    `低点 ${stock.model.probLowPct.toFixed(1)}%`,
    formatAlertLabel(stock.model.alert),
  ].join(" | ");
}

export function formatMonitorStartReply(state: MonitorSessionState, snapshot: MonitorSnapshot): string {
  const lines = [
    "✅ 股票峰值监控已启动",
    `监控标的：${formatTargets(snapshot)}`,
    `执行频率：每 ${state.intervalMinutes} 分钟执行一次`,
    "状态：会话后台监控中",
    "",
    `📊 监控结果 (${snapshot.timestamp.slice(11, 19)})`,
  ];

  snapshot.stocks.forEach((stock, index) => {
    lines.push(`${index + 1}. ${formatStockSummaryLine(stock)}`);
    if (index < snapshot.stocks.length - 1) {
      lines.push("");
    }
  });

  if (snapshot.stocks.length > 0) {
    lines.push("");
  }

  const highlights = snapshot.stocks
    .filter((stock) => Math.max(stock.model.probHighPct, stock.model.probLowPct) >= 65)
    .slice(0, 3);
  if (highlights.length > 0) {
    lines.push("");
    lines.push("⚠️ 重点关注：");
    for (const stock of highlights) {
      lines.push(...describeWatch(stock));
    }
  }

  lines.push("");
  lines.push(`后台任务将持续运行，每 ${state.intervalMinutes} 分钟更新并推送监控结果。`);
  lines.push("⚠️ 说明：概率为模型估计信号，不是买卖指令。");
  return lines.join("\n");
}

export function formatMonitorTickReply(snapshot: MonitorSnapshot): string {
  const timeText = snapshot.timestamp.slice(11, 16);
  const lines = [`股票峰值监控 ${timeText}`];
  snapshot.stocks.forEach((stock, index) => {
    lines.push("");
    lines.push(`${index + 1}. ${stock.code} ${formatDisplayName(stock.name)}`);
    lines.push(`现价 ${formatPrice(stock.lastPrice)} | 涨跌 ${formatPct(stock.pctChange)}`);
    lines.push(
      `高点 ${stock.model.probHighPct.toFixed(1)}% | 低点 ${stock.model.probLowPct.toFixed(1)}% | ${compactAlertLabel(
        stock.model.alert,
      )}`,
    );
  });
  return lines.join("\n");
}

export function formatMonitorStopReply(): string {
  return [
    "✅ 股票峰值监控已停止",
    "后台监控任务已终止，当前没有任何监控任务在运行。",
    "如需再次启动监控，随时告诉我。",
  ].join("\n");
}

export function formatMonitorStatusReply(
  state: MonitorSessionState | undefined,
  sessionId?: string,
): string {
  if (!state) {
    return ["📊 股票峰值监控状态", "状态：stopped", "当前会话还没有保存过监控配置。"].join("\n");
  }

  const running = state.running && (!sessionId || !state.sessionId || state.sessionId === sessionId);
  const stocks = state.lastResult?.stocks ?? [];
  const list =
    stocks.length > 0
      ? stocks.map((stock) => formatDisplayName(stock.name)).join("、")
      : state.symbols.join("、");
  const lines = [
    "📊 股票峰值监控状态",
    `状态：${running ? "running" : "stopped"}`,
    `间隔：${state.intervalMinutes} 分钟`,
    `股票数量：${state.symbols.length}`,
    `股票列表：${list}`,
  ];
  if (state.lastUpdatedAt) {
    lines.push(`最近更新时间：${state.lastUpdatedAt}`);
  }
  return lines.join("\n");
}
