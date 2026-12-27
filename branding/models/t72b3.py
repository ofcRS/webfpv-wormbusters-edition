"""A winter-service T-72B3 with a field-welded roof screen, for Blender 4.2.
SPDX-License-Identifier: GPL-3.0-or-later
"""

import bpy
import bmesh
from mathutils import Vector
import math
import os
import random
import sys


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
random.seed(7242)

sin, cos, pi = math.sin, math.cos, math.pi
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
AXES = (X, Y, Z)
RING = Vector((0, .30, 1.35))
OL, DK, FA, RB, ST, FE, OX, BK, CV, WD, GL = range(11)
palette = [
    ('olive', '4d4f3d'), ('shade', '3f4135'), ('faded', '5a5a45'),
    ('rubber', '1a1b1a'), ('steel', '34312b'), ('rust', '6b5140'),
    ('oxide', '5a4334'), ('black', '0f1110'), ('canvas', '6c6a52'),
    ('wood', '64563f'), ('lamp', 'b9bdb4'),
]


def linear(byte):
    c = byte / 255
    return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4


def paint(name, hex_color):
    rgba = tuple(linear(c) for c in bytes.fromhex(hex_color)) + (1,)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = rgba
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = rgba
    shader.inputs['Roughness'].default_value = .9
    shader.inputs['Metallic'].default_value = 0
    return mat


materials = [paint(*entry) for entry in palette]


class Part:
    """Accumulate disconnected solids directly in the moving part's local frame."""

    def __init__(self, name, origin=None):
        self.name = name
        self.origin = origin or (RING if 'turret' in name else Vector((0, 0, 0)))
        self.verts = []
        self.faces = []
        self.colors = []

    def vertex(self, point):
        self.verts.append(tuple(Vector(point) - self.origin))
        return len(self.verts) - 1

    def face(self, indices, color):
        self.faces.append(tuple(indices))
        self.colors.append(color)

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.verts, [], self.faces)
        for mat in materials:
            mesh.materials.append(mat)
        mesh.polygons.foreach_set('material_index', self.colors)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        for face in bm.faces:
            face.smooth = True
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        mesh.set_sharp_from_angle(angle=math.radians(35))
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = self.origin
        mesh.calc_loop_triangles()
        print(self.name, len(mesh.loop_triangles), 'triangles')
        return len(mesh.loop_triangles)


body, turret, thrown, loose, cloth, kit, cage = parts = [
    Part(name) for name in ('body', 'turret', 'loose_turret', 'loose_hull',
                            'canvas_turret', 'canvas_hull', 'cage_turret')
]

# What turns: one part an axle, both sides of it, about its own middle. The
# name says to src/render/vehiclemodels.js how large it is. The links of the
# two tracks are a part of their own, in order, all of one shape and colour:
# there each moves on to the place of the next.
ROAD_Y = [2.15-.84*i for i in range(6)]
ROLLER_Y = [-1.6, 0, 1.6]
links = Part('links')
roads = [Part(f'wheel_road{i+1}', Vector((0, y, .451))) for i, y in enumerate(ROAD_Y)]
rollers = [Part(f'wheel_roller{i+1}', Vector((0, y, .792))) for i, y in enumerate(ROLLER_Y)]
idler = Part('wheel_idler', Vector((0, 2.95, .62)))
sprocket = Part('wheel_sprocket', Vector((0, -2.85, .66)))
parts += [links, *roads, *rollers, idler, sprocket]


def yaw(a):
    return (X * cos(a) + Y * sin(a), Y * cos(a) - X * sin(a), Z)


def loft(p, rows, color, ends=None):
    """Join matching contours. Each band may have its own finish."""
    rings = [[p.vertex(v) for v in row] for row in rows]
    bands = color if isinstance(color, (list, tuple)) else [color] * (len(rows) - 1)
    if ends is None:
        ends = bands[0], bands[-1]
    p.face(reversed(rings[0]), ends[0])
    for a, b, shade in zip(rings, rings[1:], bands):
        for j in range(len(a)):
            p.face((a[j-1], a[j], b[j], b[j-1]), shade)
    p.face(rings[-1], ends[1])


def slab(p, outline, travel, color, ends=None):
    loft(p, [outline, [Vector(v) + travel for v in outline]], color, ends)


def box(p, center, size, color, cut=0, axes=AXES, sides=None):
    # The eight-sided footprint cuts real flats on the four long corners.
    u, v, w = axes
    a, b, h = (d * .5 for d in size)
    c = Vector(center) - h*w
    if cut:
        r = min(cut, .8*a, .8*b)
        xy = [(-a+r, -b), (a-r, -b), (a, -b+r), (a, b-r),
              (a-r, b), (-a+r, b), (-a, b-r), (-a, -b+r)]
    else:
        xy = [(-a, -b), (a, -b), (a, b), (-a, b)]
    slab(p, [c + x*u + y*v for x, y in xy], 2*h*w,
         color if sides is None else sides, (color, color))


def plate(p, center, size, color, cut, axes=AXES):
    # An inset upper face leaves a narrow bevel around the top of the plate.
    u, v, w = axes
    a, b, h = (d*.5 for d in size)
    rows = []
    for z, r in ((-h, 0), (h-cut, 0), (h, cut)):
        rows.append([Vector(center) + x*(a-r)*u + y*(b-r)*v + z*w
                     for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    loft(p, rows, [DK, color], (DK, color))


def locker(p, center, size, color, lid, axes=AXES):
    # Fold the top edge in under the dark lip of the lid.
    u, v, w = axes
    a, b, h = (d*.5 for d in size)
    rows = []
    for z, r in [(-h, 0), (h-.022, 0), (h, .022), (h+.026, .022)]:
        rows.append([Vector(center) + x*(a-r)*u + y*(b-r)*v + z*w
                     for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    loft(p, rows, [color, lid, ST], (DK, lid))


def beam(p, a, b, width, color, depth=None):
    d = Vector(b) - Vector(a)
    w = d.normalized()
    u = w.cross(Z if abs(w.z) < .92 else Y).normalized()
    box(p, (Vector(a)+Vector(b))*.5, (width, depth or width, d.length),
        color, axes=(u, w.cross(u), w))


def turn(p, base, axis, profile, n, colors, ends=None, phase=0):
    # Profile entries give distance along the spindle and outside radius.
    w = Vector(axis).normalized()
    u = w.cross(Z if abs(w.z) < .9 else X).normalized()
    v = w.cross(u)
    rays = [u*cos(phase+i*2*pi/n) + v*sin(phase+i*2*pi/n) for i in range(n)]
    loft(p, [[Vector(base) + w*d + r*ray for ray in rays] for d, r in profile],
         colors, ends)


def tube(p, a, b, r, color, n=8, cap=None):
    delta = Vector(b) - Vector(a)
    turn(p, a, delta, [(0, r), (delta.length, r)], n, color,
         (color, color if cap is None else cap))


def path(p, points, width, color):
    for a, b in zip(points, points[1:]):
        beam(p, a, b, width, color)


# In side elevation the track follows common external tangents. The lower
# straight lies 76 mm above the road at the inside surface of the shoes.
def track_path():
    rear = (-2.85, .66, .273)
    last = (-2.05, .451, .375)
    first = (2.15, .451, .375)
    nose = (2.95, .620, .286)

    def tangent(a, b):
        dy, dz = b[0]-a[0], b[1]-a[1]
        return math.atan2(dz, dy) - math.acos((a[2]-b[2])/math.hypot(dy, dz))

    knots = []

    def arc(c, start, end, steps):
        for i in range(steps+1):
            t = start + (end-start)*i/steps
            knots.append(Vector((0, c[0]+c[2]*cos(t), c[1]+c[2]*sin(t))))

    front_angle = tangent(first, nose)
    rear_angle = tangent(rear, last)
    arc(first, -pi/2, front_angle, 1)
    arc(nose, front_angle, pi/2, 6)
    for y, z in [(2.3, .877), (1.60, .91), (.8, .872), (0, .91),
                 (-.8, .878), (-1.6, .91), (-2.24, .891)]:
        knots.append(Vector((0, y, z)))
    arc(rear, pi/2, rear_angle+2*pi, 6)
    arc(last, rear_angle, -pi/2, 1)
    return knots


def track(side):
    at = X * (side * 1.427)
    knots = track_path()
    lengths = [(b-a).length for a, b in zip(knots, knots[1:]+knots[:1])]
    pitch = sum(lengths)/78

    def sample(d):
        for i, length in enumerate(lengths):
            if d <= length:
                return knots[i].lerp(knots[(i+1) % len(knots)], d/length)
            d -= length
        return knots[0]

    # A recessed black inner band is visible through the gaps between shoes.
    rings = []
    for i, q in enumerate(knots):
        t = (knots[(i+1) % len(knots)] - q).normalized() + (q-knots[i-1]).normalized()
        normal = t.normalized().cross(X)
        rings.append([body.vertex(at + q + x*X + z*normal)
                      for x, z in [(-.27, -.008), (.27, -.008),
                                   (.27, .016), (-.27, .016)]])
    for a, b in zip(rings, rings[1:]+rings[:1]):
        for j in range(4):
            body.face((a[j-1], a[j], b[j], b[j-1]), BK)

    for i in range(78):
        a, b = sample(i*pitch), sample((i+1)*pitch)
        t = (b-a).normalized()
        out = t.cross(X)
        c = at + (a+b)*.5 - .29*X
        half = (b-a).length*.5 - .006
        # The leading step is the transverse grouser, integral with the link.
        shape = [(-half, 0), (half, 0), (half, .076),
                 (half-.040, .076), (half-.040, .044), (-half, .044)]
        edge = []
        for u, v in shape:
            q = c + u*t + v*out
            if q.z < .00001:
                q.z = 0
            edge.append(q)
        slab(links, edge, .58*X, ST)
        links.colors[-4] = OX


def road_wheel(p, s, y):
    c = Vector((s*1.17, y, .451))
    outward = s*X

    def ring(depth, radius, count, offset=0):
        points = []
        for i in range(count):
            angle = offset + i*2*pi/count
            q = c + outward*depth + radius*(Y*cos(angle)+Z*sin(angle))
            points.append(p.vertex(q))
        return points

    def band(a, b, shade):
        for j in range(len(a)):
            p.face((a[j-1], a[j], b[j], b[j-1]), shade)

    back = ring(0, .375, 16)
    tyre = ring(.463, .375, 16)
    rim = ring(.464, .306, 16)
    lip = ring(.482, .28, 16)
    p.face(back, BK)
    band(back, tyre, RB)
    band(tyre, rim, RB)
    band(rim, lip, OL)
    # The high points of the ribs share the rim and the octagonal hub.
    # This leaves the valleys physically inset even without ambient occlusion.
    root = ring(.421, .118, 8)
    crest = ring(.48, .156, 8, pi/8)
    hub = ring(.524, .104, 8)
    for i in range(8):
        j = (i+1) % 8
        perimeter = [root[i], lip[2*i], lip[2*i+1], lip[2*j], root[j]]
        for k, shade in enumerate([DK, DK, OL, FA, DK]):
            p.face((perimeter[k-1], perimeter[k], crest[i]), shade)
    band(root, hub, DK)
    p.face(hub, FA)


def running_gear(s):
    track(s)
    for p, y in zip(roads, ROAD_Y):
        road_wheel(p, s, y)
    for p, y in zip(rollers, ROLLER_Y):
        tube(p, (s*1.12, y, .792), (s*1.61, y, .792), .118, RB, 6, DK)
    turn(idler, (s*1.17, 2.95, .62), s*X,
         [(0, .286), (.45, .286), (.46, .217), (.414, .097), (.512, .082)],
         12, [ST, FA, DK, OL], (BK, ST))
    c = Vector((1.18*s, -2.85, .66))
    teeth = []
    for i in range(40):
        a = i*2*pi/40
        r = .278 if i % 4 in (1, 2) else .231
        teeth.append(c + r*(Y*cos(a) + Z*sin(a)))
    slab(sprocket, teeth, .445*s*X, OX, (ST, ST))
    turn(sprocket, c, s*X, [(.432, .192), (.468, .187), (.516, .096)],
         10, [DK, OL], (DK, FE))


# The lower tub narrows at the floor. A folded upper hull carries the
# glacis, the horizontal engine deck, and a short vertical stern.
def hull():
    sections = []
    for y, bottom, top, width in [(-3.45, .59, 1.35, 1.09),
                                  (-3.04, .385, 1.35, 1.105),
                                  (1.90, .385, 1.35, 1.105),
                                  (2.96, .385, 1.015, 1.105),
                                  (3.45, .83, .86, 1.08)]:
        r = min(.032, (top-bottom)*.30)
        sections.append([(x, y, z) for x, z in
                         [(-width+.086, bottom), (width-.086, bottom),
                          (width, bottom+r), (width, top-r), (width-r, top),
                          (-width+r, top), (-width, top-r), (-width, bottom+r)]])
    loft(body, sections, [DK, OL, DK, OL], (DK, ST))
    for s in (-1, 1):
        box(body, (s*1.106, -.28, .783), (.036, 5.82, .55), BK)
        box(body, (s*1.383, -.067, 1.060), (.716, 6.65, .076), OL, .032, sides=DK)
        box(body, (s*1.703, -.07, 1.014), (.073, 6.59, .03), BK)
        # Rolled steel continues over the idler. Only the short apron burns off.
        contour = [(3.19, 1.106), (3.29, 1.098), (3.365, 1.075),
                   (3.423, 1.023), (3.45, .949), (3.403, .945),
                   (3.382, .997), (3.34, 1.036), (3.278, 1.054), (3.19, 1.061)]
        slab(body, [(s*1.093, y, z) for y, z in contour], s*.645*X, OL, (DK, OL))
        flap = [(3.441, .958), (3.429, .769), (3.408, .769), (3.419, .958)]
        slab(kit, [(s*1.098, y, z) for y, z in flap], s*.635*X, RB)
    turn(body, RING, Z, [(-.007, 1.05), (.02, 1.05), (.02, .977)],
         20, [DK, ST], (BK, BK))


def bow():
    along = Vector((0, 1.55, -.49)).normalized()
    normal = X.cross(along)
    frame = X, along, normal

    def spot(x, d, height):
        return Vector((x, 3.45, .86)) - along*d + normal*height

    box(body, spot(0, .806, .008), (2.09, 1.375, .019), BK, axes=frame)
    for row in range(3):
        for j in range(6):
            x = (j-2.5)*.347
            d = .346 + .447*row
            p = loose if (j+2*row) % 3 == 1 else body
            shade = random.choice([FA, OL, OL, OL, DK])
            plate(p, spot(x, d, .058), (.328, .422, .083), shade, .015, frame)
    for s in (-1, 1):
        beam(body, spot(0, 1.424, .133), spot(s*.996, 1.612, .133), .052, FA, .094)
        # The tow eyes are open at the throat.
        x = s*.824
        path(body, [spot(x, .244, .093), spot(x, .098, .179),
                    spot(x, .032, .125), spot(x, .085, .064)], .058, ST)
        x = s*1.206
        box(body, (x, 3.046, 1.139), (.224, .21, .096), DK)
        tube(body, (x, 2.96, 1.239), (x, 3.141, 1.239), .098, ST, 10, GL)
        path(body, [(x-.129, 3.098, 1.095), (x-.118, 3.098, 1.366),
                    (x+.116, 3.098, 1.366), (x+.13, 3.098, 1.095)], .024, OL)
        beam(body, (x, 3.098, 1.366), (x, 2.872, 1.146), .022, DK)
    turn(body, (0, 1.658, 1.344), Z, [(0, .294), (.031, .294), (.061, .266)],
         12, [BK, DK], (BK, OL))
    box(body, (0, 1.869, 1.455), (.28, .136, .123), DK, .018)
    box(body, (0, 1.944, 1.462), (.216, .021, .06), BK)


def stern():
    # The grille slats stand proud of black wells but stay below the riders.
    box(body, (0, -1.606, 1.358), (2.046, .439, .026), BK, .024)
    for i in range(7):
        box(body, (0, -1.79+i*.061, 1.381), (1.99, .032, .025), DK if i % 2 else OL)
    box(body, (0, -1.607, 1.384), (.041, .441, .032), ST)
    turn(body, (-.443, -2.417, 1.345), Z,
         [(0, .52), (.035, .52), (.035, .47)], 16, [ST, DK], (BK, BK))
    for i in range(-5, 6):
        y = i*.082
        box(body, (-.443, -2.417+y, 1.387), (2*math.sqrt(.462**2-y*y), .044, .02), OL)
    for y in (-2.132, -2.684):
        box(body, (.592, y, 1.36), (.866, .511, .024), FA, .023, sides=DK)
        for x in (.225, .95):
            for d in (-.186, .186):
                box(body, (x, y+d, 1.382), (.04, .04, .022), ST)
    for s in (-1, 1):
        for x in (.235, 1.163):
            beam(body, (s*x, -3.423, 1.053), (s*x, -3.49, 1.442), .071, DK)
        # Narrow raised hoops bind each transverse fuel drum.
        turn(body, (s*.058, -3.246, 1.558), s*X,
             [(0, .27), (.198, .27), (.204, .281),
              (.249, .281), (.255, .27), (1.038, .27), (1.044, .281),
              (1.089, .281), (1.095, .27), (1.303, .27)],
             10, [OL, DK, ST, DK, OL if s > 0 else DK, DK, ST, DK, OL],
             (DK, OL))
    tube(body, (-1.477, -3.433, .911), (1.455, -3.433, .938), .105, WD, 9, FE)
    for x in (-.872, .861):
        beam(kit, (x, -3.382, 1.19), (x, -3.531, .946), .036, CV)
        beam(kit, (x, -3.531, .946), (x, -3.402, .696), .036, CV)


def flanks(s):
    # The skirt is cut from a single length of heavy fabric with an uneven hem.
    hem = [(-3.215+i*.404, .58+.026*sin(1.65*i+s)+random.uniform(-.022, .022))
           for i in range(17)]
    outline = hem + [(3.249, 1.048), (-3.215, 1.048)]
    slab(kit, [(s*1.719, y, z) for y, z in outline], s*.006*X, RB)
    for i in range(6):
        p = loose if s < 0 else body
        y = 2.795-.714*i
        tilt = random.uniform(-.038, .038)
        if s > 0 and i == 2:
            # The hinge rail remains above the exposed rubber.
            box(body, (1.738, y, 1.116), (.023, .66, .024), OX)
            continue
        z = [.707, .676, .726, .691, .742, .682][i]
        shade = [OL, DK, OL, FA, OL, OL][i]
        if s < 0 and i == 2:
            # A crease kicks the bottom of the plate out to the width limit.
            rows = []
            kick = (.845-z)*math.tan(math.radians(5))
            for h, offset in [(1.112, 0), (.845, 0), (z, kick)]:
                rows.append([(s*(x+offset), y+dy, h) for x, dy in
                             [(1.731, -.344), (1.739, -.344),
                              (1.739, .346), (1.731, .346)]])
            loft(p, rows, DK)
            p.colors[-7] = shade
            p.colors[-3] = FA
        else:
            corners = [(y-.344, z+tilt), (y+.346, z-tilt*.65),
                       (y+.346, 1.112), (y-.344, 1.112)]
            slab(p, [(s*1.734, b, h) for b, h in corners], s*.016*X, DK, (DK, shade))
        box(p, (s*1.738, y, 1.116), (.023, .66, .024), ST)
    for j in range(5):
        box(body, (s*1.741, -2.188, .627+j*.108), (.018, 2.105, .039),
            OX if j == 1 else DK)
    for y in (-3.195, -2.54, -1.824, -1.175):
        box(body, (s*1.732, y, .854), (.017, .038, .572), ST)
    for i, (y, length, height) in enumerate([
            (2.266, 1.103, .206), (1.065, 1.232, .225), (-.19, 1.216, .216),
            (-1.438, 1.206, .197), (-2.597, 1.024, .182)]):
        p = loose if s == 1 and i == 0 else body
        x = s*1.411
        z = 1.099 + height
        locker(p, (x, y, z-height/2), (.561, length, height),
               DK if i % 2 else OL, OL if i % 2 else FA)
        if i in (0, 2, 3):
            for dy in (-.29, .29):
                box(p, (x, y+dy, z+.034), (.574, .046, .024), DK)
    if s < 0:
        box(body, (-1.443, -2.59, 1.33), (.507, .679, .07), ST, .028)
        box(body, (-1.47, -2.59, 1.37), (.424, .594, .022), BK)
        for i in range(4):
            box(body, (-1.48, -2.816+i*.15, 1.389), (.423, .04, .022), OX)
    else:
        path(body, [(1.51, 2.892, 1.161), (1.715, 2.61, 1.214),
                    (1.717, 1.32, 1.152), (1.712, -.08, 1.205),
                    (1.718, -1.46, 1.149), (1.704, -2.85, 1.235),
                    (1.54, -3.182, 1.134)], .036, ST)


def roll(p, start, axis, length, radius, color):
    turn(p, start, axis, [(0, radius*.76), (.046, radius),
                          (length*.57, radius*.91), (length-.046, radius*1.03),
                          (length, radius*.77)], 8, [DK, color, color, DK], (color, color))
    for distance in (length*.225, length*.774):
        c = Vector(start) + axis*distance
        tube(p, c-.022*axis, c+.022*axis, radius*1.125, ST, 6)


def hull_gear():
    roll(kit, (-1.48, 1.725, 1.453), Y, .907, .123, CV)
    box(kit, (1.506, 2.508, 1.502), (.212, .354, .298), DK, .034)
    box(kit, (1.506, 2.508, 1.675), (.057, .208, .052), OL)


def casting():
    # Each half contour runs from the gun slot to the centre of the bustle.
    # Keep the maximum beam low, with long flats under the armour banks.
    contours = []
    for z, half in [
            (1.367, [(0, 1.39), (.27, 1.36), (.57, 1.21), (.84, .93),
                     (1.01, .57), (1.02, .21), (.94, -.18), (.74, -.49),
                     (.45, -.71), (0, -.79)]),
            (1.515, [(0, 1.72), (.29, 1.71), (.65, 1.39), (1.02, .97),
                     (1.31, .57), (1.34, .12), (1.19, -.41), (.92, -.77),
                     (.58, -1.01), (0, -1.07)]),
            (1.70, [(0, 1.768), (.27, 1.751), (.66, 1.354), (1.04, .933),
                    (1.35, .498), (1.36, .09), (1.218, -.44), (.913, -.833),
                    (.594, -1.058), (0, -1.12)]),
            (1.86, [(0, 1.667), (.26, 1.589), (.63, 1.154), (.997, .722),
                    (1.243, .355), (1.284, .064), (1.164, -.414), (.868, -.777),
                    (.527, -.977), (0, -1.026)]),
            (2.02, [(0, 1.149), (.235, 1.072), (.523, .807), (.825, .472),
                    (1.019, .206), (1.05, .015), (.951, -.31), (.735, -.572),
                    (.458, -.715), (0, -.751)]),
            (2.18, [(0, .96), (.204, .929), (.425, .751), (.634, .513),
                    (.751, .287), (.746, .073), (.673, -.158), (.526, -.347),
                    (.34, -.441), (0, -.468)])]:
        outline = half + [(-x, y) for x, y in half[-2:0:-1]]
        contours.append([(x, y, z) for x, y in outline])
    loft(turret, contours, [ST, DK, OL, OL, OL], (BK, OL))
    for s in (-1, 1):
        cheek(s)


def cheek(s):
    # The bank sweeps back 50 degrees. Each individual lip is less swept,
    # leaving a short step back to the next one at every joint.
    angle = math.radians(40)
    along = Vector((s*cos(angle), -sin(angle), 0))
    back = Vector((-s*sin(angle), -cos(angle), 0))
    pitch = Vector((s*.276, -.326, 0))
    skew = (.63, .43, .39, .29, .13)
    rise = math.tan(math.radians(25))
    profile = [(.56, 1.557), (.235, 1.50), (0, 1.72),
               (.022, 1.737), (.805, 1.737+.783*rise), (.805, 1.971)]
    for i in range(4):
        inner = Vector((s*.368, 1.982, 0)) + i*pitch
        # Measure the 25 mm gap perpendicular to the shared seam.
        k = skew[i+1]
        width = pitch.dot(along) - k*pitch.dot(back) - .025*math.hypot(1, k)
        outer = inner + width*along
        part = thrown if i in (1, 3) else turret
        shade = FA if (s, i) in [(-1, 1), (1, 2)] else OL
        # Small dark chamfers keep the joints readable even head-on.
        sections = []
        for lip, rake, inset in [(inner, skew[i], 0), (inner, skew[i], .012),
                                 (outer, k, -.012), (outer, k, 0)]:
            start = lip + inset*along
            section = [start + d*(back+rake*along) + z*Z for d, z in profile]
            if not inset:
                section[3] -= .012*Z
                section[4] -= .012*Z
            sections.append(section)
        first = len(part.faces) + 1
        loft(part, sections, DK, (BK, BK if i < 3 else ST))
        for band in range(3):
            start = first + band*len(profile)
            part.colors[start+3] = OX if (s, i) in [(-1, 2), (1, 0)] else OL
            part.colors[start+4] = shade if band == 1 else ST
        if i:
            # Recess the black mounting channel below the two adjacent faces.
            joint = back + skew[i]*along
            seat = [inner + d*joint + z*Z for d, z in
                    [(.012, 1.711), (.233, 1.524), (.708, 1.948), (.708, 2.036)]]
            slab(turret, [q+.009*along for q in seat], -.046*along, BK)

    # One row of square plates bridges the wedge tails and the plain roof.
    u = pitch.normalized()
    v = Z.cross(u)*s
    tilt = math.radians(12)
    frame = u, v*cos(tilt)-Z*sin(tilt), Z*cos(tilt)+v*sin(tilt)
    top = 2.25 - (.399/2-.014)*sin(tilt)
    for i in range(3):
        part = thrown if i == 1 else turret
        c = Vector((s*.31, 1.139, top)) + i*pitch - .064*frame[2]
        plate(part, c, (.399, .399, .128), FA if s > 0 and i == 0 else OL,
              .014, frame)


def cannon():
    axis = Vector((0, 0, 1.805))

    def barrel(p, section, shades, facets=12, ends=None):
        turn(p, axis, Y, section, facets, shades, ends)

    # A narrow steel throat remains when the gathered canvas burns away.
    barrel(turret, [(1.573, .192), (1.774, .19), (1.939, .119), (2.063, .115)],
           [DK, ST, DK], 10)
    rows = []
    for y, w, h, r in [(1.728, .23, .21, .056), (1.8, .225, .207, .062),
                        (1.863, .187, .171, .065), (1.894, .196, .177, .073),
                        (2.014, .134, .131, .074), (2.065, .124, .124, .073)]:
        rows.append([axis + Vector((x, y, z)) for x, z in
                     [(-w+r, -h), (w-r, -h), (w, -h+r), (w, h-r),
                      (w-r, h), (-w+r, h), (-w, h-r), (-w, -h+r)]])
    loft(cloth, rows, [DK, CV, DK, CV, DK], (DK, ST))
    # The final two stations return inside the muzzle to form the dark bore.
    barrel(turret, [(2.04, .108), (2.183, .108), (2.21, .098),
                    (3.067, .098), (3.074, .11), (3.134, .11), (3.141, .099),
                    (4.191, .099), (4.285, .135), (4.86, .135), (4.937, .093),
                    (5.431, .093), (5.451, .085), (5.942, .085),
                    (5.95, .094), (6.05, .094), (6.05, .0625), (5.966, .0625)],
           [ST, DK, OL, ST, DK, ST, FA, DK, OL, DK, OL, DK, OL, ST, DK, ST, BK],
           12, (ST, BK))


def launchers(s, count):
    for i in range(count):
        # Stagger the cups so their black mouths remain visible from above.
        a = 1.027 + .096*i
        c = Vector((s*1.342*sin(a), .30+1.48*cos(a), 1.822+.046*(i % 2)))
        d = Vector((s*.54*sin(a), .621+.16*cos(a), .671)).normalized()
        # Seat the bases in the lowered shoulder without moving their mouths.
        tube(turret, c-.218*d, c+.301*d, .058, DK if i % 3 else OL, 6, BK)


def roof():
    # The port hatch sits on a dark coaming which survives the loss of the lid.
    turn(turret, (-.461, .218, 2.129), Z, [(0, .313), (.058, .313), (.058, .258)],
         12, [DK, ST], (DK, BK))
    tube(thrown, (-.461, .218, 2.19), (-.461, .218, 2.24), .283, OL, 12, FA)
    box(thrown, (-.46, -.016, 2.226), (.226, .097, .048), DK)
    turn(turret, (.448, .185, 2.112), Z,
         [(0, .353), (.073, .353), (.095, .314), (.138, .29)],
         14, [DK, ST, OL], (ST, FA))
    for a in (-.94, 0, .94):
        box(turret, (.448+.32*sin(a), .185+.32*cos(a), 2.204),
            (.138, .082, .088), ST, axes=yaw(-a))
    # The box sight has a stepped armoured shutter and an inset viewing slit.
    box(turret, (-.669, .807, 2.279), (.398, .43, .362), OL, .034, sides=DK)
    box(turret, (-.669, 1.031, 2.326), (.322, .026, .204), BK)
    box(turret, (-.669, 1.053, 2.277), (.304, .032, .104), FA)
    box(turret, (-.669, .814, 2.466), (.434, .463, .031), FA)
    # The receiver, feed box, shoulder frame and long stepped barrel turn together.
    tube(turret, (.714, .35, 2.149), (.714, .35, 2.464), .051, ST)
    box(turret, (.709, .392, 2.489), (.152, .511, .148), ST, .016)
    box(turret, (.861, .388, 2.442), (.174, .249, .218), DK)
    box(turret, (.709, .105, 2.506), (.236, .051, .051), RB)
    turn(turret, (.709, .636, 2.504), Y,
         [(0, .047), (.265, .047), (.281, .026), (.756, .026), (.81, .038)],
         7, [BK, ST, ST, BK])
    # A sensor on a short stalk and a flexible radio whip peek through the grid.
    tube(turret, (.19, -.398, 2.095), (.19, -.398, 2.512), .024, DK, 6)
    box(turret, (.19, -.398, 2.537), (.124, .087, .078), ST)
    beam(turret, (1.04, -.62, 1.903), (1.19, -.813, 3.874), .02, ST)


def turret_stowage():
    for s in (-1, 1):
        for i, (x, y, a) in enumerate([(1.328, -.189, -.284), (.987, -.778, -.832)]):
            p = thrown if i == 1 and s > 0 else turret
            frame = yaw(s*a)
            locker(p, (s*x, y, 1.775), (.342, .681, .434), OL if i else DK, FA, frame)
    turn(turret, (0, -1.236, 1.666), X,
         [(-.946, .15), (-.883, .15), (-.865, .124),
          (.819, .124), (.834, .143), (.909, .143)],
         10, [DK, ST, OL, ST, DK], (ST, BK))
    for x in (-.57, .56):
        beam(turret, (x, -.872, 1.617), (x, -1.309, 1.523), .06, ST)
    roll(cloth, (-.901, -1.167, 1.944), X, 1.183, .149, CV)
    roll(cloth, (.47, -1.127, 1.918), X, .608, .116, DK)
    box(cloth, (.982, -.759, 2.106), (.315, .49, .189), WD, .017, yaw(-.832))
    for y in (-.146, .146):
        u, v, w = yaw(-.832)
        box(cloth, Vector((.982, -.759, 2.209))+v*y,
            (.335, .047, .032), FE, axes=(u, v, w))
    # Unequal cross sections give the tied net an irregular, compressed outline.
    net = []
    for y, r, h in [(-.512, .103, .052), (-.357, .166, .113), (-.21, .14, .081),
                    (-.095, .182, .117), (.097, .152, .101), (.134, .09, .061)]:
        net.append([(-1.333+r*cos(i*pi/3), y, 2.092+h*sin(i*pi/3))
                    for i in range(6)])
    loft(cloth, net, [OL, DK, OL, DK, OL])


def turret_slats():
    # Follow the bins on the left, then jog around the rider at the back
    # before stepping out to clear the snorkel on the rest of the stern.
    rail = [Vector((x, y, 0)) for x, y in [
        (-1.629, .686), (-1.707, .091), (-1.538, -.625), (-1.103, -1.102),
        (-1.07, -1.411), (-.716, -1.411), (-.401, -1.515),
        (.337, -1.515), (1.035, -1.515), (1.155, -1.145)]]
    normals = [(b-a).normalized().cross(Z) for a, b in zip(rail, rail[1:])]
    # Mitre the joints so each bent bar is one continuous solid.
    offsets = [normals[0]]
    for a, b in zip(normals, normals[1:]):
        offsets.append((a+b)/(1+a.dot(b)))
    offsets.append(normals[-1])
    for z, shade in [(1.563, DK), (1.688, OL), (1.813, DK), (1.938, OL)]:
        rows = []
        for c, n in zip(rail, offsets):
            rows.append([c + dx*n + (z+dz)*Z for dx, dz in
                         [(-.014, -.0125), (.014, -.0125), (.014, .0125), (-.014, .0125)]])
        loft(turret, rows, shade)
    for i in (0, 1, 2, 3, 4, 6, 7, 8, 9):
        box(turret, rail[i] + .022*offsets[i] + 1.75*Z, (.033, .033, .413), ST)
    for i, x, y in [(0, -1.314, .647), (1, -1.451, .047), (2, -1.276, -.49),
                    (3, -.939, -.931), (4, -.874, -1.246), (6, -.401, -1.246),
                    (7, .337, -1.246), (8, .862, -1.248), (9, .999, -.904)]:
        beam(turret, rail[i] + 1.686*Z, (x, y, 1.686), .038, DK)


def screen_point(u, v):
    # A small skew in plan keeps the rear rail clear of the left rider.
    return Vector((-1.504 + 3.006*u + .043*v, -1.37 - .132*u + (3.02+.092*u)*v,
                   3.014 + .034*u - .018*v - .031*(1-abs(2*u-1))
                   - .042*(1-abs(2*v-1))))


def screen():
    def member(crosswise, t, border=False):
        u = Y if crosswise else X
        if border:
            section = [(-.0225, -.027), (.0225, -.027), (.0225, .018),
                       (.01, .018), (.01, -.014), (-.0225, -.014)]
        else:
            section = [(-.011, -.011), (.011, -.011), (0, .011)]
        rows = []
        for step in (0, .5, 1):
            c = screen_point(step, t) if crosswise else screen_point(t, step)
            if not border:
                c += Z * (.012 if crosswise else -.009)
            rows.append([c + x*u + z*Z for x, z in section])
        loft(cage, rows, OX if border else random.choice([ST, ST, DK, OX]))

    for crosswise, spaces in [(False, 11), (True, 12)]:
        for j in range(spaces+1):
            member(crosswise, j/spaces, j in (0, spaces))

    def hanging_bar(a, b, color):
        slab(cage, [a-.011*X-.008*Y, a+.011*X-.008*Y, a+.014*Y], b-a, color)

    for s in (-1, 1):
        u = .5 + .5*s
        for x, y, z, v in [(.817, -.918, 1.834, .016), (1.36, -.48, 1.928, .329),
                            (1.295, .413, 1.729, .641), (.987, 1.232, 1.698, .981)]:
            top = screen_point(u, v+random.uniform(-.013, .013))
            beam(cage, (s*x, y, z), top, .045, DK if v < .4 else OX)
        for i in range(9):
            a = screen_point(u, .042+i*.108)
            b = a + Vector((random.uniform(-.048, .051), random.uniform(-.042, .057),
                            -random.uniform(.303, .50)))
            hanging_bar(a, b, random.choice([ST, OX, FE]))
    for i in range(9):
        a = screen_point(.067+i*.108, 0)
        b = a + Vector((random.uniform(-.042, .042), random.uniform(.004, .06),
                        -random.uniform(.31, .5)))
        hanging_bar(a, b, ST if i % 3 else OX)

    # The flat scrap follows the local pitch of the bent mesh.
    for u, v, width, length, angle, shade in [
            (.222, .693, .716, 1.063, -.106, FE),
            (.758, .263, .925, .689, .081, OX),
            (.267, .237, .635, .783, .174, RB)]:
        a, b, _ = yaw(angle)
        normal = (screen_point(u+.01, v)-screen_point(u-.01, v)).cross(
            screen_point(u, v+.01)-screen_point(u, v-.01)).normalized()
        a = b.cross(normal).normalized()
        box(cage, screen_point(u, v)+.033*Z, (width, length, .021), shade,
            axes=(a, normal.cross(a), normal))


hull()
for side in (-1, 1):
    running_gear(side)
    flanks(side)
bow()
stern()
hull_gear()
casting()
cannon()
launchers(-1, 5)
launchers(1, 7)
roof()
turret_stowage()
turret_slats()
screen()

total = sum(part.finish() for part in parts)
print('Total', total, 'triangles')
if total > 15000:
    raise RuntimeError('Triangle budget exceeded')

args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
path_glb = args[0] if args else os.path.splitext(os.path.abspath(__file__))[0] + '.glb'
bpy.ops.export_scene.gltf(
    filepath=path_glb, export_format='GLB', export_yup=True, export_apply=True,
    export_materials='EXPORT', export_animations=False, export_cameras=False,
    export_lights=False)
