"""One GET of an address a user gave, safe against server-side request forgery (maintainer decision D-163).

+++===+++ 2026-12-19 — Hasan Alizada — HAAL-269 (D-163). A calendar subscription makes the server fetch an address
typed by a user, so the server must never be turned into a door to its own network. Only https (and webcal://, read as
https) without a user name or password; the host is resolved once and every address it resolves to must be public (no
loopback, private, link-local — the cloud metadata address —, shared 100.64/10, multicast, reserved or unspecified
ones, also inside IPv4-mapped IPv6); the connection goes to a checked address with the original host name for TLS and
the Host header, so a second lookup cannot answer differently (DNS rebinding). At most 3 redirects, each checked the
same way, never from https down to http. The body is read in chunks up to a limit, and the whole fetch, redirects
included, has one deadline. The address itself holds the secret of the link: it is never logged or put in an error,
only its host is. Blocking: callers run it in a thread. `allow_private` (development and tests only) allows http and
any address.
"""

from __future__ import annotations

import http.client
import ipaddress
import socket
import ssl
import time
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import urljoin, urlsplit

MAX_URL = 2000
MAX_REDIRECTS = 3
CHUNK = 64 * 1024
REDIRECTS = frozenset({301, 302, 303, 307, 308})


class FetchError(Exception):
    """Why a fetch failed: `code` is one of scheme, credentials, url, address, unreachable, timeout, too_large,
    redirects, not_found, denied, http. `detail` never holds the address (at most its host or a status)."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code
        self.detail = detail


@dataclass(frozen=True)
class Fetched:
    status: int  # 200 or 304
    body: bytes  # b"" for 304
    etag: str | None
    last_modified: str | None


def normalise_url(url: str, *, allow_private: bool = False) -> str:
    """The address to fetch: webcal:// and webcals:// become https://; checks scheme, credentials, length and host."""
    text = url.strip()
    if not text or len(text) > MAX_URL:
        raise FetchError("url")
    lower = text.lower()
    for prefix in ("webcals://", "webcal://"):
        if lower.startswith(prefix):
            text = "https://" + text[len(prefix) :]
            break
    try:
        parts = urlsplit(text)
        port = parts.port
    except ValueError:
        raise FetchError("url") from None
    scheme = parts.scheme.lower()
    if scheme != "https" and not (allow_private and scheme == "http"):
        raise FetchError("scheme")
    if parts.username is not None or parts.password is not None:
        raise FetchError("credentials")
    if not parts.hostname or any(c.isspace() for c in text):
        raise FetchError("url")
    if port is not None and not 0 < port < 65536:
        raise FetchError("url")
    return text


def host_of(url: str) -> str:
    """The lower-cased host of an address, for display (no port, path or query)."""
    try:
        return (urlsplit(url.strip()).hostname or "").lower()
    except ValueError:
        return ""


def _default_resolve(host: str, port: int) -> list[str]:
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror, UnicodeError:
        raise FetchError("unreachable", host) from None
    found: list[str] = []
    for info in infos:
        address = str(info[4][0])
        if address not in found:
            found.append(address)
    return found


def _public(address: str) -> bool:
    try:
        ip: ipaddress.IPv4Address | ipaddress.IPv6Address = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return not (
        not ip.is_global
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_link_local
        or ip.is_loopback
        or ip.is_private
        or ip.is_unspecified
    )


class _PinnedHTTPConnection(http.client.HTTPConnection):
    def __init__(self, host: str, port: int, ip: str, timeout: float) -> None:
        super().__init__(host, port, timeout=timeout)
        self._ip = ip

    def connect(self) -> None:
        self.sock = socket.create_connection((self._ip, self.port), self.timeout)


class _PinnedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, host: str, port: int, ip: str, timeout: float, context: ssl.SSLContext) -> None:
        super().__init__(host, port, timeout=timeout, context=context)
        self._ip = ip
        self._tls = context

    def connect(self) -> None:
        sock = socket.create_connection((self._ip, self.port), self.timeout)
        try:
            self.sock = self._tls.wrap_socket(sock, server_hostname=self.host)
        except BaseException:
            sock.close()
            raise


def _remaining(deadline: float) -> float:
    left = deadline - time.monotonic()
    if left <= 0:
        raise FetchError("timeout")
    return left


def _connect(url: str, ips: list[str], deadline: float) -> _PinnedHTTPConnection | _PinnedHTTPSConnection:
    parts = urlsplit(url)
    host = parts.hostname or ""
    https = parts.scheme.lower() == "https"
    port = parts.port or (443 if https else 80)
    failure = FetchError("unreachable", host)
    for ip in ips:
        timeout = _remaining(deadline)
        conn: _PinnedHTTPConnection | _PinnedHTTPSConnection
        if https:
            conn = _PinnedHTTPSConnection(host, port, ip, timeout, ssl.create_default_context())
        else:
            conn = _PinnedHTTPConnection(host, port, ip, timeout)
        try:
            conn.connect()
        except TimeoutError:
            conn.close()
            failure = FetchError("timeout", host)
        except OSError:
            conn.close()
            failure = FetchError("unreachable", host)
        else:
            return conn
    raise failure


def _read(response: http.client.HTTPResponse, max_bytes: int, deadline: float) -> bytes:
    length = response.getheader("Content-Length")
    if length is not None and length.strip().isdigit() and int(length) > max_bytes:
        raise FetchError("too_large")
    chunks: list[bytes] = []
    size = 0
    while True:
        _remaining(deadline)
        chunk = response.read(CHUNK)
        if not chunk:
            break
        size += len(chunk)
        if size > max_bytes:
            raise FetchError("too_large")
        chunks.append(chunk)
    return b"".join(chunks)


def fetch(
    url: str,
    *,
    user_agent: str,
    etag: str | None = None,
    last_modified: str | None = None,
    max_bytes: int = 5 * 1024 * 1024,
    timeout: float = 20.0,
    allow_private: bool = False,
    resolve: Callable[[str, int], list[str]] | None = None,
) -> Fetched:
    """GET the address (see the module): 200 with the body or 304 when the copy given by etag/last_modified is
    current; anything else raises FetchError."""
    deadline = time.monotonic() + timeout
    resolver = resolve or _default_resolve
    current = normalise_url(url, allow_private=allow_private)
    headers = {
        "User-Agent": user_agent,
        "Accept": "text/calendar, */*;q=0.1",
        "Accept-Encoding": "identity",
    }
    if etag:
        headers["If-None-Match"] = etag
    if last_modified:
        headers["If-Modified-Since"] = last_modified
    redirects = 0
    while True:
        parts = urlsplit(current)
        host = parts.hostname or ""
        https = parts.scheme.lower() == "https"
        ips = resolver(host, parts.port or (443 if https else 80))
        if not ips:
            raise FetchError("unreachable", host)
        if not allow_private and not all(_public(ip) for ip in ips):
            raise FetchError("address", host)
        conn = _connect(current, ips, deadline)
        try:
            target = parts.path or "/"
            if parts.query:
                target += "?" + parts.query
            conn.request("GET", target, headers=headers)
            response = conn.getresponse()
            status = response.status
            if status in REDIRECTS:
                location = response.getheader("Location")
                redirects += 1
                if not location or redirects > MAX_REDIRECTS:
                    raise FetchError("redirects", host)
                following = urljoin(current, location.strip())
                if https and urlsplit(following).scheme.lower() != "https":
                    raise FetchError("redirects", host)
                current = normalise_url(following, allow_private=allow_private)
                continue
            if status == 304:
                return Fetched(
                    304,
                    b"",
                    response.getheader("ETag") or etag,
                    response.getheader("Last-Modified") or last_modified,
                )
            if status in (404, 410):
                raise FetchError("not_found", host)
            if status in (401, 403):
                raise FetchError("denied", host)
            if not 200 <= status < 300:
                raise FetchError("http", str(status))
            body = _read(response, max_bytes, deadline)
            return Fetched(200, body, response.getheader("ETag"), response.getheader("Last-Modified"))
        except FetchError:
            raise
        except TimeoutError:
            raise FetchError("timeout", host) from None
        except OSError, http.client.HTTPException:
            raise FetchError("unreachable", host) from None
        finally:
            conn.close()
