"""Pull a personal CloudLoom workspace's origin-scoped events to an enrolled Wazuh agent."""
from __future__ import annotations
import argparse
import json
import os
import sys
import time
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import Request, build_opener, ProxyHandler
from wazuh_pull import NoRedirect, MAX_BYTES, dataset_id, loopback_url, validate_dataset, publish_once


def server_url(value):
    p=urlsplit(value)
    if not p.hostname or p.username or p.password or p.query or p.fragment or p.path not in ("","/"):
        raise ValueError("Use the CloudLoom HTTPS origin only")
    if p.scheme=="http":
        return loopback_url(value)
    if p.scheme!="https":
        raise ValueError("HTTPS required except on loopback")
    return value.rstrip("/")


def pull(base, token, spool):
    opener=build_opener(ProxyHandler({}),NoRedirect())
    def get(path,body=None):
        headers={"Authorization":"Bearer "+token,"Accept":"application/json"}
        data=None
        if body is not None:
            headers["Content-Type"]="application/json"
            data=json.dumps(body).encode()
        req=Request(base+path,headers=headers,data=data)
        with opener.open(req,timeout=30) as res:
            data=res.read(MAX_BYTES+1)
        if len(data)>MAX_BYTES:
            raise ValueError("Response too large")
        return data
    after=0
    published=0
    while True:
        page=json.loads(get(f"/api/connector/datasets?after={after}&limit=50"))["datasets"]
        if not page:
            break
        for item in page:
            cursor=item["cursor"]
            if not isinstance(cursor,int) or cursor<=after:
                raise ValueError("Invalid page cursor")
            ident=dataset_id(item["dataset_id"])
            path="/api/connector/datasets/"+quote(ident,safe="")
            manifest=json.loads(get(path+"/manifest"))
            origins=manifest["origins"]
            if len(origins)!=1 or origins[0] not in ("real_aws","synthetic"):
                raise ValueError("Invalid connector origin")
            origin=origins[0]
            grouped=validate_dataset(ident,manifest,get(path+"/download"))
            if any(data for other,data in grouped.items() if other!=origin):
                raise ValueError("Unexpected log origin")
            if grouped[origin] and publish_once(spool/origin,ident,grouped[origin]):
                published+=1
            get(path+"/staged",{"sha256":manifest["sha256"]})
            after=cursor
    return published


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--url",required=True)
    p.add_argument("--spool",required=True,type=Path)
    p.add_argument("--interval",type=int,default=0)
    a=p.parse_args()
    if a.interval!=0 and a.interval<60:
        p.error("Polling interval must be at least 60 seconds, or 0 for one pass")
    token=os.getenv("CLOUDLOOM_CONNECTOR_TOKEN","")
    if not token or len(token)>128:
        p.error("Set CLOUDLOOM_CONNECTOR_TOKEN")
    base=server_url(a.url)
    while True:
        try:
            count=pull(base,token,a.spool)
            print(f"Published {count} new dataset files; Wazuh receipt not verified",flush=True)
        except (OSError,ValueError,TypeError,KeyError) as exc:
            print("Connector error: "+type(exc).__name__,file=sys.stderr,flush=True)
            if not a.interval:
                return 1
        if not a.interval:
            return 0
        time.sleep(a.interval)


if __name__=="__main__":
    raise SystemExit(main())
