import {rolldown} from 'rolldown'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'

// The device and VM replay share one classic script. Keep its top-level bindings
// and initialization order, with no wrapping, name mangling or tree shaking.
export async function bundleDevice(outDir){
  const build=await rolldown({input:'src/device/index.js',platform:'browser',treeshake:false})
  try{
    const {output}=await build.generate({format:'es',codeSplitting:false})
    if(output.length!==1||output[0].type!=='chunk')throw Error('Expected one device script')
    const {code,imports,dynamicImports,exports}=output[0]
    if(imports.length||dynamicImports.length||exports.length)throw Error('Expected a self-contained device script')
    writeFileSync(join(outDir,'js/controllers.js'),code)
  }finally{await build.close()}
}
