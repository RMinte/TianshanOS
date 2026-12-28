// A full-width LED spectrum is a track, not a fill ending at the thumb.
// Paint it into the kit's background texture, before the lens refracts it.
// The same equally spaced gradient string serves the kit's CSS fallback.
import {drawTrack as drawPlainTrack,roundRect} from '@/components/liquid-glass/controls/glass/draw'
export {scaleOptics} from '@/components/liquid-glass/controls/glass/draw'

const prefix='linear-gradient(90deg,'
export function spectrum(end:string|undefined,opacity:number){
 if(!opacity)return 'transparent'
 const stops=end?['#ffffff',end]:['#ff0000','#ffff00','#00ff00','#00ffff','#0000ff','#ff00ff','#ff0000']
 const alpha=Math.round(opacity*255).toString(16).padStart(2,'0')
 return prefix+stops.map(stop=>stop+alpha).join(',')+')'
}

export function drawTrack(ctx:CanvasRenderingContext2D,o:Parameters<typeof drawPlainTrack>[1]){
 if(!o.accent.startsWith(prefix))return drawPlainTrack(ctx,o)
 const box=drawPlainTrack(ctx,{...o,fillOpacity:0})
 const {x,y,length,height}=o
 const stops=o.accent.slice(prefix.length,-1).split(',')
 const ramp=ctx.createLinearGradient(x,y,x+length,y)
 stops.forEach((stop,i)=>ramp.addColorStop(i/(stops.length-1),stop))
 roundRect(ctx,x,y-height/2,length,height,height/2)
 ctx.fillStyle=ramp
 ctx.fill()
 return box
}
