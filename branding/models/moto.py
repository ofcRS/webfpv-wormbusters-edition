"""A weathered two-up 250 cc trail bike with field luggage for a drone game.

SPDX-License-Identifier: GPL-3.0-or-later
"""

import bpy
import bmesh
from mathutils import Vector
from math import cos, sin, tau, radians
import os
import random
import sys


random.seed(250)
if bpy.context.object and bpy.context.object.mode != 'OBJECT':
    bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
for old in list(bpy.data.materials):
    bpy.data.materials.remove(old, do_unlink=True)


def linear(byte):
    value = byte / 255
    if value <= 0.04045:
        return value / 12.92
    return ((value + 0.055) / 1.055) ** 2.4


def paint(name, hexcode):
    color = tuple(linear(c) for c in bytes.fromhex(hexcode)) + (1.0,)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = color
    shader.inputs['Roughness'].default_value = 0.9
    shader.inputs['Metallic'].default_value = 0.0
    mat.diffuse_color = color
    mat.roughness = 0.9
    mat.metallic = 0.0
    return mat


red = paint('Oxide', '642c24')
faded = paint('Faded', '81392e')
wine = paint('Claret', '52231e')
redworn = paint('redworn', '5c3029')
white = paint('Chalk', '8d8c85')
grey = paint('Grime', '686963')
black = paint('Plastic', '17181a')
gap = paint('Recess', '0b0c0c')
seat = paint('Vinyl', '1c1d1f')
welt = paint('Welt', '303132')
frame = paint('Frame', '2b2d29')
alloy = paint('Alloy', '5a5c58')
iron = paint('Iron', '3a3c38')
chrome = paint('Chrome', '7b7d7a')
rust = paint('Rust', '6b5140')
rubber = paint('Rubber', '1a1b1a')
tread = paint('Tread', '242522')
cloth = paint('Canvas', '6c6a52')
fold = paint('Fold', '585741')
green = paint('Olive', '3f4631')
can_green = paint('Can', '363c2b')
mud = paint('mud', '3a3027')
lid = paint('Sage', '51593e')
tape = paint('Webbing', '4a4a40')
glass = paint('Lens', 'b9bdb4')
tail = paint('Ruby', '83271b')

FRONT = (0, .70, .34)
REAR = (0, -.71, .33)
X = Vector((1, 0, 0))
Y = Vector((0, 1, 0))
Z = Vector((0, 0, 1))


def ellipse(center, u, v, count):
    center = Vector(center)
    return [center + u * cos(tau*i/count) + v * sin(tau*i/count)
            for i in range(count)]


def chamfer(a, b, c, d, cut):
    """Walk a clipped rectangle from its lower left edge."""
    if not cut:
        return [(a, b), (c, b), (c, d), (a, d)]
    return [(a+cut, b), (c-cut, b), (c, b+cut), (c, d-cut),
            (c-cut, d), (a+cut, d), (a, d-cut), (a, b+cut)]


def inset(points, amount):
    # Intersect neighbouring offset edges to give the bevel a constant width.
    p = [Vector(v) for v in points]
    winding = sum(v.x*p[(i+1) % len(p)].y - v.y*p[(i+1) % len(p)].x
                  for i, v in enumerate(p))
    normals = []
    for a, b in zip(p[-1:] + p[:-1], p):
        edge = (b-a).normalized()
        normals.append(Vector((-edge.y, edge.x)) * (1 if winding > 0 else -1))
    return [v + (a+b) * (amount/(1+a.dot(b)))
            for v, a, b in zip(p, normals, normals[1:] + normals[:1])]


class Part:
    """Collect disconnected closed solids directly in one object's local space."""

    def __init__(self, name, origin=(0, 0, 0)):
        self.name = name
        self.origin = Vector(origin)
        self.vertices = []
        self.faces = []
        self.slots = []
        self.indices = []
        self.creases = set()

    def face(self, material, vertices):
        if material not in self.slots:
            self.slots.append(material)
        self.indices.append(self.slots.index(material))
        self.faces.append(vertices)

    def loft(self, mat, rings, loop=False, sides=None, caps=None):
        n = len(rings[0])
        base = len(self.vertices)
        for ring in rings:
            assert len(ring) == n
            self.vertices.extend(tuple(Vector(p)-self.origin) for p in ring)
        for j in range(len(rings) if loop else len(rings)-1):
            a = base + j*n
            b = base + ((j+1) % len(rings))*n
            for i in range(n):
                k = (i+1) % n
                color = mat
                if sides:
                    color = sides(j, i) if callable(sides) else sides[i]
                self.face(color, (a+i, a+k, b+k, b+i))
        if not loop:
            last = base + (len(rings)-1)*n
            self.face(caps or mat, tuple(reversed(range(base, base+n))))
            self.face(caps or mat, tuple(range(last, last+n)))

    def tube(self, mat, points, radius, n=8, axis=None):
        path = [Vector(p) for p in points]
        rings = []
        for i, point in enumerate(path):
            tangent = (path[min(i+1, len(path)-1)] - path[max(0, i-1)]).normalized()
            if axis is None:
                axis = X if abs(tangent.x) < .85 else Y
            axis = (axis - tangent * tangent.dot(axis)).normalized()
            r = radius[i] if isinstance(radius, (list, tuple)) else radius
            rings.append(ellipse(point, axis*r, tangent.cross(axis)*r, n))
        self.loft(mat, rings)

    def rod(self, mat, a, b, r, n=8):
        self.tube(mat, [a, b], r, n)

    def slab(self, mat, points, low, high, plane='yz', bevel=0):
        u, v, w = {'yz': (Y, Z, X), 'xz': (X, Z, Y), 'xy': (X, Y, Z)}[plane]
        sections = [(points, low), (points, high)]
        if bevel:
            inner = inset(points, bevel)
            sections = [(inner, low), (points, low+bevel),
                        (points, high-bevel), (inner, high)]
        self.loft(mat, [[u*a+v*b+w*h for a, b in poly] for poly, h in sections])

    def box(self, mat, center, size, cut=0, bevel=0):
        x, y, z = center
        a, b, c = [s/2 for s in size]
        self.slab(mat, chamfer(x-a, y-b, x+a, y+b, cut), z-c, z+c, 'xy', bevel)

    def hull(self, mat, stations, cut, top=None, bottom=None):
        # Each section gives the station, lower and upper half widths and heights.
        rings = []
        for y, a, b, low, high in stations:
            rings.append([(x, y, z) for x, z in [
                (-a+cut, low), (a-cut, low), (a, low+cut), (b, high-cut),
                (b-cut, high), (-b+cut, high), (-b, high-cut), (-a, low+cut)]])
        self.loft(mat, rings, sides=[bottom or mat, mat, mat, mat, top or mat,
                                    mat, mat, mat])

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        for mat in self.slots:
            mesh.materials.append(mat)
        for poly, idx in zip(mesh.polygons, self.indices):
            poly.material_index = idx
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        for face in bm.faces:
            face.smooth = True
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        mesh.set_sharp_from_angle(angle=radians(35))
        if self.creases:
            for edge in mesh.edges:
                if tuple(sorted(edge.vertices)) in self.creases:
                    edge.use_edge_sharp = True
        mesh.calc_loop_triangles()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = self.origin
        count = len(mesh.loop_triangles)
        print(self.name, count, 'triangles')
        return count


body = Part('body')
clothwork = Part('canvas_body')
loose = Part('loose_body')


def wheel_point(origin, x, r, angle):
    return (x, origin[1]+r*sin(angle), origin[2]-r*cos(angle))


def annulus(part, material, profile, count, sides=None, scallop=0):
    rings = []
    for i in range(count):
        rings.append([wheel_point(part.origin, x, r-(scallop if i % 2 and k in (1, 2) else 0),
                                  tau*i/count) for k, (x, r) in enumerate(profile)])
    part.loft(material, rings, loop=True, sides=sides)


def build_tyre(front):
    origin = FRONT if front else REAR
    tyre = Part('tyre_f' if front else 'tyre_r', origin)
    radius = origin[2]
    half = .0425 if front else .0575
    bead = .243 if front else .216
    section = [(-.64*half, bead), (-half, bead+.034), (-.96*half, radius-.042),
               (-.56*half, radius-.018), (.56*half, radius-.018),
               (.96*half, radius-.042), (half, bead+.034), (.64*half, bead)]
    annulus(tyre, rubber, section, 32, [rubber]*3+[gap]+[rubber]*4)

    # The crown blocks lap the shoulders. Their outer corners lie on the rolling
    # circle, including one at bottom dead centre, so both tyres touch the road.
    step = tau/32
    for i in range(32):
        a = i*step
        hand = 1 if i % 2 else -1
        rings = []
        for r, width, span in [(radius-.027, .61, .72), (radius, .50, .58)]:
            rings.append([wheel_point(origin, half*(x*width+.095*hand), r,
                                      a + step*(f*span + (.10 if x == hand else 0)))
                          for x, f in [(-1, 0), (1, 0), (1, 1), (-1, 1)]])
        tyre.loft(tread, rings)
        side = hand
        rings = []
        for rise, span in [(0, .68), (.019, .56)]:
            rings.append([wheel_point(origin, side*half*x, radius-depth+rise,
                                      a+step*(.83+f*span+skew))
                          for x, depth, skew, f in [
                              (.41, .027, 0, -1), (.99, .048, .20, -1),
                              (.99, .048, .20, 1), (.41, .027, 0, 1)]])
        tyre.loft(tread, rings)
    return tyre


def build_wheel(front):
    origin = FRONT if front else REAR
    wheel = Part('wheel_f' if front else 'wheel_r', origin)
    y, z = origin[1:]
    r = .248 if front else .222
    w = .028 if front else .037
    annulus(wheel, alloy, [(-w, r), (-w, r-.010), (-.52*w, r-.025),
                           (.52*w, r-.025), (w, r-.010), (w, r)], 24,
            [chrome, alloy, iron, alloy, chrome, gap])
    wheel.tube(iron, [(x, y, z) for x in (-.060, -.043, -.034, .034, .043, .060)],
               [.027, .049, .036, .036, .049, .027], 12)
    for i in range(24):
        side = 1 if i % 2 else -1
        a = i*tau/24
        offset = .49 if (i//2) % 2 else -.49
        wheel.rod(chrome if i % 3 else alloy,
                  wheel_point(origin, .041*side, .038, a+offset),
                  wheel_point(origin, .009*side, r-.018, a), .0035, 3)

    # The rotor and driven sprocket have open webs between the hub and ring.
    x = -.059 if front else -.081
    inner, outer = (.088, .121) if front else (.069, .102)
    annulus(wheel, chrome if front else alloy,
            [(x-.005, inner), (x-.005, outer), (x+.005, outer), (x+.005, inner)],
            24 if front else 32, scallop=.003 if front else .009)
    for i in range(6):
        a = tau*i/6
        wheel.loft(iron, [[wheel_point(origin, h, radius, a+angle)
                           for radius, angle in [(.022, -.34), (inner+.005, .02),
                                                 (inner+.005, .24), (.022, .38)]]
                          for h in (x-.004, x+.004)])
    wheel.tube(alloy, [(h, y, z) for h in (x-.009, x+.012, -.039)],
               [.028, .031, .024], 10)
    return wheel


def chassis():
    for s in (-1, 1):
        body.tube(frame, [(s*.042, .351, .861), (s*.085, .158, .741),
                          (s*.099, -.102, .659), (s*.106, -.165, .435),
                          (s*.082, -.107, .296)], .021, 8)
        body.tube(frame, [(s*.030, .371, .806), (s*.058, .300, .616),
                          (s*.079, .206, .342), (s*.082, .123, .284),
                          (s*.082, -.115, .296)], .016, 7)
        body.tube(frame, [(s*.093, .031, .707), (s*.101, -.357, .721),
                          (s*.115, -.726, .806), (s*.139, -.967, .849)], .016, 7)
        body.rod(frame, (s*.097, -.151, .427), (s*.108, -.622, .778), .015, 7)
        # The box-section swing arms taper towards the axle adjusters.
        body.slab(iron, [(-.747, .307), (-.711, .294), (-.137, .376),
                         (-.118, .452), (-.261, .436), (-.745, .355)],
                  s*.095, s*.128, bevel=.009)
        body.rod(alloy, (s*.123, -.71, .33), (s*.142, -.71, .33), .024, 6)
        body.slab(frame, [(-.109, .475), (-.197, .457), (-.165, .345),
                          (-.087, .359)], s*.106, s*.134)
        body.rod(alloy, (s*.131, -.143, .41), (s*.146, -.143, .41), .022, 6)

        # The outer ends of the tread surfaces are the rider rig's foot points.
        body.rod(frame, (s*.074, .02, .319), (s*.208, .02, .343), .016, 6)
        body.box(iron, (s*.229, .02, .344), (.082, .054, .032), .009)
        body.rod(iron, (s*.115, -.271, .556), (s*.193, -.42, .433), .012, 6)
        body.rod(iron, (s*.112, -.480, .675), (s*.193, -.42, .433), .012, 6)
        body.box(black, (s*.239, -.42, .433), (.102, .046, .034), .008)

    body.rod(iron, (-.117, -.71, .33), (.119, -.71, .33), .016)
    body.rod(frame, (-.103, -.147, .411), (.103, -.147, .411), .032)
    body.slab(iron, [(-.134, .292), (.155, .263), (.234, .343),
                     (.212, .354), (.142, .29), (-.130, .317)], -.104, .104, bevel=.008)

    # A single coil-over runs up from the swing-arm bridge to the top rail.
    a, b = Vector((0, -.395, .383)), Vector((0, -.211, .706))
    body.rod(frame, (-.104, -.395, .375), (.104, -.395, .375), .029)
    body.rod(chrome, a, b, .019)
    body.rod(iron, a.lerp(b, .43), b, .030)
    normal = (b-a).normalized().cross(X)
    spring = []
    for i in range(43):
        angle = tau*i/7
        spring.append(a.lerp(b, .10+.81*i/42) + .045*(X*cos(angle)+normal*sin(angle)))
    body.tube(wine, spring, .0095, 4)
    for t in (.072, .909):
        body.rod(alloy, a.lerp(b, t), a.lerp(b, t+.041), .054, 9)

    # Both runs of the dirty chain stay in the sprocket plane.
    body.rod(iron, (-.081, -.722, .428), (-.081, -.128, .461), .010, 6)
    body.tube(rust, [(-.081, -.683, .233), (-.081, -.423, .281),
                     (-.081, -.127, .374)], .009, 6)
    body.slab(black, [(-.742, .444), (-.703, .472), (-.307, .488),
                      (-.261, .463)], -.103, -.069)
    body.rod(iron, (-.103, -.127, .417), (-.065, -.127, .417), .045, 10)


def engine():
    body.slab(iron, [(-.159, .371), (-.104, .312), (.077, .304), (.15, .361),
                     (.135, .459), (.063, .506), (-.122, .493), (-.173, .448)],
              -.093, .093, bevel=.013)
    for s in (-1, 1):
        y = .027 if s > 0 else .046
        radius = .096 if s > 0 else .084
        body.tube(alloy, [(s*x, y, .404) for x in (.087, .119, .133)],
                  [radius, radius, radius-.014], 14)
        body.rod(iron, (s*.130, y, .404), (s*.141, y, .404), radius*.62, 12)
        body.rod(alloy, (s*.140, y, .404), (s*.149, y, .404), .021, 6)

    # The fin stack follows the forward inclination of the cylinder.
    base = Vector((0, .059, .455))
    axis = Vector((0, .34, .94)).normalized()
    across = axis.cross(X)

    def casting(mat, low, high, width, depth):
        outline = chamfer(-width, -depth, width, depth, .019)
        body.loft(mat, [[base+axis*h+X*x+across*y for x, y in outline]
                        for h in (low, high)])

    casting(gap, .006, .198, .065, .062)
    for i in range(7):
        wide = .084 if i < 4 else .095
        casting(alloy, .050+.020*i, .060+.020*i, wide, wide-.006)
    casting(iron, .183, .217, .086, .074)
    casting(alloy, .209, .240, .071, .066)
    body.tube(black, [(0, .069, .609), (0, -.017, .564), (0, -.119, .60)],
              [.035, .026, .047])
    body.rod(alloy, (0, -.032, .516), (0, -.019, .603), .039)
    body.box(gap, (0, -.137, .61), (.15, .127, .15), .02, .009)
    body.tube(iron, [(-.134, -.04, .363), (-.153, .057, .336),
                     (-.158, .138, .349)], .010, 6)
    body.rod(black, (-.148, .138, .349), (-.169, .138, .349), .015, 6)

    # The first bend of the downpipe passes between the cradle tubes.
    body.tube(rust, [(0, .191, .596), (0, .264, .579), (.045, .299, .531),
                     (.110, .276, .489), (.141, .187, .480), (.143, -.079, .527),
                     (.136, -.312, .609), (.125, -.488, .664)], .021, 8)
    body.tube(iron, [(.121, -.421, .644), (.122, -.496, .675),
                     (.125, -.724, .738), (.125, -.794, .752)],
              [.026, .046, .049, .034], 10)
    body.slab(grey, [(-.742, .705), (-.482, .635), (-.466, .693),
                     (-.704, .773), (-.762, .767)], .148, .169, bevel=.008)
    body.rod(gap, (.125, -.786, .751), (.125, -.812, .756), .021, 8)


def fuel_tank():
    # The dent rolls over the left shoulder. Its scuff is part of the skin.
    rings = []
    for y, a, b, low, high, dent, scar in [
            (.050, .070, .081, .701, .810, 0, .031),
            (.114, .089, .111, .668, .871, 0, .035),
            (.148, .094, .114, .672, .888, .002, .027),
            (.175, .098, .116, .675, .901, .013, .047),
            (.207, .102, .119, .679, .917, .019, .039),
            (.231, .096, .114, .687, .917, .008, .051),
            (.257, .089, .108, .696, .916, 0, .025),
            (.282, .083, .102, .705, .916, 0, .035),
            (.360, .045, .053, .770, .877, 0, .025)]:
        rings.append([(x, y, z) for x, z in [
            (-a+.019, low), (a-.019, low), (a, low+.019), (b, high-.019),
            (b-.019, high), (-b+scar, high), (-b+.019+dent*.55, high-dent),
            (-b+dent, high-.019-dent*.8), (-a, low+.019)]])

    def finish(j, i):
        if 2 <= j <= 5 and (i == 5 or (i == 6 and j < 5)):
            return redworn
        return [gap, wine, wine, wine, red, red, wine, wine, wine][i]

    body.loft(wine, rings, sides=finish)
    body.rod(iron, (0, .227, .911), (0, .227, .930), .043, 12)

    # The cooler sits on the down tubes, visible through the open scoop mouths.
    body.hull(gap, [(.287, .086, .086, .617, .766),
                    (.340, .093, .093, .628, .767)], .010)
    for z in (.649, .681, .713, .745):
        body.box(frame, (0, .342, z), (.173, .012, .010))


def shroud(s):
    # Follow the shoulder, fold and lower lip separately down to the blunt nose.
    # Each return is just 12 mm deep. Nothing bridges the two front edges.
    rings = []
    for top, fold_line, lip in [
            ((.098, .034, .756), (.105, .039, .744), (.100, .048, .721)),
            ((.112, .114, .807), (.132, .107, .756), (.115, .118, .675)),
            ((.122, .212, .842), (.140, .209, .773), (.117, .206, .698)),
            ((.118, .310, .849), (.140, .291, .770), (.116, .274, .707)),
            ((.130, .386, .831), (.144, .364, .749), (.118, .337, .677)),
            ((.139, .436, .803), (.148, .412, .720), (.121, .383, .644)),
            ((.138, .459, .760), (.145, .437, .688), (.122, .412, .619)),
            ((.132, .453, .661), (.137, .444, .640), (.126, .432, .613))]:
        outer = [Vector((s*x, y, z)) for x, y, z in (top, fold_line, lip)]
        rings.append(outer + [p-s*.012*X for p in reversed(outer)])
    first = len(loose.vertices)+1
    for i in range(len(rings)-1):
        loose.creases.add((first+6*i, first+6*(i+1)))
    loose.loft(red, rings, sides=[faded, red, wine, wine, wine, red], caps=wine)


def side_cover(s):
    # Grime covers the broad faces, with chalk plastic exposed at the fracture.
    chip = [(-.138, .585), (-.107, .611), (-.083, .602), (-.066, .619),
            (-.048, .611)] if s < 0 else [(-.112, .579), (-.079, .589)]
    outline = [(-.556, .756), (-.361, .715), (-.223, .606)] + chip + [
        (.045, .707), (-.017, .741), (-.381, .786)]
    inner = inset(outline, .007)
    edges = [grey]*len(outline)
    edges[3:3+len(chip)-1] = [white]*(len(chip)-1)
    edges[-2:] = [white, white]
    loose.loft(grey, [[(s*x, y, z) for y, z in shape] for x, shape in [
        (.099, inner), (.106, outline), (.115, outline), (.122, inner)]],
        sides=edges)
    loose.slab(black, [(-.223, .678), (-.072, .658), (-.031, .700),
                       (-.187, .711)], s*.117, s*.131)
    # A strip runs obliquely from under the saddle around the lower edge.
    loose.slab(tape, [(-.270, .640), (-.233, .611), (-.271, .774),
                      (-.310, .778)], s*.113, s*.130)


def tail_guard():
    # The rubber flares below its mount and curls back at the torn hem.
    flap = []
    for x, z in [(-.080, .653), (-.076, .629), (-.066, .617), (-.051, .612),
                 (-.042, .628), (-.034, .609), (-.016, .607), (.008, .614),
                 (.020, .649), (.026, .615), (.052, .607), (.071, .618),
                 (.080, .642)]:
        curl = .012*(x/.080)**2
        back = [(.62*x, -1.020, .777), (.93*x, -1.025+curl*.35, .690),
                (x, -1.049+curl, z)]
        flap.append(back + [(a, b+.011, c) for a, b, c in reversed(back)])
    clothwork.loft(rubber, flap)

    # Mud clings to the underside of each lip in uneven, drooping clods.
    for s in (-1, 1):
        clumps = []
        for i, (y, x, z, drop) in enumerate([
                (-1.032, .058, .769, .014), (-1.008, .066, .771, .026),
                (-.987, .070, .773, .023), (-.970, .075, .773, .048),
                (-.951, .078, .774, .039), (-.933, .081, .773, .018),
                (-.902, .082, .768, .034), (-.885, .083, .766, .041),
                (-.859, .080, .760, .020), (-.819, .080, .750, .028),
                (-.792, .077, .743, .014), (-.757, .075, .733, .021),
                (-.736, .074, .727, .010)]):
            if s > 0:
                drop *= (.74, 1.23, .92)[i % 3]
            clumps.append([(s*(x+dx), y, z+dz) for dx, dz in
                           [(-.023, .003), (.009, .014), (.010, -.56*drop),
                            (-.004, -drop), (-.021, -.68*drop)]])
        body.loft(mud, clumps)


def coachwork():
    fuel_tank()
    body.hull(gap, [(-.701, .087, .101, .777, .812),
                    (-.454, .079, .112, .713, .787),
                    (-.095, .087, .103, .676, .743),
                    (.099, .074, .084, .693, .755)], .012)
    body.rod(frame, (-.112, -.211, .706), (.112, -.211, .706), .018, 6)
    clothwork.hull(seat, [(-.709, .096, .087, .797, .848),
                          (-.652, .112, .124, .789, .858),
                          (-.550, .115, .130, .771, .850),
                          (-.376, .114, .129, .743, .830),
                          (-.173, .107, .124, .713, .805),
                          (-.050, .102, .116, .719, .800),
                          (.052, .088, .098, .738, .810),
                          (.107, .071, .075, .777, .849)], .020, bottom=black)
    # A narrow passenger grab strap follows the crown of the saddle.
    clothwork.tube(welt, [(-.116, -.335, .759), (-.132, -.335, .805),
                          (-.107, -.335, .829), (.107, -.335, .829),
                          (.132, -.335, .805), (.116, -.335, .759)], .009, 5)

    for s in (-1, 1):
        shroud(s)
        side_cover(s)

    body.hull(black, [(-1.037, .062, .071, .763, .815),
                      (-.912, .085, .091, .764, .838),
                      (-.701, .077, .098, .710, .805),
                      (-.418, .073, .077, .658, .713)], .013, wine, gap)
    tail_guard()
    body.slab(tail, chamfer(-.067, .766, .067, .807, .009), -1.048, -1.031, 'xz')
    # The rack's aft cross tube defines the back of the overall envelope.
    body.rod(frame, (-.185, -1.036, .866), (.185, -1.036, .866), .014, 8)
    for s in (-1, 1):
        body.tube(iron, [(s*.18, -1.036, .866), (s*.18, -.772, .866),
                         (s*.11, -.65, .794)], .014, 6)
    body.rod(frame, (-.18, -.822, .866), (.18, -.822, .866), .014, 8)


def phone_mount():
    # A pair of short stays puts the cradle behind and above the cross brace.
    for x in (-.056, .056):
        body.rod(iron, (x, .347, 1.031), (x, .294, 1.086), .011, 6)
    body.rod(black, (-.096, .294, 1.086), (.096, .294, 1.086), .012, 7)
    center = Vector((0, .278, 1.101))
    up = .60*Y+.80*Z
    normal = -.80*Y+.60*Z
    for mat, w, h, back, front in [(black, .087, .050, -.015, .012),
                                   (welt, .075, .039, .009, .019)]:
        shape = chamfer(-w, -h, w, h, .009)
        body.loft(mat, [[center+X*x+up*z+normal*d for x, z in shape]
                        for d in (back, front)])


def fork_rag(anchor):
    # The dirty cloth binds two pleats. Two unequal ends trail from the knot.
    leg = (Z-.510*Y).normalized()
    across = leg.cross(X)
    wrap = []
    for h, r in [(-.030, .035), (-.020, .043), (.007, .039), (.027, .042)]:
        wrap.append(ellipse(anchor+h*leg, r*X, r*across+.006*leg, 8))
    clothwork.loft(cloth, wrap, caps=fold)
    knot = anchor-.041*X+.009*Y
    clothwork.tube(fold, [knot-.022*leg, knot, knot+.023*leg],
                   [.014, .026, .017], 6)
    for path in [[(.009, .000, .002, .016), (.034, -.024, -.024, .023),
                  (.042, -.037, -.067, .018), (.036, -.073, -.100, .012)],
                 [(.003, .005, .002, .014), (.012, .015, -.036, .017),
                  (.020, .004, -.084, .010)]]:
        ends = []
        for dx, dy, dz, width in path:
            p = knot+Vector((-dx, dy, dz))
            ends.append([p+X*a+width*b*Y for a, b in
                         [(-.005, -1), (.002, -1), (.006, 1), (-.001, 1)]])
        clothwork.loft(cloth, ends, sides=[fold, cloth, fold, cloth])


def front_end():
    # The fork axes trail the axle by 30 mm, with 0.51 m of run per metre of rise.
    def fork(x, z):
        return (x, .670-.510*(z-.340), z)

    body.rod(frame, (0, .387, .777), (0, .290, .967), .046, 10)
    body.rod(iron, (-.104, .70, .34), (.104, .70, .34), .017)
    for s in (-1, 1):
        x = s*.087
        body.tube(alloy, [fork(x, z) for z in (.306, .337, .515, .528)],
                  [.019, .027, .027, .031], 9)
        body.rod(chrome, fork(x, .515), fork(x, .991), .019, 9)
        body.rod(iron, (s*.077, .690, .337), (s*.116, .690, .337), .029, 8)
        body.rod(chrome, (s*.113, .70, .34), (s*.125, .70, .34), .015, 6)
        pleats = [fork(x, .529+i*.018) for i in range(15)]
        clothwork.tube(rubber, pleats, [.026 if i % 2 == 0 else .036
                                        for i in range(15)], 8)
    fork_rag(Vector(fork(-.087, .592)))
    body.slab(iron, [(.555, .376), (.569, .433), (.610, .451), (.629, .390),
                     (.597, .358)], -.096, -.048, bevel=.009)
    for z in (.827, .962):
        y = fork(0, z)[1]
        body.slab(frame, [(-.115, y-.016), (0, y-.083), (.115, y-.016),
                          (.108, y+.029), (-.108, y+.029)], z-.014, z+.014, 'xy',
                  bevel=.008)

    body.box(frame, (0, .431, .794), (.076, .083, .073), .011)
    # A shallow crown turns down into two short skirts. The crown and skirts
    # flatten together at the nose, leaving a thin return under the leading edge.
    beak = []
    section = [(-1, -1), (-.96, -.57), (-.79, -.27), (-.45, -.075),
               (0, 0), (.45, -.075), (.79, -.27), (.96, -.57), (1, -1),
               (.87, -.96), (.80, -.61), (.53, -.37), (0, -.25),
               (-.53, -.37), (-.80, -.61), (-.87, -.96)]
    for y, width, height, depth in [
            (.303, .042, .672, .034), (.395, .052, .759, .041),
            (.495, .050, .793, .042), (.640, .084, .810, .050),
            (.785, .095, .821, .054), (.900, .091, .820, .052),
            (.979, .080, .813, .046), (1.020, .065, .803, .039),
            (1.041, .046, .795, .032), (1.050, .024, .789, .025)]:
        beak.append([(x*width, y, height+depth*z) for x, z in section])
    loose.loft(red, beak, sides=[red]*3+[faded]*2+[red]*3+[wine]+[gap]*6+[wine])

    def cowl(part, mat, shape, back, front, edge=0):
        sections = [(shape, back), (shape, front)]
        if edge:
            sections = [(shape, back), (shape, front-edge), (inset(shape, edge), front)]
        part.loft(mat, [[(x, .521-.48*(z-.85)+depth, z) for x, z in poly]
                        for poly, depth in sections])

    # A black lamp bucket stays between the yokes after the fairing falls off.
    cowl(body, black, chamfer(-.095, .841, .095, .970, .023), -.107, -.009, .012)
    cowl(loose, white, [(-.071, .815), (.071, .815), (.119, .894),
                        (.130, 1.003), (.105, 1.031), (-.105, 1.031),
                        (-.130, 1.003), (-.119, .894)], -.037, .005, .012)
    cowl(loose, gap, [(-.064, .844), (.064, .844), (.093, .933),
                      (.076, .958), (-.076, .958), (-.093, .933)], .001, .022)
    cowl(loose, glass, [(-.056, .856), (.056, .856), (.080, .929),
                        (.068, .945), (-.068, .945), (-.080, .929)], .016, .037, .008)
    cowl(loose, red, [(-.124, .977), (.124, .977), (.106, 1.009),
                      (-.106, 1.009)], .001, .027)

    body.rod(black, (-.109, .349, .987), (.109, .349, .987), .016)
    body.rod(iron, (-.201, .347, 1.031), (.201, .347, 1.031), .010, 6)
    phone_mount()
    for s in (-1, 1):
        body.tube(black, [(s*.092, .349, .987), (s*.149, .358, 1.020),
                          (s*.202, .337, 1.033), (s*.243, .319, 1.030)], .014, 7)
        body.rod(iron, (s*.202, .334, 1.033), (s*.239, .321, 1.030), .028)
        # Cut the grip's outboard end on the width plane, preserving the bore axis.
        a = Vector((s*.24, .32, 1.03))
        b = Vector((s*.40, .27, 1.02))
        axis = (b-a).normalized()
        u = axis.cross(Z).normalized()*.018
        v = axis.cross(u)
        last = [p + axis*((b.x-p.x)/axis.x) for p in ellipse(b, u, v, 10)]
        body.loft(rubber, [ellipse(a, u, v, 10), last])
        body.tube(alloy, [(s*.220, .345, 1.035), (s*.261, .359, 1.024),
                          (s*.37, .324, 1.012)], .008, 5)
        loose.loft(red, [[(s*x, y+dy, z+dz) for dy, dz in
                          [(-.012, -.019), (.009, -.028), (.018, .017), (-.004, .032)]]
                         for x, y, z in [(.150, .364, 1.038), (.276, .399, 1.029),
                                         (.378, .383, 1.017), (.396, .363, 1.018)]])
        loose.rod(black, (s*.207, .350, 1.038), (s*.287, .395, 1.181), .010, 6)
        mirror = [(.252, 1.173), (.333, 1.159), (.380, 1.182),
                  (.372, 1.228), (.290, 1.240), (.245, 1.222)]
        loose.slab(black, [(s*x, z) for x, z in mirror], .377, .410, 'xz', bevel=.009)
        loose.slab(chrome, [(s*x, z) for x, z in inset(mirror, .009)], .369, .382, 'xz')


def rack_rope():
    # One continuous rope makes three sagging turns under a webbing keeper.
    line = []
    for i in range(34):
        a = tau*i/11
        r = .096-.036*i/33+.003*cos(a*2)
        line.append((-.208-.00145*i, -.905+r*sin(a),
                     .808+.022*i/33+(r+.012)*cos(a)))
    line.extend([(-.261, -.864, .894), (-.262, -.838, .849),
                 (-.266, -.853, .795)])
    clothwork.tube(cloth, line, .010, 4, axis=X)
    clothwork.tube(tape, [(-.178, -.910, .860), (-.209, -.910, .928),
                          (-.259, -.910, .927), (-.264, -.910, .895),
                          (-.196, -.910, .866)], .014, 4, axis=Y)


def luggage():
    bag = clothwork
    # Two bent stays keep the panniers out of the spokes and chain.
    for s in (-1, 1):
        body.tube(frame, [(s*.10, -.597, .744), (s*.154, -.638, .686),
                          (s*.156, -.690, .519), (s*.159, -.860, .748),
                          (s*.146, -.912, .847)], .011, 6)

    bag.box(green, (0, -.930, .978), (.389, .168, .196), .017, .011)
    bag.box(gap, (0, -.930, 1.077), (.383, .164, .014), .013)
    bag.box(lid, (0, -.930, 1.100), (.400, .180, .040), .016, .009)
    for s in (-1, 1):
        bag.box(iron, (s*.068, -1.021, 1.070), (.037, .017, .052))
        bag.box(alloy, (s*.068, -1.032, 1.081), (.028, .012, .018))

    # Vary the stuffed roll a little between the two compression straps.
    rings = []
    sections = [(-.229, .85), (-.213, .99), (-.163, 1), (-.131, .87),
                (-.091, .99), (.026, 1.01), (.087, .98), (.131, .87),
                (.167, 1), (.211, .97), (.226, .86)]
    for x, size in sections:
        rings.append([(x, -.930+.087*size*cos(tau*i/10),
                       1.173+.060*size*sin(tau*i/10)+random.uniform(-.0025, .0025))
                      for i in range(10)])
    bag.loft(cloth, rings, sides=[cloth]*5+[fold]*5, caps=fold)
    for s in (-1, 1):
        bag.loft(cloth, [ellipse((s*x, -.930, 1.173), Y*.049, Z*.030, 8)
                         for x in (.207, .238)])
        # One continuous belt per side binds the roll and case to the rack.
        outer = [(-1.027, .893), (-1.029, 1.116), (-1.012, 1.190),
                 (-.983, 1.222), (-.930, 1.234), (-.877, 1.222),
                 (-.848, 1.190), (-.831, 1.115), (-.831, .889),
                 (-.861, .858), (-.995, .858)]
        inside = inset(outer, .011)
        bag.loft(tape, [[(s*x, y, z) for y, z in outline]
                        for x, outline in [(.117, outer), (.145, outer),
                                           (.145, inside), (.117, inside)]], loop=True)
        bag.box(alloy, (s*.131, -1.034, .999), (.041, .015, .036))

    # A sagging left pannier has a flap, a lower patch pocket and two fasteners.
    bag.slab(fold, [(-.757, .463), (-.527, .450), (-.465, .491),
                    (-.450, .696), (-.508, .742), (-.756, .730),
                    (-.780, .632)], -.278, -.160, bevel=.019)
    bag.slab(cloth, [(-.770, .626), (-.632, .608), (-.468, .635),
                     (-.456, .728), (-.524, .760), (-.742, .749),
                     (-.780, .725)], -.288, -.170, bevel=.015)
    bag.slab(cloth, [(-.718, .487), (-.548, .477), (-.511, .506),
                     (-.524, .583), (-.723, .582)], -.288, -.254, bevel=.011)
    for y in (-.713, -.526):
        bag.box(tape, (-.286, y, .657), (.016, .028, .150))
        bag.box(iron, (-.289, y, .606), (.022, .043, .035))
        bag.rod(tape, (-.258, y, .746), (-.100, y, .765), .012, 6)

    rack_rope()

    # The small can hangs outboard of the exhaust with its handle below the rack.
    body.rod(frame, (.154, -.807, .673), (.189, -.807, .673), .021, 6)
    bag.slab(can_green, [(-.963, .553), (-.740, .553), (-.716, .585),
                         (-.716, .748), (-.773, .790), (-.942, .790),
                         (-.963, .762)], .177, .278, bevel=.014)
    bag.tube(can_green, [(.230, -.925, .774), (.230, -.906, .824),
                         (.230, -.820, .824), (.230, -.802, .778)], .015, 6)
    bag.rod(black, (.230, -.766, .764), (.230, -.741, .800), .025, 8)
    for low, high in [(-.926, -.754), (-.754, -.926)]:
        bag.rod(can_green, (.278, low, .586), (.278, high, .746), .010, 6)
    bag.box(tape, (.233, -.849, .671), (.133, .035, .246), .009)
    bag.box(iron, (.300, -.849, .685), (.016, .045, .032))
    bag.rod(tape, (.236, -.849, .796), (.126, -.850, .866), .012, 6)


chassis()
engine()
coachwork()
front_end()
luggage()

parts = [body, build_wheel(True), build_wheel(False), build_tyre(True),
         build_tyre(False), clothwork, loose]
total = sum(part.finish() for part in parts)
print('Total', total, 'triangles')
if total > 12500:
    raise ValueError('The motorcycle exceeded its triangle budget.')

path = os.path.splitext(os.path.abspath(__file__))[0] + '.glb'
if '--' in sys.argv:
    args = sys.argv[sys.argv.index('--')+1:]
    if args:
        path = args[0]

bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True,
                          export_apply=True, export_materials='EXPORT',
                          export_animations=False, export_cameras=False,
                          export_lights=False)
