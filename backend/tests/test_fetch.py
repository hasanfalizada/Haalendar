"""The safe fetch of a user's address (haalendar.security.fetch, D-163).

+++===+++ 2026-12-19 — Hasan Alizada — HAAL-269 (D-163). Addresses are checked before any connection (scheme, user
name, length, host, every resolved address public); a local server (allowed only with allow_private) covers the answers:
the body with its validators, 304, redirects and their limit, refusals, the size limit and the deadline, and what the
request carries.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from haalendar.security.fetch import MAX_URL, FetchError, fetch, host_of, normalise_url

UA = "Haalendar/test (calendar subscription)"
BODY = b"BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"
SEEN: list[dict[str, str]] = []


class _Handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return

    def _send(self, status: int, body: bytes = b"", headers: dict[str, str] | None = None) -> None:
        self.send_response(status)
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        if status != 304:
            self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_GET(self) -> None:
        SEEN.append({k.lower(): v for k, v in self.headers.items()})
        path = self.path
        if path == "/cal.ics":
            if self.headers.get("If-None-Match") == '"v1"':
                self._send(304, headers={"ETag": '"v1"'})
            else:
                self._send(200, BODY, {"ETag": '"v1"', "Last-Modified": "Sat, 19 Dec 2026 10:00:00 GMT"})
        elif path.startswith("/r/"):
            left = int(path.removeprefix("/r/"))
            if left == 0:
                self._send(200, BODY)
            else:
                self._send(302, headers={"Location": f"/r/{left - 1}"})
        elif path == "/missing":
            self._send(404)
        elif path == "/secret":
            self._send(403)
        elif path == "/broken":
            self._send(500)
        elif path == "/big":
            self._send(200, b"x" * 200)
        elif path == "/stream":
            # HTTP/1.0 without Content-Length: the body runs until the connection closes.
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"x" * 200)
        elif path == "/slow":
            time.sleep(1.5)
            try:
                self._send(200, BODY)
            except OSError:  # the client has given up meanwhile
                return
        else:
            self._send(404)


@pytest.fixture
def server() -> Iterator[str]:
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    # Handler threads are joined on close, so none writes while the interpreter shuts down.
    httpd.daemon_threads = False
    httpd.block_on_close = True
    httpd.handle_error = lambda request, client_address: None  # type: ignore[method-assign]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    SEEN.clear()
    try:
        yield f"http://127.0.0.1:{httpd.server_address[1]}"
    finally:
        httpd.shutdown()
        httpd.server_close()


def _code(url: str, **kwargs: object) -> str:
    with pytest.raises(FetchError) as caught:
        fetch(url, user_agent=UA, **kwargs)  # type: ignore[arg-type]
    return caught.value.code


# ---------------------------------------------------------------- addresses


def test_webcal_is_read_as_https() -> None:
    assert normalise_url(" webcal://cal.example.org/a.ics?k=1 ") == "https://cal.example.org/a.ics?k=1"
    assert normalise_url("WEBCALS://cal.example.org/a.ics") == "https://cal.example.org/a.ics"
    assert normalise_url("https://cal.example.org/a.ics") == "https://cal.example.org/a.ics"


def test_only_https_unless_private_is_allowed() -> None:
    with pytest.raises(FetchError) as caught:
        normalise_url("http://cal.example.org/a.ics")
    assert caught.value.code == "scheme"
    assert normalise_url("http://cal.example.org/a.ics", allow_private=True) == "http://cal.example.org/a.ics"
    for url in ("ftp://cal.example.org/a.ics", "file:///etc/passwd", "cal.example.org/a.ics"):
        with pytest.raises(FetchError) as caught:
            normalise_url(url)
        assert caught.value.code == "scheme"


@pytest.mark.parametrize(
    ("url", "code"),
    [
        ("https://me:secret@cal.example.org/a.ics", "credentials"),
        ("https://me@cal.example.org/a.ics", "credentials"),
        ("https:///a.ics", "url"),
        ("https://cal.example.org/" + "a" * MAX_URL, "url"),
        ("", "url"),
        ("https://cal.example.org:99999/a.ics", "url"),
    ],
)
def test_bad_addresses_are_refused(url: str, code: str) -> None:
    with pytest.raises(FetchError) as caught:
        normalise_url(url)
    assert caught.value.code == code
    assert "secret" not in str(caught.value)


def test_host_of_shows_only_the_host() -> None:
    assert host_of("https://Calendar.Zoho.com:8443/ical/abc?token=xyz") == "calendar.zoho.com"
    assert host_of("webcal://cal.example.org/x") == "cal.example.org"


@pytest.mark.parametrize(
    "addresses",
    [
        ["10.0.0.1"],
        ["127.0.0.1"],
        ["::1"],
        ["169.254.169.254"],
        ["100.64.0.1"],
        ["fd00::1"],
        ["::ffff:127.0.0.1"],
        ["172.16.5.10"],
        ["0.0.0.0"],  # noqa: S104 — an address to refuse, nothing listens
        ["224.0.0.1"],
        ["93.184.216.34", "10.0.0.1"],
    ],
)
def test_a_host_resolving_to_a_non_public_address_is_refused(addresses: list[str]) -> None:
    asked: list[tuple[str, int]] = []

    def resolve(host: str, port: int) -> list[str]:
        asked.append((host, port))
        return addresses

    with pytest.raises(FetchError) as caught:
        fetch("https://cal.example.org/a.ics?k=secret", user_agent=UA, resolve=resolve, timeout=0.5)
    assert caught.value.code == "address"
    assert caught.value.detail == "cal.example.org"
    assert "secret" not in str(caught.value)
    assert asked == [("cal.example.org", 443)]


def test_a_local_server_is_refused_before_any_connection(server: str) -> None:
    port = server.rsplit(":", 1)[1]
    assert _code(f"https://localhost:{port}/cal.ics") == "address"
    assert _code(f"https://127.0.0.1:{port}/cal.ics") == "address"
    assert SEEN == []


# ---------------------------------------------------------------- answers (local server, allow_private)


def test_the_body_comes_with_its_validators_and_the_request_carries_only_what_it_should(server: str) -> None:
    got = fetch(f"{server}/cal.ics", user_agent=UA, allow_private=True)
    assert got.status == 200
    assert got.body == BODY
    assert got.etag == '"v1"'
    assert got.last_modified == "Sat, 19 Dec 2026 10:00:00 GMT"
    headers = SEEN[-1]
    assert headers["user-agent"] == UA
    assert headers["accept-encoding"] == "identity"
    assert headers["accept"].startswith("text/calendar")
    assert "cookie" not in headers
    assert "authorization" not in headers
    assert headers["host"] == server.removeprefix("http://")


def test_an_unchanged_calendar_answers_304(server: str) -> None:
    got = fetch(f"{server}/cal.ics", user_agent=UA, etag='"v1"', allow_private=True)
    assert got.status == 304
    assert got.body == b""
    assert got.etag == '"v1"'
    assert SEEN[-1]["if-none-match"] == '"v1"'


def test_redirects_are_followed_up_to_three(server: str) -> None:
    got = fetch(f"{server}/r/2", user_agent=UA, allow_private=True)
    assert got.body == BODY
    assert fetch(f"{server}/r/3", user_agent=UA, allow_private=True).body == BODY
    assert _code(f"{server}/r/4", allow_private=True) == "redirects"


@pytest.mark.parametrize(
    ("path", "code"), [("/missing", "not_found"), ("/secret", "denied"), ("/broken", "http")]
)
def test_refusals(server: str, path: str, code: str) -> None:
    assert _code(f"{server}{path}", allow_private=True) == code


def test_a_body_over_the_limit_is_refused(server: str) -> None:
    assert _code(f"{server}/big", allow_private=True, max_bytes=100) == "too_large"
    assert _code(f"{server}/stream", allow_private=True, max_bytes=100) == "too_large"
    assert fetch(f"{server}/stream", user_agent=UA, allow_private=True, max_bytes=200).body == b"x" * 200


def test_a_slow_server_runs_out_of_time(server: str) -> None:
    started = time.monotonic()
    assert _code(f"{server}/slow", allow_private=True, timeout=0.5) == "timeout"
    assert time.monotonic() - started < 1.4


def test_nothing_listening_is_unreachable(server: str) -> None:
    def resolve(host: str, port: int) -> list[str]:
        return ["127.0.0.1"]

    # A port nobody listens on (the server's port + 1 is free almost always; refuse either way).
    port = int(server.rsplit(":", 1)[1])
    code = _code(f"http://127.0.0.1:{port + 1 if port < 65535 else 1}/x", allow_private=True, resolve=resolve)
    assert code in ("unreachable", "timeout")
