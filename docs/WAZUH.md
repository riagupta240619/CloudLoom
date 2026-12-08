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


## Local pull connector (new, draft)

An existing Wazuh agent enrolled with your own manager can collect CloudLoom
datasets without exposing the manager API or storing its password in CloudLoom.
Run the connector on the local CloudLoom host or an authorized loopback tunnel
endpoint with the enrolled agent. Use a private spool directory on a filesystem
supporting hard links. The current CloudLoom API has no login: never expose it
to a shared network or use this as a hosted multi-user service.

From the repository root, with CloudLoom running:

```powershell
python integration/wazuh_pull.py --spool ./wazuh-spool --origin real_aws --interval 60
```

For a dedicated, authorized test Wazuh installation, select `--origin synthetic`
instead. The `both` option produces separate origin directories; do not monitor
synthetic files with production response automation. Omit the interval for one
pass; use `--dataset DATASET_ID` to select an older dataset explicitly.

Configure the existing agent's localfile JSON collection using the absolute
path to the selected origin directory, for example:

```xml
<localfile>
  <location>/absolute/private/wazuh-spool/real_aws/*.jsonl</location>
  <log_format>json</log_format>
  <only-future-events>no</only-future-events>
</localfile>
```

Use the actual host path (Windows paths are supported by the Wazuh agent).
Ensure that only the connector and authorized agent can access the spool files;
grant the agent read access where necessary. Validate the configuration and
restart the agent following the official Wazuh documentation:
https://documentation.wazuh.com/current/user-manual/reference/ossec-conf/localfile.html

The connector validates each manifest SHA-256 and event count, rejects invalid
provenance, and atomically publishes one immutable JSONL file per dataset and
origin. Existing identical files are skipped. Keep published files to retain
this checkpoint; deleting files can cause replay. A changed dataset is refused
rather than silently overwritten. The existing dataset list returns at most
200 recent IDs, so use explicit IDs to recover older datasets.

A published file is not an acknowledgement from the Wazuh analysis engine.
Confirm actual receipt and decoder/rule behavior in your Wazuh instance.
This draft provides file handoff, not Wazuh alert synchronization, a hosted
credential-based connection, raw unredacted telemetry, or tenant isolation.
