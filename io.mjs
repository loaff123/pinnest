import {validate} from "./engine.mjs"
export const maxBytes=16384
export function parse(text){
  if(typeof text!=='string'||new TextEncoder().encode(text).length>maxBytes)throw Error('16 KiB file limit / 文件最大 16 KiB')
  let value
  try{value=JSON.parse(text)}catch{throw Error('Invalid JSON / JSON 无效')}
  const sets=[]
  for(const m of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}]|-?[0-9][.0-9Ee+-]*/g)){
    const s=m[0]
    if(s==='{')sets.push(new Set())
    else if(s==='}')sets.pop()
    else if(s[0]!=='"'){
      if(!/^-?(0|[1-9][0-9]*)([.][0-9]{1,4})?$/.test(s))throw Error("Use up to 4 decimals without exponents / 最多四位小数，不用指数")
    }else if(/^\s*:/.test(text.slice(m.index+s.length))){
      const key=JSON.parse(s)
      if(sets.at(-1).has(key))throw Error('Duplicate key / 字段重复')
      sets.at(-1).add(key)
    }
  }
  validate(value)
  return canonical(value)
}
export const canonical=s=>({angle:s.angle,pairs:s.pairs})
export const json=x=>JSON.stringify(x,null,2)+'\n'
const csv=rows=>rows.map(r=>r.join(',')).join('\n')+'\n'
export const header='id,pin_x,pin_y,hole_x,hole_y,pin_d,hole_d,allowance'
export function decimal(token){
  const x=token.trim()
  if(!/^-?(?:[0-9]+(?:\.[0-9]{1,4})?|\.[0-9]{1,4})$/.test(x))throw Error('Use plain numbers with up to 4 decimals / 最多四位小数')
  return Number(x)
}
export function fromCSV(text,angle=[-1,1]){
  if(new TextEncoder().encode(text).length>maxBytes)throw Error('16 KiB limit / 最大 16 KiB')
  const lines=text.trim().split(/\r?\n/)
  if(lines.shift()!==header)throw Error('CSV header / 表头应为 '+header)
  const pairs=lines.map((s,i)=>{
    const [id,...values]=s.split(',')
    if(values.length!==7)throw Error('8 columns required / 需要 8 列 · '+(i+1))
    return [id.trim(),...values.map(decimal)]
  })
  const spec={angle,pairs}
  validate(spec)
  return spec
}
export const toCSV=s=>header+'\n'+csv(s.pairs)
export function outputs(s,{solution,nominal,unbudgeted,region,rotation}){
  // Angle diagnostics use 12 decimal places to remove last-bit
  // differences between runtime atan2 implementations. Retain the
  // original pose and the entire proof at full precision.
  const degrees=x=>Number(x.toFixed(12))
  const rotationDegrees=rotation.map(r=>({...r,lo:degrees(r.lo),hi:degrees(r.hi),symmetric:degrees(r.symmetric)}))
  const rows=solution.rows.map((r,i)=>[r.id,r.dx,r.dy,r.offset,r.capacity,r.margin,solution.leastSquares.rows[i].margin,nominal.rows[i].margin])
  return {
    'job.json':json(canonical(s)),
    'pairs.csv':toCSV(s),
    'solution.json':json(solution),
    'margins.csv':csv([['id','dx_mm','dy_mm','offset_mm','capacity_mm','margin_mm','least_squares_mm','nominal_mm'],...rows]),
    'window.json':json({angle:solution.pose.angle,units:'mm',arcUnits:'radians',rotationDegrees,...region}),
    'comparison.json':json({nominal,unbudgeted})
  }
}
