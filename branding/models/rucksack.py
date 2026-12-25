"""Blender 4.2 | field pack.  Run with -- [destination.glb].

SPDX-License-Identifier: GPL-3.0-or-later
"""

import bpy
import bmesh
import mathutils
import os
import sys

from math import sin, cos, tau, radians
from mathutils import Vector


def output_path():
    if "--" in sys.argv:
        args = sys.argv[sys.argv.index("--") + 1:]
        if args:
            return os.path.abspath(args[0])
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "rucksack.glb")


# Clear data directly, including objects outside the active view layer.
for old in list(bpy.data.objects):
    bpy.data.objects.remove(old, do_unlink=True)
for old in list(bpy.data.meshes):
    bpy.data.meshes.remove(old, do_unlink=True)
for old in list(bpy.data.materials):
    bpy.data.materials.remove(old, do_unlink=True)

scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0
mathutils.noise.seed_set(1837)

materials = []


def colour(name, rgb):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1.0)
    shader.inputs["Roughness"].default_value = 0.9
    shader.inputs["Metallic"].default_value = 0.0
    materials.append(material)
    return len(materials) - 1


PACK = colour("pack", (0.161, 0.139, 0.078))
DARK = colour("pack_dark", (0.057, 0.054, 0.032))
MAT = colour("mat", (0.134, 0.167, 0.132))
GROOVE = colour("mat_dark", (0.04, 0.056, 0.045))
WOOD = colour("wood", (0.16, 0.115, 0.075))
METAL = colour("metal", (0.22, 0.22, 0.21))
CAPE = colour("cape", (0.42, 0.42, 0.39))
TAPE = colour("webbing", (0.106, 0.098, 0.053))
HARD = colour("hardware", (0.025, 0.028, 0.022))
OXIDE = colour("gunmetal", (0.084, 0.092, 0.084))

# Pattern dimensions below are millimetres. D increases away from the wearer.
# All components go into one indexed mesh, already in the waist joint frame.
points = []
polys = []


def vertex(p):
    x, d, z = p
    points.append((x * .001, -d * .001, z * .001))
    return len(points) - 1


def face(indices, material):
    polys.append((tuple(indices), material))


def bridge(a, b, material):
    assert len(a) == len(b)
    for j in range(len(a)):
        face((a[j-1], a[j], b[j], b[j-1]),
             material[j] if isinstance(material, tuple) else material)


def loft(sections, bands, start=None, end=None):
    """Share section edges at hems, turned edges, and changes of material."""
    rings = [[vertex(p) for p in section] for section in sections]
    assert len(bands) == len(rings) - 1
    for a, b, m in zip(rings, rings[1:], bands):
        bridge(a, b, m)
    if start is not None:
        face(rings[0], start)
    if end is not None:
        face(rings[-1], end)
    return rings


def strip(path, widths, depths, guides, fabric, edge=None):
    """Sweep a thick ribbon. Project the width guides into each normal plane."""
    path = [Vector(p) for p in path]
    sections = []
    for i, p in enumerate(path):
        t = (path[min(i+1, len(path)-1)] - path[max(0, i-1)]).normalized()
        w = Vector(guides[i])
        w = (w - t * t.dot(w)).normalized()
        n = t.cross(w)
        w *= widths[i] * .5
        n *= depths[i] * .5
        sections.append([p-w-n, p+w-n, p+w+n, p-w+n])
    side = fabric if edge is None else edge
    loft(sections, [(side, fabric, side, fabric)] * (len(path)-1), side, side)


def band(path, width, thickness, guide, fabric, edge=None):
    n = len(path)
    strip(path, [width]*n, [thickness]*n, [guide]*n, fabric, edge)


def grain(x, d, z):
    return mathutils.noise.noise(Vector((.018*x, .021*d, .024*z)),
                                 noise_basis='PERLIN_NEW')


# Unequally spaced stations put extra facets around the rolled corners.
OVAL = [(1, 0), (.975, .53), (.83, .83), (.55, .97),
        (0, 1), (-.55, .97), (-.83, .83), (-.975, .53),
        (-1, 0), (-.975, -.53), (-.83, -.83), (-.55, -.97),
        (0, -1), (.55, -.97), (.83, -.83), (.975, -.53)]
EIGHT = [(1, .52), (.72, 1), (-.72, 1), (-1, .52),
         (-1, -.52), (-.72, -1), (.72, -1), (1, -.52)]


def cloth(stations, bands, shape=OVAL, warp=1.0, lid=False, panel=False):
    sections = []
    for i, (z, cx, rx, near, far) in enumerate(stations):
        section = []
        for u, v in shape:
            x = cx + rx*u
            d = near + (far-near)*(.5 + .5*v)
            a = grain(x, d, z)
            b = grain(x+99, d-40, z+31)
            # Bias folds diagonally across the grain. Pin the panel flat
            # against the carrier and let the bottom sag between the ties.
            weight = warp * (min(1.0, (v+1)*3) if panel else 1)
            fold = sin(.047*z + .028*x + .013*d)
            x += weight * (6*a + 2.6*fold) * abs(u)
            d += weight * (6*b + 3.1*fold) * v
            if panel or lid:
                d = max(165, d)
            h = z + weight * (8*a + 3.2*sin(.036*x + .01*z))
            if lid:
                # Keep the two edges of the turned hem parallel even on
                # the high side. Fade the drape only above the binding.
                h += (1, 1, .67, .35, .13, 0)[i] * (39*(1-v) + 19*u*u)
            elif i == 0:
                h += 7*u*u
            section.append((x, d, h))
        sections.append(section)
    loft(sections, bands, bands[0], bands[-1])


# Pear-shaped sack with a reinforced floor, two compression valleys and
# excess fabric gathered in the neck under the hood.
cloth([(-58, -3, 114, 194, 324),
       (-39, -4, 145, 173, 350),
       (  7, -3, 157, 165, 365),
       ( 72,  0, 147, 165, 356),
       (132,  3, 155, 165, 361),
       (202, -2, 144, 165, 350),
       (263, -5, 151, 165, 357),
       (336,  1, 144, 166, 343),
       (409,  4, 119, 181, 317)],
      [DARK, TAPE, PACK, PACK, PACK, PACK, PACK, PACK], panel=True)

# Bellows pocket. The overhanging welt is part of the surface.
cloth([(-32,  1, 105, 298, 353),
       (-11,  3, 126, 299, 385),
       ( 61,  1, 132, 294, 398),
       (148, -2, 128, 299, 394),
       (215, -3, 123, 303, 383),
       (232, -3, 127, 300, 390),
       (259,  0, 107, 305, 363)],
      [TAPE, PACK, PACK, PACK, DARK, PACK], warp=.81)

# The skirt falls deepest between the two lid straps.
cloth([(294, -3, 157, 172, 376),
       (306, -4, 161, 169, 381),
       (350, -3, 164, 166, 378),
       (401,  2, 155, 168, 360),
       (441,  6, 134, 179, 333),
       (463,  2, 101, 202, 301)],
      [DARK, PACK, PACK, PACK, PACK], warp=.89, lid=True)

# Shallow zip pocket sewn to the falling face of the hood.
cloth([(321, -3, 61, 348, 383),
       (337, -1, 77, 349, 397),
       (376,  2, 74, 344, 386),
       (383,  2, 74, 342, 387),
       (404,  5, 61, 337, 364)],
      [TAPE, PACK, DARK, PACK], shape=EIGHT, warp=.57)


def side_pouch(s):
    # The two sunken courses are continuous with the pouch skin. The
    # cloth pillows out between them, especially on the less loaded side.
    outline = [(1, 0), (.91, .71), (.47, .97), (-.58, .94), (-1, .55),
               (-1, -.52), (-.56, -.96), (.44, -.98), (.91, -.74), (.98, -.4)]
    rings = []
    for i, (z, outside, depth) in enumerate([
            (-23, 189, 53), (1, 211, 73), (62, 201, 67), (85, 201, 67),
            (136, 213, 78), (190, 200, 67), (213, 200, 67),
            (260, 209, 72), (282, 185, 54)]):
        section = []
        for u, v in outline:
            x = 113 + (outside-113)*(.5+.5*u)
            d = 257 + depth*v + 3*s
            k = grain(s*x, d, z)
            h = z + 4*s + 5*v*s + 4*k
            if i in (2, 3, 5, 6):
                h = z + 4*s + 5*v*s - 3*u
            else:
                x += 5*k
                d += 5*grain(d, x, z)
                h += (6*s*u if i > 6 else 3*v)
            section.append((s*x, d, h))
        rings.append(section)
    loft(rings, [TAPE, PACK, DARK, PACK, PACK, DARK, PACK, TAPE], DARK, PACK)


for hand in (-1, 1):
    side_pouch(hand)

# Horizontal equipment loops track the crown of the pocket. Stagger the
# stitched-down stations a little to keep the empty tape from looking rigid.
for height, depths in [(40, (372, 396, 405, 402, 405, 395, 375)),
                       (116, (367, 394, 401, 400, 403, 393, 365))]:
    band([(x, d, height+h) for x, d, h in zip(
        (-119, -74, -40, 0, 40, 74, 119), depths, (2, 3, -2, -4, -2, 1, 0))],
        23, 8, (0, 0, 1), TAPE, DARK)

# Carry handle on the wearer's side, standing clear of the bundled cape.
band([(-54, 194, 417), (-51, 165, 463), (-38, 155, 482),
      (-5, 151, 489), (32, 153, 485), (49, 164, 469), (54, 196, 417)],
     18, 7, (0, 1, 0), DARK)


def harness(s):
    # x, depth, height, width, padding, width direction before projection.
    # Turn the wide axis gradually from transverse to upright under the arm.
    stations = [
        ( 90, 182, 393, 45, 14, (1, 0, 0)),
        ( 90, 170, 400, 45, 14, (1, 0, 0)),
        ( 99, 137, 409, 45, 15, (1, 0, 0)),
        (112,  77, 420, 45, 16, (1, 0, 0)),
        (125,   0, 425, 45, 16, (1, 0, 0)),
        (131, -53, 420, 45, 16, (1, 0, 0)),
        (134, -99, 401, 45, 16, (1, .03, 0)),
        (135,-135, 370, 45, 15, (1, .08, 0)),
        (135,-158, 326, 44, 14, (1, .14, 0)),
        (135,-165, 270, 42, 13, (1, .24, 0)),
        (141,-156, 217, 38, 12, (1, .45, .12)),
        (155,-134, 171, 33, 10, (.87, .74, .4)),
        (172,-101, 133, 26,  7, (.51, .82, .85)),
        (185, -60, 100, 25,  6, (.16, .5, 1)),
        (202,  -6,  76, 25,  6, (.03, .24, 1)),
        (194,  72,  56, 25,  6, (0, .13, 1)),
        (170, 170,  40, 25,  6, (0, .08, 1)),
        (152, 203,  36, 25,  6, (0, .08, 1))]
    strip([(s*x, d, h) for x, d, h, w, t, g in stations],
          [row[3] for row in stations], [row[4] for row in stations],
          [(s*a, b, c) for *_, (a, b, c) in stations], DARK, TAPE)


def closure(s):
    x = 96*s
    band([(x, 296, 453), (x, 333, 441), (x, 361, 405),
          (x, 380, 356), (x, 382, 313), (x, 376, 289),
          (x, 374, 263), (x, 386, 232), (x, 384, 204), (x, 383, 175)],
         23, 8, (1, 0, 0), DARK)

    # Moulded side-release buckle with a neck, shoulders and clipped nose.
    # Extrude the outline across the tape, with a worn bevel at the crown.
    outline = [(-16, 23), (16, 23), (16, 8), (11, 4), (16, 0),
               (16, -18), (12, -23), (-12, -23), (-16, -18), (-16, 0),
               (-11, 4), (-16, 8)]
    rings = [[(x+u, d-.09*v, 271+v) for u, v in outline] for d in (374, 390)]
    loft(rings, [OXIDE], HARD, HARD)


for hand in (-1, 1):
    harness(hand)
    closure(hand)


# The ends are actual continuous spiral grooves cut into the end disks.
# A and B trace the high and low edges of the lip. Bridge from B to A one
# turn later to make the exposed foam, then close the radial cut at each end.
N = 14


def on_mat(x, radius, i, squash=1.0):
    a = tau*i/N
    return (x, 270 + radius*cos(a), -115 + squash*radius*sin(a))


def mat_end(s, rim):
    a = [vertex(on_mat(230*s, 55 - 24*i/N, i)) for i in range(2*N-1)]
    b = [vertex(on_mat(226*s, 50 - 24*i/N, i)) for i in range(2*N-1)]
    # Taper the last groove to one point between the final two spokes.
    # This leaves a distinct sector for each triangle of the centre fan.
    a.append(vertex(on_mat(230*s, 9, 2*N-1.4)))
    for i in range(N-1):
        face((rim[i], rim[i+1], a[i+1], a[i]), MAT)
        face((b[i], b[i+1], a[i+1+N], a[i+N]), MAT)
    for i in range(len(b)-1):
        face((a[i], a[i+1], b[i+1], b[i]), GROOVE)
    face((a[-2], a[-1], b[-1]), GROOVE)
    # Stitch the outside start of the scroll into the bevel.
    seam = (rim[0], a[0], b[0], a[N], a[N-1])
    for p, q in zip(seam, seam[1:]):
        face((rim[-1], p, q), MAT)
    centre = vertex((226*s, 270, -115))
    inner = b[N-1:] + [a[-1]]
    for i in range(len(inner)):
        face((centre, inner[i-1], inner[i]), MAT)


mat_rings = loft([
    [on_mat(x, r, i, k) for i in range(N)]
    for x, r, k in [(-226, 61, 1), (-197, 62, 1), (-108, 57, .94),
                    (-85, 57, .94), (1, 62, 1), (85, 57, .94),
                    (108, 57, .94), (193, 62, 1), (226, 61, 1)]],
    [MAT, MAT, DARK, MAT, MAT, DARK, MAT, MAT])
mat_end(-1, mat_rings[0])
mat_end(1, mat_rings[-1])

for hand in (-1, 1):
    band([(96.5*hand, d, z) for d, z in
          [(319, -94), (329, -68), (348, -42), (371, -18), (371, 7)]],
         23, 7, (1, 0, 0), DARK)

# Rain cape rolled from one corner. Gather the end grain inward and
# cinch the bundle on the same spacing as the hood straps.
def rain_cape():
    # Roll each end back into a recessed centre. Keep the gathers out
    # of the bindings and let the heavy middle settle onto the lid.
    count = 10
    rows = []
    for j, (x, size, z) in enumerate([
            (-182, .24, 481), (-191, .55, 482), (-183, .87, 483),
            (-155, 1.03, 486), (-108, .85, 493), (-85, .85, 493),
            (-7, .99, 475), (85, .84, 495), (108, .84, 495),
            (143, 1.01, 488), (166, .86, 484), (174, .54, 482),
            (165, .23, 481)]):
        row = []
        tied = j in (4, 5, 7, 8)
        gather = (.16, .12, .065, .045, .012, .012, .05)[min(j, 12-j)]
        for i in range(count):
            angle = tau*i/count
            fold = cos(3*angle + .016*x) + .45*sin(4*angle - .012*x)
            r = size*(1 + gather*fold)
            dx = 0 if tied else 4*fold
            d = 266 + 5*sin(.021*x) + 60*r*cos(angle)
            h = z + 51*r*sin(angle)
            row.append((x+dx, d, h if tied else h + 4*grain(x, d, h)))
        rows.append(row)
    rings = loft(rows, [DARK if j in (4, 7) else CAPE for j in range(len(rows)-1)])
    for ring, p in [(rings[0], (-174, 269, 480)), (rings[-1], (157, 264, 483))]:
        centre = vertex(p)
        for i in range(count):
            face((centre, ring[i-1], ring[i]), CAPE)


rain_cape()


def shovel():
    # The steel below the carrier tapers down to a thin, blunt cutting edge.
    blade = []
    for z, half_d, half_x in [(-43, 15, 3), (-4, 65, 16), (65, 73, 18),
                              (88, 72, 18), (125, 68, 16), (145, 44, 11)]:
        blade.append([(217 + half_x*u, 240 + .19*z + half_d*v,
                       z - .13*half_d*v) for u, v in EIGHT])
    loft(blade, [OXIDE, TAPE, DARK, TAPE, HARD], HARD, OXIDE)

    # Ferrule, straight ash shaft and swollen palm stop, all on one axis.
    axis = Vector((.026, .205, 1)).normalized()
    across = Vector((1, 0, -.026)).normalized()
    other = axis.cross(across)
    root = Vector((217, 266, 131))
    shaft = []
    for h, r in [(0, 22), (41, 19), (49, 15), (246, 16), (277, 22), (285, 18)]:
        shaft.append([root + h*axis + r*(across*cos(tau*i/8) + other*sin(tau*i/8))
                      for i in range(8)])
    loft(shaft, [OXIDE, HARD, WOOD, WOOD, WOOD], HARD, WOOD)


def mug():
    # A hollow drawn cup. Follow the section from the foot over the rolled
    # rim and back to the inside floor, carrying the dents through the wall.
    base = Vector((-189, 361, 119))
    axis = Vector((-.247, .056, 1)).normalized()
    u = Vector((.06, -1, .07082)).normalized()
    v = axis.cross(u).normalized()
    dents = (0, -1, -2, 0, -1, -7, 0, 0, -1, -6, -1, 0)
    shell = []
    for z, radius in [(0, 34), (5, 39), (83, 42), (89, 44), (89, 38), (6, 33)]:
        ring = []
        for i, dent in enumerate(dents):
            a = tau*i/12
            height = z + (1.5*sin(3*a) if z > 80 else 0)
            r = radius + dent*(1 if z > 80 else .36)
            ring.append(base + height*axis + r*(u*cos(a) + v*sin(a)))
        shell.append([vertex(p) for p in ring])
    face(shell[0], METAL)
    face(shell[-1], OXIDE)
    bridge(shell[0], shell[1], OXIDE)
    bridge(shell[2], shell[3], METAL)
    bridge(shell[3], shell[4], METAL)
    # Drive the same knock into both skins on the outward-facing quarter.
    angle = tau*7.5/12
    direction = u*cos(angle) + v*sin(angle)
    for a, b, radius, material in [(shell[1], shell[2], 30, METAL),
                                   (shell[4], shell[5], 25, OXIDE)]:
        dent = vertex(base + 50*axis + radius*direction)
        for i in range(12):
            quad = (a[i-1], a[i], b[i], b[i-1])
            if i == 8:
                for k in range(4):
                    face((quad[k-1], quad[k], dent), material)
            else:
                face(quad, material)
    band([base + r*u + z*axis for r, z in
          [(39, 74), (61, 74), (71, 64), (71, 31), (60, 19), (38, 19)]],
         11, 6, v, METAL)

    # Short keeper folded over the handle and into the compression band.
    band([(-181, 301, 197), (-204, 303, 204),
          (-215, 303, 192), (-190, 302, 178)], 15, 6, (0, 1, 0), DARK)


shovel()
mug()

mesh = bpy.data.meshes.new("rucksack")
for material in materials:
    mesh.materials.append(material)
bm = bmesh.new()
verts = [bm.verts.new(p) for p in points]
for indices, slot in polys:
    f = bm.faces.new([verts[i] for i in indices])
    f.material_index = slot

if any(not e.is_manifold for e in bm.edges):
    raise ValueError("Open or non-manifold seam in rucksack")
bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
bm.normal_update()
for f in bm.faces:
    f.smooth = True
for e in bm.edges:
    gathered = all(f.material_index == CAPE for f in e.link_faces)
    e.smooth = gathered or e.calc_face_angle(0.0) <= radians(40)

# Freeze the triangulation. Keep the new diagonals smooth across each panel.
bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY',
                      ngon_method='EAR_CLIP')
bm.normal_update()
if any(not e.is_contiguous for e in bm.edges):
    raise ValueError("Inconsistent winding in rucksack")
if any(f.calc_area() < 1e-11 for f in bm.faces):
    raise ValueError("Degenerate triangle in rucksack")
bm.to_mesh(mesh)
bm.free()
mesh.update()

obj = bpy.data.objects.new("rucksack", mesh)
scene.collection.objects.link(obj)
obj.location = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

mesh.calc_loop_triangles()
triangles = len(mesh.loop_triangles)
if triangles > 3000:
    raise ValueError("Triangle budget exceeded: %d" % triangles)
bounds = [tuple(round(fn(v.co[i] for v in mesh.vertices), 5) for i in range(3))
          for fn in (min, max)]

result = bpy.ops.export_scene.gltf(
    filepath=output_path(), export_format='GLB', export_yup=True,
    export_apply=True, export_animations=False, export_skins=False,
    export_morph=False, export_texcoords=False, export_tangents=False)
if 'FINISHED' not in result:
    raise RuntimeError("glTF export failed")
print("%s | %d triangles | bounding box (m) %s to %s" %
      (obj.name, triangles, bounds[0], bounds[1]))
