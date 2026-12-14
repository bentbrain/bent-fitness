from ink import *
from math import sqrt,acos
# A foot cue gives the ankle X, clearance of the sole above the floor and
# shoe angle. Angles of the spine, skull and four arm segments are absolute.
# Every take starts or finishes on the same planted passing stance.
names=['Default','Nudge','Focus','Rest','Wink','Celebrate']
ready=(0,205,81,-25, 210,260,-39,-67, -70,0,-180, 66,0,0)
run=(-27,238,69,0, 153,236,-18,51, -186,122,-132, 134,116,43)
wave=(31,200,78,-41, 204,330,2,66, -70,0,-180, 66,0,0)
drive=(-45,157,49,-29, 145,210,-18,54, -187,0,-159, 66,0,0)
# Rest. The far arm folds across the abdomen while the near elbow bears weight.
# Straighten the long leg to its true reach and place the heel on the floor.
rest_z=26.75
rest_x=-23
toe=61
heel=rest_x+12+sqrt(179.97**2-(contact('L',toe)-rest_z)**2)
lean_rest=151
shoulder_height=rest_z+H*D(lean_rest).imag
elbow=180+m.degrees(m.asin((shoulder_height-19.0)/U))
recline=(rest_x,rest_z,lean_rest,-12, elbow,94,-18,150, 71,0,-56,heel,0,toe)
wink=(-35,199,97,-4, 175,119,-16,-142, -70,0,-180, 66,0,0)
jump=(-8,251,86,-14, 152,120,26,62, -136,62,-134, 132,88,21)
# Entry and return are separately staged, not a played-backwards gesture.
ins=[
 [(0,ready),(4,(-27,171,56,-35, 175,238,-31,-53, -70,0,-180,66,0,0)),
  (7,(-24,151,50,-33, 156,235,-37,-14,-70,0,-180,66,12,5)),
  (10,(-25,216,57,-21, 158,242,-20,27,-70,0,-180,80,53,23)),
  (13,(-25,236,61,-7, 148,227,-9,46,-143,64,-138,106,104,40)),(16,run)],
 [(0,ready),(4,(24,189,90,-27,197,281,-38,-54,-70,0,-180,66,0,0)),
  (9,(28,198,80,-45,196,306,-5,34,-70,0,-180,66,0,0)),
  (13,(33,202,76,-39,200,309,7,79,-70,0,-180,66,0,0)),
  (17,(31,200,79,-43,199,317,-3,44,-70,0,-180,66,0,0)),(21,wave)],
 [(0,ready),(4,(26,186,70,-24,183,245,-48,-65,-70,0,-180,66,0,0)),
  (8,(9,173,55,-33,153,213,-49,16,-110,26,-156,66,0,0)),
  (12,(-42,145,47,-38,147,209,-22,56,-187,0,-159,66,0,0)),(16,drive)],
 [(0,ready),(3,(4,209.8,78,-25,209,255,-40,-53,-70,0,-180,66,0,0)),
  (7,(-14,177,60,-36,208,250,-38,-6,-69,4,-175,66,0,0)),
  (12,(-52,126,69,-35,220,236,-7,19,13,13,-104,66,0,0)),
  (16,(-55,62,84,-23,217,211,8,44,62,2,-63,66,0,0)),
  (19,(-36,27,95,-20,218,157,14,74,71,0,-56,102,19,27)),
  (23,(-25,27,122,-13,215,103,6,122,71,0,-56,157,8,50)),
  (28,(-23,27,149,-8,elbow,92,-15,149,71,0,-56,heel,0,61)),(33,recline)],
 [(0,ready),(4,(-31,179,77,-31,207,262,-39,-106,-70,0,-180,66,0,0)),
  (9,(-41,195,99,3,174,146,-26,-137,-70,0,-180,66,0,0)),
  (13,(-33,202,100,-1,164,112,-19,-142,-70,0,-180,66,0,0)),(17,wink)],
 [(0,ready),(5,(0,143,58,-39,182,232,-33,-48,-70,0,-180,66,0,0)),
  (8,(0,130,63,-40,173,226,-30,-30,-70,0,-180,66,0,0)),
  (11,(0,205,82,-24,181,147,8,32,-70,0,-180,66,0,0)),
  (14,(-4,246,87,-12,151,119,27,55,-103,46,-147,95,46,18)),(17,jump)]
]
outs=[
 [(0,run),(3,(-21,217,70,-4,159,237,-23,46,-168,114,-128,110,64,23)),
  (6,(8,165,59,-28,155,231,-37,24,-151,76,-127,66,0,0)),
  (9,(25,146,52,-41,168,245,-41,8,-70,27,-151,66,0,0)),
  (13,(4,210,69,-30,210,266,-51,-59,-70,0,-180,66,0,0)),
  (17,(1,203,84,-23,209,269,-36,-83,-70,0,-180,66,0,0)),(20,ready)],
 [(0,wave),(4,(28,203,81,-33,193,309,6,80,-70,0,-180,66,0,0)),
  (9,(9,192,83,-20,204,290,-34,-25,-70,0,-180,66,0,0)),(14,ready)],
 [(0,drive),(4,(-37,139,44,-37,146,212,-25,43,-187,0,-159,66,0,0)),
  (8,(17,167,53,-26,157,213,-39,0,-132,40,-144,66,0,0)),
  (12,(18,192,76,-20,202,259,-50,-86,-70,0,-180,66,0,0)),(16,ready)],
 [(0,recline),
  (4,(-23,28,146,-18,209,92,-18,150,71,0,-56,heel,0,61)),
  (10,(-23,34,110,-36,218,117,-6,93,71,0,-56,127,14,38)),
  (14,(-47,51,88,-45,217,192,13,28,71,0,-56,66,0,0)),
  (19,(-52,112,65,-54,204,227,-18,7,18,16,-115,66,0,0)),
  (24,(-23,167,61,-42,186,246,-27,-20,-63,6,-169,66,0,0)),
  (28,(4,209.8,79,-28,205,252,-35,-67,-70,0,-180,66,0,0)),(34,ready)],
 [(0,wink),(4,(-25,194,93,-16,182,138,-26,-126,-70,0,-180,66,0,0)),
  (8,(2,201,83,-29,212,237,-33,-106,-70,0,-180,66,0,0)),(12,ready)],
 [(0,jump),(3,(-5,246,90,-14,155,121,26,63,-102,47,-145,86,42,17)),
  (6,(0,201,87,-24,166,146,17,45,-70,0,-180,66,0,0)),
  (10,(7,132,57,-47,176,209,-32,-14,-70,0,-180,66,0,0)),
  (14,(4,164,63,-39,188,234,-35,-63,-70,0,-180,66,0,0)),
  (18,(1,209,85,-21,207,283,-36,-100,-70,0,-180,66,0,0)),(21,ready)]
]
def sample(keys,t):
    if t<=0:return keys[0][1]
    if t>=keys[-1][0]:return keys[-1][1]
    i=next(i for i in range(len(keys)-1) if t<keys[i+1][0])
    def slope(k,j):
        return (keys[k+1][1][j]-keys[k][1][j])/(keys[k+1][0]-keys[k][0])
    def tangent(k,j):
        if k==0 or k==len(keys)-1:return 0
        a,b=slope(k-1,j),slope(k,j)
        return 0 if a*b<=0 else 2*a*b/(a+b)
    h=keys[i+1][0]-keys[i][0];v=(t-keys[i][0])/h
    return [a+(b-a)*v*v*(3-2*v)+h*v*(1-v)*((1-v)*tangent(i,j)-v*tangent(i+1,j)) for j,(a,b) in enumerate(zip(keys[i][1],keys[i+1][1]))]
def place(index,enter,t):
    keys=(ins if enter else outs)[index]
    x,y,lean,tilt,ar,br,al,bl,rx,ry,ra,lx,ly,la=sample(keys,t)
    aR=pt(rx,ry+contact('R',ra));aL=pt(lx,ly+contact('L',la))
    # Reach limit is solved at the pelvis. A planted shoe cannot move to satisfy a stride.
    pad=.02 if index==3 else 2
    x=min(max(x,aL.real-12-A-B+pad),aR.real+12+A+B-pad)
    for foot,off in [(aR,-12),(aL,12)]:
        maxZ=sqrt(max(.001,(A+B-(.02 if index==3 else .15))**2-(x+off-foot.real)**2))
        y=min(y,foot.imag+maxZ)
    hip=pt(x,y);shoulder=hip+D(lean)*H
    neckAngle=90+.55*(lean-90)-.18*(tilt+25)
    if index==3:
        # Let the cheek settle into the supporting hand.
        neckAngle-=2.0*max(0,min(1,(lean-118)/33))
    head=shoulder+D(neckAngle)*N
    # Supported thigh and shin rotate about their hinges. Swing the trailing
    # knee through extension on the airborne steps so its bend can reverse.
    def leg(side,offset,ankle,alpha,sign):
        base=hip+offset
        d=ankle-base
        delta=acos(max(-1,min(1,(A*A+abs(d)**2-B*B)/(2*A*abs(d)))))
        a1=angle(d)+sign*m.degrees(delta)
        knee=base+D(a1)*A
        return [('thigh.'+side,base,a1),('shin.'+side,knee,angle(ankle-knee)),('shoe.'+side,ankle,alpha)]
    rev=-1
    if index==0:
        switch=11 if enter else 13
        rev=1 if (enter and t>=switch) or (not enter and t<=switch) else -1
        if (enter and 10<t<=14) or (not enter and 10<=t<13):
            d=aR-hip+12
            w=.5+.5*m.cos((t-switch)*m.pi/4)
            # Leave the X target untouched, including on the landing.
            # The knee unwinds while the foot is still in the air.
            span=abs(d)+(A+B-abs(d))*w
            altitude=hip.imag-sqrt(max(0,span**2-d.real**2))
            aR=pt(rx,max(contact('R',ra)+min(3,ry),altitude))
    if index==3:
        # Change the bend at full extension, keeping the sole planted.
        rev=1 if (t>=3 if enter else t<=28) else -1
    right=leg('R',-12,aR,ra,rev)
    left=leg('L',12,aL,la,1)
    def arm(side,a,b):
        elbow=shoulder+D(a)*U
        return [('arm.'+side,shoulder,a),('fore.'+side,elbow,b),('hand.'+side,elbow+D(b)*F,b)]
    pose=right+left+[('spine',hip,lean),('neck',shoulder,neckAngle)]+arm('R',ar,br)+arm('L',al,bl)+[('head',head,tilt)]
    phase=keys[-1][0]-t if enter else t
    blink=(index in (3,4) and phase < (5 if enter else 3))
    for side in ('R','L'):
        closed=(blink and (index==3 or side=='R')) or (index==5 and 6<=t<=7)
        pose.append(('eye.'+side+('.shut' if closed else ''),head,tilt))
    return pose
