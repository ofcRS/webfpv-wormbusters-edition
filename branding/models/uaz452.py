"""UAZ-452 passenger van with an open driving compartment and a loaded roof rack.
SPDX-License-Identifier: GPL-3.0-or-later
"""

import bpy
import bmesh
from mathutils import Vector
from math import sin, cos, pi, sqrt, atan2, radians
import os
import random
import sys


random.seed(452)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

PALETTE = {
    'paint': '616556', 'fade': '6d705f', 'shade': '4c5044',
    'rubber': '1a1b1a', 'steel': '2b2d29', 'rust': '6b5140',
    'black': '0f1110', 'glass': '20292c', 'seat': '2e2f2a',
    'canvas': '6c6a52', 'wood': '64563f', 'lamp': 'b9bdb4',
    'bare': '6b5140', 'slats': '69573f',
}


def linear(byte):
    v = int(byte, 16) / 255.0
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


materials = {}
for key, code in PALETTE.items():
    rgba = tuple(linear(code[i:i + 2]) for i in (0, 2, 4)) + (1.0,)
    mat = bpy.data.materials.new(key)
    mat.use_nodes = True
    inputs = mat.node_tree.nodes.get('Principled BSDF').inputs
    inputs['Base Color'].default_value = rgba
    inputs['Roughness'].default_value = 0.9
    inputs['Metallic'].default_value = 0.0
    mat.diffuse_color = rgba
    materials[key] = mat


# Vertices are designed in road coordinates. Only the wheel groups change
# coordinate systems when the final meshes are assembled.
class Part:
    def __init__(self, name, origin=(0, 0, 0)):
        self.name = name
        self.origin = Vector(origin)
        self.verts = []
        self.faces = []
        self.colors = []
        self.closed = []
        self.tris = 0

    def row(self, points):
        start = len(self.verts)
        self.verts.extend(tuple(Vector(p) - self.origin) for p in points)
        return list(range(start, len(self.verts)))

    def face(self, indices, color, solid=False, flip=False):
        self.faces.append(indices[::-1] if flip else indices)
        self.colors.append(color)
        self.tris += len(indices) - 2
        if solid:
            self.closed.append(len(self.faces) - 1)

    def build(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.verts, [], self.faces)
        slots = list(dict.fromkeys(self.colors))
        for key in slots:
            mesh.materials.append(materials[key])
        for face, key in zip(mesh.polygons, self.colors):
            face.material_index = slots.index(key)
        # Recalculate the closed volumes. The single-sided skins have explicit
        # winding, including the inward-facing lining of the passenger cell.
        if self.closed:
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bm.faces.ensure_lookup_table()
            bmesh.ops.recalc_face_normals(bm, faces=[bm.faces[i] for i in self.closed])
            bm.to_mesh(mesh)
            bm.free()
        mesh.update()
        for poly in mesh.polygons:
            poly.use_smooth = True
        mesh.set_sharp_from_angle(angle=radians(35))
        mesh.calc_loop_triangles()
        count = len(mesh.loop_triangles)
        print(self.name, count, 'triangles')
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = self.origin
        return count


body = Part('body')
glass = Part('glass_rear')
canvas = Part('canvas_roof')
loose = Part('loose_body')
parts = [body, glass, canvas, loose]
TAU = 2 * pi


def bridge(part, a, b, color, loop=True, solid=False, flip=False):
    for i in range(len(a) if loop else len(a) - 1):
        j = (i + 1) % len(a)
        part.face([a[i], a[j], b[j], b[i]], color, solid, flip)


def surface(part, rows, colors, loop=False, flip=False):
    previous = None
    for k, points in enumerate(rows):
        row = part.row(points)
        if k:
            color = colors if isinstance(colors, str) else colors[k - 1]
            bridge(part, previous, row, color, loop, flip=flip)
        previous = row


def volume(part, rings, color, bands=None):
    first = prev = part.row(rings[0])
    for i, ring in enumerate(rings[1:]):
        nxt = part.row(ring)
        bridge(part, prev, nxt, bands[i] if bands else color, solid=True)
        prev = nxt
    part.face(first[::-1], color, True)
    part.face(prev, color, True)


def rounded(u, v, w, h, r, n=2):
    # The perimeter is counterclockwise, starting at the top right.
    if not r:
        return [(u + a*w/2, v + b*h/2) for a, b in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    out = []
    for k, (a, b) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for i in range(n + 1):
            theta = (k + i/n) * pi/2
            out.append((u + a*(w/2-r) + r*cos(theta), v + b*(h/2-r) + r*sin(theta)))
    return out


def box(center, size, color, bevel=0, part=body, axis=2):
    # A clipped outline and inset end faces give the larger boxes a bevel
    # on all twelve edges. Small hardware uses a simple folded section.
    c = Vector(center)
    a, b = (axis+1) % 3, (axis+2) % 3
    w, h, length = size[a], size[b], size[axis]

    def layer(z, d, r):
        ring = []
        for u, v in rounded(0, 0, w-2*d, h-2*d, r, 1):
            p = c.copy()
            p[a] += u
            p[b] += v
            p[axis] += z
            ring.append(p)
        return ring

    l = length / 2
    if not bevel:
        volume(part, [layer(-l, 0, 0), layer(l, 0, 0)], color)
    elif length <= 2.1*bevel:
        volume(part, [layer(-l, 0, bevel), layer(l, 0, bevel)], color)
    else:
        rings = [layer(-l+bevel, 0, bevel), layer(l-bevel, 0, bevel)]
        low, high = [part.row(row) for row in rings]
        bridge(part, low, high, color, solid=True)
        for edge, z in ((low, -l), (high, l)):
            cap = part.row(layer(z, bevel, 0))
            part.face(cap, color, True)
            for i in range(4):
                j = (i+1) % 4
                part.face([edge[2*i], edge[2*i+1], cap[i]], color, True)
                part.face([edge[2*i+1], edge[2*j], cap[j], cap[i]], color, True)


def circle(center, u, v, radius, n, phase=0):
    c = Vector(center)
    return [c + radius*(cos(phase+i*TAU/n)*u + sin(phase+i*TAU/n)*v) for i in range(n)]


X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def rod(a, b, radius, color, n=6, part=body):
    direction = (Vector(b) - Vector(a)).normalized()
    u = direction.cross(Z if abs(direction.z) < .9 else Y).normalized()
    v = direction.cross(u)
    volume(part, [circle(p, u, v, radius, n, pi/n) for p in (a, b)], color)


def rail(a, b, width, color, part=body, height=None):
    d = (Vector(b)-Vector(a)).normalized()
    u = d.cross(Z if abs(d.z) < .95 else Y).normalized() * (width/2)
    v = d.cross(u).normalized() * ((height or width)/2)
    volume(part, [[Vector(p)+du*u+dv*v for du, dv in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
                  for p in (a, b)], color)


def path(points, width, color, part=body, height=None):
    for a, b in zip(points, points[1:]):
        rail(a, b, width, color, part, height)


def patch(part, coords, color, flip=False):
    part.face(part.row(coords), color, flip=flip)


def interpolate(table, z):
    for (a, p), (b, q) in zip(table, table[1:]):
        if z <= b:
            return p + (q-p) * (z-a)/(b-a)
    return table[-1][1]


# The straight stretches of the waist stop at the tangencies of four
# elliptical corners. The front panel bows forward between the headlights.
WIDTH = [(.50, .965), (.84, .984), (1.26, .986), (1.335, .979), (1.89, .923)]
NOSE = [(.50, 2.092), (.84, 2.147), (1.26, 2.153), (1.335, 2.143), (1.89, 2.043)]
TAIL = [(.50, 1.997), (.84, 2.012), (1.26, 2.014), (1.335, 2.010), (1.89, 1.979)]
A, B = -1.745, 1.835
F, R = .746, .738
AXLES = (1.16, -1.14)


def width(z):
    return interpolate(WIDTH, z)


def side(s, y, z, d=0):
    return (s*(width(z)+d), y, z)


def front(x, z, d=0):
    return (x, interpolate(NOSE, z) - .023*(abs(x)/F) + d, z)


def rear(x, z, d=0):
    return (x, -interpolate(TAIL, z)-d, z)


def corner(s, end, z, delta=0, n=4):
    x0, y0 = (F, B) if end == 1 else (R, A)
    y_tip = front(F, z)[1] if end == 1 else rear(R, z)[1]
    return [(s*(x0+(width(z)-x0+delta)*cos(i*pi/(2*n))),
             y0+(y_tip-y0+end*delta)*sin(i*pi/(2*n)), z) for i in range(n+1)]


def perimeter(z, d):
    # Viewed from above, the ring runs from the right front to the left.
    return (corner(1, 1, z, d) + [front(0, z, d)] + corner(-1, 1, z, d)[::-1]
            + corner(-1, -1, z, d) + corner(1, -1, z, d)[::-1])


levels = [.52, .84, 1.26, 1.335, 1.89]
# Run the crease across the tangency below the left lamp. Both sides of
# the bend share vertices, with the displacement turning into the corner.
valance = []
for z, depth in ((.52, 0), (.582, 0), (.641, .011), (.696, .029),
                 (.725, .020), (.783, .008), (.84, 0)):
    row = [front(x, z, -depth*f) for x, f in
           ((0, 0), (-.574, 0), (-.632, .28), (-.703, .83), (-F, 1))]
    for i, (x, y, _) in enumerate(corner(-1, 1, z)[-2::-1], 1):
        d = depth * (.64, 0, 0, 0)[i-1]
        row.append((x+d*sin(i*pi/8), y-d*cos(i*pi/8), z))
    valance.append(row)
surface(body, valance, 'shade')

for s in (-1, 1):
    for end in (-1, 1):
        start = 1 if s < 0 and end == 1 else 0
        surface(body, [corner(s, end, z) for z in levels[start:]],
                ['shade', 'paint', 'paint', 'paint'][start:], flip=s*end < 0)
        if end == 1:
            surface(body, [corner(s, end, z, -.044) for z in (.55, .84, 1.335, 1.89)],
                    'seat', flip=s > 0)

surface(body, [[front(x, z) for x in (0, F)] for z in levels[:2]], 'shade', flip=True)
surface(body, [[front(x, z) for x in (-F, 0, F)] for z in levels[1:4]], 'paint', flip=True)
surface(body, [[front(x, z, -.046) for x in (-F, 0, F)] for z in (.55, .84, 1.335)],
        'seat')
surface(body, [[rear(x, z) for x in (-R, R)] for z in levels], 'shade')
waist = []
for z, d in ((1.252, -.002), (1.27, .014), (1.298, .016), (1.314, -.002)):
    outline = perimeter(z, d)
    outline[11:11] = [side(-1, y, z, d) for y in (1.62, .72)]
    waist.append(body.row(outline))
for a, b, color in zip(waist, waist[1:], ('steel', 'paint', 'fade')):
    for i in range(len(a)):
        j = (i+1) % len(a)
        body.face([a[i], a[j], b[j], b[i]], 'shade' if i == 11 and color == 'paint' else color)


def dented_panel(s, border, cy, cz, depth):
    # Join two uneven octagons to the four existing corners of the panel.
    # The shallow shoulder and the off-centre floor catch different light.
    contour = [(-.138, -.079), (-.067, -.130), (.095, -.115), (.158, -.046),
               (.140, .078), (.039, .128), (-.094, .107), (-.155, .031)]

    def point(dy, dz, amount):
        z = cz+dz
        x = width(.52) + (width(.89)-width(.52))*(z-.52)/.37
        return (s*(x-depth*amount), cy+dy, z)

    outer = body.row(point(y, z, 0) for y, z in contour)
    inner = body.row(point(y*.48+.019*s, z*.39-.013, f) for (y, z), f in
                     zip(contour, (.45, .65, .82, .61, .32, .44, .65, .58)))
    center = body.row([point(.026*s, -.022, 1)])[0]
    for i in range(4):
        j = (i+1) % 4
        body.face([border[i], outer[2*i+1], outer[2*i]], 'paint', flip=s < 0)
        body.face([border[i], border[j], outer[2*j], outer[2*i+1]], 'paint', flip=s < 0)
    bridge(body, outer, inner, 'paint', flip=s < 0)
    for i in range(8):
        body.face([inner[i], inner[(i+1) % 8], center], 'paint', flip=s < 0)


def sill_rust(s, y, length, height):
    # The chips straddle the rolled sill and feather out into the paint.
    profile = [(0, .30, .35), (.14, .16, .49), (.23, .21, .81), (.41, .08, .62),
               (.55, .19, 1), (.62, .24, .68), (.81, .30, .52), (1, .21, .25)]
    bottom, top = [], []
    for t, low, high in profile:
        v = y+length*t
        z = .523+height*(high+.12*sin(53*v+s)*sin(pi*t))
        bottom.append((s*.984, v, .523+height*low))
        top.append((s*(.984-.008*max(0, min(1, (z-.555)/.02))), v, z))
    surface(body, [bottom, top], 'bare', flip=s < 0)


def quarter_edge(s, border):
    # End the brushed-on colour a little short of the sliding door seam.
    # Share the zigzag between both paints so there is no overlay to flicker.
    a, b, c, d = border
    left, right = [a], [b]
    line = []
    for k, (t, offset) in enumerate(((0, .031), (.23, .046), (.39, .038), (.47, .069),
                                     (.63, .066), (.88, .102), (1, .095))):
        if 0 < t < 1:
            left.extend(body.row([Vector(body.verts[a]).lerp(Vector(body.verts[d]), t)]))
            right.extend(body.row([Vector(body.verts[b]).lerp(Vector(body.verts[c]), t)]))
        u = (offset+.012*sin(k+s))/.25
        lower = Vector(body.verts[b]).lerp(Vector(body.verts[a]), u)
        upper = Vector(body.verts[c]).lerp(Vector(body.verts[d]), u)
        line.extend(body.row([lower.lerp(upper, t)]))
    left.append(d)
    right.append(c)
    bridge(body, left, line, 'shade', loop=False, flip=s > 0)
    bridge(body, line, right, 'paint', loop=False, flip=s > 0)

# Each wheel opening is part of the lower skin's outline. The rolled edge
# curls under the body and continues into a dark, deep wheel housing.
arch_radius = sqrt(.44**2 + .135**2)
arch_angle = atan2(.135, .44)
angles = [pi - arch_angle - i*(pi-2*arch_angle)/12 for i in range(13)]
for s in (-1, 1):
    stations = [(A, .52)]
    for axle in reversed(AXLES):
        stations.extend((axle+arch_radius*cos(t), .385+arch_radius*sin(t)) for t in angles)
    stations.extend([(-.45, .52), (-.055, .52), (.35, .52),
                     (1.62, .52), (B, .52)])
    stations.sort()
    skin = [[], [], [], []]
    for y, bottom in stations:
        # Vary the brush line above the rear arch without moving its lip.
        edge = .89
        if A < y < -.45:
            edge += .038*sin(12*y+s) + .023*cos(37*y) + .016
            edge = max(edge, bottom+.033)
        for k, z in enumerate((bottom, edge, 1.26, 1.335)):
            skin[k].append(side(s, y, z))
    rows = [body.row(row) for row in skin]
    for k in range(3):
        for j in range(len(stations)-1):
            y = (stations[j][0] + stations[j+1][0])/2
            border = [rows[k][j], rows[k][j+1], rows[k+1][j+1], rows[k+1][j]]
            if k == 0 and -.70 < y < -.45:
                quarter_edge(s, border)
                continue
            if k == 0 and ((s < 0 and -.45 < y < -.055) or (s > 0 and -.055 < y < .35)):
                dented_panel(s, border, y, .714 if s < 0 else .688, .028 if s < 0 else .024)
                continue
            if k == 0 and s < 0 and .35 < y < .72:
                dented_panel(s, border, y, .74, .018)
                continue
            replaced = s < 0 and .72 < y < 1.62
            color = 'shade' if replaced or k == 0 and y < -.45 else 'paint'
            body.face(border, color, flip=s < 0)
    chips = [(-.67, .166, .069), (-.389, .25, .047), (.232, .102, .041),
             (.476, .21, .054), (1.637, .131, .073)] if s < 0 else [
        (-.631, .147, .039), (-.193, .183, .067), (.093, .081, .046),
        (.398, .265, .061), (1.679, .109, .049)]
    for chip in chips:
        sill_rust(s, *chip)
    for axle in AXLES:
        def arc(radius, x):
            return [(s*x, axle+radius*cos(t), .385+radius*sin(t)) for t in angles]

        lip = [[side(s, axle+arch_radius*cos(t), .385+arch_radius*sin(t)) for t in angles],
               arc(.450, 1.0), arc(.427, 1.0), arc(.415, .966), arc(.415, .686)]
        surface(body, lip, ['fade', 'paint', 'shade', 'black'], flip=s > 0)
        # Follow the chords of the lip so the flakes meet the rolled edge.
        for start in ((.4, 7.1) if s*axle < 0 else (2.6, 9.0)):
            strip = [[], []]
            for step, reach in ((0, .002), (.42, .016), (.79, .009), (1.08, .034),
                                (1.53, .019), (1.81, .024), (2.43, .001)):
                t = start+step
                j = int(t)
                for k, r in enumerate((.458-.0015*sin(9*t), arch_radius+reach)):
                    a, b = arc(r, 1.0)[j:j+2]
                    strip[k].append(Vector(a).lerp(Vector(b), t-j))
            surface(body, strip, 'bare', flip=s < 0)
        patch(body, arc(.415, .686), 'black', flip=s > 0)
        # The inner arch lid is also visible under the seats.
        if axle > 0:
            surface(body, [arc(.423, .684), arc(.423, .961)], 'steel', flip=s > 0)
            patch(body, arc(.423, .684), 'seat', flip=s < 0)
    for a, b in ((A, -1.58), (-.70, .72), (1.60, B)):
        box((s*.929, (a+b)/2, .525), (.096, b-a, .065), 'shade', .011)
    inside = [(.70, .55)]
    inside.extend((AXLES[0]+.423*cos(t), .385+.423*sin(t)) for t in angles)
    inside.append((B, .55))
    surface(body, [[side(s, y, z, -.044) for y, z in inside],
                   [side(s, y, .84, -.044) for y, _ in inside],
                   [side(s, y, 1.335, -.044) for y, _ in inside]],
            'seat', flip=s > 0)

# These openings have a continuous steel surround, a projecting rubber seal
# and a dark return to the lining. No face spans any of the four apertures.
def opening(mapping, bounds, hole, paint, reverse):
    u0, u1, z0, z1 = bounds
    u, z, w, h, r = hole
    corners = rounded((u0+u1)/2, (z0+z1)/2, u1-u0, z1-z0, 0)

    def ring(inset, depth):
        return body.row(mapping(a, b, depth)
                        for a, b in rounded(u, z, w-2*inset, h-2*inset, r-inset, 3))

    def surround(edge, d, color, flip):
        outer = body.row(mapping(a, b, d) for a, b in corners)
        for i in range(4):
            j = (i+1) % 4
            for k in range(3):
                t = 4*i+k
                body.face([outer[i], edge[t+1], edge[t]], color, flip=flip)
            body.face([outer[i], outer[j], edge[4*j], edge[4*i+3]], color, flip=flip)

    prev = ring(0, 0)
    surround(prev, 0, paint, reverse)
    for inset, depth, color in ((.009, .012, paint), (.028, .012, 'rubber'),
                                (.028, -.044, 'black')):
        nxt = ring(inset, depth)
        bridge(body, prev, nxt, color, flip=reverse)
        prev = nxt
    surround(prev, -.044, 'seat', not reverse)


for s in (-1, 1):
    opening(front, (min(0, s*F), max(0, s*F), 1.335, 1.89),
            (s*.377, 1.613, .731, .543, .087), 'paint', True)
    mapping = lambda y, z, d: side(s, y, z, d)
    opening(mapping, (.72, 1.62, 1.335, 1.89), (1.17, 1.612, .864, .535, .081),
            'shade' if s < 0 else 'paint', s < 0)
    for start, end in ((A, .72), (1.62, B)):
        surface(body, [[side(s, y, z) for y in (start, end)] for z in (1.335, 1.89)],
                'paint', flip=s < 0)
    surface(body, [[side(s, y, z, -.044) for y in (1.62, B)] for z in (1.335, 1.89)],
            'seat', flip=s > 0)
    # A narrow sliding light channel divides each open cab window.
    rail(mapping(1.415, 1.367, -.007), mapping(1.415, 1.865, -.007), .022, 'steel')
    rod(front(.075*s, 1.349, -.01), front(.075*s, 1.349, .041), .018, 'steel')
    rail(front(.075*s, 1.349, .033), front(.54*s, 1.507, .036), .018, 'steel')
    rail(front(.314*s, 1.464, .041), front(.694*s, 1.536, .038), .021, 'rubber')

# The roof shoulder starts below the drip rail. The crown is broad and
# nearly flat between the longitudinal pressings.
def roof_ring(z, w, nose, tail):
    return [(x*w/.923, y*(nose/2.043 if y >= 0 else tail/1.979), z)
            for x, y, _ in perimeter(1.89, 0)]


roof = [roof_ring(*profile) for profile in (
    (1.89, .923, 2.043, 1.979), (1.923, .914, 2.028, 1.967),
    (1.976, .886, 1.991, 1.937), (2.028, .830, 1.934, 1.878),
    (2.066, .751, 1.852, 1.804), (2.087, .625, 1.73, 1.68))]
surface(body, roof, ['paint', 'paint', 'fade', 'fade', 'fade'], loop=True)
patch(body, roof[-1], 'fade')
surface(body, [roof_ring(*profile) for profile in (
    (1.892, .922, 2.042, 1.978), (1.899, .948, 2.063, 1.999),
    (1.924, .948, 2.063, 1.999), (1.931, .907, 2.019, 1.956))],
    ['black', 'shade', 'paint'], loop=True)
for i in range(-3, 4):
    x = i*.18
    volume(body, [[(u, v, z) for u, v in rounded(x, .03, w, length, .014, 1)]
                  for z, w, length in ((2.081, .082, 3.28), (2.100, .047, 3.21))],
           'fade' if i % 2 else 'paint')

# The roof lining turns upwards immediately inside the window headers.
lining = [perimeter(1.89, -.044), roof_ring(1.97, .829, 1.94, 1.88),
          roof_ring(2.028, .705, 1.798, 1.768)]
surface(body, lining, 'seat', loop=True, flip=True)
patch(body, lining[-1], 'seat', True)
bulkhead = [(-.955, .51), (.955, .51), (.955, 1.34), (.898, 1.89),
            (.838, 1.977), (.72, 2.037), (-.72, 2.037),
            (-.838, 1.977), (-.898, 1.89), (-.955, 1.34)]
volume(body, [[(x, y, z) for x, z in bulkhead] for y in (.656, .70)], 'black')
box((0, -.64, .527), (1.39, 2.70, .072), 'steel', .015)
floor = []
for z in (.493, .55):
    half = [(.688, .697, z), (.688, 1.564, z), (.923, 1.564, z)]
    half.extend(corner(1, 1, z, -.032))
    floor.append(half + [front(0, z, -.032)] + [(-x, y, z) for x, y, z in reversed(half)])
volume(body, floor, 'rubber')
for s in (-1, 1):
    box((s*.803, .00, .514), (.249, 1.40, .055), 'steel')
    box((s*.797, -1.747, .521), (.235, .302, .055), 'steel')
    for end in (-1, 1):
        base = corner(s, end, .52)
        base.append((s*.67, base[-1][1], .52))
        base.append((s*.67, base[0][1], .52))
        patch(body, base, 'black', s*end > 0)


def panel(part, mapping, u, z, w, h, r, offset, color, reverse=False, n=2):
    patch(part, [mapping(a, b, offset) for a, b in rounded(u, z, w, h, r, n)], color, reverse)


def fixed_window(mapping, u, w, reverse=False, base=0.0):
    z, h = 1.61, .456
    rings = []
    for inset, depth in ((0, .006), (.013, .026), (.035, .026), (.035, .007)):
        rings.append([mapping(a, b, depth+base) for a, b in
                      rounded(u, z, w-2*inset, h-2*inset, .087-inset, 3)])
    surface(body, rings, ['steel', 'rubber', 'black'], loop=True, flip=reverse)
    patch(body, rings[-1], 'black', reverse)
    panel(glass, mapping, u, z, w-.074, h-.074, .050, .016+base, 'glass', reverse, 3)


for s in (-1, 1):
    mapping = lambda y, z, d: side(s, y, z, d)
    windows = [(-1.115, 1.063), (-.05, .702)] if s > 0 else [
        (-1.337, .661), (-.555, .748), (.24, .723)]
    for y, w in windows:
        fixed_window(mapping, y, w, s < 0)
    if s > 0:
        rail(mapping(-1.31, 1.403, .017), mapping(-1.31, 1.815, .017), .018, 'rubber')
    # Keep the door shut lines outside the waist stamping.
    for y in ((.72, 1.62, -.45, .35) if s > 0 else (.72, 1.62)):
        path([mapping(y, z, d) for z, d in ((.547, .008), (.84, .008), (1.255, .007),
                                            (1.293, .010), (1.336, .007), (1.888, .008))],
             .012, 'black')
    for y in ((.833, -.34) if s > 0 else (.833,)):
        panel(body, mapping, y, 1.18, .173, .064, .022, .007, 'steel', s < 0, 1)
        box(mapping(y, 1.189, .007), (.014, .139, .025), 'shade')
    for y in ((1.615, .353) if s > 0 else (1.615,)):
        for z in (.743, 1.191):
            box(mapping(y, z, .006), (.016, .076, .066), 'shade')
    # Fuel fillers and pressed intake louvers break up the rear quarters.
    c = -.565 if s > 0 else .457
    rod((s*.976, c, .94), (s*.993, c, .94), .073, 'steel', 12)
    patch(body, circle((s*1.0, c, .94), Y, Z, .052, 10), 'shade', s < 0)
    for k in range(5):
        z = 1.055 + .038*k
        panel(body, mapping, -1.463, z, .297, .023, .009, .009, 'black', s < 0, 1)

# The two rear doors have separate outer skins and a common dark reveal.
# One skin unhooks, leaving the hinge stubs, inner door and window seal.
for s in (-1, 1):
    u = s*.367
    surface(body, [[rear(x, z, .007) for x in (u-.365, u+.365)]
                   for z in (.535, .84, 1.26, 1.335, 1.877)], 'black')
    leaf = loose if s > 0 else body
    surface(leaf, [[rear(u-.353+trim, z, .008), rear(u-.341+trim, z, d),
                    rear(u+.341-trim, z, d), rear(u+.353-trim, z, .008)]
                   for z, d, trim in ((.555, .015, .026), (.581, .024, 0),
                                      (.84, .024, 0), (1.335, .024, 0),
                                      (1.837, .024, 0), (1.863, .015, .026))],
            ['shade', 'paint', 'paint', 'paint', 'fade'])
    fixed_window(rear, u, .60, base=.024)
    for z in (.748, 1.705):
        box(rear(s*.723, z, .045), (.154, .034, .049), 'shade')
        rod(rear(s*.765, z-.046, .054), rear(s*.765, z+.046, .054), .018, 'steel')
    for z, r, color in ((.77, .069, 'rust'), (.94, .054, 'lamp')):
        p = Vector(rear(s*.836, z, -.043))
        volume(body, [circle(p-Y*d, X, Z, radius, 10)
                      for d, radius in ((0, r+.013), (.059, r+.013), (.069, r))],
               color, ['rubber', 'steel'])
box(rear(.114, 1.13, .057), (.147, .044, .029), 'steel')

# The spare has a shallow dished carrier and a fitted fabric cover.
def rear_disc(part, x, z, profile, color, n=24, bands=None):
    volume(part, [circle((x, y, z), X, Z, r, n) for y, r in profile], color, bands)


rear_disc(body, -.369, .972, [(-2.026, .312), (-2.054, .367), (-2.138, .367),
                             (-2.165, .319)], 'rubber')
rear_disc(body, -.369, .972, [(-2.151, .211), (-2.174, .196)], 'shade', 16)
rear_disc(body, -.369, .972, [(-2.17, .073), (-2.19, .06)], 'steel', 8)
rear_disc(loose, -.369, .972, [(-2.061, .376), (-2.145, .378),
                               (-2.184, .337), (-2.199, .282)], 'shade',
          bands=['steel', 'shade', 'paint'])

# The headlight buckets follow the slight V of the nose. The inset lenses
# are intentionally dull, with no emission even in the small indicators.
for s in (-1, 1):
    for x, z, r, color, n in ((.62, .98, .123, 'lamp', 16), (.63, 1.189, .052, 'rust', 10)):
        c = Vector(front(s*x, z))
        rings = [circle(c + d*Y, X, Z, r*scale, n) for d, scale in
                 ((-.021, 1.04), (.025, 1.04), (.043, .85), (.047, .697))]
        volume(body, rings, color, ['black', 'shade', 'steel'])

# The grille stamping has a flat face across the bend in the lower valance.
def grille(x, z, d):
    return (x, 2.147 - .023*(abs(x)/F) + d, z)


def nose_panel(part, w, h, z, r, d, color):
    # Split the inset down the centre so the fold in the nose stays visible.
    for s in (-1, 1):
        half = [(0, z-h/2)]
        for k in range(2):
            for j in range(5):
                a = (k-1+j/4)*pi/2
                half.append((s*(w/2-r+r*cos(a)), z+(2*k-1)*(h/2-r)+r*sin(a)))
        half.append((0, z+h/2))
        mapping = grille if z < 1 else front
        rim = [mapping(x, height, d) for x, height in half]
        patch(part, rim, color, s > 0)
        surface(part, [[front(x, height, -.004) for x, height in half], rim],
                'shade', flip=s > 0)


nose_panel(body, .921, .237, .861, .112, .010, 'shade')
for i in range(-8, 9):
    x = i*.049
    h = .17 - .065*(abs(i)/8)**5
    outer = [grille(u, z, .027) for u, z in rounded(x, .866, .039, h+.015, .015, 1)]
    inner = [grille(u, z, .017) for u, z in rounded(x, .866, .026, h, .011, 1)]
    surface(body, [outer, inner], 'steel', loop=True, flip=True)
    patch(body, inner, 'black', True)
nose_panel(body, .637, .213, 1.119, .101, .010, 'black')
nose_panel(loose, .605, .182, 1.119, .089, .024, 'paint')
for x in (-.173, .173):
    box(front(x, 1.214, .027), (.087, .026, .026), 'steel', part=loose)

# Recess the front face locally under the two turns of rope so that the
# line clears the steel without exceeding the original 2.2 m nose limit.
for end in (-1, 1):
    y = 2.142 if end > 0 else -2.142
    outline = [(-.981, -.168), (-.818, .058), (.818, .058), (.981, -.168),
               (.907, -.208), (.755, -.053), (-.755, -.053), (-.907, -.208)]
    if end > 0:
        recess = [(.354, .058), (.385, .026), (.491, .026), (.522, .058)]
        outline[2:2] = [(-x, d) for x, d in reversed(recess)] + recess
    volume(body, [[(x*(1-shrink), y+end*(v-inset), z) for x, v in outline]
                  for z, shrink, inset in ((.46, .009, .011), (.472, 0, 0),
                                            (.563, 0, 0), (.575, .009, .011))], 'steel')
    for x in (-.574, .574):
        box((x, end*2.006, .455), (.107, .26, .10), 'steel')


def bumper_turn(s):
    # From a tucked end, pass under, up the back and over again into the bight.
    return [(s*x, y, z) for x, y, z in (
        (.471, 2.112, .582), (.468, 2.147, .590), (.466, 2.173, .583),
        (.464, 2.184, .558), (.462, 2.184, .477), (.459, 2.173, .452),
        (.456, 2.145, .444), (.449, 2.100, .444), (.442, 2.075, .461),
        (.436, 2.073, .549), (.429, 2.093, .584), (.424, 2.117, .591),
        (.419, 2.153, .590), (.416, 2.178, .578), (.413, 2.184, .551),
        (.410, 2.184, .486), (.398, 2.181, .451))]


line = bumper_turn(-1)
for i in range(-5, 6):
    t = i/6
    line.append((.398*t, 2.145+.036*t*t, .320+.131*t*t))
line.extend(reversed(bumper_turn(1)))
line = [Vector(p) for p in line]
rope = []
u = X
for i, p in enumerate(line):
    # Carry the cross section around the bends without twisting the strands.
    before = (p-line[i-1]).normalized() if i else (line[1]-p).normalized()
    after = (line[i+1]-p).normalized() if i+1 < len(line) else before
    tangent = (before+after).normalized()
    v = tangent.cross(u).normalized()
    u = v.cross(tangent)
    rope.append(circle(p, u, v, .0155, 6))
volume(body, rope, 'canvas')

# The driver's mirror remains with the cab. The opposite bracket can tear off.
for s in (-1, 1):
    part = loose if s > 0 else body
    rod((s*.964, 1.673, 1.34), (s*1.197, 1.756, 1.494), .014, 'steel', part=part)
    rod((s*.95, 1.672, 1.59), (s*1.185, 1.754, 1.49), .012, 'steel', part=part)
    box((s*1.2, 1.754, 1.581), (.154, .042, .224), 'rubber', .018, part, 1)
    panel(part, lambda u, z, d: (u, 1.726, z), s*1.2, 1.581, .124, .193, .021, 0, 'glass')

# The engine doghouse is low between the seats. The column and steering
# wheel remain forward of the volume reserved for the driver's arms.
for s in (-1, 1):
    box((s*.493, 1.196, .646), (.341, .399, .191), 'steel')
    box((s*.493, 1.192, .751), (.409, .493, .098), 'seat', .033)
    # Only the backs have canvas slipcovers. Their front faces stop at y=.937.
    box((s*.493, .868, 1.108), (.407, .138, .715), 'canvas', .038)
box((0, 1.276, .741), (.392, .993, .418), 'shade', .039)
box((0, 1.291, .936), (.338, .857, .028), 'seat', .019)
box((0, 1.92, 1.202), (1.707, .354, .239), 'steel', .038)
box((-.49, 1.771, 1.292), (.49, .081, .114), 'black', .021)
wheel_center = Vector((-.5, 1.735, 1.363))
rod((-.5, 1.91, .841), wheel_center, .027, 'steel', 8)
wheel_up = Vector((0, .10, sqrt(.99)))
wheel_normal = X.cross(wheel_up)
hoop = []
for j in range(6):
    a = j*TAU/6
    hoop.append(circle(wheel_center+wheel_normal*(.013*sin(a)), X, wheel_up, .181+.013*cos(a), 20))
surface(body, hoop+[hoop[0]], 'rubber', loop=True)
for s in (-1, 1):
    rail(wheel_center, wheel_center+s*.176*X+.041*wheel_up, .023, 'steel')
rod(wheel_center-.025*wheel_normal, wheel_center+.021*wheel_normal, .046, 'rubber', 8)

# The ladder frame and spring packs are exposed beneath the high sills.
for s in (-1, 1):
    box((s*.467, -.009, .416), (.098, 3.918, .147), 'steel')
    box((s*.727, .004, .418), (.33, 1.198, .222), 'shade', .029)
    for y in (-.411, .414):
        box((s*.728, y, .416), (.342, .048, .232), 'steel')
    for y in AXLES:
        path([(s*.551, y+dy, z) for dy, z in
              ((-.575, .467), (-.287, .368), (0, .335), (.287, .368), (.575, .467))],
             .076, 'steel', height=.039)
        volume(canvas, [[(s*x, y-.446+dy, z) for x, dy in
                         ((.689, -.015), (.966, -.015), (.966, .015), (.689, .015))]
                        for z in (.301, .554)], 'rubber')
for y in AXLES:
    rod((-.765, y, .385), (.765, y, .385), .057, 'steel', 8)
    rod((-.211, y, .385), (.055, y, .385), .085, 'black', 10)
box((.891, -.047, .368), (.21, .831, .057), 'steel', .015)
for y in (-.324, .244):
    box((.87, y, .419), (.082, .047, .141), 'steel')


def running_gear(s, y, index):
    suffix = ('l' if s < 0 else 'r') + str(index)
    center = Vector((s*.83, y, .385))
    tyre = Part('tyre_'+suffix, center)
    wheel = Part('wheel_'+suffix, center)
    parts.extend((wheel, tyre))

    def point(x, r, t):
        return center + Vector((s*x, r*sin(t), -r*cos(t)))

    def ring(x, r, n):
        return [point(x, r, i*TAU/n) for i in range(n)]

    # The outer corners of the tread, including the centre chevrons, lie
    # on the rolling circle. The shoulders taper into the sidewalls.
    section = [(-.092, .209), (-.11, .305), (-.085, .363), (.085, .363),
               (.11, .305), (.101, .209)]
    surface(tyre, [ring(x, r, 24) for x, r in section + section[:1]],
            ['rubber', 'rubber', 'black', 'rubber', 'rubber', 'black'], True, s < 0)
    for j in range(20):
        angle = j*TAU/20
        a, b = (-.102, .091) if j % 2 else (-.091, .102)
        footprint = [(a, -.078), (.0, 0), (b, -.078), (b, .119), (.0, .197), (a, .119)]
        volume(tyre, [[point(x, r, angle+t) for x, t in footprint] for r in (.339, .385)],
               'rubber')

    # Each stamped wheel has five genuine openings in the dished face.
    # A brake drum in the shadow of the disc closes the view through them.
    rim = [wheel.row(ring(x, r, 20)) for x, r in
           ((-.091, .218), (.092, .218), (.105, .204), (.103, .197), (.074, .182))]
    wheel.face(rim[0], 'black', flip=s > 0)
    for k, color in enumerate(('steel', 'fade', 'bare', 'shade')):
        bridge(wheel, rim[k], rim[k+1], color, flip=s < 0)
    patch(wheel, ring(.043, .205, 20), 'black', s < 0)
    inner = wheel.row(ring(.090, .097, 10))
    for i in range(5):
        border = [rim[-1][(4*i+k) % 20] for k in range(5)]
        border.extend(inner[(2*i+k) % 10] for k in (2, 1, 0))
        c = point(.082, .142, (i+.5)*TAU/5)
        cut = wheel.row(c.lerp(center+Vector(wheel.verts[v]), .411) for v in border)
        bridge(wheel, border, cut, 'paint', flip=s < 0)
    step = wheel.row(ring(.090, .063, 10))
    cap = wheel.row(ring(.110, .052, 10))
    bridge(wheel, inner, step, 'shade', flip=s < 0)
    bridge(wheel, step, cap, 'steel', flip=s < 0)
    wheel.face(cap, 'black', flip=s < 0)
    return wheel, center, s


wheels = [running_gear(s, y, i) for s in (-1, 1) for i, y in enumerate(AXLES, 1)]

# Low basket rails sit on four pairs of feet just inboard of the gutters.
# The forward part of the roof remains exposed.
for s in (-1, 1):
    for y in (-1.538, -.807, -.073, .621):
        rail((s*.827, y, 2.013), (s*.761, y, 2.16), .029, 'steel')
    for z in (2.15, 2.299):
        rail((s*.763, -1.65, z), (s*.763, .70, z), .025, 'steel')
    for y in (-1.638, -.49, .686):
        rail((s*.763, y, 2.161), (s*.763, y, 2.288), .023, 'steel')
for y in (-1.638, -.807, -.073, .686):
    rail((-.752, y, 2.15), (.752, y, 2.15), .025, 'steel', height=.023)
for y in (-1.638, .686):
    rail((-.752, y, 2.299), (.752, y, 2.299), .025, 'steel', height=.023)
for x in (-.532, -.235, .067, .375, .575):
    rail((x, -1.631, 2.166), (x, .683, 2.166), .025, 'shade')

# Soft, unequal roll sections bulge slightly between the two cinch straps.
roll = []
roll_profile = [(-1.55, .096), (-1.516, .126), (-1.207, .131),
                (-1.144, .115), (-1.083, .128), (-.482, .133), (.117, .127),
                (.178, .114), (.235, .126), (.534, .118), (.559, .092)]
for y, r in roll_profile:
    roll.append([(-.529+r*cos(t)*1.29, y, 2.303+r*sin(t)+random.uniform(-.005, .005))
                 for t in [i*TAU/10 for i in range(10)]])
volume(canvas, roll, 'canvas')
for y in (-1.144, .178):
    surface(canvas, [[(-.529+.165*cos(t), y+d, 2.303+.128*sin(t))
                      for t in [i*TAU/10 for i in range(10)]] for d in (-.027, .027)],
            'wood', loop=True, flip=True)
rail((-.463, -1.503, 2.423), (-.451, .529, 2.415), .022, 'shade', canvas)

# Battens, corner bands and a recessed lid make the long crate readable
# from overhead. The can is lying on its broad side under the end rail.
box((.219, -.949, 2.284), (.862, .508, .216), 'wood', .018, canvas)
for x in (-.116, .551):
    box((x, -.949, 2.303), (.055, .533, .25), 'shade', .01, canvas)
for i in range(5):
    box((.219, -.949+(i-2)*.093, 2.396), (.824, .084, .012), 'slats', part=canvas)
for y in (-1.132, -.768):
    box((.219, y, 2.411), (.843, .058, .020), 'wood', part=canvas)
box((.363, .208, 2.271), (.524, .361, .189), 'paint', .038, canvas)
for sign in (-1, 1):
    z = 2.369 + sign*.0035
    rail((.186, .208-sign*.13, z), (.502, .208+sign*.13, z), .024, 'shade', canvas)
for y in (.132, .275):
    rail((.606, y, 2.28), (.68, y, 2.323), .033, 'shade', canvas)
rail((.68, .122, 2.323), (.68, .286, 2.323), .036, 'shade', canvas)
rod((.598, .342, 2.31), (.65, .342, 2.344), .039, 'steel', 8, canvas)

# Stagger the two scoops along the rack. The shorter shovel rests above
# the other shaft, leaving both cutting edges exposed from overhead.
for x, tip, y, z in ((-.334, -.252, .371, 2.195), (-.275, -.205, .012, 2.245)):
    neck = Vector((tip, y, z))
    heel = Vector((x, -1.436, 2.198))
    axis = (neck-heel).normalized()
    rod(heel, neck, .020, 'wood', 7, canvas)
    rod(neck-.084*axis, neck+.064*axis, .029, 'steel', 7, canvas)
    blade = []
    for along, half, curl in ((.024, .049, .008), (.048, .101, .022),
                              (.196, .099, .024), (.267, .031, .004)):
        section = [(-half, curl), (0, 0), (half, curl)]
        blade.append([neck+along*axis+dx*X+(dz+h)*Z for h, edge in
                      ((0, section), (-.009, reversed(section))) for dx, dz in edge])
    volume(canvas, blade, 'steel')

# A folded rag is trapped under the upper edge of the left rear seal.
cloth = []
for f in (0, .42, 1):
    row = []
    for j in range(8):
        y = -1.575 + .066*j + f*.031
        z = 1.851 - f*(.252 + .033*sin(j*.76) + .012*(j % 3))
        row.append(side(-1, y, z, .028+(.012 if j % 2 else 0)))
    cloth.append(row)
surface(canvas, cloth, 'canvas')

# A single plywood sheet sits inside the right rear seal. Two skewed
# lashings run over its face from the seal to the rain gutter.
sheet = [(-1.582, 1.465), (-.659, 1.450), (-.638, 1.473),
         (-.655, 1.779), (-1.564, 1.796), (-1.589, 1.771)]
volume(canvas, [[side(1, y, z, d) for y, z in sheet] for d in (.022, .029)], 'wood')
for y, skew in ((-1.448, .034), (-.781, -.027)):
    strap = [(1.0, y, 1.400), (.999, y, 1.461), (.966, y+skew, 1.799),
             (.963, y+skew, 1.828), (.941, y+skew, 1.910)]
    surface(canvas, [[(x, v+d, z) for d in (-.012, .012)] for x, v, z in strap], 'rubber')


def triangle_count():
    return sum(p.tris for p in parts)


# Small fasteners have the lowest priority. Keep the same pattern on all
# four discs, even if the tessellation of the body is changed later.
if triangle_count() + 240 <= 15000:
    for wheel, center, s in wheels:
        for i in range(5):
            t = i*TAU/5
            c = center + Vector((s*.097, .08*sin(t), -.08*cos(t)))
            box(c, (.020, .022, .022), 'steel', part=wheel)

total = sum(p.build() for p in parts)
print('Total', total, 'triangles')
if total > 15000:
    raise RuntimeError('Vehicle exceeds the triangle budget')

args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
path_out = args[0] if args else os.path.splitext(os.path.abspath(__file__))[0] + '.glb'
bpy.ops.export_scene.gltf(
    filepath=path_out, export_format='GLB', export_yup=True, export_apply=True,
    export_materials='EXPORT', export_animations=False, export_cameras=False,
    export_lights=False,
)
