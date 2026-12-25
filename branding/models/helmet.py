"""Covered infantry helmet. Run with Blender 4.2, optionally passing -- output.glb.

SPDX-License-Identifier: GPL-3.0-or-later
"""

import bpy
import bmesh
from mathutils import Vector, noise
from math import pi, sin, cos, radians, exp
import os
import sys


# The pattern dimensions below are millimetres in the head joint's frame.
# Convert once, when handing the finished surface to Blender.
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
for pool in (bpy.data.meshes, bpy.data.materials):
    for block in list(pool):
        if not block.users:
            pool.remove(block)

scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0
noise.seed_set(4712)


def dye(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1.0)
    shader.inputs["Roughness"].default_value = 0.9
    shader.inputs["Metallic"].default_value = 0.0
    palette.append(mat)
    return len(palette) - 1


palette = []
cover = dye("cover", (.161, .169, .096))
rubber = dye("rubber", (.034, .039, .032))
strap = dye("strap", (.084, .091, .055))
lens = dye("lens", (.016, .032, .039))
metal = dye("metal", (.065, .073, .064))
lining = dye("lining", (.023, .027, .021))
elastic = dye("elastic", (.119, .124, .074))
edge = dye("binding", (.054, .060, .040))
mud = dye("mud", (.09, .07, .05))

V = Vector
points, faces, colours = [], [], []


def point(p):
    points.append(V(p))
    return len(points) - 1


def ring(coords):
    return [point(p) for p in coords]


def face(ids, mat):
    # A dart in a pattern collapses one end of a quad into a triangle.
    ids = tuple(dict.fromkeys(ids))
    if len(ids) >= 3:
        faces.append(ids)
        colours.append(mat)


def stitch(a, b, mat, loop=True):
    assert len(a) == len(b)
    for i in range(len(a) if loop else len(a) - 1):
        j = (i + 1) % len(a)
        face((a[i], a[j], b[j], b[i]), mat)


def loft(rows, mats, caps=True):
    """Successive cross sections, bevels and recesses included in the pattern."""
    assert len(mats) == len(rows) - 1
    if caps:
        face(rows[0], mats[0])
    for a, b, m in zip(rows, rows[1:], mats):
        stitch(a, b, m)
    if caps:
        face(rows[-1], mats[-1])


def radial(a):
    return V((sin(a), cos(a), 0))


up = V((0, 0, 1))
pitch = pi / 16
sectors = range(32)


def ellipse(a, rx, ry, z, cy=-6):
    return V((rx * sin(a), cy + ry * cos(a), z))


def nap(p, length=31):
    return noise.noise(p / length + V((1.74, 8.2, -3.3)),
                       noise_basis='PERLIN_ORIGINAL')


# The cut edge is nearly level above the eyebrows. A low temple tab on
# either side rises into the ear relief, then rolls down to the neck.
cut = (158, 158, 157, 155, 149, 137, 149, 162, 165,
       161, 144, 123, 111, 105, 102, 100, 100)


def hem(i):
    return cut[min(i, 32 - i)]


# One uninterrupted surface from the concave head clearance, out over
# the padded rim, then up the outside. There is no buried shell under it.
inside_top = point((0, -4, 248))
inside = ring(ellipse(i * 2 * pitch, 50, 64, 218, -4) for i in range(16))
for i in range(16):
    face((inside_top, inside[i], inside[(i + 1) % 16]), lining)
temples = ring(ellipse(i * 2 * pitch, 70, 90, 186, -4) for i in range(16))
stitch(inside, temples, lining)
opening = ring(ellipse(i * pitch, 82, 104, hem(i) + 2, -4) for i in sectors)
for i in range(16):
    l, r = temples[i], temples[(i + 1) % 16]
    a, b, c = (opening[(2 * i + k) % 32] for k in range(3))
    face((l, a, b), lining)
    face((l, b, r), lining)
    face((r, b, c), lining)


def rim(inset, rise):
    return ring(ellipse(i * pitch, 122 - inset, 144 - inset, hem(i) + rise)
                for i in sectors)


seat = rim(12, 1)
sole = rim(3.5, 0)
roll = rim(0, 4)
lip = rim(1, 11)
loft([opening, seat, sole, roll, lip], [lining, rubber, rubber, edge], False)


# Low, slack back of the goggle strap. The two returns to the cover
# give the webbing real edges even when viewed from directly overhead.
def belt(i, high, proud):
    a = i * pitch
    c = cos(a)
    z = 192 + 16 * c - 6 * cos(2 * a) + 4 * c * c
    z += 1.45 * sin(3 * a + .3) - .9 * sin(5 * a)
    rx, ry = 115 - 5 * c, 134 - 7 * c
    if high:
        z += 25
        rx -= 9 + c
        ry -= 8 + 2 * c
    return ellipse(a, rx, ry, z) + radial(a) * proud


low = ring(belt(i, False, 0) for i in sectors)
band0 = ring(belt(i, False, 5) for i in sectors)
band1 = ring(belt(i, True, 5) for i in sectors)
high = ring(belt(i, True, 0) for i in sectors)
loft([low, band0, band1, high], [edge, strap, edge], False)


def skirt(i, dz=0, proud=0):
    a = pitch * i
    p, q = points[lip[i]], points[low[i]]
    t = .42 + .08 * sin(3 * a + .7) + dz / (q.z - p.z)
    v = p.lerp(q, t)
    k = 1.7 + 2.4 * sin(9 * a + .3) + 1.5 * sin(6 * a) + 3.2 * nap(v)
    return v + radial(a) * (k + proud) + up * (1.7 * sin(5 * a + .8))


gathers = ring(skirt(i) for i in sectors)
stitch(lip, gathers, cover)
# The lower elastic ends under the two rails. Reduce the extra rows
# into a fan of triangles at each end, keeping the skirt watertight.
rear = range(11, 22)
welt0 = ring(skirt(i, 0, 4) for i in rear)
welt1 = ring(skirt(i, 14, 4) for i in rear)
welt2 = ring(skirt(i, 14) for i in rear)
back_rows = [gathers[11:22], welt0, welt1, welt2, low[11:22]]
for a, b, m in zip(back_rows, back_rows[1:], [edge, elastic, edge, cover]):
    stitch(a, b, m, False)
for i in sectors:
    j = (i + 1) % 32
    if i == 10 or i == 21:
        k, t = (10, 0) if i == 10 else (22, -1)
        for a, b in zip(back_rows, back_rows[1:]):
            face((gathers[k], a[t], b[t]), cover)
        face((gathers[k], low[k], back_rows[-1][t]), cover)
    elif i < 10 or i > 21:
        face((gathers[i], gathers[j], low[j], low[i]), cover)


# Longitudes sampled along two mirrored arcs. In plan each seam eases
# out from |x| = 25 at the crown to its keeper line at the band.
# rx, ry, front corrections, height, pitch in Z, Y centre, front/rear angles
pattern = (
    (101, 120, -6, -10, 231, 13, -6, (33.5, 34.7)),
    (93, 109, -5, -10, 247, 10, -7, (32.6, 34.6)),
    (79, 92, -2, -6, 264, 5, -8, (32.6, 34.7)),
    (60, 68, 0, -2, 278, 2, -9, (34.6, 36.4)),
    (36, 41, 0, 0, 287, 0, -9, (49.0, 49.5)),
)
seam_rise = 1.4


def crown_point(row, a, seam_height=None):
    rx, ry, dx, dy, z, dz, cy, _ = pattern[row]
    c = cos(a)
    p = ellipse(a, rx + dx * c, ry + dy * c, z + dz * c, cy)
    n = (radial(a) + up * (.44, .73, 1.14, 1.85, 3.45)[row]).normalized()
    # Keep both feet and the crest on the smooth, undistorted pattern.
    if seam_height is not None:
        return p + n * seam_height
    # Slight diagonal pulling above the elastic and broad soft dents.
    pull = sin(8 * a + .73 * row + .5) * (2.2, 1.55, .8, .5, .2)[row]
    pull -= 2.25 * exp(-((a - 4.20 + row * .085) / .14) ** 2)
    puff = 3.8 * nap(p, 35) + 1.65 * nap(p, 18) + pull
    p += n * (puff * (1 - .16 * row))
    return p


def panel(row):
    # Each seam has its own two feet and a raised crest.
    small = row == 4
    steps, seam = (4, 2) if small else (8, 3)
    delta = (6.6 if small else 5.4) / pattern[row][0]
    groups = []
    for i in range(4 * steps):
        quadrant, k = divmod(i, steps)
        longitude = radians(pattern[row][-1][int(quadrant in (1, 2))])
        if quadrant % 2:
            k = steps - k
        if k <= seam:
            a = longitude * k / seam
        else:
            a = longitude + (pi / 2 - longitude) * (k - seam) / (steps - seam)
        a = (a, pi - a, pi + a, 2 * pi - a)[quadrant]
        if k == seam:
            groups.append(ring((crown_point(row, a - delta, 0),
                                crown_point(row, a, seam_rise),
                                crown_point(row, a + delta, 0))))
        else:
            groups.append([point(crown_point(row, a))])
    return groups


def flatten(groups):
    return [v for group in groups for v in group]


rows = [panel(k) for k in range(5)]
for i, group in enumerate(rows[0]):
    j = (i + 1) % 32
    face((high[i], high[j], rows[0][j][0], group[-1]), cover)
    for a, b in zip(group, group[1:]):
        face((high[i], a, b), cover)
for k in range(3):
    stitch(flatten(rows[k]), flatten(rows[k + 1]), cover)

# Transition 32 to 16 sectors while preserving all four ridges.
def match(t):
    # The old seam is at sector 3 and the new one at sector 2.
    q, r = divmod(t, 4)
    return (8 * q + ((0, 2, 3, 6) if q % 2 == 0 else (0, 2, 5, 6))[r]) % 32


wide, narrow = rows[3:]
for i, group in enumerate(narrow):
    j = (i + 1) % 16
    start, end = match(i), match(i + 1)
    if len(group) == 3:
        stitch(wide[start], group, cover, False)
    run = [wide[start][-1]]
    k = (start + 1) % 32
    while k != end:
        run.append(wide[k][0])
        k = (k + 1) % 32
    run.append(wide[end][0])
    left, right = group[-1], narrow[j][0]
    mid = len(run) // 2
    for t, (a, b) in enumerate(zip(run, run[1:])):
        face((a, b, left if t < mid else right), cover)
    face((left, right, run[mid]), cover)

# Walk both half-rings from left to right. Reverse the entire back walk,
# including the two feet of each seam, so each rim edge is used once.
front = flatten(narrow[12:] + narrow[:5])
back = flatten(narrow[4:13])[::-1]
half = (12.5, 20, 25, 30, 33.5)
across = [-x for x in reversed(half)] + [0, *half]
spine = [front[0]]
for x in across:
    z = 292 - 5 * (x / 36) ** 2 + (seam_rise if abs(x) == 25 else 0)
    spine.append(point((x, -9, z)))
spine.append(front[-1])
stitch(front, spine, cover, False)
stitch(spine, back, cover, False)


# Rectangular webbing following an arbitrary path. Orient the broad
# face from an outward guide at each station to control the twist.
def tape(path, guides, widths, depth, material):
    path = list(map(V, path))
    sections = []
    for i, (p, guide, w) in enumerate(zip(path, guides, widths)):
        tangent = (path[min(i + 1, len(path) - 1)] - path[max(0, i - 1)]).normalized()
        h = V(guide).cross(tangent).normalized()
        n = tangent.cross(h).normalized()
        sections.append(ring(p + h * (s * w / 2) + n * (d * depth / 2)
                             for s, d in ((-1, -1), (1, -1), (1, 1), (-1, 1))))
    loft(sections, [material] * (len(sections) - 1))


def ferrule(p, axis, radius, length, mat=metal):
    axis = V(axis).normalized()
    h = axis.cross(up).normalized()
    w = axis.cross(h)
    loft([ring(p + axis * t + radius * (h * cos(i * pi / 3) + w * sin(i * pi / 3))
               for i in range(6)) for t in (0, length)], [mat])


# Six cloth keepers wrap over the upper band. Their ends dive back into
# the cover. Slight variations in width and slant break the repetition.
for i in (7, 10, 14, 18, 22, 25):
    a = pitch * i
    n = radial(a)
    across = V((cos(a), -sin(a), 0))
    p, q = points[band0[i]], points[band1[i]]
    lean = across * (2.6 * sin(5 * a))
    tape([p - n * 6 - up * 8, p + n * 3.5 - up * 1.5,
          q + n * 3.8 + up * 1.5 + lean, q - n * 11 + up * 7 + lean],
         [n] * 4, [14, 15, 15, 14], 5, elastic)


# Goggle pattern in arc length and height. A single cylindrical shield
# with a high nose scallop, a compressed foam skirt and a stepped bezel.
# Each column specifies half arc, lower edge, upper edge, inset correction.
outline = (
    (0, 205, 249, 0), (11, 201, 249, .35), (23, 188, 249, .55),
    (44, 185, 249, .1), (78, 187, 247, -.1), (101, 191, 244, -.35),
    (113, 197, 239, -.77), (117, 204, 231, -1),
)


def shield(s, z, depth):
    a = s / 127
    bend = .0027 * (z - 207) ** 2
    # Ease the rake about the upper strap line, seating the lower gasket.
    depth += .075 * (z - 224)
    rx = 117 - .42 * (z - 194) - bend
    ry = 134 - .47 * (z - 194) - bend
    # The strap pulls a little harder on the wearer's left.
    return ellipse(a, rx + depth, ry + depth, z + sin(a))


def gasket(inset, depth):
    lower, upper = [], []
    for i in range(-7, 8):
        s, bottom, top, shift = outline[abs(i)]
        sign = -1 if i < 0 else 1
        s0 = sign * (s + shift * inset)
        s1 = sign * (s + min(0, shift) * inset)
        lower.append(point(shield(s0, bottom + inset, depth)))
        upper.append(point(shield(s1, top - inset, depth)))
    return lower, upper


layers = [gasket(t, d) for t, d in
          ((2, -3), (0, 7), (0, 16), (3.5, 21), (9, 21), (10, 16.5))]
loft([bottom + top[::-1] for bottom, top in layers],
     [lining, rubber, metal, rubber, lining], False)
stitch(*layers[0], lining, False)
lower, upper = layers[-1]
bow = [lower[0]]
for i in range(-6, 7):
    s, bottom, top, shift = outline[abs(i)]
    arc = (s + 5 * (shift + min(0, shift))) * (-1 if i < 0 else 1)
    bow.append(point(shield(arc, (bottom + top) / 2, 19.5)))
bow.append(lower[-1])

# Split the glass itself along each smear. Each station gives its travel
# across the pane and the ragged lower and upper limits of the streak.
smears = {
    (0, 3): ((.06, .30, .30), (.18, .23, .54), (.34, .26, .51),
             (.48, .20, .70), (.61, .38, .63), (.77, .46, .74),
             (.96, .69, .69)),
    (1, 10): ((.09, .67, .67), (.32, .43, .70), (.46, .47, .60),
              (.58, .25, .57), (.70, .29, .44), (.83, .20, .20)),
}


def smear(bl, br, tl, tr, stroke):
    bottom, top = [], []
    for u, lo, hi in stroke:
        a = points[bl].lerp(points[br], u)
        b = points[tl].lerp(points[tr], u)
        bottom.append(point(a.lerp(b, lo)))
        top.append(bottom[-1] if lo == hi else point(a.lerp(b, hi)))
    stitch(bottom, top, mud, False)
    # Both tips are single shared vertices. Fan the clear glass out to
    # the original four corners without subdividing neighbouring panes.
    face((bl, tl, bottom[0]), lens)
    face((br, tr, bottom[-1]), lens)
    for chain, left, right in ((bottom, bl, br), (top, tl, tr)):
        mid = len(chain) // 2
        face((left, right, chain[mid]), lens)
        for k, (a, b) in enumerate(zip(chain, chain[1:])):
            face((a, b, left if k < mid else right), lens)


for row, (lo, hi) in enumerate(((lower, bow), (bow, upper))):
    for i in range(len(lo) - 1):
        stroke = smears.get((row, i))
        if stroke:
            smear(lo[i], lo[i + 1], hi[i], hi[i + 1], stroke)
        else:
            face((lo[i], lo[i + 1], hi[i + 1], hi[i]), lens)

# Wide strap ends at the two outriggers.
for side in (-1, 1):
    sections = []
    for a, d, w in ((48, 14, 28), (54, 13, 31), (58, 9, 28), (65, 3, 23)):
        sections.append(ring(shield(side * radians(a) * 127, 216 + h * w / 2, d + f * 3)
                             for h, f in ((-1, -1), (1, -1), (1, 1), (-1, 1))))
    loft(sections, [rubber, metal, edge])


# Empty NVG receiver under the nose arch. A bevel, scalloped shoulders
# and a deep dark central socket are all part of one closed casting.
def receiver(w, h, cutback, proud):
    loop = []
    for x, dz in ((-w + cutback, -h), (w - cutback, -h),
                  (w, -h + cutback), (w, h - cutback),
                  (w - cutback, h), (-w + cutback, h),
                  (-w, h - cutback), (-w, -h + cutback)):
        z = 174 + dz
        loop.append((x * (1 - .007 * dz), 134 - .24 * dz + proud, z))
    return ring(loop)


loft([receiver(28, 19, 7, -6), receiver(28, 19, 7, 8),
      receiver(25, 16, 6, 12), receiver(15, 11, 3.5, 12),
      receiver(14, 10, 3, 7)], [rubber, metal, metal, lining])


# Short curved accessory tracks. A re-entrant cross section forms both
# raised lips of the runner without pieces stacked over a solid bar.
track = ((-5, -9), (7, -9), (10, -6), (10, -3), (6, -2),
         (6, 2), (10, 3), (10, 6), (7, 9), (-5, 9))
for side in (-1, 1):
    sections = []
    pins = []
    for i, height in ((5, 158), (6, 171), (7, 181), (9, 178), (10, 162), (11, 146)):
        j = (i * side) % 32
        p, q = points[lip[j]], points[low[j]]
        n = radial(j * pitch)
        centre = p.lerp(q, (height - p.z) / (q.z - p.z)) + n * 2
        sections.append(ring(centre + n * d + up * z for d, z in track))
        pins.append((centre, n))
    for a, b in zip(sections, sections[1:]):
        for k in range(len(track)):
            l = (k + 1) % len(track)
            face((a[k], a[l], b[l], b[k]), rubber if k == 4 else metal)
    face(sections[0], metal)
    face(sections[-1], metal)
    for end, near in ((0, 1), (-1, -2)):
        c, n = pins[end]
        c = c.lerp(pins[near][0], .29)
        ferrule(c + n * 5, n, 6.3, 8, edge)


# The headsets are slim moulded shells on thick oval ear seals.
for side in (-1, 1):
    def cup_section(x, ry, rz, lift):
        loop = []
        for i in range(11):
            a = 2 * pi * i / 11
            z = rz * cos(a)
            y = -9 + ry * sin(a) * (1 + .095 * cos(a)) - .105 * z
            loop.append((side * x, y, 113 + lift + z))
        return ring(loop)

    loft([cup_section(*args) for args in
          ((83, 29, 37, 0), (88, 35, 43, 0), (96, 35, 43, 0),
           (99, 32, 40, 0), (107, 31, 38, 0), (112, 24, 29, 2))],
         [lining, rubber, edge, metal, metal])
    axis = V((side, 0, 0))
    tape([(side * x, y, z) for x, y, z in
          ((123, -9, 176), (120, -13, 156), (116, -11, 143), (114, -5, 126))],
         [axis] * 4, [12, 10, 10, 14], 6, rubber)
    ferrule(V((side * 110, -6, 132)), axis, 7.5, 11)


# Left microphone stalk with a small tapered foam windscreen.
def tube(path, radii, mat):
    path = list(map(V, path))
    sections = []
    for i, (p, radius) in enumerate(zip(path, radii)):
        axis = (path[min(i + 1, len(path) - 1)] - path[max(0, i - 1)]).normalized()
        u = axis.cross(up).normalized()
        v = axis.cross(u)
        sections.append(ring(p + radius * (u * cos(k * .4 * pi) + v * sin(k * .4 * pi))
                             for k in range(5)))
    loft(sections, [mat] * (len(sections) - 1))


tube([(-108, 9, 100), (-115, 33, 84), (-98, 69, 65),
      (-72, 94, 55), (-41, 104, 52)], [5, 3.5, 2.7, 2.7, 3], metal)
tube([(-51, 101, 53), (-46, 103, 52), (-30, 106, 51), (-26, 106, 51)],
     [4, 7.5, 7.5, 4.5], rubber)


# Four-point suspension. The rear branch skirts the ear cushion and
# joins the cheek strap at the slider. From there the webbing follows
# the outside of the jaw, turning forward into the wings of the cup.
for side in (-1, 1):
    def handed(seq):
        return [(side * x, y, z) for x, y, z in seq]

    cheek = handed([(95, 45, 158), (86, 40, 128), (81, 34, 95),
                    (78, 31, 70), (67, 51, 55), (56, 66, 49),
                    (42, 78, 45), (29, 85, 44)])
    normals = handed([(1, 0, 0), (1, .1, 0), (1, .2, 0), (1, .28, -.1),
                      (.9, .5, -.12), (.8, .65, -.1), (.62, .8, -.05), (.5, .87, 0)])
    tape(cheek, normals, [17, 15, 15, 15, 14, 13, 12, 10], 4.8, strap)
    rear_sling = handed([(90, -57, 151), (84, -52, 99), (81, -36, 75),
                         (79, -8, 64), (77, 32, 69)])
    tape(rear_sling, [(side, 0, 0)] * 5, [17, 15, 14, 14, 14], 4.8, strap)
    # Rolled edges of the webbing adjuster, canted along the strap.
    slider = []
    for h in (-8, 8):
        slider.append(ring((side * (78 + d + .23 * h), 32 + w - .39 * h,
                            70 + h + .39 * w)
                           for d, w in ((-4, -10), (4, -10), (7.5, -6),
                                        (7.5, 6), (4, 10), (-4, 10))))
    loft(slider, [metal])

# A 12 mm high cup around the front of the chin. Roll both outer edges
# and carry the same section around the jaw without lifting the ends.
cradle = []
for angle in range(-36, 37, 12):
    n = radial(radians(angle))
    centre = V((0, 93, 44)) + (n - V((0, 1, 0))) * 57
    cradle.append(ring(centre + n * d + up * z
                       for d, z in ((-4, -6), (1, -6), (4, -3),
                                    (4, 3), (1, 6), (-4, 6))))
loft(cradle, [edge, rubber, rubber, rubber, rubber, edge])


mesh = bpy.data.meshes.new("helmet")
mesh.from_pydata([p * .001 for p in points], [], faces)
for mat in palette:
    mesh.materials.append(mat)
for poly, material in zip(mesh.polygons, colours):
    poly.material_index = material
mesh.update()

bm = bmesh.new()
bm.from_mesh(mesh)
assert all(e.is_manifold for e in bm.edges), "Unclosed pattern"
bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
bm.normal_update()
for f in bm.faces:
    f.smooth = True
for e in bm.edges:
    e.smooth = e.calc_face_angle() < radians(40)
bm.to_mesh(mesh)
bm.free()
mesh.update()
mesh.calc_loop_triangles()
triangles = len(mesh.loop_triangles)
if triangles > 3000:
    raise RuntimeError("Helmet exceeds triangle budget: %d" % triangles)

helmet = bpy.data.objects.new("helmet", mesh)
scene.collection.objects.link(helmet)
bpy.context.view_layer.update()

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
output = args[0] if args else os.path.join(os.path.dirname(os.path.abspath(__file__)), "helmet.glb")
bpy.ops.export_scene.gltf(filepath=output, export_format='GLB', export_yup=True,
                          export_apply=True, export_animations=False, export_skins=False,
                          export_morph=False, export_texcoords=False, export_tangents=False)
bounds = [tuple(round(fn(c[i] for c in helmet.bound_box), 5) for i in range(3))
          for fn in (min, max)]
print(helmet.name, triangles, "triangles, bounding box (m)", *bounds)
