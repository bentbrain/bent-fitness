"""Build the app icons and favicon with Blender and ImageMagick 7.

blender -b assets/fitness/ket/ket.blend -P assets/fitness/ket/render.py
"""

from base64 import b64encode
from math import pi
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

import bpy

repo = Path(__file__).resolve().parents[3]
public = repo / "apps/fitness/public"
assets = repo / "packages/fitness-contracts/assets/ket"
scene = bpy.context.scene
camera = scene.camera


def portrait(folder, size):
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "TARGA"
    scene.render.filepath = str(folder / "portrait.tga")
    bpy.ops.render.render(write_still=True)
    return scene.render.filepath


def app_icons(folder):
    # Keep the base and grip inside the Watch's circular mask.
    camera.data.ortho_scale = 3.35
    source = portrait(folder, 2048)
    for size, path in [
        (1024, assets / "icon.png"),
        (180, public / "apple-touch-icon.png"),
        (192, public / "icon-192.png"),
        (512, public / "icon-512.png"),
    ]:
        run(["magick", source, "-background", "black", "-alpha", "remove",
             "-resize", f"{size}x{size}", "-strip", f"PNG24:{path}"], check=True)
    run(["magick", assets / "icon.png", "-colorspace", "Gray", "-strip",
         f"PNG24:{assets / 'icon-tinted.png'}"], check=True)
    data = b64encode((public / "icon-512.png").read_bytes()).decode()
    (public / "icon.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
        '<title>Ket, the Fitness mascot</title>'
        f'<image width="512" height="512" href="data:image/png;base64,{data}"/></svg>\n'
    )


def favicon(folder):
    # An upright portrait gives each eye two pixels and the smile four at 16px.
    root = bpy.data.objects["Character"]
    root.rotation_euler = (0, 0, 0)
    root.location = (0, 0, 0)
    camera.data.ortho_scale = 2.57
    camera.location = (0, -10, 1.28)
    camera.rotation_euler = (pi / 2, 0, 0)
    pixel = camera.data.ortho_scale / 16

    def frame(name, x, y, width, height):
        obj = bpy.data.objects[name]
        xs, _, zs = zip(*obj.bound_box)
        sx = width * pixel / (max(xs) - min(xs))
        sz = height * pixel / (max(zs) - min(zs))
        obj.scale = (sx, 1, sz)
        # Move the details towards the orthographic camera to clear the curved body.
        obj.location = ((x - 8) * pixel - sx * (max(xs) + min(xs)) / 2,
                        -.09, 1.28 + (8 - y) * pixel - sz * (max(zs) + min(zs)) / 2)

    frame("Eye L", 4, 9.5, 2.18, 3.12)
    frame("Eye R", 12, 9.5, 2.18, 3.12)
    frame("Smile", 8, 11.13, 4.08, 2.46)
    scene.cycles.samples = 8
    source = portrait(folder, 768)
    icons = []
    for size in [16, 32, 48]:
        path = (public if size == 32 else folder) / f"favicon-{size}x{size}.png"
        run(["magick", source, "-filter", "Box", "-resize", f"{size}x{size}",
             "-strip", f"PNG32:{path}"], check=True)
        icons.append(path)
    run(["magick", *icons, public / "favicon.ico"], check=True)


with TemporaryDirectory() as tmp:
    app_icons(Path(tmp))
    favicon(Path(tmp))
