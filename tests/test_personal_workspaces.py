import hashlib
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient

from standalone.server import app, connect
from standalone import accounts


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.env=patch.dict(os.environ,{"CLOUDLOOM_MULTIUSER":"true",
            "CLOUDLOOM_DB":str(Path(self.temp.name)/"legacy.db"),
            "CLOUDLOOM_PUBLIC_ORIGIN":"http://testserver","CLOUDLOOM_SECURE_COOKIE":"false"})
        self.env.start()
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(self.env.stop)
        self.a=TestClient(app)
        self.b=TestClient(app)
        self.headers={"Origin":"http://testserver"}
        for client,email in [(self.a,"a@example.com"),(self.b,"b@example.com")]:
            r=client.post("/api/account/register",json={"email":email,"password":"long-test-password"},headers=self.headers)
            self.assertEqual(r.status_code,200,r.text)

    def seed(self,client,ident="cl-same"):
        row=accounts.lookup_session(client.cookies.get(accounts.COOKIE))
        token=accounts.workspace.set(row["id"])
        try:
            with connect() as conn:
                conn.execute("INSERT INTO datasets VALUES(?,?,?,?,?,?)",(ident,"both","2026-01-01T00:00:00Z",2,2,"{}"))
                for origin in ("synthetic","real_aws"):
                    event={"eventID":"same","eventTime":"2026-01-01T00:00:00Z","eventName":row["email"],"metadata":{"origin":origin,"synthetic":origin=="synthetic","dataset_id":ident}}
                    conn.execute("INSERT INTO events VALUES(?,?,?,?,?)",(origin+":same",ident,"informational","test",json.dumps(event)))
        finally:
            accounts.workspace.reset(token)

    def test_unauthenticated_and_csrf(self):
        client=TestClient(app)
        self.assertEqual(client.get("/api/events").status_code,401)
        self.assertEqual(client.get("/api/export").status_code,401)
        self.assertEqual(self.a.delete("/api/events").status_code,403)
        self.assertEqual(self.a.delete("/api/events",headers={"Origin":"http://other.example"}).status_code,403)

    def test_workspaces_and_exports(self):
        self.seed(self.a)
        self.assertEqual(self.b.get("/api/stats").json()["total"],0)
        self.assertEqual(self.b.get("/api/datasets/cl-same/download").status_code,404)
        self.seed(self.b)
        for client, own, other in [(self.a,"a@example.com","b@example.com"),(self.b,"b@example.com","a@example.com")]:
            data=client.get("/api/export").text
            self.assertIn(own,data)
            self.assertNotIn(other,data)
        self.a.delete("/api/events",headers=self.headers)
        self.assertEqual(self.b.get("/api/stats").json()["total"],2)

    def test_connector_scope_and_revocation(self):
        self.seed(self.a)
        self.seed(self.b,"cl-other")
        create=self.a.post("/api/account/wazuh",headers=self.headers,json={"origin":"real_aws"})
        self.assertEqual(create.status_code,200,create.text)
        headers={"Authorization":"Bearer "+create.json()["token"]}
        client=TestClient(app)
        listing=client.get("/api/connector/datasets",headers=headers).json()
        self.assertEqual([x["dataset_id"] for x in listing["datasets"]],["cl-same"])
        self.assertEqual(client.get("/api/connector/datasets/cl-other/download",headers=headers).status_code,404)
        raw=client.get("/api/connector/datasets/cl-same/download",headers=headers).content
        manifest=client.get("/api/connector/datasets/cl-same/manifest",headers=headers).json()
        self.assertEqual(hashlib.sha256(raw).hexdigest(),manifest["sha256"])
        self.assertEqual(manifest["event_count"],1)
        self.assertIn(b"a@example.com",raw)
        self.assertNotIn(b"synthetic",raw.replace(b'"synthetic":false',b""))
        self.assertEqual(client.get("/api/events",headers=headers).status_code,401)
        self.a.delete("/api/account/wazuh/real_aws",headers=self.headers)
        self.assertEqual(client.get("/api/connector/datasets",headers=headers).status_code,401)

    def test_aws_never_falls_back_to_global_account(self):
        with patch.dict(os.environ,{"ENABLE_REAL_AWS":"true","AWS_CLOUDTRAIL_BUCKET":"global-bucket","AWS_CLOUDTRAIL_PREFIX":"global-prefix"}):
            self.assertFalse(self.a.get("/api/sources/status").json()["real"]["configured"])
        self.assertNotEqual(self.a.get("/api/account/aws").json()["external_id"],self.b.get("/api/account/aws").json()["external_id"])

    def test_staged_ack_is_scoped_and_idempotent(self):
        self.seed(self.a)
        self.seed(self.b,"cl-other")
        token=self.a.post("/api/account/wazuh",headers=self.headers,json={"origin":"real_aws"}).json()["token"]
        headers={"Authorization":"Bearer "+token}
        client=TestClient(app)
        manifest=client.get("/api/connector/datasets/cl-same/manifest",headers=headers).json()
        ack={"sha256":manifest["sha256"]}
        self.assertEqual(client.post("/api/connector/datasets/cl-other/staged",headers=headers,json=ack).status_code,404)
        self.assertEqual(client.post("/api/connector/datasets/cl-same/staged",headers=headers,json={"sha256":"0"*64}).status_code,409)
        for _ in range(2):
            r=client.post("/api/connector/datasets/cl-same/staged",headers=headers,json=ack)
            self.assertEqual(r.status_code,200,r.text)
            self.assertFalse(r.json()["manager_receipt_verified"])
        self.assertEqual(self.a.get("/api/account/wazuh").json()[0]["staged_events"],1)
        self.assertEqual(self.b.get("/api/account/wazuh").json(),[])
        self.a.delete("/api/account/wazuh/real_aws",headers=self.headers)
        self.assertEqual(client.post("/api/connector/datasets/cl-same/staged",headers=headers,json=ack).status_code,401)

    def test_persistent_scheduler_runs_only_in_selected_workspace(self):
        from standalone import workspace_jobs
        from standalone.unified import JobControl,IngestRequest
        import time
        a=accounts.lookup_session(self.a.cookies.get(accounts.COOKIE))["id"]
        b=accounts.lookup_session(self.b.cookies.get(accounts.COOKIE))["id"]
        config=lambda:{"guardian":True,"synthetic":True,"real":False}
        runs=[]
        def ingest(body):
            runs.append((accounts.user_id(),body.mode))
            return {"count":5}
        state=workspace_jobs.control(a,JobControl(action="start",mode="synthetic",count=5),ingest,config,IngestRequest)
        self.assertEqual(state["state"],"running")
        self.assertEqual(workspace_jobs.snapshot(b)["state"],"stopped")
        now=int(time.time())+1
        self.assertTrue(workspace_jobs.run_once(ingest,IngestRequest,now=now))
        self.assertEqual(runs,[(a,"synthetic")])
        self.assertEqual(workspace_jobs.snapshot(a)["runs"],1)
        self.assertFalse(workspace_jobs.run_once(ingest,IngestRequest,now=now))
        workspace_jobs.control(a,JobControl(action="pause"),ingest,config,IngestRequest)
        self.assertFalse(workspace_jobs.run_once(ingest,IngestRequest,now=now+1000))
        workspace_jobs.control(a,JobControl(action="resume"),ingest,config,IngestRequest)
        self.assertTrue(workspace_jobs.run_once(ingest,IngestRequest,now=now+1000))
        workspace_jobs.control(a,JobControl(action="stop"),ingest,config,IngestRequest)
        self.assertEqual(workspace_jobs.snapshot(a)["state"],"stopped")
        self.assertEqual(workspace_jobs.snapshot(a)["runs"],2)

    def test_email_verification_and_recovery(self):
        client=TestClient(app)
        email="verify@example.com"
        old="long-test-password"
        new="replacement-password"
        with patch.dict(os.environ,{"CLOUDLOOM_REQUIRE_VERIFIED_EMAIL":"true","CLOUDLOOM_SMTP_HOST":"mock","CLOUDLOOM_SMTP_FROM":"test@example.com"}),patch("standalone.account_email.send_code") as send:
            r=client.post("/api/account/register",headers=self.headers,json={"email":email,"password":old})
            self.assertTrue(r.json()["verification_required"])
            code=send.call_args.args[1]
            self.assertEqual(client.post("/api/account/login",headers=self.headers,json={"email":email,"password":old}).status_code,403)
            self.assertEqual(client.post("/api/account/email/verify",headers=self.headers,json={"email":email,"code":code}).status_code,200)
            self.assertEqual(client.post("/api/account/email/verify",headers=self.headers,json={"email":email,"code":code}).status_code,400)
            self.assertEqual(client.post("/api/account/login",headers=self.headers,json={"email":email,"password":old}).status_code,200)
            self.assertTrue(client.get("/api/account/me").json()["email_verified"])
            client.post("/api/account/email/request/reset",headers=self.headers,json={"email":email})
            reset=send.call_args.args[1]
            payload={"email":email,"code":reset,"password":new}
            self.assertEqual(client.post("/api/account/email/reset",headers=self.headers,json=payload).status_code,200)
            self.assertEqual(client.get("/api/account/me").status_code,401)
            self.assertEqual(client.post("/api/account/email/reset",headers=self.headers,json=payload).status_code,400)
            self.assertEqual(client.post("/api/account/login",headers=self.headers,json={"email":email,"password":old}).status_code,401)
            self.assertEqual(client.post("/api/account/login",headers=self.headers,json={"email":email,"password":new}).status_code,200)

    def test_logout_revokes_session(self):
        self.a.post("/api/account/logout",headers=self.headers)
        self.assertEqual(self.a.get("/api/me").status_code,401)


if __name__=="__main__":
    unittest.main()
