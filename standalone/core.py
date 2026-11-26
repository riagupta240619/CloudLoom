import uuid
from datetime import datetime, timezone

def generate(count, scenario):
    if not 1 <= count <= 1000 or scenario not in ("routine", "denied"):
        raise ValueError("Invalid generation parameters")
    dataset = str(uuid.uuid4())
    return [{"eventID": str(uuid.uuid4()), "eventTime": datetime.now(timezone.utc).isoformat(),
             "eventSource": "iam.amazonaws.com", "eventName": "GetUser",
             "awsRegion": "ap-south-1", "sourceIPAddress": "192.0.2.10",
             "userIdentity": {"type": "IAMUser", "userName": "demo"},
             **({"errorCode": "AccessDenied"} if scenario == "denied" else {}),
             "metadata": {"origin": "cloudloom", "synthetic": True, "dataset_id": dataset}}
            for _ in range(count)]

def classify(event):
    return ("review", "Access denied; investigate context") if event.get("errorCode") else ("informational", "Routine event")
