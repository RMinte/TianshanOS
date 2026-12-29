import {rolldown} from 'rolldown'
import {parseAst} from 'rolldown/parseAst'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'

// Link real ES modules, then emit a single synchronous script for devices.
// The existing device API, terminal callbacks and VM replay access top-level
// bindings. Do not wrap or rename them, or ship a second test implementation.
export async function bundleDevice(outDir){
  const build=await rolldown({input:'src/device/index.js',platform:'browser',treeshake:false})
  try{
    const {output}=await build.generate({format:'es',codeSplitting:false})
    if(output.length!==1||output[0].type!=='chunk')throw Error('Expected one device script')
    const {code,imports,dynamicImports}=output[0]
    if(imports.length||dynamicImports.length)throw Error('Unresolved device dependency')
    const module=parseAst(code)
    const declarations=module.body.filter(node=>node.type==='ExportNamedDeclaration')
    if(declarations.length!==1||declarations[0].declaration)throw Error('Unexpected module output')
    const names=declarations[0]
    for(const item of names.specifiers){
      if(item.local.name!==item.exported.name)throw Error('Renamed device binding '+item.exported.name)
    }
    writeFileSync(join(outDir,'js/controllers.js'),code.slice(0,names.start)+code.slice(names.end))
  }finally{await build.close()}
}
