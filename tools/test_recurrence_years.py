import ast,sys,unittest,sqlite3
from pathlib import Path
from datetime import date,datetime,timedelta
from calendar import monthrange
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'app'))
import recurrence_rules as rules,reminder_occurrences,event_preparations
source=ast.parse((ROOT/'app/app_part1.py').read_text(encoding='utf-8'))
selected=[n for n in source.body if isinstance(n,ast.FunctionDef) and n.name in ('_next_recurrence_date','expand_events')]
ns=dict(date=date,datetime=datetime,timedelta=timedelta,monthrange=monthrange);exec(compile(ast.Module(body=selected,type_ignores=[]),'calendar','exec'),ns)
SCHEMA=next(ast.literal_eval(n.value) for n in source.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='SCHEMA' for t in n.targets))
class Years(unittest.TestCase):
 def test_leap_and_bounds(self):
  d=date(2024,2,29)
  for y in range(2025,2029):d=rules.next_date(d,'yearly',29);self.assertEqual(d,date(y,2,29 if y==2028 else 28))
  self.assertIsNone(rules.next_date(date(9990,1,1),'years:20',1))
  for bad in ['years:0','years:51','years:-2','years:2.5','garbage']:self.assertFalse(rules.supported(bad))
 def test_twenty_year_calendar_and_preparations(self):
  event={'id':1,'event_date':'2026-12-04','recurrence':'years:20'}
  out=ns['expand_events']([event],'2046-01-01','2046-12-31');self.assertEqual([x['instance_date'] for x in out],['2046-12-04'])
  self.assertTrue(event_preparations._valid_instance(event,'2046-12-04'));self.assertFalse(event_preparations._valid_instance(event,'2045-12-04'))
 def test_reminder_occurrence_durable_and_not_auto_done(self):
  c=sqlite3.connect(':memory:');c.row_factory=sqlite3.Row;c.executescript(SCHEMA)
  c.execute("INSERT INTO events(title,event_date,recurrence,created_at,updated_at) VALUES('Suivi','2026-12-04','years:20','x','x')")
  c.execute("INSERT INTO reminders(entity_type,entity_id,remind_at,created_at) VALUES('event',1,'2026-12-03T10:00:00','x')")
  one=reminder_occurrences.all_reminders(c,datetime(2046,12,1));two=reminder_occurrences.all_reminders(c,datetime(2046,12,1))
  self.assertEqual(len(one),1);self.assertEqual(one[0]['remind_at'],'2046-12-03T10:00:00');self.assertEqual(one[0]['id'],two[0]['id']);self.assertEqual(one[0]['status'],'pending');c.close()
 def test_legacy_monthly(self):
  self.assertEqual(rules.next_date(date(2026,1,31),'monthly',31),date(2026,2,28));self.assertEqual(rules.next_date(date(2026,2,28),'monthly',31),date(2026,3,31))
if __name__=='__main__':unittest.main()
