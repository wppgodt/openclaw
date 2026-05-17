#!/usr/bin/env python
"""Read safe top summary fields from a logged-in THS desktop account window."""

from __future__ import annotations

import argparse
import json
import re
import time
from pathlib import Path
from typing import Any

from pywinauto.application import Application


class ThsReadError(RuntimeError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


FIELD_SPECS = [
    {
        "key": "fund_balance",
        "label": "\u8d44\u91d1\u4f59\u989d",
        "aliases": ["\u8d44\u91d1\u4f59\u989d", "\u8d44\u91d1\u4f59\u989d(\u5143)"],
        "kind": "amount",
    },
    {
        "key": "frozen_amount",
        "label": "\u51bb\u7ed3\u91d1\u989d",
        "aliases": ["\u51bb\u7ed3\u91d1\u989d", "\u51bb\u7ed3\u8d44\u91d1"],
        "kind": "amount",
    },
    {
        "key": "available_cash",
        "label": "\u53ef\u7528\u8d44\u91d1",
        "aliases": ["\u53ef\u7528\u8d44\u91d1"],
        "kind": "amount",
    },
    {
        "key": "withdrawable_cash",
        "label": "\u53ef\u53d6\u8d44\u91d1",
        "aliases": ["\u53ef\u53d6\u8d44\u91d1", "\u53ef\u8f6c\u8d44\u91d1"],
        "kind": "amount",
    },
    {
        "key": "market_value",
        "label": "\u80a1\u7968\u5e02\u503c",
        "aliases": ["\u80a1\u7968\u5e02\u503c", "\u6700\u65b0\u5e02\u503c", "\u8bc1\u5238\u5e02\u503c"],
        "kind": "amount",
    },
    {
        "key": "total_assets",
        "label": "\u603b\u8d44\u4ea7",
        "aliases": ["\u603b\u8d44\u4ea7", "\u8d44\u4ea7\u603b\u503c"],
        "kind": "amount",
    },
    {
        "key": "floating_pnl",
        "label": "\u6301\u4ed3\u76c8\u4e8f",
        "aliases": ["\u6301\u4ed3\u76c8\u4e8f", "\u53c2\u8003\u76c8\u4e8f"],
        "kind": "amount",
    },
    {
        "key": "today_pnl",
        "label": "\u5f53\u65e5\u76c8\u4e8f",
        "aliases": ["\u5f53\u65e5\u76c8\u4e8f", "\u4eca\u65e5\u76c8\u4e8f"],
        "kind": "amount",
    },
    {
        "key": "today_pnl_ratio",
        "label": "\u5f53\u65e5\u76c8\u4e8f\u6bd4",
        "aliases": ["\u5f53\u65e5\u76c8\u4e8f\u6bd4", "\u4eca\u65e5\u76c8\u4e8f\u6bd4"],
        "kind": "percent",
    },
]

ACCOUNT_VIEW_HINTS = {
    "\u8d44\u91d1\u4f59\u989d",
    "\u53ef\u7528\u8d44\u91d1",
    "\u53ef\u53d6\u8d44\u91d1",
    "\u603b\u8d44\u4ea7",
    "\u80a1\u7968\u5e02\u503c",
    "\u5f53\u65e5\u76c8\u4e8f",
    "\u6301\u4ed3\u76c8\u4e8f",
}

TRADE_VIEW_HINTS = {
    "\u8bc1\u5238\u4ee3\u7801",
    "\u8bc1\u5238\u540d\u79f0",
    "\u53ef\u4e70(\u80a1)",
    "\u4e70\u5165\u4ef7\u683c",
    "\u4e70\u5165\u6570\u91cf",
    "\u59d4\u6258\u4ef7\u683c",
    "\u59d4\u6258\u6570\u91cf",
}

NUMBER_PATTERN = re.compile(r"^[+-]?(?:\d{1,3}(?:,\d{3})*|\d+)(?:\.\d+)?%?$")


def normalize_text(value: str) -> str:
    return re.sub(r"\s+", "", (value or "").strip())


def parse_number(text: str) -> float | str | None:
    value = (text or "").strip().replace(",", "")
    if value in {"", "--", "-"}:
        return None
    try:
        return float(value.rstrip("%"))
    except ValueError:
        return text.strip()


def connect_window(pid: int | None, exe: str):
    try:
        if pid:
            app = Application(backend="uia").connect(process=pid, timeout=5)
        else:
            app = Application(backend="uia").connect(path=exe, timeout=5)
    except Exception as exc:
        raise ThsReadError("E_PROCESS_CONNECT", f"Unable to connect to TongHuaShun process: {exc}") from exc

    try:
        win = app.window(
            title_re=".*(\u7f51\u4e0a\u80a1\u7968\u4ea4\u6613\u7cfb\u7edf|\u540c\u82b1\u987a).*",
            control_type="Window",
            visible_only=False,
        )
        wrapper = win.wrapper_object()
    except Exception:
        try:
            wrapper = app.top_window().wrapper_object()
        except Exception as exc:
            raise ThsReadError(
                "E_WINDOW_NOT_FOUND",
                f"Connected to TongHuaShun but no readable window was found: {exc}",
            ) from exc

    try:
        if not wrapper.is_visible():
            wrapper.restore()
        wrapper.set_focus()
    except Exception:
        pass
    time.sleep(0.2)
    return wrapper


def collect_text_nodes(window) -> list[dict[str, Any]]:
    nodes: list[dict[str, Any]] = []
    seen: set[tuple[str, str, int, int, int, int]] = set()
    controls = list(window.descendants(control_type="Text"))
    controls.extend(child for child in window.children() if child.element_info.control_type == "Text")
    for control in controls:
        try:
            text = (control.window_text() or "").strip()
            rect = control.rectangle()
        except Exception:
            continue
        if not text:
            continue
        key = (text, str(control.element_info.automation_id), rect.left, rect.top, rect.right, rect.bottom)
        if key in seen:
            continue
        seen.add(key)
        nodes.append(
            {
                "text": text,
                "normalized": normalize_text(text),
                "automation_id": str(control.element_info.automation_id),
                "left": rect.left,
                "top": rect.top,
                "right": rect.right,
                "bottom": rect.bottom,
            }
        )
    nodes.sort(key=lambda item: (item["top"], item["left"]))
    return nodes


def classify_view(nodes: list[dict[str, Any]]) -> str:
    texts = {item["normalized"] for item in nodes}
    if texts & {normalize_text(value) for value in TRADE_VIEW_HINTS}:
        return "trade"
    if len(texts & {normalize_text(value) for value in ACCOUNT_VIEW_HINTS}) >= 2:
        return "account"
    return "unknown"


def is_value_like(text: str) -> bool:
    value = (text or "").strip()
    if value in {"", "--", "-"}:
        return True
    return bool(NUMBER_PATTERN.fullmatch(value))


def bucket_rows(nodes: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    rows: list[list[dict[str, Any]]] = []
    for node in nodes:
        if not rows:
            rows.append([node])
            continue
        last_row = rows[-1]
        row_top = min(item["top"] for item in last_row)
        row_bottom = max(item["bottom"] for item in last_row)
        if node["top"] <= row_bottom + 10 and node["bottom"] >= row_top - 10:
            last_row.append(node)
        else:
            rows.append([node])
    for row in rows:
        row.sort(key=lambda item: item["left"])
    return rows


def find_row_for_alias(rows: list[list[dict[str, Any]]], aliases: list[str]) -> list[dict[str, Any]] | None:
    normalized_aliases = {normalize_text(alias) for alias in aliases}
    for row in rows:
        if any(item["normalized"] in normalized_aliases for item in row):
            return row
    return None


def extract_values_from_row(row: list[dict[str, Any]], label_aliases: list[str]) -> list[str]:
    normalized_aliases = {normalize_text(alias) for alias in label_aliases}
    label_right = 0
    for item in row:
        if item["normalized"] in normalized_aliases:
            label_right = max(label_right, item["right"])
    values = [item["text"] for item in row if item["left"] >= label_right - 4 and is_value_like(item["text"])]
    deduped: list[str] = []
    for value in values:
        if value not in deduped:
            deduped.append(value)
    return deduped


def pick_value(values: list[str], kind: str) -> str | None:
    if not values:
        return None
    if kind == "percent":
        for value in values:
            if value.strip().endswith("%"):
                return value
        return values[-1]
    for value in values:
        if not value.strip().endswith("%"):
            return value
    return values[0]


def read_summary(window) -> dict[str, dict[str, Any]]:
    nodes = collect_text_nodes(window)
    view_kind = classify_view(nodes)
    if view_kind == "trade":
        raise ThsReadError(
            "E_NOT_IN_ACCOUNT_VIEW",
            "Current window is in the trading/order area, not the account summary page.",
        )
    if view_kind != "account":
        sample = "、".join(item["text"] for item in nodes[:20]) or "No readable text"
        raise ThsReadError(
            "E_ACCOUNT_VIEW_UNCONFIRMED",
            f"Current window was not recognized as the account summary page. Sample text: {sample}",
        )

    rows = bucket_rows(nodes)
    summary: dict[str, dict[str, Any]] = {}
    for spec in FIELD_SPECS:
        row = find_row_for_alias(rows, spec["aliases"])
        if row is None:
            continue
        values = extract_values_from_row(row, spec["aliases"])
        raw = pick_value(values, spec["kind"])
        if raw is None:
            continue
        summary[spec["key"]] = {"label": spec["label"], "value": parse_number(raw), "raw": raw}

    if len(summary) < 3:
        raise ThsReadError(
            "E_PANEL_SCHEMA_CHANGED",
            "Recognized account page but could not extract enough summary fields.",
        )
    return summary


def write_payload(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pid", type=int, default=None)
    parser.add_argument("--exe", default="")
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    out = Path(args.out)
    try:
        window = connect_window(args.pid, args.exe)
        summary = read_summary(window)
        payload = {
            "ok": True,
            "source": "ths_visible_account_summary",
            "timestamp": time.strftime("%Y-%m-%d %H:%M:%S %z"),
            "summary": summary,
        }
        write_payload(out, payload)
        print(json.dumps(payload, ensure_ascii=False))
        return 0
    except Exception as exc:
        error_code = exc.code if isinstance(exc, ThsReadError) else "E_UNKNOWN"
        payload = {
            "ok": False,
            "source": "ths_visible_account_summary",
            "timestamp": time.strftime("%Y-%m-%d %H:%M:%S %z"),
            "error_code": error_code,
            "reason": str(exc),
        }
        write_payload(out, payload)
        print(json.dumps(payload, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
