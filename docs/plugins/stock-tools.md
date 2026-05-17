---
summary: "Stock monitor and read-only TongHuaShun account tools"
title: "Stock Tools"
sidebarTitle: "Stock Tools"
---

The bundled **Stock Tools** plugin adds two slash-command-driven skills:

- `/stock-monitor`
- `/stock-account`

`/stock-monitor` manages a per-session stock peak monitor with deterministic
`start`, `status`, `stop`, and `restart` commands. The monitor stores one active
configuration per session and uses scheduled session turns to post periodic
updates back into that same chat.

`/stock-account` reads a **safe, read-only** account summary from the local
TongHuaShun desktop trading client on Windows. It only reads visible summary
fields from the account/funds view and does not interact with trading forms.

## Help behavior

Both skills provide deterministic slash help:

- `/stock-monitor`
- `/stock-monitor help`
- `/stock-account`
- `/stock-account help`

These replies come from the skill help contract rather than the model.

## Notes

- `stock-monitor` uses public Eastmoney quote and kline endpoints for symbol
  lookup and scoring.
- `stock-account` currently supports Windows TongHuaShun desktop only.
- Monitor probabilities are heuristic model scores, not trading instructions.
