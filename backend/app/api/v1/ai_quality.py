"""How good is the assistant? Thumbs up/down from users, plus reliability numbers from the run records.

Managers see totals and the reasons people gave. They do not see the question or the answer text:
the conversation is private to the person who had it, so a thumbs-down points to a trace id instead.
"""

import uuid
from collections import Counter, defaultdict
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.agent.service import ConversationNotFound, get_conversation
from app.api.deps import AuthContext, get_auth_context, require_permission
from app.db.models import AgentRun, AnswerFeedback, Message, Profile, ToolExecution, utcnow
from app.db.session import get_db
from app.schemas.ai_quality import (
    DayPoint,
    FailureReason,
    FeedbackIn,
    FeedbackOut,
    NeedsAttention,
    QualityOverview,
    ToolReliability,
)

router = APIRouter(tags=["ai-quality"])


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Not found")


def _own_assistant_message(db: Session, ctx: AuthContext, message_id: uuid.UUID) -> Message:
    """The message must be an assistant answer in a conversation the caller owns. Anything else is a 404."""
    msg = db.scalar(select(Message).where(Message.id == message_id, Message.organization_id == ctx.organization_id))
    if msg is None or msg.role != "assistant":
        raise _not_found()
    try:
        get_conversation(db, ctx, msg.conversation_id)
    except ConversationNotFound:
        raise _not_found() from None
    return msg


@router.put("/agent/messages/{message_id}/feedback", response_model=FeedbackOut)
def give_feedback(
    message_id: uuid.UUID, body: FeedbackIn, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> FeedbackOut:
    msg = _own_assistant_message(db, ctx, message_id)
    row = db.scalar(select(AnswerFeedback).where(AnswerFeedback.message_id == msg.id, AnswerFeedback.user_id == ctx.user.id))
    reason = body.reason if body.rating == "down" else None  # a reason only makes sense for a thumbs-down
    if row is None:
        row = AnswerFeedback(organization_id=ctx.organization_id, user_id=ctx.user.id, message_id=msg.id, run_id=msg.run_id, rating=body.rating, reason=reason)
        db.add(row)
    else:
        row.rating, row.reason = body.rating, reason
    db.commit()
    return FeedbackOut(message_id=msg.id, rating=row.rating, reason=row.reason)


@router.delete("/agent/messages/{message_id}/feedback", status_code=status.HTTP_204_NO_CONTENT)
def clear_feedback(message_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> Response:
    msg = _own_assistant_message(db, ctx, message_id)
    db.execute(delete(AnswerFeedback).where(AnswerFeedback.message_id == msg.id, AnswerFeedback.user_id == ctx.user.id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/agent/conversations/{conversation_id}/feedback", response_model=list[FeedbackOut])
def conversation_feedback(
    conversation_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> list[FeedbackOut]:
    try:
        convo = get_conversation(db, ctx, conversation_id)
    except ConversationNotFound:
        raise _not_found() from None
    rows = db.execute(
        select(AnswerFeedback)
        .join(Message, Message.id == AnswerFeedback.message_id)
        .where(Message.conversation_id == convo.id, AnswerFeedback.user_id == ctx.user.id)
    ).scalars()
    return [FeedbackOut(message_id=r.message_id, rating=r.rating, reason=r.reason) for r in rows]


def _percentile(sorted_values: list[int], p: float) -> int | None:
    if not sorted_values:
        return None
    return sorted_values[min(int(len(sorted_values) * p), len(sorted_values) - 1)]


@router.get("/ai-quality/overview", response_model=QualityOverview)
def overview(
    days: int = Query(30, ge=1, le=90), ctx: AuthContext = Depends(require_permission("observability.view")), db: Session = Depends(get_db)
) -> QualityOverview:
    org = ctx.organization_id
    since = utcnow() - timedelta(days=days)
    runs = db.scalars(select(AgentRun).where(AgentRun.organization_id == org, AgentRun.started_at >= since)).all()
    finished = [r for r in runs if r.status in ("completed", "failed")]
    durations = sorted(r.duration_ms for r in finished if r.duration_ms is not None)
    token_runs = [(r.prompt_tokens or 0) + (r.completion_tokens or 0) for r in runs if r.prompt_tokens is not None or r.completion_tokens is not None]

    feedback = db.execute(
        select(AnswerFeedback, AgentRun.trace_id, Profile.full_name)
        .join(AgentRun, AgentRun.id == AnswerFeedback.run_id, isouter=True)
        .join(Profile, Profile.id == AnswerFeedback.user_id, isouter=True)
        .where(AnswerFeedback.organization_id == org, AnswerFeedback.created_at >= since)
        .order_by(AnswerFeedback.created_at.desc())
    ).all()
    up = sum(1 for f, _, _ in feedback if f.rating == "up")
    down = len(feedback) - up
    answers = db.scalar(select(func.count()).select_from(Message).where(Message.organization_id == org, Message.role == "assistant", Message.created_at >= since)) or 0

    per_day: dict = defaultdict(lambda: {"runs": 0, "failed": 0, "up": 0, "down": 0})
    for r in runs:
        d = per_day[r.started_at.date()]
        d["runs"] += 1
        d["failed"] += r.status == "failed"
    for f, _, _ in feedback:
        per_day[f.created_at.date()][f.rating] += 1
    daily = [DayPoint(day=k, **v) for k, v in sorted(per_day.items())]

    tool_rows = db.execute(
        select(ToolExecution.tool_name, ToolExecution.status, func.count(), func.avg(ToolExecution.duration_ms))
        .where(ToolExecution.organization_id == org, ToolExecution.created_at >= since)
        .group_by(ToolExecution.tool_name, ToolExecution.status)
    ).all()
    agg: dict[str, dict] = {}
    for name, st, count, avg in tool_rows:
        a = agg.setdefault(name, {"calls": 0, "errors": 0, "blocked": 0, "ms": 0.0})
        a["calls"] += count
        a["errors"] += count if st == "error" else 0
        a["blocked"] += count if st == "blocked" else 0
        a["ms"] += float(avg or 0) * count
    tools = sorted(
        (ToolReliability(tool=n, calls=a["calls"], errors=a["errors"], blocked=a["blocked"], reliability=round(1 - a["errors"] / a["calls"], 4), avg_ms=int(a["ms"] / a["calls"])) for n, a in agg.items()),
        key=lambda t: (t.reliability, -t.calls),  # least reliable first, since that is what needs a look
    )

    reasons = Counter((r.error_message or "Unknown error")[:120] for r in runs if r.status == "failed")

    return QualityOverview(
        days=days,
        runs=len(runs),
        success_rate=round(sum(r.status == "completed" for r in finished) / len(finished), 4) if finished else None,
        p50_ms=_percentile(durations, 0.5),
        p95_ms=_percentile(durations, 0.95),
        avg_tool_calls=round(sum(r.tool_call_count for r in runs) / len(runs), 2) if runs else None,
        avg_tokens=int(sum(token_runs) / len(token_runs)) if token_runs else None,
        up=up,
        down=down,
        satisfaction=round(up / len(feedback), 4) if feedback else None,
        feedback_coverage=round(min(len(feedback) / answers, 1), 4) if answers else None,
        daily=daily,
        tools=tools,
        failure_reasons=[FailureReason(reason=k, count=v) for k, v in reasons.most_common(5)],
        needs_attention=[
            NeedsAttention(feedback_id=f.id, trace_id=trace, user_name=name, reason=f.reason, created_at=f.created_at)
            for f, trace, name in feedback
            if f.rating == "down"
        ][:10],
    )