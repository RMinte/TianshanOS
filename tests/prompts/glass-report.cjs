// Cross-check the two product runs, retaining per-control evidence and all failed assertions.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const root=path.resolve(process.env.TS_GLASS_PRODUCT||'output/playwright/product')
const read=(...parts)=>JSON.parse(fs.readFileSync(path.join(root,...parts)))
const groups=process.argv.slice(2)
const partial=groups.length>0
const {browser,build,reference,production}=read(partial?'partial.json':'report.json')
if(partial)assert.deepEqual(Object.keys(reference),groups)
assert.deepEqual(Object.keys(reference),Object.keys(production))
const result={browser,build,controls:{},failures:{}}
const hash=data=>createHash('sha256').update(data).digest('hex')
const poll=['automation/variables/list','automation/status','device/ping','ota/progress']
const expected={
 sweep:'auth/login license/status fan/status power/status device/usb/status ui/widgets/get ui/quick_order/get automation/rules/list automation/services/list device/status power/protection/status system/info service/list time/info led/list system/memory network/status',
 slider:'fan/set fan/status','tab-bar':'network/status network/wifi/mode dhcp/status nat/status network/lpmu_access/status',
 switch:'nat/status nat/disable','action-button':'fixture/version'
}
const round=v=>Math.round(v*100)/100
function measure(side,name,row){
 const {start,end,gl,video,shaderIndex,intervals,idle}=read(side,name,'frames.json')
 assert(!row.error && row.componentDraws>0 && row.programs.length>=2 && row.compileErrors===0,name+' rendering')
 assert(video.length>1 && video.length===row.captures)
 video.forEach(([,sha],i)=>assert.equal(hash(fs.readFileSync(path.join(root,side,name,i+'.jpg'))),sha))
 const snapshots=[0,1,2].map(i=>hash(fs.readFileSync(path.join(root,side,name+'-'+i+'.png'))))
 assert(new Set(snapshots).size>1,name+' screenshots')
 const draws=new Map(),bySurface=new Map()
 const attribute=(canvas,id,programs)=>{
  const role=gl.owners[canvas]
  assert(role,name+' canvas without a measured host')
  draws.set(id,programs)
  if(!bySurface.has(role))bySurface.set(role,new Set())
  bySurface.get(role).add(id)
 }
 for(const [time,id,canvas,,,,,programs,direct] of gl.draws)if(time>=start.time&&direct)attribute(canvas,id,programs)
 for(const [time,canvas,,,id,programs] of gl.copies)if(time>=start.time&&id>start.draw)attribute(canvas,id,programs)
 const surfaces=Object.fromEntries([...bySurface].sort().map(([k,v])=>[k,v.size]))
 if(['select','menu','dropdown-menu','popover'].includes(name)){
  assert(surfaces.popup>0&&bySurface.size===2,name+' requires distinct trigger and popup draws')
 }
 if(['card','dialog','switch','accordion'].includes(name))assert.equal(bySurface.size,1,name+' must not include nested controls')
 assert.equal(draws.size,row.componentDraws)
 assert.deepEqual([...new Set([...draws.values()].flat().map(i=>shaderIndex[i]))].sort(),row.programs)
 for(const sha of row.programs)assert.equal(hash(fs.readFileSync(path.join(root,side,'shaders',sha+'.glsl'))),sha)
 // SDK popup alignment and the slide's nudge are UI timers. Only login
 // should enter a new device polling lifecycle in this sequence.
 for(const [,ms,,,stack] of intervals)if(name!=='sweep'){
  assert.match(stack,/workbench[.]js/)
  if(name==='dialog')assert.equal(ms,4200)
  else{
   assert(['popover','menu','select','dropdown-menu'].includes(name))
   assert.equal(ms,500)
   assert.match(stack,/position/)
  }
 }
 const samples=gl.samples.filter(([t,hosts])=>t>=start.time&&hosts.length)
 assert(samples.length>1,name+' host samples')
 const bounds=samples.map(([,hosts])=>hosts[0])
 const range=[0,1,2,3].map(i=>[Math.min(...bounds.map(r=>r[i])),Math.max(...bounds.map(r=>r[i]))])
 const uniforms={}
 // The connected menu and the select actually pass a changing neck to
 // the shader. A compiled program alone is not proof of the liquid bridge.
 if(['select','dropdown-menu'].includes(name)){
  const bridge=gl.blobs.filter(([id,box,shape,neck])=>draws.has(id)&&box?.[2]>0&&shape?.[1]>0&&neck?.[1]>0)
  assert(bridge.length>1,name+' connected bridge')
  const blobPrograms=new Set(bridge.flatMap(([id])=>draws.get(id)))
  assert([...blobPrograms].some(i=>fs.readFileSync(path.join(root,side,'shaders',shaderIndex[i]+'.glsl'),'utf8').includes('#define BLOB')))
  for(const [key,i] of [['uBlobShape.y',2],['uBlobNeck.y',3]]){
   const values=bridge.map(v=>v[i][1])
   assert(new Set(values).size>1,name+' '+key)
   uniforms[key]=[Math.min(...values),Math.max(...values)]
  }
 }
 if(name==='button-group'){
  assert.deepEqual(bounds.at(-1),gl.samples[0][1][0],'group must return to its starting bounds')
  const motion=gl.motion.filter(([t])=>t>=start.time)
  assert(motion.some(([,hosts])=>parseFloat(hosts[0]?.[0])>1),'pressed button must swell')
  assert(motion.every(([,hosts])=>hosts[1]?.[0]==='none'),'adjacent button must not scale')
 }
 if(name==='slide-to-confirm'){
  const hint=gl.slide.filter(([t])=>t<start.time)
  const drag=gl.slide.filter(([t])=>t>=start.time)
  assert(hint.some(([,x])=>x>1)&&hint.at(-1)[1]===0,'hint and spring return before drag')
  assert(drag.some(([,x])=>x>row.xy.width/2),'slide thumb actually moved with pointer')
  assert.deepEqual(hint.at(-1).slice(2),[row.xy.x,row.xy.y,row.xy.width,row.xy.height].map(round))
 }
 if(name==='badge'){
  // The kit scrolls each copy of New across a backing canvas before
  // refracting the strip. Compare the same copy (the leftmost one).
  const samples=gl.badge.filter(([time,,,y])=>time>=start.time&&y>0)
  const x=samples.filter(([,c,x,y])=>c===samples[0]?.[1]&&x<0&&y===samples[0]?.[3]).map(v=>v[2])
  assert(new Set(x).size>4,'badge backing texture did not travel')
  uniforms.textX=[Math.min(...x),Math.max(...x)]
 }
 // SWEEP.look='wave' uploads a 19-float field via uniform1fv. Its radius
 // and travel differ from the separate toast gather shader. Require both
 // the wave uniforms and draws on that canvas after the login click.
 if(name==='sweep'){
  const wave=gl.wave.filter(([time])=>time>=start.time)
  assert(wave.length>2 && wave.every(v=>v.length===21))
  const canvas=wave[0][1]
  const rendered=gl.draws.filter(([time,,id,,,,,,direct])=>time>=start.time&&id===canvas&&direct)
  assert(rendered.length>2)
  assert(rendered.some(row=>row[7].some(index=>fs.readFileSync(path.join(root,side,'shaders',shaderIndex[index]+'.glsl'),'utf8').includes('uniform float uF[19]'))))
  for(const [key,i] of [['radius',3],['time',5],['glow',11],['clearRadius',12]]){
   const values=wave.map(v=>v[2+i])
   uniforms[key]=[Math.min(...values),Math.max(...values)]
   assert(new Set(values).size>1,'wave '+key)
  }
  assert(uniforms.radius[0]===0 && uniforms.radius[1]>0 && wave.some(v=>v[19]===1))
  assert(gl.motion.some(([t,,sweep,,band])=>t>=start.time&&sweep&&band))
  assert(!gl.motion.at(-1)[2]&&!gl.motion.at(-1)[4])
 }
 if(name==='toast'){
  for(const key of ['uGather','uFront','uRing']){
   const values=gl.uniforms.filter(([t,,k])=>t>=start.time&&k===key).map(v=>v[3])
   uniforms[key]=[Math.min(...values),Math.max(...values)]
   assert(new Set(values).size>1,name+' '+key)
  }
  assert(gl.motion.some(([t,,,gather])=>t>=start.time&&gather))
 }
 const calls=row.requests.map(r=>r[2])
 assert.deepEqual(calls.filter(x=>!poll.includes(x)).sort(),expected[name]?.split(' ').sort()||[],name+' requests')
 for(const key of poll)assert(calls.filter(k=>k===key).length<=Math.ceil((end.time-start.time)/(key==='ota/progress'?1000:3000))+Number(name==='sweep'),name+' poll '+key)
 assert.equal(row.ws,({sweep:5,'tab-bar':3})[name]||0,name+' websocket')
 return {idleMs:round(start.time-idle.time),idleGlMs:round(start.cpu-idle.cpu),draws:draws.size,surfaces,finalBounds:bounds.at(-1),range,uniforms,snapshots,captures:video.length,hostFrames:samples.length,
  idleDrawsPerSecond:round(1000*row.idleDraws/row.idleMs),glMs:round(row.glMs),p95:round(row.p95),
  duration:round(row.actionMs),requests:row.requests,ws:row.wsEvents,intervals:row.intervals}
}
for(const [file,pair] of Object.entries(build))if(file!=='commit')assert.equal(pair[0],pair[1],file)
function check(name,run){
 try{run()}catch(error){
  result.failures[name]=error.message
  console.error('FAIL',name,error.message)
  process.exitCode=1
 }
}
for(const [group,ref] of Object.entries(reference)){
 const prod=production[group]
 check(group,()=>{
  for(const g of [ref,prod]){
   assert.deepEqual(g.errors,[])
   assert.deepEqual(g.external,[])
  }
  assert.deepEqual(Object.keys(ref.rows),Object.keys(prod.rows))
 })
 for(const [name,a] of Object.entries(ref.rows))check(name,()=>{
  const b=prod.rows[name]
  assert(!a.error&&!b.error,a.error||b.error)
  // Independent initial reads can resolve in either order. Compare all
  // registrations, including duplicates, by delay, callback and action.
  assert.deepEqual(a.intervals.map(v=>JSON.stringify(v)).sort(),b.intervals.map(v=>JSON.stringify(v)).sort(),name+' timers')
  for(const key of ['selector','xy','events','programs','wsEvents'])assert.deepEqual(a[key],b[key],name+' '+key)
  const left=measure('reference',name,a),right=measure('production',name,b)
  assert.deepEqual(Object.keys(left.surfaces),Object.keys(right.surfaces),name+' serving canvases')
  assert.deepEqual(left.finalBounds,right.finalBounds,name+' last host frame')
  const delta=left.range.flat().map((v,i)=>Math.abs(v-right.range.flat()[i]))
  const maxEdgeDifference=round(Math.max(...delta))
  result.controls[name]={group,selector:a.selector,xy:a.xy,events:a.events,programs:b.programs,reference:left,production:right,maxEdgeDifference}
  console.log(name,left.draws,right.draws,right.captures,maxEdgeDifference)
 })
}
fs.writeFileSync(path.join(root,'comparison.json'),JSON.stringify(result,null,2)+'\n')
const failures=Object.keys(result.failures)
if(failures.length)console.error('Failed checks:',failures.join(', '))
else if(partial)assert(Object.keys(result.controls).length>0)
else assert.equal(Object.keys(result.controls).length,21)
