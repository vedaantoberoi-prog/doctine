"""Generate a local-only website viewer. Never included in the production ZIP."""
from pathlib import Path
import base64,zipfile,json,re,mimetypes
z=zipfile.ZipFile('dist/doctine-website.zip')
pages={}
assets={}
for name in sorted(z.namelist()):
 if name.endswith('.html') and not name.startswith('app-preview/'):
  pages['/'+name.replace('index.html','')]=z.read(name).decode()
 elif name=='favicon.svg' or name.startswith('assets/') and name.endswith(('.svg','.webp','.png','.woff2','.js','.css')):
  mime={'.js':'text/javascript','.woff2':'font/woff2'}.get(Path(name).suffix,mimetypes.guess_type(name)[0] or 'application/octet-stream')
  assets['/'+name]=[mime,base64.b64encode(z.read(name)).decode()]
pages={'/':pages.pop('/'),**pages}
s=Path('review/portable.html').read_text()
s=s.replace('/*PAGES*/',json.dumps(pages).replace('<',r'\u003c')).replace('/*ASSETS*/',json.dumps(assets))
Path('dist/Doctine-Review.html').write_text(s)
