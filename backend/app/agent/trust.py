"""How far can this answer be trusted? A set of plain, deterministic checks over what the assistant actually did.

No AI is involved, so the result is instant, free and cannot be talked round. The checks are honest heuristics,
not proof: they point a person at what to double-check.

  data      did the answer come from tool results or documents at all?
  numbers   does every figure in the answer appear in the data the tools returned?
  errors    did any tool fail or get blocked while answering?
  sources   if documents were searched, are sources shown?
  actions   did the assistant change anything (it can only ask for approval, never act alone)?
"""

import json
import re
from dataclasses import dataclass

READ_ONLY_HIDDEN_ARGS = {"email", "phone", "body", "subject"}  # shown tool arguments never include contact details
WRITE_TOOLS = {"create_lead", "update_lead", "draft_email", "request_approval"}
_NUMBER = re.compile(r"(?<![\w.])\d[\d,]*(?:\.\d+)?")
_SMALL = 10  # list numbers, "3 steps", etc. are not worth matching


def numbers_in(text: str) -> set[float]:
    found: set[float] = set()
    for raw in _NUMBER.findall(text or ""):
        try:
            found.add(float(raw.replace(",", "")))
        except ValueError:
            continue
    return found


def significant(answer: str, question: str) -> list[float]:
    """Figures in the answer that deserve a check: not tiny, not a year, not something the person typed themselves."""
    asked = numbers_in(question)
    out = []
    for n in sorted(numbers_in(answer)):
        if n <= _SMALL or (1900 <= n <= 2100 and n == int(n)) or n in asked:
            continue
        out.append(n)
    return out


@dataclass
class Check:
    key: str
    status: str  # ok | warn | info
    text: str


def evaluate(*, question: str, answer: str, blocks: list[dict] | None) -> dict:
    blocks = blocks or []
    activity = next((b for b in blocks if b.get("type") == "activity"), None)
    tools = (activity or {}).get("tools", [])
    sources = next((b.get("sources", []) for b in blocks if b.get("type") == "sources"), [])
    ok_tools = [t for t in tools if t.get("status") == "ok"]
    bad_tools = [t for t in tools if t.get("status") != "ok"]
    checks: list[Check] = []

    figures = significant(answer, question)
    grounded = bool(ok_tools or sources)
    if grounded:
        checks.append(Check("data", "ok", f"Built from {len(ok_tools)} data lookup{'s' if len(ok_tools) != 1 else ''}" + (f" and {len(sources)} document passage{'s' if len(sources) != 1 else ''}." if sources else ".")))
    elif figures:
        checks.append(Check("data", "warn", "The answer contains figures, but nothing was looked up in your data. Treat them as unverified."))
    else:
        checks.append(Check("data", "info", "No data was needed for this answer."))

    if figures and grounded:
        corpus = numbers_in(json.dumps(blocks, default=str)) | numbers_in(" ".join(str(t.get("summary") or "") for t in tools))
        missing = [n for n in figures if not any(abs(n - c) <= max(0.51, abs(c) * 0.005) for c in corpus)]
        if missing:
            shown = ", ".join(f"{n:,.0f}" if n == int(n) else f"{n:,.2f}" for n in missing[:6])
            checks.append(Check("numbers", "warn", f"These figures were not found in the returned data (they may be calculated, or wrong): {shown}."))
        else:
            checks.append(Check("numbers", "ok", f"All {len(figures)} figure{'s' if len(figures) != 1 else ''} in the answer appear in the returned data."))

    if bad_tools:
        names = ", ".join(sorted({t.get("name", "?") for t in bad_tools}))
        checks.append(Check("errors", "warn", f"Some steps did not complete ({names}), so the answer may be missing information."))
    elif tools:
        checks.append(Check("errors", "ok", "Every step completed without errors."))

    searched_docs = any(t.get("name") == "search_documents" for t in ok_tools)
    if searched_docs:
        if sources:
            cited = sum(1 for s in sources if s.get("cited"))
            checks.append(Check("sources", "ok" if cited else "warn", f"{cited} of {len(sources)} document passages are cited in the answer." if cited else "Documents were searched but none are cited in the answer."))
        else:
            checks.append(Check("sources", "ok", "No matching document passages were found, so nothing is cited."))

    changed = sorted({t.get("name") for t in tools if t.get("name") in WRITE_TOOLS})
    if changed:
        checks.append(Check("actions", "info", "Prepared changes (" + ", ".join(changed) + "). Anything sensitive waits for a person to approve it."))

    warns = sum(1 for c in checks if c.status == "warn")
    if not grounded and not figures:
        level = "none"
    elif warns == 0:
        level = "high"
    elif warns == 1:
        level = "medium"
    else:
        level = "low"
    return {"level": level, "checks": [c.__dict__ for c in checks]}


def safe_arguments(arguments: object) -> dict:
    if not isinstance(arguments, dict):
        return {}
    return {k: v for k, v in arguments.items() if k not in READ_ONLY_HIDDEN_ARGS and v not in (None, "", [])}