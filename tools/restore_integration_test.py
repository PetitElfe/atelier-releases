"""Exercise restoration into an independently initialized disposable installation."""
from contextlib import closing
from pathlib import Path
import json, os, sqlite3, subprocess, sys, tempfile, time, urllib.request
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'app'))
import utility_safety as safety
ROOT=Path(__file__).resolve().parents[1]

def initialize(path,port):
    env={**os.environ,'ATELIER_DATA_DIR':str(path),'ATELIER_PORT':str(port),'ATELIER_NO_BROWSER':'1'}
    p=subprocess.Popen([sys.executable,str(ROOT/'app/app.py')],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(f'http://127.0.0.1:{port}/api/version',timeout=.3)
                break
            except OSError:time.sleep(.1)
        else:raise RuntimeError('initialisation impossible')
    finally:p.terminate();p.wait(timeout=10)

with tempfile.TemporaryDirectory() as t:
    source=Path(t)/'source';target=Path(t)/'destination'
    initialize(source,18921);initialize(target,18922)
    with closing(sqlite3.connect(source/'atelier.db')) as c:
        c.execute("INSERT INTO budget_entries(scheduled_date,title,kind,category,amount_cents,status,source,actual_date,notes,created_at) VALUES('2026-12-19','Test','expense','Essai',1500,'confirmed','manual','2026-12-19','','2026-12-19')")
        c.commit()
    browser={'local_storage':{'atelier-mental-drafts-v1':'texte fictif'},'moodboard_drafts':[]}
    backup=safety.snapshot(source,'0.18.0',8876,browser)
    assert safety.is_fresh(target), 'Une installation initialisée est attendue vide.'
    report=safety.prepare_restore(target,backup,backup['schema'],8876,True)
    safety.atomic(target/'recovery/pending.json',{'token':report['token']})
    safety.apply_pending(target,'0.18.0',backup['schema'],8876)
    restored=safety.snapshot(target,'0.18.0',8876)
    assert backup['tables']==restored['tables']
    assert json.loads((target/'browser-recovery.json').read_text(encoding='utf-8'))['browser']==browser
    assert not safety.is_fresh(target)
    print('PASS restauration distincte, base initialisée et brouillon fictif')
