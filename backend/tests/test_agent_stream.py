import json

import httpx
import pytest

from app.agent import service as agent_service
from app.agent.nodes import RunCancelled
from app.db.models import AgentRun, Message
from app.main import app
from app.services.llm import ChatResult, GroqClient, LLMError, get_chat_llm
from tests.conftest import signup
from tests.test_agent import ScriptedChat, rows, say, tool_call

STREAM = "/api/v1/agent/chat/stream"


class StreamingChat(ScriptedChat):
    """A scripted model that also streams: the answer comes out in small pieces."""

    def chat_stream(self, messages, tools, *, max_tokens, on_token):
        result = self.chat(messages, tools, max_tokens=max_tokens)
        for i in range(0, len(result.content), 4):
            on_token(result.content[i : i + 4])
        return result


def use(fake):
    app.dependency_overrides[get_chat_llm] = lambda: fake
    return fake


def events(res) -> list[dict]:
    assert res.status_code == 200, res.text
    out = []
    for block in res.text.split("\n\n"):
        for line in block.splitlines():
            if line.startswith("data:"):
                out.append(json.loads(line[5:]))
    return out


def test_model_that_cannot_stream_still_sends_the_answer_whole(client):
    use(ScriptedChat(tool_call(("get_workflow_status", {})), say("All quiet.")))
    h = signup(client)
    evs = events(client.post(STREAM, headers=h, json={"message": "status?"}))
    kinds = [e["type"] for e in evs]
    assert kinds[0] == "start" and kinds[-1] == "done"
    assert "tool_start" in kinds and "tool_end" in kinds
    assert [e["text"] for e in evs if e["type"] == "token"] == ["All quiet."]
    done = evs[-1]
    assert done["assistant_message"]["content"] == "All quiet."
    assert rows(client, Message)  # saved like a normal chat


def test_streaming_model_sends_pieces_that_add_up_to_the_answer(client):
    use(StreamingChat(say("Hello from Nexora, how can I help?")))
    h = signup(client)
    evs = events(client.post(STREAM, headers=h, json={"message": "hi"}))
    pieces = [e["text"] for e in evs if e["type"] == "token"]
    assert len(pieces) > 1
    assert "".join(pieces) == "Hello from Nexora, how can I help?"
    assert evs[-1]["type"] == "done"
    assert evs[0]["trace_id"] == evs[-1]["trace_id"]


def test_text_before_a_tool_call_is_reset(client):
    first = ChatResult(content="Let me look.", tool_calls=tool_call(("get_workflow_status", {})).tool_calls)
    use(StreamingChat(first, say("Nothing running.")))
    h = signup(client)
    kinds = [e["type"] for e in events(client.post(STREAM, headers=h, json={"message": "go"}))]
    assert "reset" in kinds
    assert kinds.index("reset") < kinds.index("tool_start")


def test_model_failure_becomes_an_error_event(client):
    use(ScriptedChat(LLMError("The AI service is busy.")))
    h = signup(client)
    evs = events(client.post(STREAM, headers=h, json={"message": "hi"}))
    assert evs[-1] == {"type": "error", "status": 503, "message": "The AI service is busy."}


def test_other_organizations_conversation_is_404(client):
    use(ScriptedChat(say("Hi.")))
    a = signup(client)
    cid = client.post("/api/v1/agent/chat", headers=a, json={"message": "hi"}).json()["conversation"]["id"]
    b = signup(client, email="b@other.com", org="Other")
    res = client.post(STREAM, headers=b, json={"message": "hi", "conversation_id": cid})
    assert res.status_code == 404


def test_stream_requires_login(client):
    assert client.post(STREAM, json={"message": "hi"}).status_code in (401, 403)


def test_cancelled_run_is_recorded_and_saves_no_messages(client):
    from sqlalchemy import select

    from app.api.deps import AuthContext
    from app.db.models import OrganizationMember, Profile
    from app.services.embeddings import get_embedder

    signup(client)
    fake = ScriptedChat(say("never read"))
    with client.session_factory() as db:
        user = db.scalars(select(Profile)).first()
        member = db.scalars(select(OrganizationMember).where(OrganizationMember.profile_id == user.id)).first()
        ctx = AuthContext(user=user, organization_id=member.organization_id, role=member.role)
        with pytest.raises(RunCancelled):
            agent_service.run_chat(db, ctx, fake, get_embedder(), "hi", None, emit=lambda e: None, cancelled=lambda: True)
        run = db.scalars(select(AgentRun)).one()
        assert run.status != "running" and "Stopped" in (run.error_message or "")
        assert not list(db.scalars(select(Message)))
    assert fake.calls == []  # the model was never even asked


# ------------------------------------------------------------------ the Groq client's streaming mode
def sse(*chunks) -> bytes:
    return ("".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n").encode()


def groq(handler):
    return GroqClient("gsk_test_key", "m", "https://api.example.test/v1", 5, transport=httpx.MockTransport(handler))


def test_groq_stream_collects_text_and_usage():
    seen = {}

    def handler(req):
        seen.update(json.loads(req.content))
        return httpx.Response(200, content=sse(
            {"choices": [{"delta": {"content": "Hel"}}]},
            {"choices": [{"delta": {"content": "lo"}}]},
            {"choices": [], "usage": {"prompt_tokens": 7, "completion_tokens": 2}},
        ))

    got = []
    res = groq(handler).chat_stream([{"role": "user", "content": "x"}], None, max_tokens=50, on_token=got.append)
    assert got == ["Hel", "lo"] and res.content == "Hello"
    assert (res.prompt_tokens, res.completion_tokens) == (7, 2)
    assert seen["stream"] is True


def test_groq_stream_reassembles_tool_calls():
    def handler(req):
        return httpx.Response(200, content=sse(
            {"choices": [{"delta": {"tool_calls": [{"index": 0, "id": "c1", "function": {"name": "search_leads", "arguments": '{"ci'}}]}}]},
            {"choices": [{"delta": {"tool_calls": [{"index": 0, "function": {"arguments": 'ty":"Delhi"}'}}]}}]},
        ))

    res = groq(handler).chat_stream([], [], max_tokens=50, on_token=lambda t: None)
    assert [(c.id, c.name, c.arguments) for c in res.tool_calls] == [("c1", "search_leads", '{"city":"Delhi"}')]


@pytest.mark.parametrize("status", [429, 401, 500])
def test_groq_stream_http_errors_become_llm_errors(status):
    with pytest.raises(LLMError):
        groq(lambda r: httpx.Response(status, json={"error": {"message": "x"}})).chat_stream([], None, max_tokens=5, on_token=print)


def test_groq_stream_empty_answer_is_an_error():
    with pytest.raises(LLMError):
        groq(lambda r: httpx.Response(200, content=sse())).chat_stream([], None, max_tokens=5, on_token=print)