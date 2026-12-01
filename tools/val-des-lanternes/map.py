"""Render the atlas from the same tile heights and roads used by the game."""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw


def build(folder):
    meta = json.loads((folder / "world.json").read_text(encoding="utf-8"))
    graph = json.loads((folder / "graph.json").read_text(encoding="utf-8"))
    bounds = meta["bounds"]
    x0, z0 = bounds["minX"], bounds["minZ"]
    extent_x, extent_z = bounds["maxX"] - x0, bounds["maxZ"] - z0
    width = 1120
    height = round(width * extent_z / extent_x)
    terrain = Image.new("I", (extent_x // 10 + 1, extent_z // 10 + 1))
    water, forests, fields, buildings = [], [], [], []

    for tile in meta["tiles"]:
        tile_id = tile["id"]
        geom = json.loads((folder / "tiles" / f"{tile_id}.json").read_text(encoding="utf-8"))
        raw = (folder / "tiles" / f"{tile_id}.lo.u16").read_bytes()
        samples = Image.frombytes("I;16", (51, 51), raw).convert("I")
        terrain.paste(samples, ((geom["bounds"]["minX"] - x0) // 10, (geom["bounds"]["minZ"] - z0) // 10))
        water.extend(geom["water"])
        forests.extend(geom["forests"])
        fields.extend(geom["fields"])
        buildings.extend(geom["buildings"])

    def project(x, z):
        return (x - x0) * width / extent_x, (z - z0) * height / extent_z

    def polygons(areas, ink):
        for area in areas:
            for ring in area["rings"][:1]:
                draw.polygon([project(x, z) for x, z in zip(ring[::2], ring[1::2])], fill=ink)

    colour = Image.new("RGB", (width, height))
    draw = ImageDraw.Draw(colour)
    draw.rectangle((0, 0, width, height), fill="#abb082")
    polygons(fields, "#c8bc89")
    polygons(forests, "#748768")
    terrain = terrain.resize((width, height), Image.Resampling.BILINEAR)
    heights = terrain.load()
    pixels = colour.load()
    for v in range(height):
        for u in range(width):
            elev = 230 + heights[u, v] * 0.02
            rock = max(0, min(0.9, (elev - 440) / 232))
            gradient = (heights[min(u + 3, width - 1), v] - heights[max(u - 3, 0), v]
                        + heights[u, min(v + 3, height - 1)] - heights[u, max(v - 3, 0)])
            shade = max(-32, min(22, -gradient * 0.14))
            line = -12 if elev > 270 and elev % 25 < 0.75 else 0
            grain = ((u * 73856093 ^ v * 19349663) % 7 - 3) * 0.65
            pixels[u, v] = tuple(max(0, min(255, round(c + (r - c) * rock + shade + line + grain)))
                                  for c, r in zip(pixels[u, v], (184, 176, 157)))
    polygons(water, "#408994")
    for building in buildings:
        pts = building["pts"]
        draw.polygon([project(x, z) for x, z in zip(pts[::2], pts[1::2])], fill="#975f49")
    for index, edge in enumerate(graph["edges"]):
        pts = edge["pts"]
        line = [project(x, z) for x, z in zip(pts[::3], pts[2::3])]
        fill = "#cc5c3c" if index == 3 else "#ece0b9" if index < 3 or index == 7 else "#cde8e3"
        draw.line(line, fill="#514936", width=6, joint="curve")
        draw.line(line, fill=fill, width=3, joint="curve")

    colour.save(folder / "carte.png", optimize=True)
    thumb = colour.resize((672, round(height * 0.6)), Image.Resampling.LANCZOS)
    thumb.save(folder / "vignette.png", optimize=True)


if __name__ == "__main__":
    build(Path(sys.argv[1]))
