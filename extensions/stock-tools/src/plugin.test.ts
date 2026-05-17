import type { AnyAgentTool } from "openclaw/plugin-sdk/agent-runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const marketDataMocks = vi.hoisted(() => ({
  buildMonitorSnapshot: vi.fn(async (symbols: string[]) => ({
    timestamp: "2026-05-17T11:30:00+08:00",
    stocks: symbols.map((symbol, index) => ({
      input: symbol,
      code: /^\d{6}$/u.test(symbol) ? symbol : `6000${index + 1}`,
      secid: `1.${index + 1}`,
      name: symbol,
      lastPrice: 10 + index,
      pctChange: index === 0 ? 1.2 : -0.8,
      priceChange: 0.1,
      volume: 1000,
      amount: 10000,
      high: 10.5,
      low: 9.8,
      open: 10,
      prevClose: 9.9,
      model: {
        probHighPct: 70,
        probLowPct: 20,
        alert: "high_watch" as const,
        confidence: "high" as const,
        features: {
          intradayPosition: 0.8,
          rolling60dPosition: 0.7,
          dayPctZ: 1,
          volumeZ: 1,
          rsi14: 75,
          bollingerPosition: 0.8,
          return5mPct: 0.5,
          offIntradayHighPct: 0.1,
          aboveIntradayLowPct: 0.9,
        },
      },
    })),
  })),
}));

vi.mock("./market-data.js", () => ({
  buildMonitorSnapshot: marketDataMocks.buildMonitorSnapshot,
  formatDisplayName: (name: string) => name,
  isStStock: () => false,
}));

vi.mock("./account-reader.js", () => ({
  readTongHuaShunAccountSummary: vi.fn(async () => "summary"),
}));

import { registerStockTools } from "./plugin.js";

type StoreValue = Record<string, unknown>;
type RegisteredTool = {
  execute?: (toolCallId: string, params: Record<string, unknown>) => Promise<unknown>;
};

function createToolContext(overrides?: Record<string, unknown>) {
  return {
    sessionKey: "agent:main:openclaw-weixin:direct:u1",
    sessionId: "sess-1",
    messageChannel: "openclaw-weixin",
    deliveryContext: {
      channel: "openclaw-weixin",
      to: "u1",
      accountId: "bot-1",
    },
    ...overrides,
  };
}

function createApiHarness(toolContextOverrides?: Record<string, unknown>) {
  const tools = new Map<string, RegisteredTool>();
  const store = new Map<string, StoreValue>();
  const sendText = vi.fn(async () => ({ channel: "openclaw-weixin", messageId: "m1" }));
  const scheduleSessionTurn = vi.fn(async () => ({
    id: "job-1",
    pluginId: "stock-tools",
    sessionKey: "s",
    kind: "session-turn",
  }));
  const unscheduleSessionTurnsByTag = vi.fn(async () => ({ removed: 0, failed: 0 }));

  const api = {
    config: {},
    logger: {
      warn: vi.fn(),
      info: vi.fn(),
      error: vi.fn(),
    },
    runtime: {
      state: {
        openKeyedStore: () => ({
          register: async (key: string, value: StoreValue) => {
            store.set(key, value);
          },
          lookup: async (key: string) => store.get(key),
        }),
      },
      channel: {
        outbound: {
          loadAdapter: vi.fn(async () => ({ sendText })),
        },
      },
    },
    session: {
      workflow: {
        scheduleSessionTurn,
        unscheduleSessionTurnsByTag,
      },
    },
    lifecycle: {
      registerRuntimeLifecycle: vi.fn(),
    },
    registerTool: vi.fn((tool: AnyAgentTool | ((ctx: Record<string, unknown>) => AnyAgentTool)) => {
      const resolved = typeof tool === "function" ? tool(createToolContext(toolContextOverrides)) : tool;
      const registered = Array.isArray(resolved) ? resolved : [resolved];
      for (const entry of registered) {
        if (entry?.name) {
          tools.set(entry.name, entry as RegisteredTool);
        }
      }
    }),
    registerCommand: vi.fn(),
  } as unknown as Parameters<typeof registerStockTools>[0];

  registerStockTools(api);

  return {
    api,
    tools,
    store,
    sendText,
    scheduleSessionTurn,
    unscheduleSessionTurnsByTag,
  };
}

function requireTool(harness: ReturnType<typeof createApiHarness>, name: string): RegisteredTool {
  const tool = harness.tools.get(name);
  if (!tool) {
    throw new Error(`expected ${name} tool`);
  }
  return tool;
}

function getToolText(result: unknown): string {
  const text = (result as { content?: Array<{ text?: string }> } | undefined)?.content?.[0]?.text;
  if (!text) {
    throw new Error("expected tool text result");
  }
  return text;
}

describe("stock tools", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("registers tools without plugin command entries", () => {
    const harness = createApiHarness();
    expect(harness.tools.has("stock_monitor")).toBe(true);
    expect(harness.tools.has("stock_account")).toBe(true);
    expect(harness.api.registerCommand).not.toHaveBeenCalled();
  });

  it("pushes monitor updates through direct channel timers", async () => {
    const harness = createApiHarness();
    const tool = requireTool(harness, "stock_monitor");

    const result = await tool.execute?.("tool-1", {
      command: "start 每1分钟 股票列表：600519、禾望电气",
    });
    expect(getToolText(result)).toContain("股票峰值监控已启动");
    expect(harness.scheduleSessionTurn).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60_000);

    expect(harness.sendText).toHaveBeenCalledTimes(1);
    expect(harness.sendText.mock.calls[0]?.[0]).toMatchObject({
      to: "u1",
      accountId: "bot-1",
    });
  });

  it("fails closed when webchat scheduling cannot create a job", async () => {
    const harness = createApiHarness({
      messageChannel: "webchat",
      deliveryContext: {
        channel: "webchat",
      },
    });
    harness.scheduleSessionTurn.mockResolvedValueOnce(undefined);
    const tool = requireTool(harness, "stock_monitor");

    const result = await tool.execute?.("tool-1", {
      command: "start 每1分钟 股票列表：600519、禾望电气",
    });

    expect(getToolText(result)).toContain("股票峰值监控启动失败");
    expect(harness.sendText).not.toHaveBeenCalled();
  });

  it("uses session scheduling for webchat monitor starts", async () => {
    const harness = createApiHarness({
      messageChannel: "webchat",
      deliveryContext: {
        channel: "webchat",
      },
    });
    const tool = requireTool(harness, "stock_monitor");

    const result = await tool.execute?.("tool-1", {
      command: "start 每1分钟 股票列表：600519、禾望电气",
    });

    expect(getToolText(result)).toContain("股票峰值监控已启动");
    expect(harness.scheduleSessionTurn).toHaveBeenCalledTimes(1);
    expect(harness.scheduleSessionTurn.mock.calls[0]?.[0]).toMatchObject({
      sessionKey: "agent:main:openclaw-weixin:direct:u1",
      deliveryMode: "announce",
    });
  });
});
