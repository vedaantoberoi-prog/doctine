"""Package only the anatomy9 preview. Run from repo root after cloudflare-build."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import json,sys
p=Path('public')
worker=Path('tools/phone-preview.mjs').read_text(encoding='utf8')
assert worker.count('async fetch(request, env)') == 1
worker=worker.replace('async fetch(request, env) {',"""async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/api/atlas') return answerAtlas(request,env,ctx);""")
atlas=Path('tools/atlas-ai.mjs').read_text(encoding='utf8')
names=json.loads((p/'anatomy/names.json').read_text(encoding='utf8'))
worker=atlas.replace('/*ATLAS_NAMES*/',json.dumps(names)[1:-1]).replace('export {answerAtlas}','')+'\n'+worker
headers=(p/'_headers').read_text().replace('ggqctflfwpfkemgehizq','hmlxqmhqfaxfgbizcjyg')
assert 'hmlxqmhqfaxfgbizcjyg' in headers
with ZipFile(sys.argv[1],'w',ZIP_DEFLATED) as z:
 for f in p.rglob('*'):
  if f.is_file() and f.name!='_headers':
   assert f.stat().st_size<25*1024*1024 and not f.is_symlink()
   z.write(f,f.relative_to(p).as_posix())
 z.writestr('_headers',headers)
 z.writestr('_worker.js',worker)
 z.writestr('_routes.json','{"version":1,"include":["/api/*"],"exclude":[]}')
with ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None and len(set(z.namelist()))==len(z.namelist())
 print(len(z.namelist()),z.read('version.json')[:130])
