"""Exercise editor saves and failures against an isolated local profile."""
import os,subprocess,tempfile,time,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as data:
 env={**os.environ,'ATELIER_DATA_DIR':data,'ATELIER_PORT':'18921','ATELIER_NO_BROWSER':'1'}
 proc=subprocess.Popen(['python',str(root/'app/app.py')],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  for _ in range(100):
   try: urllib.request.urlopen('http://127.0.0.1:18921/api/version',timeout=.3);break
   except OSError: time.sleep(.1)
  else: raise RuntimeError('Serveur indisponible')
  with sync_playwright() as pw:
   browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium' if Path('/tmp/chromium').is_file() else None),args=['--no-sandbox'])
   page=browser.new_page(locale='fr-FR');page.set_default_timeout(6000)
   page.goto('http://127.0.0.1:18921/',wait_until='domcontentloaded');page.wait_for_timeout(800)
   page.evaluate('''async()=>{const post=(p,b)=>api(p,{method:'POST',body:JSON.stringify(b)});const d=await post('/api/objective-nodes',{title:'Domaine test',node_type:'domain'});const b=await post('/api/objective-library-sections',{node_id:d.id,title:'Carnet',section_type:'notebook'});const e=await post('/api/objective-library-entries',{section_id:b.id,title:'Page',notes:''});const second=await post('/api/objective-library-entries',{section_id:b.id,title:'Deuxième page',notes:''});window.secondPage=second.id;await refresh();showView('library');openLibraryDomain(d.id);await loadLibraryNotebooks(d.id,b.id,e.id);libraryEditorMode='write';renderLibraryNotebookContent(objectiveNodeById(d.id));window.testPage=e.id;}''')
   page.locator('#libraryPageBody').wait_for()
   page.route('**/api/objective-library-entries/*',lambda route:route.fulfill(status=503,content_type='application/json',body='{"error":"panne simulée"}') if route.request.method=='PUT' else route.continue_())
   page.locator('#libraryPageBody').fill('Texte précieux')
   page.locator('#libraryPageDelete').click()
   page.wait_for_timeout(500)
   assert page.locator('#libraryPageBody').inner_text()=='Texte précieux'
   assert page.evaluate('!!localStorage.getItem(libraryDraftKey(window.testPage))')
   page.locator('#libraryCompactPageSelect').select_option(value=str(page.evaluate('window.secondPage')))
   page.wait_for_timeout(500)
   assert page.locator('#libraryPageBody').inner_text()=='Texte précieux'
   page.evaluate('''async()=>{const a=document.createElement('a');a.dataset.libraryLinkKind='page';a.dataset.pageId=window.secondPage;await libraryOpenWriteLink(a,libraryPageById(window.testPage))}''')
   assert page.locator('#libraryPageBody').inner_text()=='Texte précieux'
   page.locator('#libraryPageDoneToggle').click(force=True);page.wait_for_timeout(500)
   assert page.locator('#libraryPageBody').inner_text()=='Texte précieux'
   page.unroute_all(behavior='wait')
   page.locator('#librarySaveNow').click(force=True)
   page.wait_for_function("document.querySelector('#librarySaveState')?.textContent==='Enregistré'")
   saved=page.evaluate('''async()=>{const x=await api('/api/objective-library?node_id='+librarySelectedDomainId);return x.sections.flatMap(s=>s.entries).find(e=>e.id===window.testPage).notes}''')
   assert 'Texte précieux' in saved
   page.locator('#libraryCompactPageSelect').select_option(value=str(page.evaluate('window.secondPage')))
   page.wait_for_function('librarySelectedPageId===window.secondPage')
   page.locator('#libraryCompactPageSelect').select_option(value=str(page.evaluate('window.testPage')))
   page.wait_for_function('librarySelectedPageId===window.testPage')
   assert page.locator('#libraryPageBody').inner_text()=='Texte précieux'
   browser.close();print('PASS sauvegarde, panne simulée, brouillon et reprise')
 finally:
  proc.terminate();proc.wait(timeout=10)
