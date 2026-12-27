"""Blender-only entry point. Geometry imported, not reconstructed."""
import math
import sys

import bpy
from mathutils import Vector

source, output, preset = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
scene = bpy.context.scene
meshes = [obj for obj in scene.objects if obj.type == "MESH" and len(obj.data.polygons)]
if not meshes:
    raise RuntimeError("No renderable mesh")
bpy.context.view_layer.update()
corners = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
low = Vector(tuple(min(p[i] for p in corners) for i in range(3)))
high = Vector(tuple(max(p[i] for p in corners) for i in range(3)))
center = (low + high) / 2
span = (high - low).length
if not math.isfinite(span) or span <= 1e-12:
    raise RuntimeError("Invalid model bounds")
# Normalize the whole model for consistent lighting, preserving its relative geometry.
roots = [obj for obj in scene.objects if obj.parent is None]
for obj in roots:
    obj.location = (obj.location - center) / span
    obj.scale /= span
bpy.context.view_layer.update()
for obj in list(scene.objects):
    if obj.type in {"CAMERA", "LIGHT"}:
        bpy.data.objects.remove(obj, do_unlink=True)

target = Vector((0, 0, 0))
bpy.ops.object.camera_add(location=(1.6, -2.0, 1.35))
camera = bpy.context.object
camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
camera.data.type = "ORTHO"
camera.data.ortho_scale = 1.48
camera.data.clip_start = 0.001
scene.camera = camera

def area(name, pos, power, size):
    data = bpy.data.lights.new(name, "AREA")
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = pos
    obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()
    data.energy = power
    data.shape = "DISK"
    data.size = size

area("Key", (1.4, -1.8, 2.4), 95, 2.2)
area("Fill", (-2, -0.3, 1.4), 45, 1.9)
area("Rim", (0.4, 2, 1.8), 105, 1.2)
scene.world = bpy.data.worlds.new("Studio")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.65, 0.72, 0.82, 1)
scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.28
bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, (low.z-center.z)/span - 0.015))
ground = bpy.context.object
mat = bpy.data.materials.new("Studio ground")
mat.use_nodes = True
mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.25, 0.31, 0.37, 1) if preset != "technical_white" else (0.85, 0.85, 0.85, 1)
mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.82
ground.data.materials.append(mat)

# CPU Cycles works headlessly without a paid GPU. Geometry and imported materials remain intact.
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 12 if preset == "preview_low" else 24
import _cycles
scene.cycles.use_denoising = bool(getattr(_cycles, "with_openimagedenoise", False))
scene.cycles.max_bounces = 5
scene.render.threads_mode = "FIXED"
scene.render.threads = 2
scene.render.resolution_x = 800 if preset == "preview_low" else 1200
scene.render.resolution_y = 600 if preset == "preview_low" else 900
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = output
scene.view_settings.view_transform = "AgX"
bpy.ops.render.render(write_still=True)
