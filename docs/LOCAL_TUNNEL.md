# Temporary Vercel + local Docker connection (Windows)

Use this only for a trusted, synthetic-log evaluation. The free Cloudflare Quick Tunnel has a random hostname, no uptime guarantee, and ends when the connector stops. It is not a production hosting solution or a way to expose actual AWS/customer telemetry. The separate Compose project never mounts an AWS credential directory or publishes database ports.

## Start from a new checkout

Start Docker Desktop. In a PowerShell terminal, use a separate folder so your existing CloudLoom checkout and its data volumes remain untouched:

```powershell
git clone --branch deploy/vercel-cloud-vm-pilot --recurse-submodules https://github.com/riagupta240619/CloudLoom.git CloudLoom-Tunnel
cd CloudLoom-Tunnel
powershell -ExecutionPolicy Bypass -File .\scripts\start_tunnel.ps1
```

The script builds an isolated `cloudloom-tunnel` Compose project, generates private credentials in the ignored `.env.tunnel`, starts the official Cloudflare connector, checks public health, verifies direct API access without the gateway token is denied, and prints only the temporary HTTPS hostname. If checking fails the connector is stopped. The backend health check does not prove successful SynthoSec/CloudGuardian ingestion: verify that separately after login.

Keep Docker Desktop running. Do not use the original unauthenticated localhost stack as the tunnel destination. If memory is limited, you can stop your original stack without deleting its volumes.

## Vercel

Use the existing CloudLoom project's `Preview` environment scoped to branch `deploy/vercel-cloud-vm-pilot`. Keep deployment protection on. Set:

- `CLOUDLOOM_BACKEND_URL`: the freshly printed HTTPS tunnel URL, with no trailing slash.
- `CLOUDLOOM_EDGE_TOKEN`: the generated edge token; use the Sensitive/Encrypted option where available. Copy it locally with:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start_tunnel.ps1 -Action CopyEdgeToken
```

Paste the token only into CloudLoom's Vercel environment form. Clear the clipboard after saving. Do not send the token, .env.tunnel, or invitation in any chat. If working with an assistant, provide only the temporary tunnel URL and confirmation that the token has been saved.

Rebuild the approved deployment branch so the branch alias points to the new build. Use the exact existing branch URL:

https://cloudloom-git-deploy-vercel-cloud-vm-pilot-ria-guptas-projects.vercel.app

Opening a generated deployment URL instead of this branch alias can cause exact-origin validation to reject login or registration.

## Register and verify

Copy the separate invite code using:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start_tunnel.ps1 -Action CopyInviteCode
```

Register through the Vercel URL. Use a unique password and paste the invite code only into its registration form. Log in, generate five synthetic events, verify the CloudGuardian response and dataset export, and test a second account for isolation. Actual real AWS access is disabled in tunnel mode. See HOSTED_PILOT.md for real cloud hosting and release gates.

## Stop

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start_tunnel.ps1 -Action Stop
```

This stops only the tunnel Compose stack; it preserves all of its data volumes. If you restart the Quick Tunnel, get its new URL and update the Vercel environment before redeploying. The edge token stays the same unless you explicitly regenerate the ignored local configuration. Remove the temporary URL from Vercel when you are finished.
