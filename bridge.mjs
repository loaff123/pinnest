import {readFileSync} from 'node:fs'
import {solve} from './engine.mjs'
console.log(JSON.stringify(JSON.parse(readFileSync(0,'utf8')).map(s=>solve(s))))
