"""
Le taureau de Vigie, étape 2, dans Blender : une version légère de la sculpture, dépliée à plat, sur laquelle on « cuit » les détails
(sens de la surface, couleur, rugosité, creux). taureau_finir.py en fait ensuite les fichiers de l'app.
Blender -b --factory-startup -P outils/taureau_cuire.py -- <dossier de travail>
"""
import sys
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np

A = sys.argv[sys.argv.index("--") + 1:]
OU, TAILLE = Path(A[0]), 2048
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
B = lambda P: np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)       # y vers le haut (app) -> z vers le haut (Blender)
T0 = time.time()
dire = lambda *k: print(f"[{time.time() - T0:.0f} s]", *k, flush=True)


def objet(nom, P, F, C=None, R=None):
    m = bpy.data.meshes.new(nom); k = F.shape[1]
    m.vertices.add(len(P)); m.vertices.foreach_set("co", B(P).astype(np.float32).ravel())
    m.loops.add(F.size); m.loops.foreach_set("vertex_index", F.astype(np.int32).ravel())
    m.polygons.add(len(F)); m.polygons.foreach_set("loop_start", np.arange(0, F.size, k, dtype=np.int32)); m.update(calc_edges=True)
    m.polygons.foreach_set("use_smooth", np.ones(len(F), bool))
    if C is not None:
        t = m.attributes.new("couleur", "FLOAT_COLOR", "POINT"); t.data.foreach_set("color", np.c_[C, R].astype(np.float32).ravel())
    o = bpy.data.objects.new(nom, m); S.collection.objects.link(o); return o


def seul(*o):
    bpy.ops.object.select_all(action="DESELECT"); [k.select_set(True) for k in o]; bpy.context.view_layer.objects.active = o[-1]


def garder(P, F, g, *autres):                                   # les faces g et leurs points
    u, i = np.unique(F[g], return_inverse=True); return (P[u], i.reshape(-1, F.shape[1]), *(k[u] for k in autres))


# --- la version légère : la peau est réduite, la corne et l'œil le sont déjà
d = np.load(OU / "moyen.npz"); P, F, nb = d["P"], d["F"], int(d["nb_corps"]); est = F[:, 0] < nb
p, f = garder(P, F, est); o = objet("corps", p, f)
m = o.modifiers.new("d", "DECIMATE"); m.ratio = 17000 / (len(f) * 2); seul(o); bpy.ops.object.modifier_apply(modifier="d")
b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.triangulate(b, faces=b.faces)
for v in b.verts:
    if v.is_boundary:
        v.co.y = 0                                                 # la couture reste dans le plan de symétrie
b.to_mesh(o.data); b.free(); dire("corps léger", len(o.data.vertices), "points", len(o.data.polygons), "triangles")
p2, f2 = garder(P, F, ~est); sp = d["s"][~est]; n1, nv = len(o.data.polygons), len(o.data.vertices); oe = np.zeros(len(p2)); oe[f2[sp == 2].ravel()] = 1
q = objet("pieces", p2, f2); seul(q, o); bpy.ops.object.join(); o = bpy.context.object; sorte = np.r_[np.zeros(n1, int), sp]
m = o.data; m.polygons.foreach_set("use_smooth", np.ones(len(m.polygons), bool)); m.uv_layers.new(name="uv")

# --- mise à plat
n = len(m.vertices); co = np.zeros(n * 3, np.float32); m.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
c = np.array([1.30, 0, 1.08]); k = np.clip((co[:, 0] - 1.03) / .14, 0, 1); k = k * k * (3 - 2 * k)      # la tête est agrandie le temps du dépliage : elle reçoit plus de détails
grand = np.vstack([co[:nv] + (co[:nv] - c) * (.80 * k[:nv])[:, None], co[nv:] * np.where(oe, .5, .85)[:, None]]); m.vertices.foreach_set("co", grand.astype(np.float32).ravel()); m.update()
seul(o); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=np.radians(72), island_margin=.0022, area_weight=.3, correct_aspect=False, scale_to_bounds=False); bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.pack_islands(rotate=True, rotate_method="ANY", scale=True, margin_method="FRACTION", margin=.0016, shape_method="CONCAVE"); bpy.ops.object.mode_set(mode="OBJECT")
m.vertices.foreach_set("co", co.ravel()); m.update()
dire("déplié")
sm = np.zeros(len(m.loops), np.int32); m.loops.foreach_get("vertex_index", sm); uv = np.zeros(len(m.loops) * 2, np.float32); m.uv_layers[0].data.foreach_get("uv", uv)
ls = np.zeros(len(m.polygons), np.int32); m.polygons.foreach_get("loop_start", ls); lt = np.zeros(len(m.polygons), np.int32); m.polygons.foreach_get("loop_total", lt)
np.savez(OU / "leger.npz", P=np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1), boucles=sm, uv=uv.reshape(-1, 2), debut=ls, nombre=lt, sorte=sorte)

# --- la version détaillée, en deux lots pour que la corne ne se projette pas sur le front
d = np.load(OU / "fin.npz"); F = d["F"]; est = F[:, 0] < int(d["nb_corps"])
lots = [("peau", garder(d["P"], F, est, d["C"], d["R"]), sorte == 0, .022), ("pieces", garder(d["P"], F, ~est, d["C"], d["R"]), sorte > 0, .012)]
S.render.engine = "CYCLES"; q = bpy.context.preferences.addons["cycles"].preferences; q.compute_device_type = "METAL"; q.get_devices()
for x in q.devices:
    x.use = x.type == "METAL"
S.cycles.device = "GPU"; S.world = bpy.data.worlds.new("m"); S.world.light_settings.distance = .07
bk = S.render.bake; bk.use_selected_to_active = True; bk.margin = 0; bk.use_clear = True; bk.normal_space = "OBJECT"
mat = bpy.data.materials.new("m"); mat.use_nodes = True; t = mat.node_tree; t.nodes.clear(); so = t.nodes.new("ShaderNodeOutputMaterial"); em = t.nodes.new("ShaderNodeEmission"); vc = t.nodes.new("ShaderNodeVertexColor"); vc.layer_name = "couleur"; t.links.new(em.outputs[0], so.inputs[0])
cib = bpy.data.materials.new("c"); cib.use_nodes = True; ti = cib.node_tree.nodes.new("ShaderNodeTexImage"); cib.node_tree.nodes.active = ti
for nom, (p, f, c, r), masque, ext in lots:
    h = objet("fin", p, f, c, r); h.data.materials.append(mat)
    l = o.copy(); l.data = o.data.copy(); l.hide_render = False; S.collection.objects.link(l); l.data.materials.clear(); l.data.materials.append(cib)
    b = bmesh.new(); b.from_mesh(l.data); b.faces.ensure_lookup_table(); bmesh.ops.delete(b, geom=[b.faces[i] for i in np.flatnonzero(~masque)], context="FACES"); b.to_mesh(l.data); b.free(); o.hide_render = True
    bk.cage_extrusion = ext; bk.max_ray_distance = ext * 2.6; seul(h, l); dire(nom, "prêt")
    for quoi, passes in (("NORMAL", 4), ("COULEUR", 4), ("RUGOSITE", 2), ("AO", 48)):
        im = bpy.data.images.new(quoi, TAILLE, TAILLE, alpha=True, float_buffer=True, is_data=True); im.generated_color = (0, 0, 0, 0); ti.image = im; S.cycles.samples = passes
        for k in list(em.inputs[0].links):
            t.links.remove(k)
        t.links.new(vc.outputs[1 if quoi == "RUGOSITE" else 0], em.inputs[0])
        bpy.ops.object.bake(type={"COULEUR": "EMIT", "RUGOSITE": "EMIT"}.get(quoi, quoi))
        v = np.zeros(TAILLE * TAILLE * 4, np.float32); im.pixels.foreach_get(v); np.save(OU / f"cuit-{nom}-{quoi}.npy", v.reshape(TAILLE, TAILLE, 4).astype(np.float16)); bpy.data.images.remove(im); dire(nom, quoi)
    bpy.data.objects.remove(h); bpy.data.objects.remove(l)
