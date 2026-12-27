import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validate,solve,study,region,rotationRoom,gridBaseline,replay,leastSquares,separation,tolerance} from './engine.mjs'
import {decimal,fromCSV,toCSV,json,parse,outputs} from './io.mjs'
import {examples} from './examples.mjs'
const {plate,locked,tripod,skew,turn,touch,board}=examples
const near=(a,b,e=1e-10)=>assert.ok(Math.abs(a-b)<=e,JSON.stringify({a,b,e}))
const check=(r,v)=>assert.ok(r.lower<=v+1e-10&&r.upper>=v-1e-10&&r.gap<=tolerance)
const fixed=(points)=>({angle:[0,0],pairs:points.map(([x,y,r],j)=>['A'+j,0,0,x,y,2,2+2*r,0])})
test('all examples and CSV round trips',()=>{
  for(const [name,s] of Object.entries(examples)){
    assert.deepEqual(parse(readFileSync('examples/'+name+'.json','utf8')),s)
    assert.deepEqual(fromCSV(toCSV(s).replaceAll('\n','\r\n'),s.angle),s)
    const r=study(s)
    assert.deepEqual(JSON.parse(outputs(s,r)['solution.json']),r.solution)
    assert.deepEqual(replay(s,r.solution.pose).rows,r.solution.rows)
  }
})
test('input constraints, types and precision',()=>{
  for(const v of [null,0,[],{},Object.create(plate),{...plate,x:0}])assert.throws(()=>validate(v))
  for(const angle of [null,[1],[2,1],[-Infinity,1],[1,181],[0,.00001],['0',1]])assert.throws(()=>validate({...plate,angle}))
  for(const pairs of [[plate.pairs[0]],Array(25).fill(plate.pairs[0]),new Array(4)])assert.throws(()=>validate({...plate,pairs}))
  for(const [i,v] of [[0,'B'],[0,'=1+2'],[0,'1bad'],[0,'A'.repeat(17)],[1,501],[2,null],[3,NaN],[4,1.00001],[5,-1],[6,0],[7,10.01]]){
    const s=structuredClone(plate)
    s.pairs[0][i]=v
    assert.throws(()=>validate(s))
  }
})
test('malformed, oversized, duplicate and escaped JSON keys',()=>{
  const base=json(plate)
  for(const x of ['','[]',base+'z',base+' '.repeat(16384),base.replace('{','{"angle":0,'),base.replace('{','{"a\\u006egle":0,'),base.replace('-0.3','-3e-1'),base.replace('-0.3','-0.30000')])assert.throws(()=>parse(x))
})
test('CSV grammar and formula rejection',()=>{
  for(const t of ['1.00001','+2','2E0','Infinity','0x8',''])assert.throws(()=>decimal(t))
  const raw=toCSV(plate)
  for(const t of ['id',raw.replace('A,','+SUM,'),raw.replace('A,','A,,')])assert.throws(()=>fromCSV(t))
})
test('six pins fit together where least squares and a locked axis fail',()=>{
  const r=study(plate)
  assert.equal(r.solution.status,'fit')
  assert.ok(r.solution.leastSquares.lower<-.018&&r.solution.lower>.032)
  assert.equal(solve(locked).status,'interference')
  near(r.unbudgeted.lower-r.solution.lower,.01)
})
test('complete interval cover with positive separations',()=>{
  for(const spec of Object.values(examples)){
    const r=solve(spec)
    if(!r.proof)continue
    let cursor=spec.angle[0]
    for(const p of r.proof){
      assert.equal(p.lo,cursor)
      assert.ok(p.hi>=cursor&&p.weights.length<=3)
      assert.ok(separation(spec.pairs,r.upper,p)>0)
      cursor=p.hi
    }
    assert.equal(cursor,spec.angle[1])
  }
})
test('three disks can conflict although every pair overlaps',()=>{
  assert.equal(solve(tripod).status,'interference')
  for(const row of tripod.pairs)assert.ok(solve({...tripod,pairs:tripod.pairs.filter(p=>p!==row)}).lower>0)
})
test('unrestricted rotation and bounded endpoint',()=>{
  check(solve(turn),.18)
  assert.equal(leastSquares(turn).pose.angle,90)
  const s={...turn,angle:[-20,45]}
  near(leastSquares(s).pose.angle,45)
  check(solve(s),.18-30*Math.sin(Math.PI/8))
})
test('identity, tangency and negative radius budget',()=>{
  check(solve(touch),0)
  assert.equal(solve(touch).status,'boundary')
  const s=fixed([[0,0,1],[0,0,1]])
  s.pairs[0][6]=1.5
  check(solve(s),-.25)
  assert.equal(region(s,0).area,0)
})
test('proper rotation excludes mirror alignment',()=>{
  const pairs=[['X',0,0,0,0,4,4.2,0],['Y',20,0,20,0,4,4.2,0],['Z',0,20,0,-20,4,4.2,0]]
  assert.equal(solve({angle:[-180,180],pairs}).status,'interference')
})
test('budget exhaustion does not assert a geometric decision',()=>{
  const r=solve(plate,{budget:1})
  assert.equal(r.status,'unresolved')
  assert.ok(r.gap>tolerance&&r.lower<=solve(plate).upper)
  assert.throws(()=>solve(plate,{budget:6001}))
})
test('invariant to labels and order',()=>{
  near(solve(plate).lower,solve({...plate,pairs:[...plate.pairs].reverse()}).lower,tolerance)
})
test('uniform diameter increase adds half the amount to the optimum',()=>{
  const copy=structuredClone(skew)
  for(const row of copy.pairs)row[6]=Math.round((row[6]+.1)*1000)/1000
  near(solve(copy).lower-solve(skew).lower,.05,tolerance)
})
test('fixed-angle disk, duplicate disk, containment and tangent',()=>{
  near(region(fixed([[0,0,1],[0,0,1],[.25,0,2]]),0).area,Math.PI)
  near(region(fixed([[0,0,1],[0,0,2]]),0).area,Math.PI)
  assert.equal(region(touch,0).area,0)
  assert.equal(region(tripod,0).area,0)
  assert.throws(()=>region(locked,1))
})
test('near-coincident disk centres after a quarter turn count once',()=>{
  const s={angle:[90,90],pairs:[['A',0,0,0,0,2,4,0],['B',1,0,0,1,2,4,0]]}
  near(region(s,90).area,Math.PI)
  near(region(turn,90).area,Math.PI*.18**2)
})
test('decimal cancellation at zero clearance',()=>{
  const pairs=[['A',0,0,0,0,4,4.2,.1],['B',1,0,1,0,4,4.2,.1]]
  const r=study({angle:[0,0],pairs})
  assert.equal(r.solution.upper,0)
  assert.equal(r.region.area,0)
})
test('analytic lens area and bounding rectangle',()=>{
  const r=region(fixed([[0,0,1],[1,0,1]]),0)
  near(r.area,2*Math.PI/3-Math.sqrt(3)/2)
  r.box.forEach((x,i)=>near(x,[0,-Math.sqrt(.75),1,Math.sqrt(.75)][i]))
})
test('all arc endpoints obey all disk constraints',()=>{
  for(const spec of [plate,turn,board]){
    const {disks,arcs}=study(spec).region
    for(const arc of arcs)for(const [x,y] of [arc.from,arc.to]){
      for(const d of disks)assert.ok(Math.hypot(x-d.x,y-d.y)<=d.r+1e-10)
    }
  }
})
test('tight input requires full-precision replay',()=>{
  const s={angle:[165.2578,165.2578],pairs:[['A',0,0,0,0,4,6.2626,0],['B',-20.0195,-348.9369,108.073,323.0854,4,20.2788,0]]}
  const r=solve(s)
  assert.ok(r.lower>0&&r.lower<1e-6)
  const {angle,tx,ty}=r.pose
  assert.ok(replay(s,{angle,tx:+tx.toFixed(5),ty:+ty.toFixed(5)}).lower<0)
})
test('invalid poses are rejected',()=>{
  for(const v of [null,{}, {angle:0,tx:0,ty:NaN},{angle:2,tx:0,ty:0}])assert.throws(()=>replay(plate,v))
})
test('uniform and refined grids use the common evaluation cap',()=>{
  for(const spec of Object.values(examples))for(const refine of [false,true]){
    const g=gridBaseline(spec,refine)
    assert.ok(g.calls<=6000&&g.lower<=solve(spec).upper+1e-9)
    near(replay(spec,g.pose).lower,g.lower)
  }
})
test('600 seeded two-pin exact comparisons including endpoint angles',()=>{
  let seed=5229
  const int=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n
  for(let j=0;j<600;j++){
    const c1=(int(20)-3)/2,c2=(int(20)-3)/2
    const a=int(120)-60,b=int(120)-60,x=int(120)-60,y=int(120)-60
    const lo=int(360)-180,hi=lo+int(181-lo)
    const s={angle:[lo,hi],pairs:[['A',0,0,0,0,4,4+2*c1,0],['B',a,b,x,y,4,4+2*c2,0]]}
    const theta=Math.atan2(a*y-b*x,a*x+b*y)*180/Math.PI
    const dist=t=>Math.hypot(x-a*Math.cos(t)+b*Math.sin(t),y-a*Math.sin(t)-b*Math.cos(t))
    const d=theta>=lo&&theta<=hi?Math.abs(Math.hypot(x,y)-Math.hypot(a,b)):Math.min(dist(lo*Math.PI/180),dist(hi*Math.PI/180))
    check(solve(s),Math.min(c1,c2,(c1+c2-d)/2))
  }
})
test('coupled play changes which pair limits a turn',()=>{
  const {pose}=solve(plate)
  const a=rotationRoom(plate,pose),b=rotationRoom(plate,pose,.02)
  assert.equal(a.lowStop,'C')
  assert.equal(b.lowStop,'D')
  assert.ok(b.lo>a.lo&&b.hi<a.hi)
  near(b.symmetric,.0092264915,1e-9)
  assert.equal(rotationRoom(plate,pose,.04),null)
  assert.throws(()=>rotationRoom(plate,pose,-1))
  for(const angle of [b.lo,b.hi])near(replay(plate,{...pose,angle}).lower,.02)
})
test('origin pin, stationary target and restricted rotation',()=>{
  const spec={angle:[-10,25],pairs:[['A',0,0,0,0,2,4,0],['B',.5,0,0,0,2,4,0]]}
  const pose={angle:0,tx:0,ty:0}
  const r=rotationRoom(spec,pose)
  assert.deepEqual([r.lo,r.hi,r.lowStop,r.highStop],[-10,25,null,null])
})
test('a disconnected angle interval across the seam is not merged',()=>{
  const spec={angle:[-180,180],pairs:[['A',0,0,0,0,2,4,0],['B',20,0,-20,0,2,4,0]]}
  const p=rotationRoom(spec,{angle:-180,tx:0,ty:0})
  assert.equal(p.lo,-180)
  near(p.hi,-180+360/Math.PI*Math.asin(1/40))
  assert.equal(p.symmetric,0)
})
test('scan and bisect rotation stops without the angular formula',()=>{
  let seed=544
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32)
  const rnd=v=>Math.round(v*1e4)/1e4
  for(let i=0;i<120;i++){
    const centre=rand()*300-150
    const pose={angle:centre,tx:rand(),ty:rand()}
    const a=centre*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
    const pairs=Array.from({length:6},(_,j)=>{
      const x=rnd(25+rand()*60),y=rnd(rand()*40)
      return ['P'+j,x,y,rnd(x*c-y*s+pose.tx+.02*rand()),rnd(x*s+y*c+pose.ty+.02*rand()),6,6.2,.01]
    })
    const spec={angle:[rnd(centre-rand()),rnd(centre+rand())],pairs}
    const play=i%2 ? .04 : 0
    const r=rotationRoom(spec,pose,play)
    for(const [stop,bound] of [[r.lo,spec.angle[0]],[r.hi,spec.angle[1]]]){
      let prev=centre,expected=bound
      for(let k=1;k<=128;k++){
        let next=k===128?bound:centre+k*(bound-centre)/128
        if(replay(spec,{...pose,angle:next}).lower<play){
          for(let j=0;j<45;j++){
            const m=(prev+next)/2
            if(replay(spec,{...pose,angle:m}).lower<play)next=m
            else prev=m
          }
          expected=prev
          break
        }
        prev=next
      }
      near(stop,expected,1e-7)
    }
  }
})
test('exact tangency at the farthest orientation leaves the full arc connected',()=>{
  const s={angle:[-180,180],pairs:[['A',.1,0,-.2,0,2,2.6,0],['B',-.1,0,.2,0,2,2.6,0]]}
  const r=study(s).rotation[0]
  assert.deepEqual([r.lo,r.hi],[-180,180])
  const narrow=rotationRoom(s,solve(s).pose,.0001)
  assert.ok(narrow.lo>0&&narrow.hi===180)
})
