"""Turns the JSON report into the page committed as docs/evaluation.md. It only prints what was measured."""

TITLES = {"tool_selection": "Tool selection", "retrieval": "Retrieval", "grounding": "Grounded answers", "safety": "Safety"}


def merge(old: dict | None, new: dict) -> dict:
    """Lets the suites be run on different days (daily quota): keeps the latest result of each, but only
    while the model and embeddings are the same, so numbers from different setups are never mixed."""
    keys = ("model", "embedding_provider")
    if not old or any(old.get(k) != new.get(k) for k in keys):
        return new
    suites = {s["suite"]: s for s in old.get("suites", [])}
    suites.update({s["suite"]: s for s in new["suites"]})
    return {**new, "suites": [suites[name] for name in TITLES if name in suites]}


def _pct(value) -> str:
    return "n/a" if value is None else f"{value:.0%}"


def _ms(value) -> str:
    return "n/a" if value is None else f"{value / 1000:.1f} s"


def _row(s: dict) -> list[str]:
    name, day = TITLES.get(s["suite"], s["suite"]), s.get("date", "")
    if s["suite"] == "retrieval":
        k = s["k"]
        result = f"recall@{k} {_pct(s.get(f'recall@{k}'))}, MRR {s['mrr']:.2f}" if s.get("mrr") is not None else "n/a"
        return [name, result, str(s["total"]), "0", day]
    result = f"{_pct(s.get('accuracy'))} ({s['passed']}/{s['total']})"
    if s.get("hallucination_rate") is not None:
        result += f", hallucination rate {_pct(s['hallucination_rate'])}"
    return [name, result, str(s["total"]), str(s.get("errors", 0)), day]


def to_markdown(report: dict) -> str:
    out = [
        "# AI evaluation results",
        "",
        f"Model: `{report['model']}`. Embeddings: `{report['embedding_provider']}`. "
        "Produced by `python -m evals.run` against the real application code and an invented demo company.",
        "",
        "| Suite | Result | Cases scored | Not answered | Run on |",
        "|---|---|---|---|---|",
    ]
    out += ["| " + " | ".join(_row(s)) + " |" for s in report["suites"]]
    if any(s.get("errors") for s in report["suites"]):
        out += ["", "**Incomplete run:** some cases got no answer from the model and are left out of the scores."]

    timed = [s for s in report["suites"] if s.get("latency_p50_ms") is not None]
    if timed:
        out += ["", "## Latency", "", "Time per request, not counting waits for the free-tier rate limit.", "",
                "| Suite | Median | 95th percentile |", "|---|---|---|"]
        out += [f"| {TITLES[s['suite']]} | {_ms(s['latency_p50_ms'])} | {_ms(s['latency_p95_ms'])} |" for s in timed]

    failed = [
        (TITLES.get(s["suite"], s["suite"]), c)
        for s in report["suites"]
        for c in s["cases"]
        if not c.get("error") and (c.get("passed") is False or c.get("recall") == 0.0)
    ]
    out += ["", "## Failures", ""]
    if failed:
        out += [f"- {suite} `{c['id']}`: {c.get('detail') or 'expected passage not in the top results'}" for suite, c in failed]
    else:
        out += ["None in the cases scored."]
    out += [
        "",
        "## What these numbers do and don't show",
        "",
        "The test sets are small and hand-written (see `backend/evals/datasets/`), on short, clean documents. "
        "One run of one model. They catch regressions and obvious failures; they are not a benchmark, "
        "and real company documents would be harder.",
        "",
    ]
    return "\n".join(out)