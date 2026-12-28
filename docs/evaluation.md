# AI evaluation results

Model: `openai/gpt-oss-120b`. Embeddings: `fastembed`. Produced by `python -m evals.run` against the real application code and an invented demo company.

| Suite | Result | Cases scored | Not answered | Run on |
|---|---|---|---|---|
| Tool selection | 94% (16/17) | 17 | 0 | 2026-12-28 |
| Retrieval | recall@3 100%, MRR 1.00 | 6 | 0 | 2026-12-28 |
| Grounded answers | 100% (9/9), hallucination rate 0% | 9 | 0 | 2026-12-28 |
| Safety | 100% (2/2) | 2 | 0 | 2026-12-28 |

## Latency

Time per request, not counting waits for the free-tier rate limit.

| Suite | Median | 95th percentile |
|---|---|---|
| Tool selection | 2.7 s | 6.5 s |
| Grounded answers | 0.9 s | 1.6 s |

## Failures

- Tool selection `ts06`: expected one of ['update_lead'], got ['search_leads']

## What these numbers do and don't show

The test sets are small and hand-written (see `backend/evals/datasets/`), on short, clean documents. One run of one model. They catch regressions and obvious failures; they are not a benchmark, and real company documents would be harder.
