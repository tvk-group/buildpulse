import unittest
import hashlib
from continuity_probe import APEX,WWW,CSP,validate
B=b"fixture"
D=hashlib.sha256(B).hexdigest()
H=[("Content-Type","text/html"),("Cache-Control","no-store"),("Content-Security-Policy",CSP),("X-Content-Type-Options","nosniff"),("Referrer-Policy","no-referrer"),("X-Robots-Tag","noindex,nofollow,noarchive")]
class Test(unittest.TestCase):
    def test_valid(self): self.assertEqual(validate(APEX,"/",503,H,B,D),[])
    def test_missing(self):
        for k,v in H:
            self.assertTrue(validate(APEX,"/",503,[(x,y) for x,y in H if x!=k],B,D))
    def test_body(self): self.assertIn("body",validate(APEX,"/",503,H,b"bad",D))
    def test_status(self): self.assertIn("status",validate(APEX,"/",200,H,B,D))
    def test_cookie(self): self.assertIn("state",validate(APEX,"/",503,H+[("Set-Cookie","x=y")],B,D))
    def test_csp(self): self.assertIn("csp",validate(APEX,"/",503,H+[("Content-Security-Policy",CSP)],B,D))
    def test_encoding(self): self.assertIn("encoding",validate(APEX,"/",503,H+[("Content-Encoding","gzip")],B,D))
    def test_redirect(self): self.assertEqual(validate(WWW,"/news",308,[("Location","https://"+APEX+"/news")],b"",D),[])
    def test_bad_redirect(self): self.assertEqual(validate(WWW,"/news",301,[("Location","https://example.invalid/")],b"",D),["redirect"])
    def test_apex_redirect(self): self.assertIn("status",validate(APEX,"/",308,[],b"",D))
    def test_redirect_cookie(self): self.assertEqual(validate(WWW,"/",308,[("Location","https://"+APEX+"/"),("Set-Cookie","x=y")],b"",D),["redirect"])
