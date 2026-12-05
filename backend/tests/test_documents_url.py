"""Adding a document from a web address, through the API. The download itself is replaced by a stand-in,
so these tests never touch the network; the fetcher's own defences are tested in test_safe_fetch.py."""

import uuid

import pytest
from sqlalchemy import select

from app.api.v1.documents import get_fetcher
from app.db.models import ActivityLog, Document
from app.services import safe_fetch
from app.services.safe_fetch import Fetched
from tests.conftest import login, signup
from tests.helpers import make_pdf

URL = "/api/v1/documents/from-url"
REFUND = "Our refund policy allows returns within thirty days of delivery with the original receipt. " * 3


def html(title="Refund Policy", body=REFUND):
    return f"<html><head><title>{title}</title><script>track()</script></head><body><nav>Home About</nav><h1>{title}</h1><p>{body}</p><footer>Copyright</footer></body></html>".encode()


@pytest.fixture
def fetcher(client):
    state = {"calls": [], "result": Fetched(html(), "text/html", "https://example.com/policy", None), "raise": None}

    def fake(url, **kw):
        state["calls"].append((url, kw))
        if state["raise"]:
            raise state["raise"]
        return state["result"]

    client.app.dependency_overrides[get_fetcher] = lambda: fake
    return state


def add(client, h, url="https://example.com/policy"):
    return client.post(URL, headers=h, json={"url": url})


def hire(client, owner, email, role):
    r = client.post("/api/v1/team", headers=owner, json={"email": email, "full_name": "X Y", "password": "supersecret1", "role": role})
    assert r.status_code == 201, r.text
    return login(client, email, "supersecret1")


def test_a_web_page_becomes_a_searchable_document(client, fetcher):
    h = signup(client)
    r = add(client, h)
    assert r.status_code == 202, r.text
    doc = client.get(f"/api/v1/documents/{r.json()['id']}", headers=h).json()
    assert doc["status"] == "ready" and doc["chunk_count"] >= 1
    assert doc["filename"] == "Refund Policy.txt" and doc["file_type"] == "txt"  # named after the page title
    assert doc["source_url"] == "https://example.com/policy"
    hits = client.post("/api/v1/documents/search", headers=h, json={"query": "refund within thirty days"}).json()["hits"]
    assert hits and "thirty days" in hits[0]["content"]


def test_page_furniture_and_scripts_are_not_indexed(client, fetcher):
    h = signup(client)
    fetcher["result"] = Fetched(html(body=REFUND + " Contact support for help."), "text/html", "https://example.com/p", None)
    doc_id = uuid.UUID(add(client, h).json()["id"])
    with client.session_factory() as db:
        from app.db.models import DocumentChunk

        text = " ".join(c.content for c in db.scalars(select(DocumentChunk).where(DocumentChunk.document_id == doc_id)))
    assert "thirty days" in text
    assert "track()" not in text and "Copyright" not in text and "Home About" not in text


def test_a_pdf_link(client, fetcher):
    h = signup(client)
    fetcher["result"] = Fetched(make_pdf([REFUND]), "application/pdf", "https://example.com/files/handbook", None)
    doc = client.get(f"/api/v1/documents/{add(client, h).json()['id']}", headers=h).json()
    assert doc["file_type"] == "pdf" and doc["filename"] == "handbook.pdf" and doc["page_count"] == 1 and doc["status"] == "ready"


def test_type_is_worked_out_from_the_file_name_when_the_server_is_vague(client, fetcher):
    h = signup(client)
    fetcher["result"] = Fetched(make_pdf([REFUND]), "application/octet-stream", "https://example.com/a/policy.pdf", None)
    assert add(client, h).json()["file_type"] == "pdf"


def test_type_is_worked_out_from_the_content_as_a_last_resort(client, fetcher):
    h = signup(client)
    fetcher["result"] = Fetched(make_pdf([REFUND]), "", "https://example.com/download?id=7", None)
    assert add(client, h).json()["file_type"] == "pdf"


def test_filename_from_the_download_header(client, fetcher):
    h = signup(client)
    fetcher["result"] = Fetched(make_pdf([REFUND]), "application/pdf", "https://example.com/dl", "../../Handbook 2026.pdf")
    assert add(client, h).json()["filename"] == "Handbook 2026.pdf"  # no folders, whatever the server says


def test_unsupported_content_is_refused(client, fetcher):
    h = signup(client)
    fetcher["result"] = Fetched(b"\x89PNG\r\n\x1a\n", "image/png", "https://example.com/logo.png", None)
    r = add(client, h)
    assert r.status_code == 400 and "web page, PDF, DOCX or text" in r.json()["detail"]


def test_a_page_with_no_text_explains_why(client, fetcher):
    h = signup(client)
    fetcher["result"] = Fetched(b"<html><body><div id=app></div><script>render()</script></body></html>", "text/html", "https://example.com/spa", None)
    r = add(client, h)
    assert r.status_code == 400 and "JavaScript" in r.json()["detail"]


def test_a_pdf_that_is_not_really_a_pdf_is_refused(client, fetcher):
    h = signup(client)
    fetcher["result"] = Fetched(b"<html>actually html</html>", "application/pdf", "https://example.com/x.pdf", None)
    assert add(client, h).status_code == 400


@pytest.mark.parametrize("error,code,text", [
    (safe_fetch.UnsafeUrl("Only public web pages can be added."), 400, "public web pages"),
    (safe_fetch.FetchError("The website answered with an error (404)."), 400, "404"),
    (safe_fetch.TooLarge("That file is too large."), 413, "too large"),
])
def test_fetch_problems_become_clear_errors(client, fetcher, error, code, text):
    h = signup(client)
    fetcher["raise"] = error
    r = add(client, h)
    assert r.status_code == code and text in r.json()["detail"]
    with client.session_factory() as db:
        assert db.scalars(select(Document)).first() is None  # nothing half-created


@pytest.mark.parametrize("url", ["ftp://example.com/a.pdf", "file:///etc/passwd", "http://user:pw@example.com/", "http://example.com:8080/", "not a url at all", "javascript:alert(1)"])
def test_bad_addresses_never_reach_the_downloader(client, fetcher, url):
    h = signup(client)
    r = add(client, h, url)
    assert r.status_code in (400, 422)
    assert fetcher["calls"] == []


def test_the_real_downloader_blocks_internal_addresses_end_to_end(client):
    """No stand-in this time: the real fetcher runs, so an internal address is refused before any connection."""
    h = signup(client)
    for url in ["http://169.254.169.254/latest/meta-data/", "http://127.0.0.1/", "http://localhost/admin", "http://[::1]/", "http://0x7f.1/"]:
        r = client.post(URL, headers=h, json={"url": url})
        assert r.status_code == 400, (url, r.text)


def test_only_managers_can_add_by_address(client, fetcher):
    owner = signup(client)
    emp = hire(client, owner, "emp@acme.com", "employee")
    mgr = hire(client, owner, "mgr@acme.com", "manager")
    assert add(client, emp).status_code == 403
    assert fetcher["calls"] == []
    assert add(client, mgr).status_code == 202
    assert client.post(URL, json={"url": "https://example.com/x"}).status_code == 401


def test_address_is_stored_without_its_query_string(client, fetcher):
    """A query string can carry a login token, so it is neither stored nor shown."""
    h = signup(client)
    doc = add(client, h, "https://example.com/policy?token=SECRET123&x=1#part").json()
    assert doc["source_url"] == "https://example.com/policy" and "SECRET" not in str(doc)
    with client.session_factory() as db:
        details = str([a.details for a in db.scalars(select(ActivityLog))])
    assert "SECRET123" not in details and "example.com" in details


def test_limits_passed_to_the_downloader(client, fetcher):
    h = signup(client)
    add(client, h)
    _, kw = fetcher["calls"][0]
    assert kw["max_bytes"] == 5 * 1024 * 1024 and kw["max_redirects"] == 3 and kw["timeout"] == 15


def test_document_limit_applies(client, fetcher, monkeypatch):
    from app.api.v1 import documents as mod

    h = signup(client)
    s = mod.get_settings().model_copy(update={"max_documents_per_org": 1})
    monkeypatch.setattr(mod, "get_settings", lambda: s)
    assert add(client, h).status_code == 202
    assert add(client, h).status_code == 409


def test_documents_stay_inside_their_organization(client, fetcher):
    a = signup(client)
    doc_id = add(client, a).json()["id"]
    b = signup(client, email="b@other.com", org="Other")
    assert client.get(f"/api/v1/documents/{doc_id}", headers=b).status_code == 404
    assert client.get("/api/v1/documents", headers=b).json() == []


def test_normal_uploads_still_record_no_source(client):
    h = signup(client)
    r = client.post("/api/v1/documents/upload", headers=h, files={"file": ("a.txt", REFUND.encode(), "text/plain")})
    assert r.status_code == 202 and r.json()["source_url"] is None and r.json()["ocr_pages"] == 0