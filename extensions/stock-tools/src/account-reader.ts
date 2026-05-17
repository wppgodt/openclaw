import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { OpenClawPluginApi } from "../api.js";
import type { ThsAccountPayload } from "./types.js";

function extractField(payload: Extract<ThsAccountPayload, { ok: true }>, key: string): string {
  const item = payload.summary[key];
  if (!item) {
    return "--";
  }
  if (item.raw) {
    return item.raw;
  }
  if (typeof item.value === "number") {
    return Number.isInteger(item.value) ? `${item.value}` : item.value.toFixed(2);
  }
  return typeof item.value === "string" ? item.value : "--";
}

export function formatAccountSummary(payload: ThsAccountPayload): string {
  if (!payload.ok) {
    return `无法获取同花顺账号信息（${payload.error_code}）：${payload.reason}`;
  }
  const fields = [
    ["资金余额", extractField(payload, "fund_balance")],
    ["冻结金额", extractField(payload, "frozen_amount")],
    ["可用资金", extractField(payload, "available_cash")],
    ["可取资金", extractField(payload, "withdrawable_cash")],
    ["股票市值", extractField(payload, "market_value")],
    ["总资产", extractField(payload, "total_assets")],
    ["持仓盈亏", extractField(payload, "floating_pnl")],
    ["当日盈亏", extractField(payload, "today_pnl")],
    ["当日盈亏比", extractField(payload, "today_pnl_ratio")],
  ]
    .map(([label, value]) => `${label}：${value}`)
    .join(" ");
  return [
    "同花顺账号信息（安全只读）",
    `查询时间：${payload.timestamp}`,
    "数据范围：账户上方资金区字段",
    fields,
    "说明：仅读取无弹窗安全字段，不复制持仓表格，不触发交易、密码、短信或确认页面。",
  ].join("\n");
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

type ResolveAccountSummaryScriptPathParams = {
  cwd?: string;
  moduleUrl?: string;
  pathExists?: (filePath: string) => Promise<boolean>;
};

export async function resolveAccountSummaryScriptPath(
  params: ResolveAccountSummaryScriptPathParams = {},
): Promise<string> {
  const cwd = params.cwd ?? process.cwd();
  const moduleUrl = params.moduleUrl ?? import.meta.url;
  const pathExists = params.pathExists ?? fileExists;
  const candidates = [
    fileURLToPath(new URL("../scripts/read_account_summary.ps1", moduleUrl)),
    fileURLToPath(new URL("./scripts/read_account_summary.ps1", moduleUrl)),
    path.join(cwd, "dist", "extensions", "stock-tools", "scripts", "read_account_summary.ps1"),
    path.join(cwd, "extensions", "stock-tools", "scripts", "read_account_summary.ps1"),
  ];
  const uniqueCandidates = [...new Set(candidates.map((entry) => path.normalize(entry)))];
  for (const candidate of uniqueCandidates) {
    if (await pathExists(candidate)) {
      return candidate;
    }
  }
  throw new Error(`stock-account script not found: ${uniqueCandidates.join(" | ")}`);
}

export async function readTongHuaShunAccountSummary(api: OpenClawPluginApi): Promise<string> {
  if (process.platform !== "win32") {
    return "当前仅支持 Windows 同花顺桌面客户端。";
  }
  const outDir = path.join(os.tmpdir(), "openclaw-stock-tools");
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, `ths-account-${Date.now()}.json`);
  let scriptPath: string;
  try {
    scriptPath = await resolveAccountSummaryScriptPath();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  const result = await api.runtime.system.runCommandWithTimeout(
    [
      "powershell.exe",
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      scriptPath,
      "-Out",
      outPath,
    ],
    {
      timeoutMs: 120_000,
    },
  );
  try {
    const payload = JSON.parse(await fs.readFile(outPath, "utf8")) as ThsAccountPayload;
    return formatAccountSummary(payload);
  } catch {
    const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    return output || "无法获取同花顺账号信息。";
  } finally {
    void fs.rm(outPath, { force: true });
  }
}

export const __testing = {
  fileExists,
};
