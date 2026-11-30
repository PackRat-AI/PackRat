"""Build a local Valhalla graph and optionally verify a pedestrian route."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess


def digest(path):
    with path.open("rb") as data:
        return hashlib.file_digest(data, "sha256").hexdigest()


def pedestrian_route(configuration, coordinates):
    from valhalla import Actor

    config = json.loads(configuration.read_text(encoding="utf-8"))
    config["mjolnir"].pop("tile_dir", None)
    locations = [dict(lat=coordinates[index], lon=coordinates[index + 1]) for index in (0, 2)]
    result = Actor(config).route({"costing": "pedestrian", "locations": locations})
    trip = result["trip"]
    if trip["status"] or not trip["legs"] or not trip["legs"][0]["maneuvers"]:
        raise ValueError(f"Pedestrian route verification failed: {trip['status_message']}")
    return {"lengthKm": trip["summary"]["length"], "seconds": trip["summary"]["time"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("osm_pbf", type=Path)
    parser.add_argument("output", type=Path, help="New output directory")
    parser.add_argument("--source", required=True, help="Origin of the exact OSM PBF snapshot")
    parser.add_argument("--smoke", help="Verify a pedestrian route: start_lat,start_lon,end_lat,end_lon")
    args = parser.parse_args()
    points = None
    if args.smoke:
        try:
            start_lat, start_lon, end_lat, end_lon = map(float, args.smoke.split(","))
            points = [start_lat, start_lon, end_lat, end_lon]
            if not all(-90 <= points[i] <= 90 and -180 <= points[i + 1] <= 180 for i in (0, 2)):
                raise ValueError
        except ValueError:
            parser.error("Expected two valid latitude/longitude pairs")
    input_file = args.osm_pbf.resolve(strict=True)
    input_digest = digest(input_file)
    output = args.output.resolve()
    output.mkdir()
    tiles = output / "tiles"
    archive = output / "valhalla_tiles.tar"
    configuration = output / "valhalla.json"
    with configuration.open("w", encoding="utf-8") as handle:
        subprocess.run([
            "valhalla_build_config", "--mjolnir-tile-dir", str(tiles),
            "--mjolnir-tile-extract", str(archive),
        ], stdout=handle, check=True)
    subprocess.run(["valhalla_build_tiles", "-j", "4", "-c", str(configuration), str(input_file)], check=True)
    subprocess.run(["valhalla_build_extract", "-c", str(configuration)], check=True)
    if digest(input_file) != input_digest:
        raise ValueError("OSM source changed during the build")
    receipt = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": args.source,
        "sourceSha256": input_digest,
        "archive": archive.name,
        "archiveBytes": archive.stat().st_size,
        "archiveSha256": digest(archive),
        "verifiedPedestrianRoute": pedestrian_route(configuration, points) if points else None,
        "attribution": "© OpenStreetMap contributors",
        "motorizedAccessVerified": False,
    }
    (output / "receipt.json").write_text(json.dumps(receipt, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(receipt, indent=2))


if __name__ == "__main__":
    main()
