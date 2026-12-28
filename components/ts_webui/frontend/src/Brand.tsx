import {useEffect,useState,useRef,type CSSProperties} from 'react'
import {flushSync} from 'react-dom'

const PIXEL_COORDS = [
    [4, 0, 1],
    [3, 1, 1], [4, 1, 1], [5, 1, 1],
    [3, 2, 1], [4, 2, 1], [5, 2, 1], [8, 2, 1],
    [2, 3, 0], [5, 3, 0], [7, 3, 0], [8, 3, 0], [9, 3, 0],
    [2, 4, 0], [5, 4, 1], [6, 4, 0], [7, 4, 0], [9, 4, 0],
    [1, 5, 0], [4, 5, 0], [6, 5, 0], [10, 5, 0],
    [1, 6, 0], [3, 6, 0], [7, 6, 0], [10, 6, 0],
    [0, 7, 0], [2, 7, 0], [8, 7, 0], [11, 7, 0],
    [0, 8, 0], [1, 8, 0], [2, 8, 0], [3, 8, 0], [4, 8, 0], [5, 8, 0],
    [6, 8, 0], [7, 8, 0], [8, 8, 0], [9, 8, 0], [10, 8, 0], [11, 8, 0]
];
const FLAKES = [[5.2, 5.6], [9.5, 4.2], [15.8, 5.2], [22.2, 4.6], [26.4, 6.2]];

const dots=Array.from({length:80},(_,i)=>'M'+(3.6+Math.floor(i/8)*2.5)+' '+(5.5+i%8*2.6)+'h.01').join('')
function Pixels(){
 return <>
  {[0,1].map(snow=><g key={snow} className={snow?'brand-led-snow':'brand-led-body'}>
   {PIXEL_COORDS.filter(p=>p[2]===snow).map(([c,r])=><rect key={c+'-'+r} className={snow?'brand-px is-snow':'brand-px'}
    x={(3.1+c*2.12).toFixed(2)} y={(5.6+r*2.14).toFixed(2)} width="1.52" height="1.52" rx=".4"
    fill={snow?'var(--brand-ice)':'currentColor'} style={{'--col':c} as CSSProperties}/>)}
  </g>)}
  <g className="brand-snow-layer" fill="var(--brand-ice)">
   {FLAKES.map(([x,y],i)=><rect key={i} className="brand-flake" x={x} y={y} width="1.35" height="1.35" rx=".3" style={{'--flake':i} as CSSProperties}/>)}
  </g>
 </>
}
export function Brand(){
 const ref=useRef<HTMLDivElement>(null)
 const [hydrated,hydrate]=useState(false)
 const [ready,setReady]=useState(false)
 const initial={playing:false,pixelized:false,overdrive:false,tapped:false}
 const [fx,set]=useState(initial)
 const clock=useRef({streak:0,reset:0,fade:0,end:0,frame:0})
 const timers=clock.current
 useEffect(()=>()=>{clearTimeout(timers.reset);clearTimeout(timers.fade);clearTimeout(timers.end);cancelAnimationFrame(timers.frame)},[timers])
 function prepare(){
  if(hydrated)return true
  const brand=ref.current
  if(!brand||!getComputedStyle(brand).getPropertyValue('--brand-ice').trim())return false
  flushSync(()=>hydrate(true))
  brand.getBoundingClientRect()
  timers.frame=requestAnimationFrame(()=>setReady(true))
  return true
 }
 function play(){
  if(!prepare())return
  clearTimeout(timers.reset)
  timers.streak=Math.min(5,timers.streak+1)
  const overdrive=timers.streak>=5
  if(fx.playing){
   flushSync(()=>set({...fx,tapped:false}))
   ref.current?.getBoundingClientRect()
   set({...fx,tapped:true})
   if(!overdrive||fx.overdrive)return
  }
  const duration=overdrive?1860:1260
  set({playing:true,pixelized:true,overdrive,tapped:fx.playing})
  clearTimeout(timers.fade)
  clearTimeout(timers.end)
  timers.fade=window.setTimeout(()=>set(old=>({...old,pixelized:false})),duration-460)
  timers.end=window.setTimeout(()=>{
   set(initial)
   if(timers.streak>=5)timers.streak=0
   else timers.reset=window.setTimeout(()=>{timers.streak=0},650)
  },duration)
 }
 const classes=['brand',ready&&'is-fx-ready',fx.playing&&'is-playing is-shimmer',fx.pixelized&&'is-pixelized',fx.overdrive&&'is-overdrive',fx.tapped&&'is-tapped']
 return <div className={classes.filter(Boolean).join(' ')} ref={ref} onPointerEnter={prepare} onClick={e=>{e.preventDefault();play()}}>
  <svg viewBox="0 0 30 30" width="30" height="30" fill="none" aria-hidden="true">{hydrated&&<path className="brand-bg-dots" d={dots} stroke="currentColor" strokeWidth=".64" strokeLinecap="round"/>}<path className={hydrated?"brand-vec":undefined} d="M3 24 12 6l5 10 3-5 8 13H3Z" stroke="#1d1d1f" strokeWidth="1.8" strokeLinejoin="round"/><path className={hydrated?"brand-vec":undefined} d="m9 12 3 3 3-3M7 24l7-9 6 9" stroke="#1d1d1f" strokeWidth="1.2"/>{hydrated&&<Pixels/>}</svg>
  <svg className="wm" viewBox="0 -760 5636 900" height="22" aria-label="TianshanOS" fill="#1d1d1f"><path d="M561 -700V-580H356V0H236V-580H30V-700H236H356H561ZM651 0V-500H771V0ZM651 -700H771V-580H651ZM1389 -501V0H1269V-250Q1269 -310 1227 -352Q1185 -394 1125 -394Q1096 -394 1069.5 -383Q1043 -372 1023 -352Q981 -310 981 -250Q981 -191 1023 -149Q1043 -128 1069.5 -117.5Q1096 -107 1125 -107Q1155 -107 1179 -117L1222 -10Q1176 13 1115 13Q1060 13 1013.5 -7.5Q967 -28 933 -64Q899 -100 880 -148Q861 -196 861 -250Q861 -305 880 -353Q899 -401 933 -437Q967 -473 1013.5 -493.5Q1060 -514 1115 -514Q1164 -514 1202 -499Q1240 -484 1269 -461V-501ZM1766 -514Q1815 -514 1855 -495.5Q1895 -477 1923.5 -444.5Q1952 -412 1967.5 -369Q1983 -326 1983 -277V0H1863V-277Q1863 -327 1828 -360Q1794 -394 1746 -394Q1697 -394 1663 -360Q1629 -326 1629 -277V0H1509V-500H1629V-462Q1656 -485 1690 -499.5Q1724 -514 1766 -514ZM2278 -310Q2290 -307 2318 -296Q2346 -285 2375.5 -265.5Q2405 -246 2427 -217Q2449 -188 2449 -148Q2449 -113 2437.5 -84Q2426 -55 2404 -33Q2382 -11 2350 1Q2318 13 2278 13Q2217 13 2164.5 -9Q2112 -31 2080 -63L2163 -146Q2189 -115 2218.5 -106Q2248 -97 2268 -97Q2299 -97 2314 -109Q2329 -121 2329 -138Q2329 -150 2319 -159Q2309 -168 2295.5 -174Q2282 -180 2268 -183.5Q2254 -187 2245 -190Q2233 -194 2204.5 -204Q2176 -214 2146.5 -233Q2117 -252 2095 -281Q2073 -310 2073 -351Q2073 -393 2087.5 -423.5Q2102 -454 2126 -474Q2150 -494 2181 -503.5Q2212 -513 2245 -513Q2296 -513 2331.5 -501Q2367 -489 2390 -475Q2416 -458 2434 -437L2350 -353Q2330 -379 2306 -391Q2282 -403 2255 -403Q2234 -403 2213.5 -393Q2193 -383 2193 -361Q2193 -349 2202 -340.5Q2211 -332 2224 -326.5Q2237 -321 2251.5 -317Q2266 -313 2278 -310ZM2806 -514Q2855 -514 2895 -495.5Q2935 -477 2963.5 -444.5Q2992 -412 3007.5 -369Q3023 -326 3023 -277V0H2903V-277Q2903 -301 2894 -322Q2885 -343 2868 -360Q2834 -394 2786 -394Q2737 -394 2703 -360Q2669 -326 2669 -277V0H2549V-700H2669V-460Q2696 -484 2730 -499Q2764 -514 2806 -514ZM3621 -501V0H3501V-250Q3501 -310 3459 -352Q3417 -394 3357 -394Q3328 -394 3301.5 -383Q3275 -372 3255 -352Q3213 -310 3213 -250Q3213 -191 3255 -149Q3275 -128 3301.5 -117.5Q3328 -107 3357 -107Q3387 -107 3411 -117L3454 -10Q3408 13 3347 13Q3292 13 3245.5 -7.5Q3199 -28 3165 -64Q3131 -100 3112 -148Q3093 -196 3093 -250Q3093 -305 3112 -353Q3131 -401 3165 -437Q3199 -473 3245.5 -493.5Q3292 -514 3347 -514Q3396 -514 3434 -499Q3472 -484 3501 -461V-501ZM3998 -514Q4047 -514 4087 -495.5Q4127 -477 4155.5 -444.5Q4184 -412 4199.5 -369Q4215 -326 4215 -277V0H4095V-277Q4095 -327 4060 -360Q4026 -394 3978 -394Q3929 -394 3895 -360Q3861 -326 3861 -277V0H3741V-500H3861V-462Q3888 -485 3922 -499.5Q3956 -514 3998 -514ZM4659 -595Q4610 -595 4566 -576.5Q4522 -558 4487 -523Q4452 -488 4433.5 -444Q4415 -400 4415 -351Q4415 -302 4433.5 -257.5Q4452 -213 4487 -178Q4522 -143 4566 -125Q4610 -107 4659 -107Q4708 -107 4752.5 -125Q4797 -143 4832 -178Q4867 -213 4885 -257.5Q4903 -302 4903 -351Q4903 -400 4885 -444Q4867 -488 4832 -523Q4797 -558 4752.5 -576.5Q4708 -595 4659 -595ZM4659 -715Q4734 -715 4800.5 -686.5Q4867 -658 4916.5 -608.5Q4966 -559 4994.5 -492.5Q5023 -426 5023 -351Q5023 -276 4994.5 -209.5Q4966 -143 4916.5 -93.5Q4867 -44 4800.5 -15.5Q4734 13 4659 13Q4584 13 4517.5 -15.5Q4451 -44 4401.5 -93.5Q4352 -143 4323.5 -209.5Q4295 -276 4295 -351Q4295 -426 4323.5 -492.5Q4352 -559 4401.5 -608.5Q4451 -658 4517.5 -686.5Q4584 -715 4659 -715ZM5596 -200Q5596 -151 5580 -111.5Q5564 -72 5534.5 -44.5Q5505 -17 5463 -2Q5421 13 5369 13Q5286 13 5221 -13.5Q5156 -40 5114 -74L5197 -157Q5230 -127 5271 -111Q5296 -101 5318 -98Q5340 -95 5354 -95Q5380 -95 5401.5 -101.5Q5423 -108 5439 -119Q5473 -144 5473 -185Q5473 -210 5455 -230Q5441 -246 5419 -256Q5401 -266 5381 -272Q5361 -278 5345 -283Q5340 -285 5336 -285.5Q5332 -286 5329 -288Q5327 -288 5323 -290Q5302 -296 5262.5 -311Q5223 -326 5184 -352Q5093 -413 5093 -502Q5093 -561 5113.5 -601.5Q5134 -642 5167 -667.5Q5200 -693 5240.5 -704Q5281 -715 5320 -715Q5392 -715 5441 -698Q5490 -681 5519 -664Q5534 -655 5544.5 -646.5Q5555 -638 5563 -631L5478 -545Q5451 -572 5423 -586Q5381 -606 5335 -606Q5315 -606 5295 -601Q5275 -596 5260 -588Q5216 -561 5216 -517Q5216 -490 5234 -471Q5247 -456 5270 -444Q5289 -434 5310 -428Q5331 -422 5349 -417L5361 -414Q5366 -412 5380 -408Q5394 -404 5413 -396Q5432 -388 5454.5 -377Q5477 -366 5499 -351Q5596 -287 5596 -200Z"/></svg>
  {hydrated&&<span className="brand-alt" aria-hidden="true">42°02′N · 7439m</span>}
 </div>
}
