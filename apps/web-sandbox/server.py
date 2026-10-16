"""Small, isolated public-web reader. It never executes model-authored commands."""

import ipaddress
import json
import re
import socket
import subprocess
import time
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urljoin, urlsplit, urlunsplit

MAX_RESPONSE_BYTES = 2_500_000
MAX_TEXT_CHARS = 16_000
MAX_FEED_CHARS = 1_000_000
PAGE_ACCEPT = "text/html,text/plain,application/xhtml+xml"
FEED_ACCEPT = "application/rss+xml,application/atom+xml,application/xml,text/xml;q=0.9,*/*;q=0.1"
FEED_TYPES = ("application/rss+xml", "application/atom+xml", "application/xml", "text/xml", "application/rdf+xml")
META_MARKER = b"\n__REDSCOPE_FETCH_META__"


class PageText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skipped = 0
        self.title_depth = 0
        self.title = []
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "svg", "noscript", "nav", "footer", "aside"}:
            self.skipped += 1
        if tag == "title":
            self.title_depth += 1
        if tag in {"p", "div", "li", "h1", "h2", "h3", "br", "article", "section"}:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in {"script", "style", "svg", "noscript", "nav", "footer", "aside"}:
            self.skipped = max(0, self.skipped - 1)
        if tag == "title":
            self.title_depth = max(0, self.title_depth - 1)

    def handle_data(self, data):
        if self.skipped:
            return
        if self.title_depth:
            self.title.append(data)
        self.parts.append(data)


def public_target(raw_url):
    if not isinstance(raw_url, str) or len(raw_url) > 2048:
        raise ValueError("请输入有效的公开网页 URL")
    parsed = urlsplit(raw_url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError("仅支持公开的 HTTP 或 HTTPS 网页")
    if parsed.username or parsed.password or parsed.fragment:
        raise ValueError("URL 不允许包含凭据或片段")
    host = parsed.hostname.encode("idna").decode("ascii").lower().rstrip(".")
    if "." not in host or host.endswith((".local", ".internal", ".localhost", ".test")):
        raise ValueError("不能访问本地或内部主机")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        pass
    else:
        raise ValueError("请使用公开域名，不支持 IP 地址")
    try:
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
    except ValueError as error:
        raise ValueError("URL 端口无效") from error
    if port not in {80, 443} or (parsed.scheme == "https" and port != 443) or (parsed.scheme == "http" and port != 80):
        raise ValueError("仅支持标准 HTTP/HTTPS 端口")

    addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    ips = {record[4][0] for record in addresses}
    if not ips or any(not ipaddress.ip_address(ip).is_global for ip in ips):
        raise ValueError("目标域名解析到非公网地址")
    url = urlunsplit((parsed.scheme, host, parsed.path or "/", parsed.query, ""))
    address = sorted(ips)[0]
    return url, host, port, f"[{address}]" if ":" in address else address


def fetch_body(raw_url, accept):
    """Fetch a public URL with pinned DNS and revalidated redirects; returns (url, host, content_type, body)."""
    current_url = raw_url
    started = time.monotonic()
    for redirect_count in range(4):
        url, host, port, address = public_target(current_url)
        remaining = 12 - (time.monotonic() - started)
        if remaining <= 0:
            raise ValueError("网页连接超时")
        command = [
            "curl", "--disable", "--silent", "--show-error", "--max-redirs", "0",
            "--proto", "=http,https", "--noproxy", "*", "--proxy", "",
            "--connect-timeout", "4", "--max-time", f"{remaining:.1f}", "--max-filesize", str(MAX_RESPONSE_BYTES),
            "--resolve", f"{host}:{port}:{address}",
            "--user-agent", "RedScopeWebReader/1.0", "--header", f"Accept: {accept}",
            "--write-out", "\n__REDSCOPE_FETCH_META__%{http_code}|%{content_type}|%{redirect_url}", url,
        ]
        process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        try:
            output = process.stdout.read(MAX_RESPONSE_BYTES + 4096)
            if len(output) >= MAX_RESPONSE_BYTES + 4096:
                raise ValueError("网页内容超过 2.5 MB 限制")
            process.wait(timeout=2)
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
            process.stdout.close()
        if process.returncode == 63:
            raise ValueError("网页内容超过 2.5 MB 限制")
        if process.returncode == 28:
            raise ValueError("网页连接超时")
        if process.returncode == 60:
            raise ValueError("网页 TLS 证书校验失败")
        if process.returncode != 0:
            raise ValueError(f"网页连接失败（curl 错误码 {process.returncode}）")
        body, marker, meta = output.rpartition(META_MARKER)
        if not marker or len(body) > MAX_RESPONSE_BYTES:
            raise ValueError("网页响应无效或超过 2.5 MB 限制")
        status, _, rest = meta.decode("ascii", "replace").partition("|")
        content_type, _, redirect_url = rest.partition("|")
        if status.startswith("3"):
            if redirect_count >= 3:
                raise ValueError("网页跳转次数超过 3 次")
            if not redirect_url:
                raise ValueError(f"网页返回 HTTP {status}，但没有有效的跳转地址")
            current_url = urljoin(url, redirect_url)
            continue
        if not status.startswith("2"):
            raise ValueError(f"网页返回 HTTP {status}")
        return url, host, content_type, body
    raise ValueError("网页跳转次数超过 3 次")


def decode_body(body, content_type):
    charset = re.search(r"charset=([\w-]+)", content_type, re.IGNORECASE)
    encoding = charset.group(1) if charset else "utf-8"
    try:
        return body.decode(encoding, "replace")
    except LookupError:
        return body.decode("utf-8", "replace")


def fetch_page(raw_url):
    url, host, content_type, body = fetch_body(raw_url, PAGE_ACCEPT)
    if not any(content_type.lower().startswith(prefix) for prefix in ("text/html", "text/plain", "application/xhtml+xml")):
        raise ValueError("只支持 HTML 或纯文本网页")
    decoded = decode_body(body, content_type)
    if content_type.lower().startswith("text/plain"):
        title, text = host, decoded
    else:
        parser = PageText()
        parser.feed(decoded)
        title = " ".join(" ".join(parser.title).split()) or host
        text = "\n".join(" ".join(part.split()) for part in "".join(parser.parts).splitlines() if part.strip())
    return {"url": url, "title": title[:240], "content": text[:MAX_TEXT_CHARS]}


def fetch_feed(raw_url):
    """Fetch an RSS/Atom document and return its raw XML (no parsing, no script execution)."""
    url, _, content_type, body = fetch_body(raw_url, FEED_ACCEPT)
    decoded = decode_body(body, content_type)
    lowered = content_type.lower()
    looks_like_feed = re.match(r"\ufeff?\s*(<\?xml|<rss|<feed|<rdf:RDF)", decoded[:500], re.IGNORECASE)
    if not lowered.startswith(FEED_TYPES) and not (lowered.startswith(("text/plain", "text/html")) and looks_like_feed):
        raise ValueError("不是 RSS 或 Atom 订阅")
    if len(decoded) > MAX_FEED_CHARS:
        raise ValueError("订阅内容超过 1 MB 限制")
    return {"url": url, "content": decoded}


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        handlers = {"/fetch": fetch_page, "/feed": fetch_feed}
        if self.path not in handlers:
            self.respond(404, {"error": "Not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length < 1 or length > 4096:
                raise ValueError("请求过大或为空")
            request = json.loads(self.rfile.read(length))
            if not isinstance(request, dict):
                raise ValueError("请求格式不正确")
            result = handlers[self.path](request.get("url"))
            self.respond(200, result)
        except (ValueError, OSError, UnicodeError) as error:
            self.respond(400, {"error": str(error)})

    def respond(self, status, data):
        payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8788), Handler).serve_forever()
