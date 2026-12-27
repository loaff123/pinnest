"""Check the fixed-orientation translation area by independent vertical slices."""
from math import cos, sin, sqrt, radians, hypot
from pathlib import Path
from random import Random
import subprocess
import json
from scipy.integrate import quad

SEED = 44716

def integrate(job):
    theta = radians(job["angle"][0])
    c,s = cos(theta),sin(theta)
    disks = [(u-x*c+y*s,v-y*c-x*s,(hole-pin)/2-allowance)
             for _,x,y,u,v,pin,hole,allowance in job["pairs"]]
    left = max(x-r for x,y,r in disks)
    right = min(x+r for x,y,r in disks)
    if left>=right:
        return 0.
    # Partition at all circle intersections. Between these the upper
    # and lower envelopes each follow one smooth semicircle.
    cuts = {left,right}
    for j,(x,y,r) in enumerate(disks):
        for u,v,q in disks[:j]:
            d = hypot(x-u,y-v)
            if not abs(r-q)<d<r+q:
                continue
            a = (r*r-q*q+d*d)/(2*d)
            half = sqrt(max(0,r*r-a*a))
            for sign in (-1,1):
                t = x+(a*(u-x)+sign*half*(y-v))/d
                if left<t<right:
                    cuts.add(t)

    def height(z):
        top,bot = float('inf'),-float('inf')
        for x,y,r in disks:
            v = sqrt(max(0,r*r-(z-x)**2))
            top,bot = min(top,y+v),max(bot,y-v)
        return max(0,top-bot)

    cuts = sorted(cuts)
    return sum(quad(height,a,b,epsabs=1e-12,epsrel=1e-10)[0]
               for a,b in zip(cuts,cuts[1:]))


def main():
    rng = Random(SEED)
    jobs = []
    for i in range(96):
        a = round(rng.uniform(-175,175),4)
        c,s = cos(radians(a)),sin(radians(a))
        rows = []
        for j in range(2+i%12):
            x,y = rng.randint(-70,70),rng.randint(-70,70)
            radius = rng.uniform(.1,.4)
            width = [.03,.12,.23,.7][i%4]
            u = c*x-s*y+1+rng.uniform(-width,width)
            v = s*x+c*y+2+rng.uniform(-width,width)
            rows.append(['P'+str(j),x,y,round(u,4),round(v,4),4,round(4+2*radius,4),0])
        jobs.append(dict(angle=[a,a],pairs=rows))
    script = """import {readFileSync} from 'node:fs'
import {region} from './engine.mjs'
console.log(JSON.stringify(JSON.parse(readFileSync(0,'utf8')).map(s=>region(s,s.angle[0]).area)))"""
    actual = json.loads(subprocess.check_output(['node','--input-type=module','-e',script],
                        cwd=Path(__file__).parent,text=True,input=json.dumps(jobs)))
    target = list(map(integrate,jobs))
    errors = [abs(x-y) for x,y in zip(actual,target,strict=True)]
    if not max(errors)<1e-9 or min(target)!=0 or max(target)<=0:
        raise AssertionError((max(errors),errors.index(max(errors))))
    print(json.dumps(dict(seed=SEED,cases=len(jobs),zero=target.count(0),
                          max_error_mm2=float(format(max(errors),'.3g')))))

if __name__=='__main__':
    main()
