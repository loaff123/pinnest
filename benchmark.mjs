import {solve,study,replay,gridBaseline} from './engine.mjs'
import {examples} from './examples.mjs'
import {outputs,json} from './io.mjs'
import {cpus,platform,arch} from 'node:os'
const seed=17073
let state=seed
const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32)
const draw=(a,b)=>a+random()*(b-a)
const rounded=x=>Math.round(x*1e4)/1e4
function sample(i,n){
  const turn=draw(-.45,.45),a=turn*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  const angle=[[0,0],[-.5,.5],[-180,180],[-.2,.2],[-1,1],[-.5,.5]][i%6]
  const pairs=Array.from({length:n},(_,j)=>{
    const x=(j%6)*25,y=Math.floor(j/6)*35
    const err=j%4===2 ? .16 : .045
    const u=x*c-y*s+.13+draw(-err,err),v=x*s+y*c-.03+draw(-err,err)
    return ['P'+(j+1),x,y,rounded(u),rounded(v),6,rounded(6+draw(1.4,3.8)*err),.01]
  })
  return {angle,pairs}
}
function compare(input){
  const best=solve(input),grid=gridBaseline(input),refined=gridBaseline(input,true)
  const [a,b]=input.angle
  const nominal=replay(input,{tx:0,ty:0,angle:Math.max(a,Math.min(b,0))})
  if(best.status==='unresolved'||[grid,refined].some(g=>g.calls>6000||g.lower>best.upper+1e-9))throw Error(json(input))
  return {input,status:best.status,lower:best.lower,upper:best.upper,calls:best.evaluations,
    refined:refined.lower,refinedCalls:refined.calls,grid:grid.lower,gridCalls:grid.calls,ls:best.leastSquares.lower,nominal:nominal.lower}
}
function benchmark(){
  const records=[...Object.values(examples),...Array.from({length:120},(_,i)=>sample(i,4+i%9))].map(compare)
  const mean=key=>records.reduce((v,r)=>v+r[key],0)/records.length
  function deltas(key){
    const gap=records.map(r=>r.lower-r[key])
    return {mean_mm:mean('lower')-mean(key),min_mm:Math.min(...gap),max_mm:Math.max(...gap),
      minIndex:gap.indexOf(Math.min(...gap)),maxIndex:gap.indexOf(Math.max(...gap)),
      ties:gap.filter(v=>Math.abs(v)<=1e-5).length,
      positiveRescues:records.filter(r=>r.status==='fit'&&r[key]< -1e-9).length}
  }
  return {seed,count:records.length,meanCalls:mean('calls'),meanGridCalls:mean('gridCalls'),meanRefinedCalls:mean('refinedCalls'),
    nominal:deltas('nominal'),ls:deltas('ls'),grid:deltas('grid'),refined:deltas('refined'),records}
}
function stress(){
  const trials=[]
  for(let i=0;i<6;i++){
    const input=sample(i,24)
    if(i===4){
      input.angle=[-180,180]
      for(const row of input.pairs){row[3]=rounded(draw(-250,250));row[4]=rounded(draw(-250,250))}
    }
    const t=performance.now(),result=study(input)
    const size=Object.values(outputs(input,result)).reduce((n,s)=>n+Buffer.byteLength(s),0)
    const ms=performance.now()-t,rssKiB=process.resourceUsage().maxRSS
    if(ms>=5000||rssKiB>=320*1024||[result.solution,result.unbudgeted].some(r=>r.status==='unresolved'))throw Error(json(input))
    trials.push({input,ms,rssKiB,size,status:result.solution.status,calls:result.solution.evaluations,gap:result.solution.gap})
  }
  return {seed,node:process.version,cpu:cpus()[0].model,platform:platform(),arch:arch(),trials}
}
process.stdout.write(json(process.argv[2]==='--stress'?stress():benchmark()))
