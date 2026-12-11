import re
import socket
import ssl
import time

LIMIT = 65536
TOKEN = re.compile(rb"[!#$%&'*+.^_`|~0-9A-Za-z-]+")

def read_head(sock, timeout=10):
    """Require a single bounded HTTP/1.x response and EOF without any body."""
    deadline = time.monotonic() + timeout
    data = bytearray()
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("HEAD response deadline")
        sock.settimeout(remaining)
        chunk = sock.recv(4096)
        if not chunk:
            break
        data.extend(chunk)
        if len(data) > LIMIT:
            raise ValueError("HEAD response too large")
        if b"\r\n\r\n" in data:
            _, body = data.split(b"\r\n\r\n", 1)
            if body:
                raise ValueError("HEAD response body present")
    header, sep, body = data.partition(b"\r\n\r\n")
    if not sep or body:
        raise ValueError("Incomplete HEAD response")
    status, *lines = header.split(b"\r\n")
    match = re.fullmatch(rb"HTTP/1\.[01] ([2-5][0-9]{2})(?: [\x20-\x7e]*)?", status)
    if not match:
        raise ValueError("Invalid HEAD status")
    headers = []
    for line in lines:
        name, colon, value = line.partition(b":")
        if not colon or not TOKEN.fullmatch(name) or any(c < 32 and c != 9 or c == 127 for c in value):
            raise ValueError("Invalid HEAD header")
        headers.append((name.decode("ascii"), value.decode("latin-1").strip()))
    return int(match.group(1)), headers, b""

def head_request(host, path):
    if not re.fullmatch(r"[a-z0-9.-]+", host) or not re.fullmatch(r"/[A-Za-z0-9/_-]*", path):
        raise ValueError("Invalid HEAD target")
    request = f"HEAD {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\nAccept-Encoding: identity\r\nCache-Control: no-cache\r\n\r\n".encode("ascii")
    with socket.create_connection((host, 443), timeout=10) as raw:
        with ssl.create_default_context().wrap_socket(raw, server_hostname=host) as tls:
            tls.sendall(request)
            return read_head(tls)
