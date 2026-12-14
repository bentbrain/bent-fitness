from moves import *
import json
from pathlib import Path
def encode(pose):
    return [[n,round(z.real,3),round(z.imag,3),round(a,3)] for n,z,a in pose]
# Thirty frames per second. Allow more time for weight-bearing actions.
duration={'in':[21,25,18,44,20,23],'out':[23,16,17,44,16,22]}
def take(i,enter):
    key=('in' if enter else 'out')
    N=duration[key][i]
    end=(ins if enter else outs)[i][-1][0]
    return [encode(place(i,enter,k*end/N)) for k in range(N+1)]
actions={('in' if enter else 'out')+str(i):take(i,enter)for enter in (True,False)for i in range(6)}
data=dict(names=names,art={n:[[round(z.real,3),round(z.imag,3)]for z in pts] for n,pts in art.items()},actions=actions)
Path('Source/ink.json').write_text(json.dumps(data,separators=(',',':')))
