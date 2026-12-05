"""Download a web page or file from an address a user typed, without letting them reach our own network.

The danger (SSRF, "server-side request forgery"): if the server fetches any address it is given, a user can
make it fetch http://169.254.169.254/ (cloud credentials), http://localhost:5432/ (our database) or an
internal admin page, and read the answer back. Defences, all of which must hold:

  * Only http/https, only ports 80 and 443, and no user:password@ in the address.
  * The host name is resolved by us, and EVERY resulting IP address must be public. One private address
    in the answer rejects the host.
  * We then connect to that exact IP (pinned). A second lookup could return a different answer
    ("DNS rebinding"), so the name is never resolved again for the connection.
  * Redirects are followed by hand, at most a few, and each hop goes through the same checks.
  * The environment's proxy settings are ignored, because a proxy would resolve the name again itself.
  * Download size is capped while streaming (also after decompression), and there is an overall time limit.

Messages in `UnsafeUrl` / `FetchError` are safe to show to the user.
"""

import ipaddress
import socket
import time
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import SplitResult, urljoin, urlsplit

import httpx

ALLOWED_PORTS = frozenset({80, 443})
MAX_URL_LENGTH = 2048
USER_AGENT = "NexoraBot/1.0 (+document import)"
_REDIRECTS = {301, 302, 303, 307, 308}


class UnsafeUrl(Exception):
    """The address is not allowed (bad shape, or points somewhere private)."""


class FetchError(Exception):
    """The address is fine but the download did not work."""


class TooLarge(FetchError):
    pass


@dataclass
class Fetched:
    data: bytes
    content_type: str  # lower-cased, without parameters, e.g. "text/html"
    final_url: str
    disposition_name: str | None


_NAT64 = ipaddress.ip_network("64:ff9b::/96")
_SIXTOFOUR = ipaddress.ip_network("2002::/16")


def is_public_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """True only for addresses that belong to the public internet."""
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:  # ::ffff:127.0.0.1 is really 127.0.0.1
            return is_public_ip(ip.ipv4_mapped)
        if ip in _NAT64:  # 64:ff9b::a00:1 reaches 10.0.0.1 through a NAT64 gateway
            return is_public_ip(ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF))
        if ip in _SIXTOFOUR:  # 2002:7f00:1:: embeds 127.0.0.1
            return is_public_ip(ipaddress.IPv4Address((int(ip) >> 80) & 0xFFFFFFFF))
    return ip.is_global and not (ip.is_multicast or ip.is_loopback or ip.is_link_local or ip.is_private or ip.is_reserved or ip.is_unspecified)


def validate_url(raw: str, allowed_ports: frozenset[int] = ALLOWED_PORTS) -> SplitResult:
    raw = (raw or "").strip()
    if not raw or len(raw) > MAX_URL_LENGTH or any(ord(c) < 33 or ord(c) == 127 for c in raw):
        raise UnsafeUrl("That is not a valid web address.")
    try:
        parts = urlsplit(raw)
        port = parts.port
    except ValueError:
        raise UnsafeUrl("That is not a valid web address.") from None
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise UnsafeUrl("Only http:// and https:// addresses can be added.")
    if parts.username is not None or parts.password is not None:
        raise UnsafeUrl("Addresses with a user name or password are not allowed.")
    if (port or (443 if parts.scheme == "https" else 80)) not in allowed_ports:
        raise UnsafeUrl("That address uses a port that is not allowed.")
    return parts


def resolve_public(host: str, port: int, resolver: Callable = socket.getaddrinfo, public_check: Callable = is_public_ip) -> list[str]:
    """Every IP the name points to, after checking that all of them are public."""
    try:
        ips = [ipaddress.ip_address(host)]  # an IP written out in the address
    except ValueError:
        try:
            infos = resolver(host, port, type=socket.SOCK_STREAM)
        except (socket.gaierror, UnicodeError, OSError):
            raise FetchError("Could not find that website.") from None
        ips = []
        for info in infos:
            try:
                ip = ipaddress.ip_address(info[4][0].split("%")[0])
            except ValueError:
                continue
            if ip not in ips:
                ips.append(ip)
    if not ips:
        raise FetchError("Could not find that website.")
    if not all(public_check(ip) for ip in ips):
        raise UnsafeUrl("Only public web pages can be added.")
    return [str(ip) for ip in ips]


def _pinned_request(parts: SplitResult, ip: str) -> tuple[str, dict[str, str], dict]:
    port = parts.port
    host_for_header = parts.hostname if port is None else f"{parts.hostname}:{port}"
    literal = f"[{ip}]" if ":" in ip else ip
    netloc = literal if port is None else f"{literal}:{port}"
    url = parts._replace(netloc=netloc, fragment="").geturl()
    extensions = {"sni_hostname": parts.hostname} if parts.scheme == "https" else {}
    return url, {"Host": host_for_header, "User-Agent": USER_AGENT, "Accept": "text/html,application/pdf,text/plain,*/*;q=0.5", "Accept-Encoding": "gzip"}, extensions


def fetch(
    url: str,
    *,
    max_bytes: int,
    timeout: float = 15,
    total_timeout: float = 30,
    max_redirects: int = 3,
    resolver: Callable = socket.getaddrinfo,
    public_check: Callable = is_public_ip,
    allowed_ports: frozenset[int] = ALLOWED_PORTS,
    transport: httpx.BaseTransport | None = None,
) -> Fetched:
    deadline = time.monotonic() + total_timeout
    current = url
    for hop in range(max_redirects + 1):
        parts = validate_url(current, allowed_ports)
        port = parts.port or (443 if parts.scheme == "https" else 80)
        ips = resolve_public(parts.hostname, port, resolver, public_check)
        response_info = _get_once(parts, ips, max_bytes, timeout, deadline, transport)
        if isinstance(response_info, str):  # a redirect target
            if hop == max_redirects:
                raise FetchError("That address redirects too many times.")
            current = urljoin(parts.geturl(), response_info)
            continue
        data, content_type, disposition = response_info
        return Fetched(data, content_type, parts.geturl(), disposition)
    raise FetchError("That address redirects too many times.")  # pragma: no cover


def _get_once(parts: SplitResult, ips: list[str], max_bytes: int, timeout: float, deadline: float, transport) -> str | tuple[bytes, str, str | None]:
    last_error: Exception | None = None
    for ip in ips[:3]:  # a few tries if the first address does not answer
        if time.monotonic() > deadline:
            raise FetchError("The website took too long to answer.")
        url, headers, extensions = _pinned_request(parts, ip)
        try:
            with httpx.Client(transport=transport or httpx.HTTPTransport(retries=0), timeout=timeout, follow_redirects=False, trust_env=False) as client:
                with client.stream("GET", url, headers=headers, extensions=extensions) as r:
                    if r.status_code in _REDIRECTS:
                        location = r.headers.get("location")
                        if not location:
                            raise FetchError("The website sent a broken redirect.")
                        return location
                    if r.status_code != 200:
                        raise FetchError(f"The website answered with an error ({r.status_code}).")
                    length = r.headers.get("content-length", "")
                    if length.isdigit() and int(length) > max_bytes:
                        raise TooLarge("That file is too large.")
                    buf = bytearray()
                    for chunk in r.iter_bytes():  # decoded bytes, so a compressed "bomb" is capped too
                        buf += chunk
                        if len(buf) > max_bytes:
                            raise TooLarge("That file is too large.")
                        if time.monotonic() > deadline:
                            raise FetchError("The website took too long to answer.")
                    ctype = r.headers.get("content-type", "").split(";")[0].strip().lower()
                    return bytes(buf), ctype, _disposition_name(r.headers.get("content-disposition"))
        except (FetchError, UnsafeUrl):
            raise
        except httpx.TimeoutException:
            last_error = FetchError("The website took too long to answer.")
        except httpx.HTTPError:
            last_error = FetchError("Could not download that page.")
    raise last_error or FetchError("Could not download that page.")


def _disposition_name(header: str | None) -> str | None:
    if not header:
        return None
    for piece in header.split(";"):
        key, _, value = piece.strip().partition("=")
        if key.lower() == "filename" and value:
            return value.strip().strip('"')
    return None