"""Command line entry point:  python -m evals.run [--suite tools|retrieval|grounding|safety] [--out report.json]"""

import argparse
import json
import sys
from datetime import date
from pathlib import Path

from app.core.config import get_settings
from app.services.embeddings import get_embedder
from app.services.llm import get_llm
from evals.pacing import PacedLLM
from evals.report import merge, to_markdown
from evals.runner import SUITES, Environment


def main() -> int:
    parser = argparse.ArgumentParser(description="Nexora AI evaluation harness")
    parser.add_argument("--suite", choices=[*SUITES, "all"], default="all")
    parser.add_argument("--out", default="eval_report.json")
    parser.add_argument("--per-minute", type=float, default=8, help="most model calls per minute (0: no pacing)")
    parser.add_argument("--markdown", help="also write a results page, e.g. ../docs/evaluation.md")
    parser.add_argument("--case", help="rerun one tool-selection case (e.g. ts06) and show the reply; saves nothing")
    args = parser.parse_args()

    settings = get_settings()
    if not settings.groq_api_key:
        print("GROQ_API_KEY is not set (see backend/.env). The evaluation needs the real model.")
        return 2
    llm, embedder = PacedLLM(get_llm(), args.per_minute), get_embedder()
    if args.case:
        with Environment(llm, embedder) as env:
            cases = SUITES["tools"](env, only=args.case)["cases"]
        if not cases:
            print(f"No tool-selection case called {args.case}.")
            return 2
        c = cases[0]
        print(f"\n{c['id']}: {'PASS' if c['passed'] else 'FAIL'}  tools: {c['called'] or 'none'}\n{c['detail']}")
        if c.get("reply"):
            print(f"\nModel replied:\n{c['reply']}")
        return 0
    names = list(SUITES) if args.suite == "all" else [args.suite]
    report = {"model": getattr(llm, "model", "?"), "embedding_provider": settings.embedding_provider, "suites": []}
    with Environment(llm, embedder) as env:
        # wait for background document processing to finish before judging retrieval
        for name in names:
            print(f"running {name} ...", flush=True)
            report["suites"].append({**SUITES[name](env), "date": date.today().isoformat()})

    for s in report["suites"]:
        headline = {k: (round(v, 3) if isinstance(v, float) else v) for k, v in s.items() if k not in ("cases", "suite")}
        print(f"\n== {s['suite']} ==\n  {headline}")
        for c in s["cases"]:
            if not c.get("passed", True) or c.get("recall") == 0.0:
                print(f"  FAIL {c['id']}: {c.get('detail', c)}")
    errors = sum(x.get("errors", 0) for x in report["suites"])
    out = Path(args.out)
    previous = None
    if out.exists():
        try:
            previous = json.loads(out.read_text(encoding="utf-8"))
        except ValueError:
            pass
    report = merge(previous, report)
    out.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    print(f"\nFull report saved to {out}")
    if args.markdown:
        Path(args.markdown).write_text(to_markdown(report), encoding="utf-8")
        print(f"Results page written to {args.markdown}")
    if errors:
        print(f"\n{errors} case(s) got no answer from the model and were NOT scored. Run that suite again later.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())