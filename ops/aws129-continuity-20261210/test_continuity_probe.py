import unittest
import hashlib
from continuity_probe import APEX,WWW,CSP,validate
from continuity_contract import page_digest,redirect_valid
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
    def test_redirect(self): self.assertEqual(validate(WWW,"/news",308,[("Location","https://"+APEX+"/news"),("Cache-Control","no-store")],b"",D),[])
    def test_bad_redirect(self): self.assertEqual(validate(WWW,"/news",301,[("Location","https://example.invalid/")],b"",D),["redirect"])
    def test_apex_redirect(self): self.assertIn("status",validate(APEX,"/",308,[],b"",D))
    def test_redirect_cookie(self): self.assertEqual(validate(WWW,"/",308,[("Location","https://"+APEX+"/"),("Set-Cookie","x=y")],b"",D),["redirect"])

    def test_www_503_rejected(self): self.assertEqual(validate(WWW,"/",503,H,B,D),["redirect"])
    def test_unknown_host(self): self.assertEqual(validate("other.invalid","/",503,H,B,D),["host"])
    def test_page_pin(self):
        pin=hashlib.sha1(b"blob 7\0"+B).hexdigest()
        self.assertEqual(page_digest(B,pin),D)
        for bad in (b"",b"altered",b"x"*4097):
            with self.assertRaises(ValueError): page_digest(bad,pin)
    def test_redirect_contract(self):
        h=[("Location","https://"+APEX+"/news"),("Cache-Control","no-store")]
        self.assertTrue(redirect_valid(APEX,"/news",308,h,b""))
        for status in (200,301,302,503): self.assertFalse(redirect_valid(APEX,"/news",status,h,b""))
        for headers in (h[:1],h+[("Location","https://example.invalid")],h+[("Set-Cookie","x=y")],h+[("WWW-Authenticate","Basic")],h+[("Cache-Control","public")]):
            self.assertFalse(redirect_valid(APEX,"/news",308,headers,b""))
        self.assertFalse(redirect_valid(APEX,"/news",308,h,b"x"*65537))
        self.assertFalse(redirect_valid(APEX,"/news",308,[("Location","https://example.invalid"),h[1]],b""))

    def test_redirect_body_and_encoding(self):
        h=[("Location","https://"+APEX+"/news"),("Cache-Control","no-store")]
        for body in (b"x", b"<html>unexpected</html>", b"x"*65536):
            self.assertFalse(redirect_valid(APEX,"/news",308,h,body))
            self.assertEqual(validate(WWW,"/news",308,h,body,D),["redirect"])
        for encoding in (["gzip"], ["identity", "identity"], ["identity", "gzip"]):
            headers=h+[("Content-Encoding",value) for value in encoding]
            self.assertFalse(redirect_valid(APEX,"/news",308,headers,b""))
            self.assertEqual(validate(WWW,"/news",308,headers,b"",D),["redirect"])
        self.assertTrue(redirect_valid(APEX,"/news",308,h+[("Content-Encoding","identity")],b""))

    def test_cache_conflicts(self):
        for value in ("public, no-store","no-store, max-age=60","private",""):
            headers=[(k,value if k.lower()=="cache-control" else v) for k,v in H]
            self.assertIn("cache",validate(APEX,"/",503,headers,B,D))
        self.assertIn("cache",validate(APEX,"/",503,H+[("Cache-Control","no-store")],B,D))
    def test_authentication_challenges(self):
        for key in ("WWW-Authenticate","Proxy-Authenticate"):
            self.assertIn("state",validate(APEX,"/",503,H+[(key,"")],B,D))
            self.assertFalse(redirect_valid(APEX,"/",308,[("Location","https://"+APEX+"/"),("Cache-Control","no-store"),(key,"")],b""))
    def test_head_contract(self):
        self.assertEqual(validate(APEX,"/",503,H,b"",D,"HEAD"),[])
        self.assertIn("body",validate(APEX,"/",503,H,B,D,"HEAD"))
        self.assertIn("body",validate(APEX,"/",503,H,b"",D,"GET"))
        self.assertIn("body",validate(APEX,"/",503,H,b"x"*65537,D,"GET"))
        self.assertEqual(validate(APEX,"/",503,H,B,D,"POST"),["method"])
        headers=[("Location","https://"+APEX+"/"),("Cache-Control","no-store")]
        self.assertEqual(validate(WWW,"/",308,headers,b"",D,"HEAD"),[])
        self.assertEqual(validate(WWW,"/",308,headers,B,D,"HEAD"),["redirect"])
