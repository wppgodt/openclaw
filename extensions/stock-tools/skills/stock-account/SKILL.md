---
name: stock-account
description: 查看同花顺账户摘要和资金概览
user-invocable: true
command-dispatch: tool
command-tool: stock_account
command-arg-mode: raw
---

# stock account

Use the deterministic `stock_account` tool to read a safe, read-only summary
from the local TongHuaShun desktop client.

Use this skill when the user asks to:

- view their TongHuaShun account summary
- inspect balances, positions, or funds overview
- check local desktop stock account information

Prefer the tool result directly. Do not invent account values.
