"""Contrôle local de migration sur une copie temporaire, jamais sur la source."""
import sqlite3, tempfile, subprocess, os, sys, time, urllib.request, base64, json
from pathlib import Path
from contextlib import closing

def original(db):
    with closing(sqlite3.connect(db.resolve().as_uri()+'?mode=ro',uri=True)) as c:
        assert c.execute("PRAGMA integrity_check").fetchone()==("ok",)
        tables=[r[0] for r in c.execute("select name from sqlite_master where type='table' and name like 'orkestra_%'")]
        assert len(tables)==6
        result={}
        for name in tables:
            cols='ID,owner,title,startsAt,endsAt,locked,done,revision' if name=='orkestra_Activities' else '*'
            result[name]=c.execute(f'SELECT {cols} FROM "{name}" ORDER BY 1,2').fetchall()
        return result

if __name__=='__main__':
    source=Path(sys.argv[1])
    before=original(source)
    with tempfile.TemporaryDirectory() as tmp:
        target=Path(tmp)/'upgrade.sqlite'
        subprocess.run([sys.executable,'tools/sqlite_copy.py','restore',str(source),str(target)],check=True)
        for attempt in range(2):
            p=subprocess.Popen(['node','server.js'],env=dict(os.environ,PORT='45129',ORK_TEST_DB=str(target)),stdout=subprocess.DEVNULL)
            try:
                for i in range(140):
                    if p.poll() is not None:raise RuntimeError('CAP arrêté')
                    try:
                        with urllib.request.urlopen('http://127.0.0.1:45129/',timeout=1):break
                    except OSError:time.sleep(.1)
                else:raise TimeoutError()
                req=urllib.request.Request('http://127.0.0.1:45129/odata/v4/agenda/Activities?$select=priority,dueAt',headers={'Authorization':'Basic '+base64.b64encode(b'hamza:demo1').decode()})
                with urllib.request.urlopen(req) as r:
                    assert all(row['priority']==2 and row['dueAt'] is None for row in json.load(r)['value'])
                assert original(target)==before
            finally:
                p.terminate()
                p.wait(timeout=10)
        print('Migration répétée, données des six tables préservées et lecture OData validée.')
