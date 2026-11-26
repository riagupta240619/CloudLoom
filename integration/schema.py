import hashlib
import json

def adapt(record, dataset_id):
    if not isinstance(record, dict):
        raise ValueError("Expected JSON object")
    for field in ("eventTime", "eventSource", "eventName"):
        if not isinstance(record.get(field), str) or not record[field]:
            raise ValueError(f"Missing AWS field: {field}")
    result = dict(record)
    identity = json.dumps(record, sort_keys=True, separators=(",", ":"))
    result["eventID"] = str(record.get("eventID") or record.get("id") or hashlib.sha256((dataset_id + identity).encode()).hexdigest())
    result["metadata"] = {"origin": "synthosec", "synthetic": True, "dataset_id": dataset_id}
    return result
