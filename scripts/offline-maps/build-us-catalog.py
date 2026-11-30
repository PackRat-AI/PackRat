"""Build verified PMTiles shards from Census state and equivalent boundaries."""
import argparse
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import fcntl
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET
from zipfile import ZipFile

KML = {"k": "http://www.opengis.net/kml/2.2"}
CENSUS = "https://www2.census.gov/geo/tiger/GENZ2025/kml/cb_2025_us_state_500k.zip"
ATTRIBUTION = "© OpenStreetMap contributors · Protomaps · ESA WorldCover (CC BY 4.0)"
EXPECTED = frozenset(
    "AK AL AR AS AZ CA CO CT DC DE FL GA GU HI IA ID IL IN KS KY LA MA MD ME MI MN MO "
    "MP MS MT NC ND NE NH NJ NM NV NY OH OK OR PA PR RI SC SD TN TX UT VA VI VT WA WI WV WY".split()
)
ARCHIVE_INTEGRITY = Path(__file__).with_name("archive-integrity.ts")


def run(*args):
    result = subprocess.run(args, capture_output=True, text=True, check=False)
    if result.returncode:
        raise RuntimeError(f"{args[0]} failed: {result.stderr.strip() or result.stdout.strip()}")
    return result.stdout, result.stderr


def polygon_coordinates(polygon):
    rings = []
    for item in polygon.findall("k:outerBoundaryIs", KML) + polygon.findall("k:innerBoundaryIs", KML):
        coordinates = item.findtext("k:LinearRing/k:coordinates", namespaces=KML)
        ring = [list(map(float, point.split(",")[:2])) for point in (coordinates or "").split()]
        if len(ring) < 4 or ring[0] != ring[-1]:
            raise ValueError("Census polygon contains an invalid ring")
        if any(abs(left[0] - right[0]) > 180 for left, right in zip(ring, ring[1:])):
            raise ValueError("Census polygon needs antimeridian normalization")
        rings.append(ring)
    if not rings:
        raise ValueError("Census polygon has no rings")
    return rings


def read_regions(census_path):
    with ZipFile(census_path) as archive:
        kml_files = [name for name in archive.namelist() if name.endswith(".kml")]
        if len(kml_files) != 1:
            raise ValueError("Expected a single state boundary KML in the Census ZIP")
        root = ET.fromstring(archive.read(kml_files[0]))
    regions = {}
    for place in root.findall(".//k:Placemark", KML):
        data = {item.get("name"): item.text for item in place.findall(".//k:SimpleData", KML)}
        code = data["STUSPS"]
        if code in regions:
            raise ValueError(f"Duplicate Census state or equivalent: {code}")
        regions[code] = (
            data["NAME"],
            [polygon_coordinates(polygon) for polygon in place.findall(".//k:Polygon", KML)],
        )
    if set(regions) != EXPECTED:
        raise ValueError(f"Unexpected Census jurisdictions: missing {sorted(EXPECTED - regions.keys())}")
    for code, (name, polygons) in sorted(regions.items()):
        if code != "AK":
            yield code.lower(), name, polygons
            continue
        yield "ak", name, [polygon for polygon in polygons if polygon[0][0][0] < 0]
        yield "ak-aleutians-east", "Alaska (western Aleutians)", [
            polygon for polygon in polygons if polygon[0][0][0] >= 0
        ]


def bounds_of(polygons):
    points = [point for polygon in polygons for point in polygon[0]]
    xs, ys = zip(*points)
    return [min(xs), min(ys), max(xs), max(ys)]


def atomic_json(path, content):
    pending = path.with_suffix(".pending")
    pending.write_text(json.dumps(content, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    pending.replace(path)


def build_region(region, *, output, source, archive_origin, max_zoom):
    region_id, name, polygons = region
    receipt = output / "receipts" / f"{region_id}.json"
    if receipt.exists():
        entry = json.loads(receipt.read_text(encoding="utf-8"))
        archive_info = entry["archive"]
        digest = archive_info["sha256"]
        if not re.fullmatch(r"[a-f0-9]{64}", digest):
            raise ValueError(f"Invalid saved receipt for {region_id}")
        existing = output / "archives" / f"{digest}.pmtiles"
        integrity, _ = run("bun", str(ARCHIVE_INTEGRITY), str(existing))
        integrity = json.loads(integrity)
        if (integrity["bytes"], integrity["sha256"]) != (archive_info["bytes"], digest):
            raise ValueError(f"Saved archive for {region_id} no longer matches its receipt")
        print(f"{region_id}: reused {integrity['bytes']:,} verified bytes", flush=True)
        return entry
    with TemporaryDirectory(prefix=f"{region_id}-", dir=output) as temp:
        work = Path(temp)
        region_file = work / "region.geojson"
        region_file.write_text(json.dumps({
            "type": "Feature", "properties": {},
            "geometry": {"type": "MultiPolygon", "coordinates": polygons},
        }))
        archive = work / "region.pmtiles"
        run("pmtiles", "extract", source, str(archive), f"--region={region_file}",
            f"--maxzoom={max_zoom}", "--download-threads=4")
        stdout, stderr = run("pmtiles", "verify", str(archive))
        if re.search(r"\bInvalid:", stdout + stderr, re.IGNORECASE):
            raise ValueError(f"{region_id} has an archive verification warning")
        metadata, _ = run("pmtiles", "show", str(archive), "--metadata")
        layers = {layer["id"] for layer in json.loads(metadata).get("vector_layers", [])}
        if not {"roads", "water", "landcover"} <= layers:
            raise ValueError(f"{region_id} is missing required vector source layers")
        integrity, _ = run("bun", str(ARCHIVE_INTEGRITY), str(archive))
        integrity = json.loads(integrity)
        filename = f'{integrity["sha256"]}.pmtiles'
        archive.replace(output / "archives" / filename)
    print(f"{region_id}: {integrity['bytes']:,} bytes", flush=True)
    entry = {
        "id": region_id,
        "name": name,
        "bounds": bounds_of(polygons),
        "archive": {
            "url": f"{archive_origin}/archives/{filename}",
            "bytes": integrity["bytes"],
            "sha256": integrity["sha256"],
            "attribution": ATTRIBUTION,
        },
    }
    atomic_json(receipt, entry)
    return entry


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("census_zip", type=Path)
    parser.add_argument("snapshot", help="Protomaps build date, YYYYMMDD")
    parser.add_argument("output", type=Path, help="New output directory")
    parser.add_argument("archive_origin", help="HTTPS directory for published artifacts")
    parser.add_argument("--local-planet", type=Path, help="Retained copy of the upstream snapshot")
    parser.add_argument("--max-zoom", type=int, default=8, choices=range(0, 16), metavar="0..15")
    parser.add_argument("--jobs", type=int, default=2, choices=range(1, 9), metavar="1..8")
    parser.add_argument("--resume", action="store_true", help="Reuse compatible, verified staged shards")
    parser.add_argument("--regions", nargs="+", help="Build specific shard IDs instead of the full set")
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9]{8}", args.snapshot):
        parser.error("Snapshot must be YYYYMMDD")
    origin = urlsplit(args.archive_origin)
    if origin.scheme != "https" or not origin.hostname or origin.username or origin.query or origin.fragment:
        parser.error("Archive origin must be a plain HTTPS URL")
    regions = list(read_regions(args.census_zip))
    if args.regions:
        requested = set(args.regions)
        regions = [region for region in regions if region[0] in requested]
        if {region[0] for region in regions} != requested:
            parser.error("Unknown shard ID")
    output = args.output.resolve()
    output.mkdir(exist_ok=args.resume)
    source = f"https://build.protomaps.com/{args.snapshot}.pmtiles"
    actual_source = str(args.local_planet.resolve(strict=True)) if args.local_planet else source
    if args.local_planet:
        stat = args.local_planet.stat()
        input_identity = [actual_source, stat.st_size, stat.st_mtime_ns]
    else:
        input_identity = [source]
    provenance = {
        "source": source,
        "boundaries": CENSUS,
        "boundariesSha256": hashlib.sha256(args.census_zip.read_bytes()).hexdigest(),
        "maxZoom": args.max_zoom,
        "nationwide": not args.regions,
        "pmtiles": run("pmtiles", "version")[0].strip(),
    }
    settings = {
        "provenance": provenance,
        "inputIdentity": input_identity,
        "origin": args.archive_origin.rstrip("/"),
        "regionIds": [region[0] for region in regions],
    }
    with (output / ".build.lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        marker = output / "build-settings.json"
        if marker.exists():
            if json.loads(marker.read_text(encoding="utf-8")) != settings:
                raise ValueError("Existing build settings differ; choose a new output directory")
        elif any(path != output / ".build.lock" for path in output.iterdir()):
            raise ValueError("Output directory contains files without build settings")
        else:
            atomic_json(marker, settings)
        (output / "archives").mkdir(exist_ok=True)
        (output / "receipts").mkdir(exist_ok=True)
        with ThreadPoolExecutor(max_workers=args.jobs) as executor:
            entries = list(executor.map(
                lambda region: build_region(
                    region, output=output, source=actual_source,
                    archive_origin=settings["origin"], max_zoom=args.max_zoom,
                ),
                regions,
            ))
        import_receipts = output / "import-receipts"
        import_receipts.mkdir(exist_ok=True)
        for entry in entries:
            archive = entry["archive"]
            atomic_json(import_receipts / f"{entry['id']}.json", {
                "name": entry["name"],
                "attribution": archive["attribution"],
                "integrity": {
                    "format": "pmtiles-v3",
                    "bytes": archive["bytes"],
                    "sha256": archive["sha256"],
                },
            })
        catalog = {
            "schemaVersion": 1,
            "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
            "regions": entries,
            "provenance": provenance,
        }
        atomic_json(output / "catalog.json", catalog)



if __name__ == "__main__":
    main()
