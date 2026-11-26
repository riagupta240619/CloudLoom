import argparse
import json
import os
from pathlib import Path
from urllib.parse import quote
import requests
from dotenv import load_dotenv
from .schema import adapt

def main():
    load_dotenv()
    parser = argparse.ArgumentParser()
    parser.add_argument("dataset_id")
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    base = os.getenv("SYNTHOSEC_URL", "http://localhost:8000").rstrip("/")
    key = os.getenv("SYNTHOSEC_API_KEY")
    response = requests.get(f"{base}/datasets/{quote(args.dataset_id, safe='')}/export", params={"format": "ndjson"}, headers={"X-API-KEY": key} if key else {}, timeout=60)
    response.raise_for_status()
    events = [adapt(json.loads(line), args.dataset_id) for line in response.text.splitlines() if line.strip()]
    if not events:
        raise ValueError("Empty dataset")
    Path("output").mkdir(exist_ok=True)
    Path("output/synthetic.jsonl").write_text("".join(json.dumps(e)+"\n" for e in events), encoding="utf-8")
    if not args.publish:
        print(f"Validated {len(events)} events; dry run only")
        return
    from confluent_kafka import Producer
    producer = Producer({"bootstrap.servers": os.getenv("KAFKA_BOOTSTRAP", "localhost:9092"), "enable.idempotence": True, "message.timeout.ms": 30000})
    topic = os.getenv("KAFKA_TOPIC", "cloudloom_test")
    failures = []
    def delivered(error, message):
        if error is not None:
            failures.append(str(error))
    for event in events:
        while True:
            try:
                producer.produce(topic, key=event["eventID"], value=json.dumps(event), on_delivery=delivered)
                break
            except BufferError:
                producer.poll(1)
        producer.poll(0)
    pending = producer.flush(35)
    if pending or failures:
        raise RuntimeError(f"Delivery incomplete: {pending} pending, {len(failures)} failed")
    print(f"Delivered {len(events)} events to {topic}")

if __name__ == "__main__":
    main()
