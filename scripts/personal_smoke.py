"""Local end-to-end smoke test for a disposable personal-mode Docker installation.

Creates two new test accounts and five synthetic events. No real cloud access,
external network connections, or Wazuh manager configuration are performed.
"""
import argparse
import hashlib
import http.cookiejar
import json
import secrets
import time
import urllib.error
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Client:
    def __init__(self,base,token=None):
        self.base=base
        self.token=token
        self.http=urllib.request.build_opener(urllib.request.ProxyHandler({}),
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),NoRedirect())

    def request(self,path,method="GET",body=None,expected=200,raw=False):
        headers={"Origin":self.base,"Accept":"application/json"}
        data=None
        if self.token:
            headers["Authorization"]="Bearer "+self.token
        if body is not None:
            data=json.dumps(body).encode()
            headers["Content-Type"]="application/json"
        req=urllib.request.Request(self.base+path,data=data,headers=headers,method=method)
        try:
            with self.http.open(req,timeout=240) as res:
                status=res.status
                result=res.read()
        except urllib.error.HTTPError as exc:
            status=exc.code
            result=exc.read()
        if status!=expected:
            raise AssertionError(f"{method} {path}: expected {expected}, got {status}")
        return result if raw else json.loads(result)


def check(condition,message):
    if not condition:
        raise AssertionError(message)


def run(base):
    anonymous=Client(base)
    for attempt in range(60):
        try:
            anonymous.request("/health")
            break
        except (OSError,AssertionError):
            if attempt==59:
                raise
            time.sleep(2)
    mode=anonymous.request("/api/account/mode")
    check(mode["multiuser"],"Start CloudLoom with compose.personal.yaml")
    check(not mode.get("verification_required"),"Use a disposable local instance without required email")
    anonymous.request("/api/events",expected=401)
    a,b=Client(base),Client(base)
    for client,label in [(a,"a"),(b,"b")]:
        client.request("/api/account/register","POST",{"email":label+"-"+secrets.token_hex(6)+"@example.invalid",
            "password":secrets.token_urlsafe(24)})
        check(client.request("/api/stats")["total"]==0,"New workspace is not empty")
    result=a.request("/api/ingest","POST",{"mode":"synthetic","provider":"aws",
        "scenario":"privilege_escalation","count":5})
    ident=result.get("dataset_id")
    check(bool(ident) and result["count"]>0,"Synthetic ingestion did not store events")
    check(a.request("/api/stats")["total"]==result["count"],"Workspace A count mismatch")
    check(b.request("/api/stats")["total"]==0,"Workspace B saw another user's logs")
    b.request("/api/datasets/"+ident+"/download",expected=404)
    connection=a.request("/api/account/wazuh","POST",{"origin":"synthetic"})
    pull=Client(base,connection["token"])
    listed=pull.request("/api/connector/datasets")
    check(any(x["dataset_id"]==ident for x in listed["datasets"]),"Connector cannot see its own dataset")
    path="/api/connector/datasets/"+ident
    manifest=pull.request(path+"/manifest")
    payload=pull.request(path+"/download",raw=True)
    check(hashlib.sha256(payload).hexdigest()==manifest["sha256"],"Checksum mismatch")
    check(all(json.loads(line)["metadata"]["origin"]=="synthetic" for line in payload.splitlines()),
        "Wrong origin in connector dataset")
    pull.request(path+"/staged","POST",{"sha256":manifest["sha256"]})
    check(a.request("/api/account/wazuh")[0]["staged_events"]==manifest["event_count"],"Staging count mismatch")
    check(b.request("/api/account/wazuh")==[],"Connector visible in wrong workspace")
    report=a.request("/api/reconciliation")
    check(report["consistent"],"Workspace A reconciliation not consistent")
    report=b.request("/api/reconciliation")
    check(report["consistent"] and report["opensearch_total"]==0,"Workspace B saw another workspace's index")
    a.request("/api/account/wazuh/synthetic","DELETE")
    pull.request("/api/connector/datasets",expected=401)
    print("PASS: account isolation, real Docker synthetic ingestion, reconciliation, connector checksum and revocation.")
    print("Test accounts remain in the disposable instance. No real AWS or Wazuh manager receipt was tested.")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url",default="http://localhost:8080",choices=["http://localhost:8080","http://127.0.0.1:8080"])
    args=parser.parse_args()
    run(args.url)
