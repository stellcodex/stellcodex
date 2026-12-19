"""Render orthographic views of a converted GLB inside Blender."""

import sys
from pathlib import Path

import bpy
from mathutils import Vector


def main(source: Path, output: Path) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    scene = bpy.context.scene
    corners = [
        model.matrix_world @ Vector(corner)
        for model in scene.objects
        if model.type == "MESH" and len(model.data.polygons)
        for corner in model.bound_box
    ]
    if not corners:
        raise ValueError("CAD model contains no renderable surfaces")

    low = Vector([min(point[axis] for point in corners) for axis in range(3)])
    high = Vector([max(point[axis] for point in corners) for axis in range(3)])
    center = (low + high) / 2
    diameter = (high - low).length
    if not diameter > 0:
        raise ValueError("CAD model bounds are degenerate")

    camera = bpy.data.objects.new("Preview Camera", bpy.data.cameras.new("Preview Camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.type = "ORTHO"
    camera.data.clip_start = max(diameter * 0.001, 0.000001)
    camera.data.clip_end = diameter * 5 + camera.data.clip_start

    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.resolution_percentage = 100
    scene.render.image_settings.color_mode = "RGB"
    shading = scene.display.shading
    shading.light = "STUDIO"
    shading.color_type = "SINGLE"
    shading.single_color = (0.34, 0.52, 0.72)
    shading.show_cavity = True
    shading.show_object_outline = True
    scene.display.render_aa = "8"

    for index, direction in enumerate(((1, -1.5, 1), (0, -1, 0), (0, 0, 1))):
        offset = Vector(direction).normalized()
        rotation = (-offset).to_track_quat("-Z", "Y")
        camera.rotation_euler = rotation.to_euler()
        camera.location = center + offset * (2 * diameter + camera.data.clip_start)
        inverse = rotation.inverted()
        projected = (inverse @ (point - center) for point in corners)
        camera.data.ortho_scale = 2.3 * max(max(abs(point.x), abs(point.y)) for point in projected)

        bpy.ops.render.render()
        image = bpy.data.images["Render Result"]
        if index == 0:
            scene.render.image_settings.file_format = "PNG"
            image.save_render(str(output / "thumbnail.png"), scene=scene)

        scene.render.image_settings.file_format = "JPEG"
        image.save_render(str(output / f"view-{index}.jpg"), scene=scene)


if __name__ == "__main__":
    source_path, output_path = map(Path, sys.argv[sys.argv.index("--") + 1:])
    main(source_path, output_path)
