import {readFileSync,statSync,readdirSync,mkdirSync,writeFileSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {parse,outputs,maxBytes,json,fromCSV,decimal} from './io.mjs'
import {study,solve,rotationRoom} from './engine.mjs'
import {examples} from './examples.mjs'
function input(file){
  const stat=statSync(file)
  if(!stat.isFile()||stat.size>maxBytes)throw Error('Expected a file up to 16 KiB')
  return new TextDecoder('utf8',{fatal:true}).decode(readFileSync(file))
}
function main([action,file,dir,last,...rest]){
  if(!rest.length){
    if(action==='demo'&&file===undefined){
      const {solution:r,region,unbudgeted}=study(examples.plate)
      return {status:r.status,margin_mm:[r.lower,r.upper],pose:r.pose,
        least_squares_mm:r.leastSquares.lower,locked_mm:solve(examples.locked).lower,
        without_allowance_mm:unbudgeted.lower,translation_area_mm2:region.area}
    }
    if(action==='convert'&&file&&dir!==undefined&&last!==undefined)
      return fromCSV(input(file),[decimal(dir),decimal(last)])
    if(file&&action==='play'&&dir!==undefined&&last===undefined){
      const s=parse(input(file)),r=solve(s)
      return {pose:r.pose,status:r.status,room:rotationRoom(s,r.pose,decimal(dir)/1000)}
    }
    if(file&&action==='solve'&&dir===undefined)return solve(parse(input(file)))
    if(file&&dir&&last===undefined&&['export','check'].includes(action)){
      const spec=parse(input(file)),r=study(spec),files=outputs(spec,r)
      if(action==='export')mkdirSync(dir)
      else if(!lstatSync(dir).isDirectory()||readdirSync(dir).length!==Object.keys(files).length)throw Error('Unexpected directory or file count')
      for(const [name,body] of Object.entries(files)){
        const dst=join(dir,name)
        if(action==='export')writeFileSync(dst,body,{flag:'wx'})
        else if(!lstatSync(dst).isFile()||statSync(dst).size!==Buffer.byteLength(body)||!readFileSync(dst).equals(Buffer.from(body)))throw Error('Mismatch '+name)
      }
      return {status:r.solution.status,lower:r.solution.lower,upper:r.solution.upper,files:Object.keys(files)}
    }
  }
  throw Error('Use demo, solve JOB, play JOB MICRONS, convert PAIRS.csv LO HI, export JOB NEW_DIR or check JOB DIR')
}
try{process.stdout.write(json(main(process.argv.slice(2))))}catch(e){console.error(e.message);process.exitCode=2}
