// All lengths in millimetres. Positive angle rotates the pin plate CCW.
const rad=Math.PI/180, sq=x=>x*x
export const tolerance=1e-5, signGuard=1e-9
function need(ok,message){if(!ok)throw Error(message)}
function scalar(v,min,max){
  return typeof v==='number'&&v>=min&&v<=max&&Math.round(v*10000)/10000===v
}
export function validate(s){
  need(s&&Object.keys(s).length===2&&Object.hasOwn(s,'angle')&&Object.hasOwn(s,'pairs'),'Expected angle and pairs / 需要 angle 和 pairs')
  const {angle:a,pairs}=s
  need(Array.isArray(a)&&a.length===2&&scalar(a[0],-180,180)&&scalar(a[1],a[0],180),'Angle limits must increase within ±180° / 角度范围无效')
  need(Array.isArray(pairs)&&pairs.length>=2&&pairs.length<=24,'Use 2–24 pairs / 需要 2–24 对')
  const ids=new Set()
  for(const [i,p] of pairs.entries()){
    const msg='Row '+(i+1)+' / 第 '+(i+1)+' 行 · '
    need(Array.isArray(p)&&p.length===8,msg+'8 columns / 需要 8 列')
    need(typeof p[0]==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(p[0])&&!ids.has(p[0]),msg+'Invalid or duplicate ID / 编号无效或重复')
    ids.add(p[0])
    for(let k=1;k<=4;k++)need(scalar(p[k],-500,500),msg+'Coordinates ±500 mm / 坐标越界')
    for(let k=5;k<=6;k++)need(scalar(p[k],.0001,100),msg+'Diameter >0 to 100 mm / 直径越界')
    need(scalar(p[7],0,10),msg+'Allowance 0–10 mm / 预留量越界')
  }
}
// Diameters and allowances have at most four decimals. Subtract
// in 0.05 µm units so a zero budget remains exactly zero.
const units=v=>Math.round(v*10000)
const capacity=p=>(units(p[6])-units(p[5])-2*units(p[7]))/20000
function centres(pairs,angle){
  const c=Math.cos(angle*rad),s=Math.sin(angle*rad)
  return pairs.map(([,x,y,h,k])=>[h-(x*c-y*s),k-(x*s+y*c)])
}
function report(pairs,pose){
  const {tx,ty,angle}=pose
  const rows=centres(pairs,angle).map(([x,y],i)=>{
    const dx=tx-x,dy=ty-y,offset=Math.hypot(dx,dy),c=capacity(pairs[i])
    return {id:pairs[i][0],dx,dy,offset,capacity:c,margin:c-offset}
  })
  return {pose,rows,lower:Math.min(...rows.map(r=>r.margin)),
    rms:Math.sqrt(rows.reduce((s,r)=>s+sq(r.offset),0)/rows.length)}
}
export function replay(spec,pose){
  validate(spec)
  need(pose&&pose.angle>=spec.angle[0]&&pose.angle<=spec.angle[1]&&
    [pose.angle,pose.tx,pose.ty].every(Number.isFinite),'Invalid pose / 位姿无效')
  return report(spec.pairs,pose)
}
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length
export function leastSquares(spec){
  validate(spec)
  const {pairs,angle:[lo,hi]}=spec
  const [px,py,hx,hy]=[1,2,3,4].map(k=>mean(pairs.map(r=>r[k])))
  let dot=0,cross=0
  for(const [,x,y,u,v] of pairs){
    dot+=(x-px)*(u-hx)+(y-py)*(v-hy)
    cross+=(x-px)*(v-hy)-(y-py)*(u-hx)
  }
  const phase=Math.atan2(cross,dot)/rad
  const value=a=>dot*Math.cos(a*rad)+cross*Math.sin(a*rad)
  const angle=phase>=lo&&phase<=hi?phase:value(lo)>=value(hi)?lo:hi
  const d=centres(pairs,angle)
  return report(pairs,{angle,tx:mean(d.map(p=>p[0])),ty:mean(d.map(p=>p[1]))})
}

// At a trial reserve m the allowed translations are disks of radii c_i-m.
// Minimise the maximum squared distance minus squared radius. An optimum
// is in the convex hull of at most three equally tight disk centres.
// Enumerate supports by maximising the dual's weighted variance.
function powerCentre(d,r2){
  let score=-Infinity,weights
  for(let i=0;i<d.length;i++){
    if(-r2[i]>score){score=-r2[i];weights=[[i,1]]}
    const [x,y]=d[i]
    for(let j=0;j<i;j++){
      const a=d[j][0]-x,b=d[j][1]-y,n=a*a+b*b
      if(n===0)continue
      const u=(n+r2[i]-r2[j])/2
      const w=u/n
      if(w>0&&w<1&&u*w-r2[i]>score){
        score=u*w-r2[i];weights=[[i,1-w],[j,w]]
      }
      for(let k=0;k<j;k++){
        const e=d[k][0]-x,f=d[k][1]-y,det=a*f-b*e
        if(det===0)continue
        const v=(e*e+f*f+r2[i]-r2[k])/2
        const dx=(f*u-b*v)/det,dy=(a*v-e*u)/det
        const wj=(dx*f-dy*e)/det,wk=(dy*a-dx*b)/det,wi=1-wj-wk
        if(wi>0&&wj>0&&wk>0){
          const val=dx*dx+dy*dy-r2[i]
          if(val>score){score=val;weights=[[i,wi],[j,wj],[k,wk]]}
        }
      }
    }
  }
  let tx=0,ty=0,total=0
  for(const [i,w] of weights){total+=w;tx+=w*d[i][0];ty+=w*d[i][1]}
  return {tx:tx/total,ty:ty/total,weights}
}

// For fixed simplex weights the only angle-dependent term is
// -2*(dot*cos + cross*sin). Evaluate in residual coordinates to avoid
// cancellation when the two plates nearly coincide.
export function separation(pairs,reserve,{lo,hi,weights}){
  let dot=0,cross=0,penalty=0
  const total=weights.reduce((s,[,w])=>s+w,0)
  const terms=[]
  for(const [i,wi] of weights){
    const p=pairs[i]
    penalty+=wi/total*sq(capacity(p)-reserve)
    for(const [j,wj] of weights)if(j<i){
      const q=pairs[j],w=wi*wj/(total*total)
      const x=p[1]-q[1],y=p[2]-q[2],u=p[3]-q[3],v=p[4]-q[4]
      dot+=w*(x*u+y*v);cross+=w*(x*v-y*u)
      terms.push({w,x,y,u,v})
    }
  }
  function value(a){
    const co=Math.cos(a*rad),si=Math.sin(a*rad)
    let sum=0
    for(const {x,y,u,v,w} of terms)sum+=w*(sq(u-(co*x-si*y))+sq(v-(si*x+co*y)))
    return sum
  }
  let min=Math.min(value(lo),value(hi))
  const phase=Math.atan2(cross,dot)/rad
  if(phase>=lo&&phase<=hi)min=Math.min(min,value(phase))
  const guard=2e-12*(1+Math.sqrt(min)+Math.sqrt(penalty))+2e-14*(min+penalty)
  return min-penalty-guard
}

export function solve(spec,{budget=6000}={}){
  validate(spec)
  need(Number.isInteger(budget)&&budget>=0&&budget<=6000,'Invalid budget')
  const {pairs,angle:[a,b]}=spec
  const ls=leastSquares(spec)
  let best=ls,upper=Math.min(...pairs.map(capacity)),proof=null,evaluations=0
  const consider=p=>{if(p.lower>best.lower)best=p}
  function decide(m){
    const r2=pairs.map(p=>sq(capacity(p)-m))
    const cover=[],stack=[[a,b]]
    while(stack.length){
      if(evaluations>=budget)return null
      const [lo,hi]=stack.pop()
      const angle=(lo+hi)/2
      evaluations++
      const {tx,ty,weights}=powerCentre(centres(pairs,angle),r2)
      consider(report(pairs,{angle,tx,ty}))
      if(best.lower>=m-2e-7)return false
      const piece={lo,hi,weights}
      if(separation(pairs,m,piece)>0)cover.push(piece)
      else if(hi-lo<1e-12)return null
      else stack.push([angle,hi],[lo,angle])
    }
    return cover
  }
  let shifted=false
  while(upper-best.lower>tolerance&&evaluations<budget){
    const m=best.lower+(upper-best.lower)*(shifted ? .71 : .5)
    const cover=decide(m)
    if(cover===null){
      if(shifted)break
      shifted=true
      continue
    }
    shifted=false
    if(cover){upper=m;proof=cover}
  }
  const gap=upper-best.lower
  const status=gap>tolerance?'unresolved':best.lower>signGuard?'fit':upper< -signGuard?'interference':'boundary'
  return {...best,upper,gap,status,evaluations,proof,leastSquares:ls}
}

// Boundary of the translation set for ONE fixed rotation. A disk
// edge contributes only its arcs inside every other disk. Split at
// quarter turns to expose all x and y extrema without sampling.
const tau=2*Math.PI
const normalise=x=>(x%tau+tau)%tau
export function region(spec,angle){
  validate(spec)
  need(Number.isFinite(angle)&&angle>=spec.angle[0]&&angle<=spec.angle[1],'Angle outside range')
  const disks=centres(spec.pairs,angle).map(([x,y],i)=>({id:spec.pairs[i][0],x,y,r:capacity(spec.pairs[i])}))
  const arcs=[]
  const empty={disks,arcs,area:0,box:null}
  if(disks.some(d=>d.r<=0))return empty
  for(const [i,p] of disks.entries()){
    const cuts=[0,tau/4,tau/2,3*tau/4,tau]
    const constraints=[]
    let hidden=false
    for(const [j,q] of disks.entries()){
      if(i===j)continue
      const x=q.x-p.x,y=q.y-p.y,d=Math.hypot(x,y)
      if(!d&&p.r===q.r){
        if(j<i)hidden=true
        continue
      }
      // A tangency within a 1e-12 mm numerical guard has
      // no reliably resolvable positive area. Keep it off the map.
      if(d>=p.r+q.r-1e-12)return {disks,arcs:[],area:0,box:null}
      if(d<=q.r-p.r)continue
      if(d<=p.r-q.r){hidden=true;break}
      const centre=Math.atan2(y,x)
      const cosine=(d*d+(p.r-q.r)*(p.r+q.r))/(2*p.r*d)
      const half=Math.acos(Math.max(-1,Math.min(1,cosine)))
      cuts.push(normalise(centre-half),normalise(centre+half))
      constraints.push([centre,cosine])
    }
    if(hidden)continue
    cuts.sort((a,b)=>a-b)
    for(let j=1;j<cuts.length;j++){
      const start=cuts[j-1],end=cuts[j],mid=(start+end)/2
      if(end<=start||constraints.some(([c,v])=>Math.cos(mid-c)<v))continue
      const pt=a=>[p.x+p.r*Math.cos(a),p.y+p.r*Math.sin(a)]
      arcs.push({i,start,end,from:pt(start),to:pt(end)})
    }
  }
  if(!arcs.length)return empty
  const [x0,y0]=arcs[0].from
  let xmin=x0,xmax=x0,ymin=y0,ymax=y0,area=0
  for(const {i,start,end,from:[a,b],to:[c,d]} of arcs){
    xmin=Math.min(xmin,a,c);xmax=Math.max(xmax,a,c)
    ymin=Math.min(ymin,b,d);ymax=Math.max(ymax,b,d)
    const t=end-start
    area+=((a-x0)*(d-y0)-(b-y0)*(c-x0)+sq(disks[i].r)*(t-Math.sin(t)))/2
  }
  if(area<=1e-18)return {disks,arcs:[],area:0,box:null}
  return {disks,arcs,area,box:[xmin,ymin,xmax,ymax]}
}

export function study(spec){
  const solution=solve(spec)
  const nominal=report(spec.pairs,{angle:Math.min(spec.angle[1],Math.max(spec.angle[0],0)),tx:0,ty:0})
  const zeroBudget=spec.pairs.every(r=>r[7]===0)
  const raw=zeroBudget?solution:solve({...spec,pairs:spec.pairs.map(p=>[...p.slice(0,7),0])})
  const {lower,upper,status,pose}=raw
  const rotation=solution.lower>signGuard?Array.from({length:10},(_,j)=>
    rotationRoom(spec,solution.pose,solution.lower*j/10)).filter(Boolean):[]
  return {solution,nominal,rotation,unbudgeted:{lower,upper,status,pose},
    region:region(spec,solution.pose.angle)}
}

// The comparator uses the same fixed-angle primitive as solve(). It spends
// its budget on a grid, optionally refining around its current best.
// Neither strategy returns a certificate over unsampled angles.
export function gridBaseline(spec,refine=false){
  let best=leastSquares(spec),calls=0
  const {pairs,angle:[lo,hi]}=spec,cap=Math.min(...pairs.map(capacity))
  function attempt(angle){
    const d=centres(pairs,angle)
    let upper=cap
    for(let k=0;k<40&&upper-best.lower>1e-8;k++){
      const m=(upper+best.lower)/2
      const {tx,ty}=powerCentre(d,pairs.map(p=>sq(capacity(p)-m)))
      calls++
      const candidate=report(pairs,{angle,tx,ty})
      if(candidate.lower>best.lower)best=candidate
      if(candidate.lower<m)upper=m
    }
  }
  if(lo===hi)attempt(lo)
  else if(refine){
    let a=lo,b=hi
    for(let pass=0;pass<5;pass++){
      const step=(b-a)/28
      attempt(best.pose.angle)
      for(let j=0;j<29;j++)attempt(j===28?b:a+step*j)
      a=Math.max(lo,best.pose.angle-step)
      b=Math.min(hi,best.pose.angle+step)
    }
  }else{
    for(let j=0;j<150;j++)attempt(j===149?hi:lo+(hi-lo)*j/149)
  }
  return {lower:best.lower,pose:best.pose,calls}
}

// Local rotation tolerance around an attained pose, in degrees.
// Any additional translation with norm <= play costs play mm at each
// pair. Only the connected component containing pose.angle is returned.
export function rotationRoom(spec,pose,play=0){
  const fit=replay(spec,pose)
  need(Number.isFinite(play)&&play>=0,'Nonnegative translation error required')
  if(fit.lower-play<=signGuard)return null
  const {angle,tx,ty}=pose
  let [lo,hi]=spec.angle,lowStop=null,highStop=null
  const co=Math.cos(angle*rad),si=Math.sin(angle*rad)
  for(const row of spec.pairs){
    const [id,px,py,hx,hy]=row
    const x=px*co-py*si,y=px*si+py*co,u=hx-tx,v=hy-ty
    const a=Math.hypot(px,py),b=Math.hypot(u,v),r=capacity(row)-play
    // Resolve equality at the farthest position to 1e-12 mm.
    if(!a||!b||a+b<=r+1e-12)continue
    // The half-angle formula avoids acos close to one.
    const num=(r-Math.abs(a-b))*(r+Math.abs(a-b))
    const den=(a+b-r)*(a+b+r)
    const half=2*Math.atan2(Math.sqrt(Math.max(0,num)),Math.sqrt(den))/rad
    const phase=angle+Math.atan2(x*v-y*u,x*u+y*v)/rad
    if(phase-half>lo){lo=phase-half;lowStop=id}
    if(phase+half<hi){hi=phase+half;highStop=id}
  }
  return {play,lo,hi,lowStop,highStop,symmetric:Math.max(0,Math.min(angle-lo,hi-angle))}
}
