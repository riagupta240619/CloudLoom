# Legacy: SynthoSec → Kafka → CloudGuardian prototype

> **Superseded.** The supported setup is the Docker Compose stack described in the [README](../README.md) and [INTEGRATION_ARCHITECTURE.md](INTEGRATION_ARCHITECTURE.md), which calls CloudGuardian through `bridge/guardian.py` with no Kafka. This page documents only the optional `integration/publish.py` Kafka publisher. Submodules now live in `vendors/synthosec` and `vendors/cloudguardian`; `scripts/connect-repos.ps1` only initialises them.

## Repositories
- SynthoSec: https://github.com/riagupta240619/Synthetic-Log-generator
- CloudGuardian fork: https://github.com/riagupta240619/Cloud_Gaurdian

Run `powershell -ExecutionPolicy Bypass -File scripts/connect-repos.ps1` from a cloned CloudLoom checkout. This changes only your local working tree. Review the two linked repositories and commit `.gitmodules` and the submodule pointers to CloudLoom. Git submodules are not added by merely cloning CloudLoom until these commands have run.

## Start and configure
1. Start your local Kafka broker using the CloudGuardian Docker Compose file. Its current broker advertises `localhost:9092`, which is suitable for a host-run Python publisher, not container-to-container communication. Do not launch two Kafka brokers simultaneously.
2. Start OpenSearch and CloudGuardian as documented in the fork. Set CloudGuardian `KAFKA_TOPIC=cloud_logs` and `KAFKA_BOOTSTRAP_SERVERS=localhost:9092` for a **host-run** backend. Dockerized backends require an internal broker listener, which must be configured separately.
3. Start SynthoSec on an independent host port (the default backend is 8000); CloudGuardian backend must use a different host port.
4. Configure CloudLoom `.env` as `SYNTHOSEC_URL=http://localhost:8000`, `KAFKA_BOOTSTRAP=localhost:9092`, and `KAFKA_TOPIC=cloud_logs`. Only use `cloud_logs` on an isolated local test environment. Keep `cloudloom_test` as the safer default until you confirm the consumer topic.
5. In SynthoSec generate an AWS-shaped dataset. Retrieve its dataset ID from the SynthoSec UI/API.
6. Run `python -m integration.publish DATASET_ID` to generate `output/synthetic.jsonl` without publishing.
7. Inspect event metadata, then run `python -m integration.publish DATASET_ID --publish`.
8. Check Kafka consumer logs, CloudGuardian events and OpenSearch, and validate synthetic provenance. CloudGuardian's current pipeline may drop source metadata before persistence; verify and patch your fork before relying on dashboard separation.

## Important limitations
- CloudGuardian license not found. Verify permission with the author before redistribution or deployment.
- No AWS resources or paid services are provisioned.
- No real attack simulation is performed.
- Current CloudGuardian processor logs indexing errors and continues; its consumer may commit an event even if persistence failed. Harden before production.
- Current consumer processing isn't full at-least-once safe across partition-level commits; verify deduplication.
- Treat the local Kafka/OpenSearch configuration as development only.
