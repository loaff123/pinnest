import {examples} from './examples.mjs'
import {region,replay,signGuard,rotationRoom} from './engine.mjs'
import {decimal,fromCSV,toCSV,parse,maxBytes,outputs} from './io.mjs'

const el=id=>document.getElementById(id)
const put=(id,text)=>{el(id).textContent=text}
const fmt=(n,k=3)=>Math.abs(n)<.5*10**(-k)?(0).toFixed(k):n.toFixed(k)
const micro=(v,k=2)=>Math.abs(v)>signGuard&&Math.abs(v*1000)<.5*10**(-k)
  ?(v*1000).toPrecision(3):fmt(v*1000,k)
const sign=n=>n>signGuard?'positive':n< -signGuard?'negative':''
const tr=(en,cn)=>zh?cn:en
let zh=false,spec=examples.plate,result,selected=0,probe,mode='best',all=false,lens,scale
let version=0,ready=false,readID=0
const labels={plate:['Six-pin fixture','六销夹具'],locked:['Rotation locked','禁止旋转'],skew:['Shifted hole C','孔 C 偏移'],
  tripod:['Three-way conflict','三对冲突'],board:['Board fixture','板件夹具'],turn:['Quarter turn','旋转九十度'],touch:['Just touching','恰好接触'],custom:['Your input','自定义输入']}
const states={fit:['Fits','可装入'],interference:['Interference','存在干涉'],boundary:['Near contact','临界待定'],unresolved:['Unresolved','尚未求定']}
const state=s=>tr(...states[s])
for(const n of document.querySelectorAll('[data-zh]'))n.dataset.en=n.textContent
function language(){
  document.documentElement.lang=zh?'zh-CN':'en'
  document.title=tr('PinNest · Assembly clearance','PinNest · 装配间隙')
  put('lang',tr('简体中文','English'))
  for(const n of document.querySelectorAll('[data-zh]'))n.textContent=zh?n.dataset.zh:n.dataset.en
  const choice=el('preset').value||'plate'
  el('preset').replaceChildren(...Object.entries(labels).filter(([k])=>k!=='custom'||choice==='custom').map(([k,v])=>new Option(tr(...v),k)))
  el('preset').value=choice
  el('preset').ariaLabel=tr('Example','示例')
  el('plot').ariaLabel=tr('Allowable translations in millimetres','允许的平移范围，单位毫米')
  el('layout').ariaLabel=tr('Hole layout','孔心布局')
  if(ready)render()
}
el('lang').onclick=()=>{zh=!zh;language()}
const worker=new Worker('./worker.mjs',{type:'module'})
function start(s){
  spec=s
  readID++
  ready=false
  el('input').hidden=true
  put('notice',tr('Computing bounds…','正在求解上下界…'))
  el('metrics').setAttribute('aria-busy','true')
  for(const n of document.querySelectorAll('.grid button,#downloads button,#interval'))n.disabled=true
  worker.postMessage({spec,id:++version})
}
worker.onmessage=({data:{result:r,id,error}})=>{
  if(id!==version)return
  if(error){put('notice',error);return}
  ready=true
  result=r
  selected=0
  all=false
  mode='best'
  el('play').value='0'
  lens=r.region
  probe=r.solution
  el('metrics').setAttribute('aria-busy','false')
  for(const n of document.querySelectorAll('.grid button,#downloads button,#interval'))n.disabled=false
  put('notice','')
  el('interval').replaceChildren()
  render()
}
worker.onerror=()=>put('notice','Load the static site over HTTP. / 请通过 HTTP 服务打开网页。')
el('preset').onchange=e=>{
  const key=e.target.value
  if(key==='custom')return
  el('preset').querySelector('[value=custom]')?.remove()
  start(examples[key])
}
function writeForm(s){
  el('lo').value=s.angle[0];el('hi').value=s.angle[1]
  el('data').value=toCSV(s)
  put('problem','')
}
el('edit').onclick=()=>{readID++;writeForm(spec);el('input').hidden=false;el('lo').focus()}
el('cancel').onclick=()=>{readID++;el('input').hidden=true;el('edit').focus()}
el('restore').onclick=()=>{readID++;writeForm(spec)}
el('lock').onclick=()=>{readID++;el('lo').value=el('hi').value='0'}
const angles=()=>[decimal(el('lo').value),decimal(el('hi').value)]
el('form').oninput=()=>{readID++;put('problem','')}
el('form').onsubmit=e=>{
  e.preventDefault()
  try{
    const s=fromCSV(el('data').value,angles())
    if(!el('preset').querySelector('[value=custom]'))el('preset').add(new Option(tr(...labels.custom),'custom'))
    el('preset').value='custom'
    start(s)
    el('edit').focus()
  }catch(err){put('problem',err.message)}
}
el('load').onclick=()=>el('file').click()
el('file').onchange=async e=>{
  const f=e.target.files[0]
  if(!f)return
  e.target.value=''
  const id=++readID
  try{
    if(f.size>maxBytes)throw Error('16 KiB limit / 文件过大')
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
    if(id!==readID)return
    writeForm(/\.csv$/i.test(f.name)?fromCSV(text,angles()):parse(text))
    put('problem',tr('Loaded locally. Review angles and apply to solve.','已读入。请核对角度，应用后求解。'))
  }catch(err){if(id===readID)put('problem',err.message)}
}
for(const b of document.querySelectorAll('#downloads button')){
  b.onclick=()=>{
    if(!ready)return
    const name=b.textContent
    const file=new Blob([outputs(spec,result)[name]],{type:name.endsWith('.csv')?'text/csv':'application/json'})
    const a=document.createElement('a')
    a.download=name;a.href=URL.createObjectURL(file);a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  }
}

function table(headers,rows){
  return '<table><thead><tr>'+headers.map(t=>'<th scope="col">'+t+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
}
function metrics(){
  const r=result.solution,{angle,tx,ty}=r.pose
  put('exact',JSON.stringify(r.pose))
  const precise=Math.abs(r.lower)<.0001
  const cards=[
    [state(r.status),micro(r.lower)+' µm',r.status==='unresolved'?tr('Attained margin','已达到的余量'):tr('Best worst-case margin','最优位置的最小余量')],
    [tr('Plate rotation','销板转角'),fmt(angle,precise?11:6)+'°',spec.angle.join('° … ')+'°'],
    [tr('Translation · mm','平移 · 毫米'),'X '+fmt(tx,precise?10:5),'Y '+fmt(ty,precise?10:5)]]
  el('metrics').className=r.status
  el('metrics').innerHTML=cards.map(([a,b,c])=>`<div>${a}<b>${b}</b><small>${c}</small></div>`).join('')
  put('source',spec===examples.board?tr('Board example · Raspberry Pi 4 nominal 58 × 49 mm pitch and Ø2.75 mm holes. Synthetic pins, allowances and angle limits.','板件示例 · 采用树莓派 4 标称 58 × 49 毫米孔距和 2.75 毫米孔径。销位、预留量和角度范围为合成数据。'):'')
  put('size',spec.pairs.length+tr(' pairs · µm',' 对 · 微米'))
  put('gap',tr('Bound gap ','上下界之差 ')+micro(r.gap,5)+' µm')
  const hint={fit:tr('Every pair has positive clearance.','每一对都有正余量。'),
    interference:tr('Even the upper bound is negative.','最优上界仍为负。'),
    boundary:tr('The sign is uncertain at this precision.','此精度下无法确定正负。'),
    unresolved:tr('Search budget reached. Treat as inconclusive.','未在预算内收敛，结论待定。')}
  put('explain',tr('Global margin between ','全局最优余量介于 ')+micro(r.lower,6)+tr(' and ',' 与 ')+micro(r.upper,6)+' µm. '+hint[r.status]+
    tr(' The figures are numerical bounds for these inputs. Display precision does not describe measurement quality.',' 上下界只针对这组输入。显示位数不能代表测量精度。'))
  el('compare').innerHTML=table([tr('Pose','位置'),'µm'],[
    [tr('Nominal','初始位置'),result.nominal.lower],
    [tr('Least squares','最小二乘'),r.leastSquares.lower],
    [tr('Maximise minimum','最大化最小余量'),r.lower],
    [tr('Re-fit without allowances','不计预留量重新求解'),result.unbudgeted.lower]
  ].map(([name,v])=>[name,`<span class="${sign(v)}">${micro(v,4)}</span>`]))
  const proof=r.proof
  el('witness').hidden=!proof
  put('proof',proof?tr(`${proof.length} intervals cover the angle limits. For each one, a weighted spread of required translations rules out the upper margin.`,
    `共 ${proof.length} 个区间覆盖整个角度范围。各区间内所需平移量的加权离散程度排除了达到上界的可能。`):
    tr('The smallest radius difference after allowance bounds every pose.','扣除预留量后的最小半径差给出全局上界。'))
  if(proof){
    const idx=el('interval').selectedIndex
    el('interval').replaceChildren(...proof.map(({lo,hi},i)=>new Option(`${i+1} · ${lo}° … ${hi}°`,i)))
    el('interval').selectedIndex=idx>=0?idx:Math.max(0,proof.findIndex(p=>p.lo<=angle&&p.hi>=angle))
  }
  witnesses()
}
function witnesses(){
  const p=result.solution.proof?.[el('interval').selectedIndex]
  put('weights',p?p.lo+'° … '+p.hi+'° · '+tr('Weights · ','权重 · ')+p.weights.map(([i,w])=>spec.pairs[i][0]+' '+fmt(w,5)).join(' / '):'')
}
el('interval').onchange=()=>{if(ready)witnesses()}

function layout(){
  const elmt=el('layout'),w=elmt.clientWidth,h=elmt.clientHeight
  if(w<80||h<80)return
  const xs=spec.pairs.map(p=>p[3]),ys=spec.pairs.map(p=>p[4])
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys)
  const k=Math.min((w-84)/Math.max(x1-x0,.001),(h-56)/Math.max(y1-y0,.001))
  const pts=xs.map((x,i)=>[w/2+(x-(x0+x1)/2)*k,h/2-(ys[i]-(y0+y1)/2)*k])
  const order=pts.map((_,i)=>i).filter(i=>i!==selected).concat(selected)
  let body=`<rect x="${pts.reduce((l,p)=>Math.min(l,p[0]),w)-20}" y="${(h-(y1-y0)*k)/2-20}" width="${(x1-x0)*k+40}" height="${(y1-y0)*k+40}" fill="#dce6ee" stroke="#9eb2c2" rx="8"/>`
  for(const i of order){
    const [x,y]=pts[i],id=spec.pairs[i][0]
    const tight=probe.rows[i].margin< -signGuard
    const color=i===selected?'#d57b15':tight?'#b53d07':'#176554'
    const right=x<w/2
    const canLabel=id.length<=3&&pts.every(([a,b],j)=>j===i||Math.abs(a-x)>49||Math.abs(b-y)>20)
    body+=`<circle cx="${x}" cy="${y}" r="8" fill="white" stroke="${color}" stroke-width="3"/>`
    if(canLabel)body+=`<text x="${x+(right?14:-14)}" y="${y+4}" text-anchor="${right?'start':'end'}" font-size="12" font-weight="600" fill="#122c42">${id}</text>`
  }
  elmt.innerHTML=body
}
function rows(){
  const focused=el('pairs').contains(document.activeElement)
  el('pairs').innerHTML=table([tr('Pair','编号'),tr('Limit','上限'),tr('Offset','偏移'),tr('Margin','余量')],probe.rows.map(r=>
    [`<button>${r.id}</button>`,micro(r.capacity),micro(r.offset),`<span class="${sign(r.margin)}">${micro(r.margin)}</span>`]))
  el('pairs').querySelectorAll('button').forEach((b,i)=>{
    b.setAttribute('aria-pressed',String(i===selected))
    if(i===selected)b.closest('tr').className='active'
    b.onclick=()=>{if(ready){selected=i;draw();layout();rows()}}
  })
  if(focused)el('pairs').querySelectorAll('button')[selected].focus({preventScroll:true})
  const {id,dx,dy}=probe.rows[selected]
  put('focusInfo',id+' · ΔX '+micro(dx)+' µm · ΔY '+micro(dy)+' µm')
}
function draw(){
  if(!ready)return
  const svg=el('plot'),w=svg.clientWidth,h=svg.clientHeight
  if(w<120||h<120)return
  const {disks,area}=lens
  const left=56,right=w-14,top=15,base=h-30
  const {tx,ty}=activePose()
  let xmin=tx,xmax=tx,ymin=ty,ymax=ty
  for(const d of disks){
    const r=Math.max(0,d.r)
    xmin=Math.min(xmin,d.x-r);xmax=Math.max(xmax,d.x+r)
    ymin=Math.min(ymin,d.y-r);ymax=Math.max(ymax,d.y+r)
  }
  const ww=right-left,hh=base-top
  const midX=(left+right)/2,midY=(top+base)/2
  const ox=all?(xmin+xmax)/2:tx,oy=all?(ymin+ymax)/2:ty
  const extent=Math.max(.00005,Math.min(...disks.map(d=>Math.hypot(tx-d.x,ty-d.y)+Math.abs(d.r))),
    Math.abs(active().lower)*1.3)
  const k=all ? .89*Math.min(ww/Math.max(.0001,xmax-xmin),hh/Math.max(.0001,ymax-ymin)):Math.min(ww,hh)/2.5/extent
  const X=x=>midX+(x-ox)*k,Y=y=>midY-(y-oy)*k
  scale={left,top,right,base,xx:x=>ox+(x-midX)/k,yy:y=>oy-(y-midY)/k}
  const tick=Math.max(54,Math.min(w/4,85))/k
  const unit=10**Math.floor(Math.log10(tick))
  const step=[1,2,2.5,5,10].find(t=>t*unit>=tick-1e-14)*unit
  const digits=Math.min(7,Math.max(0,1-Math.floor(Math.log10(step))))
  const gridLabels=[]
  let body=`<defs><clipPath id="frame"><rect x="${left}" width="${ww}" y="${top}" height="${hh}"/></clipPath>`
  const circle=(d,props='')=>`<circle cx="${X(d.x)}" cy="${Y(d.y)}" r="${Math.max(0,d.r*k)}" ${props}/>`
  disks.forEach((d,i)=>body+=`<clipPath id="mask${i}">${circle(d)}</clipPath>`)
  body+='</defs><g clip-path="url(#frame)">'
  for(let n=Math.ceil(scale.xx(left)/step);n*step<=scale.xx(right);n++){
    const x=X(n*step)
    body+=`<path d="M${x} ${top}V${base}" stroke="#d3e0e8"/>`
    if(x<w-26)gridLabels.push(`<text text-anchor="middle" x="${x}" y="${base+18}">${fmt(n*step,digits)}</text>`)
  }
  for(let n=Math.ceil(scale.yy(base)/step);n*step<=scale.yy(top);n++){
    const y=Y(n*step)
    body+=`<path d="M${left} ${y}H${right}" stroke="#d3e0e8"/>`
    gridLabels.push(`<text text-anchor="end" x="${left-5}" y="${y+4}">${fmt(n*step,digits)}</text>`)
  }
  if(area>0){
    body+=disks.map((_,i)=>`<g clip-path="url(#mask${i})">`).join('')+
      `<rect width="${w}" height="${h}" fill="#71d9b0"/>`+'</g>'.repeat(disks.length)
  }
  const order=disks.map((_,i)=>i).filter(i=>i!==selected).concat(selected)
  for(const i of order){
    const d=disks[i],x=X(d.x),y=Y(d.y)
    const color=i===selected?'#104e91':'#5b7890'
    body+=circle(d,`fill="none" stroke="${color}" stroke-width="${i===selected?2.8:1.25}"`)
    body+=`<path d="M${x-4} ${y}h8M${x} ${y-4}v8" stroke="${color}" stroke-width="1.4"/>`
  }
  const p=disks[selected],x=X(p.x),y=Y(p.y)
  if(x>=left&&x<=right&&y>=top&&y<=base){
    const width=Math.min(ww,12+p.id.length*7.5)
    const pos=Math.max(left,Math.min(right-width,x+7))
    const line=y>top+25?y-23:y+5
    body+=`<rect x="${pos}" y="${line}" width="${width}" height="20" fill="#104e91" rx="4"/><text x="${pos+5}" y="${line+14}" font-size="12" font-family="monospace" fill="white">${p.id}</text>`
  }
  body+=`<g id="marker"></g></g><g font-size="11" fill="#3b586d">${gridLabels.join('')}<text x="7" y="13">Y</text><text x="${w-12}" y="${base+18}">X</text></g>`
  svg.innerHTML=body
  put('zoom',all?tr('Zoom in','放大'):tr('Show all','查看全部'))
  put('area',area>0?tr('Shared area ','共同面积 ')+(area<.00001?area.toExponential(3):fmt(area,6))+' mm²':tr('No positive area resolved','未检出正面积'))
  const q=lens.box
  put('bounds',q?tr('Separate spans · ','独立投影范围 · ')+'X '+fmt(q[0],6)+' … '+fmt(q[2],6)+' mm · Y '+fmt(q[1],6)+' … '+fmt(q[3],6)+tr(' mm. Extreme X and Y may require different poses.',' 毫米。X 与 Y 极值可能无法同时达到。'):'')
  put('scale',tr('Grid ','网格 ')+fmt(step,digits)+' mm')
  marker()
}
function room(){
  if(!ready)return
  put('stops','')
  try{
    const r=rotationRoom(spec,probe.pose,decimal(el('play').value)/1000)
    if(!r){
      put('range',tr('No positive reserve at this probe setting.','当前探针设置下没有可确认的正余量。'))
      return
    }
    put('range',fmt(r.lo,9)+'° … '+fmt(r.hi,9)+'°')
    const window=tr('angle limit','转角限制')
    put('stops',tr('Symmetric ±','对称范围 ±')+fmt(r.symmetric,9)+'° · '+
      tr('Stops ','限制因素 ')+(r.lowStop??window)+' / '+(r.highStop??window))
  }catch{put('range',tr('Enter a nonnegative radius, up to four decimals.','请输入非负半径，最多四位小数。'))}
}
el('play').oninput=room
function marker(){
  if(!ready||!scale||!el('marker'))return
  room()
  const {angle,tx,ty}=probe.pose
  const {left,top,right,base,xx,yy}=scale
  const x=left+(tx-xx(left))*(right-left)/(xx(right)-xx(left))
  const y=top+(ty-yy(top))*(base-top)/(yy(base)-yy(top))
  const inside=x>=left&&x<=right&&y>=top&&y<=base
  el('marker').innerHTML=`<path d="M${x} ${top}V${base}M${left} ${y}H${right}" stroke="#18394d" stroke-dasharray="4 4"/><path transform="translate(${x} ${y})" d="M0 -7 L7 0 L0 7 L-7 0Z" fill="#ffad36" stroke="#102c42" stroke-width="2"/>`
  const m=probe.lower,places=Math.abs(m)<.0001?11:6
  el('probe').className=m>signGuard?'':'warn'
  const info=tr('Probe','探针')+' · '+fmt(angle,places)+'° · '+tr('Min ','最小 ')+micro(m,3)+'&nbsp;µm'
  el('probe').innerHTML=info+'<br>X '+fmt(tx,places)+'&nbsp;mm · Y '+fmt(ty,places)+'&nbsp;mm'+(inside?'':tr(' · off map',' · 图外'))
}
const active=()=>mode==='best'?result.solution:mode==='ls'?result.solution.leastSquares:result.nominal
const activePose=()=>active().pose
function choose(key){
  if(!ready)return
  mode=key
  probe=active()
  lens=key==='best'?result.region:region(spec,probe.pose.angle)
  render()
}
for(const k of ['best','ls','nominal'])el(k).onclick=()=>choose(k)
el('zoom').onclick=()=>{all=!all;draw()}
function shift(tx,ty){
  probe=replay(spec,{angle:probe.pose.angle,tx,ty})
  for(const k of ['best','ls','nominal'])el(k).setAttribute('aria-pressed','false')
  marker();rows();layout()
}
el('plot').onclick=e=>{
  if(!ready||!scale)return
  const {left,top,right,base,xx,yy}=scale
  const box=el('plot').getBoundingClientRect()
  const x=e.clientX-box.left-el('plot').clientLeft,y=e.clientY-box.top-el('plot').clientTop
  if(x>=left&&x<=right&&y>=top&&y<=base)shift(xx(x),yy(y))
}
el('plot').onkeydown=e=>{
  if(!ready)return
  const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key]
  if(!delta)return
  e.preventDefault()
  const step=e.shiftKey ? .01 : .001
  shift(probe.pose.tx+delta[0]*step,probe.pose.ty+delta[1]*step)
}
new ResizeObserver(()=>{if(ready){draw();layout()}}).observe(el('plot'))
function render(){
  metrics();draw();layout();rows()
  for(const k of ['best','ls','nominal'])el(k).setAttribute('aria-pressed',String(k===mode&&probe===active()))
}
language()
start(spec)
