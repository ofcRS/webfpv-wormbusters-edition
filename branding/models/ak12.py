"""AK-12 game prop. Run with Blender 4.2 in background mode, optionally -- path.glb.

SPDX-License-Identifier: GPL-3.0-or-later
"""
import bpy
import bmesh
import mathutils
import os
import sys

from math import atan2, sin, cos, pi, radians

# Work in millimetres about the hand socket. Build directly in object space.
out = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
target = out[0] if out else os.path.join(os.path.dirname(os.path.abspath(__file__)), "ak12.glb")

for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
for bank in (bpy.data.meshes, bpy.data.materials):
    for block in list(bank):
        if not block.users:
            bank.remove(block)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0

palette = []


def finish(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1.0)
    shader.inputs["Metallic"].default_value = 0.0
    shader.inputs["Roughness"].default_value = 0.9
    palette.append(mat)
    return len(palette) - 1


P = finish("polymer", (0.020, 0.021, 0.022))
S = finish("steel", (0.035, 0.037, 0.040))
W = finish("worn", (0.120, 0.120, 0.115))
M = finish("magazine", (0.025, 0.027, 0.027))
L = finish("lens", (0.050, 0.013, 0.009))
F = finish("sling", (0.085, 0.074, 0.044))
D = finish("mud", (0.077, 0.058, 0.039))
K = finish("recess", (0.008, 0.009, 0.011))
R = finish("rubber", (0.014, 0.015, 0.014))
B = finish("burnished", (0.061, 0.063, 0.064))
C = finish("cover", (0.047, 0.049, 0.052))
H = finish("selvedge", (0.114, 0.099, 0.061))

verts, faces, colors = [], [], []


def ring(coords):
    start = len(verts)
    verts.extend(coords)
    return list(range(start, len(verts)))


def face(ids, mat):
    faces.append(tuple(ids))
    colors.append(mat)


def bridge(a, b, mat, omit=()):
    assert len(a) == len(b)
    for i in range(len(a)):
        if i not in omit:
            j = (i + 1) % len(a)
            face((a[i], a[j], b[j], b[i]), mat(i) if callable(mat) else mat)


def loft(sections, mat, ends=None):
    """An ordered cross-section sweep. A paint function addresses strip and facet."""
    rows = [ring(s) for s in sections]
    for k, (a, b) in enumerate(zip(rows, rows[1:])):
        bridge(a, b, (lambda i: mat(k, i)) if callable(mat) else mat)
    if ends is None:
        ends = (mat, mat)
    face(rows[0][::-1], ends[0])
    face(rows[-1], ends[1])


def side(x, yz):
    return [(x, y, z) for y, z in yz]


def profile(x0, x1, yz, mat, edge=None):
    loft([side(x0, yz), side(x1, yz)], mat if edge is None else edge, (mat, mat))


def octagon(y, w, lo, hi, bx, bz):
    # Longitudinal shell with cut corners. The first facet faces down.
    return [(x, y, z) for x, z in (
        (bx-w, lo), (w-bx, lo), (w, lo+bz), (w, hi-bz),
        (w-bx, hi), (bx-w, hi), (-w, hi-bz), (-w, lo+bz))]


def round_y(y, z, radius, n=12, phase=0.0):
    return [(radius*cos(2*pi*i/n+phase), y, z+radius*sin(2*pi*i/n+phase))
            for i in range(n)]


def stud(x0, x1, y, z, radius, mat=S, end=None):
    n = 6
    loft([[(x, y+radius*cos(2*pi*i/n), z+radius*sin(2*pi*i/n)) for i in range(n)]
          for x in (x0, x1)], mat, (mat, end if end is not None else mat))


def tunnel(outer0, outer1, inner0, inner1, mat, lining=K, rim=None):
    a, b, c, d = [ring(section) for section in (outer0, outer1, inner1, inner0)]
    bridge(a, b, mat)
    bridge(b, c, rim if rim is not None else mat)
    bridge(c, d, lining)
    bridge(d, a, mat)


# Sliding stock. Flat comb, relieved toe, open triangular web and locking paddle.
loft([octagon(*s) for s in (
    (-254, 16, 21, 68, 4, 6), (-245, 21, 19, 75, 6, 8),
    (-137, 20, 24, 75, 6, 8), (-125, 17, 30, 71, 5, 6))],
    lambda k, i: R if i == 0 else P, (P, P))
outer = [(-251, 30), (-142, 34), (-146, 11),
         (-222, -38), (-239, -40), (-247, -7)]
inner = [(-225, 16), (-169, 18), (-173, 10),
         (-216, -18), (-224, -19), (-228, -4)]
tunnel(side(-12, outer), side(12, outer), side(-12, inner), side(12, inner), P, R)
pad = [(-265, 62), (-261, 73), (-248, 72), (-231, -42),
       (-245, -44), (-251, -38)]
loft([side(x, [(y+shift, 14+(z-14)*scale) for y, z in pad])
      for x, shift, scale in [(-19, 3, .94), (-15, 0, 1), (15, 0, 1), (19, 3, .94)]],
     lambda k, i: D if (k, i) == (2, 4) else R, (R, R))
profile(-9, 9, [(-193, -13), (-145, 17), (-131, 16), (-137, 7),
                (-182, -19), (-191, -19)], S)
# Extension tube with a flat locking track along the underside.
loft([[(x, y, z) for x, z in [(-8, 30), (8, 30), (8, 39), (15, 48),
                               (15, 60), (9, 69), (-9, 69), (-15, 60),
                               (-15, 48), (-8, 39)]] for y in (-133, -49)], S)
loft([octagon(y, 19, 22, 79, 5, 6) for y in (-64, -48)], P)
stud(-12, 12, -55, 78, 6, S, end=B)

# Stamped receiver. The stepped charging slot and ejection port share the
# actual right wall, with an inset floor and a bevel along the cut edge.
shell = [(-13, 15), (13, 15), (17, 19), (17, 47), (17, 73), (11, 89),
         (-11, 89), (-17, 73), (-17, 47), (-17, 19)]
heel = ring([(x*.87, -52, 51+(z-51)*.86) for x, z in shell])
rear, fore = [ring([(x, y, z) for x, z in shell]) for y in (-45, 184)]
face(heel[::-1], S)
bridge(heel, rear, lambda i: C if 4 <= i <= 6 else S)
bridge(rear, fore, lambda i: C if 4 <= i <= 6 else S, (3,))
face(fore, S)
slot = [(-23, 50), (164, 50), (164, 65), (157, 70),
        (74, 70), (65, 61), (-18, 61), (-23, 57)]
lip = ring(side(17, slot))
floor = ring(side(11, [(y, z+1 if z == 50 else z-1) for y, z in slot]))
face([rear[3], fore[3], lip[1], lip[0]], S)
face([fore[3], fore[4], lip[3], lip[2], lip[1]], S)
face([fore[4], rear[4], lip[6], lip[5], lip[4], lip[3]], S)
face([rear[4], rear[3], lip[0], lip[7], lip[6]], S)
bridge(lip, floor, lambda i: B if i == 0 else K)
face(floor, K)
profile(10, 14.5, [(81, 52), (161, 52), (161, 63), (155, 68),
                   (91, 68), (81, 62)], B)
# Swept handle with a flared, flattened tip.
loft([side(x, [(y-w, 55-h), (y+w, 55-h), (y+w, 55+h), (y-w, 55+h)])
      for x, y, w, h in [(13, 105, 10, 4), (26, 100, 5, 3.5),
                         (33, 96, 8, 5), (37, 96, 7, 4)]],
     lambda k, i: W if i == 2 or k == 2 else S, (S, W))
# Selector sweep and folded thumb shelf.
profile(16, 21, [(-4, 34), (2, 44), (29, 41), (109, 31), (122, 25),
                 (121, 20), (105, 21), (44, 29), (14, 29)], S,
        lambda k, i: B if i in (1, 2) else S)
profile(20, 28, [(97, 26), (120, 23), (120, 27), (97, 30)], B)
stud(20, 25, 6, 37, 7, S, end=B)
for sign in (-1, 1):
    for y, z in [(-30, 35), (144, 37), (166, 27)]:
        stud(sign*16, sign*20.5, y, z, 4, S, end=B)
# A pressed magazine-well stiffener on the left face.
profile(-20.5, -16, [(70, 29), (80, 24), (121, 24), (129, 30),
                     (120, 37), (80, 37)], S)

# Palm swell, finger scallops and flared grip heel. Each section runs
# around the backstrap, both flats and the narrow front edge.
def grip_row(z, back, front, w):
    return [(x, y, z) for x, y in (
        (-w*.57, back), (w*.57, back), (w, back+8), (w, front-7),
        (w*.58, front), (-w*.58, front), (-w, front-7), (-w, back+8))]


loft([grip_row(*s) for s in [
    (20, -21, 22, 14), (5, -25, 18, 13), (-10, -34, 8, 15),
    (-20, -39, 9, 16), (-35, -47, -1, 17), (-44, -51, -2, 17),
    (-71, -65, -21, 16), (-80, -70, -20, 18), (-85, -66, -24, 15)]],
    lambda k, i: R if i == 0 or k == 7 else P, (P, R))
# Open trigger guard, curved shoe and magazine release.
profile(-6, 6, [(11, 17), (13, -4), (22, -14), (76, -14), (88, -2), (88, 17),
                (82, 17), (82, 0), (74, -9), (25, -9), (18, -2), (17, 17)], S)
profile(-4, 4, [(41, 17), (40, 7), (44, -2), (54, -6), (57, -3),
                (49, 2), (47, 8), (51, 17)], B)
profile(-8, 8, [(85, 16), (106, 16), (101, 2), (94, -11), (88, -9), (93, 3)], S)

# Sweep from the rear spine, fixing its toe at the original floorplate corner.
# The cubic shifts the bend down the body. Sections follow the spine normal.
toe_angle = .68 * 1.028
advance = 296 * (1-cos(toe_angle))
drop = 296 * sin(toe_angle)


def mag_row(t, section):
    s = t / 1.028
    y = 114 + advance * s*s * (.42 + .58*s)
    z = 18 - drop * s * (1.1 - .1*s)
    a = atan2(advance * s * (.84 + 1.74*s), drop * (1.1 - .2*s))
    depth = 1 - .065*s*s
    return [(x, y+(u+33)*depth*cos(a), z+(u+33)*depth*sin(a)) for x, u in section]


flank = [(9, -33), (13, -29), (13, -23), (10, -20), (10, -12),
         (13, -9), (13, -5), (10, -2), (10, 6), (13, 9), (13, 13),
         (10, 16), (10, 22), (13, 25), (13, 29), (9, 33)]
fluted = flank + [(-x, u) for x, u in reversed(flank)]
mag = [ring(mag_row(t, fluted)) for t in (.098, .39, .69, .968)]
for a, b in zip(mag, mag[1:]):
    bridge(a, b, lambda i: R if i in (3, 7, 11, 19, 23, 27) else M)
# Close the six groove ends into the plain bands, sharing the edge vertices.
corners = [0, 1, 14, 15, 16, 17, 30, 31]
for row, t in [(mag[0], 0), (mag[-1], 1.028)]:
    band = ring(mag_row(t, [fluted[i] for i in corners]))
    bridge([row[i] for i in corners], band,
           lambda i: (D if i == 7 else W) if t else P, (1, 5))
    for start, j in [(0, 1), (16, 5)]:
        for i in (start+2, start+6, start+10):
            face(row[i:i+4], R)
        ridge = [row[start+i] for i in (1, 2, 5, 6, 9, 10, 13, 14)]
        face(ridge + [band[j+1], band[j]], W if t else P)
    face(band, R)

# Ventilated two-piece fore-end. The lower shell has a broad flat for the
# accessory rail and a small flare at the forward hand stop.
guard = [ring(octagon(*s)) for s in [
    (180, 19, 32, 65, 6, 6), (198, 23, 28, 65, 8, 8),
    (348, 21, 28, 65, 7, 8), (376, 23, 28, 65, 7, 7),
    (395, 23, 28, 65, 7, 7), (400, 19, 33, 62, 6, 6)]]
face(guard[0], P)
face(guard[-1], P)
for k, (a, b) in enumerate(zip(guard, guard[1:])):
    bridge(a, b, lambda i: D if (k, i) == (3, 7) else (R if k == 4 else P))

# Sloping slots in the upper cover expose a narrower steel gas tube.
loft([round_y(y, 73, 9, 8) for y in (181, 418)], S)
skirt = [(183, 62)]
for y in (200, 232, 264, 296, 328, 360):
    skirt.extend([(y, 62), (y+5, 76), (y+26, 76), (y+21, 62)])
skirt += [(391, 62), (394, 82)]
left, right = [ring(side(x, skirt + [(186, 82)])) for x in (-17.5, 17.5)]
face(left, P)
face(right, P)
bridge(left, right, lambda i: R if i % 4 == 2 else P, (len(skirt)-1,))
crown = ring([(-11, 186, 89), (-11, 394, 89), (11, 394, 89), (11, 186, 89)])
bridge([left[-1], left[-2], right[-2], right[-1]], crown, P)
face(crown, P)

# Sweep transverse rows along the rail. Split only the worn tooth tops,
# sharing their new vertices with the adjacent slopes.
def rail(y0, y1, bed, direction, count, lands):
    rows = []

    def row(y, h, cuts=()):
        rows.append(ring([(x, y, bed + direction*h) for x in (-10.5, *cuts, 10.5)]))

    row(y0, 0)
    if direction > 0:
        row(y0, 5)
    pitch = (y1-y0)/count
    for i in range(count):
        y = y0 + i*pitch
        if any(a <= y+pitch/2 <= b for a, b in lands):
            continue
        cuts = ()
        if direction > 0:
            row(y+2, 5)
            if count/3 <= i+.5 <= 2*count/3:
                cuts = ((-7,), (-7.5, 7), (7.5,))[i % 3]
        elif i:
            # One valley vertex per side between the longer lower teeth.
            row(y, 5)
        row(y+3, 9, cuts)
        row(y+pitch-3, 9, cuts)
        if direction > 0 and i < count-1:
            row(y+pitch-2, 5)
    row(y1, 0)
    for a, b in zip(rows, rows[1:]):
        if verts[a[0]][2] == verts[b[0]][2] == bed + direction*9:
            for j in range(len(a)-1):
                x = (verts[a[j]][0] + verts[a[j+1]][0]) / 2
                face([a[j], a[j+1], b[j+1], b[j]], W if abs(x) > 7 else B)
        else:
            face(a + b[::-1], S)
    face(rows[-1] + rows[0][::-1], S)
    for j in (0, -1):
        face([r[j] for r in rows], S)


# Six pitches under the rear sight and optic leave 23 exposed teeth.
rail(-40, 393, 88, 1, 29, [(-40, -10), (34, 94)])
rail(193, 391, 29, -1, 10, [])

# Barrel, collar and two-chamber brake form a single surface. The side
# windows cut through the drum, with dark baffle walls between the ports.
stations = [(395, 10), (456, 10), (460, 8.5), (578, 8.5), (581, 11.5),
            (599, 11.5), (605, 15), (618, 15), (636, 15), (644, 15),
            (663, 15), (677, 15), (680, 12), (680, 5), (671, 5)]
barrel = [ring(round_y(y, 55, radius)) for y, radius in stations]
face(barrel[0], S)
for k, (a, b) in enumerate(zip(barrel, barrel[1:])):
    if k in (7, 9):
        bridge(a, b, S, (11, 0, 5, 6))
        for sec in (a, b):
            face([sec[i] for i in (11, 0, 1, 5, 6, 7)], K)
        for i, j in ((1, 5), (7, 11)):
            face([a[i], a[j], b[j], b[i]], K)
    else:
        bridge(a, b, lambda i: K if k == 13 else
               W if k == 11 or (k == 3 and i == 4) else
               B if k in (1, 5) else S)
face(barrel[-1], K)

# Combination gas block and front sight. The protector is an open pair
# of ears swept up around the post, leaving daylight either side.
loft([octagon(y, 14, 39, 84, 5, 6) for y in (408, 436)], S)
loft([round_y(y, 74, 8, 8) for y in (434, 448)], B, (S, K))
profile(-8, 8, [(403, 78), (438, 78), (431, 95), (427, 110),
                (413, 110), (412, 93)], S)
for sign in (-1, 1):
    profile(sign*6, sign*11, [(411, 104), (429, 104), (426, 126),
                              (422, 130), (415, 130)], S)
profile(-1.75, 1.75, [(418, 109), (423, 109), (422, 123), (418, 123)], B)

# Rear aperture and the plain tube optic share the front post's sight line.
profile(-11.5, 11.5, [(-39, 92), (-7, 92), (-7, 100), (-19, 106),
                      (-23, 116), (-35, 116), (-39, 104)], S)
tunnel(round_y(-33, 123, 10, 8), round_y(-25, 123, 10, 8),
       round_y(-33, 123, 4, 8), round_y(-25, 123, 4, 8), S, K, B)
profile(-14, 14, [(30, 91), (96, 91), (96, 99), (86, 103), (82, 110),
                  (42, 110), (39, 103), (30, 99)], P)
stud(13, 19, 56, 98, 5, S, end=B)
# Both glass surfaces sit below the lip of the optic. Only the concave
# outside contour is built, with a single opaque lens face at each end.
scope = [(34, 13), (28, 13), (28, 17), (32, 18),
         (92, 18), (97, 17), (97, 13), (91, 13)]
loft([round_y(y, 123, r) for y, r in scope],
     lambda k, i: K if k in (0, 6) else B if k == 4 and i in (2, 3, 7) else
     S if k in (1, 2, 4, 5) else P, (K, L))
stud(15, 24, 67, 123, 9, S, end=P)
loft([[(9*cos(i*pi/3), 67+9*sin(i*pi/3), z) for i in range(6)]
      for z in (138, 147)], S, (S, P))

# Slack webbing. The long rear run meets the short upturn at section 9/15,
# roughly a third of the span back from the front swivel.
V = mathutils.Vector
mathutils.noise.seed_set(12)


def roll(t):
    u = min(1, max(0, (15*t-2)/5))
    return pi*u + radians(8*sin(6*pi*t)+4*sin(13*pi*t))*sin(pi*t)


def drape(t):
    if t <= .6:
        u = t/.6
        control = [(-234, 33), (-147, -100), (60, -160), (204, -160)]
    else:
        u = (t-.6)/.4
        control = [(204, -160), (300, -160), (365, -117), (420, 64)]
    v = 1-u
    weights = [v**3, 3*u*v*v, 3*u*u*v, u**3]
    y, z = [sum(c[j]*w for c, w in zip(control, weights)) for j in (0, 1)]
    ripple = mathutils.noise.noise(V((12*t, 1.7, 5.3)))
    # Draw the web inward as the broad face rolls through horizontal.
    x = -27 + sin(pi*t)*(-3 + sin(7*pi*t) + .6*ripple) + 5*sin(roll(t))**2
    return V((x, y, z+2*ripple*sin(pi*t)))


def strap_frame(t):
    along = (drape(t+.0001)-drape(t-.0001)).normalized()
    across = V((1, 0, 0)).cross(along).normalized()
    normal = along.cross(across)
    twist = roll(t)
    return along, across*cos(twist)+normal*sin(twist), normal*cos(twist)-across*sin(twist)


def web_section(t):
    p = drape(t)
    _, across, normal = strap_frame(t)
    return [tuple(p + normal*d + across*w) for d, w in
            [(-1.5, -10), (-1.5, 10), (1.5, 10), (1.5, -10)]]


web = [ring(web_section(i/15)) for i in range(16)]
face(web[0][::-1], F)
face(web[-1], F)
for a, b in zip(web, web[1:]):
    bridge(a, b, H, (0, 2))
    # Match the diagonals across the two broad faces so the half twist
    # cannot make the thin web pinch through itself during triangulation.
    face([a[0], a[1], b[1]], F)
    face([a[0], b[1], b[0]], F)
    face([a[3], b[2], a[2]], F)
    face([a[3], b[3], b[2]], F)

for t, root in [(0, -15), (1, -13)]:
    p = drape(t)
    stud(root, -26, p.y, p.z, 8, S)
    along, across, normal = strap_frame(t)
    # Folded clamp around the end of the webbing, clipped outer corners.
    loft([[tuple(p + along*u + across*w + normal*d)
           for w, d in [(-14, 4), (14, 4), (14, -2), (11, -5), (-11, -5), (-14, -2)]]
          for u in (-5, 5)], S, (B, S))

# Resolve the disconnected solid islands together. All chamfers are part
# of the section geometry, so the export has no live modifiers or transforms.
mesh = bpy.data.meshes.new("ak12")
mesh.from_pydata([(x*.001, y*.001, z*.001) for x, y, z in verts], [], faces)
for mat in palette:
    mesh.materials.append(mat)
for poly, mat in zip(mesh.polygons, colors):
    poly.material_index = mat

bm = bmesh.new()
bm.from_mesh(mesh)
if any(not e.is_manifold for e in bm.edges):
    raise RuntimeError("Open or non-manifold edge in AK-12")
bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
bm.normal_update()
for f in bm.faces:
    f.smooth = True
for e in bm.edges:
    e.smooth = e.calc_face_angle(0.0) < radians(40)
bm.to_mesh(mesh)
bm.free()
mesh.update()
obj = bpy.data.objects.new("ak12", mesh)
scene.collection.objects.link(obj)
bpy.context.view_layer.update()

mesh.calc_loop_triangles()
triangles = len(mesh.loop_triangles)
minimum = tuple(min(v.co[j] for v in mesh.vertices) for j in range(3))
maximum = tuple(max(v.co[j] for v in mesh.vertices) for j in range(3))
if triangles > 3000 or maximum[0] - minimum[0] > .0750001:
    raise RuntimeError(f"AK-12 budget exceeded: {triangles} triangles, bounds {minimum}, {maximum}")

bpy.ops.export_scene.gltf(
    filepath=target, export_format='GLB', export_yup=True, export_apply=True,
    export_animations=False, export_skins=False, export_morph=False,
    export_texcoords=False, export_tangents=False)
print(f"{obj.name}: {triangles} triangles, bounding box (m) "
      f"{tuple(round(x, 6) for x in minimum)} to {tuple(round(x, 6) for x in maximum)}")
