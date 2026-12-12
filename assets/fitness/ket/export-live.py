"""Export the live mascot and a reference for the renderer benchmark.

blender -b assets/fitness/ket/ket.blend -P assets/fitness/ket/export-live.py -- OUTPUT
Run optimize.mjs with the resulting JSON to select and publish a mesh.
The live face is drawn by ket-shaders.ts. Run render-watch.mjs --stills
with Bun to refresh all six poses after changing the mesh or face.
"""

import argparse
import json
from math import sin
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

UNIT = 8192
# Limits in ket-live.ts include both idle movement and pointer tracking.
MOTION_LIMITS = {"yaw": 0.205, "pitch": 0.11, "roll": 0.15, "lift": 0.14}


def packed(points):
    return [round(component * UNIT) for point in points for component in point]


def body_variants(body, depsgraph):
    evaluated = body.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    try:
        mesh.calc_loop_triangles()
        # The sculpt uses Z up. Centre the pivot and turn the front towards +Z.
        points = [Vector((vertex.co.x, vertex.co.z - 1.28, -vertex.co.y))
                  for vertex in mesh.vertices]
        points = [Vector(round(axis * UNIT) / UNIT for axis in point) for point in points]
        normals = [Vector((vertex.normal.x, vertex.normal.z, -vertex.normal.y))
                   for vertex in mesh.vertices]
        triangles = [tuple(triangle.vertices) for triangle in mesh.loop_triangles]
    finally:
        evaluated.to_mesh_clear()

    def compact(faces):
        vertex_map = {}
        vertices = []
        directions = []
        indices = []
        for face in faces:
            for index in face:
                if index not in vertex_map:
                    vertex_map[index] = len(vertices)
                    vertices.append(points[index])
                    directions.extend(round(axis * 127) for axis in normals[index])
                indices.append(vertex_map[index])
        return {"positions": packed(vertices), "normals": directions, "indices": indices}

    def visible(steps):
        # Split the allowed motion into cells. Bound the change in view
        # direction inside each cell. Orthographic projection ignores translation.
        angles = [MOTION_LIMITS[axis] for axis in ("yaw", "pitch", "roll")]
        half_angle = sum(angles) / steps
        travel = 2 * sin(half_angle / 2)
        samples = [[limit * ((2 * index + 1) / steps - 1)
                    for index in range(steps)] for limit in angles]
        directions = [
            (Matrix.Rotation(roll, 3, "Z") @ Matrix.Rotation(pitch, 3, "X")
             @ Matrix.Rotation(yaw, 3, "Y")).transposed() @ Vector((0, 0, 1))
            for yaw in samples[0] for pitch in samples[1] for roll in samples[2]
        ]
        faces = []
        for a, b, c in triangles:
            origin = points[a]
            normal = (points[b] - origin).cross(points[c] - origin)
            if normal.length_squared == 0:
                continue
            threshold = -normal.length * travel
            if any(normal.dot(center) >= threshold for center in directions):
                faces.append((a, b, c))
        return compact(faces)

    return {"reference": compact(triangles), "visible": visible(1), "bounded": visible(5)}


def export(output):
    body = bpy.data.objects["Bell and grip"]
    # Retain the curves at phone scale without shipping the full sculpt.
    simplify = body.modifiers.new(name="Live silhouette", type="DECIMATE")
    simplify.ratio = 0.045
    depsgraph = bpy.context.evaluated_depsgraph_get()
    # Leave space above the grip for the hop.
    projection = Matrix.Diagonal((2 / 2.80, 2 / 2.80, -0.5, 1))
    variants = body_variants(body, depsgraph)

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps({
        "unit": UNIT,
        "camera": [component for column in projection.transposed() for component in column],
        "limits": MOTION_LIMITS,
        "variants": variants,
    }, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    export(args.output)
