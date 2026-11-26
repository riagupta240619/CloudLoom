# CloudLoom
Independent integration layer for SynthoSec and CloudGuardian. Local-first, synthetic test data only by default.

## Setup
1. Obtain permission to reuse CloudGuardian and fork it. No upstream code is copied here.
2. Run SynthoSec and CloudGuardian separately using their documented Docker configurations. Configure distinct host ports and a Kafka listener reachable from your host.
3. Install Python 3.11+ and run `python -m pip install -r requirements.txt`.
4. Copy .env.example to .env and configure local endpoints. Set the SynthoSec API key if required.
5. Run `python -m unittest discover -s tests`.
6. Generate an AWS dataset in SynthoSec, then run `python -m integration.publish DATASET_ID` for a dry run. Add `--publish` to send to the local test Kafka topic. Set KAFKA_TOPIC to the CloudGuardian test consumer's topic only after confirming isolation.

The adapter validates AWS-shaped records, preserves native fields, attaches synthetic provenance, and writes JSONL locally. Kafka delivery is acknowledged; retries may duplicate records, so consumer deduplication is required. Never connect synthetic data to production monitoring.

## Remaining integration
CloudGuardian fork access and permission are not yet verified. Its normalizer and storage must preserve metadata and isolate test events. AWS collection requires approved account access and role-based credentials. XDR delivery requires receiving-team schema and authentication specifications. No cloud resources are provisioned.
