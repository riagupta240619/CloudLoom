# Wazuh integration and JSONL delivery

CloudLoom exports each dataset in **UTF-8 JSONL**: one JSON object per line, including the preserved native AWS event fields and an explicit source-provenance object.

For each dataset obtain:
- `GET /api/datasets/{id}/download`: event records;
- `GET /api/datasets/{id}/manifest`: dataset ID, mode, creation timestamp, origins, event count, UTC time range, schema version and SHA-256.

**Important:** Wazuh rule matching depends on field names, decoder and manager version. JSONL being valid JSON is not sufficient to guarantee a Wazuh detection.

## Receiving-team validation

1. Agree the target Wazuh version and required event schema/field mappings.
2. Download a small synthetic AWS dataset and a separate approved genuine CloudTrail dataset.
3. Verify the line count and manifest hash before import.
4. Pass a representative one-line event to the receiving Wazuh team's `wazuh-logtest` utility.
5. Confirm extracted `eventName`, `eventTime`, `eventSource`, `userIdentity`, and `metadata.origin` and the desired decoder/rule mapping.
6. Keep generated test events clearly tagged synthetic. Evaluate whether an alert fired against the agreed reference fixtures, not whether arbitrary records are inherently hostile.
7. Only after approval consider an automated handoff using the private S3 export/presigned URLs or the receiving team's existing import method.

CloudLoom **does not** embed a Wazuh manager. Live Wazuh ingestion, rule development and acceptance test results require access to the receiving system and have not been verified here.
