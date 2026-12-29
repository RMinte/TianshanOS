import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [tailwindcss(), {
    // The kit is hash-pinned. Keep our frame scheduling hooks outside it.
    name: 'glass-frame',
    enforce: 'pre',
    transform(code,id) {
      if(!id.endsWith('/liquid-glass/engine.ts'))return
      const hooks = [
        ['new MutationObserver(invalidateAll).observe(document.documentElement',
         'new MutationObserver(themeChanges(invalidateAll)).observe(document.documentElement'],
        ['const glanceOf =', 'const batch = firstReflections()\n  const glanceOf ='],
        ['over > 0 ? glanceOf(around.canvas) : null',
         'over <= 0 ? null : same ? glanceOf(around.canvas) : batch.capture(around.canvas, GLANCE, glanceOf)'],
        ['raf = 0\n    if (dead) return', 'raf = 0\n    if (dead) return\n    batch.flush()'],
        ['if (!raf) tidyLater()', 'if (!raf) { batch.finish(); tidyLater() }'],
      ]
      for (const [anchor, replacement] of hooks) {
        if (code.split(anchor).length !== 2) this.error(`Expected one "${anchor}" in ${id}`)
        code = code.replace(anchor, replacement)
      }
      return `import {themeChanges, firstReflections} from '@/glassFrame'\n` + code
    }
  }, {
    // The kit's popup and moving lens use document.body directly. Bind their
    // two snapshot passes to the same local plane as a resting control.
    name: 'home-dialog-backdrop',
    enforce: 'pre',
    transform(code, id) {
      const part = /\/liquid-glass\/glass-(layer|popup|lens)\.tsx$/.exec(id)?.[1]
      if (!part) return
      const anchor = part === 'lens' ? 'root' : 'host'
      const skip = "el.hasAttribute('data-glass-skip')"
      if (code.split('document.body').length !== 3 || code.split(skip).length !== 3)
        this.error('Recheck the reflection and refraction hooks in ' + id)
      // A stationary popup can fade without resizing. Share the actual painted
      // opacity with the list in the same frame, including keyboard openings.
      if (part === 'popup') {
        const shadow = "write(cardShadow, 'opacity', s.out.toFixed(3))"
        if (code.split(shadow).length !== 2) this.error('Recheck the popup opacity hook in ' + id)
        code = code.replace(shadow, `${shadow}
          if (el.id === 'theme-menu' || el.id === 'lang-menu') {
            const list = listOf()
            if (list) write(list, '--panel-opacity', s.out.toFixed(3))
          }`)
      }
      return `import {dialogBackdrop, skipGlass} from '@/dialogBackdrop'\n` + code
        .replaceAll('document.body', `dialogBackdrop(${anchor})`)
        .replaceAll(skip, 'skipGlass(el)')
    }
  }, {
    // Only the slider needs a gradient track. Keep the pinned kit intact.
    name: 'led-slider-track',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === './glass/draw' && importer?.endsWith('/liquid-glass/controls/RangeSlider.tsx'))
        return fileURLToPath(new URL('./src/sliderTrack.ts', import.meta.url))
    },
  }],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  resolve: { alias: { '@': fileURLToPath(new URL('./src',import.meta.url)) } },
  publicDir: false,
  build: {
    target: 'es2022', cssCodeSplit: false,
    lib: { entry: 'src/main.tsx', name: 'Tianshan', formats:['iife'], fileName:()=> 'js/workbench.js', cssFileName:'css/glass' }
  }
})
