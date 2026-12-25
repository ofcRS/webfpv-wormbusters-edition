"""Six independent, co-located campsite props. Run with Blender 4.2.

SPDX-License-Identifier: GPL-3.0-or-later
"""
import bpy
import bmesh
from mathutils import Vector, noise
from math import cos, sin, pi, sqrt, radians
import os
import sys
import random


TAU = 2 * pi
rng = random.Random(4117)
noise.seed_set(4117)
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))

# Linear reflectances. The extra shades are used on cut edges, hollows and folds.
palette = {
    'wood':           (.260, .214, .167),
    'wood_dark':      (.116, .092, .071),
    'paint_green':    (.07975, .09975, .06475),
    'straw':          (.492, .347, .141),
    'metal':          (.353, .375, .363),
    'metal_dark':     (.058, .067, .062),
    'ash':            (.208, .204, .184),
    'brick':          (.17325, .09675, .07725),
    'earth':          (.078, .051, .033),
    'foam':           (.13775, .17175, .14975),
    'foam_dark':      (.066, .112, .087),
    'blanket':        (.179, .100, .056),
    'cardboard':      (.258, .192, .143),
    'cardboard_dark': (.191, .108, .052),
    'plastic_olive':  (.153, .169, .067),
    'plastic_blue':   (.15575, .27725, .34875),
    'glass_green':    (.039, .113, .058),
    'rubber':         (.028, .029, .024),
    'snow':           (.745, .816, .866),
    'soot':           (.036, .031, .027),
    'spill':          (.045, .039, .026),
    'enamel':         (.062, .087, .097),
    'canvas_shadow':  (.101, .053, .032),
    'blue_cap':       (.06975, .10425, .17025),
    'tin':            (.188, .202, .194),
}


def clear_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for collection in (bpy.data.meshes, bpy.data.materials):
        for block in list(collection):
            if block.users == 0:
                collection.remove(block)
    bpy.context.scene.unit_settings.system = 'METRIC'
    bpy.context.scene.unit_settings.scale_length = 1.0


def make_material(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*rgb, 1.0)
    shader.inputs['Metallic'].default_value = 0.0
    shader.inputs['Roughness'].default_value = 0.9
    return mat


def frame(origin=(0, 0, 0), u=X, v=Y, w=Z):
    o = Vector(origin)
    return lambda x, y, z: o + u*x + v*y + w*z


world = frame()


def yaw(origin, a):
    return frame(origin, X*cos(a) + Y*sin(a), Y*cos(a) - X*sin(a))


def rect(hx, hy, b=0):
    if not b:
        return [(-hx, -hy), (hx, -hy), (hx, hy), (-hx, hy)]
    return [(-hx+b, -hy), (hx-b, -hy), (hx, -hy+b), (hx, hy-b),
            (hx-b, hy), (-hx+b, hy), (-hx, hy-b), (-hx, -hy+b)]


def circle(n, phase=0):
    return [(cos(phase + TAU*i/n), sin(phase + TAU*i/n)) for i in range(n)]


class Mesh:
    """All construction is in model space. Each loft is one continuous skin."""
    def __init__(self, name, limit):
        self.name, self.limit = name, limit
        self.points, self.faces, self.colors = [], [], []
        self.soft = set()

    def vertices(self, points):
        start = len(self.points)
        self.points.extend(points)
        return list(range(start, len(self.points)))

    def face(self, indices, color):
        self.faces.append(indices)
        self.colors.append(color)

    def loft(self, rings, bands, bottom=None, top=None, peak=None):
        # Bands can be one colour per interval or a colour per individual facet.
        if isinstance(bands, str):
            bands = [bands] * (len(rings)-1)
        assert len(bands) == len(rings)-1
        rows = [self.vertices(r) for r in rings]
        n = len(rows[0])
        assert all(len(row) == n for row in rows)
        self.face(rows[0][::-1], bottom or bands[0])
        for a, b, c in zip(rows, rows[1:], bands):
            for i in range(n):
                j = (i+1) % n
                self.face([a[i], a[j], b[j], b[i]], c if isinstance(c, str) else c[i])
        if peak is None:
            self.face(rows[-1], top or bands[-1])
        else:
            p = self.vertices([peak])[0]
            for i in range(n):
                self.face([rows[-1][i-1], rows[-1][i], p], top or bands[-1])

    def prism(self, f, outline, low, high, color, top=None):
        self.loft([[f(x, y, z) for x, y in outline] for z in (low, high)], color, top=top)

    def box(self, f, center, size, color, bevel=0, top=None):
        x, y, z = center
        a, b, h = (d/2 for d in size)
        self.prism(f, [(x+i, y+j) for i, j in rect(a, b, bevel)], z-h, z+h, color, top)

    def lathe(self, f, profile, n, colors, bottom=None, top=None, phase=0):
        self.loft([[f(r*x, r*y, z) for x, y in circle(n, phase)]
                   for z, r in profile], colors, bottom, top)

    def drift(self, surface, height, phase, depth=None):
        # The skirt intersects the supporting surface. Keep the underside
        # sharp at the buried rim so its normals don't roll up the edge.
        def ring(n, scale, h):
            points = []
            for i in range(n):
                a = TAU*i/n
                r = scale * (1 + scale*(.082*sin(3*a+phase) + .045*cos(5*a-phase)
                                         + .026*sin(8*a+phase)))
                points.append(surface(r*cos(a), r*sin(a), h))
            return self.vertices(points)

        rim = ring(24, 1, -.002)
        apron = ring(24, .74, .0035)
        crown = ring(12, .38, height*.76)
        peak = self.vertices([surface(0, 0, height)])[0]
        # A flat cap suffices on boards. Recess the centre on curved cloth.
        if depth is None:
            self.face(rim[::-1], 'snow')
        else:
            base = self.vertices([surface(0, 0, -depth)])[0]
            for i in range(24):
                self.face([rim[i], rim[i-1], base], 'snow')
        for i in range(24):
            self.face([rim[i-1], rim[i], apron[i], apron[i-1]], 'snow')
        for i in range(12):
            a, b, c = apron[2*i-2], apron[2*i-1], apron[2*i]
            left, right = crown[i-1], crown[i]
            self.face([a, b, left], 'snow')
            self.face([left, b, right], 'snow')
            self.face([b, c, right], 'snow')
            self.face([left, right, peak], 'snow')
        self.soft.update(apron + crown + [peak])

    def finish(self):
        data = bpy.data.meshes.new(self.name)
        slots = {}
        for color in dict.fromkeys(self.colors):
            slots[color] = len(slots)
            data.materials.append(materials[color])
        data.from_pydata(self.points, [], self.faces)
        for poly, color in zip(data.polygons, self.colors):
            poly.material_index = slots[color]
        data.update()
        bm = bmesh.new()
        bm.from_mesh(data)
        # Freeze the diagonals on non-planar cloth, lips and dented panels.
        bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY',
                              ngon_method='BEAUTY')
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.normal_update()
        for face in bm.faces:
            face.smooth = True
        bm.verts.index_update()
        for edge in bm.edges:
            assert edge.is_manifold, self.name
            edge.smooth = (any(v.index in self.soft for v in edge.verts)
                           or edge.calc_face_angle(0.0) < radians(40))
        bm.to_mesh(data)
        bm.free()
        data.update()
        data.calc_loop_triangles()
        count = len(data.loop_triangles)
        if count > self.limit:
            raise ValueError(f'{self.name}: {count} exceeds {self.limit}')
        ob = bpy.data.objects.new(self.name, data)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def crate():
    m = Mesh('crate', 1000)
    green, dark, iron = 'paint_green', 'wood_dark', 'metal_dark'
    # A continuous tub, with a recessed plank joint and a worn rolled-over rim.
    section = [(-.024, .444, .164), (-.017, .450, .170),
               (.100, .450, .170), (.106, .445, .165),
               (.111, .450, .170), (.229, .450, .170),
               (.236, .444, .164), (.236, .429, .149),
               (.229, .424, .144), (.003, .424, .144)]
    # The iron wraps cover the vertical corners. Keep the bevels across the rim.
    m.loft([[(x, y, z) for x, y in rect(a, b)] for z, a, b in section],
           [dark, green, dark, 'wood', green, 'wood', 'wood', dark, 'wood'],
           bottom=dark, top=dark)
    for x in (-.213, 0, .213):
        m.box(world, (x, 0, .092), (.012, .289, .180), dark, top='wood')
    for s in (-1, 1):
        for t in (-1, 1):
            corner = [(s*x, t*y) for x, y in ((.405, .175), (.455, .175),
                      (.455, .123), (.449, .123), (.449, .169), (.405, .169))]
            m.prism(world, corner, -.012, .226, iron)
            m.box(world, (s*.462, t*.095, .106), (.026, .041, .234), dark, top='wood')
        m.box(world, (s*.305, -.181, .106), (.060, .024, .245), green, top='wood')
        # Rope swept around the droop, ending inside the anchor blocks.
        path = [(.470, -.095, .165), (.497, -.092, .150), (.512, -.065, .113),
                (.520, .001, .097), (.513, .064, .110), (.500, .092, .149),
                (.470, .095, .165)]
        p = [Vector((s*x, y, z)) for x, y, z in path]
        rings = []
        for i, c in enumerate(p):
            d = (p[min(i+1, 6)] - p[max(i-1, 0)]).normalized()
            u = d.cross(Z).normalized()
            v = d.cross(u)
            rings.append([c + .011*(a*u + b*v) for a, b in circle(5, i*.32)])
        m.loft(rings, 'straw')
        # Over-centre clasps on the front rail.
        x = s*.274
        m.box(world, (x, .174, .185), (.046, .010, .085), iron)
        m.box(world, (x, .184, .207), (.058, .012, .014), 'tin')
        m.box(world, (x, .183, .164), (.022, .010, .049), 'tin')

    # The top edge of the loose lid rests on the front lip. Bevelled boards
    # run the entire length, including an exposed end-grain face at each end.
    v = Y*.735 - Z*sqrt(1-.735**2)
    lid = frame((0, .184, .218), X, v, X.cross(v))
    profile = [(-.056, -.012), (.056, -.012), (.056, .008),
               (.052, .012), (-.052, .012), (-.056, .008)]
    for k in range(3):
        cy = (k+.5)*.113
        boards = [[lid(x, cy+y, z) for y, z in profile] for x in (-.45, .45)]
        m.loft(boards, [[dark, green, 'wood', green, 'wood', green]],
               bottom='wood', top=dark)
    for s in (-1, 1):
        m.box(lid, (s*.327, .169, .023), (.057, .328, .024), 'wood', .006, green)
        m.box(lid, (s*.274, .026, .016), (.036, .048, .009), iron)
    # Long splintered patches of exposed timber, cut along the grain.
    for x, y, length in [(-.406, .057, .046), (-.270, .103, .161), (.083, .021, .124),
                         (.206, .201, .079), (-.139, .241, .245), (.355, .312, .083),
                         (-.288, .141, .082)]:
        m.prism(lid, [(x, y), (x+length, y+.004), (x+.21*length, y+.013)],
                .010, .016, 'wood')
    for i in range(9):
        x = (-.318, -.106, .106, .318)[i % 4] + rng.uniform(-.026, .026)
        y = rng.uniform(-.066, .066)
        base = yaw((x, y, .004), rng.uniform(-1.5, 1.5))
        length = rng.uniform(.055, .084)
        f = lambda u, v, w: base(u, v, w + (u+length)*.028*(i//4))
        m.prism(f, [(-length, -.005), (length, -.003), (-.18*length, .009)],
                -.002, .004, 'straw' if i % 4 else 'wood')
    # Bank against both inner walls of the end compartment, trailing
    # farther out over the floor towards the partition.
    def corner_snow(u, v, h):
        x = .368 + .119*u/(1 + .66*max(0, u))
        y = -.088 + .122*v/(1 + .69*max(0, -v))
        return (x, y, .003+h)

    m.drift(corner_snow, .047, .7)
    m.drift(lambda u, v, h: lid(-.042+.222*u, .288+.039*v+.005*sin(4*u),
                                .012+h), .016, 2.1)
    dirt = [(.379+.077*x*r, -.180+.049*y*r, -.003) for (x, y), r in
            zip(circle(14), (.91, 1.04, .94, .87, 1.08, 1.02, .78, .89,
                             1.10, .96, 1.12, .80, 1.01, .93))]
    m.loft([dirt], 'earth', bottom='earth', top='earth', peak=(.368, -.176, .012))
    return m.finish()


def jerrycan():
    m = Mesh('jerrycan', 700)
    green, dark = 'paint_green', 'foam_dark'
    # Broad side upwards. The shoulder runs obliquely under the filler neck.
    outline = [(-.236, -.138), (-.227, -.160), (-.206, -.171),
               (.086, -.171), (.111, -.163), (.129, -.142),
               (.136, -.112), (.136, -.034), (.146, .008),
               (.174, .070), (.132, .152), (.116, .166), (.093, .171),
               (-.206, .171), (-.228, .161), (-.236, .140)]
    shells = [(-.019, .92), (-.008, 1), (.054, 1), (.059, 1.024),
              (.067, 1.024), (.072, 1), (.132, 1), (.145, .917)]
    m.loft([[(-.041+(x+.041)*s, y*s, z) for x, y in outline] for z, s in shells],
           ['earth', green, dark, green, dark, green, green], top=green)

    def cross(a, b, d, z):
        points = [(a, b-d), (a-d, b), (0, d), (-a+d, b), (-a, b-d), (-d, 0),
                  (-a, -b+d), (-a+d, -b), (0, -d), (a-d, -b), (a, -b+d), (d, 0)]
        return [(x-.048, y, z) for x, y in points]

    m.loft([cross(.145, .128, .038, .141), cross(.142, .125, .034, .149),
            cross(.135, .118, .018, .158)], [dark, green])
    # Three parallel bent steel grips, with wider flared roots.
    path = [(.124, -.125), (.190, -.125), (.226, -.103),
            (.226, .018), (.202, .044), (.151, .046)]
    for z in (.014, .064, .114):
        rings = []
        for i, (x, y) in enumerate(path):
            dx, dy = path[min(5, i+1)]
            px, py = path[max(0, i-1)]
            v = Vector((py-dy, dx-px, 0)).normalized()
            radius = .021 if i in (0, 5) else .015
            rings.append([Vector((x, y, z)) + radius*(a*v + b*Z)
                          for a, b in circle(5, pi/2)])
        m.loft(rings, green)

    axis = Vector((.082, .042, 0)).normalized()
    neck = frame((.153, .111, .065), Z.cross(axis), Z, axis)
    m.lathe(neck, [(-.014, .044), (.016, .040), (.021, .048), (.036, .047)],
            10, [green, 'tin', 'metal_dark'], top=green)
    m.box(neck, (.006, 0, .041), (.101, .018, .013), 'tin')
    for x, y, length in [(-.159, .010, .054), (-.156, -.002, .033), (-.071, -.121, .074)]:
        m.prism(world, [(x, y), (x+length, y+.012), (x+.009, y+.007)],
                .143, .149, 'tin')
    # A small runnel widens into a nearly black, irregular pool.
    pool = [(.103, .135), (.173, .101), (.213, .127), (.264, .105),
            (.322, .114), (.344, .141), (.331, .171), (.382, .201),
            (.389, .228), (.363, .249), (.311, .254), (.285, .303),
            (.242, .311), (.203, .286), (.209, .249), (.175, .224),
            (.116, .216), (.088, .185)]
    m.prism(world, pool, -.005, .003, 'spill')
    return m.finish()


def stove():
    m = Mesh('stove', 1000)
    # Follow the irregular boundary down into the snow with a constant 10 mm skin.
    # Keep this perimeter independent of how much straw or snow is generated.
    radii = (.42094, .45751, .46459, .46151, .43086, .38742, .42527, .45739,
             .40650, .39082, .40941, .38983, .42953, .40377, .41977, .42227,
             .38246, .45818, .44172, .43173, .43742, .41044)
    edge = [(x*r, y*r) for (x, y), r in zip(circle(22), radii)]
    m.loft([[(s*x, s*y, z) for x, y in edge] for s, z in
            ((.92, -.009), (1, -.050), (1, -.040), (.92, .001))], 'earth')
    cx, cy = -.082, -.037
    for i, a in enumerate((-.49, 1.65, 3.69)):
        r = (.144, .138, .146)[i]
        f = yaw((cx+r*cos(a), cy+r*sin(a), 0), a+pi/2+.06*(i-1))
        height = (.061, .072, .059)[i]
        rings = [[f(x, y, z) for x, y in rect(u, v, b)] for z, u, v, b in
                 ((-.013, .100, .053, .009), (height-.012, .100, .053, .009),
                  (height, .093, .047, .008))]
        m.loft(rings, ['brick', 'soot'], top='metal_dark')

    # A low brazier projecting between two bricks, full of spent ash.
    tin = frame((cx+.015, cy-.149, 0))
    m.lathe(tin, [(-.006, .059), (.045, .067), (.054, .069), (.054, .062),
                  (.040, .060)], 10, ['metal_dark', 'tin', 'metal', 'soot'], top='ash')
    for x, y, a in [(-.091, -.265, .7), (-.046, -.273, -.2), (-.075, -.286, .1)]:
        m.prism(yaw((x, y, 0), a), [(-.013, -.007), (.016, -.003), (-.004, .011)],
                -.002, .008, 'ash')

    tilt = .067
    pot = frame((cx, cy, .064), X, Y*cos(tilt)+Z*sin(tilt), Z*cos(tilt)-Y*sin(tilt))
    # Inner and outer profiles share the same radial dents, including the lip.
    rings = []
    for z, r in [(0, .119), (.012, .135), (.113, .153), (.126, .158),
                 (.133, .155), (.132, .147), (.114, .146), (.009, .122)]:
        ring = []
        for i, (x, y) in enumerate(circle(16)):
            d = {2: -.009, 3: -.026, 4: -.006, 10: -.009, 13: -.014}.get(i, 0)
            radius = r + d*(z/.133)
            ring.append(pot(x*radius, y*radius, z*(.92 if i == 3 else 1)))
        rings.append(ring)
    m.loft(rings, ['soot', 'tin', 'metal', 'metal', 'metal', 'tin', 'tin'],
           bottom='soot', top='metal_dark')
    for s in (-1, 1):
        # Flat loop handles cut from bent strap.
        ear = [(x, s*y) for x, y in ((-.048, .129), (-.048, .193), (.048, .193),
               (.048, .129), (.035, .129), (.035, .179), (-.035, .179), (-.035, .129))]
        m.prism(pot, ear, .093, .106, 'metal_dark')

    lid = frame((.243, .111, 0))
    m.lathe(lid, [(-.008, .135), (.010, .142), (.017, .135), (.038, .058)],
            14, ['metal_dark', 'metal', 'tin'], top='metal')
    m.lathe(lid, [(.035, .016), (.055, .024), (.067, .022)], 8, 'rubber')
    # Concave spoon bowl with its tip lifted off the mud.
    spoon = yaw((.180, -.238, 0), .59)
    m.loft([[spoon(x*rx, y*ry, z+x*.005) for x, y in circle(8)]
            for rx, ry, z in ((.024, .015, .001), (.042, .027, .017),
                              (.030, .017, .010))], ['tin', 'metal'], top='tin')
    stem = lambda x, y, z: spoon(x, y, z+.05*(x+.038))
    m.prism(stem, [(-.036, -.006), (-.036, .006), (-.194, .011), (-.194, -.011)],
            .005, .012, 'metal')
    return m.finish()


def mat():
    m = Mesh('mat', 900)
    # Use the sheet's unrolled length as the X coordinate, then centre
    # the footprint. Both ends show the actual cut edge of the winding.
    flat = 1.25
    roll_x = -.9 + flat
    offset = (.9 - roll_x - .075)/2
    rows = []
    widths = (-.275, -.094, .091, .275)

    def wave(x, y):
        fade = min(1, max(0, (roll_x-x)*5))
        curl = max(0, 1-(x+.9)/.23)**2 * (y/.275)**4
        return (.008 + (.055+.052*y)*curl +
                fade*(.007*sin(16*x+5*y) + .004*cos(27*x-7*y)
                      + .008*(y/.275)**4 * (1+sin(22*x+6*y))))

    for k in range(10):
        x = -.9 + flat*k/10
        row = []
        for y in widths:
            xx = x + .008*sin(13*y+4*x) if k else x
            yy = y + .005*sin(13*x+2*y)
            row.append(Vector((xx+offset, yy, wave(xx, yy))))
        rows.append([p-Z*.007 for p in row] + [p+Z*.007 for p in row[::-1]])
    # The remaining 0.55 m makes a turn and a half at 18 mm pitch.
    for i in range(16):
        a = TAU*i/10 - pi/2
        radius = .072 - i*.0018
        radial = X*cos(a) + Z*sin(a)
        row = [Vector((roll_x+offset, y, .080)) + radial*radius
               + Y*(.003*sin(2*a+y*6)) for y in widths]
        rows.append([p+radial*.007 for p in row] + [p-radial*.007 for p in row[::-1]])
    sides = ['foam_dark']*4 + ['foam']*3 + ['foam_dark']
    m.loft(rows, [sides]*(len(rows)-1), bottom='foam_dark', top='foam_dark')

    # A quilt bunched diagonally over one edge. Each transverse section
    # wraps under itself. Vary the hem, crown, and compression independently.
    section = [(-1, .39), (-.92, .73), (-.61, .95), (-.25, .73), (.12, 1),
               (.48, .76), (.86, .83), (1, .40), (.86, .08), (.34, 0),
               (-.32, 0), (-.86, .07)]
    quilt = []
    for k in range(15):
        t = .5 - .5*cos(pi*k/14)
        x = -.727 + .875*t
        y = -.236 + .151*t + .018*sin(t*7)
        end = .24 + .76*sqrt(1-(2*t-1)**8)
        width = (.234 + .014*cos(10*t) + .010*sin(5*t)) * (.78+.22*end)
        row = []
        for u, h in section:
            sample = noise.noise_vector(Vector((t*3.4, u*1.3, 4.8)))
            xx = x - .057*u + .006*sample.x + .007*sin(5*u + t*6)
            yy = y + width*u + .007*sample.y + .013*(1-u*u)*sin(7*t+u)
            on_mat = min(1, max(0, (yy+.315)/.057))
            floor = -.004 + (wave(xx, max(-.275, yy))+.009)*on_mat
            fold = .015*cos(6*t+5*u) + .010*sin(9*t-3*u) + .007*sample.z
            loft = (.123 + .016*sin(8*t+u) + fold)*end
            row.append(Vector((xx+offset, yy, floor + h*loft)))
        quilt.append(row)
    hem = ['canvas_shadow'] + ['blanket']*5 + ['canvas_shadow']*6
    first = len(m.points)
    m.loft(quilt, [hem]*14, bottom='canvas_shadow', top='blanket')
    m.soft.update(range(first, len(m.points)))

    # Follow the sloping side of the long centre fold between its two seams.
    def fold_snow(u, v, h):
        along = 7.5 + 1.65*u
        k = int(along)
        across = .5 + .42*v
        a = quilt[k][3].lerp(quilt[k][4], across)
        b = quilt[k+1][3].lerp(quilt[k+1][4], across)
        return a.lerp(b, along-k) + Z*h

    m.drift(fold_snow, .018, 4.2, depth=.043)
    m.prism(world, [(-.392, .237), (-.257, .258), (-.310, .294), (-.427, .282)],
            -.012, .009, 'earth')
    return m.finish()


def cartons():
    m = Mesh('cartons', 900)
    kraft, dark = 'cardboard', 'cardboard_dark'
    # Torn carton. The continuous rim folds over to the shadowed inner wall.
    opened = yaw((-.135, .095, 0), -.21)
    m.loft([[opened(x, y, z) for x, y in rect(a, b, c)] for a, b, c, z in
            ((.126, .085, .006, -.015), (.129, .088, .006, .128),
             (.124, .083, .005, .128), (.121, .080, .005, .002))],
           [kraft, 'wood', dark], top=dark)
    for s in (-1, 1):
        # Spread the two end flaps by different amounts.
        h = .046 if s == -1 else -.034
        flap = lambda x, y, z: opened(s*(.125+x), y, .126+x*h/.072+z)
        m.box(flap, (.036, 0, 0), (.072, .156, .005), kraft)
    rear = lambda x, y, z: opened(x, -.085-y, .126+.49*y+z)
    m.box(rear, (0, .041, 0), (.239, .082, .005), dark, top=kraft)
    front = lambda x, y, z: opened(x, .085+y, .126-.27*y+z)
    m.prism(front, [(-.120, 0), (.120, 0), (.120, .081), (.045, .080), (.021, .049),
                    (.008, .064), (-.021, .028), (-.053, .079), (-.120, .083)],
            -.0025, .0025, kraft)
    sealed = yaw((.209, .144, 0), .29)
    m.loft([[sealed(x, y, z) for x, y in rect(a, b, .005)] for z, a, b in
            ((-.017, .109, .074), (.002, .115, .079), (.096, .115, .079),
             (.102, .110, .074))], [dark, kraft, dark], top=kraft)
    # Short folded-over lengths of unprinted packing tape.
    m.box(sealed, (0, 0, .104), (.221, .028, .005), dark)
    m.box(sealed, (.117, 0, .078), (.005, .028, .051), dark)

    crushed = yaw((-.112, -.166, 0), .28)
    rim = [(-.110, -.062), (-.049, -.075), (.014, -.075), (.104, -.073),
           (.111, -.007), (.108, .068), (.031, .075), (-.043, .074),
           (-.108, .069), (-.112, .015)]
    rings = []
    dents = [.003, -.019, -.006, .008, -.013, .002, -.024, -.015, .003, -.013]
    for z, squeeze, slope, shift in [(-.018, 0, 0, 0), (.018, .3, .1, .004),
                                     (.040, 1, .7, -.010), (.072, .3, 1, -.024),
                                     (.078, .5, 1, -.031)]:
        row = []
        for i, (x, y) in enumerate(rim):
            d = dents[i]
            row.append(crushed(x + shift + d*squeeze*x/.10, y*(1+d*squeeze*4),
                               z + slope*(d-.175*x)))
        rings.append(row)
    m.loft(rings, [dark, kraft, [kraft, dark, kraft, kraft, dark]*2, dark], top=kraft)

    # Flattened foil pouches with a crimped foot and a torn, gaping mouth.
    for k, (x, y, a) in enumerate(((.109, -.087, -.46), (.032, -.231, -1.05),
                                    (.343, -.012, .94))):
        pouch = yaw((x, y, 0), a)
        rings = []
        n = 6 if k == 2 else 8
        for u, width, height, z in [(-.076, .050, .005, .006), (-.057, .048, .019, .013),
                                    (.066, .052, .014, .023), (.066, .045, .009, .023),
                                    (.037, .041, .007, .018)]:
            rings.append([pouch(u+.007*sin(4*b+k), width*b, z+height*c+.004*b)
                          for b, c in circle(n)])
        m.loft(rings, [dark, 'plastic_olive', 'plastic_olive', 'foam_dark'],
               bottom='plastic_olive', top='soot')

    # Cut tin lids stay attached at one edge. Bend the free half back on itself.
    for x, y, a in [(-.318, -.106, 2.70), (.231, -.167, -.42)]:
        tin = yaw((x, y, 0), a)
        m.lathe(tin, [(-.012, .042), (.055, .042), (.062, .045), (.062, .039),
                      (.005, .037)], 10, ['tin', 'metal', 'metal', 'metal_dark'],
                top='earth')
        rings = []
        for d in (0, .009, .024, .043, .059, .074, .082):
            width = sqrt(.042**2 - (d-.041)**2)
            bend = max(0, d-.043)
            rings.append([tin(.042 + .19*d + .71*bend - h, v,
                              .059 + .98*d - .55*bend + .58*h)
                          for v, h in rect(width, .003)])
        m.loft(rings, [['tin', 'metal', 'metal', 'metal_dark']]*6,
               bottom='tin', top='metal')
    return m.finish()


def bottles():
    m = Mesh('bottles', 900)

    def lying(x, y, z, angle):
        d = X*cos(angle) + Y*sin(angle)
        return frame((x, y, z), Z.cross(d), Z, d)

    # Five-litre PET bottle. Broad reinforcing beads and a pinched waist
    # alternate with smooth label-free panels along its length.
    pet = lying(-.119, .132, .074, -.156)
    blue = 'plastic_blue'
    # Crush the upper panel diagonally, leaving two raised lips where
    # the plastic buckles. The lower wall still rests on the ground.
    profile = [(-.164, .072), (-.154, .087), (-.125, .087), (-.117, .079),
               (-.108, .087), (-.080, .086), (-.050, .086), (-.022, .085),
               (-.013, .078), (-.004, .087), (.063, .087), (.104, .061),
               (.129, .023), (.137, .026), (.157, .026)]
    # Radial change and axial shift at the three upward-facing vertices.
    dents = {
        4: ((-.005, .002), (-.008, .003), (.002, 0)),
        5: ((-.025, -.004), (-.039, .008), (.005, .004)),
        6: ((.004, -.006), (-.027, -.003), (-.021, .007)),
        7: ((.002, 0), (.005, -.004), (-.013, .002)),
        8: ((0, 0), (.002, -.003), (-.007, .001)),
    }
    rings = []
    for k, (z, radius) in enumerate(profile):
        ring = []
        for i, (x, y) in enumerate(circle(10, pi/10)):
            dr, dz = dents[k][i-1] if k in dents and 1 <= i <= 3 else (0, 0)
            ring.append(pet(x*(radius+dr), y*(radius+dr), z+dz))
        rings.append(ring)
    m.loft(rings, [blue]*12+['enamel', 'blue_cap'], bottom=blue, top='blue_cap')
    glass = lying(-.136, -.023, .029, pi+.103)
    m.lathe(glass, [(-.145, .030), (-.139, .039), (.021, .039), (.044, .035),
                    (.069, .017), (.124, .014), (.128, .018), (.139, .018)],
            9, ['glass_green']*7, top='rubber')
    flask = lying(-.113, -.149, .040, -.124)
    m.lathe(flask, [(-.153, .042), (-.144, .049), (-.125, .049), (.102, .049),
                    (.121, .043), (.128, .031), (.148, .031)], 10,
            ['rubber', 'tin', 'enamel', 'metal_dark', 'metal', 'rubber'])
    cup = frame((.080, -.174, 0))
    m.lathe(cup, [(-.011, .042), (.067, .046), (.073, .045), (.073, .040),
                  (.001, .037)], 9, ['enamel', 'metal', 'metal', 'tin'], top='metal_dark')

    # Worn boot. Sweep from the sole over the toe box, up the creased
    # instep, around the padded collar and back down into the open shaft.
    boot = yaw((.202, .016, 0), -2.93)
    footprint = [(-.043, -.143), (.043, -.143), (.051, -.074), (.047, .003),
                 (.060, .074), (.047, .128), (.005, .145), (-.046, .135),
                 (-.062, .075), (-.047, -.016)]
    rings = [[boot(x, y, z) for x, y in footprint] for z in (-.017, .023)]
    for s, z in ((.95, .023), (.94, .053), (.82, .079)):
        rings.append([boot(x*s, y*s, z + (z-.022)*(.19-.23*y/.145))
                      for x, y in footprint])
    ankle = [(-.030, -.136), (.032, -.133), (.049, -.094), (.046, -.048),
             (.037, -.011), (.019, .005), (-.006, .011), (-.035, -.002),
             (-.050, -.044), (-.049, -.095)]
    for scale, z, shift in ((.94, .128, 0), (1.06, .203, -.008),
                            (.85, .201, -.008), (.77, .122, 0)):
        rings.append([boot(x*scale, (y+.061)*scale-.061+shift,
                           z+.009*sin(i*1.9)+.044*x) for i, (x, y) in enumerate(ankle)])
    m.loft(rings, ['rubber', 'rubber', 'canvas_shadow', 'blanket', 'canvas_shadow',
                   'blanket', 'wood_dark', 'rubber'], top='soot')
    for i in range(3):
        y = .023+.022*i
        z = .126-.008*i
        slope = .14 if i % 2 else -.14
        m.loft([[boot(u, y+v+slope*u, z+w-.40*(v+slope*u)-.43*abs(u))
                 for v, w in rect(.0045, .0035)] for u in (-.034, 0, .034)], 'rubber')
    return m.finish()


def output_path():
    if '--' in sys.argv:
        args = sys.argv[sys.argv.index('--')+1:]
        if args:
            return os.path.abspath(args[0])
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), 'litter.glb')


clear_scene()
materials = {name: make_material(name, rgb) for name, rgb in palette.items()}
props = [make() for make in (crate, jerrycan, stove, mat, cartons, bottles)]
bpy.context.view_layer.update()
result = bpy.ops.export_scene.gltf(
    filepath=output_path(), export_format='GLB', export_yup=True, export_apply=True,
    export_animations=False, export_skins=False, export_morph=False,
    export_texcoords=False, export_tangents=False)
if 'FINISHED' not in result:
    raise RuntimeError('GLB export failed')
for prop in props:
    corners = list(zip(*prop.bound_box))
    low = tuple(round(min(axis), 4) for axis in corners)
    high = tuple(round(max(axis), 4) for axis in corners)
    print(f'{prop.name}: {len(prop.data.loop_triangles)} triangles, bounds {low} to {high} m')
