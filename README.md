# CloudLoom — Enterprise Cloud Security Portal

CloudLoom is an independent cloud security telemetry laboratory, synthetic log generation, threat detection, and incident management portal.

It unifies the functional concepts of:
- **SynthoSec**: Synthetic cloud audit log generation, schema modeling, and scenario simulation.
- **CloudGuardian**: Cloud telemetry analysis, threat detection, security incident management, and XDR integration.

CloudLoom operates as a completely independent, air-gapped security laboratory. It does not require live AWS credentials, incurs no cloud provider costs, and runs with a single command.

---

## Architecture & Technology Stack

### Frontend Portal
- **Framework**: React 18, TypeScript, Vite
- **Styling**: Tailwind CSS (with Microsoft Entra / Azure-inspired design tokens, light & dark theme support)
- **State Management**: TanStack Query (`@tanstack/react-query`)
- **Routing**: React Router DOM (Single Page Application architecture with deep linking and breadcrumbs)
- **Icons & Visuals**: Lucide React, Recharts (activity streams and severity breakdowns)
- **Design Philosophy**: Minimalistic, information-dense, enterprise-ready cybersecurity console inspired by Microsoft Entra Admin Center, Azure Portal, and Microsoft Defender XDR.

### Backend Engine
- **Framework**: FastAPI (Python 3.12)
- **Database**: SQLite (persisted locally or in a named Docker volume `cloudloom-data`)
- **Telemetry Formats**: AWS CloudTrail (management & IAM events, error code boundaries, dataset tagging)
- **Air-Gapped Isolation**: 100% synthetic records generated locally without live cloud calls

---

## Application Navigation & Features

| Group | Page | Description |
|---|---|---|
| **Workspace** | **Overview** | Executive security dashboard: real-time KPIs, telemetry volume charts, severity breakdown, and quick action launcher. |
| | **Getting Started** | Beginner-friendly onboarding, architecture explanations, plain-English security principles, and searchable glossary. |
| **Telemetry** | **Log Studio** | Guided 6-step wizard: select generation engine, cloud provider, security scenario, parameters, preview, and execution. |
| | **Cloud Sources** | Azure-style cloud resource management: inspect AWS CloudTrail fixtures and review cloud permission boundaries. |
| | **Event Explorer** | Enterprise log investigation table: live search, status filtering, pagination, column visibility, and slide-over inspector. |
| | **Datasets** | Historical dataset tracking, batch identification, record counts, and scenario breakdown. |
| **Security Operations** | **Threat Detection** | Flagged anomalies triage: plain-English explanations of `AccessDenied` events and recommended defensive playbooks. |
| | **Incidents** | Incident management workspace: distinguishes per-event classification from future graph correlation engines. |
| | **Security Analytics** | Quantitative charts: event activity by action, IAM identity distribution, and error frequency. |
| **Management** | **Integrations** | Integration hub for Wazuh SIEM, Apache Kafka, Webhooks, and direct JSONL export pipelines. |
| | **Export Centre** | Download raw newline-delimited JSON (`JSONL`), generate cURL command snippets, or reset local database. |
| | **System Health** | Real-time health probes (`/health`), SQLite persistence metrics, and air-gapped isolation guarantees. |
| | **Settings** | Appearance settings (Light / Microsoft Entra Dark mode) and local safety guardrail preferences. |

---

## Quick Start (Single Docker Command)

Start the entire application (React frontend + FastAPI backend + SQLite persistence):

```sh
docker compose up --build -d
```

Open your browser at **[http://localhost:8080](http://localhost:8080)**.

To stop the portal:
```sh
docker compose down
```

---

## Local Development (Without Docker)

### 1. Run the Backend
```sh
pip install -r standalone/requirements.txt
python -m uvicorn standalone.server:app --reload --port 8080
```

### 2. Run the React Frontend (Vite Dev Server)
```sh
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) (requests to `/api` and `/health` are automatically proxied to port 8080).

---

## Automated Tests

Run the test suite with:

```sh
python -m unittest discover -s tests
```
