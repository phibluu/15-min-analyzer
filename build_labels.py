"""
Add neighbourhood name labels to data.json, in the same world px as the roads.

Usage:
  python3 build_labels.py data.json labels.json

labels.json: Overpass `out center tags` of place=suburb|neighbourhood|quarter in the bbox

Adds to data.json:
  labels: [{ name, x, y, size }]   size: "large" (districts like York) or "small" (neighbourhoods)
"""
import json, math, sys

data_path, labels_path = sys.argv[1:3]
data = json.load(open(data_path))
S, W, N, E = data["meta"]["bbox"]
WIDTH, HEIGHT = data["meta"]["width"], data["meta"]["height"]

def merc(lat, lon):
    return math.radians(lon), math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
mx0, my0 = merc(N, W)
mx1, _ = merc(S, E)
scale = WIDTH / (mx1 - mx0)

labels, seen = [], set()
for e in json.load(open(labels_path))["elements"]:
    point = e if e["type"] == "node" else e.get("center")
    if not point:
        continue
    name = e["tags"]["name"]
    if name in seen:
        continue  # same place mapped twice (node + area)
    mx, my = merc(point["lat"], point["lon"])
    x, y = (mx - mx0) * scale, (my0 - my) * scale
    if not (0 <= x <= WIDTH and 0 <= y <= HEIGHT):
        continue
    seen.add(name)
    size = "large" if e["tags"]["place"] == "suburb" else "small"
    labels.append({"name": name, "x": round(x, 1), "y": round(y, 1), "size": size})

# District-level names. OSM only marks York and East York at this level inside
# the box, so the rest are placed by hand (a central point of each area that
# falls inside the box).
DISTRICTS = [
    ("Downtown Toronto", 43.6535, -79.3840),
    ("Midtown", 43.7050, -79.3980),
    ("Etobicoke", 43.6450, -79.5080),
    ("North York", 43.7380, -79.4350),
    ("Scarborough", 43.7150, -79.2600),
]
for name, lat, lon in DISTRICTS:
    mx, my = merc(lat, lon)
    labels.append({"name": name, "x": round((mx - mx0) * scale, 1), "y": round((my0 - my) * scale, 1), "size": "large"})

# large first, so they win when labels overlap
labels.sort(key=lambda l: l["size"] != "large")
data["labels"] = labels
json.dump(data, open(data_path, "w"), separators=(",", ":"))
print(f"labels: {len(labels)}")
