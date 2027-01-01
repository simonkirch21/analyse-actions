"""Photographie le taureau sculpté, dans Blender.  Blender -b --factory-startup -P outils/taureau_apercu.py -- <dossier> <vue,vue…> [largeur] [passes] [fichier de pose]"""
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

a = sys.argv[sys.argv.index("--") + 1:]
OU, VUES, L, PASSES, POSE = Path(a[0]), a[1].split(","), int(a[2]) if len(a) > 2 else 900, int(a[3]) if len(a) > 3 else 40, a[4] if len(a) > 4 else ""
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
B = lambda P: np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)       # y vers le haut (app) -> z vers le haut (Blender)


def maille(nom, P, F, C, R):
    m = bpy.data.meshes.new(nom); k = F.shape[1]
    m.vertices.add(len(P)); m.vertices.foreach_set("co", B(P).astype(np.float32).ravel()); m.loops.add(F.size); m.loops.foreach_set("vertex_index", F.astype(np.int32).ravel())
    m.polygons.add(len(F)); m.polygons.foreach_set("loop_start", np.arange(0, F.size, k, dtype=np.int32)); m.update(calc_edges=True); m.polygons.foreach_set("use_smooth", np.ones(len(F), bool))
    t = m.attributes.new("couleur", "FLOAT_COLOR", "POINT"); t.data.foreach_set("color", np.c_[C, R].astype(np.float32).ravel()); return m


def matiere(nom, f):
    m = bpy.data.materials.new(nom); m.use_nodes = True; n = m.node_tree; n.nodes.clear(); s = n.nodes.new("ShaderNodeOutputMaterial"); p = n.nodes.new("ShaderNodeBsdfPrincipled"); n.links.new(p.outputs[0], s.inputs[0]); f(n, p); return m


def bronze(n, p):
    c = n.nodes.new("ShaderNodeVertexColor"); c.layer_name = "couleur"; n.links.new(c.outputs[0], p.inputs["Base Color"]); n.links.new(c.outputs[1], p.inputs["Roughness"]); p.inputs["Metallic"].default_value = .88


d = np.load(POSE or OU / "fin.npz"); m = maille("taureau", d["P"], d["F"], d["C"], d["R"]); m.materials.append(matiere("bronze", bronze))
for s in ((1,) if POSE else (1, -1)):
    o = bpy.data.objects.new("taureau", m); o.scale = (1, s, 1); S.collection.objects.link(o)
bpy.ops.mesh.primitive_plane_add(size=60); bpy.context.object.data.materials.append(matiere("sol", lambda n, p: (setattr(p.inputs["Base Color"], "default_value", (.012, .020, .024, 1)), setattr(p.inputs["Roughness"], "default_value", .32))))


def lampe(pos, cible, taille, force, c, taille2=None):
    l = bpy.data.lights.new("l", "AREA"); l.size = taille; l.energy = force; l.color = c
    if taille2:
        l.shape = "RECTANGLE"; l.size_y = taille2
    o = bpy.data.objects.new("l", l); o.location = pos; o.rotation_euler = (Vector(cible) - Vector(pos)).to_track_quat("-Z", "Y").to_euler(); S.collection.objects.link(o)


lampe((1.5, -4.2, 5.2), (0, 0, .9), 3.2, 420, (1, .94, .84), 1.2); lampe((-5, 3.2, 3.6), (0, 0, 1.0), 3.5, 520, (.72, .88, 1), 1.0); lampe((6, 1.5, 2.4), (.8, 0, 1.0), 2.2, 260, (1, .86, .66), .8); lampe((-3.5, -6, 1.6), (-.4, 0, .9), 1.0, 90, (.80, .92, 1), 3.0)
S.world = bpy.data.worlds.new("m"); S.world.use_nodes = True; f = S.world.node_tree.nodes["Background"]; f.inputs[0].default_value = (.06, .085, .10, 1); f.inputs[1].default_value = .9 if not POSE else .55
CAM = {"mufle": ((2.6, -.9, .95), (1.36, -.03, .96), 75), "profil": ((.9, -8.5, 1.35), (.10, 0, .84), 62), "face": ((6.0, -4.3, 1.7), (.10, 0, .85), 60), "tete": ((3.0, -2.0, 1.55), (1.22, 0, 1.15), 62), "arriere": ((-5.2, -5.2, 1.9), (-.1, 0, .85), 60), "patte": ((1.9, -1.9, .55), (.50, -.19, .28), 55), "affiche": ((4.7, -6.4, .75), (.22, 0, .92), 58)}
c = bpy.data.cameras.new("c"); cam = bpy.data.objects.new("c", c); S.collection.objects.link(cam); S.camera = cam
S.render.engine = "CYCLES"; S.cycles.samples = PASSES; S.cycles.use_denoising = True
q = bpy.context.preferences.addons["cycles"].preferences; q.compute_device_type = "METAL"; q.get_devices()
for x in q.devices:
    x.use = x.type == "METAL"
S.cycles.device = "GPU"; S.render.resolution_x, S.render.resolution_y = L, int(L * .66); S.view_settings.view_transform = "AgX"; S.view_settings.look = "AgX - Medium High Contrast"
S.render.image_settings.file_format = "JPEG"; S.render.image_settings.quality = 92
for n in VUES:
    p, t, f = CAM[n]; cam.location = p; c.lens = f; cam.rotation_euler = (Vector(t) - Vector(p)).to_track_quat("-Z", "Y").to_euler(); S.render.filepath = str(OU / f"vue-{n}.jpg"); bpy.ops.render.render(write_still=True)
