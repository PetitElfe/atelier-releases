"""Exercise user-visible daily workflows in an isolated profile."""
import os, subprocess, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as data:
    env={**os.environ,'ATELIER_DATA_DIR':data,'ATELIER_PORT':'18919','ATELIER_NO_BROWSER':'1'}
    process=subprocess.Popen(['python',str(root/'app/app.py')],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen('http://127.0.0.1:18919/api/version',timeout=.3)
                break
            except OSError: time.sleep(.1)
        else: raise RuntimeError('Serveur de test indisponible')
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox'])
            page=browser.new_page(viewport={'width':1366,'height':768},locale='fr-FR')
            page.set_default_timeout(5000)
            errors=[]
            page.on('pageerror',lambda error: errors.append(str(error)))
            page.route('**/*',lambda route:route.continue_() if route.request.url.startswith('http://127.0.0.1:18919/') else route.abort())
            page.goto('http://127.0.0.1:18919/',wait_until='domcontentloaded')
            page.wait_for_timeout(1000)
            page.evaluate("showView('settings')")
            nav=page.locator('.atelier-settings-nav button[data-target]')
            for i in range(nav.count()):
                nav.nth(i).evaluate('(b)=>b.click()')
                assert page.locator('#settingsView .settings-card:not([hidden])').count()==1
            page.locator('.atelier-settings-nav input').fill('volume')
            page.locator('.atelier-settings-nav input').press('Enter')
            assert page.locator('#settingsView .settings-card:not([hidden]) h3').inner_text()=='Notifications'
            page.evaluate("api('/api/habits',{method:'POST',body:JSON.stringify({title:'Boire'})})")
            page.evaluate("async()=>{await refresh();await loadLifeTools()}")
            page.evaluate("showView('home')")
            page.wait_for_timeout(600)
            checkbox=page.locator('.routineRow input').first
            checkbox.check()
            page.wait_for_timeout(450)
            page.reload(wait_until='domcontentloaded')
            page.wait_for_timeout(700)
            assert page.locator('.routineRow input').first.is_checked()
            pair=page.evaluate("""async()=>{const c=await api('/api/captures',{method:'POST',body:JSON.stringify({destination:'carnet',body:'Dossier test'})});const op=()=>api('/api/captures/to-task',{method:'POST',body:JSON.stringify({capture_id:c.id})});return [await op(),await op()]}""")
            assert pair[0]['id']==pair[1]['id']
            page.evaluate("refresh()")
            page.evaluate("showView('tasks')")
            page.locator('#taskList .archive').first.click()
            page.locator('#taskFilter').select_option('archived')
            page.locator('#taskList button').first.click()
            page.wait_for_function("state.tasks.some(t=>t.title==='Dossier test')")
            page.evaluate("localStorage.setItem('atelier-mental-drafts-v1','BROUILLON_TEST')")
            backup=page.evaluate("atelierSafety.browserCopy()")
            assert backup['local_storage']['atelier-mental-drafts-v1']=='BROUILLON_TEST'
            for width,height in [(1024,640),(1366,768),(1920,1080)]:
                page.set_viewport_size({'width':width,'height':height})
                page.evaluate("showView('home');reflowHomeCanvasViewport()")
                page.wait_for_timeout(500)
                a=page.locator('#journalBook').bounding_box();b=page.locator('#homeDailyTrackersWidget').bounding_box()
                assert a['x']+a['width']<=b['x'] or b['x']+b['width']<=a['x'] or a['y']+a['height']<=b['y'] or b['y']+b['height']<=a['y'],(width,a,b)
            assert not errors,errors
            browser.close()
            print('PASS réglages, routines, capture unique, archives, brouillons, trois tailles')
    finally:
        process.terminate();process.wait(timeout=10)
