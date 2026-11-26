# CloudLoom

Standalone local security telemetry lab. The default application does not require SynthoSec, CloudGuardian, AWS, or Kafka.

## Start

```sh
docker compose up --build -d
```

Open http://localhost:8080. Generate routine or denied-request synthetic fixtures, inspect results and export JSONL. All records are synthetic; no AWS calls are made. SQLite data persists in a named Docker volume.

## Tests

```sh
python -m unittest discover -s tests
```

## Scope
The standalone MVP uses FastAPI, a native HTML dashboard and SQLite. It has basic per-event review classification, not the original advanced engines, correlation or incident management. Local use only; no authentication yet. AWS collection, Kafka, MongoDB, OpenSearch, React and XDR delivery remain future work. No cloud resources are provisioned.

Legacy optional integration adapters are retained under integration/ and scripts/; they are not necessary for the standalone application. Original repositories remain unchanged.
