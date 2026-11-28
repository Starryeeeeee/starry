# 星野 · Blender 资产管线（headless 运行）
# ------------------------------------------------------------
# 用法（Blender 4.x/5.x）：
#   "<blender.exe 路径>" --background --python blender/build-scene.py
# 产出：
#   public/models/planet.glb        星球 + 细环 + 小卫星（glTF 二进制）
#   public/models/planet-poster.png 减少动态时的静态海报（EEVEE 渲染，失败不阻塞）
# 说明：顶点位移 + 顶点色（奶油底 / 草绿陆地 / 陶土低地），平滑着色的黏土质感。
#       随机种子固定，重复运行产物一致。

import bpy
import math
import os
import random
from mathutils import Vector, noise

random.seed(20261114)

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_GLB = os.path.normpath(os.path.join(HERE, "..", "public", "models", "planet.glb"))
OUT_POSTER = os.path.normpath(os.path.join(HERE, "..", "public", "models", "planet-poster.png"))

# ---- 色板（与 tokens.css 同源）----
CREAM = (0.996, 0.992, 0.965, 1.0)      # 奶油底
LEAF = (0.353, 0.561, 0.353, 1.0)       # 草绿陆地
LEAF_LIGHT = (0.561, 0.725, 0.561, 1.0) # 浅草绿过渡
CLAY = (0.545, 0.451, 0.333, 1.0)       # 陶土低地
HONEY = (0.925, 0.843, 0.431, 1.0)      # 雏菊黄环
LEAF_SOFT = (0.824, 0.886, 0.804, 1.0)  # 浅绿外环
CLAY_MOON = (0.545, 0.451, 0.333, 1.0)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def add_material(name, color, rough=0.92):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0.0
    return mat


mat_cream = add_material("PL_Cream", (1.0, 1.0, 1.0, 1.0))  # 顶点色承担实际颜色
mat_honey = add_material("PL_Ring", HONEY, rough=0.7)
mat_leaf_soft = add_material("PL_Ring2", LEAF_SOFT, rough=0.8)
mat_moon = add_material("PL_Moon", CLAY_MOON, rough=1.0)

# ---------- 星球本体：细分球 + 顶点位移 + 顶点色陆地 ----------
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=1.05)
planet = bpy.context.active_object
planet.name = "Planet"
mesh = planet.data

# 位移：沿法线方向的低频噪声（黏土的起伏）
for v in mesh.vertices:
    n = noise.noise(v.co * 1.9)
    n2 = noise.noise(v.co * 4.3 + Vector((11.3, 5.1, 2.7)))
    v.co = v.co + v.co.normalized() * (n * 0.055 + n2 * 0.02)
mesh.update()

# 顶点色：低频噪声决定陆地分布
color_attr = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
for poly in mesh.polygons:
    for li in poly.loop_indices:
        vi = mesh.loops[li].vertex_index
        co = mesh.vertices[vi].co
        n = noise.noise(co * 1.35)
        if n > 0.17:
            col = LEAF if n > 0.34 else LEAF_LIGHT
        elif n < -0.42:
            col = CLAY
        else:
            col = CREAM
        color_attr.data[li].color = col
planet.data.materials.append(mat_cream)
bpy.ops.object.shade_smooth()

# ---------- 细环：两层雏菊黄 + 浅绿 ----------
bpy.ops.mesh.primitive_torus_add(
    major_radius=1.78, minor_radius=0.035,
    location=(0, 0, 0), rotation=(math.radians(82), 0, math.radians(12)),
)
ring_a = bpy.context.active_object
ring_a.name = "RingA"
ring_a.data.materials.append(mat_honey)

bpy.ops.mesh.primitive_torus_add(
    major_radius=2.05, minor_radius=0.02,
    location=(0, 0, 0), rotation=(math.radians(82), 0, math.radians(12)),
)
ring_b = bpy.context.active_object
ring_b.name = "RingB"
ring_b.data.materials.append(mat_leaf_soft)

# ---------- 小卫星：陶土色 ----------
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.13, location=(1.55, 0.5, 0.35))
moon = bpy.context.active_object
moon.name = "Moon"
moon.data.materials.append(mat_moon)

# ---------- 导出 GLB（不含相机与灯光） ----------
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
for ob in list(bpy.data.objects):
    if ob.type != 'MESH':
        bpy.data.objects.remove(ob, do_unlink=True)
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', export_yup=True)
size = os.path.getsize(OUT_GLB)
print(f"[pipeline] planet.glb exported: {size} bytes")

# ---------- 海报渲染（减少动态 fallback；失败不阻塞） ----------
try:
    cam_data = bpy.data.cameras.new("PosterCam")
    cam = bpy.data.objects.new("PosterCam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (3.4, -3.1, 1.9)
    cam.rotation_euler = (math.radians(68), 0, math.radians(38))
    scene.camera = cam

    sun_data = bpy.data.lights.new("Sun", type='SUN')
    sun_data.energy = 3.2
    sun_data.color = (1.0, 0.97, 0.9)
    sun = bpy.data.objects.new("Sun", sun_data)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(35), 0, math.radians(30))

    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.984, 0.98, 0.965, 1.0)  # 亚麻纸
    bg.inputs[1].default_value = 1.0

    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 900
    scene.render.resolution_y = 560
    scene.render.filepath = OUT_POSTER
    bpy.ops.render.render(write_still=True)
    print(f"[pipeline] poster rendered: {OUT_POSTER}")
except Exception as e:
    print(f"[pipeline] poster render skipped: {e}")

print("[pipeline] done")
