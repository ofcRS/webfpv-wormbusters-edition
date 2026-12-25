"""A field-worn BTR-82A for the drone simulator, in metres.

SPDX-License-Identifier: GPL-3.0-or-later
"""

import bpy
import bmesh
from mathutils import Vector
import math
import os
import random
import sys


random.seed(8242)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for old in list(bpy.data.objects):
    bpy.data.objects.remove(old, do_unlink=True)
for old in list(bpy.data.materials):
    bpy.data.materials.remove(old, do_unlink=True)

V = Vector
X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))
WORLD = (X, Y, Z)
TAU = math.tau
BODY, LOOSE, GLASS = 'body', 'loose_hull', 'glass_windscreen'
CARGO, SCREEN, TURRET = 'canvas_hull', 'screen_hull', 'turret'
CAGE = 'cage_hull'
OL, LOW, SUN = 'olive', 'dark', 'faded'
TY, FE, OX, BK = 'rubber', 'steel', 'rust', 'black'
GL, CV, WD, LP = 'glass', 'canvas', 'wood', 'lamp'
BARE = OX  # Exposed metal uses the existing bare/rust paint.


def linear(c):
    c /= 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def paint(name, code):
    rgb = tuple(linear(int(code[i:i+2], 16)) for i in (0, 2, 4))
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = (*rgb, 1)
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = mat.diffuse_color
    shader.inputs['Roughness'].default_value = 0.9
    shader.inputs['Metallic'].default_value = 0
    return mat


materials = {k: paint(k, v) for k, v in [
    (OL, '4d4f3d'), (LOW, '3f4135'), (SUN, '5a5a45'), (TY, '1a1b1a'),
    (FE, '2b2d29'), (OX, '6b5140'), (BK, '0f1110'), (GL, '20292c'),
    (CV, '6c6a52'), (WD, '64563f'), (LP, 'b9bdb4')]}
parts = {}
origins = {TURRET: (0, 1.2, 2), CAGE: (0, 0, 0)}


def solid(part, points, faces, colors):
    verts, polys, paints = parts.setdefault(part, ([], [], []))
    first = len(verts)
    verts.extend(tuple(p) for p in points)
    polys.extend(tuple(first + i for i in f) for f in faces)
    if isinstance(colors, str):
        colors = [colors] * len(faces)
    assert len(colors) == len(faces)
    paints.extend(colors)


def loft(part, rings, color, bands=None, caps=None, loop=False, transom=False):
    """Join polygonal sections. A loop closes a hollow rim or a tyre."""
    n = len(rings[0])
    length = len(rings)
    faces, paints = [], []
    for i in range(length if loop else length - 1):
        a, b = i*n, ((i+1) % length)*n
        for j in range(n):
            k = (j+1) % n
            faces.append((a+j, a+k, b+k, b+j))
            paints.append(bands(i, j) if bands else color)
    if transom:
        # Bridge the port and starboard edges of each raked end plate.
        # A single n-gon here would span several different slopes.
        for a, shade in zip((0, (length-1)*n), caps):
            for j in range(n//2-1):
                faces.append((a+j, a+j+1, a+n-2-j, a+n-1-j))
                paints.append(shade)
    elif not loop:
        faces.extend([tuple(reversed(range(n))), tuple(range((length-1)*n, length*n))])
        paints.extend(caps or [color, color])
    solid(part, [p for ring in rings for p in ring], faces, paints)


def box(part, center, size, color, bevel=0, axes=WORLD, bottom=False):
    """Cut a real chamfer around the exposed face of a plate."""
    u, v, w = axes
    a, b, h = (s/2 for s in size)
    bevel = min(bevel, a*.75, b*.75, h*(.8 if bottom else 1.6))
    levels = [(-h, 0), (h, 0)]
    if bevel:
        levels = [(-h, 0), (h-bevel, 0), (h, bevel)]
        if bottom:
            levels[:1] = [(-h, bevel), (-h+bevel, 0)]
    rings = [[V(center) + u*(i*(a-d)) + v*(j*(b-d)) + w*z
              for i, j in ((-1,-1), (1,-1), (1,1), (-1,1))]
             for z, d in levels]
    loft(part, rings, color)


def frame(axis):
    w = V(axis).normalized()
    u = (X if abs(w.x) < .9 else Y)
    v = w.cross(u).normalized()
    return v.cross(w), v, w


def lathe(part, center, axis, profile, n, color, bands=None, caps=None,
          loop=False, phase=0):
    u, v, w = frame(axis)
    directions = [u*math.cos(phase + TAU*j/n) + v*math.sin(phase + TAU*j/n)
                  for j in range(n)]
    rings = [[V(center) + w*d + r*p for p in directions] for d, r in profile]
    loft(part, rings, color, (lambda i, j: bands[i]) if bands else None, caps, loop)


def rod(part, a, b, radius, color, n=6, end=None):
    delta = V(b) - V(a)
    lathe(part, a, delta, [(0, radius), (delta.length, radius)], n, color,
          caps=(color, end or color))


def rail(part, points, radius, color, n=4):
    for a, b in zip(points, points[1:]):
        d = (V(b)-V(a)).normalized() * (radius*.45)
        rod(part, V(a)-d, V(b)+d, radius, color, n)


def beam(part, a, b, width, height, color):
    d = V(b)-V(a)
    box(part, (V(a)+V(b))*.5, (width, height, d.length), color, axes=frame(d))


# Each half section runs from keel to roof. The ledge just below the
# chine is the dark ceiling of the wheel wells. The end plates rake in Y.
def station(y, keel, waist, roof, top, belt=1.31, rake=None):
    half = [(.74, keel), (.80, keel+.028), (1.014, .704 + .65*(keel-.45)),
            (1.032, belt-.135), (waist-.032, belt-.082),
            (waist, belt-.055), (waist, belt), (waist-.018, belt+.026),
            (roof+.027, top-.015), (roof, top)]
    ys = rake or [y]*10
    side = [(x, yy, z) for (x, z), yy in zip(half, ys)]
    return side + [(-x, yy, z) for x, yy, z in reversed(side)]


beak = [(.74,3.743,1.141), (.80,3.752,1.156), (1.014,3.762,1.169),
        (1.032,3.769,1.18), (1.076,3.778,1.189), (1.108,3.79,1.201),
        (1.108,3.8,1.225), (1.09,3.8,1.239), (1.072,3.8,1.247),
        (1.045,3.8,1.254)]
sections = [
    station(-3.8, .59, 1.32, .87, 1.94, rake=[
        -3.42,-3.46,-3.54,-3.75,-3.78,-3.8,-3.8,-3.79,-3.61,-3.59]),
    station(-3.49, .47, 1.407, .95, 2, rake=[
        -3.30,-3.31,-3.36,-3.48,-3.49,-3.49,-3.49,-3.49,-3.49,-3.49]),
    station(-2.99, .45, 1.45, .95, 2),
    station(2.43, .45, 1.45, .95, 2),
    station(2.71, .50, 1.445, .987, 1.704),
    station(3.10, .738, 1.405, 1.001, 1.543, 1.294),
    station(3.61, 1.047, 1.223, 1.033, 1.332, 1.254),
    beak + [(-x,y,z) for x,y,z in reversed(beak)]
]


def armor(i, j):
    if j == 19:
        return FE
    if j == 9:
        return SUN if i != 3 else OL
    edge = min(j, 18-j)
    if edge in (2, 3) and i in (2, 3, 4):
        return BK
    if edge <= 4:
        return LOW
    if edge == 7 and i in (1, 3):
        return LOW
    return OL if i != 0 else LOW


loft(BODY, sections, OL, armor, (LOW, OL), transom=True)
axles = (2.45, 1.10, -.70, -2.05)


def arch_skirt(s):
    # The four scallops are continuous armor, with a return at each lip.
    contour = [(-3.52, .806), (-3.02, .699)]
    for y in reversed(axles):
        contour.extend((y+d, h) for d, h in [
            (-.65,.74), (-.549,.948), (-.355,1.119), (-.157,1.178),
            (.157,1.178), (.355,1.119), (.549,.948), (.65,.74)])
    contour.extend([(3.27,.90), (3.54,1.084)])
    rings = []
    # The folded steel edge stands proud of the skirt. Two corners have
    # peeled away, one behind the left front wheel and one at the right rear.
    bent = axles[0]-.549 if s < 0 else axles[-1]+.549
    for y, h in contour:
        x = 1.446 - max(0, y-2.66)*.19 - max(0, -y-2.99)*.098
        z = 1.278 - max(0, y-2.71)*.065
        toe = x - (z-h)*.36
        fold = (.092 if s < 0 else .125) if abs(y-bent) < .001 else 0
        lip = .052 + max(0, 1.119-h)*.13
        rings.append([(s*1.002,y,h), (s*(toe+.014+fold*.71),y,h-fold),
                      (s*(toe+lip*.66+fold*.32),y,h+lip-fold*.48),
                      (s*(toe+lip*.36),y,h+lip+.009),
                      (s*x,y,z), (s*1.002,y,z)])

    def skirt_paint(i, j):
        if 2 <= i < 33 and (i-2) % 8 < 7:
            if j == 2 and abs(contour[i][0]-bent) < .001:
                return BARE
            return (BK, TY, FE, LOW, OL, BK)[j]
        return (BK, LOW, LOW, LOW, OL, BK)[j]

    loft(BODY, rings, LOW, skirt_paint)
    for y in axles:
        for d in (-1, 1):
            beam(BODY, (s*.988,y+.36*d,.78), (s*1.211,y,.544), .079,.087, FE)
    # Both faces of the step are tilted in under the split door.
    u = V((s*.31, 0, .951)).normalized()
    normal = V((s*u.z, 0, -abs(u.x)))
    # Allow for the tilt and both layers at the outer top corner.
    reach = .2565*abs(u.x) + (.032+.0175)*u.z
    lower = V((s*(1.442-reach),.20,.921))
    box(BODY, lower, (.518,.558,.048), BK, axes=(Y,u,normal))
    box(BODY, lower+normal*.032, (.476,.513,.035), LOW,.012,(Y,u,normal))
    box(BODY, (s*1.312,.20,.766), (.445,.07,.059), FE,.009,(Y,Z,s*X))


for sign in (-1, 1):
    arch_skirt(sign)


def running_gear(s, number, y):
    suffix = ('l' if s < 0 else 'r') + str(number)
    tyre, wheel = 'tyre_'+suffix, 'wheel_'+suffix
    hub = V((s*1.25, y, .56))
    origins[tyre] = origins[wheel] = hub
    axis = s*X
    # The shoulder rises out of a convex casing. Each lug bends forward
    # at the crown and tapers back into the two shoulders.
    lathe(tyre, hub, axis, [(-.135,.276), (-.17,.418), (-.126,.521),
                           (.125,.521), (.17,.426), (.164,.342), (.129,.276)],
          16, TY, loop=True)
    for j in range(20):
        a = TAU*j/20
        radial = Z*math.cos(a) + Y*math.sin(a)
        tangent = Y*math.cos(a) - Z*math.sin(a)
        points = [hub + axis*x + tangent*t + radial*r for x,t,r in [
            (-.141,-.078,.46), (.141,-.078,.46), (.141,.025,.46), (-.141,.025,.46),
            (-.155,-.067,.541), (0,0,.560), (.155,-.067,.541),
            (.155,.010,.544), (0,.077,.554), (-.155,.010,.544)]]
        solid(tyre, points, [(0,1,2,3), (0,4,5), (0,5,1), (1,5,6),
                             (1,6,7,2), (2,7,8), (2,8,3), (3,8,9),
                             (3,9,4,0), (4,9,8,5), (5,8,7,6)], TY)
    lathe(wheel, hub, axis,
          [(-.153,.22), (-.116,.292), (.142,.292), (.153,.271),
           (.098,.234), (.093,.139), (.161,.123), (.17,.097)],
          12, LOW, [FE, LOW, SUN, OL, LOW, OL, SUN], (FE, OL))
    for j in range(6):
        a = TAU*j/6 + .24
        p = hub + .18*(Y*math.sin(a) + Z*math.cos(a))
        foot = p + axis*.091
        solid(wheel, [foot+.029*d for d in (Y,Z,-Y,-Z)] + [p+axis*.122],
              [(0,1,2,3), (0,1,4), (1,2,4), (2,3,4), (3,0,4)],
              OX if j == 2 else FE)


for sign in (-1, 1):
    for index, axle in enumerate(axles, 1):
        running_gear(sign, index, axle)


def layered(part, center, axes, width, height, depth, color, margin=.022):
    # A dark gasket stays on the carrier if the outer panel is lost.
    normal = axes[2]
    box(BODY, center, (width,height,.026), BK, axes=axes)
    box(part, V(center)+normal*(.009+depth/2),
        (width-margin*2,height-margin*2,depth), color, .012, axes)


def bow():
    slope = V((0,-.28,.296)).normalized()
    outward = V((0,slope.z,-slope.y))
    window_axes = (X,slope,outward)
    nose = V((0,-1,.413)).normalized()
    up = V((0,nose.z,-nose.y))
    for s in (-1, 1):
        p = V((s*.474,2.57,1.852))
        box(BODY, p+outward*.009, (.844,.367,.066), LOW,.016,window_axes)
        box(BODY, p+outward*.044, (.769,.306,.029), BK,axes=window_axes)
        box(GLASS, p+outward*.054, (.716,.262,.055), GL,.012,window_axes)
        # The recessed steel surround stays with the hull. Grime collects
        # on the lower sill and in the channel around the glass.
        surround = [[p+X*(i*w)+slope*(j*h)+outward*depth
                     for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))]
                    for w,h,depth in ((.403,.168,.032),(.403,.168,.095),
                                      (.354,.128,.095),(.354,.128,.032))]
        loft(BODY,surround,FE,
             lambda i,j: (LOW, FE, BARE if j == 0 else BK, FE)[i], loop=True)
        pivot = V((s*.474,2.464,2.024))
        rod(BODY, pivot-X*.421, pivot+X*.421, .033, FE, 8)
        visor = V((0,.925,-.38) if s < 0 else (0,.946,.324)).normalized()
        box(LOOSE if s < 0 else BODY, pivot+visor*.166,
            (.832,.356,.048), OL if s < 0 else SUN,.016,
            (X,visor,X.cross(visor)),True)
        # Each circular entry lid has a low hinge and a periscope head.
        seat = V((s*.508,2.184,2))
        lathe(BODY, seat, Z, [(-.008,.224),(.023,.224),(.041,.203)],
              12, OL, [BK,LOW], (LOW,OL))
        box(BODY, seat+Y*.127+Z*.060, (.231,.092,.072), LOW,.012)
        box(BODY, seat+Y*.175+Z*.063, (.175,.019,.034), GL)
        box(BODY, seat-Y*.176+Z*.044, (.141,.056,.046), FE)

        # Twin lamps sit on a common saddle inside a bent rod cage.
        lamp = V((s*.977,3.145,1.624))
        box(BODY, lamp-Z*.107, (.356,.22,.115), LOW,.014,(X,nose,up))
        for offset, r in ((-.067,.095),(.089,.049)):
            q = lamp + X*(s*offset)
            lathe(BODY, q, Y, [(-.09,r*.78),(.066,r),(.082,r*.81)],
                  8, LOW, [LOW,FE], (LOW,LP if offset < 0 else GL))
        rail(BODY, [lamp+V((s*x,.105,z)) for x,z in
                    [(-.18,-.155),(-.18,.134),(.164,.134),(.164,-.165)]],.012,FE)
        beam(BODY, lamp+V((0,-.146,-.077)),lamp+V((0,.11,.135)),.022,.022,FE)
        hook = V((s*.773,3.525,1.025))
        rail(BODY, [hook+V((0,y,z)) for y,z in
                    [(-.152,.026),(.051,-.055),(.123,.039),(.011,.117)]],.035,FE,6)

    # The folded wave deflector follows the long glacis.
    vane = V((0,3.286,1.467))
    box(LOOSE, vane, (1.685,.613,.054), OL,.02,(X,nose,up))
    for d in (-1,1):
        box(LOOSE, vane+nose*(d*.25)+up*.032, (1.604,.037,.032), SUN,
            axes=(X,nose,up))
        box(BODY, vane+X*(d*.577)-nose*.325, (.186,.079,.078), FE,.009,(X,nose,up))
    rod(BODY, (-.976,2.718,1.705),(.976,2.718,1.705),.014,LOW,6)


bow()


def side_frame(s):
    along = V((-s*.455,0,.649)).normalized()
    return Y, along, V((s*along.z,0,abs(along.x)))


def flank(s):
    axes = side_frame(s)
    _, rise, out = axes
    mid = V((s*1.204,.20,1.661))
    # The main side plate runs from the chine to the roof bevel. The two
    # sides have had different sections replaced between the welded joints.
    skin = V((s*1.2045,0,1.6605))
    aft, fore, shade = (-1.61,-.112,LOW) if s < 0 else (.512,1.87,SUN)
    box(BODY,skin+Y*((aft+fore)/2)+out*.005,
        (fore-aft-.016,.763,.020),shade,.007,axes)
    for y in (-1.61,-.112,.512,1.87):
        box(BODY,skin+Y*y+out*.008,(.021,.787,.024),FE,axes=axes)
    layered(BODY, mid, axes, .594,.738,.035, OL if s < 0 else LOW)
    box(BODY,mid-Y*.258+rise*.157+out*.046,(.017,.174,.013),BARE,axes=axes)
    box(BODY,mid+Y*.069-rise*.331+out*.046,(.215,.018,.013),BARE,axes=axes)
    for d in (-1, 1):
        box(BODY, mid+rise*(d*.222)+Y*.285+out*.054,
            (.073,.133,.062), FE,.01,axes)
    rod(BODY, mid-Y*.219+rise*.122+out*.064,
        mid-Y*.219+rise*.281+out*.064,.021,SUN)
    for y in (1.253, .186, -.966):
        base = V((s*1.154,y,1.731))
        if y == 1.253:
            base -= rise*.125
        if y == .186:
            base += out*.046
        lathe(BODY, base, out, [(-.025,.121),(.025,.121),(.037,.096),
                                (.069,.077),(.084,.042)], 8, LOW,
              [LOW,SUN,BK,OL], (LOW,BK))
    # Long weld beads and stand-off grab rails trace the shoulder.
    beam(BODY, (s*1.424,-2.945,1.356), (s*1.424,2.518,1.356),.023,.022,SUN)
    for a,b in [(-1.507,-.66),(.81,1.693)]:
        p = V((s*1.008,a,1.948))
        q = V((s*1.008,b,1.948))
        rail(BODY,[p,p+out*.081,q+out*.081,q],.015,FE)
    box(BODY,(s*1.235,2.145,1.631),(.354,.281,.042),
        LOW if s == 1 else SUN,.013,axes)

    # The perforated shrouds follow the taper toward the stern.
    axis = V((s*.055,1,0)).normalized()
    center = V((s*1.248,-2.598,1.569))
    lathe(BODY, center, axis, [(-.826,.108),(-.765,.15),(.729,.15),(.779,.112)],
          8, LOW, [FE,OL,LOW], (FE,LOW))
    rod(BODY, center-axis*.814, center-axis*.999+Z*.038,.082,OX,8,BK)
    for t in (-.57,.539):
        rod(BODY, center+axis*t,center+axis*(t+.054),.162,FE,8)
    for j in range(7):
        p = center + axis*(j*.141-.423) + out*.147
        box(BODY, p, (.083,.067,.024), BK,axes=(axis,rise,out))


for sign in (-1, 1):
    flank(sign)

# The cable drapes along the right side. The shovel is lashed above it.
rail(BODY, [(1.362,y,z) for y,z in [(-1.784,1.484),(-.707,1.432),
     (-.218,1.49),(-.184,1.54),(-.727,1.482),(-1.784,1.53)]],.018,FE)
for y in (-1.556,-.394):
    box(BODY,(1.345,y,1.484),(.046,.158,.103),LOW,axes=side_frame(1))
rod(BODY, (1.151,.701,1.784),(1.151,1.936,1.784),.022,WD)
box(BODY, (1.158,2.013,1.777),(.302,.193,.045),FE,.019,side_frame(1))
for y in (.806,1.641):
    box(BODY,(1.151,y,1.776),(.041,.108,.079),FE,axes=side_frame(1))

# Thin overlapping rubber mats hang outside the lower side armor.
for s in (-1,1):
    for i,y in enumerate((-.981,-.511,.936)):
        tilt = .043*(-1 if i == 0 else 1)
        u = V((0,math.cos(tilt),math.sin(tilt)))
        box(SCREEN,(s*1.429,y,1.241+.014*i),(.433,.265,.026),TY,
            axes=(u,X.cross(u),s*X))
        box(SCREEN,(s*1.427,y,1.346+.014*i),(.396,.042,.044),LOW,
            axes=(u,X.cross(u),s*X))
log_a, log_b = V((1.36,.671,1.484)), V((1.341,2.492,1.433))
rod(SCREEN,log_a,log_b,.075,WD,8)
for t in (.146,.818):
    p = log_a+(log_b-log_a)*t
    rod(SCREEN,p,p+(log_b-log_a)*.025,.083,FE,8)


def deck():
    # The deck seams meet the side welds and stop at the turret race.
    for y in (-.85,.512,1.87):
        box(BODY,(0,y,2.003),(1.89,.019,.018),FE)
    for s in (-1,1):
        box(BODY,(s*.876,.392,2.0),(.018,4.04,.012),LOW)
    lathe(BODY, (0,1.2,2), Z, [(-.006,.62),(.02,.62),(.02,.568),(.011,.557)],
          20, BK, [FE,FE,LOW], (FE,BK))
    for s in (-1,1):
        # Low coamings remain under the two throw-off lids.
        p = V((s*.427,-.362,2))
        layered(LOOSE, p, WORLD, .773,.85,.036, OL if s == 1 else SUN)
        box(LOOSE,p+V((s*.094,s*.383,.046)),(.205,.017,.014),BARE)
        for i in (-1,1):
            box(BODY,p+V((s*.373,i*.234,.022)),(.079,.131,.05),LOW,.009)
        box(BODY,(s*.473,-2.576,2),(.887,1.737,.026),BK)
        box(BODY,(s*.473,-2.576,2.019),(.846,1.695,.024),LOW,.009)
        fan = V((s*.484,-2.145,2.029))
        lathe(BODY, fan, Z, [(-.007,.333),(.018,.333),(.018,.289),(.009,.279)],
              12, FE, [FE,OL,LOW], (LOW,BK))
        for i in range(-2,3):
            length = 2*math.sqrt(.291**2-(i*.102)**2)
            box(BODY, fan+V((0,i*.102,.014)),(length,.044,.012),LOW)
        box(BODY,(s*.47,-2.963,2.036),(.765,.695,.017),BK)
        for i in range(7):
            box(BODY,(s*.47,-2.67-i*.094,2.058),(.743,.058,.044),OL,
                axes=(X,V((0,.94,-.342)),V((0,.342,.94))))
        # Two small tool lockers sit just outboard of the engine lids.
        root = V((s*1.054,-2.763,1.919))
        axes = side_frame(s)
        box(BODY,root,(.981,.214,.129),LOW,.016,axes)
        box(BODY,root+axes[2]*.068,(.915,.171,.017),BK,axes=axes)
        box(LOOSE,root+axes[2]*.088,(.968,.202,.039),OL,.011,axes)

        up = V((0,.18,.589)).normalized()
        aft = V((0,-up.z,up.y))
        layered(BODY,(s*.433,-3.7,1.633),(X,up,aft),.799,.448,.028,LOW)
        box(BODY,(s*.477,-3.765,1.562),(.149,.047,.045),FE,axes=(X,up,aft))
        box(BODY,(s*1.048,-3.732,1.501),(.204,.125,.064),FE,.013,(X,up,aft))
        box(BODY,(s*1.048,-3.756,1.511),(.15,.081,.037),OX,.009,(X,up,aft))
    beam(BODY,(-.91,-1.628,2.005),(.91,-1.628,2.005),.023,.026,LOW)
    # The jet cover leans with the lower transom.
    nozzle = V((0,-3.615,.909))
    rear = V((0,-.901,-.434)).normalized()
    lathe(BODY,nozzle,rear,[(-.05,.32),(.042,.32),(.048,.285),(.059,.252)],
          14,LOW,[BK,FE,OL],(BK,LOW))
    box(BODY,nozzle+rear*.063,(.444,.057,.052),FE,.008,(X,rear.cross(X),rear))


deck()


def roll(center, axis, length, radius, color, straps=True, net=False):
    # Uneven sections, offset ends and tightened webbing break the symmetry.
    u,v,w = frame(axis)
    n = 7
    sections = []
    for i, t in enumerate((-.5,-.419,-.14,.19,.439,.5)):
        k = (.69,.97,1.02,1,.935,.77)[i]
        p = V(center) + w*t*length + u*random.uniform(-.012,.012)
        sections.append([p + radius*k*random.uniform(.86 if net else .954,1.05)
                         * (u*math.cos(j*TAU/n)+v*math.sin(j*TAU/n))
                         for j in range(n)])
    loft(CARGO,sections,color)
    if straps:
        for d in (-.289,.297):
            p = V(center)+w*d*length
            rod(CARGO,p-w*.021,p+w*.021,radius*1.056,LOW,n)


roll((-1.155,1.36,1.896),(.025,1,.026),1.55,.165,CV)
roll((-.038,.067,2.173),(1,-.082,.017),.78,.138,CV)
roll((.014,-.246,2.174),(1,.053,-.028),.718,.137,LOW)
roll((-.571,-1.292,2.169),(.739,.673,.081),.734,.212,OL,False,True)
crate = V((-.029,-.804,2.167))
box(CARGO,crate,(.615,.454,.272),WD,.018)
box(CARGO,crate+Z*.137,(.628,.468,.044),WD,.01)
for d in (-1,1):
    box(CARGO,crate+X*(d*.229),(.048,.49,.343),FE,.009)
small = V((.53,-.79,2.132))
box(CARGO,small,(.402,.346,.19),OL,.015)
box(CARGO,small+Z*.103,(.416,.36,.041),LOW,.009)
for d in (-1,1):
    box(CARGO,small+X*(d*.131)+Z*.009,(.032,.378,.249),CV)

# The spare is carried flat so its open center shows the deck below.
spare = V((-.31,-2.938,2.235))
lathe(CARGO,spare,Z,[(-.134,.279),(-.163,.425),(-.112,.54),
                     (.114,.54),(.166,.423),(.142,.279)],14,TY,loop=True)
for i in range(14):
    a = TAU*i/14
    d = V((math.cos(a),math.sin(a),0))
    box(CARGO,spare+d*.537,(.119,.257,.034),TY,axes=(Z.cross(d),Z,d))
for i in (-1,1):
    rail(CARGO, [spare+V((i*.179,y,z)) for y,z in
         [(-.598,-.208),(-.406,.18),(.416,.18),(.592,-.192)]],.019,CV,4)
can = V((.52,-2.977,2.224))
box(CARGO,can,(.275,.461,.319),OL,.039,bottom=True)
box(CARGO,can+V((0,.042,.167)),(.089,.252,.076),LOW,.02)
rod(CARGO,can+V((.053,-.144,.138)),can+V((.053,-.144,.195)),.046,FE,7)


def deck_cage():
    # The grid leans slightly across the six uprights. The middle feet
    # sit aft of the spare's widest point and the rear pair on the transom.
    def grid(x,y):
        return V((x,y,2.5795+.010*x+.009*(y+3.025)))

    rear, front = -3.687, -2.363
    for s in (-1,1):
        for y,x0,y0,z0 in ((rear,.801,-3.534,1.955),
                           (-3.16,.836,-3.326,2.0),
                           (front,.814,-2.391,2.0)):
            beam(CAGE,(s*x0,y0,z0),grid(s*.837,y),.025,.025,FE)
    for i in range(-3,4):
        x = i*.279
        skew = .023 if i == -1 else 0
        beam(CAGE,grid(x,rear),grid(x+skew,front),.025,.025,
             BARE if i == 2 else FE)
    for i in range(6):
        y = rear+(front-rear)*i/5
        a = grid(-.837,y)
        b = grid(.837,y+(.031 if i == 2 else 0))
        beam(CAGE,a+Z*.007,b+Z*.007,.025,.025,BARE if i == 1 else FE)

    # One scrap of tin spans four cells above the can, with a turned lip.
    rings = [[grid(x,y+.045*(x-.55))+Z*(dz+h)
              for x,h in ((.244,0),(.829,0),(.829,.012),(.244,.012))]
             for y,dz in ((-3.462,.004),(-3.416,.017),(-2.833,.017))]
    loft(CAGE,rings,FE,lambda i,j: BARE if i == 0 or j == 1 else FE)


deck_cage()


def weapons_station():
    # The shallow drum, taper and narrow roof bevel share the traverse axis.
    base = V(origins[TURRET])
    lathe(TURRET,base,Z,[(.018,.75),(.058,.75),(.068,.722),(.416,.544),
                         (.45,.513),(.45,.48),(.426,.467)], 12, OL,
          [FE,LOW,OL,SUN,SUN,LOW], (FE,SUN), phase=math.pi/12)
    # Match the armour patches to the flat faces at the sides of the cone.
    for s in (-1,1):
        rise = (Z*.348-s*X*(.178*math.cos(math.pi/12))).normalized()
        normal = V((s*rise.z,0,abs(rise.x)))
        center = base+s*X*(.633*math.cos(math.pi/12))+Z*.242+normal*.012
        box(TURRET,center,(.258,.216,.034),LOW if s < 0 else SUN,
            .009,(Y,rise,normal))
        for a in (-1,1):
            for b in (-1,1):
                bolt = center+Y*(a*.096)+rise*(b*.078)+normal*.015
                solid(TURRET,[bolt+d*.026 for d in (Y,rise,-Y,-rise)]
                      +[bolt+normal*.02],
                      [(0,1,2,3),(0,1,4),(1,2,4),(2,3,4),(3,0,4)],FE)
    for angle in (.69,-.46):
        look = X*math.cos(angle)+Y*math.sin(angle)
        axes = (Z.cross(look),look,Z)
        head = base+look*.369+Z*.469
        box(TURRET,head,(.183,.144,.105),LOW,.012,axes)
        box(TURRET,head+look*.074+Z*.014,(.138,.021,.042),GL,axes=axes)
        box(TURRET,head+look*.013+Z*.056,(.202,.164,.024),OL,axes=axes)
    hatch = V((-.196,1.021,2.412))
    lathe(TURRET,hatch,Z,[(.008,.206),(.024,.206),(.038,.182)],12,OL,
          [BK,LOW],(LOW,OL))
    box(TURRET,(-.339,1.398,2.473),(.277,.332,.232),LOW,.027,bottom=True)
    box(TURRET,(-.339,1.568,2.505),(.245,.117,.047),FE,.011,(X,Z,Y))
    box(TURRET,(-.339,1.598,2.505),(.197,.077,.025),GL,axes=(X,Z,Y))
    box(TURRET,(-.339,1.446,2.578),(.294,.381,.044),OL,.012)
    lathe(TURRET,(.463,1.545,2.297),Y,[(-.127,.088),(.071,.127),(.097,.099)],
          10, OL, [LOW,FE], (LOW,LP))
    # The cradle spans the front bevel and flares around the trunnions.
    box(TURRET,(0,1.819,2.266),(.419,.606,.323),LOW,.035,bottom=True)
    box(TURRET,(0,2.118,2.264),(.323,.243,.052),FE,.019,(X,Z,Y))
    for s in (-1,1):
        box(TURRET,(s*.21,1.86,2.274),(.471,.265,.066),OL,.023,(Y,Z,s*X))
        rod(TURRET,(s*.219,1.79,2.27),(s*.269,1.79,2.27),.085,LOW,8)
    # All barrel stations use Y distances, keeping the crown exactly at 4.15.
    def bore(y):
        return V((0,y,2.263+(y-2.11)*.017))

    profile = [(0,.093),(.164,.093),(.207,.049)]
    bands = [LOW,OL]
    for i in range(3):
        t = .24+i*.095
        profile.extend([(t,.049),(t+.006,.066),(t+.033,.066),(t+.04,.049)])
        bands.extend([BK,FE,LOW,FE])
    profile.extend([(.507,.049),(.525,.0375),(1.796,.0375)])
    lathe(TURRET,bore(2.127),bore(3)-bore(2),profile,8,FE,bands+[BK,FE,FE])

    # The brake has open side ports between two bridges and a hollow crown.
    def brake_rings(stations):
        return [[bore(y)+(X*math.cos(a)+Z*math.sin(a))*r
                 for a in (TAU*(j+.5)/8 for j in range(8))]
                for y,r in stations]

    loft(TURRET,brake_rings([(3.897,.047),(3.934,.074),(3.991,.074),
                             (3.991,.031),(3.96,.031)]),FE,
         lambda i,j: (FE,LOW,FE,BK)[i],(FE,BK))
    for s in (-1,1):
        offset = Z*(s*.052)
        beam(TURRET,bore(3.982)+offset,bore(4.098)+offset,.072,.028,FE)
    loft(TURRET,brake_rings([(4.087,.074),(4.136,.074),(4.15,.062),
                             (4.15,.031),(4.087,.031)]),FE,
         lambda i,j: (LOW,FE,FE,BK,FE)[i],loop=True)
    rod(TURRET,(.263,1.661,2.237),(.263,2.694,2.255),.032,FE,8,BK)
    rod(TURRET,(.263,1.839,2.24),(.263,2.163,2.246),.055,LOW,8)
    for s in (-1,1):
        for j in (-1,0,1):
            a = .651 + j*.204
            d = V((s*math.cos(a),-math.sin(a),0))
            axis = (d+Z*.782).normalized()
            p = base + d*.614 + Z*.158
            lathe(TURRET,p,axis,[(0,.061),(.3252,.061),(.342,.05)],
                  6,LOW,[LOW,FE],(FE,BK))
    rod(TURRET,(.18,.814,2.36),(.18,.814,2.447),.052,FE,7)
    rod(TURRET,(.18,.814,2.429),(.229,.596,3.701),.01,FE,5)


weapons_station()


def finish(name, data):
    points, faces, colors = data
    assert all(abs(p[0]) <= 1.450001 for p in points), name
    origin = V(origins.get(name, (0,0,0)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([V(p)-origin for p in points], [], faces)
    slots = {}
    for color in dict.fromkeys(colors):
        slots[color] = len(mesh.materials)
        mesh.materials.append(materials[color])
    for face, color in zip(mesh.polygons, colors):
        face.material_index = slots[color]

    # Each component is a closed shell. Reorient them independently, including
    # parts built in left-handed frames on the opposite side of the hull.
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    for face in mesh.polygons:
        face.use_smooth = True
    # Adjacent sloping turret plates meet at about 27 degrees.
    mesh.set_sharp_from_angle(angle=math.radians(22 if name == TURRET else 35))
    mesh.calc_loop_triangles()
    count = len(mesh.loop_triangles)
    assert all(t.area > 1.e-10 for t in mesh.loop_triangles), name
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = origin
    normals = obj.modifiers.new('Normals', 'WEIGHTED_NORMAL')
    normals.keep_sharp = True
    print(name, count, 'triangles')
    return count


total = sum(finish(name,data) for name,data in parts.items())
print('Total', total, 'triangles')
assert total <= 15000
path = os.path.splitext(os.path.abspath(__file__))[0] + '.glb'
if '--' in sys.argv:
    args = sys.argv[sys.argv.index('--')+1:]
    if args:
        path = args[0]
bpy.ops.export_scene.gltf(
    filepath=path, export_format='GLB', export_yup=True, export_apply=True,
    export_materials='EXPORT', export_animations=False, export_cameras=False,
    export_lights=False)
