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


## Personal workspace mode

With the personal Compose overlay active, open **Integrations** and create
a read-only connector token for real AWS or synthetic logs. A separate token
and dedicated spool directory should be used for each workspace and origin.
Do not put synthetic files into a production auto-response environment.

On the machine with your own enrolled Wazuh agent, obtain the two connector
scripts from the repository (`integration/wazuh_personal.py` and
`integration/wazuh_pull.py`). Set the secret token using a private environment
or service secret store. Run:

```powershell
python integration/wazuh_personal.py --url http://localhost:8080 --spool ./wazuh-spool --interval 60
```

For remote CloudLoom use the actual HTTPS origin instead. Plain HTTP is only
accepted for loopback. The client rejects redirects and verifies TLS normally.
Configure the agent to collect the matching origin directory with the localfile
configuration above. The client scans paginated datasets and verifies each
manifest and origin before atomically writing files. Keep spool files to
prevent repeat publication; do not share the spool across users. If a
reconciled dataset changes after publication, the connector refuses to
overwrite it; review and perform controlled replay as appropriate.

Revoke or rotate the token from CloudLoom Integrations at any time.
No manager passwords or public Wazuh manager ports are needed.
This is one-way delivery; manager receipt and alert generation require
live validation in Wazuh.


The personal connector now sends a checksum-bound staging acknowledgement
after writing or verifying an existing immutable file. The Integrations
page shows staged dataset and event counts for each token's origin.
A duplicate acknowledgement does not increment counts. These are historical
staging receipts, not manager-confirmed delivery or Wazuh alert counts.
