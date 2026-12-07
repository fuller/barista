from math import cos, pi, sin
from pathlib import Path

import bpy


OUTPUT = Path(__file__).resolve().parents[1] / "public" / "assets" / "drinks"
BOTTOM_RADIUS = 0.34
TOP_RADIUS = 0.46


def material(name, color, alpha, roughness):
    result = bpy.data.materials.new(name)
    result.use_nodes = True
    result.diffuse_color = (*color, alpha)
    result.surface_render_method = "BLENDED"
    shader = result.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Alpha"].default_value = alpha
    shader.inputs["Roughness"].default_value = roughness
    return result


def lathe(name, profile, segments, half, finish):
    sweep = pi if half else 2 * pi
    columns = segments + 1 if half else segments
    vertices = [
        (radius * cos(sweep * index / segments), radius * sin(sweep * index / segments), height)
        for radius, height in profile
        for index in range(columns)
    ]
    faces = []
    for ring in range(len(profile)):
        next_ring = (ring + 1) % len(profile)
        for index in range(segments):
            next_index = (index + 1) % columns
            faces.append((
                ring * columns + index,
                ring * columns + next_index,
                next_ring * columns + next_index,
                next_ring * columns + index,
            ))
    if half:
        faces.append(tuple(ring * columns for ring in range(len(profile))))
        faces.append(tuple(ring * columns + columns - 1 for ring in range(len(profile) - 1, -1, -1)))

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(finish)
    for polygon in mesh.polygons:
        polygon.use_smooth = polygon.index < len(profile) * segments


def export_cup(kind, thickness, tint, roughness):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    wall = material("Cutaway glass", tint, 0.19, roughness)
    edge = material("Glass edges", tint, 0.52, roughness)
    lathe("CupWall", [
        (BOTTOM_RADIUS + thickness, 0),
        (TOP_RADIUS + thickness, 1),
        (TOP_RADIUS, 1),
        (BOTTOM_RADIUS, 0),
    ], 24, True, wall)
    lathe("CupRim", [
        (TOP_RADIUS + thickness, 0.978),
        (TOP_RADIUS + thickness + 0.009, 0.989),
        (TOP_RADIUS + thickness, 1.005),
        (TOP_RADIUS + 0.002, 1.005),
        (TOP_RADIUS - 0.003, 0.992),
        (TOP_RADIUS + 0.001, 0.978),
    ], 48, False, edge)
    lathe("CupBase", [
        (BOTTOM_RADIUS - 0.006, -0.045),
        (BOTTOM_RADIUS + thickness, -0.028),
        (BOTTOM_RADIUS + thickness, 0),
        (BOTTOM_RADIUS - 0.012, 0),
        (BOTTOM_RADIUS - 0.020, -0.023),
        (BOTTOM_RADIUS - 0.020, -0.041),
    ], 48, False, edge)
    bpy.ops.export_scene.gltf(
        filepath=str(OUTPUT / f"cup-{kind}.glb"), export_format="GLB", export_texcoords=False,
    )


OUTPUT.mkdir(parents=True, exist_ok=True)
export_cup("hot", 0.025, (0.91, 0.86, 0.79), 0.22)
export_cup("iced", 0.014, (0.76, 0.87, 0.91), 0.15)
