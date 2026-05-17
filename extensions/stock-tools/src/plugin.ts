import { Type } from "typebox";
import type {
  OpenClawPluginApi,
  PluginCommandResult,
} from "../api.js";
import { readTongHuaShunAccountSummary } from "./account-reader.js";
import { getStockMonitorHelpText, parseMonitorCommand } from "./command-parsing.js";
import { buildMonitorSnapshot } from "./market-data.js";
import {
  formatMonitorStartReply,
  formatMonitorStatusReply,
  formatMonitorStopReply,
  formatMonitorTickReply,
} from "./monitor-format.js";
import type { MonitorSessionState } from "./types.js";

const MONITOR_TOOL_NAME = "stock_monitor";
const ACCOUNT_TOOL_NAME = "stock_account";
const MONITOR_STATE_NAMESPACE = "stock-monitor";
const MONITOR_TAG = "stock-monitor";

type MonitorStore = {
  register: (key: string, value: MonitorSessionState, opts?: { ttlMs?: number }) => Promise<void>;
  lookup: (key: string) => Promise<MonitorSessionState | undefined>;
};

type DirectTimerRoute = {
  kind: "direct";
  channel: string;
  to: string;
  accountId?: string;
  threadId?: string | number;
};

type WebchatRoute = {
  kind: "webchat";
  channel: "webchat";
};

type MonitorRoute = DirectTimerRoute | WebchatRoute;

type DirectTimerRuntime = {
  intervalId: ReturnType<typeof setInterval>;
  route: DirectTimerRoute;
};

function textResult(text: string, details?: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text }],
    details,
  };
}

function commandResult(text: string): PluginCommandResult {
  return { text };
}

function wrapResponse(
  mode: "tool" | "command",
  text: string,
  details?: Record<string, unknown>,
): ReturnType<typeof textResult> | PluginCommandResult {
  return mode === "tool" ? textResult(text, details) : commandResult(text);
}


function resolveMonitorRouteFromToolContext(ctx: {
  messageChannel?: string;
  deliveryContext?: {
    channel?: string;
    to?: string;
    accountId?: string;
    threadId?: string | number;
  };
}): MonitorRoute | null {
  const channel = ctx.deliveryContext?.channel ?? ctx.messageChannel;
  if (channel === "webchat") {
    return { kind: "webchat", channel: "webchat" };
  }
  const to = ctx.deliveryContext?.to?.trim();
  if (!channel || !to) {
    return null;
  }
  return {
    kind: "direct",
    channel,
    to,
    ...(ctx.deliveryContext?.accountId ? { accountId: ctx.deliveryContext.accountId } : {}),
    ...(ctx.deliveryContext?.threadId !== undefined ? { threadId: ctx.deliveryContext.threadId } : {}),
  };
}

function buildScheduleMessage(sessionId?: string): string {
  return `/${MONITOR_TOOL_NAME} __tick ${sessionId ?? ""}`.trim();
}

async function pushDirectTimerUpdate(params: {
  api: OpenClawPluginApi;
  store: MonitorStore;
  sessionKey: string;
  state: MonitorSessionState;
  route: DirectTimerRoute;
}) {
  const adapter = await params.api.runtime.channel.outbound.loadAdapter(params.route.channel);
  const sendText = adapter?.sendText;
  if (!sendText) {
    throw new Error(`channel ${params.route.channel} does not support direct text delivery`);
  }
  const snapshot = await buildMonitorSnapshot(params.state.symbols);
  const nextState: MonitorSessionState = {
    ...params.state,
    running: true,
    lastUpdatedAt: snapshot.timestamp,
    lastResult: snapshot,
  };
  await params.store.register(params.sessionKey, nextState);
  await sendText({
    cfg: params.api.config,
    to: params.route.to,
    text: formatMonitorTickReply(snapshot),
    ...(params.route.accountId ? { accountId: params.route.accountId } : {}),
    ...(params.route.threadId !== undefined ? { threadId: params.route.threadId } : {}),
  });
}

async function stopMonitor(params: {
  api: OpenClawPluginApi;
  store: MonitorStore;
  sessionKey: string;
  timers: Map<string, DirectTimerRuntime>;
  state?: MonitorSessionState;
}) {
  const timer = params.timers.get(params.sessionKey);
  if (timer) {
    clearInterval(timer.intervalId);
    params.timers.delete(params.sessionKey);
  }
  await params.api.session.workflow.unscheduleSessionTurnsByTag({
    sessionKey: params.sessionKey,
    tag: MONITOR_TAG,
  });
  if (params.state) {
    await params.store.register(params.sessionKey, {
      ...params.state,
      running: false,
    });
  }
}

async function startMonitor(params: {
  api: OpenClawPluginApi;
  store: MonitorStore;
  timers: Map<string, DirectTimerRuntime>;
  sessionKey: string;
  sessionId?: string;
  intervalMinutes: 1 | 5 | 10;
  symbols: string[];
  route: MonitorRoute;
}) {
  const snapshot = await buildMonitorSnapshot(params.symbols);
  await stopMonitor({
    api: params.api,
    store: params.store,
    timers: params.timers,
    sessionKey: params.sessionKey,
  });

  let mode: MonitorSessionState["mode"];
  let route: MonitorSessionState["route"];

  if (params.route.kind === "webchat") {
    const handle = await params.api.session.workflow.scheduleSessionTurn({
      sessionKey: params.sessionKey,
      message: buildScheduleMessage(params.sessionId),
      cron: `*/${params.intervalMinutes} * * * *`,
      tag: MONITOR_TAG,
      deliveryMode: "announce",
      name: `every-${params.intervalMinutes}m`,
    });
    if (!handle?.id) {
      return "股票峰值监控启动失败：当前会话未能创建定时任务，请稍后重试。";
    }
    mode = "webchat-cron";
    route = { kind: "webchat", channel: "webchat" };
  } else {
    const directRoute = params.route;
    const intervalId = setInterval(() => {
      void pushDirectTimerUpdate({
        api: params.api,
        store: params.store,
        sessionKey: params.sessionKey,
        state: {
          sessionKey: params.sessionKey,
          sessionId: params.sessionId,
          intervalMinutes: params.intervalMinutes,
          symbols: params.symbols,
          running: true,
          mode: "direct-timer",
          route: {
            kind: "direct",
            channel: directRoute.channel,
            to: directRoute.to,
            ...(directRoute.accountId ? { accountId: directRoute.accountId } : {}),
            ...(directRoute.threadId !== undefined ? { threadId: directRoute.threadId } : {}),
          },
          startedAt: snapshot.timestamp,
          lastUpdatedAt: snapshot.timestamp,
          lastResult: snapshot,
        },
        route: directRoute,
      }).catch((error) => {
        params.api.logger.warn(
          `stock-tools: monitor push failed session=${params.sessionKey} channel=${directRoute.channel}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    }, params.intervalMinutes * 60 * 1000);
    params.timers.set(params.sessionKey, { intervalId, route: directRoute });
    mode = "direct-timer";
    route = {
      kind: "direct",
      channel: directRoute.channel,
      to: directRoute.to,
      ...(directRoute.accountId ? { accountId: directRoute.accountId } : {}),
      ...(directRoute.threadId !== undefined ? { threadId: directRoute.threadId } : {}),
    };
  }

  const nextState: MonitorSessionState = {
    sessionKey: params.sessionKey,
    sessionId: params.sessionId,
    intervalMinutes: params.intervalMinutes,
    symbols: params.symbols,
    running: true,
    mode,
    route,
    startedAt: snapshot.timestamp,
    lastUpdatedAt: snapshot.timestamp,
    lastResult: snapshot,
  };
  await params.store.register(params.sessionKey, nextState);
  return formatMonitorStartReply(nextState, snapshot);
}

async function handleMonitorCommand(params: {
  api: OpenClawPluginApi;
  store: MonitorStore;
  timers: Map<string, DirectTimerRuntime>;
  sessionKey?: string;
  sessionId?: string;
  rawCommand: string;
  route?: MonitorRoute | null;
  response: "tool" | "command";
}) {
  const parsed = parseMonitorCommand(params.rawCommand);
  const sessionKey = params.sessionKey?.trim();
  if (!sessionKey) {
    const text = "当前上下文没有会话标识，无法启动股票峰值监控。";
    return wrapResponse(params.response, text);
  }
  const state = await params.store.lookup(sessionKey);

  if (parsed.kind === "help") {
    return wrapResponse(params.response, getStockMonitorHelpText());
  }
  if (parsed.kind === "status") {
    const running =
      state?.running === true &&
      (params.timers.has(sessionKey) || state.mode === "webchat-cron") &&
      (!params.sessionId || !state.sessionId || state.sessionId === params.sessionId);
    const statusState = state ? { ...state, running } : undefined;
    const text = formatMonitorStatusReply(statusState, params.sessionId);
    return wrapResponse(params.response, text);
  }
  if (parsed.kind === "stop") {
    await stopMonitor({
      api: params.api,
      store: params.store,
      timers: params.timers,
      sessionKey,
      state,
    });
    return wrapResponse(params.response, formatMonitorStopReply());
  }
  if (parsed.kind === "restart") {
    if (!state) {
      const text = "当前会话没有可重启的股票峰值监控。请先使用 start 启动一次监控。";
      return wrapResponse(params.response, text);
    }
    const route = params.route ?? state.route ?? null;
    if (!route) {
      const text = "股票峰值监控重启失败：缺少当前会话的推送目标。请重新执行 start。";
      return wrapResponse(params.response, text);
    }
    const text = await startMonitor({
      api: params.api,
      store: params.store,
      timers: params.timers,
      sessionKey,
      sessionId: params.sessionId,
      intervalMinutes: state.intervalMinutes,
      symbols: state.symbols,
      route,
    });
    return wrapResponse(params.response, text);
  }
  if (parsed.kind === "tick") {
    if (!state?.running) {
      return wrapResponse(params.response, "股票峰值监控已停止。", { status: "stopped" });
    }
    if (state.sessionId && parsed.sessionId && state.sessionId !== parsed.sessionId) {
      await stopMonitor({
        api: params.api,
        store: params.store,
        timers: params.timers,
        sessionKey,
        state,
      });
      return wrapResponse(params.response, "股票峰值监控已结束：会话已经重置。", {
        status: "session-reset",
      });
    }
    const snapshot = await buildMonitorSnapshot(state.symbols);
    const nextState: MonitorSessionState = {
      ...state,
      running: true,
      lastUpdatedAt: snapshot.timestamp,
      lastResult: snapshot,
    };
    await params.store.register(sessionKey, nextState);
    return wrapResponse(params.response, formatMonitorTickReply(snapshot), { status: "tick" });
  }

  const route = params.route;
  if (!route) {
    const text = "股票峰值监控启动失败：当前会话缺少可用的推送目标。";
    return wrapResponse(params.response, text);
  }
  const text = await startMonitor({
    api: params.api,
    store: params.store,
    timers: params.timers,
    sessionKey,
    sessionId: params.sessionId,
    intervalMinutes: parsed.intervalMinutes,
    symbols: parsed.symbols,
    route,
  });
  return wrapResponse(params.response, text);
}


export function registerStockTools(api: OpenClawPluginApi) {
  const monitorStore = api.runtime.state.openKeyedStore<MonitorSessionState>({
    namespace: MONITOR_STATE_NAMESPACE,
    maxEntries: 2000,
  });
  const directTimers = new Map<string, DirectTimerRuntime>();

  api.lifecycle.registerRuntimeLifecycle({
    id: "stock-monitor-direct-timers",
    cleanup: async () => {
      for (const timer of directTimers.values()) {
        clearInterval(timer.intervalId);
      }
      directTimers.clear();
    },
  });

  api.registerTool(
    (ctx) => ({
      name: MONITOR_TOOL_NAME,
      description:
        "管理当前会话的股票峰值监控：start、status、stop、restart，并按分钟推送高低位信号。",
      parameters: Type.Object({
        command: Type.Optional(Type.String()),
        commandName: Type.Optional(Type.String()),
        skillName: Type.Optional(Type.String()),
      }),
      async execute(_toolCallId, rawParams: Record<string, unknown>) {
        const rawCommand = typeof rawParams.command === "string" ? rawParams.command : "";
        return await handleMonitorCommand({
          api,
          store: monitorStore,
          timers: directTimers,
          sessionKey: ctx.sessionKey,
          sessionId: ctx.sessionId,
          rawCommand,
          route: resolveMonitorRouteFromToolContext(ctx),
          response: "tool",
        });
      },
    }),
    { name: MONITOR_TOOL_NAME },
  );

  api.registerTool(
    () => ({
      name: ACCOUNT_TOOL_NAME,
      description: "只读查看当前 Windows 同花顺客户端中的安全账户摘要信息。",
      parameters: Type.Object({
        command: Type.Optional(Type.String()),
        commandName: Type.Optional(Type.String()),
        skillName: Type.Optional(Type.String()),
      }),
      async execute() {
        const summary = await readTongHuaShunAccountSummary(api);
        return textResult(summary);
      },
    }),
    { name: ACCOUNT_TOOL_NAME },
  );
}

