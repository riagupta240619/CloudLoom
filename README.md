# CloudLoom

CloudLoom joins **SynthoSec synthetic cloud telemetry** with the **CloudGuardian** detection pipeline. It is an integration workspace, not a fork that copies either source tree.

## Repositories

- [SynthoSec](https://github.com/riagupta240619/Synthetic-Log-generator)
- [CloudGuardian fork](https://github.com/riagupta240619/Cloud_Gaurdian)

## Local setup (Windows PowerShell)

```powershell
git clone https://github.com/riagupta240619/CloudLoom.git
cd CloudLoom
powershell -ExecutionPolicy Bypass -File scripts/connect-repos.ps1
powershell -ExecutionPolicy Bypass -File scripts/bootstrap.ps1
```

Then launch SynthoSec, Kafka, OpenSearch, and CloudGuardian using their existing project instructions. Both FastAPI servers must have separate host ports. Configure CloudLoom's `.env` with the SynthoSec backend URL and Kafka bootstrap address. For a local, isolated CloudGuardian environment, set `KAFKA_TOPIC=cloud_logs`; the template defaults to `cloudloom_test` intentionally to prevent accidental injection into other environments.

To fetch and validate an existing AWS-shaped SynthoSec dataset:

```powershell
python -m integration.publish YOUR_DATASET_ID
```

The default command is a **dry run**, writing `output/synthetic.jsonl`. After confirming a local test Kafka broker and the intended topic:

```powershell
python -m integration.publish YOUR_DATASET_ID --publish
```

See [detailed local setup](docs/LOCAL_INTEGRATION.md) for service-specific configuration and verification.

## Current status

- Implemented: dataset fetch, AWS-shaped event validation, synthetic provenance labeling, JSONL output, Kafka producer with delivery callbacks, contract tests, local setup scripts.
- Not yet verified: running both systems together, Kafka end-to-end delivery, OpenSearch persistence, dashboard provenance filtering.
- Pending: CloudGuardian fork modifications to persist provenance; secure AWS collection, XDR delivery and deployment.

No AWS infrastructure is deployed or charged. Do not send synthetic test records to production monitoring. CloudGuardian fork has no visible LICENSE file; confirm authorization from its original author before redistributing or deploying it beyond permitted uses.
