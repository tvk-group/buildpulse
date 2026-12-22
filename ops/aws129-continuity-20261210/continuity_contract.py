import hashlib
def page_digest(page, expected_blob):
    if not isinstance(page, bytes) or not page or len(page)>4096:
        raise ValueError("invalid approved page")
    blob=hashlib.sha1(b"blob "+str(len(page)).encode("ascii")+b"\0"+page).hexdigest()
    if blob!=expected_blob:
        raise ValueError("approved page identity mismatch")
    return hashlib.sha256(page).hexdigest()

def redirect_valid(apex,path,status,headers,body):
    def get(key):
        return [v.strip() for k,v in headers if k.lower()==key]
    return (status==308 and get("location")==["https://"+apex+path]
            and get("cache-control")==["no-store"] and not get("set-cookie")
            and not get("www-authenticate") and not get("proxy-authenticate")
            and get("content-encoding") in ([], ["identity"]) and body == b"")
