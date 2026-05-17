import { describe, expect, it } from "vitest";
import {
  formatMonitorStartReply,
  formatMonitorStatusReply,
  formatMonitorTickReply,
} from "./monitor-format.js";
import type { MonitorSessionState, MonitorSnapshot } from "./types.js";

const snapshot: MonitorSnapshot = {
  timestamp: "2026-05-17 21:31:05 +0800",
  stocks: [
    {
      input: "禾望电气",
      code: "603063",
      secid: "1.603063",
      name: "禾望电气",
      lastPrice: 56.65,
      pctChange: 10,
      priceChange: 5.15,
      volume: 1,
      amount: 1,
      high: 56.65,
      low: 51,
      open: 52,
      prevClose: 51.5,
      model: {
        probHighPct: 99,
        probLowPct: 0.1,
        alert: "strong_high_watch",
        confidence: "high",
        features: {
          intradayPosition: 1,
          rolling60dPosition: 1,
          dayPctZ: 1,
          volumeZ: 1,
          rsi14: 93.9,
          bollingerPosition: 1,
          return5mPct: 0.5,
          offIntradayHighPct: 0,
          aboveIntradayLowPct: 11,
        },
      },
    },
    {
      input: "600759",
      code: "600759",
      secid: "1.600759",
      name: "ST洲际",
      lastPrice: 3.81,
      pctChange: -4.99,
      priceChange: -0.2,
      volume: 1,
      amount: 1,
      high: 4.01,
      low: 3.81,
      open: 4.01,
      prevClose: 4.01,
      model: {
        probHighPct: 2.3,
        probLowPct: 73,
        alert: "low_watch",
        confidence: "high",
        features: {
          intradayPosition: 0,
          rolling60dPosition: 0,
          dayPctZ: -1,
          volumeZ: 1,
          rsi14: 10.94,
          bollingerPosition: 0,
          return5mPct: -0.5,
          offIntradayHighPct: 4.99,
          aboveIntradayLowPct: 0,
        },
      },
    },
  ],
};

const state: MonitorSessionState = {
  sessionKey: "agent:main:main",
  sessionId: "session-1",
  intervalMinutes: 1,
  symbols: ["禾望电气", "600759"],
  running: true,
  startedAt: snapshot.timestamp,
  lastUpdatedAt: snapshot.timestamp,
  lastResult: snapshot,
};

describe("monitor formatters", () => {
  it("formats start replies with section line breaks", () => {
    const text = formatMonitorStartReply(state, snapshot);
    expect(text).toContain("✅ 股票峰值监控已启动");
    expect(text).toContain("监控标的：禾望电气、600759(ST洲际)");
    expect(text).toContain("\n\n📊 监控结果 (21:31:05)\n");
    expect(text).toContain("\n1. 禾望电气 603063 | 现价 56.65 | 涨跌 +10.00% 🔺 | 高点 99.0% | 低点 0.1% | 🔴 强高位观察\n");
    expect(text).toContain("\n\n⚠️ 重点关注：\n");
  });

  it("formats tick replies", () => {
    const text = formatMonitorTickReply(snapshot);
    expect(text).toContain("股票峰值监控 21:31");
    expect(text).toContain("\n\n1. 603063 禾望电气\n");
    expect(text).toContain("\n\n2. 600759 ST洲际\n");
  });

  it("formats status replies as separate lines", () => {
    const text = formatMonitorStatusReply(state, "session-1");
    expect(text).toContain("状态：running\n间隔：1 分钟\n股票数量：2\n股票列表：禾望电气、ST洲际");
    expect(text).toContain("\n最近更新时间：2026-05-17 21:31:05 +0800");
  });
});
