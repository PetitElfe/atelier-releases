"""Opt-in Google Calendar bridge for the Misu Windows TEST server."""
import base64
import ctypes
import hashlib
import json
import os
import secrets
import threading
import time
import webbrowser
from datetime import date, datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, quote, urlencode, urlsplit
from urllib.request import Request, urlopen

SCOPE = 'https://www.googleapis.com/auth/calendar.app.created'
API = 'https://www.googleapis.com/calendar/v3/calendars'
TOKEN = 'https://oauth2.googleapis.com/token'
ZONE = 'Europe/Paris'
NAME = 'L’Atelier du Goblin'
lock = threading.Lock()
wake = threading.Event()
status = {'message': 'Connexion facultative', 'busy': False, 'issues': []}


class Blob(ctypes.Structure):
    _fields_ = [('size', ctypes.c_uint32), ('data', ctypes.c_void_p)]


def protect(raw, encrypt):
    buffer = ctypes.create_string_buffer(raw)
    source = Blob(len(raw), ctypes.addressof(buffer))
    output = Blob()
    api = ctypes.windll.crypt32
    fn = api.CryptProtectData if encrypt else api.CryptUnprotectData
    if not fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(output)):
        raise OSError('Windows')
    try:
        return ctypes.string_at(output.data, output.size)
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(output.data))


def save(config):
    temp = vault.with_suffix('.tmp')
    temp.write_bytes(protect(json.dumps(config).encode(), True))
    os.replace(temp, vault)


def load():
    return json.loads(protect(vault.read_bytes(), False)) if vault.exists() else {}


def request(url, method='GET', data=None, token=None, etag=None):
    headers = {}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if etag:
        headers['If-Match'] = etag
    body = None
    if data is not None:
        form = url == TOKEN
        headers['Content-Type'] = 'application/x-www-form-urlencoded' if form else 'application/json'
        body = (urlencode(data) if form else json.dumps(data)).encode()
    with urlopen(Request(url, data=body, headers=headers, method=method), timeout=18) as response:
        return json.loads(response.read() or b'{}')


def authorize(client, previous=None):
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(60)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
    result = {}

    class Callback(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            query = parse_qs(urlsplit(self.path).query)
            if query.get('state') != [state]:
                self.send_error(400)
                return
            result['code'] = query.get('code', [''])[0]
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write('Tu peux revenir dans L’Atelier pour vérifier la connexion.'.encode())

    with HTTPServer(('127.0.0.1', 0), Callback) as server:
        redirect = 'http://127.0.0.1:%d/' % server.server_port
        params = dict(client_id=client['client_id'], redirect_uri=redirect, scope=SCOPE,
                      response_type='code', state=state, access_type='offline',
                      prompt='select_account consent', code_challenge=challenge, code_challenge_method='S256')
        webbrowser.open('https://accounts.google.com/o/oauth2/v2/auth?' + urlencode(params))
        server.timeout = 1
        deadline = time.monotonic() + 180
        while not result and time.monotonic() < deadline:
            server.handle_request()
    if not result.get('code'):
        raise ValueError('Autorisation annulée ou expirée.')
    grant = request(TOKEN, 'POST', dict(client, code=result['code'], code_verifier=verifier,
                                        redirect_uri=redirect, grant_type='authorization_code'))
    config = dict(client, refresh_token=grant['refresh_token'], enabled=True)
    if previous:
        request(API+'/'+quote(previous['calendar'],safe='')+'/events?maxResults=1', token=grant['access_token'])
        calendar = {'id':previous['calendar']}
        config['enabled'] = previous['enabled']
    else:
        calendar = request(API, 'POST', {'summary': NAME, 'timeZone': ZONE}, grant['access_token'])
    config['calendar'] = calendar['id']
    save(config)


COLORS = {'sage':'2', 'mauve':'3', 'gold':'5', 'red':'11', 'pink':'4',
          'blue':'1', 'peach':'6', 'cream':'8', 'deep-blue':'9', 'deep-green':'10'}
REVERSE = {v:k for k,v in COLORS.items()} | {'7':'blue'}
AUTO = {'medical':'2', 'important':'11'}


def color_id(row):
    return COLORS.get(row.get('color'), AUTO.get(row.get('category')))


def rules(row):
    from recurrence_rules import year_step
    rule = row.get('recurrence') or 'none'
    if rule == 'none':
        return []
    day = date.fromisoformat(row['event_date'])
    if rule in ('daily','weekly','monthly'):
        value = 'FREQ=' + rule.upper()
        if rule == 'monthly' and day.day > 28:
            value += f';BYMONTHDAY={day.day},-1;BYSETPOS=1'
    elif year_step(rule):
        value = 'FREQ=YEARLY'
        if year_step(rule) > 1:
            value += ';INTERVAL=' + str(year_step(rule))
        if (day.month,day.day)==(2,29):
            value += ';BYMONTH=2;BYMONTHDAY=-1'
    else:
        raise ValueError()
    result = ['RRULE:'+value]
    for skipped in sorted(set(row.get('skips',[]))):
        stamp = date.fromisoformat(skipped).strftime('%Y%m%d')
        if row.get('start_time') and not row.get('all_day'):
            result.append('EXDATE;TZID=Europe/Paris:'+stamp+'T'+row['start_time'][:5].replace(':','')+'00')
        else:
            result.append('EXDATE;VALUE=DATE:'+stamp)
    return result


def read_rules(lines, day):
    rule, skips = 'none', []
    for line in lines:
        prefix, _, value = line.partition(':')
        if prefix.startswith('EXDATE'):
            for stamp in value.split(','):
                skips.append(str(datetime.strptime(stamp[:8],'%Y%m%d').date()))
            continue
        if prefix!='RRULE' or rule!='none':
            raise ValueError()
        options = dict(field.split('=',1) for field in value.split(';'))
        freq = options.pop('FREQ').lower()
        interval = int(options.pop('INTERVAL','1'))
        options.pop('WKST',None)
        if freq=='weekly' and options.get('BYDAY')==('MO','TU','WE','TH','FR','SA','SU')[day.weekday()]:
            options.pop('BYDAY')
        if freq=='monthly' and day.day>28 and options.get('BYMONTHDAY') in (f'{day.day},-1',f'-1,{day.day}') and options.get('BYSETPOS')=='1':
            options.pop('BYMONTHDAY')
            options.pop('BYSETPOS')
        if freq=='yearly' and (day.month,day.day)==(2,29) and options=={'BYMONTH':'2','BYMONTHDAY':'-1'}:
            options.clear()
        if options or freq not in ('daily','weekly','monthly','yearly') or not 1<=interval<=50:
            raise ValueError()
        if interval!=1 and freq!='yearly':
            raise ValueError()
        rule = freq if interval==1 else 'years:'+str(interval)
    if skips and rule=='none':
        raise ValueError()
    return rule, skips


def local_fields(row):
    row = dict(row)
    day = date.fromisoformat(row['event_date'])
    last = day + timedelta(days=row.get('span_days',0))
    start = {'date': str(day)}
    end = {'date': str(last + timedelta(days=1))}
    if row['start_time'] and not row['all_day']:
        begin = datetime.fromisoformat(str(day) + 'T' + row['start_time'])
        finish = datetime.fromisoformat(str(last) + 'T' + row['end_time']) if row['end_time'] else begin + timedelta(hours=1,days=(last-day).days)
        if finish <= begin:
            raise ValueError()
        start = {'dateTime': begin.isoformat(), 'timeZone': ZONE}
        end = {'dateTime': finish.isoformat(), 'timeZone': ZONE}
    result = {'summary': row['title'], 'location': row['location'] or '', 'start': start, 'end': end}
    if color_id(row):
        result['colorId'] = color_id(row)
    if row.get('recurrence','none')!='none':
        result['recurrence'] = rules(row)
    return result


def remote_fields(item):
    if (item.get('recurringEventId') or item.get('attendees')
            or item.get('eventType', 'default') != 'default' or not item.get('summary','').strip()):
        raise ValueError()
    start, end = item['start'], item['end']
    if 'date' in start:
        day = date.fromisoformat(start['date'])
        last = date.fromisoformat(end['date'])-timedelta(days=1)
        begin = finish = None
    else:
        def paris(value):
            if value.get('timeZone', ZONE) != ZONE:
                raise ValueError()
            dt = datetime.fromisoformat(value['dateTime'].replace('Z','+00:00'))
            if dt.tzinfo and not value.get('timeZone'):
                dt = dt.astimezone()
            return dt.replace(tzinfo=None)
        a, b = paris(start), paris(end)
        if a >= b or a.second or b.second:
            raise ValueError()
        day, last = a.date(), b.date()
        begin, finish = a.strftime('%H:%M'), b.strftime('%H:%M')
    rule, skips = read_rules(item.get('recurrence') or [], day)
    if last < day or (last-day).days>3660 or (last!=day and rule!='none'):
        raise ValueError()
    return dict(title=item['summary'], location=item.get('location',''), event_date=str(day),
                start_time=begin, end_time=finish, all_day=int(begin is None),
                color=REVERSE.get(item.get('colorId'),'auto'),recurrence=rule,
                span_days=(last-day).days,skips=skips)


def signature(fields):
    return hashlib.sha256(json.dumps(fields, sort_keys=True).encode()).hexdigest()


def delete_remote(endpoint, item, token):
    try:
        request(endpoint, 'DELETE', token=token, etag=item['etag'])
    except HTTPError as exc:
        # A previous DELETE may have succeeded before its response was lost.
        if exc.code not in (404, 410):
            raise


def change_request(db, calendar, eid, gid, digest, endpoint, method, body, token, etag=None):
    # Keep both the last acknowledged state and the attempted state. A timeout
    # after Google commits must not turn a later local delete into an import.
    with db:
        db.execute('INSERT OR REPLACE INTO google_pending_writes VALUES(?,?,?,?)',
                   (calendar,eid,gid,digest))
    try:
        request(endpoint, method, body, token, etag)
    except HTTPError as exc:
        if exc.code in (400,403,404,409,410,412,422):
            with db:
                db.execute('DELETE FROM google_pending_writes WHERE calendar=? AND local_id=?',(calendar,eid))
        raise


def synchronize(config, db):
    grant = request(TOKEN, 'POST', {k:config[k] for k in ('client_id','client_secret','refresh_token')}
                    | {'grant_type':'refresh_token'})
    token = grant['access_token']
    calendar = config['calendar']
    url = API + '/' + quote(calendar, safe='') + '/events'
    params = {'maxResults': 2500, 'timeZone':ZONE, 'singleEvents':'false', 'showDeleted':'true'}
    remote = {}
    while True:
        page = request(url + '?' + urlencode(params), token=token)
        remote.update((e['id'],e) for e in page.get('items',[]))
        if not page.get('nextPageToken'):
            break
        params['pageToken'] = page['nextPageToken']
    db.execute('''CREATE TABLE IF NOT EXISTS google_event_links(
        calendar TEXT, local_id INTEGER, google_id TEXT, fingerprint TEXT,
        PRIMARY KEY(calendar,local_id), UNIQUE(calendar,google_id))''')
    db.execute('''CREATE TABLE IF NOT EXISTS google_pending_writes(
        calendar TEXT, local_id INTEGER, google_id TEXT, fingerprint TEXT,
        PRIMARY KEY(calendar,local_id))''')
    db.commit()
    links = {r['local_id']:r for r in db.execute('SELECT * FROM google_event_links WHERE calendar=?',(calendar,))}
    pending = {r['local_id']:r for r in db.execute('SELECT * FROM google_pending_writes WHERE calendar=?',(calendar,))}
    for eid, attempt in pending.items():
        candidate = remote.get(attempt['google_id'])
        if candidate and candidate.get('status')!='cancelled':
            try:
                if signature(local_fields(remote_fields(candidate)))==attempt['fingerprint']:
                    links[eid] = attempt
            except (KeyError,ValueError,OverflowError):
                pass
    rows = {r['id']:dict(r) for r in db.execute('SELECT * FROM events')}
    exceptions = {}
    for action in db.execute("SELECT event_id,instance_date FROM event_instance_actions WHERE action IN ('hidden','postponed','cancelled')"):
        exceptions.setdefault(action['event_id'],[]).append(action['instance_date'])
    changed_instances = set()
    for item in list(remote.values()):
        parent = item.get('recurringEventId')
        if parent and item.get('status')!='cancelled':
            changed_instances.add(parent)
        if parent in remote and item.get('status')=='cancelled' and item.get('originalStartTime'):
            original = item['originalStartTime']
            skipped = (original.get('date') or original.get('dateTime',''))[:10]
            if skipped:
                remote[parent].setdefault('recurrence',[]).append('EXDATE;VALUE=DATE:'+skipped.replace('-',''))
    known_ids = {link["google_id"] for link in links.values()}
    issues = []
    def remember(eid, gid, digest):
        db.execute('DELETE FROM google_pending_writes WHERE calendar=? AND local_id=?',(calendar,eid))
        db.execute('INSERT OR REPLACE INTO google_event_links VALUES(?,?,?,?)',(calendar,eid,gid,digest))
    def report(title, reason):
        issues.append(str(title)[:70]+' — '+reason)
    for eid in sorted(set(rows) | set(links) | set(pending)):
        row, link = rows.get(eid), links.get(eid)
        gid = link['google_id'] if link else 'a'+hashlib.sha256((calendar+':'+str(eid)).encode()).hexdigest()
        other = remote.pop(gid,None)
        endpoint = url + '/' + quote(gid,safe='')
        if gid in changed_instances:
            report((row or other or {}).get('title') or (other or {}).get('summary','Google'), 'occurrence modifiée sur Google, série préservée')
            continue
        if not row:
            if not other and (link or eid in pending):
                try:
                    other = request(endpoint,token=token)
                except HTTPError as exc:
                    if exc.code not in (404,410):
                        report('Suppression PC', 'vérification Google impossible, nouvel essai prévu')
                        continue
            if other and other.get('status')!='cancelled':
                try:
                    if not link or signature(local_fields(remote_fields(other))) != link['fingerprint']:
                        raise ValueError()
                    delete_remote(endpoint,other,token)
                except HTTPError as exc:
                    if exc.code not in (400,403,409,412,422):
                        raise
                    report(other.get('summary','Google'), 'suppression en attente, réponse Google '+str(exc.code))
                    continue
                except (KeyError,ValueError,OverflowError):
                    report(other.get('summary','Google'), 'supprimé sur PC et modifié sur Google')
                    continue
            with db:
                db.execute('DELETE FROM google_pending_writes WHERE calendar=? AND local_id=?',(calendar,eid))
                db.execute('DELETE FROM google_event_links WHERE calendar=? AND local_id=?',(calendar,eid))
            continue
        try:
            skipped = exceptions.get(eid,[])
            if row['recurrence']=='none' and row['event_date'] in skipped:
                if other and other.get('status')!='cancelled' and link:
                    if signature(local_fields(remote_fields(other)))==link['fingerprint']:
                        delete_remote(endpoint,other,token)
                    else:
                        report(row['title'],'rendez-vous masqué et modifié sur Google')
                continue
            fields = local_fields(dict(row,skips=skipped))
            digest = signature(fields)
            if not other and link:
                try:
                    other = request(endpoint,token=token)
                except HTTPError as exc:
                    if exc.code==410:
                        other = {'status':'cancelled'}
                    else:
                        report(row['title'],'absent de la réponse Google, conservé sur PC')
                        continue
            if other and other.get('status')=='cancelled':
                if not link or link['fingerprint']!=digest:
                    report(row['title'],'suppression Google et modification locale')
                    continue
                with db:
                    db.execute('BEGIN IMMEDIATE')
                    current = db.execute('SELECT * FROM events WHERE id=?',(eid,)).fetchone()
                    if not current or dict(current)!=dict(row):
                        continue
                    private = any(row[key] for key in ('notes','contact','travel_time','url') if key in row.keys())
                    if private or any(db.execute(sql,(eid,)).fetchone() for sql in (
                            "SELECT 1 FROM reminders WHERE entity_type='event' AND entity_id=?",
                            "SELECT 1 FROM event_attachments WHERE event_id=?",
                            "SELECT 1 FROM event_preparations WHERE event_id=?",
                            "SELECT 1 FROM event_completions WHERE event_id=?",
                            "SELECT 1 FROM admin_documents WHERE event_id=?",
                            "SELECT 1 FROM event_instance_actions WHERE event_id=? OR moved_event_id=?1")):
                        report(row['title'],'suppression Google à confirmer sur le PC, éléments liés')
                        continue
                    db.execute('CREATE TABLE IF NOT EXISTS google_event_trash (removed_at TEXT, original TEXT)')
                    db.execute('INSERT INTO google_event_trash VALUES(?,?)',(datetime.now().isoformat(),json.dumps(dict(row))))
                    db.execute('DELETE FROM google_pending_writes WHERE calendar=? AND local_id=?',(calendar,eid))
                    db.execute('DELETE FROM events WHERE id=?',(eid,))
                    db.execute('DELETE FROM google_event_links WHERE calendar=? AND local_id=?',(calendar,eid))
                continue
            if not other:
                duplicate = any(item.get('summary')==fields['summary'] and
                                item.get('start',{}).get('date',item.get('start',{}).get('dateTime',''))[:10]==row['event_date']
                                and item.get('status')!='cancelled' and item['id'] not in known_ids
                                for item in remote.values())
                if duplicate:
                    report(row['title'],'rendez-vous Google similaire, vérifie avant de le copier')
                    continue
                change_request(db,calendar,eid,gid,digest,url,'POST',dict(fields,id=gid),token)
            else:
                incoming = remote_fields(other)
                remote_digest = signature(local_fields(incoming))
                if remote_digest != digest:
                    if not link or (link['fingerprint'] not in (digest,remote_digest)):
                        report(row['title'],'modifié des deux côtés, harmonise les deux versions')
                        continue
                    if digest == link['fingerprint']:
                        removed_dates = set(incoming['skips']) - set(skipped)
                        if set(skipped) - set(incoming['skips']):
                            report(row['title'],'date rétablie sur Google à vérifier sur le PC')
                            continue
                        if color_id(row)==other.get('colorId'):
                            incoming['color'] = row['color']
                        if not row['end_time'] and incoming['start_time']:
                            implicit = dict(incoming,end_time=None,span_days=row["span_days"])
                            if signature(local_fields(implicit)) == remote_digest:
                                incoming = implicit
                        with db:
                            db.execute('BEGIN IMMEDIATE')
                            current = db.execute('SELECT * FROM events WHERE id=?',(eid,)).fetchone()
                            if not current or dict(current)!=dict(row):
                                continue
                            for day in removed_dates:
                                db.execute('''INSERT INTO event_instance_actions(event_id,instance_date,action,action_at)
                                    SELECT ?,?,'hidden',? WHERE NOT EXISTS (
                                        SELECT 1 FROM event_instance_actions WHERE event_id=? AND instance_date=?)''',
                                    (eid,day,datetime.now().isoformat(timespec='seconds'),eid,day))
                            db.execute('''UPDATE events SET title=:title,location=:location,event_date=:event_date,
                                start_time=:start_time,end_time=:end_time,all_day=:all_day,color=:color,recurrence=:recurrence,span_days=:span_days,updated_at=:stamp WHERE id=:eid''',
                                dict(incoming,eid=eid,stamp=datetime.now().isoformat(timespec='seconds')))
                            remember(eid,gid,remote_digest)
                        continue
                    # Omit unchanged properties, especially recurrence and exception dates.
                    previous = local_fields(incoming)
                    patch = {key:value for key,value in fields.items() if previous.get(key)!=value}
                    if 'start' in patch or 'end' in patch:
                        patch.update(start=fields['start'],end=fields['end'])
                    if 'recurrence' not in fields and other.get('recurrence'):
                        patch['recurrence'] = []
                    if 'colorId' not in fields and other.get('colorId'):
                        patch['colorId'] = None
                    change_request(db,calendar,eid,gid,digest,endpoint,'PATCH',patch,token,other['etag'])
            with db:
                remember(eid,gid,digest)
        except HTTPError as exc:
            if exc.code not in (400,403,404,409,410,412,422):
                raise
            report(row['title'], 'Google a refusé la modification ('+str(exc.code)+'), à vérifier')
        except (ValueError,KeyError,OverflowError):
            report(row['title'],'format ou invités non pris en charge')
    for gid,item in remote.items():
        if gid in changed_instances:
            report(item.get('summary','Google'),'série avec occurrence modifiée sur Google')
            continue
        if item.get('status')=='cancelled' or item.get('recurringEventId'):
            continue
        try:
            fields = remote_fields(item)
            if fields['skips']:
                report(fields['title'],'série avec exceptions à vérifier sur Google')
                continue
            digest = signature(local_fields(fields))
            with db:
                db.execute('BEGIN IMMEDIATE')
                matches = [r for r in db.execute('SELECT * FROM events WHERE event_date=? AND title=?',
                           (fields['event_date'],fields['title'])) if signature(local_fields(r))==digest]
                if matches:
                    report(fields['title'],'doublon possible, vérifie les deux agendas')
                    continue
                cursor = db.execute('''INSERT INTO events(title,location,event_date,start_time,end_time,all_day,color,recurrence,span_days,created_at,updated_at)
                    VALUES(:title,:location,:event_date,:start_time,:end_time,:all_day,:color,:recurrence,:span_days,:stamp,:stamp)''',
                    dict(fields,stamp=datetime.now().isoformat(timespec='seconds')))
                remember(cursor.lastrowid,gid,digest)
        except (ValueError,KeyError,OverflowError):
            report(item.get('summary','Google'),'règle complexe, invités ou format non pris en charge')
    if not issues:status['last_complete']=datetime.now().astimezone().isoformat(timespec='seconds')
    status.update(message='Dernière vérification à '+datetime.now().strftime('%H:%M')+' · '+str(len(issues))+' à vérifier', issues=issues[:30])


def run(client=None):
    # The worker must not drop a pending edit while authorization owns the lock.
    if not lock.acquire(blocking=client is None):
        return
    status['busy'] = True
    try:
        if client:
            if client is True:
                previous = load()
                client = {k:previous[k] for k in ("client_id","client_secret")}
            elif vault.exists():
                return
            status['message'] = 'Autorise la connexion dans ton navigateur.'
            authorize(client, load())
        config = load()
        if config.get('enabled'):
            status['message'] = 'Synchronisation en cours…'
            db = connect()
            try:
                synchronize(config, db)
            finally:
                db.close()
    except HTTPError as exc:
        status['message'] = ('Accès Google expiré. Réautorise le même compte.' if exc.code in (400,401)
                             else 'Google a refusé la synchronisation ('+str(exc.code)+'). Nouvel essai dans 5 min.')
    except Exception:
        status['message'] = 'Connexion interrompue. Vérifie le réseau et les autorisations Google.'
    finally:
        status['busy'] = False
        lock.release()


def start(connection):
    global vault, connect
    connect = connection
    vault = Path(os.environ['LOCALAPPDATA']) / 'LAtelierDuGoblinMisu' / 'google-agenda.dat'
    vault.parent.mkdir(parents=True,exist_ok=True)
    threading.Thread(target=sync_loop,daemon=True).start()


def sync_loop():
    while True:
        # Clear before reading SQLite. An edit during network I/O schedules another pass.
        wake.clear()
        run()
        if wake.wait(300):
            # Batch rapid edits without delaying the local save or the first startup.
            time.sleep(0.8)


def handle(handler, action):
    if (handler.headers.get('Origin')!='http://127.0.0.1:8876' or
            handler.headers.get('Host')!='127.0.0.1:8876' or handler.headers.get('X-Atelier-Agenda')!='1'):
        return handler._json({'error':'Accès local uniquement.'},403)
    try:
        config = load()
        if action=='connect' and not config and not status['busy']:
            data = handler._body()['installed']
            client = {k:data[k] for k in ('client_id','client_secret')}
            if not client['client_id'].endswith('.apps.googleusercontent.com') or not client['client_secret']:
                raise ValueError()
            threading.Thread(target=run,args=(client,),daemon=True).start()
        elif action=='reauthorize' and config and not status['busy']:
            threading.Thread(target=run,args=(True,),daemon=True).start()
        elif action in ('pause','resume') and config:
            if not lock.acquire(False):
                return handler._json({'error':'Synchronisation en cours, réessaie dans un instant.'},409)
            try:
                config['enabled'] = action=='resume'
                save(config)
                status['message'] = 'En pause' if not config['enabled'] else 'Reprise…'
            finally:
                lock.release()
            wake.set()
        elif action=='sync' and config.get('enabled'):
            wake.set()
        elif action!='status':
            raise ValueError()
        return handler._json(dict(status, pending=wake.is_set(), connected=bool(config), enabled=bool(config.get('enabled'))))
    except Exception:
        return handler._json({'error':'Vérifie le fichier JSON OAuth de type Application de bureau et le compte Windows.'},400)
