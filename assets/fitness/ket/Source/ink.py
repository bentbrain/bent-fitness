"""Rigid paper parts. The signature outlines come from the approved vector master."""
import math as m, re
from pathlib import Path
def D(a):return complex(m.cos(m.radians(a)),m.sin(m.radians(a)))
def pt(x,y):return complex(x,y)
def angle(z):return m.degrees(m.atan2(z.imag,z.real))
def curves(svg):
    start=0j; segments=[]
    for op,data in re.findall(r'([MCL])([^MCLZ]+)',svg):
        nums=list(map(float,re.findall(r'-?[0-9]+(?:[.][0-9]+)?',data)))
        pts=[complex(x,-y) for x,y in zip(nums[::2],nums[1::2])]
        if op=='C': segments.append([start,*pts])
        start=pts[-1]
    return segments
ref=Path(__file__).with_name("Original.svg").read_text().split('<path')[-1].split(' d="')[1].split('"')[0]
C=curves(ref)
def bezel(p,a,b,q):
    n=max(6,round((abs(a-p)+abs(b-a)+abs(q-b))/2.2))
    return [p*(1-t)**3+3*a*t*(1-t)**2+3*b*t*t*(1-t)+q*t**3 for t in (j/n for j in range(n))]
def cut(segs,origin,theta,handles=None):
    pts=[]
    for i,j in segs:
        for p in C[i-1:j]:pts+=bezel(*p)
    end=C[segs[-1][1]-1][-1]
    if handles:pts+=bezel(end,*handles,pts[0])
    return [(p-origin)/D(theta) for p in pts]
cap=pt(794,-149)
art={'head':cut([(80,82),(1,8)],cap,0,[pt(775,-201),pt(797,-209)]),
     'eye.L':cut([(83,85)],cap,0),'eye.R':cut([(86,88)],cap,0),
     'hand.R':cut([(17,22)],pt(622,-230),-125,[pt(648,-196),pt(630,-189)]),
     'hand.L':cut([(69,74)],pt(925,-189),50,[pt(906,-222),pt(912,-235)]),
     'shoe.R':cut([(40,43)],pt(591,-335),-132,[pt(617,-360),pt(630,-335)]),
     'shoe.L':cut([(52,55)],pt(907,-370),43,[pt(896,-357),pt(879,-360)])}
def brush(length,start,end,seed,bulge=0,lean=0):
    # Pressure, nib variation and a subtle shake are fixed in bone space.
    points=[]
    for j in range(144):
        if j<48:
            t=j/48;x=t*length;y=start*(1-t)+end*t+bulge*m.sin(t*m.pi)
        elif j<72:
            a=m.pi*(j-48)/24;t=1;x=length+end*m.sin(a);y=end*m.cos(a)
        elif j<120:
            t=1-(j-72)/48;x=t*length;y=-start*(1-t)-end*t-bulge*m.sin(t*m.pi)
        else:
            t=0;a=m.pi*(j-120)/24;x=-start*m.sin(a);y=-start*m.cos(a)
        y+=lean*m.sin(m.pi*t)
        phase=j*2*m.pi/144
        width=1+.043*m.sin(5*phase+seed)+.025*m.sin(8*phase+seed*.6)+.013*m.sin(15*phase-seed)+.008*m.sin(21*phase+seed*2)
        points.append(pt(x+1.12*m.sin(phase*6+seed),y*width))
    return points
A=92;B=88;U=109;F=81;H=86;N=74
art['spine']=brush(H,25,31,1.7,-2,-6)
art['neck']=brush(N,23,21,1,-3,-1.4)
for j,side in enumerate(['.L','.R']):
    art['thigh'+side]=brush(A,21.5,18.3,j+1,-1.75,2 if j else 4)
    art['shin'+side]=brush(B,17.7,17,2*j+.2,-1.5,-2.7 if j else 2.0)
    art['arm'+side]=brush(U,19.5,17.7,4*j+.8,-2,-2 if j else -1.7)
    art['fore'+side]=brush(F,16.7,15.3,18*j+2,-.94,-1.7)
for e in ['eye.L','eye.R']:
    p=art[e];c=sum(p)/len(p)
    # Closed lid is a different drawing, exchanged on twos during blinks.
    art[e+'.shut']=[c+D(33)*pt(16*m.cos(t*.1),5.1*m.sin(t*.1)+5.5-7*m.cos(t*.1)**2) for t in range(63)]
def contact(side,a):
    return -min((p*D(a)).imag for p in art['shoe.'+side])
if __name__=='__main__':
    for side,ang in [('R',-180),('L',0)]:
        p=[z*D(ang) for z in art['shoe.'+side]];print(side,[round(f(k(q) for q in p),1)for k in (lambda z:z.real,lambda z:z.imag)for f in (min,max)])

# An ink edge is baked into each silhouette once. The profile follows the
# moving part and stays absolutely still during holds.
def ink_edge(points,seed):
    contour=[]
    for j,p in enumerate(points):
        q=points[(j+1)%len(points)]
        n=max(1,round(abs(p-q)/.93))
        contour.extend(p+(q-p)*(i/n) for i in range(n))
    result=[]
    for j,v in enumerate(contour):
        u=m.tau*j/len(contour)
        offset=0j
        for freq,amp in [(5,.83),(9,.61),(17,.54),(27,.28),(49,.20),(73,.115)]:
            offset+=amp*D(m.degrees(u*freq+seed*freq*1.53)*(-1 if freq in (9,17,49) else 1))
        result.append(v+.78*offset)
    return result
for idx,k in enumerate(art):
    if not k.startswith('eye.'):art[k]=ink_edge(art[k],idx+.42)
