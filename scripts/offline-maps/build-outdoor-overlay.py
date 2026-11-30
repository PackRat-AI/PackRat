"""Extract source-preserving USFS and BLM reference overlays for offline maps."""
import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

SERVICE = "https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_02/MapServer"
VEHICLES = {
    "passengervehicle": "passengervehicle_datesopen",
    "highclearancevehicle": "highclearancevehicle_datesopen",
    "truck": "truck_datesopen",
    "bus": "bus_datesopen",
    "motorhome": "motorhome_datesopen",
    "fourwd_gt50inches": "fourwd_gt50_datesopen",
    "twowd_gt50inches": "twowd_gt50_datesopen",
    "tracked_ohv_gt50inches": "tracked_ohv_gt50_datesopen",
    "other_ohv_gt50inches": "other_ohv_gt50_datesopen",
    "atv": "atv_datesopen",
    "motorcycle": "motorcycle_datesopen",
    "otherwheeled_ohv": "otherwheeled_ohv_datesopen",
    "tracked_ohv_lt50inches": "tracked_ohv_lt50_datesopen",
    "other_ohv_lt50inches": "other_ohv_lt50_datesopen",
    "e_bike_class1": "e_bike_class1_dur",
    "e_bike_class2": "e_bike_class2_dur",
    "e_bike_class3": "e_bike_class3_dur",
}
COMMON = (
    "objectid", "globalid", "rte_cn", "id", "name", "bmp", "emp", "jurisdiction",
    "seasonal", "forestname", "districtname", "mvum_symbol_name",
    *VEHICLES, *VEHICLES.values(),
)


@dataclass(frozen=True)
class ReferenceLayer:
    key: str
    url: str
    agency: str
    geometry_types: frozenset
    fields: tuple
    id_field: str = "OBJECTID"
    stable_field: str = "GlobalID"
    where: str = "1=1"


SURFACE_MANAGEMENT_GENERALIZATION = 0.0002
BLM_SITES = "https://gis.blm.gov/natl/rest/services/recreation/BLM_Natl_Recs_pts/FeatureServer"
BLM_SITE_FIELDS = (
    "OBJECTID", "GlobalID", "FET_NAME", "FET_TYPE", "FET_SUBTYPE",
    "ADMIN_ST", "UNIT_NAME", "WEB_LINK",
)
LAYERS = {
    "mvum": (
        ReferenceLayer(
            "usfs-mvum-roads", f"{SERVICE}/1", "USDA Forest Service",
            frozenset({"LineString", "MultiLineString"}),
            (*COMMON, "routestatus", "surfacetype", "operationalmaintlevel"),
            "objectid", "globalid",
        ),
        ReferenceLayer(
            "usfs-mvum-trails", f"{SERVICE}/2", "USDA Forest Service",
            frozenset({"LineString", "MultiLineString"}),
            (*COMMON, "trailstatus", "trailsystem", "trailclass"),
            "objectid", "globalid",
        ),
    ),
    "blm-land": (
        ReferenceLayer(
            "blm-surface-management",
            "https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/Natl_BLM_SMA/FeatureServer/0",
            "Bureau of Land Management", frozenset({"Polygon", "MultiPolygon"}),
            ("OBJECTID", "SMA_ID", "ADMIN_UNIT_NAME", "ADMIN_AGENCY_CODE", "HOLD_AGENCY_CODE"),
            stable_field="SMA_ID",
        ),
    ),
    "blm-campground-boundaries": (
        ReferenceLayer(
            "blm-campground-boundary",
            "https://gis.blm.gov/natl/rest/services/recreation/BLM_Natl_Recs_poly/FeatureServer/0",
            "Bureau of Land Management", frozenset({"Polygon", "MultiPolygon"}),
            BLM_SITE_FIELDS, where="FET_SUBTYPE = 'Campground'",
        ),
    ),
    "blm-camping": tuple(
        ReferenceLayer(
            f"blm-{kind}", f"{BLM_SITES}/{layer_id}", "Bureau of Land Management",
            frozenset({"Point"}), BLM_SITE_FIELDS,
        )
        for layer_id, kind in [(2, "campground"), (3, "developed-campsite"), (4, "primitive-campsite")]
    ),
}
NOTES = {
    "mvum": "MVUM designation reference. Verify the official map and active closure orders.",
    "blm-land": "Surface management reference. Ownership or management does not establish access.",
    "blm-campground-boundaries": "Listed campground footprints. Check site access, posted rules and current status.",
    "blm-camping": "Agency-listed destinations. Check open status, access, fees and restrictions.",
}


def query(layer, **parameters):
    query_string = urlencode(parameters)
    request = Request(
        f"{layer.url}/query?{query_string}",
        headers={"User-Agent": "PackRat offline map reference builder", "Accept": "application/json"},
    )
    for attempt in range(3):
        try:
            with urlopen(request, timeout=45) as response:
                payload = json.load(response)
            break
        except (URLError, TimeoutError) as error:
            if isinstance(error, HTTPError) and error.code not in {429, 500, 502, 503, 504}:
                raise
            if attempt == 2:
                raise
            sleep(2 ** attempt)
    if "error" in payload or payload.get("exceededTransferLimit"):
        error = payload.get("error")
        raise RuntimeError(f"{layer.key} returned an error or incomplete page: {error}")
    return payload


def extract(layer, bounds):
    result = query(
        layer, f="json", where=layer.where, geometry=",".join(map(str, bounds)),
        geometryType="esriGeometryEnvelope", inSR=4326, spatialRel="esriSpatialRelIntersects",
        returnIdsOnly="true",
    )
    ids = sorted(set(result["objectIds"] or []))
    surface_options = (
        {"maxAllowableOffset": SURFACE_MANAGEMENT_GENERALIZATION, "geometryPrecision": 6}
        if layer.key == "blm-surface-management" else {}
    )
    for start in range(0, len(ids), 100):
        batch = ids[start:start + 100]
        page = query(
            layer, f="geojson", where=layer.where, objectIds=",".join(map(str, batch)),
            outFields=",".join(layer.fields), returnGeometry="true", outSR=4326,
            **surface_options,
        )
        features = page["features"]
        if len(features) != len(batch) or {feature["properties"][layer.id_field] for feature in features} != set(batch):
            raise RuntimeError(f"{layer.key} changed during extraction; retry")
        for feature in sorted(features, key=lambda item: item["properties"][layer.id_field]):
            properties = feature["properties"]
            object_id = properties[layer.id_field]
            geometry = feature.get("geometry")
            if not geometry or geometry["type"] not in layer.geometry_types:
                raise ValueError(f"Unexpected geometry for {layer.key}, ID {object_id}")
            yield {
                "type": "Feature",
                "id": f"{layer.key}:{properties.get(layer.stable_field) or object_id}",
                "geometry": geometry,
                "properties": {
                    **properties,
                    "agency": layer.agency,
                    "sourceLayer": layer.url,
                    "referenceType": layer.key,
                },
            }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("layer", choices=LAYERS)
    parser.add_argument("output", type=Path)
    parser.add_argument("--bounds", required=True, help="west,south,east,north in EPSG:4326")
    args = parser.parse_args()
    try:
        west, south, east, north = map(float, args.bounds.split(","))
        if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
            raise ValueError
    except ValueError:
        parser.error("Expected valid non-crossing longitude and latitude bounds")
    bounds = [west, south, east, north]
    started = datetime.now(timezone.utc).isoformat(timespec="seconds")
    layers = LAYERS[args.layer]
    output = {
        "type": "FeatureCollection",
        "metadata": {
            "sources": [layer.url for layer in layers],
            "retrievedAt": started,
            "requestedBounds": bounds,
            "coverage": NOTES[args.layer],
        },
    }
    if args.layer == "blm-land":
        output["metadata"]["requestedGeneralizationDegrees"] = SURFACE_MANAGEMENT_GENERALIZATION
    with NamedTemporaryFile(mode="w", dir=args.output.parent, delete=False, encoding="utf-8") as file:
        temporary = Path(file.name)
        try:
            header = json.dumps(output, ensure_ascii=False, separators=(",", ":"))
            file.write(header.removesuffix("}") + ',"features":[')
            count = 0
            for layer in layers:
                for feature in extract(layer, bounds):
                    if count:
                        file.write(",")
                    json.dump(feature, file, ensure_ascii=False, separators=(",", ":"))
                    count += 1
            file.write("]}")
            file.close()
            temporary.replace(args.output)
        finally:
            temporary.unlink(missing_ok=True)
    print(f"Wrote {count} {args.layer} reference features to {args.output}")


if __name__ == "__main__":
    main()
