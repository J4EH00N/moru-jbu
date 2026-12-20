"""Build and check a self-contained Node 24 search deployment without credentials."""
import json, os, subprocess, tempfile, zipfile, time, urllib.request, shutil
from pathlib import Path

out = Path('_workspace/moru-search.zip')
out.parent.mkdir(exist_ok=True)
if out.exists() and zipfile.is_zipfile(out):
    shutil.copyfile(out,out.with_name('moru-search-'+time.strftime('%Y%m%d-%H%M%S')+'.zip'))
subprocess.run(['npm.cmd' if os.name=='nt' else 'npm','run','build'], check=True)
corpus = json.loads(Path('server/chat/corpus.json').read_text(encoding='utf8'))
assert corpus['docs']
for doc in corpus['docs']:
    doc.pop('vectors',None)
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
    z.writestr('package.json',json.dumps({'type':'module','scripts':{'start':'node server/search-server.ts'}}))
    z.writestr('server/chat/corpus.json',json.dumps(corpus,ensure_ascii=False))
    for folder,names in [('server','search-server chat corpus embed notice-answer guides alerts alert-store feedback feedback-review notice-tracking recommendations refresh-notices'),
                         ('src/chat','summary'),
                         ('src/chat/account','schoolAccount alerts'),
                         ('src/chat/search','match question rank'),
                         ('src/chat/feedback','feedback')]:
        for name in names.split():
            z.write(f'{folder}/{name}.ts')
    z.write('scripts/crawl-school.ts')
    # Include only the public CA certificate, never the DB connection string.
    ca = Path('supabase/prod-ca-2021.crt.local').read_text()
    if not ca.startswith('-----BEGIN CERTIFICATE-----') or 'PRIVATE KEY' in ca:
        raise ValueError('Expected the public Supabase CA certificate')
    z.writestr('supabase/prod-ca-2021.crt.local', ca)
    lock = json.loads(Path('package-lock.json').read_text())
    deps = {k: lock['packages']['']['dependencies'][k] for k in ['@supabase/supabase-js', 'pg']}
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        lock['packages'][''] = {'dependencies': deps}
        (root/'package.json').write_text(json.dumps({'dependencies': deps}))
        (root/'package-lock.json').write_text(json.dumps(lock))
        subprocess.run(['npm.cmd' if os.name=='nt' else 'npm','ci','--omit=dev',
                        '--ignore-scripts','--no-audit','--no-fund'],cwd=tmp,check=True)
        for file in (root/'node_modules').rglob('*'):
            if file.is_file() and file.name != '.package-lock.json':
                z.write(file, file.relative_to(root))
    for name in ['contacts','topics']:
        z.write(f'src/chat/data/{name}.json')
    for file in Path('dist').rglob('*'):
        if file.is_file() and file.suffix in {'.html','.js','.css','.png','.woff2','.webp','.svg','.txt'}:
            z.write(file)
with tempfile.TemporaryDirectory() as folder:
    with zipfile.ZipFile(out) as z:
        z.extractall(folder)
    app = subprocess.Popen(['node','server/search-server.ts'], cwd=folder, env={**{k:v for k,v in os.environ.items() if not k.startswith('MORU_')},'PORT':'49327'})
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
        for path in ['/admin', '/admin/']:
            assert urllib.request.urlopen(url+path).read() == (Path(folder)/'dist/index.html').read_bytes()
        req=urllib.request.Request(url+'/api/chat',data=json.dumps({'question':'\uae30\uc219\uc0ac'}).encode(),
            headers={'Content-Type':'application/json','Origin':url})
        reply=json.load(urllib.request.urlopen(req))
        assert reply['sources']
        print(out,len(corpus['docs']),len(reply['sources']))
    finally:
        app.terminate()
        app.wait()
