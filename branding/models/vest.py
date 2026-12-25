"""Winter load carrier. Run with Blender 4.2, optionally followed by -- output.glb.

SPDX-License-Identifier: GPL-3.0-or-later
"""
import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector, noise

# Pattern dimensions are in mm. Build and check the whole object in that space
# before converting the vertex coordinates to metres.
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
output = os.path.abspath(args[0] if args else os.path.join(os.path.dirname(__file__), "vest.glb"))
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
for block in (bpy.data.meshes, bpy.data.materials):
    for item in list(block):
        if item.users == 0:
            block.remove(item)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0
noise.seed_set(645)
bm = bmesh.new()
mesh = bpy.data.meshes.new("vest")
obj = bpy.data.objects.new("vest", mesh)
scene.collection.objects.link(obj)


def dye(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1.0)
    shader.inputs["Roughness"].default_value = 0.9
    shader.inputs["Metallic"].default_value = 0.0
    mesh.materials.append(mat)
    return len(mesh.materials) - 1


olive = dye("vest", (0.127, 0.139, 0.082))
web = dye("vest_dark", (0.065, 0.076, 0.049))
canvas = dye("pouch", (0.166, 0.158, 0.096))
black = dye("plastic", (0.019, 0.023, 0.021))
mag = dye("magazine", (0.042, 0.048, 0.041))
orange = dye("tourniquet", (0.335, 0.086, 0.032))
steel = dye("metal", (0.185, 0.203, 0.182))
binding = dye("faded_tape", (0.212, 0.203, 0.134))
leather = dye("mud", (0.088, 0.068, 0.046))

sin, cos, pi = math.sin, math.cos, math.pi
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def wrinkle(p, amount):
    v = Vector(p)
    return v + amount * noise.noise_vector(v * 0.039, noise_basis='PERLIN_NEW')


def face(points, material):
    bm.faces.new(points).material_index = material


def loft(rings, material, ends=None, loop=False):
    """Share station vertices. Only the two terminal sections get caps."""
    rows = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(rows[0])
    for i in range(len(rows) if loop else len(rows) - 1):
        a, b = rows[i], rows[(i + 1) % len(rows)]
        assert len(a) == len(b) == n
        for j in range(n):
            k = (j + 1) % n
            m = material(i, j) if callable(material) else material
            face([a[j], a[k], b[k], b[j]], m)
    if not loop:
        m0, m1 = ends if ends is not None else (material, material)
        face(rows[0][::-1], m0)
        face(rows[-1], m1)


def rect(c, u, v):
    c = Vector(c)
    return [c-u-v, c+u-v, c+u+v, c-u+v]


def clip(w, h, r):
    # Octagonal section with broad flats and one cut on each corner.
    return [(-w+r, -h), (w-r, -h), (w, -h+r), (w, h-r),
            (w-r, h), (-w+r, h), (-w, h-r), (-w, -h+r)]


def block(c, u, v, d, m):
    c = Vector(c)
    loft([rect(c-d, u, v), rect(c+d, u, v)], m)


def tube(path, radii, n, material, axis=X, closed=False):
    """Parallel transport the profile along a cord or around a planar eye."""
    pts = [Vector(p) for p in path]
    rings = []
    u = axis.copy()
    for i, c in enumerate(pts):
        a = pts[i-1] if i or closed else c
        b = pts[(i+1) % len(pts)] if closed or i+1 < len(pts) else c
        t = ((c-a).normalized() + (b-c).normalized()).normalized()
        u = (u - t * u.dot(t)).normalized()
        v = t.cross(u)
        r = radii[i] if isinstance(radii, (tuple, list)) else radii
        rings.append([c + r * (cos(q)*u + sin(q)*v)
                      for q in [(j+0.5)*2*pi/n for j in range(n)]])
    loft(rings, material, loop=closed)


# The bag backs follow the jacket. The face swells at the sternum, then
# rolls under at both welts. The last two courses form the clipped shoulders.
def carrier(side):
    sections = [
        # height, half width, lining depth, face depth
        (30, 146, 131, 151), (38, 154, 130, 158), (185, 157, 137, 160),
        (244, 155, 137, 159), (267, 144, 134, 157),
        (337, 94, 116, 143), (345, 87, 115, 137)]
    rings = []
    for z, w, a, d in sections:
        if side < 0:
            a += 6 if z < 250 else 14
            d += 5 if z < 250 else 13
        profile = [(-w+5, a), (w-5, a), (w, a+5), (w, d-9),
                   (w-6, d-4), (0, d), (6-w, d-4), (-w, d-9), (-w, a+5)]
        rings.append([wrinkle((x, side*y, z), 1.65) for x, y in profile])
    loft(rings, lambda i, j: web if i in (0, 5) or j in (2, 7) else olive,
         (web, web))


carrier(1)
carrier(-1)
# PALS rows. Pinch the two exposed rows against the bag at the bar tacks.
for z, w, y in [(55, 146, 161), (99, 146, 162), (143, 146, 162),
                (187, 146, 162), (233, 142, 161), (281, 119, 156), (319, 92, 148)]:
    stations = 6 if z > 260 else 2
    rings = []
    for j in range(stations+1):
        f = 2*j/stations - 1
        p = (w*f, y - 4*abs(f) + (3.6 if stations == 6 and j % 2 else 0),
             z - 2.2*(1-f*f) + 1.3*f*sin(z))
        rings.append(rect(p, Z*10.5 - Y*(2.25 if z > 260 else 0), Y*3.6))
    loft(rings, web)

# Two swept side wings. Inset the lining as the body narrows at the waist.
for s in (-1, 1):
    rings = []
    for x, y, nx, ny in [(138, 146, .22, .98), (165, 132, .58, .81),
                         (188, 100, .88, .47), (201, 52, .99, .15),
                         (204, -9, 1, 0), (196, -85, .94, -.35),
                         (169, -133, .59, -.81), (137, -151, .25, -.97)]:
        course = [(-19, 31), (-12, 42), (-4, 108), (0, 184),
                  (-5, 197), (-14, 195), (-18, 109), (-30, 32)]
        rings.append([wrinkle((s*(x+nx*r), y+ny*r, z), 2.8) for r, z in course])
    loft(rings, lambda i, j: web if j in (0, 3, 4) else olive, (olive, olive))

# A shallow grab loop folds down against the pack side.
loft([rect((x, y, z), Y*4, Z*11) for x, y, z in
      [(-67, -153, 304), (-53, -172, 312), (1, -178, 309),
       (51, -172, 314), (67, -153, 305)]], web)


def harness(s):
    # Local outward normals in the sagittal plane keep the pad thickness
    # constant as the tape goes over the shoulder and turns down the back.
    path = [(87, 139, 299, 1, .08, 22), (94, 132, 344, .90, .44, 24),
            (107, 98, 386, .68, .74, 25), (121, 56, 411, .31, .95, 25),
            (124, 0, 416, 0, 1, 22), (121, -61, 408, -.34, .94, 25),
            (108, -111, 379, -.68, .74, 25), (95, -142, 344, -.94, .34, 24),
            (87, -151, 298, -1, .12, 22)]
    rings = []
    for x, y, z, ny, nz, w in path:
        p = Vector((s*x, y, z))
        n = Y*ny + Z*nz
        rings.append([wrinkle(p + X*u + n*v, 1.2) for u, v in
                      [(-w, -8), (w, -8), (w, 3), (w-5, 9), (5-w, 9), (-w, 3)]])
    loft(rings, lambda i, j: olive if j == 3 else web, (web, web))

    # Moulded quick release, bevelled face, cinched waist and keeper.
    out = Y*.894 + Z*.447
    up = Z*.894 - Y*.447
    c = Vector((s*94, 143, 346))
    loft([[c + X*x + up*z + out*t for x, z in clip(w, h, r)]
          for t, w, h, r in [(-6, 23, 21, 5), (4, 23, 21, 5), (8, 20, 18, 4)]], black)
    block(c + out*10 - up*2, X*16, up*5, out*3, mag)
    block(c - up*29 - out*8, X*18, up*7, out*4, web)


harness(-1)
harness(1)

# Double cells are cut from the same pattern. Offset the gusset crease and
# vary the tension across the fronts, especially under the open centre lip.
def cell(s):
    def local(x, y, z):
        return Vector((87*s+x + .016*s*(z-65), y-3*abs(s)-.043*s*x, z))

    top = 100 if not s else 132 + 3*s
    rings = []
    for i, (z, w, d, drift) in enumerate([
            (3+2*s, 35, 20, 1), (11+2*s, 40, 28, 0),
            (49-7*s, 41, 29, -1), (top-11, 40, 30, 1), (top, 39, 29, 0)]):
        ring = []
        for j, (x, y) in enumerate(clip(w, d, 9)):
            # A ninth point draws a diagonal crease across the loaded bellows.
            if j == 5:
                ring.append(wrinkle(local(drift + (12 if i == 2 else -6),
                                          191+d+(1 if i != 2 else -3), z-4), 2.1))
            dz = (x*.16*(s or 1) if i == 2 else x*.035*s)
            ring.append(wrinkle(local(x+drift, 191+y, z+dz), 2.4))
        rings.append(ring)
    loft(rings, lambda i, j: web if i == 3 else (leather if i == 0 else canvas),
         (leather, black if not s else web))

    if not s:
        # The lid is doubled back behind the magazines.
        loft([rect(local(x, y, z), X*w, Y*3.5) for x, y, z, w in
              [(0, 165, 95, 37), (-2, 168, 148, 38),
               (-4, 164, 168, 34), (-5, 155, 173, 30)]], web)
        for y, z, tilt in [(186, 157, .066), (208, 148, -.054)]:
            # Two arched magazine crowns with chamfered ends and feed lips.
            rings = []
            for x, h, d in [(-34, -8, 6), (-29, -3, 9), (-9, 0, 9),
                            (16, -1, 9), (29, -5, 9), (33, -10, 6)]:
                high = z + h + x*tilt
                rings.append([local(x, y-d, 95), local(x, y+d, 95),
                              local(x, y+d, high-3), local(x, y-d, high)])
            loft(rings, lambda i, j: mag if j != 2 or i in (1, 3) else black,
                 (mag, mag))
        return

    drop = 71 + 10*s
    lid = []
    for i, (y, z, w, ny, nz) in enumerate([
            (166, top-7, 36, -1, 0), (175, top+10, 38, -.36, .93),
            (209, top+12, 39, .4, .92), (222, top-2, 39, 1, .18),
            (224, drop+10, 36, 1, 0), (223, drop, 28, 1, -.12)]):
        row = []
        for x, bulge in [(-w, -5), (0, -2), (w, -5), (w, 2), (0, 5), (-w, 2)]:
            bias = s * (x*.10 - (4 if i > 3 else 1))
            sag = -5 if not x and i >= 4 else 0
            p = local(x + i*s*.52, y+ny*bulge, z+nz*bulge+bias+sag)
            row.append(wrinkle(p, 1.6))
        lid.append(row)
    loft(lid, lambda i, j: web if i == 4 or j in (2, 5) else olive, (web, web))
    # Doubled pull with a subdued press stud.
    loft([rect(local(x, y, z), 10*X, 3*Y) for x, y, z in
          [(3*s, 226, drop+19), (s, 229, drop-4), (-4*s, 225, drop-26)]], web)
    tube([local(s, 230, drop+3), local(s, 235, drop+3)], 5.8, 5, black)


for side in (-1, 0, 1):
    cell(side)


# A squat map wallet. Roll the corners in towards the harness, bind its
# upper edge and leave the little zip pull hanging from one end.
def wallet():
    center = Vector((2, 163, 219))
    rings = []
    for d, w, h, r in [(-5, 55, 41, 9), (11, 58, 46, 10),
                       (25, 55, 43, 9), (30, 49, 37, 8)]:
        rings.append([wrinkle(center + Vector((x, d-z*.07, z+x*.045)), 2.6)
                      for x, z in clip(w, h, r)])
    loft(rings, lambda i, j: web if i == 1 else canvas, (olive, canvas))
    loft([rect((x, y, z), Z*6, Y*3.5) for x, y, z in
          [(-51, 187, 244), (-31, 194, 242), (5, 195, 241),
           (38, 194, 245), (54, 186, 247)]], web)
    block((39, 198, 230), 4.5*X + 1.5*Z, 3*Y, 4*X-14*Z, binding)


wallet()


def handset():
    # Side gussets grip the bottom two thirds of the set.
    rings = []
    for z, w, d, y in [(164, 27, 16, 181), (173, 35, 24, 183),
                       (239, 34, 24, 184), (252, 33, 23, 183)]:
        rings.append([wrinkle((-94+x, y+v-.06*x, z-.071*x), 2.0)
                      for x, v in clip(w, d, 8)])
    loft(rings, lambda i, j: olive if i == 1 else web, (web, black))
    loft([[(-94+x, 184+y-.06*x, z) for x, y in clip(w, d, r)]
          for z, w, d, r in [(245, 29, 18, 5), (291, 29, 18, 5), (295, 26, 15, 4)]], black)
    tube([(-84, 181, 293), (-84, 181, 309)], 8, 6, mag)
    tube([(-113, 183, 293), (-114, 183, 316), (-116, 182, 324),
          (-134, 167, 491), (-146, 151, 620)], [10, 9, 5, 3.8, 3.3], 6, black)
    # Lead comes off the inside of the set and curls back to the strap.
    cord = [(-70, 188, 286), (-63, 192, 306)]
    for i in range(31):
        a = 2*pi*i/6
        cord.append((-59 + 8*cos(a), 183 - .68*i + 7*sin(a),
                     316 + 1.68*i + 2.8*sin(a)))
    cord.extend([(-58, 149, 379), (-78, 127, 383), (-96, 106, 381)])
    tube(cord, 3.15, 3, black, axis=Y)


handset()


def first_aid():
    # Flattened coil of orange fabric, with two compression straps.
    loft([[(96+x+.10*(z-222), 178+y, z+.09*x) for x, y in clip(w, d, 7)]
          for z, w, d in [(172, 21, 13), (183, 26, 19),
                          (258, 25, 17), (266, 20, 12)]], orange)
    for z in (199, 241):
        loft([rect((x+.1*(z-222), y, z), Z*8+X*.8, X*nx+Y*ny)
              for x, y, nx, ny in [(69, 175, -3, 0), (75, 197, -2, 2.6),
                                    (96, 204, 0, 3), (117, 197, 2, 2.6),
                                    (123, 175, 3, 0)]], web)
    block((96, 200, 220), X*5, Y*4, Z*42+X*4, black)
    # Offset trauma shears. A single closed shank disappears under the wrap.
    block((104, 173, 260), X*8, Y*2.5, Z*21-X*4, steel)
    for x, z, w, h, k in [(84, 287, 13, 18, -.42), (115, 289, 15, 21, .36)]:
        eye = []
        for j in range(8):
            a = j*2*pi/8
            eye.append((x+w*cos(a)+h*k*sin(a), 173, z+h*sin(a)))
        tube(eye, 4.7, 4, black, axis=Y, closed=True)


first_aid()


# The hip pockets follow the curved front quarters of the cummerbund.
# The inner seam runs from the magazine cells back towards the side seam.
hip = [(132, 147), (164, 124), (184, 94), (197, 43), (206, 39),
       (212, 58), (211, 114), (194, 148), (168, 166), (142, 165)]


def pocket_row(s, z, width, length, dx, dy, slope, crease=0):
    row = []
    for i, (x, y) in enumerate(hip):
        a = 181 + (x-181)*width + dx
        b = 106 + (y-106)*length + dy
        if i == 6:
            a -= crease
            b += crease*.55
        h = z + (y-100)*slope - (crease if i in (6, 7) else 0)
        row.append(wrinkle((s*a, b, h), 2.3))
    return row


def medical():
    rings = [pocket_row(-1, *p) for p in
             [(2, .77, .75, -5, 1, -.05), (15, .98, .96, -2, 0, -.055),
              (79, 1, 1, 0, 0, .04, 5), (143, .98, .99, 0, 0, .08),
              (160, .79, .79, 1, 1, .08)]]
    loft(rings, lambda i, j: leather if i == 0 else canvas, (leather, olive))
    # Two runs of tape, one tracing the lid and a vertical extraction loop.
    loft([rect((-x, y, z), Z*6, Vector((-nx, ny, 0))*3.5)
          for x, y, z, nx, ny in [(145, 166, 130, .1, 1), (170, 168, 128, .42, .91),
                                    (197, 150, 125, .8, .6), (211, 115, 123, 1, 0),
                                    (211, 58, 119, 1, 0)]], web)
    loft([rect((-x, y, z), Vector((7, 8, 0)), Vector((-3, 3, 0)))
          for x, y, z in [(186, 151, 38), (194, 159, 85), (189, 154, 139)]], olive)


medical()


def dump():
    # Roll the rim back inside the mouth, then descend to a dark recessed
    # floor. There is no cap spanning the opening.
    rings = [pocket_row(1, *p) for p in
             [(-99, .64, .59, -5, 8, -.14), (-86, .91, .88, -6, 7, -.12),
              (-28, 1, 1.03, -2, 2, .11, 12), (53, .95, .92, 0, 0, -.14, 4),
              (116, 1, .98, 0, 0, -.08, 6), (132, 1, 1, 0, 0, -.08, 6)]]
    # Inset along the local seam normals. A radial scale would turn the
    # concave, jacket-facing part of this crescent inside out.
    inside = [(141, 149), (169, 129), (190, 97), (201, 50), (204, 49),
              (207, 61), (200, 113), (189, 143), (166, 160), (146, 159)]
    rings.append([Vector((x, y, rim.z-2)) for (x, y), rim in zip(inside, rings[-1])])
    floor = [(146, 148), (171, 130), (191, 100), (201, 60), (204, 60),
             (205, 68), (198, 111), (186, 139), (164, 153), (151, 153)]
    rings.append([(x, y, 68-.10*(y-100)) for x, y in floor])
    loft(rings, lambda i, j: (leather, olive, olive, olive, web, web, black)[i],
         (leather, black))
    block((156, 168, 102), X*10, Y*6, Z*19+Y*3, web)


dump()


def hung_glove():
    # Bent D frame with a contrasting gate. The cuff traps the lower bow.
    frame = [(147, 103), (158, 109), (172, 104), (177, 92), (171, 58),
             (163, 47), (151, 48), (144, 58), (142, 91)]
    tube([(x, 178 - .15*(z-60), z) for x, z in frame], 5.2, 4,
         lambda i, j: mag if i == 7 else steel, Y, True)
    palm = []
    for x, y, z, w, d in [(158, 180, 51, 21, 10), (160, 183, 18, 23, 12),
                          (165, 187, -12, 32, 15), (168, 189, -43, 31, 12)]:
        palm.append([wrinkle((x+u, y+v-.17*u, z+.13*u), 1.5)
                     for u, v in clip(w, d, 6)])
    loft(palm, lambda i, j: web if i == 0 else (leather if j == 4 else olive),
         (web, leather))
    for i, fall in enumerate((51, 62, 57, 43)):
        x = 145 + 15*i
        y = 189 - 2.55*(i-1.5)
        z = -39 + 2*i
        loft([rect((x, y, z), X*7.3, Y*9),
              rect((x+3, y+2, z-fall*.55), X*6.6, Y*8),
              rect((x+5-i, y-7, z-fall), X*5.2, Y*5.5)],
             lambda k, j: leather if k else olive, (olive, leather))
    loft([rect((189, 182, -6), X*10, Y*9), rect((204, 177, -27), X*9, Y*8),
          rect((207, 165, -50), X*6, Y*6)], leather)


hung_glove()

# Resolve non-planar caps before measuring angles. The cuts and roundovers
# above are baked into the profiles. No object-space transforms or modifiers.
bm.normal_update()
bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY', ngon_method='EAR_CLIP')
bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
bm.normal_update()
if len(bm.faces) > 3000:
    raise ValueError("Triangle budget exceeded: %d" % len(bm.faces))
for f in bm.faces:
    if f.calc_area() < 0.0001:
        raise ValueError("Degenerate triangle")
    f.smooth = True
for edge in bm.edges:
    if not edge.is_manifold:
        raise ValueError("Open seam")
    edge.smooth = edge.calc_face_angle() < math.radians(40)
for v in bm.verts:
    x, y, z = v.co
    if abs(x) > (150 if z > 270 else 215) or y > 235:
        raise ValueError("Outside equipment clearance: %s" % v.co)
    if z >= 395 and x*x + y*y < 100**2:
        raise ValueError("Inside collar")
    v.co *= .001
bm.to_mesh(mesh)
bm.free()
mesh.update()
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=output, export_format='GLB', export_yup=True,
                          export_apply=True, export_animations=False, export_skins=False,
                          export_morph=False, export_texcoords=False, export_tangents=False)
for part in scene.objects:
    if part.type == 'MESH':
        part.data.calc_loop_triangles()
        bounds = list(zip(*part.bound_box))
        lo = tuple(round(min(axis), 5) for axis in bounds)
        hi = tuple(round(max(axis), 5) for axis in bounds)
        print(part.name, len(part.data.loop_triangles), "triangles, bounds (m)", lo, hi)
