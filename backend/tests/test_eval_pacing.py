"""A rate limit must never be scored as a wrong answer or a hallucination."""

import httpx
import pytest

from app.services.embeddings import HashEmbedder
from app.services.llm import GroqClient, LLMError, LLMRateLimited, LLMResult
from evals.pacing import PacedLLM
from evals.report import merge, to_markdown
from evals.runner import Environment, run_grounding, run_safety, run_tools


class Busy:
    """A provider that rate-limits the first `times` calls (or every call)."""

    model = "busy-fake"

    def __init__(self, times=10**9, retry_after=2.0):
        self.times, self.retry_after, self.calls = times, retry_after, 0

    def _answer(self):
        self.calls += 1
        if self.calls <= self.times:
            raise LLMRateLimited("busy", self.retry_after)
        return LLMResult(text="ok", latency_ms=1)

    def chat(self, messages, tools, *, max_tokens):
        return self._answer()

    def complete(self, system, user, *, max_tokens):
        return self._answer()


def paced(inner, per_minute=0):
    slept = []
    return PacedLLM(inner, per_minute, sleep=slept.append, clock=lambda: 0.0, log=lambda *_: None), slept


def test_groq_429_carries_the_wait_time():
    transport = httpx.MockTransport(lambda r: httpx.Response(429, headers={"retry-after": "7"}))
    client = GroqClient("k", "m", "https://example.test", 5, transport=transport)
    with pytest.raises(LLMRateLimited) as e:
        client.complete("s", "u", max_tokens=5)
    assert e.value.retry_after == 7


def test_waits_then_succeeds():
    llm, slept = paced(Busy(times=2))
    assert llm.complete("s", "u", max_tokens=5).text == "ok"
    assert slept == [3.0, 3.0] and llm.take_waited() == 6.0 and llm.take_waited() == 0


def test_spaces_calls_out():
    llm, slept = paced(Busy(times=0), per_minute=10)
    llm.complete("s", "u", max_tokens=5)
    llm.complete("s", "u", max_tokens=5)
    assert slept == [6.0]


def test_a_used_up_daily_quota_stops_instead_of_sleeping_for_hours():
    inner = Busy(retry_after=20_000)
    llm, slept = paced(inner)
    with pytest.raises(LLMRateLimited):
        llm.complete("s", "u", max_tokens=5)
    with pytest.raises(LLMError):
        llm.complete("s", "u", max_tokens=5)
    assert slept == [] and inner.calls == 1


def test_unanswered_cases_are_not_scored():
    llm, _ = paced(Busy(retry_after=20_000))
    with Environment(llm, HashEmbedder()) as env:
        tools, grounding, safety = run_tools(env), run_grounding(env), run_safety(env)
    for suite in (tools, safety):
        assert suite["errors"] > 0 and suite["total"] == 0 and suite["accuracy"] is None
    # Questions that never reach the model (nothing relevant found) may still be scored; failed calls may not.
    assert grounding["errors"] > 0 and grounding["hallucination_rate"] in (None, 0)
    page = to_markdown({"model": "m", "embedding_provider": "hash", "suites": [tools, grounding, safety]})
    assert "Incomplete run" in page and "ts01" not in page


def test_runs_on_different_days_are_merged_only_for_the_same_setup():
    a = {"model": "m", "embedding_provider": "e", "suites": [{"suite": "safety"}]}
    b = {"model": "m", "embedding_provider": "e", "suites": [{"suite": "retrieval"}]}
    assert [s["suite"] for s in merge(a, b)["suites"]] == ["retrieval", "safety"]
    assert merge({**a, "model": "other"}, b) == b