# Volt API from Python 3 (requests). VOLT_API_KEY is optional.
import os
import requests

BASE = "https://api.volt3.io/v1"
HEADERS = {"x-api-key": os.environ["VOLT_API_KEY"]} if os.environ.get("VOLT_API_KEY") else {}

def get(path, **params):
    r = requests.get(f"{BASE}{path}", params=params, headers=HEADERS, timeout=10)
    body = r.json()
    if not r.ok:
        raise RuntimeError(f"{r.status_code} {body['error']['code']}: {body['error']['message']}")
    return body

top = get("/collections", window="24h", limit=5)
for c in top["data"]:
    print(c["id"], c["floor_all_in_sol"], c["volume_sol"]["24h"])

first = top["data"][0]["id"]
history = get(f"/collections/{first}/history", hours=24)
print(len(history["points"]), "points; latest floor", history["points"][-1]["floor_all_in_sol"])
