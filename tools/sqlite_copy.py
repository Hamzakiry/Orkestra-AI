"""Copie cohérente de la base SQLite, sans écrasement. Python 3.10+."""
from pathlib import Path
import argparse, sqlite3
from contextlib import closing

TABLES = {"orkestra_" + n for n in ("Activities","Reports","DayPlans","ImportGates","Receipts","Merges")}

def check(db):
    if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise ValueError("Intégrité SQLite invalide")
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if not TABLES.issubset(tables):
        raise ValueError("Base Orkestra incomplète ou antérieure au sprint 7")

def copy(source, dest):
    source, dest = Path(source).resolve(strict=True), Path(dest).absolute()
    if any(Path(str(dest)+suffix).exists() for suffix in ('-wal','-shm','-journal')):
        raise ValueError("Choisis un autre nom sans fichiers SQLite associés")
    with closing(sqlite3.connect(source.as_uri()+'?mode=ro',uri=True)) as src:
        check(src)
        dest.parent.mkdir(parents=True,exist_ok=True)
        with dest.open('xb'):
            pass
        with closing(sqlite3.connect(dest)) as target:
            src.backup(target)
            check(target)
    print("Copie vérifiée",dest)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('operation',choices=['backup','restore'])
    parser.add_argument('source',type=Path)
    parser.add_argument('destination',type=Path)
    args=parser.parse_args()
    try:
        copy(args.source,args.destination)
    except (OSError,ValueError,sqlite3.Error) as exc:
        parser.exit(1,'Copie refusée : '+str(exc)+'\n')
