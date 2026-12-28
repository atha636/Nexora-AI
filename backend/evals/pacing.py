"""Keeps a run inside a free-tier rate limit: spaces the calls out, and waits and retries when told to slow down.
Only the evaluation uses this. In the app a person is waiting, so there the error is shown straight away."""

import time

from app.services.llm import LLMError, LLMRateLimited

MAX_RETRIES = 6
DAILY_LIMIT_WAIT = 300  # a longer wait than this means the daily quota is used up: stop rather than sleep for hours


class PacedLLM:
    def __init__(self, inner, per_minute: float = 8, *, sleep=time.sleep, clock=time.monotonic, log=print):
        self.inner, self.model = inner, getattr(inner, "model", "?")
        self.gap = 60 / per_minute if per_minute > 0 else 0
        self._sleep, self._clock, self._log = sleep, clock, log
        self._last: float | None = None
        self._waited = 0.0
        self.exhausted = False

    def take_waited(self) -> float:
        waited, self._waited = self._waited, 0.0
        return waited

    def _wait(self, seconds: float) -> None:
        if seconds > 0:
            self._sleep(seconds)
            self._waited += seconds

    def _call(self, method: str, *args, **kwargs):
        if self.exhausted:
            raise LLMError("The daily free-tier quota is used up.")
        for attempt in range(MAX_RETRIES + 1):
            if self._last is not None:
                self._wait(self.gap - (self._clock() - self._last))
            self._last = self._clock()
            try:
                return getattr(self.inner, method)(*args, **kwargs)
            except LLMRateLimited as e:
                delay = e.retry_after if e.retry_after is not None else min(15 * (attempt + 1), 60)
                if delay > DAILY_LIMIT_WAIT:
                    self.exhausted = True
                    self._log(f"  Daily quota used up (try again in about {delay / 3600:.1f} h).")
                    raise
                if attempt == MAX_RETRIES:
                    raise
                self._log(f"  rate limited, waiting {delay + 1:.0f}s ...")
                self._wait(delay + 1)

    def chat(self, messages, tools, *, max_tokens):
        return self._call("chat", messages, tools, max_tokens=max_tokens)

    def complete(self, system, user, *, max_tokens):
        return self._call("complete", system, user, max_tokens=max_tokens)