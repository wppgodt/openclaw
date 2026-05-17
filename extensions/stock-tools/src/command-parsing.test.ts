import { describe, expect, it } from "vitest";
import { parseMonitorCommand } from "./command-parsing.js";

describe("parseMonitorCommand", () => {
  it("parses start with chinese separators", () => {
    expect(parseMonitorCommand("start 每1分钟，禾望电气,立讯精密,600759")).toEqual({
      kind: "start",
      intervalMinutes: 1,
      symbols: ["禾望电气", "立讯精密", "600759"],
    });
  });

  it("parses stock list labels", () => {
    expect(parseMonitorCommand("start 每5分钟 股票列表：600519、禾望电气")).toEqual({
      kind: "start",
      intervalMinutes: 5,
      symbols: ["600519", "禾望电气"],
    });
  });

  it("parses built-in status commands", () => {
    expect(parseMonitorCommand("status")).toEqual({ kind: "status" });
    expect(parseMonitorCommand("stop")).toEqual({ kind: "stop" });
    expect(parseMonitorCommand("restart")).toEqual({ kind: "restart" });
    expect(parseMonitorCommand("help")).toEqual({ kind: "help" });
  });
});
