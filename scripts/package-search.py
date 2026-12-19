"""Build and check a self-contained Node 24 search deployment without credentials."""
import json, os, subprocess, tempfile, zipfile, time, urllib.request
from pathlib import Path

out = Path('_workspace/moru-search.zip')
out.parent.mkdir(exist_ok=True)
env = {**os.environ, 'VITE_SEARCH_ONLY':'1', 'VITE_ONBOARDING_URL':'https://moru-onboarding.vercel.app'}
subprocess.run(['npm.cmd' if os.name=='nt' else 'npm','run','build'], env=env, check=True)
corpus = json.loads(Path('server/chat/corpus.json').read_text(encoding='utf8'))
assert corpus['docs']
for doc in corpus['docs']:
    doc.pop('vectors',None)
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
    z.writestr('package.json',json.dumps({'type':'module','scripts':{'start':'node server/search-server.ts'}}))
    z.writestr('server/chat/corpus.json',json.dumps(corpus,ensure_ascii=False))
    for folder,names in [('server','search-server chat corpus embed notice-answer guides'),
                         ('src/chat','alerts match question search summary')]:
        for name in names.split():
            z.write(f'{folder}/{name}.ts')
    for name in ['contacts','topics']:
        z.write(f'src/chat/data/{name}.json')
    for file in Path('dist').rglob('*'):
        if file.is_file() and file.suffix in {'.html','.js','.css','.png','.woff2','.webp','.svg','.txt'}:
            z.write(file)
with tempfile.TemporaryDirectory() as folder:
    with zipfile.ZipFile(out) as z:
        z.extractall(folder)
    app = subprocess.Popen(['node','server/search-server.ts'], cwd=folder, env={**os.environ,'PORT':'49327'})
    try:
        url='http://127.0.0.1:49327'
        for i in range(30):
            if app.poll() is not None:
                raise RuntimeError('Server startup failed')
            try:
                assert b'moru' in urllib.request.urlopen(url).read()
                break
            except OSError:
                time.sleep(.2)
        req=urllib.request.Request(url+'/api/chat',data=json.dumps({'question':'\uae30\uc219\uc0ac'}).encode(),
            headers={'Content-Type':'application/json','Origin':url})
        reply=json.load(urllib.request.urlopen(req))
        assert reply['sources']
        print(out,len(corpus['docs']),len(reply['sources']))
    finally:
        app.terminate()
        app.wait()
