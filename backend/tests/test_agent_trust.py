from app.agent.trust import evaluate, numbers_in, safe_arguments, significant
from tests.conftest import signup
from tests.test_agent import chat, say, tool_call, use
from tests.test_analytics import record_sale

BLOCKS_OK = [
    {"type": "activity", "tools": [{"name": "get_sales_summary", "status": "ok", "summary": "Revenue 123,456 over 3 months", "error": None, "duration_ms": 4}]},
    {"type": "sales_summary", "data": {"total_revenue": 123456, "count": 12}},
]


def level(answer, blocks, question="how are sales?"):
    return evaluate(question=question, answer=answer, blocks=blocks)


def test_number_parsing_ignores_small_numbers_years_and_the_persons_own_numbers():
    assert numbers_in("Revenue was 1,23,456.50 and 12%") >= {12.0}
    assert significant("We had 3 steps in 2026 and 4,500 sales, up 250", "is 250 right?") == [4500.0]


def test_all_figures_found_in_the_data_is_high_confidence():
    r = level("Revenue was 123,456 from 12 sales.", BLOCKS_OK)
    assert r["level"] == "high"
    assert {c["key"]: c["status"] for c in r["checks"]} == {"data": "ok", "numbers": "ok", "errors": "ok"}


def test_invented_figure_is_flagged():
    r = level("Revenue was 123,456 and growth was 87,321.", BLOCKS_OK)
    assert r["level"] == "medium"
    numbers = next(c for c in r["checks"] if c["key"] == "numbers")
    assert numbers["status"] == "warn" and "87,321" in numbers["text"]


def test_rounded_figures_still_match():
    assert level("Revenue was about 123,457.", BLOCKS_OK)["level"] == "high"


def test_figures_with_no_lookup_are_unverified():
    r = level("Your revenue was 450,000 last month.", [])
    assert r["level"] == "low" or r["level"] == "medium"
    assert r["checks"][0]["status"] == "warn"


def test_small_talk_needs_no_data():
    r = level("Hello! How can I help you today?", [])
    assert r["level"] == "none" and r["checks"][0]["status"] == "info"


def test_tool_errors_lower_confidence():
    blocks = [{"type": "activity", "tools": [
        {"name": "search_leads", "status": "ok", "summary": "5 leads", "error": None, "duration_ms": 1},
        {"name": "get_sales_summary", "status": "error", "summary": None, "error": "boom", "duration_ms": 1},
    ]}]
    r = level("Found leads.", blocks)
    assert next(c for c in r["checks"] if c["key"] == "errors")["status"] == "warn"
    assert r["level"] == "medium"


def test_document_answers_report_citations():
    blocks = [
        {"type": "activity", "tools": [{"name": "search_documents", "status": "ok", "summary": "2 passages", "error": None, "duration_ms": 1}]},
        {"type": "sources", "sources": [{"number": 1, "cited": True}, {"number": 2, "cited": False}]},
    ]
    assert next(c for c in level("Refunds take 14 days [1].", blocks)["checks"] if c["key"] == "sources")["status"] == "ok"
    blocks[1]["sources"][0]["cited"] = False
    assert next(c for c in level("Refunds are quick.", blocks)["checks"] if c["key"] == "sources")["status"] == "warn"


def test_write_tools_are_reported_as_prepared_not_done():
    blocks = [{"type": "activity", "tools": [{"name": "draft_email", "status": "ok", "summary": "x", "error": None, "duration_ms": 1}]}]
    action = next(c for c in level("Draft ready.", blocks)["checks"] if c["key"] == "actions")
    assert action["status"] == "info" and "approve" in action["text"]


def test_safe_arguments_hide_contact_details():
    assert safe_arguments({"city": "Delhi", "email": "a@b.com", "phone": "1", "limit": 5, "x": None}) == {"city": "Delhi", "limit": 5}
    assert safe_arguments("not a dict") == {}


# ------------------------------------------------------------------ the endpoint
def trust(client, h, mid):
    return client.get(f"/api/v1/agent/messages/{mid}/trust", headers=h)


def test_endpoint_explains_a_real_answer(client):
    h = signup(client)
    record_sale(client, h, amount=123456)
    use(tool_call(("get_sales_summary", {"months": 3})), say("Revenue was 123,456 in total."))
    mid = chat(client, h, "how is revenue?").json()["assistant_message"]["id"]
    body = trust(client, h, mid).json()
    assert body["level"] == "high"
    assert [t["name"] for t in body["tools"]] == ["get_sales_summary"] and body["tools"][0]["arguments"] == {"months": 3}
    assert body["trace_id"] and body["model"]


def test_endpoint_flags_an_invented_number_end_to_end(client):
    h = signup(client)
    record_sale(client, h, amount=1000)
    use(tool_call(("get_sales_summary", {"months": 3})), say("Revenue was 999,999 in total."))
    mid = chat(client, h, "how is revenue?").json()["assistant_message"]["id"]
    body = trust(client, h, mid).json()
    assert body["level"] == "medium"
    assert any(c["key"] == "numbers" and c["status"] == "warn" for c in body["checks"])


def test_endpoint_is_private_and_rejects_user_messages(client):
    h = signup(client)
    use(say("Hi."))
    out = chat(client, h, "hello").json()
    other = signup(client, email="b@other.com", org="Other")
    assert trust(client, other, out["assistant_message"]["id"]).status_code == 404
    assert trust(client, h, out["user_message"]["id"]).status_code == 404
    assert client.get(f"/api/v1/agent/messages/{out['assistant_message']['id']}/trust").status_code in (401, 403)