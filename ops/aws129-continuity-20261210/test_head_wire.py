import unittest
from head_wire import read_head, head_request, LIMIT

class FakeSocket:
    def __init__(self, chunks):
        self.chunks = iter(chunks)
    def settimeout(self, seconds):
        assert seconds > 0
    def recv(self, size):
        return next(self.chunks, b"")

class HeadWireTests(unittest.TestCase):
    def test_valid_fragmented(self):
        self.assertEqual(read_head(FakeSocket([b"HTTP/1.1 503 Service", b" Unavailable\r\nContent-Length: 123\r\n", b"\r\n"])), (503, [("Content-Length", "123")], b""))
    def test_valid_redirect(self):
        self.assertEqual(read_head(FakeSocket([b"HTTP/1.1 308 Permanent Redirect\r\nLocation: https://example.invalid/\r\n\r\n"]))[0], 308)
    def test_body_same_chunk(self):
        with self.assertRaisesRegex(ValueError, "body present"):
            read_head(FakeSocket([b"HTTP/1.1 503 Error\r\n\r\nx"]))
    def test_body_later_chunk(self):
        with self.assertRaisesRegex(ValueError, "body present"):
            read_head(FakeSocket([b"HTTP/1.1 503 Error\r\n\r\n", b"x"]))
    def test_missing_separator(self):
        with self.assertRaises(ValueError):
            read_head(FakeSocket([b"HTTP/1.1 503 Error\r\n"]))
    def test_malformed_status(self):
        with self.assertRaises(ValueError):
            read_head(FakeSocket([b"HTTP/1.1 100 Continue\r\n\r\n"]))
    def test_invalid_headers(self):
        for header in (b"Bad Name: x", b" folded", b"X: \x00"):
            with self.assertRaises(ValueError):
                read_head(FakeSocket([b"HTTP/1.1 503 Error\r\n"+header+b"\r\n\r\n"]))
    def test_bounded(self):
        with self.assertRaisesRegex(ValueError, "too large"):
            read_head(FakeSocket([b"x"*(LIMIT+1)]))
    def test_deadline(self):
        with self.assertRaises(TimeoutError):
            read_head(FakeSocket([]), timeout=0)
    def test_target_injection(self):
        for host, path in (("example.invalid\r\nX: y", "/"), ("example.invalid", "/\r\nX: y")):
            with self.assertRaises(ValueError):
                head_request(host, path)

if __name__ == "__main__":
    unittest.main(verbosity=2)
