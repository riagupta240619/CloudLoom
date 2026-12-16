import os
import tempfile
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from standalone import accounts


class HostedPilotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.origin = "https://cloudloom.example.com"
        self.edge = "e" * 64
        self.invite = "i" * 64
        self.env = patch.dict(os.environ, {
            "CLOUDLOOM_HOSTED_PILOT": "true",
            "CLOUDLOOM_MULTIUSER": "true",
            "CLOUDLOOM_SECURE_COOKIE": "true",
            "CLOUDLOOM_PUBLIC_ORIGIN": self.origin,
            "CLOUDLOOM_EDGE_TOKEN": self.edge,
            "CLOUDLOOM_INVITE_CODE": self.invite,
            "CLOUDLOOM_DB": self.temp.name + "/cloudloom.db",
            "CLOUDLOOM_REQUIRE_VERIFIED_EMAIL": "false",
            "CLOUDLOOM_SMTP_HOST": "",
            "CLOUDLOOM_SMTP_FROM": "",
        }, clear=False)
        self.env.start()
        self.addCleanup(self.env.stop)
        app = FastAPI()
        accounts.install(app)
        self.client = TestClient(app, base_url=self.origin)
        self.addCleanup(self.client.close)
        self.headers = {"x-cloudloom-edge-token": self.edge, "Origin": self.origin}
        self.body = {"email": "pilot@example.com", "password": "test-password-123"}

    def test_configuration_fails_closed(self):
        with patch.dict(os.environ, {"CLOUDLOOM_EDGE_TOKEN": ""}):
            with self.assertRaises(RuntimeError):
                accounts.validate_hosted_pilot()

    def test_gateway_required(self):
        self.assertEqual(self.client.get("/api/account/mode").status_code, 403)
        self.assertEqual(self.client.get("/api/account/mode", headers={"x-cloudloom-edge-token":"incorrect"}).status_code, 403)
        response = self.client.get("/api/account/mode", headers=self.headers)
        self.assertTrue(response.json()["invite_required"])
        self.assertEqual(response.headers["cache-control"], "no-store")

    def test_temporary_tunnel_disables_aws(self):
        from fastapi import HTTPException
        with patch.dict(os.environ, {"CLOUDLOOM_SYNTHETIC_ONLY": "true"}):
            self.assertIsNone(accounts.aws_config())
            with self.assertRaises(HTTPException) as caught:
                accounts.aws_client({})
            self.assertEqual(caught.exception.status_code, 403)

    def test_origin_invite_and_cookie(self):
        endpoint = "/api/account/register"
        self.assertEqual(self.client.post(endpoint, headers={**self.headers, "Origin": "https://elsewhere.invalid"}, json=self.body).status_code, 403)
        self.assertEqual(self.client.post(endpoint, headers=self.headers, json=self.body).status_code, 403)
        response = self.client.post(endpoint, headers=self.headers, json={**self.body, "invite_code": self.invite})
        self.assertEqual(response.status_code, 200)
        cookie = response.headers["set-cookie"].lower()
        self.assertIn("secure", cookie)
        self.assertIn("httponly", cookie)
        self.assertIn("samesite=strict", cookie)
        self.assertEqual(self.client.get("/api/account/me", headers=self.headers).json()["email"], self.body["email"])


if __name__ == "__main__":
    unittest.main()
