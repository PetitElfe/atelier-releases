"""Non-destructive checks. Only temporary profiles, no installed server."""
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'app'))
import utility_safety as safety


class Recovery(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.db=self.root/'atelier.db'
        with closing(sqlite3.connect(self.db)) as c:
            c.executescript("""
            CREATE TABLE tasks(id PRIMARY KEY);
            CREATE TABLE events(id PRIMARY KEY);
            CREATE TABLE recipes(id PRIMARY KEY);
            CREATE TABLE objective_nodes(id PRIMARY KEY);
            CREATE TABLE budget_entries(amount);
            CREATE TABLE home_postits(id,title,body,color,shape,archived,created_at,updated_at);
            INSERT INTO home_postits VALUES(1,'Aujourd''hui','','gold','rounded',0,'a','a');
            """)

    def test_seed_and_budget(self):
        self.assertTrue(safety.is_fresh(self.root))
        with closing(sqlite3.connect(self.db)) as c:
            c.execute("INSERT INTO budget_entries VALUES (1500)")
            c.commit()
        self.assertFalse(safety.is_fresh(self.root))

    def test_modified_seed(self):
        with closing(sqlite3.connect(self.db)) as c:
            c.execute("UPDATE home_postits SET body='note'")
            c.commit()
        self.assertFalse(safety.is_fresh(self.root))

    def test_private_export(self):
        browser={'local_storage':{'atelier-mental-drafts-v1':'PRIVATE_TEST','atelier-mental-sealed-v1':'encrypted'}}
        safety.atomic(self.root/'browser-settings.json',browser)
        self.assertFalse(safety.is_fresh(self.root))
        backup=safety.snapshot(self.root,'test',8876)
        self.assertIn('PRIVATE_TEST',json.dumps(backup))
        self.assertIn(b'PRIVATE_TEST',safety.decode(backup['files']['browser-settings.json']))
        self.assertEqual('encrypted',backup['browser']['local_storage']['atelier-mental-sealed-v1'])

    def test_changed_after_review(self):
        backup=safety.snapshot(self.root,'test',8876)
        token=safety.prepare_restore(self.root,backup,0,8876)['token']
        backup['browser']={'local_storage':{'x':'changed'}}
        safety.atomic(self.root/'recovery'/(token+'.json'),backup)
        safety.atomic(self.root/'recovery/pending.json',{'token':token})
        safety.apply_pending(self.root,'test',0,8876)
        self.assertIn('error',json.loads((self.root/'safety-status.json').read_text(encoding='utf-8')))

    def test_other_installation(self):
        with tempfile.TemporaryDirectory() as tmp:
            source=Path(tmp)
            (source/'atelier.db').write_bytes(self.db.read_bytes())
            with closing(sqlite3.connect(source/'atelier.db')) as c:
                c.execute('INSERT INTO tasks VALUES (22)')
                c.commit()
            backup=safety.snapshot(source,'test',8876,{'local_storage':{'atelier-mental-drafts-v1':'texte fictif'},'moodboard_drafts':[]})
        token=safety.prepare_restore(self.root,backup,0,8876,True)['token']
        safety.atomic(self.root/'recovery/pending.json',{'token':token})
        safety.apply_pending(self.root,'test',0,8876)
        self.assertEqual(backup['tables'],safety.snapshot(self.root,'test',8876)['tables'])
        recovered=json.loads((self.root/'browser-recovery.json').read_text(encoding='utf-8'))
        self.assertEqual('texte fictif',recovered['browser']['local_storage']['atelier-mental-drafts-v1'])

if __name__=='__main__':unittest.main()
