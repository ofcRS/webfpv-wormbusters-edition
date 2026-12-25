"""Slouching winter field cap. Run with Blender 4.2, optionally with -- output.glb.

SPDX-License-Identifier: GPL-3.0-or-later
"""
import bpy
import bmesh
import mathutils
import math
import os
import random
import sys


def destination():
    if "--" in sys.argv:
        args = sys.argv[sys.argv.index("--") + 1:]
        if args:
            return os.path.abspath(args[0])
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "hat.glb")


for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
for mesh in list(bpy.data.meshes):
    bpy.data.meshes.remove(mesh, do_unlink=True)
for mat in list(bpy.data.materials):
    bpy.data.materials.remove(mat, do_unlink=True)

bpy.context.scene.unit_settings.system = 'METRIC'
bpy.context.scene.unit_settings.scale_length = 1.0

V = mathutils.Vector
noise = mathutils.noise
noise.seed_set(318)
rng = random.Random(318)
sin, cos, exp = math.sin, math.cos, math.exp
materials = []


def color(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1.0)
    shader.inputs["Metallic"].default_value = 0.0
    shader.inputs["Roughness"].default_value = 0.9
    materials.append(mat)
    return len(materials) - 1


CLOTH = color("cover", (0.096, 0.102, 0.064))
FUR = color("fur", (0.085, 0.072, 0.058))
DARK = color("fur_dark", (0.035, 0.03, 0.025))
TIE = color("string", (0.060, 0.054, 0.037))
FADED = color("fur_tip", (0.20, 0.175, 0.14))

# Work in millimetres at the pattern-cutting stage. All pieces share vertices
# at their joins, including the roots of the ties and each clump of pile.
points, faces = [], []


def vertex(p):
    points.append(V(p))
    return len(points) - 1


def face(ids, material):
    faces.append((tuple(ids), material))


def strip(a, b, material, closed=False):
    for j in range(len(a) if closed else len(a) - 1):
        k = (j + 1) % len(a)
        face((a[j], a[k], b[k], b[j]), material)


def dome_end(ring, center, material):
    pole = vertex(center)
    for i in range(len(ring)):
        face((ring[i - 1], ring[i], pole), material)


def reduce_ring(wide, narrow, material):
    for i in range(len(narrow)):
        a, b, c = wide[2*i-2], wide[2*i-1], wide[2*i]
        d, e = narrow[i], narrow[i-1]
        face((a, b, e), material)
        face((b, d, e), material)
        face((b, c, d), material)


tip_choices = []


def nap(quad, direction, length):
    # Replace the surface cell with a swept, off-centre tuft, leaving no base.
    a, b, c, d = (points[i] for i in quad)
    u = rng.uniform(0.25, 0.75)
    p = a.lerp(b, u).lerp(d.lerp(c, u), rng.uniform(0.35, 0.7))
    end = p + direction.normalized() * length
    tip = vertex(end)
    if not tip_choices:
        tip_choices.extend([True, False, False, False, False])
        rng.shuffle(tip_choices)
    if tip_choices.pop():
        # Split the pile partway along its length so only the ends bleach.
        neck = [vertex(points[n].lerp(end, 0.60)) for n in quad]
        strip(quad, neck, FUR, True)
        quad = neck
        shade = FADED
    else:
        shade = FUR
    for j in range(4):
        face((quad[j-1], quad[j], tip), shade)


def grain(p, scale):
    return noise.noise(p / scale, noise_basis='PERLIN_ORIGINAL')


# Looking down, station 0 is the forehead, 10 the right ear, 20 the nape.
# Spend extra stations on the tight turn around the front of each ear.
degrees = (0, 11, 22, 33, 44, 56, 68, 73, 79, 85, 91, 98, 105, 111,
           117, 124, 132, 143, 155, 168, 180)
N = 40
fore = list(range(-6, 7))
sides = list(range(6, 35))


def angle(i, blend=0.0):
    i = (i + 20) % N - 20
    return math.radians(math.copysign(degrees[abs(i)], i) * (1-blend) + 9*i*blend)


def oval(t, rx, ry, cy, z, square=0.09):
    s, c = sin(t), cos(t)
    return V((rx*s*(1+square*c*c), cy + ry*c*(1+square*s*s), z))


def bell(x, width):
    return exp(-(x/width)**2)


# A rolled shoulder, a pinched seam, then the slightly overfull top disc.
# The centre drifts aft and left as the fabric comes away from the skull.
#        z   rx   ry   cx   cy   gather  angle blend   drape
courses = (
    (207, 105, 116,  -2, -10,  0.75,    0.00,         0.00),
    (223, 109, 119,  -6, -13,  1.00,    0.14,         0.25),
    (236, 106, 116, -10, -16,  0.92,    0.28,         0.54),
    (245,  99, 109, -13, -18,  0.75,    0.42,         0.77),
    (250,  91, 100, -14, -19,  0.58,    0.52,         0.90),
    (247,  87,  96, -14, -19,  0.55,    0.52,         0.90),
    (253,  83,  92, -14, -19,  0.50,    0.52,         0.93),
    (256,  61,  69, -13, -18,  0.28,    0.74,         1.00),
    (255,  33,  38, -11, -15,  0.12,    0.88,         1.00),
)


def drape(p):
    # Two oblique hollows with a soft ridge between them. The third fold
    # comes up from the back of the band and dies out on the disc.
    x, y = p.x + 12, p.y + 17
    u = x + 0.42*y + 0.0016*y*y
    return (0.058*x + 0.048*y
            + bell(y-7, 78) * (3.8*bell(u-14, 21) - 6.4*bell(u+10, 17)
                              - 5.2*bell(u-41, 15))
            - 5.5*bell(y + 0.26*x + 54, 15)*bell(x+31, 49))


def crown_point(i, row):
    z, rx, ry, cx, cy, strength, blend, top = courses[row]
    t = angle(i, blend)
    s, c = sin(t), cos(t)
    h = (z - 207) / 46
    fold = (3.0*sin(3*t + 1.5*h) + 1.8*sin(6*t - 2*h)
            - 10*bell(t - 1.34 - 0.48*h, 0.23)
            - 8*bell(t + 2.38 - 0.45*h, 0.24)
            - 6*bell(t + 0.91 + 0.39*h, 0.20))
    r = strength * fold
    p = oval(t, rx+r, ry+r, cy, z, 0.075)
    p.x += cx
    p.z += top*drape(p) + (1-top)*(2.1*sin(3*t + 0.7) + sin(6*t))
    p += V((s, c, 0.65)) * (2.1 * grain(p, 39))
    if row == 0 and min(i, N-i) <= 6:
        p.z -= 5*(min(i, N-i)/6)**6
    return p


cap = []
for row in range(len(courses)):
    ring = [vertex(crown_point(i, row)) for i in range(0, N, 2 if row >= 7 else 1)]
    if row == 7:
        reduce_ring(cap[-1], ring, CLOTH)
    elif row:
        strip(cap[-1], ring, CLOTH, True)
    cap.append(ring)
center = V((-11, -15, 255))
center.z += drape(center)
dome_end(cap[-1], center, CLOTH)

# The mouth of the cap fits closely above the brow. Below it, the two
# curving cheek pieces and the shorter neck curtain are one continuous cut.
outer, inner = [], []
for i in range(N):
    t = angle(i)
    q = min(i, N-i)
    z = 155.5 + 5*(q/6)**5 if q <= 6 else 160.5 + 1.4*sin(3*t)
    p = oval(t, 100, 111, -8, z)
    p += V((sin(t), cos(t), 0.4)) * (1.8*grain(p, 32))
    outer.append(vertex(p))
    inner.append(vertex(oval(t, 76, 94, -5, 160 + 1.2*cos(2*t), 0.06)))

# A pinched horizontal seam above the earflaps. Leave the front open for
# the turned-up fur panel. Its perimeter will close this part of the shell.
band = [[cap[0][i] for i in sides]]
for z, radius, depth, pull in ((189, 107, 116, 3.8), (174, 104, 114, 2.4),
                               (167, 98, 109, 1.2)):
    line = []
    for i in sides:
        t = angle(i)
        f = pull*(sin(5*t + z/13) + 0.6*sin(9*t - z/17))
        p = oval(t, radius+f, depth+f, -9, z + 2.2*sin(3*t + 0.7))
        line.append(vertex(p))
    band.append(line)
band.append([outer[i] for i in sides])
for a, b in zip(band, band[1:]):
    strip(a, b, CLOTH)

# Inner lining follows the skull instead of spanning the head opening.
prev = inner
for z, rx, ry in ((190, 69, 86), (217, 52, 65), (235, 32, 40)):
    ring = [vertex(oval(angle(i), rx, ry, -4, z, 0.04)) for i in range(0, N, 2)]
    if len(prev) == N:
        reduce_ring(prev, ring, DARK)
    else:
        strip(prev, ring, DARK, True)
    prev = ring
dome_end(prev, (0, -4, 245), DARK)

# The finished cloth stops about 16 mm short of the cut edge. At the
# scallop the seam walks forward as well as up, keeping the binding wide
# on the rising part of the hem. The last two columns at each front edge
# are also turned-out fur, continuous with the roll across the nape.
hem = (
    (108, 24, 56), (110, 21, 46), (111, 14, 40), (112, 4, 36),
    (112, -7, 35), (111, -20, 37), (108, -31, 44), (103, -42, 59),
    (96, -52, 74), (87, -63, 82), (78, -79, 84), (66, -96, 82),
    (48, -111, 78), (25, -120, 76), (0, -123, 75),
)
seam = (
    (107, 25, 71), (109, 17, 66), (110, 8, 59), (111, 2, 53),
    (111, -5, 51), (111, -13, 52), (110, -20, 58), (106, -29, 70),
    (99, -40, 85), (90, -56, 97), (79, -77, 100), (66, -96, 98),
    (48, -111, 95), (25, -120, 91), (0, -123, 92),
)
lining_angles = (-10, -7, -4, -2, 0, 4, 9, 17, 25, 34, 42, 54, 66, 78, 90)
# The centre of the left lobe turns up most. Fade the bend before the nape.
curl = (0.0, 0.36, 0.78, 1.0, 1.0, 0.90, 0.60, 0.22, 0.0)


def lobe(i, row):
    k = min(i, N-i) - 6
    side = 1 if i <= 20 else -1
    t = angle(i)
    ear = min(1.0, max(0.0, (10-k)/5))
    bend = curl[k] if side < 0 and k < len(curl) else 0.0
    lean = math.radians(lining_angles[k])
    normal = V((side*cos(lean), -sin(lean), 0))
    cut, stitch = V(hem[k]), V(seam[k])
    cut.x *= side
    stitch.x *= side
    middle = oval(t, 106, 114, -9, 115)
    middle.y -= 8*ear
    if side < 0:
        # About 25 degrees from vertical through the lower two thirds.
        middle.x -= 6*ear
        stitch += V((-21, -2, 7))*ear
        cut += V((-24, -2, 6))*ear
    if row == 1:
        p = points[outer[i]].lerp(middle, 0.49)
        p.z += 2*sin(4*t)
    elif row < 5:
        p = middle.lerp(stitch, (row-2)*0.5)
    else:
        p = stitch.lerp(cut, 0.62) + V((-3, 0, 6))*bend

    # The lining follows the longer, lower arc on the outside of the curl.
    lining = (cut if row == 5 else p) - normal*18
    if side < 0:
        lining += V((-1, 0, -5))*ear*min(1.0, (row-1)/2)
        if row == 5:
            lining.x -= 22*bend

    wrinkle = 2.1*grain(p, 27) + 1.1*sin(6*t + p.z/18)
    wrinkle += ear * (2.6*bell(k-2.1-row*0.36, 1.1) - 3.5*bell(k-4-row*0.38, 0.85))
    if row == 5 or k < 2:
        puff = 7.5 if row == 5 or k == 1 else 4.0
        wrinkle += puff + 2.3*sin(2.3*i + 1.6*row)
        p.z += 1.6*sin(1.8*i-row)
    elif row == 4:
        p.z += 1.8*sin(2.1*i)
    p += normal * wrinkle
    lining += normal * (0.6*grain(lining, 23))
    return vertex(p), vertex(lining)


def pile_normal(cell):
    a, b, c, d = (points[n] for n in cell)
    return (c-a).cross(d-b).normalized()


outside, inside = [band[-1]], [[inner[i] for i in sides]]
for row in range(1, 6):
    pair = [lobe(i, row) for i in sides]
    outside.append([p[0] for p in pair])
    inside.append([p[1] for p in pair])
    a, b = outside[-2:]
    for j in range(len(a)-1):
        cell = (a[j], a[j+1], b[j+1], b[j])
        front = j < 2 or j >= len(a)-3
        if row == 5 or front:
            if (row == 5 and j % 4 != 1) or (row < 5 and (j+row) % 2):
                nap(cell, pile_normal(cell) + V((0, 0.12, -0.3)), rng.uniform(4, 8))
            else:
                face(cell, FUR)
        else:
            face(cell, CLOTH)
    strip(inside[-2], inside[-1], FUR)

# Turned-up visor. The first roll stands above the backing like a stuffed
# lip. Its outer corners turn in and the nap changes direction over the roll.
rim = ([(i, 0) for i in fore] + [(6, j) for j in (1, 2, 3)] +
       [(i, 4) for i in reversed(fore)] + [(-6, j) for j in (3, 2, 1)])


def backing(i, j):
    if j == 0:
        return cap[0][i]
    if j == 4:
        return outer[i]
    return band[j][0 if i == 6 else -1]


def visor(i, j, lip):
    q, v = i/6, j/4
    corner = q**6 * (2*v-1)**4
    t = math.radians(q*((70 if lip else 66) - 5*corner))
    if lip:
        z = 215 - 60.5*v
        rx, ry = 118-6*v, 130-6*v
    else:
        puff = sin(math.pi*v)
        z = 209 - 50*v
        rx, ry = 123-6*v+5*puff, 136-6*v+7*puff
    z += 9*bell(q-0.04, 0.53)*(1-v)
    z += (2*v-1)*7*corner + 1.7*sin(4*q+0.5)*(1-v) + 1.6*sin(i*2.7+j)
    p = oval(t, rx, ry, -8, z, 0.105)
    pile = 4*grain(p, 19) + rng.uniform(-1.5, 1.5)
    p += V((sin(t), cos(t), 0.35*(1-2*v))) * pile
    return vertex(p)


# Neighbouring locks sweep together. Break the skyline with short patches
# between them, and stagger the roots down the face of the pad.
crest = (8, 14, 0, 11, 16, 8, 0, 14, 10, 0, 13, 8)
sweep = (-0.5, -0.34, 0.1, 0.42, 0.33, 0.1, -0.2, -0.5, -0.32, 0.1, 0.55, 0.4)
locks = ((0, 2), (0, 1, 3), (2,), (0, 1), (0, 2, 3), (1,),
         (2, 3), (0, 1, 3), (0, 2), (1,), (0, 2), (1, 3))


def brush(cell, column, up, length):
    t = math.radians((column - 5.5)*11)
    slant = sweep[column] + rng.uniform(-0.15, 0.15)
    nap(cell, V((sin(t)+slant*cos(t), cos(t)-slant*sin(t), up)), length)


root = [backing(i, j) for i, j in rim]
pad_start = len(points)
lip = [visor(i, j, True) for i, j in rim]
pad = {(i, j): visor(i, j, False) for i in fore for j in range(5)}
strip(root, lip, DARK, True)
for n, (i, j) in enumerate(rim):
    k, l = rim[n-1]
    cell = (lip[n-1], lip[n], pad[i, j], pad[k, l])
    if j == l == 0 and crest[k+6]:
        brush(cell, k+6, rng.uniform(1.15, 2.1), crest[k+6])
    elif i == k and min(j, l) != (1 if i < 0 else 2):
        nap(cell, V((i/6, 0.24, rng.uniform(0.5, 1.25))), rng.uniform(7, 12))
    else:
        face(cell, FUR)

for i in range(-6, 6):
    for j in range(4):
        cell = (pad[i, j], pad[i+1, j], pad[i+1, j+1], pad[i, j+1])
        if j in locks[i+6]:
            brush(cell, i+6, rng.uniform(0.75, 1.55), rng.uniform(7, 12.5))
        else:
            face(cell, FUR)

# Set the projection including the longest locks, keeping the brow fixed.
pad_points = points[pad_start:]
projection = 135.0 / max(p.y for p in pad_points)
for p in pad_points:
    p.y *= projection


# Follow the whole opening, from left temple along the brow, down the
# right cheek, around the scalloped bottom, then back up the other cheek.
def opening(base, sheet):
    return ([base[i] for i in fore] + [r[0] for r in sheet[1:-1]] +
            sheet[-1] + [r[-1] for r in sheet[-2:0:-1]])


def edge_direction(j):
    if 0 < j < 12:
        return V((0, 0, -1.7))
    if j in (0, 12):
        return V((0, 4, -4))
    if j < 17 or j > 45:
        return V((0, 7, -0.8))
    k = min(j-17, 45-j)
    if k == 0:
        return V((0, 7, -3))
    if k < 9:
        dy = hem[k+1][1] - hem[k-1][1]
        dz = hem[k+1][2] - hem[k-1][2]
        return V((0, -dz, dy)).normalized() * 6.5
    return V((0, 0, -6))


edge = [opening(outer, outside)]
lining_edge = opening(inner, inside)
# Three courses take the binding around to the underside. On the left,
# carry them past the fold and back underneath it in a hooked section.
for f, rounding, dx, dz in ((0.15, 0.78, 7, 14), (0.50, 1.30, 13, 14),
                            (0.85, 0.86, 10, 8)):
    row = []
    for j, (a, b) in enumerate(zip(edge[0], lining_edge)):
        p = points[a].lerp(points[b], f)
        amount = rounding if 17 <= j <= 45 else min(1.0, rounding)
        p += edge_direction(j) * (amount + rng.uniform(-0.16, 0.16))
        if 0 <= 45-j < len(curl):
            p += V((-dx, 0, dz))*curl[45-j]
        row.append(vertex(p))
    edge.append(row)
edge.append(lining_edge)

# Each tie grows from a missing cell in the fur binding. The loose tapes
# twist about their own axes and finish in slightly flared, bent ends.
def drawstring(socket, side):
    center = sum((points[n] for n in socket), V((0, 0, 0))) / 4
    if side > 0:
        path = [(0, 0, 5), (1, 1, 10), (0, 3, 21), (-4, 5, 38),
                (-9, 6, 57), (-10, 5, 75), (-9, 3, 93), (-11, 4, 105),
                (-13, 6, 109), (-14, 7, 115)]
    else:
        path = [(0, 0, 5), (-1, 0, 10), (-2, 1, 19), (-1, 3, 32),
                (3, 6, 47), (7, 10, 61), (8, 11, 77), (8, 10, 86),
                (7, 9, 90), (6, 8, 96)]
    prev = socket
    for j, (x, y, drop) in enumerate(path):
        mid = center + V((x, y, -drop))
        twist = side*(0.18*j + 0.28*sin(j*0.96))
        u = V((cos(twist), sin(twist), 0)) * side
        v = V((-sin(twist), cos(twist), 0)) * side
        w = (3.8, 3.1, 2.8, 2.8, 2.8, 2.8, 2.8, 2.8, 3.4, 3.0)[j]
        row = [vertex(mid + u*(1.8*a) + v*(w*b))
               for a, b in ((1, 1), (1, -1), (-1, -1), (-1, 1))]
        strip(prev, row, TIE, True)
        prev = row
    face(prev, TIE)


for layer, (a, b) in enumerate(zip(edge, edge[1:])):
    for j in range(len(a)):
        k = (j+1) % len(a)
        cell = (a[j], a[k], b[k], b[j])
        if (layer, j) in ((1, 20), (3, 41)):
            drawstring(cell, 1 if j == 20 else -1)
        elif j >= 12 and ((layer == 0 and j % 3 == 0) or
                          (layer == 1 and j % 2 == 1)):
            direction = pile_normal(cell)
            direction += V((rng.uniform(-0.24, 0.24), rng.uniform(-0.2, 0.2), -0.2))
            height = rng.uniform(3.5, 7.5)
            if j < 17 or j >= 45:
                height = min(height, 4.5)
            nap(cell, direction, height)
        else:
            face(cell, DARK if layer == 3 or j < 12 else FUR)


# Rolled hems, visor lip and crown welt are bevels built into the pattern.
# Triangulate before measuring so the exported triangle count is explicit.
mesh = bpy.data.meshes.new("hat")
obj = bpy.data.objects.new("hat", mesh)
bpy.context.scene.collection.objects.link(obj)
for mat in materials:
    mesh.materials.append(mat)

bm = bmesh.new()
verts = [bm.verts.new(p * 0.001) for p in points]
for ids, slot in faces:
    poly = bm.faces.new([verts[i] for i in ids])
    poly.material_index = slot

bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY')
if len(bm.faces) > 2700:
    raise ValueError("Hat exceeds its triangle budget")
if any(not e.is_manifold for e in bm.edges):
    raise ValueError("Unsealed seam in hat")
bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
bm.normal_update()
if bm.calc_volume(signed=True) < 0:
    bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    bm.normal_update()
for poly in bm.faces:
    poly.smooth = True
for e in bm.edges:
    e.smooth = e.calc_face_angle() < math.radians(40)
bm.to_mesh(mesh)
bm.free()
mesh.update()
bpy.context.view_layer.update()

result = bpy.ops.export_scene.gltf(
    filepath=destination(), export_format='GLB', export_yup=True,
    export_apply=True, export_animations=False, export_skins=False,
    export_morph=False, export_texcoords=False, export_tangents=False,
)
if 'FINISHED' not in result:
    raise RuntimeError("GLB export did not finish")
mesh.calc_loop_triangles()
bounds = [tuple(round(fn(v.co[i] for v in mesh.vertices), 5) for i in range(3))
          for fn in (min, max)]
print(obj.name, len(mesh.loop_triangles), "triangles, bounding box (m)", *bounds)
