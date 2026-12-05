"""The web-address fetcher is the one place the server reaches out on a user's behalf, so every defence
against server-side request forgery (SSRF) has its own test."""

import gzip
import http.server
import ipaddress
import threading

import httpx
import pytest

from app.services import safe_fetch
from app.services.safe_fetch import FetchError, TooLarge, UnsafeUrl, fetch, is_public_ip, resolve_public, validate_url

PUBLIC = "93.184.216.34"
MB = 1024 * 1024


def resolver_for(mapping: dict[str, list[str]], calls: list | None = None):
    def resolve(host, port, type=None):
        if calls is not None:
            calls.append(host)
        if host not in mapping:
            import socket

            raise socket.gaierror("no such host")
        return [(2, 1, 6, "", (ip, port)) for ip in mapping[host]]

    return resolve


def page(body=b"<html>hi</html>", ctype="text/html", headers=None, status=200):
    return httpx.Response(status, content=body, headers={"content-type": ctype, **(headers or {})})


def transport(handler):
    return httpx.MockTransport(handler)


# ----------------------------------------------------------------- the shape of the address
@pytest.mark.parametrize(
    "url",
    [
        "",
        "   ",
        "ftp://example.com/file.pdf",
        "file:///etc/passwd",
        "gopher://example.com",
        "javascript:alert(1)",
        "//example.com/x",
        "example.com/no-scheme",
        "http://user:pass@example.com/",
        "http://user@example.com/",
        "http://example.com:8080/",
        "http://example.com:22/",
        "https://example.com:5432/",
        "http://example.com:99999/",
        "http://exa mple.com/",
        "http://example.com/\nHost: evil",
        "https://" + "a" * 3000 + ".com",
        "http://",
    ],
)
def test_bad_addresses_are_rejected(url):
    with pytest.raises(UnsafeUrl):
        validate_url(url)


@pytest.mark.parametrize("url", ["http://example.com", "https://example.com/a/b.pdf?x=1#top", "http://example.com:80/", "https://example.com:443/x", "https://sub.example.co.in/p"])
def test_good_addresses_pass(url):
    assert validate_url(url).hostname


# ----------------------------------------------------------------- which IP addresses count as public
@pytest.mark.parametrize(
    "ip",
    ["127.0.0.1", "127.1.2.3", "10.0.0.1", "172.16.5.5", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "192.0.2.1",
     "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:169.254.169.254", "64:ff9b::a00:1", "64:ff9b::7f00:1", "2002:7f00:1::", "2002:a9fe:a9fe::"],
)
def test_private_addresses_are_not_public(ip):
    assert not is_public_ip(ipaddress.ip_address(ip))


@pytest.mark.parametrize("ip", ["8.8.8.8", "93.184.216.34", "1.1.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])
def test_public_addresses_are_public(ip):
    assert is_public_ip(ipaddress.ip_address(ip))


@pytest.mark.parametrize("host", ["127.0.0.1", "10.1.2.3", "169.254.169.254", "::1", "::ffff:127.0.0.1"])
def test_ip_written_in_the_address_is_checked(host):
    with pytest.raises(UnsafeUrl):
        resolve_public(host, 80, resolver=resolver_for({}))


@pytest.mark.parametrize("ip", ["127.0.0.1", "10.0.0.5", "169.254.169.254", "::1"])
def test_a_name_that_points_inside_is_blocked(ip):
    with pytest.raises(UnsafeUrl):
        resolve_public("internal.example.com", 80, resolver=resolver_for({"internal.example.com": [ip]}))


def test_one_private_answer_rejects_the_whole_host():
    with pytest.raises(UnsafeUrl):
        resolve_public("tricky.example.com", 80, resolver=resolver_for({"tricky.example.com": [PUBLIC, "10.0.0.5"]}))


def test_unknown_host_is_a_fetch_error_not_a_crash():
    with pytest.raises(FetchError, match="Could not find"):
        resolve_public("nope.invalid", 80, resolver=resolver_for({}))


@pytest.mark.parametrize("url", ["http://localhost/", "http://127.1/", "http://0x7f.1/", "http://2130706433/", "http://017700000001/", "http://[::1]/", "http://0/", "http://localhost.localdomain/"])
def test_sneaky_spellings_of_localhost_are_blocked_with_the_real_resolver(url):
    """No fake resolver here: the operating system's own lookup decides, as in production."""
    with pytest.raises((UnsafeUrl, FetchError)):
        fetch(url, max_bytes=MB, transport=transport(lambda r: pytest.fail("must not connect")))


# ----------------------------------------------------------------- downloading
def test_downloads_and_connects_to_the_pinned_ip():
    seen = []

    def handler(request):
        seen.append(request)
        return page(b"<html>Hello</html>")

    out = fetch("https://docs.example.com/policy?x=1", max_bytes=MB, resolver=resolver_for({"docs.example.com": [PUBLIC]}), transport=transport(handler))
    assert out.data == b"<html>Hello</html>" and out.content_type == "text/html"
    req = seen[0]
    assert req.url.host == PUBLIC  # we connect to the IP we checked
    assert req.headers["host"] == "docs.example.com"  # the site still sees its own name
    assert req.extensions["sni_hostname"] == "docs.example.com"  # and the certificate is checked against that name
    assert req.url.path == "/policy" and req.url.query == b"x=1"


def test_the_name_is_looked_up_once_so_dns_cannot_change_its_answer():
    calls = []
    fetch("http://a.example.com/", max_bytes=MB, resolver=resolver_for({"a.example.com": [PUBLIC]}, calls), transport=transport(lambda r: page()))
    assert calls == ["a.example.com"]


def test_ipv6_is_pinned_in_brackets():
    seen = []
    fetch("http://v6.example.com/", max_bytes=MB, resolver=resolver_for({"v6.example.com": ["2606:4700:4700::1111"]}), transport=transport(lambda r: (seen.append(r), page())[1]))
    assert seen[0].url.host == "2606:4700:4700::1111"


def test_http_does_not_send_sni():
    seen = []
    fetch("http://a.example.com/", max_bytes=MB, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(lambda r: (seen.append(r), page())[1]))
    assert "sni_hostname" not in seen[0].extensions


def test_proxy_settings_in_the_environment_are_ignored(monkeypatch):
    """A proxy would look the name up again on its own, undoing the pinning."""
    kwargs = {}
    real = httpx.Client

    def spy(*a, **k):
        kwargs.update(k)
        return real(*a, **k)

    monkeypatch.setattr(httpx, "Client", spy)
    fetch("http://a.example.com/", max_bytes=MB, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(lambda r: page()))
    assert kwargs["trust_env"] is False and kwargs["follow_redirects"] is False


def test_follows_redirects_and_checks_every_hop():
    hops = []

    def handler(request):
        hops.append((request.headers["host"], request.url.path))
        if request.url.path == "/old":
            return httpx.Response(301, headers={"location": "/new"})  # relative
        if request.url.path == "/new":
            return httpx.Response(302, headers={"location": "https://cdn.example.com/final.pdf"})  # other host
        return page(b"%PDF-1.4", "application/pdf")

    res = resolver_for({"a.example.com": [PUBLIC], "cdn.example.com": ["93.184.216.35"]})
    out = fetch("http://a.example.com/old", max_bytes=MB, resolver=res, transport=transport(handler))
    assert out.data == b"%PDF-1.4" and out.final_url == "https://cdn.example.com/final.pdf"
    assert hops == [("a.example.com", "/old"), ("a.example.com", "/new"), ("cdn.example.com", "/final.pdf")]


@pytest.mark.parametrize("target", ["http://127.0.0.1/admin", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://internal.example.com/", "http://10.0.0.5:80/", "ftp://example.com/x", "http://example.com:6379/", "file:///etc/passwd"])
def test_a_redirect_into_the_private_network_is_blocked(target):
    """The classic bypass: a public page that redirects to an internal address."""
    reached = []

    def handler(request):
        reached.append(request.url.host)
        return httpx.Response(302, headers={"location": target})

    res = resolver_for({"evil.example.com": [PUBLIC], "internal.example.com": ["10.0.0.9"]})
    with pytest.raises(UnsafeUrl):
        fetch("http://evil.example.com/", max_bytes=MB, resolver=res, transport=transport(handler))
    assert reached == [PUBLIC]  # the internal address was never contacted


def test_redirect_loops_stop():
    with pytest.raises(FetchError, match="redirects too many"):
        fetch("http://a.example.com/", max_bytes=MB, max_redirects=3, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(lambda r: httpx.Response(302, headers={"location": "/again"})))


def test_redirect_without_a_target_is_an_error():
    with pytest.raises(FetchError, match="broken redirect"):
        fetch("http://a.example.com/", max_bytes=MB, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(lambda r: httpx.Response(302)))


@pytest.mark.parametrize("status", [403, 404, 500])
def test_error_pages_are_reported(status):
    with pytest.raises(FetchError, match=str(status)):
        fetch("http://a.example.com/", max_bytes=MB, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(lambda r: page(b"nope", status=status)))


def test_declared_size_over_the_limit_is_refused_before_reading():
    with pytest.raises(TooLarge):
        fetch("http://a.example.com/", max_bytes=1000, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(lambda r: page(b"x", headers={"content-length": "5000"})))


def test_size_is_capped_even_when_the_server_does_not_say():
    with pytest.raises(TooLarge):
        fetch("http://a.example.com/", max_bytes=1000, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(lambda r: page(b"x" * 5000)))


def test_a_compressed_bomb_is_capped_after_decompression():
    bomb = gzip.compress(b"\x00" * (50 * MB))  # tiny on the wire, huge when unpacked
    assert len(bomb) < 100_000
    with pytest.raises(TooLarge):
        fetch("http://a.example.com/", max_bytes=MB, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(lambda r: page(bomb, "text/plain", headers={"content-encoding": "gzip"})))


def test_overall_time_limit():
    with pytest.raises(FetchError, match="too long"):
        fetch("http://a.example.com/", max_bytes=MB, total_timeout=-1, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(lambda r: page()))


def test_network_failures_become_friendly_errors():
    def boom(request):
        raise httpx.ConnectError("connection refused to 10.1.2.3 secret detail")

    with pytest.raises(FetchError) as e:
        fetch("http://a.example.com/", max_bytes=MB, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(boom))
    assert "secret" not in str(e.value) and "10.1.2" not in str(e.value)


def test_timeouts_say_so():
    def slow(request):
        raise httpx.ReadTimeout("slow")

    with pytest.raises(FetchError, match="too long"):
        fetch("http://a.example.com/", max_bytes=MB, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(slow))


def test_tries_the_next_address_when_the_first_does_not_answer():
    tried = []

    def handler(request):
        tried.append(request.url.host)
        if request.url.host == PUBLIC:
            raise httpx.ConnectError("down")
        return page()

    fetch("http://a.example.com/", max_bytes=MB, resolver=resolver_for({"a.example.com": [PUBLIC, "93.184.216.35"]}), transport=transport(handler))
    assert tried == [PUBLIC, "93.184.216.35"]


def test_content_disposition_name_is_returned():
    out = fetch("http://a.example.com/dl", max_bytes=MB, resolver=resolver_for({"a.example.com": [PUBLIC]}), transport=transport(lambda r: page(b"x", "application/pdf; charset=binary", headers={"content-disposition": 'attachment; filename="Handbook 2026.pdf"'})))
    assert out.disposition_name == "Handbook 2026.pdf" and out.content_type == "application/pdf"


# ----------------------------------------------------------------- a real connection, on this machine
@pytest.fixture
def local_server():
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/jump":
                self.send_response(302)
                self.send_header("Location", "/policy.txt")
                self.end_headers()
                return
            body = b"Refunds are accepted within thirty days."
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server.server_address[1]
    server.shutdown()


def test_real_socket_download_and_redirect(local_server):
    port = local_server
    out = fetch(
        f"http://files.example.com:{port}/jump",
        max_bytes=MB,
        resolver=resolver_for({"files.example.com": ["127.0.0.1"]}),
        public_check=lambda ip: True,  # for this test only, pretend loopback is public
        allowed_ports=frozenset({port}),
    )
    assert out.data == b"Refunds are accepted within thirty days." and out.content_type == "text/plain"


def test_the_same_real_server_is_refused_with_the_default_rules(local_server):
    """Same server, normal rules: loopback is not public and the port is not allowed, so nothing is contacted."""
    with pytest.raises(UnsafeUrl):
        fetch(f"http://127.0.0.1:{local_server}/policy.txt", max_bytes=MB)
    with pytest.raises(UnsafeUrl):
        fetch(f"http://localhost:{local_server}/policy.txt", max_bytes=MB)
    with pytest.raises(UnsafeUrl):
        fetch(f"http://files.example.com:{local_server}/x", max_bytes=MB, resolver=resolver_for({"files.example.com": ["127.0.0.1"]}))