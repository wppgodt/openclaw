import type { MonitorCommand, MonitorIntervalMinutes } from "./types.js";

const HELP_TEXT = `📊 /stock-monitor

用于：
管理股票峰值监控，包括启动、停止、查看状态、重启和查看日志。

【命令】

1. 启动监控
/stock-monitor start <间隔> 股票列表：<股票列表>

说明：
启动股票峰值监控。需要填写监控间隔和股票列表。

参数：
- 间隔：每1分钟 / 每5分钟 / 每10分钟
- 股票列表：股票代码或股票名称，多个用顿号、逗号或空格分隔

示例：
/stock-monitor start 每5分钟 股票列表：600519、禾望电气


2. 查看状态
/stock-monitor status

说明：
查看当前监控是否正在运行、监控间隔、股票列表和最近更新时间。
无需额外参数。


3. 停止监控
/stock-monitor stop

说明：
停止当前正在运行的股票峰值监控。
无需额外参数。


4. 重启监控
/stock-monitor restart

说明：
使用上一次的监控配置重新启动监控。
无需额外参数。


【补充说明】
- start 必须填写间隔和股票列表。
- status / stop / restart 不需要额外参数。
- 股票可以写代码，也可以写名称。
- 多只股票可用“、”“,”或空格分隔。`;

export function getStockMonitorHelpText(): string {
  return HELP_TEXT;
}

function normalizeSymbols(raw: string): string[] {
  const trimmed = raw
    .replace(/^\s*(股票列表|股票|标的|标的列表)\s*[:：]\s*/u, "")
    .replace(/[、，；;]+/gu, ",")
    .trim();
  if (!trimmed) {
    return [];
  }
  return trimmed
    .split(/[,\s]+/u)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function parseIntervalMinutes(raw: string): MonitorIntervalMinutes | null {
  const match = raw.match(/每\s*(1|5|10)\s*分钟/u);
  if (!match) {
    return null;
  }
  const parsed = Number(match[1]);
  if (parsed === 1 || parsed === 5 || parsed === 10) {
    return parsed;
  }
  return null;
}

export function parseMonitorCommand(raw: string): MonitorCommand {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: "help" };
  }
  if (/^help$/iu.test(trimmed)) {
    return { kind: "help" };
  }
  if (/^status$/iu.test(trimmed)) {
    return { kind: "status" };
  }
  if (/^stop$/iu.test(trimmed)) {
    return { kind: "stop" };
  }
  if (/^restart$/iu.test(trimmed)) {
    return { kind: "restart" };
  }
  const tickMatch = trimmed.match(/^__tick(?:\s+(\S+))?$/u);
  if (tickMatch) {
    return { kind: "tick", sessionId: tickMatch[1]?.trim() || undefined };
  }
  const startMatch = trimmed.match(/^start\b([\s\S]*)$/iu);
  if (!startMatch) {
    throw new Error("无法识别 stock-monitor 命令。可用命令：start / status / stop / restart。");
  }
  const remainder = startMatch[1]?.trim() ?? "";
  const intervalMinutes = parseIntervalMinutes(remainder);
  if (!intervalMinutes) {
    throw new Error("启动监控时必须提供间隔：每1分钟、每5分钟或每10分钟。");
  }
  const withoutInterval = remainder.replace(/每\s*(1|5|10)\s*分钟/u, " ").trim();
  const symbols = normalizeSymbols(withoutInterval);
  if (symbols.length === 0) {
    throw new Error("启动监控时必须提供股票列表。");
  }
  return { kind: "start", intervalMinutes, symbols };
}
