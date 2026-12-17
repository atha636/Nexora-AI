import json
import queue
import threading
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.agent.context import MAX_MEMORIES, gather, list_memories
from app.agent.nodes import RunCancelled
from app.agent.trust import evaluate, safe_arguments
from app.agent.service import HISTORY_MESSAGES, AgentFailure, ConversationNotFound, get_conversation, run_chat
from app.core.ratelimit import rate_limit
from app.api.deps import AuthContext, get_auth_context
from app.db.models import AgentRun, AnswerFeedback, AssistantMemory, Conversation, Message, ToolExecution
from app.db.session import get_db
from app.schemas.agent import (
    ChatRequest,
    ChatResponse,
    ContextFact,
    ContextOut,
    ConversationDetail,
    ConversationOut,
    MemoryIn,
    MemoryOut,
    MessageOut,
    RunOut,
    TrustOut,
    TrustTool,
    ToolExecutionOut,
    UsageOut,
)
from app.services.embeddings import Embedder, get_embedder
from app.services.llm import ChatLLM, LLMError, get_chat_llm

router = APIRouter(prefix="/agent", tags=["agent"])


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")


@router.post("/chat", response_model=ChatResponse, dependencies=[Depends(rate_limit("chat", 20))])
def chat(
    body: ChatRequest,
    ctx: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
    llm: ChatLLM = Depends(get_chat_llm),
    embedder: Embedder = Depends(get_embedder),
) -> ChatResponse:
    """Sends one message to the AI agent. It may call tools (search leads, read documents, ...)
    before answering. Every run and tool call is recorded and can be inspected afterwards."""
    try:
        out = run_chat(db, ctx, llm, embedder, body.message, body.conversation_id, body.language, lead_id=body.lead_id)
    except ConversationNotFound:
        raise _not_found() from None
    except LLMError as e:  # includes "not configured"; the message is safe to show
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from None
    except AgentFailure as e:
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, str(e)) from None
    return _chat_response(out)


def _chat_response(out) -> ChatResponse:
    run = out.run
    return ChatResponse(
        conversation=ConversationOut.model_validate(out.conversation),
        user_message=MessageOut.model_validate(out.user_message),
        assistant_message=MessageOut.model_validate(out.assistant_message),
        run_id=run.id,
        trace_id=run.trace_id,
        usage=UsageOut(
            steps=run.steps,
            tool_calls=run.tool_call_count,
            prompt_tokens=run.prompt_tokens,
            completion_tokens=run.completion_tokens,
            duration_ms=run.duration_ms,
        ),
    )


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, default=str)}\n\n"


@router.post("/chat/stream", dependencies=[Depends(rate_limit("chat", 20))])
def chat_stream(
    body: ChatRequest,
    ctx: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
    llm: ChatLLM = Depends(get_chat_llm),
    embedder: Embedder = Depends(get_embedder),
) -> StreamingResponse:
    """Same as /chat, but the answer arrives live as server-sent events: start, tool_start, tool_end, token,
    reset, then done (the same payload /chat returns) or error. Closing the connection stops the run."""
    # Checked up front, so an unknown conversation is a plain 404 and not a stream that fails.
    if body.conversation_id:
        try:
            get_conversation(db, ctx, body.conversation_id)
        except ConversationNotFound:
            raise _not_found() from None

    events: queue.Queue = queue.Queue()
    stop = threading.Event()

    def work() -> None:
        try:
            out = run_chat(
                db, ctx, llm, embedder, body.message, body.conversation_id, body.language,
                lead_id=body.lead_id, emit=events.put, cancelled=stop.is_set,
            )
            events.put({"type": "done", **json.loads(_chat_response(out).model_dump_json())})
        except RunCancelled:
            events.put({"type": "error", "status": 499, "message": "Stopped."})
        except ConversationNotFound:
            events.put({"type": "error", "status": 404, "message": "Conversation not found"})
        except LLMError as e:
            events.put({"type": "error", "status": 503, "message": str(e)})
        except AgentFailure as e:
            events.put({"type": "error", "status": 500, "message": str(e)})
        except Exception:  # noqa: BLE001 - never leave the browser waiting on a dead stream
            events.put({"type": "error", "status": 500, "message": "Something went wrong. Please try again."})
        finally:
            events.put(None)

    worker = threading.Thread(target=work, daemon=True)

    def stream():
        worker.start()
        try:
            while True:
                try:
                    event = events.get(timeout=15)
                except queue.Empty:
                    yield ": ping\n\n"  # keeps proxies from closing a quiet connection
                    continue
                if event is None:
                    return
                yield _sse(event)
        finally:
            stop.set()  # the browser went away (or we finished): make sure nothing keeps running
            worker.join(timeout=30)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ------------------------------------------------------------------ what the assistant knows
@router.get("/context", response_model=ContextOut)
def read_context(
    conversation_id: uuid.UUID | None = None,
    lead_id: uuid.UUID | None = None,
    ctx: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> ContextOut:
    """The same facts the assistant is given, for the "What the assistant knows" panel."""
    if conversation_id:
        try:
            get_conversation(db, ctx, conversation_id)
        except ConversationNotFound:
            raise _not_found() from None
    info = gather(db, ctx, conversation_id=conversation_id, lead_id=lead_id, keep_recent=HISTORY_MESSAGES)
    return ContextOut(
        profile=[ContextFact(label=k, value=v) for k, v in info.profile],
        snapshot=[ContextFact(label=k, value=v) for k, v in info.snapshot],
        memories=[MemoryOut.model_validate(m) for m in info.memories],
        focus=info.focus,
        earlier_messages_summarised=bool(info.digest),
        max_memories=MAX_MEMORIES,
    )


@router.post("/memory", response_model=MemoryOut, status_code=status.HTTP_201_CREATED)
def add_memory(body: MemoryIn, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> AssistantMemory:
    """Saved by the person, for themselves. The AI itself can never add or change these."""
    mine = list_memories(db, ctx)
    if len(mine) >= MAX_MEMORIES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"You can keep up to {MAX_MEMORIES} memories. Remove one first.")
    text = " ".join(body.text.split())
    if any(m.text.lower() == text.lower() for m in mine):
        raise HTTPException(status.HTTP_409_CONFLICT, "The assistant already remembers that.")
    row = AssistantMemory(organization_id=ctx.organization_id, user_id=ctx.user.id, text=text)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.delete("/memory/{memory_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_memory(memory_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> Response:
    row = db.scalar(
        select(AssistantMemory).where(
            AssistantMemory.id == memory_id,
            AssistantMemory.organization_id == ctx.organization_id,
            AssistantMemory.user_id == ctx.user.id,
        )
    )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Memory not found")
    db.delete(row)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/messages/{message_id}/trust", response_model=TrustOut)
def message_trust(message_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> TrustOut:
    """Why this answer can (or cannot) be trusted: the tools used, the sources, and automatic checks of the figures."""
    msg = db.scalar(select(Message).where(Message.id == message_id, Message.organization_id == ctx.organization_id))
    if msg is None or msg.role != "assistant":
        raise _not_found()
    try:
        get_conversation(db, ctx, msg.conversation_id)  # only the person who had the conversation may inspect it
    except ConversationNotFound:
        raise _not_found() from None
    question = db.scalar(
        select(Message.content)
        .where(Message.conversation_id == msg.conversation_id, Message.role == "user", Message.created_at <= msg.created_at)
        .order_by(Message.created_at.desc())
        .limit(1)
    ) or ""
    verdict = evaluate(question=question, answer=msg.content, blocks=msg.blocks)
    run = db.get(AgentRun, msg.run_id) if msg.run_id else None
    tools = []
    if run is not None and run.organization_id == ctx.organization_id:
        for t in db.scalars(select(ToolExecution).where(ToolExecution.run_id == run.id).order_by(ToolExecution.sequence)):
            tools.append(
                TrustTool(
                    name=t.tool_name, status=t.status, summary=t.summary, error=t.error_message,
                    duration_ms=t.duration_ms, arguments=safe_arguments(t.arguments),
                )
            )
    sources = next((b.get("sources", []) for b in (msg.blocks or []) if b.get("type") == "sources"), [])
    return TrustOut(
        level=verdict["level"], checks=verdict["checks"], tools=tools, sources=sources,
        model=run.model if run else None, trace_id=run.trace_id if run else None, duration_ms=run.duration_ms if run else None,
        prompt_tokens=run.prompt_tokens if run else None, completion_tokens=run.completion_tokens if run else None,
    )


@router.get("/conversations", response_model=list[ConversationOut])
def list_conversations(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> list[Conversation]:
    return list(
        db.scalars(
            select(Conversation)
            .where(Conversation.organization_id == ctx.organization_id, Conversation.user_id == ctx.user.id)
            .order_by(Conversation.updated_at.desc(), Conversation.id)
            .limit(50)
        )
    )


@router.get("/conversations/{conversation_id}", response_model=ConversationDetail)
def read_conversation(
    conversation_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> ConversationDetail:
    try:
        convo = get_conversation(db, ctx, conversation_id)
    except ConversationNotFound:
        raise _not_found() from None
    messages = db.scalars(
        select(Message).where(Message.conversation_id == convo.id).order_by(Message.created_at, Message.role.desc())
    ).all()
    return ConversationDetail(
        id=convo.id,
        title=convo.title,
        created_at=convo.created_at,
        updated_at=convo.updated_at,
        messages=[MessageOut.model_validate(m) for m in messages],
    )


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(
    conversation_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> Response:
    """Clears a conversation. The run records stay (without the link) so observability data survives."""
    try:
        convo = get_conversation(db, ctx, conversation_id)
    except ConversationNotFound:
        raise _not_found() from None
    # Keep the thumbs (they feed the quality numbers) but let go of the message; SQLite has no SET NULL either.
    ids = select(Message.id).where(Message.conversation_id == convo.id)
    for fb in db.scalars(select(AnswerFeedback).where(AnswerFeedback.message_id.in_(ids))):
        fb.message_id = None
    db.flush()
    db.execute(delete(Message).where(Message.conversation_id == convo.id))  # explicit: SQLite has no cascades
    for run in db.scalars(select(AgentRun).where(AgentRun.conversation_id == convo.id)):
        run.conversation_id = None
    db.delete(convo)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/runs/{run_id}", response_model=RunOut)
def read_run(run_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> RunOut:
    """One agent run with its tool timeline. You can see your own runs; managers and above can
    see everyone's in their organization."""
    run = db.scalar(select(AgentRun).where(AgentRun.id == run_id, AgentRun.organization_id == ctx.organization_id))
    if run is None or (run.user_id != ctx.user.id and not ctx.can("team.view_work")):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Run not found")
    tools = db.scalars(select(ToolExecution).where(ToolExecution.run_id == run.id).order_by(ToolExecution.sequence)).all()
    return RunOut(
        id=run.id,
        trace_id=run.trace_id,
        status=run.status,
        model=run.model,
        steps=run.steps,
        tool_call_count=run.tool_call_count,
        prompt_tokens=run.prompt_tokens,
        completion_tokens=run.completion_tokens,
        error_message=run.error_message,
        started_at=run.started_at,
        finished_at=run.finished_at,
        duration_ms=run.duration_ms,
        tools=[ToolExecutionOut.model_validate(t) for t in tools],
    )