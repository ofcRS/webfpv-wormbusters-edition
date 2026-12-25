"""A field salvage prop, in metres. Run in Blender 4.2 with -- [output.glb].

SPDX-License-Identifier: GPL-3.0-or-later
"""
import bpy
import bmesh
import math
import mathutils
import os
import sys
import random

from math import sin, cos, pi, exp, radians
from mathutils import Vector as V

TAU = 2 * pi
X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))
rng = random.Random(77219)
noise = mathutils.noise
noise.seed_set(214)
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
path = os.path.abspath(args[0] if args else os.path.join(os.path.dirname(__file__), "washer.glb"))

for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
for bank in (bpy.data.meshes, bpy.data.materials):
    for item in list(bank):
        if not item.users:
            bank.remove(item)
bpy.context.scene.unit_settings.system = 'METRIC'
bpy.context.scene.unit_settings.scale_length = 1.0

palette = {
    "enamel": (.70, .71, .69), "rust": (.29, .105, .047),
    "steel": (.48, .515, .52), "rubber": (.037, .044, .045),
    "door_ring": (.20, .215, .22),
    "glass": (.006, .012, .017), "strap": (.435, .164, .051),
    "hose": (.222, .243, .24), "snow": (.854, .888, .909),
    "tarp": (.117, .113, .067), "tarp_dark": (.066, .068, .044),
    "earth": (.075, .056, .042), "slush": (.329, .313, .28),
    "grit": (.184, .163, .132),
    "soot": (.039, .035, .032), "enamel_burnt": (.345, .319, .258),
    "steel_burnt": (.126, .125, .117), "concrete": (.328, .316, .28),
    "drum_steel": (.384, .411, .414), "hole": (.013, .016, .017),
    "zinc": (.259, .287, .292), "seal": (.094, .109, .112),
}
mats = {}
for name, rgb in palette.items():
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Roughness"].default_value = .9
    shader.inputs["Metallic"].default_value = 0
    m.diffuse_color = (*rgb, 1)
    mats[name] = m


def field(x, y, z=0):
    return noise.noise(V((x, y, z)), noise_basis='PERLIN_NEW')


def cycle(n):
    for i in range(n):
        yield i, (i + 1) % n


def pick(material, i):
    return material(i) if callable(material) else material


class Part:
    """Construct directly in local coordinates. Every part shares the world axes."""
    def __init__(self, name, limit):
        self.name, self.limit = name, limit
        self.verts, self.faces, self.ids, self.slots = [], [], [], []
        self.warp = V

    def point(self, p):
        self.verts.append(tuple(self.warp(V(p))))
        return len(self.verts) - 1

    def row(self, coords):
        return [self.point(p) for p in coords]

    def face(self, indices, mat):
        if mat not in self.slots:
            self.slots.append(mat)
        self.faces.append(tuple(indices))
        self.ids.append(self.slots.index(mat))

    def join(self, a, b, mat):
        assert len(a) == len(b)
        for i, j in cycle(len(a)):
            self.face((a[i], a[j], b[j], b[i]), pick(mat, i))

    def fan(self, ring, center, mat):
        c = self.point(center)
        for i, j in cycle(len(ring)):
            self.face((ring[i], ring[j], c), pick(mat, i))

    def solid(self, rings, mat, ends=None):
        if ends is None:
            ends = (mat, mat)
        self.face(rings[0][::-1], ends[0])
        for i, (a, b) in enumerate(zip(rings, rings[1:])):
            self.join(a, b, pick(mat, i))
        self.face(rings[-1], ends[1])

    def finish(self):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(self.verts, [], self.faces)
        for key in self.slots:
            me.materials.append(mats[key])
        for p, idx in zip(me.polygons, self.ids):
            p.material_index = idx
        me.update()
        bm = bmesh.new()
        bm.from_mesh(me)
        assert all(e.is_manifold for e in bm.edges), self.name + " has an open edge"
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.normal_update()
        for f in bm.faces:
            f.smooth = True
        for e in bm.edges:
            e.smooth = e.calc_face_angle(pi) < radians(40)
        bm.to_mesh(me)
        bm.free()
        me.update()
        me.calc_loop_triangles()
        count = len(me.loop_triangles)
        assert count <= self.limit, (self.name, count, self.limit)
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def rect(a, b, cut):
    if not cut:
        return [(-a, -b), (a, -b), (a, b), (-a, b)]
    return [(-a+cut, -b), (a-cut, -b), (a, -b+cut), (a, b-cut),
            (a-cut, b), (-a+cut, b), (-a, b-cut), (-a, -b+cut)]


def block(p, size, mat, cut=0, bevel=0, axes=(X, Y, Z), transform=V):
    # A clipped plan, with optional rolled edges around both broad faces.
    a, b, h = (d/2 for d in size)
    u, v, w = axes
    levels = [(-h, 0), (h, 0)]
    if bevel:
        levels = [(-h, bevel), (-h+bevel, 0), (h-bevel, 0), (h, bevel)]
    rings = [part.row(transform(V(p) + x*u + y*v + z*w)
                      for x, y in rect(a-d, b-d, max(0, cut-d*.55)))
             for z, d in levels]
    part.solid(rings, mat)


def basis(axis):
    w = V(axis).normalized()
    u = (Z if abs(w.z) < .92 else Y).cross(w).normalized()
    return u, w.cross(u), w


def wheel(p, axis, profile, n, mat, cap=None):
    u, v, w = basis(axis)
    rings = [part.row(V(p) + h*w + r*(u*cos(i*TAU/n) + v*sin(i*TAU/n))
                      for i in range(n)) for h, r in profile]
    part.solid(rings, mat, (pick(mat, 0), cap or pick(mat, len(rings)-2)))


def rod(a, b, r, mat, n=6):
    d = V(b) - V(a)
    wheel(a, d, [(0, r), (d.length, r)], n, mat)


def beam(a, b, width, depth, mat, ref=Y):
    d = V(b) - V(a)
    w = d.normalized()
    u = ref.cross(w).normalized()
    block((V(a)+V(b))/2, (width, depth, d.length), mat, axes=(u, w.cross(u), w))


def sample(points, count):
    # Arc length resampling keeps corrugations evenly spaced around elbows.
    path = list(map(V, points))
    extended = [path[0]] + path + [path[-1]]
    fine = [path[0]]
    lengths = [0.]
    for a, b, c, d in zip(extended, extended[1:], extended[2:], extended[3:]):
        for j in range(1, 17):
            t = j/16
            x = b + .5*t*((c-a) + t*((2*a-5*b+4*c-d) + t*(3*(b-c)+d-a)))
            lengths.append(lengths[-1]+(x-fine[-1]).length)
            fine.append(x)
    k = 1
    out = []
    for i in range(count):
        s = lengths[-1]*(i/(count-1))
        while lengths[k] < s:
            k += 1
        out.append(fine[k-1].lerp(fine[k], (s-lengths[k-1])/(lengths[k]-lengths[k-1])))
    return out


def pipe(points, n, r, mat, mouth=False):
    rings = []
    for i, p in enumerate(points):
        t = (points[min(i+1, len(points)-1)]-points[max(0, i-1)]).normalized()
        u = basis(t)[0] if i == 0 else (u-t*u.dot(t)).normalized()
        v = t.cross(u)
        rays = [cos(j*TAU/n)*u + sin(j*TAU/n)*v for j in range(n)]
        rings.append(part.row(p+pick(r, i)*ray for ray in rays))
    if mouth:
        rings.append(part.row(p+.013*ray for ray in rays))
        rings.append(part.row(p-.024*t+.013*ray for ray in rays))
    part.solid(rings, mat, (pick(mat, 0), "hole" if mouth else pick(mat, len(rings)-2)))


# INTACT MACHINE -------------------------------------------------------------
part = Part("body", 5500)
front = (X, Z, Y)
xs = [-.303, -.267, -.222, -.187, -.14, -.084, -.042, 0,
      .042, .084, .14, .187, .222, .267, .303]
ys = [-.278, -.228, -.197, -.155, -.099, -.046, 0,
      .061, .102, .144, .197, .231, .278]
zs = [.028, .036, .115, .15, .192, .238, .32, .422, .513,
      .59, .653, .695, .742, .79, .832, .858, .866]


def impact(p):
    x, y, z = p
    # An impact rolled the front right corner down and back. A raised lip
    # survives on the lower side of the crease.
    g = exp(-((x+.307)/.091)**2-((y-.284)/.116)**2)
    fold = g*(.94*exp(-((z-.863)/.058)**2)-.16*exp(-((z-.789)/.022)**2))
    return V((x+.046*fold, y-.063*fold, z-.031*fold))


def skin(x, y, k, side):
    z = zs[k]
    inset = .007 if k in (0, len(zs)-1) else 0
    x -= math.copysign(inset, x) if abs(x) > .3 else 0
    y -= math.copysign(inset, y) if abs(y) > .27 else 0
    if side:
        strength = min(1, max(0, (z-.077)/.073), max(0, (.79-z)/.095))
        # Shallow vertical pressings and a much deeper off-axis buckle.
        press = .009 if .05 < abs(y) < .2 else 0
        q = z-.463-.47*y
        dent = exp(-((y-.054)/.147)**2)
        crush = dent*(.061*exp(-(q/.098)**2)-.008*exp(-((q-.141)/.051)**2))
        x -= side*strength*(press + crush*(1 if side < 0 else .24))
    if y < -.285 and abs(x) <= .222 and 2 <= k <= 12:
        y += .014
    return impact((x, y, z))


# Shared perimeter rings. The door replaces a rectangular hole in the front.
walls = []
for k in range(len(zs)):
    outline = [(x, .291, 0) for x in xs]
    outline += [(.315, y, 1) for y in reversed(ys)]
    outline += [(x, -.291, 0) for x in reversed(xs)]
    outline += [(-.315, y, -1) for y in ys]
    walls.append([part.point(skin(x, y, k, s)) if not (3 < k < 11 and 1 < i < 13)
                  else None for i, (x, y, s) in enumerate(outline)])
for k, (a, b) in enumerate(zip(walls, walls[1:])):
    for i, j in cycle(len(a)):
        if 3 <= k < 11 and 1 <= i < 13:
            continue
        part.face((a[i], a[j], b[j], b[i]), "enamel")
part.fan(walls[0], (0, 0, .028), "enamel")
part.fan(walls[-1], (0, 0, .866), "enamel")

ring = (walls[3][1:13] + [walls[k][13] for k in range(3, 11)] +
        walls[11][13:1:-1] + [walls[k][1] for k in range(11, 3, -1)])
# The bezel grows 5 mm on either side of its old face, clear of the strap.
port = [(.255, .292, "enamel"), (.255, .314, "seal"), (.246, .336, "door_ring"),
        (.206, .342, "door_ring"), (.196, .337, "door_ring"), (.187, .322, "rubber"),
        (.176, .328, "rubber"), (.153, .351, "glass"), (.102, .369, "glass"),
        (.049, .377, "glass")]
for r, y, mat in port:
    new = part.row((r*cos((i-16)*TAU/40), y, .422+r*sin((i-16)*TAU/40)) for i in range(40))
    part.join(ring, new, mat)
    ring = new
part.fan(ring, (0, .380, .422), "glass")

# The lid has extra stations along the battered corner.
lid = []
for z, d in [(.862, .005), (.867, 0), (.886, 0), (.893, .007)]:
    a, b = .320-d, .300-d
    plan = [(-a+.013, -b), (a-.013, -b), (a, -b+.013), (a, b-.013),
            (a-.013, b), (-.165, b), (-.216, b), (-.272, b),
            (-a+.013, b), (-a, b-.013), (-a, .218), (-a, .129), (-a, -b+.013)]
    lid.append(part.row(impact((x, y, z)) for x, y in plan))
part.solid(lid, lambda i: "seal" if i == 0 else "enamel", ("zinc", "enamel"))

# Shadow lines, fascia, open soap drawer and the lip of its empty well.
block((.012, .294, .785), (.49, .139, .014), "steel", .009, axes=front, transform=impact)
block((.147, .302, .786), (.184, .111, .010), "rubber", axes=front)


def askew(p):
    x, y, z = p - V((.147, .304, .785))
    return V((x+.147+.059*y, .304+y-.059*x+.106*z, .785+z-.106*y))


for x in (.073, .151, .221):
    block((x, .331, .781), (.007, .062, .069), "enamel", transform=askew)
block((.147, .331, .748), (.152, .062, .008), "zinc", transform=askew)
block((.147, .362, .786), (.182, .106, .018), "enamel", .008, axes=front, transform=askew)
block((.147, .374, .768), (.117, .017, .009), "seal", axes=front, transform=askew)
block((.147, .375, .781), (.123, .010, .011), "steel", axes=front, transform=askew)

wheel((-.004, 0, .787), Y, [(.298, .054), (.308, .054), (.312, .046),
      (.341, .044), (.346, .038)], 16, lambda i: ["rubber", "zinc", "steel", "enamel"][i], "enamel")
beam((.001, .347, .803), (.010, .347, .821), .006, .007, "seal")
block((-.144, .304, .797), (.151, .057, .012), "glass", .006, axes=front, transform=impact)
for x in (-.188, -.149, -.11):
    block((x, .306, .745), (.026, .012, .014), "seal", axes=front)

# Door trunnion and a broad pressed handle.
block((.234, .31, .423), (.041, .117, .034), "zinc", .009, axes=front)
rod((.236, .327, .381), (.236, .327, .465), .015, "rust", 8)
block((-.222, .337, .427), (.041, .112, .036), "steel", .012, axes=front)
block((-.207, .352, .427), (.012, .075, .013), "seal", axes=front)
for x in (-.25, .25):
    for y in (-.231, .231):
        rod((x, y, 0), (x, y, .034), .039, "rubber")
block((0, .293, .077), (.601, .082, .012), "enamel", .007, axes=front)
wheel((-.206, 0, .102), Y, [(.288, .058), (.305, .058), (.31, .052)], 14,
      lambda i: ("seal", "steel")[i], "enamel")
block((-.206, .311, .143), (.032, .008, .008), "seal")
for x in (-.203, .203):
    for z in (.158, .708):
        rod((x, -.275, z), (x, -.284, z), .011, "rust" if z < .2 else "steel")
for k in range(6):
    block((.052, -.28, .49+k*.023), (.21, .012, .011), "seal")

# Continuous webbing loop on the viewer's left, including the turn under the base.
route = [(.282, .018), (.3, .025), (.305, .044), (.305, .839),
         (.306, .884), (.299, .895), (.284, .9), (-.285, .9),
         (-.3, .894), (-.305, .88), (-.298, .83), (-.298, .042),
         (-.29, .024), (-.273, .018)]
web = []
for i, (y, z) in enumerate(route):
    prev, nex = route[i-1], route[(i+1) % len(route)]
    t = V((0, nex[0]-prev[0], nex[1]-prev[1])).normalized()
    web.append(part.row(V((.282+x, y, z)) + d*X.cross(t)
                         for x, d in rect(.025, .003, 0)))
for i, j in cycle(len(web)):
    part.join(web[i], web[j], "strap")
for x in (.252, .312):
    block((x, .096, .912), (.009, .098, .024), "zinc")
for y in (.053, .139):
    block((.282, y, .912), (.056, .011, .019), "steel")
rod((.25, .093, .917), (.314, .093, .917), .012, "seal")
beam((.282, .092, .922), (.282, .156, .935), .008, .042, "zinc", X)

# A thin wind-scoured lip just over the rear edge, to the left as seen
# from the front. The outer skirt tucks into the lid below the feather edge.
snow = []
for scale, height in ((1, .889), (.976, .8945), (.68, .914)):
    pts = []
    for i in range(40):
        a = TAU*i/40
        s = scale*(1+.055*sin(3*a)+.034*cos(5*a+.3)+.018*sin(7*a))
        x = .074+.163*s*cos(a)
        y = -.107+.204*s*sin(a)+.11*(x-.074)
        pts.append((x, y, height+.0009*sin(3*a+.7)))
    snow.append(part.row(pts))
part.face(snow[0][::-1], "snow")
part.join(snow[0], snow[1], "snow")
part.join(snow[1], snow[2], "snow")
part.fan(snow[2], (.083, -.124, .923), "snow")

# The drain has been hooked over the back of the lid. Its last bend rests on
# the tarp. Coarse ribs are real changes in the radius, including in silhouette.
rod((-.163, -.273, .577), (-.163, -.309, .577), .034, "seal", 8)
drain = sample([(-.163, -.301, .577), (-.164, -.361, .633),
                (-.167, -.366, .818), (-.169, -.327, .907),
                (-.193, -.247, .921), (-.286, -.17, .917),
                (-.355, -.127, .879), (-.388, -.092, .685),
                (-.376, .017, .375), (-.426, .168, .126),
                (-.502, .309, .055), (-.646, .411, .052),
                (-.788, .365, .053), (-.827, .231, .068)], 76)
rod((.145, -.276, .334), (.145, -.316, .334), .023, "seal", 8)
lead = sample([(.145, -.31, .334), (.185, -.402, .269), (.282, -.509, .066),
               (.446, -.541, .038), (.581, -.395, .034), (.553, -.134, .045),
               (.594, .121, .042), (.797, .204, .038), (.947, .074, .047),
               (.895, -.058, .046)], 30)
# Finish these sweeps once the folds under them have been triangulated.
cabinet = part


# GROUND ---------------------------------------------------------------------
part = Part("tarp", 2500)


# Long, soft lobes. Distances along each ray are measured in metres from
# the perimeter, so the fall-away has the same width on both axes.
def bank_radius(a):
    r = (abs(sin(a)/1.69)**2.65 + abs(cos(a)/1.44)**2.65)**(-1/2.65)
    return r*(1+.060*sin(3*a+.5)+.044*cos(5*a-.58)+.029*sin(2*a-.8))


# Add two shoulder samples around each boot print and either drag groove.
# The tracks run out through the +Y edge, at the spacing of the front feet.
angles = []
prints = []
for i in range(46):
    a = TAU*i/46
    if i in (1, 45):
        a = .188 if i == 1 else TAU-.214
        angles.extend((a-.053, a, a+.053))
    elif i in (2, 44):
        angles.append(.32 if i == 2 else TAU-.32)
    elif i in (10, 22, 34):
        angles.extend((a-.061, a, a+.061))
        prints.append((a, bank_radius(a)-(.265 if i != 22 else .175)))
    else:
        angles.append(a)


def ground(a, inset):
    r = bank_radius(a)-inset
    x, y = r*sin(a), r*cos(a)
    # Sample the shoulder once per direction for a straight fall to -10 cm.
    # Keep the earth below even the troughs wherever the cloth can reach.
    shoulder = bank_radius(a)-.35
    sx, sy = shoulder*sin(a), shoulder*cos(a)
    clearance = max(abs(sx)-1.38, abs(sy)-1.13)
    crown = .013 + .007*field(2.3*sx, 2.3*sy, .77)
    crown = min(.020, crown, -.005+.22*max(0, clearance))
    crown -= .049*min(1, max(0, (inset-.35)/.29))
    relief = 0
    for heading, reach in prints:
        along = r*cos(a-heading)-reach
        across = r*sin(a-heading)
        relief += .026*exp(-(along/.126)**2-(across/.058)**2)
    if y > .75:
        relief += .020*exp(-((abs(x)-.25)/.050)**2)
    blend = min(1, inset/.35)
    z = -.10*(1-blend) + crown*blend - relief*min(1, inset/.12)
    return x, y, z


insets = (.64, .445, .35, .265, .175, .086, 0)
bank = [part.row(ground(a, inset) for a in angles) for inset in insets]
part.fan(bank[0], (0, 0, -.045), "earth")
for j, (inner, outer) in enumerate(zip(bank, bank[1:])):
    depth = .5*(insets[j]+insets[j+1])
    for i, k in cycle(len(angles)):
        f = (inner[i], inner[k], outer[k], outer[i])
        x, y, _ = sum((V(part.verts[h]) for h in f), V((0, 0, 0)))/4
        band = depth + .16*field(2.1*x, 2.1*y, .35) + .045*sin(5*x-3*y)
        col = "earth" if band > .31 else ("grit" if band > .155 else "slush")
        part.face(f, "slush" if j == len(bank)-2 else col)
under = part.row((part.verts[i][0], part.verts[i][1], -.12) for i in bank[-1])
part.join(bank[-1], under, "slush")
part.fan(under, (0, 0, -.12), "earth")

# Crumpled coated fabric. The four feet pin the middle flat. Outside their
# footprint, diverging ridges ride on much longer waves and low, slack folds.
nx, ny = 26, 22


def cloth(u, v):
    a, b = abs(u), abs(v)
    corner = max(0, a+b-1.78)
    x = 1.292*u - math.copysign(.47*corner, u)
    y = 1.036*v - math.copysign(.44*corner, v)
    x += .064*a*a*sin(7*v+u)+.038*field(4*u, 6*v, .53)
    y += .067*b*b*sin(9*u-2*v)+.043*field(5*u, 4*v, .8)
    dx, dy = abs(x)-.25, abs(y)-.231
    d = math.hypot(dx, dy)
    spread = min(1, max(0, (max(dx, dy)-.045)*6.5))
    angle = math.atan2(dy, dx)
    crease = (.5+.5*sin(6*angle + 2*d + .8*sin(4*d)))**4
    ripple = (.5+.5*cos(13*x+4*y+1.5*sin(4*y)))**3
    z = .009 + .061*crease + .025*ripple + .015*field(3*x, 4*y, .1)
    z += .006*sin(8*y-3*x)
    return V((x, y, .001 + spread*min(.069, max(.006, z))))


grid = []
for j in range(ny+1):
    line = []
    for i in range(nx+1):
        u = (i+(rng.uniform(-.18, .18) if 0 < i < nx else 0))*2/nx-1
        v = (j+(rng.uniform(-.18, .18) if 0 < j < ny else 0))*2/ny-1
        line.append(part.point(cloth(u, v)))
    grid.append(line)
cloth_start = len(part.faces)
for j in range(ny):
    for i in range(nx):
        a, b = grid[j], grid[j+1]
        f = (a[i], a[i+1], b[i+1], b[i])
        part.face(f, "tarp")
edge = (grid[0][:-1] + [grid[j][-1] for j in range(ny)] +
        grid[-1][:0:-1] + [grid[j][0] for j in range(ny, 0, -1)])
skirt = part.row((part.verts[h][0]*.993, part.verts[h][1]*.993, -.12) for h in edge)
part.join(edge, skirt, "tarp_dark")
part.fan(skirt, (0, 0, -.078), "tarp_dark")

# Turned-back corners. Each flap has a rolling leading edge and a drooping tip.
for sx, sy, reach in [(1, 1, .28), (-1, -1, .214), (-1, 1, .32), (1, -1, .18)]:
    fold = []
    p = cloth(.99*sx, .99*sy)
    for t, w, h in ((0, .087, .006), (.24, .127, .066),
                    (.64, .076, .059), (1, .013, .039)):
        c = p-V((sx*t*reach, sy*t*reach*.81, 0))
        c.z = h
        fold.append(part.row(c+V((sx*a, -sy*a, z+.095*a))
                             for a, z in [(-w, -.009), (w, -.009), (w, .003),
                                          (.08*w, .018), (-w, .003)]))
    part.solid(fold, "tarp_dark")
tarp = part.finish()


def fabric_height(p):
    # Only the cloth grid is relevant. Ignore the skirt and the slush below it.
    for tri in tarp.data.loop_triangles:
        if not cloth_start <= tri.polygon_index < cloth_start+nx*ny:
            continue
        a, b, c = (tarp.data.vertices[i].co for i in tri.vertices)
        if not min(a.x, b.x, c.x) <= p.x <= max(a.x, b.x, c.x):
            continue
        if not min(a.y, b.y, c.y) <= p.y <= max(a.y, b.y, c.y):
            continue
        u, v, d = b-a, c-a, p-a
        den = u.x*v.y-u.y*v.x
        if abs(den) < 1e-9:
            continue
        s, t = (d.x*v.y-d.y*v.x)/den, (u.x*d.y-u.y*d.x)/den
        if min(s, t, 1-s-t) >= -1e-5:
            return a.z+u.z*s+v.z*t
    return .018


part = cabinet
for line, clearance in ((lead, .006), (drain, .019)):
    for p in line:
        if p.z < .105:
            blend = min(1, (.105-p.z)/.04)
            p.z += blend*(fabric_height(p)+clearance-p.z)
lead[-1].z = fabric_height(lead[-1])+.016
drain[-1].z += .009
pipe(drain, 7, lambda i: .022 if i > 72 else (.0205 if i % 2 else .0155),
     lambda i: "rubber" if i >= 76 else ("zinc" if i >= 72 else "hose"), True)
pipe(lead, 6, .0065, "rubber")
tip = lead[-1]
forward = (tip-lead[-2]).normalized()
forward.z = 0
forward.normalize()
across = Z.cross(forward)
block(tip+.026*forward, (.043, .035, .06), "seal", .008,
      axes=(across, forward.cross(across), forward))
for offset in (-.01, .01):
    root = tip+.053*forward+offset*across
    rod(root, root+.022*forward, .0035, "zinc", 5)
body = part.finish()


# WRECK ----------------------------------------------------------------------
part = Part("wreck", 4500)


def lean(p):
    x, y, z = p
    # Racked cabinet, still seated on its four mounts.
    return V((x-.257*z, y-.04*z, z+.103*x*min(1, z/.43)))


part.warp = lean


def sheet(nu, nv, shape):
    # Both skins share the same fracture line. Shape returns a mid-surface
    # and a thickness vector, so the torn edges get real return faces.
    surfaces = [[], []]
    for j in range(nv+1):
        rows = [[], []]
        for i in range(nu+1):
            p, delta = shape(i, j, i/nu, j/nv)
            for k in range(2):
                rows[k].append(part.point(p+(k-.5)*delta))
        for grid, row in zip(surfaces, rows):
            grid.append(row)
    edges = []
    for grid in surfaces:
        for j in range(nv):
            for i in range(nu):
                a, b = grid[j], grid[j+1]
                part.face((a[i], a[i+1], b[i+1], b[i]), "enamel_burnt")
        edges.append(grid[0][:-1]+[row[-1] for row in grid[:-1]]+
                     grid[-1][:0:-1]+[row[0] for row in grid[:0:-1]])
    part.join(*edges, "enamel_burnt")


block((0, 0, .052), (.624, .574, .057), "steel_burnt", .024, .008)
for sx in (-1, 1):
    for sy in (-1, 1):
        rod((sx*.248, sy*.229, 0), (sx*.248, sy*.229, .03), .04, "soot")
block((.002, .282, .094), (.607, .111, .04), "enamel_burnt", .013, axes=front)
wheel((-.206, 0, .103), Y, [(.294, .055), (.309, .055), (.316, .047)], 11,
      lambda i: ["soot", "steel_burnt"][i], "enamel_burnt")

for sign in (-1, 1):
    # Unequal lengths of metal were lost on the two sides of the blast.
    heights = ([.79, .757, .81, .583, .702, .46, .62, .398, .53, .325]
               if sign < 0 else [.813, .788, .724, .843, .61, .779, .67, .792, .64, .73])
    teeth = ([.29, .292, .264, .35, .202, .251, .12, .309, .191, .282, .19]
             if sign < 0 else [.29, .285, .278, .317, .274, .3, .333, .263, .304, .223, .342])

    def flank(i, j, u, v):
        y = -.279+.569*u+(teeth[j]-.29)*u**5
        z = .05+(.743+.021*cos(i*2.3))*v+(heights[i]-.793-.021*cos(i*2.3))*v**3
        if sign < 0:
            z = .05+v*(heights[i]-.05)+.031*sin(i*3.7)*sin(v*pi)
        belly = sin(u*pi*.83)*sin(v*pi*.87)
        x = .306+belly*(.118 if sign > 0 else .169)
        x += (.024*sin(i*2.5+j*.56)+.013*cos(2*j-i))*min(1, v*3)*u
        x += (.046*sin(i*4.2)*v**7+.042*sin(j*2.77)*u**6)
        return V((sign*x, y, z)), sign*X*.008

    sheet(9, 10, flank)

    # Rolled tongues of the front skin, rooted at surviving points along
    # the break. Each bends in its own plane and ends in a slanted tear.
    curls = ([(5, 6, .107, 143, -.38), (9, 7, .144, 165, 1.45)]
             if sign < 0 else [(8, 7, .129, 154, .63)])
    for row, steps, radius, sweep, rise in curls:
        root = flank(9, row, 1, row/10)[0] - .012*Y
        bend = (sign*X + rise*Z).normalized()
        width = Y.cross(bend)

        def tongue(i, j, u, v):
            a = radians(sweep)*v - .21*u*v**5
            mid = root + radius*(sin(a)*Y + (1-cos(a))*bend)
            normal = cos(a)*bend - sin(a)*Y
            p = mid + (u-.5)*(.047-.022*v+.005*sin(j*2.6))*width
            return p, .006*normal

        sheet(1, steps, tongue)


def rear(i, j, u, v):
    x = -.309+.618*u
    y = -.278-.106*sin(pi*u)*sin(pi*v)+.015*sin(i*2.2+v*5)*v
    z = .047+v*.741+v**6*(.049*sin(i*4.6)-.134*exp(-((i-6)/1.4)**2))
    return V((x, y, z)), .009*Y


sheet(10, 9, rear)


# Roughly a third of the lid is missing along a diagonal, notched tear.
# A crushed ridge changes direction halfway down the surviving sheet.
def blown_lid(i, j, u, v):
    reach = (.85, .70, .82, .52, .64, .42, .61, .84)[i]
    ridge = (-.033, .034, -.032, .013, .032, -.048, .020, -.016)[i]
    t = v*reach
    x = -.407+.636*u+.098*t+.012*sin(7*t+3*u)
    y = -.471+.571*t-.121*u
    z = .849-.154*t + ridge*(1-1.65*t) + .028*sin(5*u+8*t)
    z += (.0, .017, -.024, .029, -.018, .033)[j]*cos(4*u+.6)
    return V((x, y, z)), .018*Z


sheet(7, 5, blown_lid)
beam((-.31, -.265, .76), (-.345, -.372, .86), .027, .019, "rust")

# A crescent of the door surround is hanging on the hinge. The dark bead
# of the torn boot follows it, pulled out of round at the unsupported ends.
def torn_port():
    frames = []
    profile = [(.259, -.014), (.273, -.013), (.273, .001), (.249, .003),
               (.239, .027), (.207, .031), (.192, .018), (.19, -.008), (.214, -.017)]
    for i in range(24):
        t = i/23
        a = radians(-121+227*t)
        off = (.013*sin(5*a)+.026*exp(-((t-.18)/.09)**2))
        pts = []
        for j, (r, d) in enumerate(profile):
            r += off
            b = a + (.058*sin(4*j) if i in (0, 23) else 0)
            x = r*cos(b)
            z = .366+r*sin(b)+.18*x
            y = .486-.67*x+.058*sin(a*2.4)+d
            pts.append((.043+.851*x+.46*d, y, z))
        frames.append(part.row(pts))
    part.solid(frames, lambda i: lambda j: ("soot" if j in (5, 6, 7) else
                                           "enamel_burnt" if j in (1, 2, 3) else "steel_burnt"),
               ("steel_burnt", "steel_burnt"))


torn_port()
beam((.368, .286, .47), (.246, .368, .433), .071, .049, "steel_burnt")
rod((.261, .343, .378), (.26, .35, .497), .018, "rust", 8)

# Broken frame rails, diagonal shocks and a split upper ballast casting.
for s in (-1, 1):
    for a, b in [((.29, -.276, .07), (.318, -.252, .459)),
                 ((.318, -.252, .459), (.284, -.269, .771)),
                 ((.296, .264, .086), (.373, .157, .285)),
                 ((.373, .157, .285), (.411, .086, .434))]:
        beam((s*a[0], *a[1:]), (s*b[0], *b[1:]), .024, .026, "steel_burnt")
    rod((s*.258, .182, .068), (s*.191, .098, .262), .021, "steel_burnt")
    rod((s*.191, .098, .251), (s*.146, .051, .381), .011, "rust")


def ballast(start, end, steps, shift):
    rings = []
    for i in range(steps+1):
        a = radians(start+(end-start)*i/steps)
        pts = []
        for j, (r, y) in enumerate([(.213, -.059), (.284, -.059), (.303, -.043), (.303, .04),
                                    (.287, .058), (.221, .058), (.207, .044), (.207, -.041)]):
            b = a + (.034*sin(7.1*j) if i in (0, steps) else 0)
            pts.append(V((r*cos(b), y+.047*sin(2*b), .405+r*sin(b)))+V(shift))
        rings.append(part.row(pts))
    part.solid(rings, "concrete", ("steel_burnt", "concrete"))
    for t in (.215, .785):
        a = radians(start+t*(end-start))
        p = V((.257*cos(a), .047*sin(2*a)+.053, .405+.257*sin(a)))+V(shift)
        rod(p, p+Y*.019, .018, "steel_burnt")


ballast(35, 128, 12, (.012, -.036, .03))
ballast(138, 172, 4, (-.025, .004, -.022))
beam((.272, -.226, .705), (.168, .002, .619), .032, .027, "rust")
beam((-.3, -.229, .699), (-.152, -.06, .639), .035, .026, "steel_burnt")

# Electric motor, oxidised windings, cooling fins and a stepped shaft.
motor = V((-.054, 0, .188))
wheel(motor, Y, [(-.139, .082), (-.114, .101), (-.077, .101), (-.066, .086),
                 (.058, .086), (.069, .104), (.116, .104), (.136, .079)], 16,
      lambda i: "rust" if i == 3 else ("soot" if i in (0, 5) else "steel_burnt"), "steel_burnt")
for i in range(10):
    a = TAU*i/10
    radial = X*cos(a)+Z*sin(a)
    block(motor+.094*radial, (.014, .168, .018), "steel_burnt",
          axes=(Y.cross(radial), Y, radial))
wheel(motor, Y, [(.13, .036), (.173, .036), (.183, .023)], 10, "rust", "soot")
for x in (-.126, .018):
    block((x, 0, .096), (.045, .193, .046), "soot")

# The driven pulley stayed with the rear bearing.
hub = V((.018, -.218, .423))
wheel(hub, Y, [(-.174, .099), (-.085, .095), (-.022, .041), (.024, .039)], 16,
      "steel_burnt", "rust")
for i in range(5):
    a = TAU*i/5+.3
    beam(hub, hub+.161*(cos(a)*X+sin(a)*Z), .024, .017, "steel_burnt")
pulley = []
for i in range(22):
    a = TAU*i/22
    ray = X*cos(a)+Z*sin(a)
    pulley.append(part.row(hub+r*ray+y*Y for r, y in
                           [(.15, -.013), (.167, -.013), (.167, .013), (.15, .013)]))
for i, j in cycle(len(pulley)):
    part.join(pulley[i], pulley[j], "steel_burnt" if i < 16 else "soot")

# Slack electrical loom, cut sump hose and a loop of the drive belt.
pipe(sample([(.28, -.23, .69), (.237, -.068, .54), (.28, .118, .42),
             (.174, .21, .239), (.097, .167, .295)], 17), 6, .009, "rust")
pipe(sample([(-.31, -.193, .511), (-.26, -.13, .32), (-.23, .061, .151),
             (-.279, .264, .186)], 15), 6, lambda i: .029 if i % 2 else .024, "soot", True)
pipe(sample([(.044, -.222, .581), (-.125, -.171, .463), (-.197, -.06, .139),
             (-.182, .144, .095), (-.069, .164, .16)], 19), 6, .011, "soot")

# Remnants of the fascia with the same dial, wrenched off square.
def cant(p):
    x, y, z = p
    return V((x+.22*(z-.683), y+.24*(.29-x), z+.30*(x-.21)))


part.warp = lambda p: lean(cant(p))
block((.185, .273, .674), (.313, .121, .038), "enamel_burnt", .012, axes=front)
wheel((.093, .29, .68), Y, [(0, .05), (.024, .05), (.038, .039)], 12, "soot", "steel_burnt")
block((.226, .296, .67), (.114, .067, .021), "soot", .009, axes=front)
part.warp = lean
wreck = part.finish()


# LOOSE DRUM -----------------------------------------------------------------
part = Part("drum", 1800)
N = 24


def radial(a):
    return cos(a)*Y+sin(a)*Z


def dish(a):
    # A flattened sector, plus a much narrower crease on its shoulder.
    return -.034*exp(13*(cos(a-2.26)-1))-.012*exp(47*(cos(a-1.88)-1))


def drum_point(i, x, r):
    a = i*TAU/N
    offset = dish(a)*min(1, r/.18)
    if x > .105:
        offset += .007*sin(3*a+.6)
        x -= min(.017, (x-.103)*.45)*exp(15*(cos(a-2.36)-1))
    return x*X+(r+offset)*radial(a)


section = [(-.139, .204), (-.132, .232), (.103, .232),
           (.128, .24), (.134, .229), (.15, .237),
           (.16, .227), (.16, .198), (.141, .194), (.103, .222), (-.127, .222)]
rings = [part.row(drum_point(i, x, r) for i in range(N)) for x, r in section]
part.solid(rings, "drum_steel")

# The recessed back leaves room for a cast spider within the 32 cm barrel.
# Broad roots taper to a web and flare at the three mounting pads.
for k in range(3):
    spoke = radial(.95+k*TAU/3)
    across = X.cross(spoke)
    arm = []
    for r, half, h in ((.026, .033, .015), (.147, .014, .008), (.194, .023, .011)):
        arm.append(part.row(r*spoke + y*across + x*X for y, x in
                            [(-half, -.136), (half, -.136),
                             (half-.007, -.139-h), (.007-half, -.139-h)]))
    part.solid(arm, "drum_steel")
wheel((0, 0, 0), -X, [(.135, .046), (.154, .046), (.160, .035)], 8, "drum_steel")

# Each hexagon is seated on an actual flat facet of the dented barrel.
# Leave a gap every fourth bay, staggering those gaps between rows.
for row, x in enumerate((-.088, -.017, .054)):
    for i in range(N):
        if (i+row) % 4 == 0:
            continue
        a = drum_point(i, x, .232)
        b = drum_point(i+1, x, .232)
        along = (b-a).normalized()
        normal = along.cross(X).normalized()
        p = a.lerp(b, .35 if row == 1 else .59)
        rod(p-.002*normal, p+.004*normal, .010, "hole", 6)

for k in range(3):
    a = TAU*(k/3+1/48)
    n = radial(a)
    v = X.cross(n)
    # Raised, sloping laundry lifters with clipped ends.
    bars = []
    for h, length, width in ((.225, .207, .054), (.181, .174, .031)):
        bars.append(part.row((x-.012)*X+(h+dish(a))*n+y*v for x, y in rect(length/2, width/2, .009)))
    part.solid(bars, "drum_steel")
drum = part.finish()

bpy.context.view_layer.update()
objects = (body, tarp, wreck, drum)
assert len(bpy.data.objects) == 4
assert max(v.co.z for v in wreck.data.vertices) <= .95
result = bpy.ops.export_scene.gltf(
    filepath=path, export_format='GLB', export_yup=True, export_apply=True,
    export_animations=False, export_skins=False, export_morph=False,
    export_texcoords=False, export_tangents=False)
if 'FINISHED' not in result:
    raise RuntimeError("GLB export did not finish")
for ob in objects:
    corners = list(zip(*ob.bound_box))
    lo = tuple(round(min(axis), 4) for axis in corners)
    hi = tuple(round(max(axis), 4) for axis in corners)
    print(ob.name, len(ob.data.loop_triangles), "triangles, bbox (m)", lo, hi)
