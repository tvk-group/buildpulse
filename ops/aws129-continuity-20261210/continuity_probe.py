"""Read-only BuildPulse continuity verification, not release authorization."""
import hashlib
import http.client
import ssl
import json
import sys
from pathlib import Path
from continuity_contract import page_digest, redirect_valid
from head_wire import head_request
APPROVED_BLOB = "525c98e547ad51b2488a58c4d21fd8f728f623b4"
APEX = "buildpulse.news"
WWW = "www.buildpulse.news"
CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
LIMIT = 65536

def validate(host, path, status, headers, body, digest, method="GET"):
    def get(key):
        return [v.strip() for k,v in headers if k.lower()==key]
    if method not in ("GET", "HEAD"):
        return ["method"]
    if host == WWW:
        return [] if redirect_valid(APEX,path,status,headers,body) and (method != "HEAD" or body == b"") else ["redirect"]
    if host != APEX:
        return ["host"]
    checks = {
        "status": status==503,
        "body": (body == b"" if method == "HEAD" else len(body)<=LIMIT and hashlib.sha256(body).hexdigest()==digest),
        "content_type": len(get("content-type"))==1 and get("content-type")[0].split(";")[0].lower()=="text/html",
        "cache": get("cache-control")==["no-store"],
        "csp": get("content-security-policy")==[CSP],
        "nosniff": get("x-content-type-options")==["nosniff"],
        "referrer": get("referrer-policy")==["no-referrer"],
        "robots": {"noindex","nofollow","noarchive"} <= {x.strip().lower() for v in get("x-robots-tag") for x in v.split(",")},
        "state": not any(get(k) for k in ("set-cookie","location","www-authenticate","proxy-authenticate")),
        "encoding": get("content-encoding") in ([],["identity"]),
    }
    return [key for key,passed in checks.items() if not passed]

def probe(host,path,digest,method="GET"):
    if method == "HEAD":
        try:
            status, headers, body = head_request(host,path)
            return validate(host,path,status,headers,body,digest,method)
        except (OSError, ValueError) as exc:
            return [type(exc).__name__]
    conn=http.client.HTTPSConnection(host,timeout=10,context=ssl.create_default_context())
    try:
        conn.request(method,path,headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"})
        response=conn.getresponse()
        return validate(host,path,response.status,response.getheaders(),response.read(LIMIT+1),digest,method)
    except (OSError,http.client.HTTPException) as exc:
        return [type(exc).__name__]
    finally:
        conn.close()

def main():
    if len(sys.argv)!=2:
        raise SystemExit("Usage: continuity_probe.py APPROVED_INDEX_HTML")
    with Path(sys.argv[1]).open("rb") as stream:
        page=stream.read(LIMIT+1)
    try:
        digest=page_digest(page,APPROVED_BLOB)
    except ValueError as exc:
        raise SystemExit(str(exc))
    results={method+" "+host+path:probe(host,path,digest,method) for host in (APEX,WWW) for path in ("/","/news","/account","/api/health") for method in ("GET","HEAD")}
    passed=not any(results.values())
    print(json.dumps({"continuity_passed":passed,"release_authorized":False,"page_sha256":digest,"errors":results},sort_keys=True))
    return 0 if passed else 1

if __name__=="__main__":
    raise SystemExit(main())
