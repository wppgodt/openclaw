---
name: stock-monitor
description: 启动和管理股票峰值监控
user-invocable: true
command-dispatch: tool
command-tool: stock_monitor
command-arg-mode: raw
---

# stock monitor

Use the deterministic `stock_monitor` tool for start, status, stop, restart,
and timer-driven monitor ticks.

Use this skill when the user asks to:

- start monitoring one or more stocks on an interval
- check current stock monitor status
- stop or restart an existing stock monitor session

Pass the user's stock symbols and interval request through to the tool. Prefer
the tool result directly.
