#!/usr/bin/env python3
"""Verify final optimized/gzip files and reproduce SPIFFS with the fixed SDK."""
import gzip,hashlib,json,os,pathlib,re,subprocess,sys
root=pathlib.Path(__file__).resolve().parents[2]
build=pathlib.Path(os.environ.get('V3_BUILD','/tmp/tianshan-project-v3-build/build'));web=build/'esp-idf/ts_webui/web_optimized';src=root/'components/ts_webui/web';doc=pathlib.Path(os.environ.get('V3_RESULTS',str(root/'docs/repair/ws-project-v3')))
sys.path.insert(0,str(root/'tools/ci'))
from check_web_artifacts import check_image
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
result={}
for rel in ['index.html','js/terminal.js','js/lang/zh-CN.js','js/lang/en-US.js']:
 p=web/rel;gz=p.with_suffix(p.suffix+'.gz');assert gzip.decompress(gz.read_bytes())==p.read_bytes()
 if rel.endswith('.js'):subprocess.run(['node','--check',str(p)],check=True)
 result[rel]={'source_sha256':sha(src/rel),'optimized_sha256':sha(p),'gzip_sha256':sha(gz),'optimized_bytes':p.stat().st_size}
html=(web/'index.html').read_text()
asset_version=re.search(r"TS_ASSET_VERSION = '([a-f0-9]{16})'",html).group(1)
assert set(re.findall(r"""\?v=([^"']+)""",html))=={asset_version}
assert 'sshControlUnsupported' in (web/'js/terminal.js').read_text()
if not check_image(build): raise RuntimeError('Set IDF_PATH to reproduce www.bin')
result['build']={p:{'sha256':sha(build/p),'bytes':(build/p).stat().st_size} for p in ['TianShanOS.bin','www.bin','TianShanOS.elf']}
result['spiffs_regeneration']='byte-identical from verified SPIFFS directory'
doc.mkdir(parents=True,exist_ok=True)
(doc/'assets.json').write_text(json.dumps(result,indent=2))
print('PASS optimized syntax, gzip identity, cache key, and byte-identical SPIFFS reconstruction')
