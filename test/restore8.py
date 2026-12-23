"""Recette de restauration avec données fictives, sur un port indépendant."""
import json, subprocess, tempfile, time, os, sys, sqlite3, base64, urllib.request
from pathlib import Path
from contextlib import closing, contextmanager

@contextmanager
def service(db):
    env=dict(os.environ, PORT="45115", ORK_TEST_DB=str(db))
    child=subprocess.Popen(['node','server.js'],env=env,stdout=subprocess.DEVNULL)
    try:
        for _ in range(200):
            if child.poll() is not None: raise RuntimeError("Serveur de recette arrêté")
            if db.exists():
                try:
                    with urllib.request.urlopen('http://127.0.0.1:45115/',timeout=1): break
                except OSError: pass
            time.sleep(.1)
        else: raise TimeoutError()
        yield
    finally:
        child.terminate()
        child.wait(timeout=10)

def call(route,data=None):
    req=urllib.request.Request('http://127.0.0.1:45115/odata/v4/agenda/'+route,
        data=None if data is None else json.dumps(data).encode(),
        headers={'Content-Type':'application/json','Authorization':'Basic '+base64.b64encode(b'hamza:demo1').decode()})
    with urllib.request.urlopen(req,timeout=8) as r:return json.load(r)['value']

def copy(action,src,dst,ok=True):
    result=subprocess.run([sys.executable,'tools/sqlite_copy.py',action,str(src),str(dst)],capture_output=True)
    assert (result.returncode==0)==ok,result.stderr

def snapshot(db):
    with closing(sqlite3.connect(db)) as c:
        return {name:c.execute('SELECT * FROM "'+name+'" ORDER BY 1,2').fetchall()
                for name, in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'orkestra_%'")}

with tempfile.TemporaryDirectory() as tmp:
    source,backup,restored,invalid=[Path(tmp)/(n+'.sqlite') for n in ('source','backup','restored','invalid')]
    with service(source):
        call('save',dict(title='Démonstration',day='2030-05-16',time='09:00',duration=30,done=False,locked=True))
        call('importReports',dict(payload=Path('app/exemples/codex.json').read_text('utf-8-sig')))
        call('setImport',dict(source='Muse',blocked=True))
        before=snapshot(source)
        assert len(before)==6
        copy('backup',source,backup)
        call('save',dict(title='Après copie',day='2030-05-16',time='12:00',duration=30,done=False,locked=False))
    invalid.write_bytes(b'invalid')
    copy('restore',invalid,restored,False)
    copy('restore',backup,restored)
    copy('restore',backup,restored,False)
    assert before==snapshot(restored)==snapshot(backup)
    with service(restored):
        assert len(call('Activities'))==1 and len(call('Reports'))==1 and call('ImportGates')[0]['blocked']
    assert before==snapshot(restored)
    print('Restauration réussie, 6 tables comparées, redémarrage et refus vérifiés.')
