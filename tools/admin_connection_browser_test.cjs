const {chromium}=require('playwright'),{spawn}=require('node:child_process'),fs=require('node:fs'),{join}=require('node:path'),{tmpdir}=require('node:os'),assert=require('node:assert/strict');
const data=fs.mkdtempSync(join(tmpdir(),'atelier-admin-connection-')),base='http://127.0.0.1:19007';
const server=spawn('python',['app/app.py'],{env:{...process.env,ATELIER_DATA_DIR:data,ATELIER_NO_BROWSER:'1',ATELIER_PORT:'19007'},stdio:'ignore'});
async function api(path,method='GET',body){const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const j=await r.json();assert.ok(r.ok,JSON.stringify(j));return j}
(async()=>{let browser;try{
 for(let i=0;i<150;i++){try{await api('/api/runtime-version');break}catch{}await new Promise(r=>setTimeout(r,100))}
 await api('/api/admin-workspace/dossier','POST',{title:'Dossier conservé',category:'Santé',notes:'Note intacte',state:'todo',rhythm:'none',operation_id:crypto.randomUUID()});
 let offline=true,invalid=false,reads=0,live=0,maxLive=0,hold=null;
 browser=await chromium.launch();const page=await browser.newPage({viewport:{width:1366,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/admin-workspace',async route=>{reads++;live++;maxLive=Math.max(maxLive,live);try{if(hold)await hold;const recoveryClick=(offline||invalid)&&await route.frame().evaluate(()=>window.adminRecoveryClicked===true);if(offline&&!recoveryClick)return await route.abort('failed');if(invalid&&!recoveryClick)return await route.fulfill({json:{raw:'not a snapshot'}});return await route.continue()}finally{live--}});
 // Restore the test network only on the real retry click, so a background
 // retry cannot remove the button between locating it and clicking it.
 async function retryFromNotice(){
  await page.waitForFunction(()=>{const b=document.querySelector('#adminConnectionNotice button');if(!b||b.disabled)return false;b.addEventListener('click',()=>window.adminRecoveryClicked=true,{once:true,capture:true});b.click();return true});
  await page.waitForFunction(()=>AtelierAdmin.ready&&document.getElementById('adminConnectionNotice').hidden);
  offline=false;invalid=false;await page.evaluate(()=>window.adminRecoveryClicked=false);
 }
 await page.goto(base);await page.waitForFunction(()=>window.AtelierStudio?.ready&&document.getElementById('adminConnectionNotice'));
 assert.equal(await page.locator('#adminView').evaluate(x=>x.classList.contains('active-view')),false);
 assert.equal(await page.locator('#toastArea .error-toast').filter({hasText:'Administratif'}).count(),0,'No administrative toasts on home');
 await page.evaluate(()=>showView('admin'));await page.getByText('Les démarches ne sont pas encore chargées.',{exact:false}).waitFor();assert.equal(await page.locator('#adminConnectionNotice').count(),1);
 await retryFromNotice();await page.locator('#adminList').getByText('Dossier conservé',{exact:true}).waitFor();
 await page.evaluate(()=>window.adminStableNode=document.querySelector('#adminList [data-admin-id]'));await page.evaluate(()=>AtelierAdmin.enhance());assert.equal(await page.evaluate(()=>window.adminStableNode===document.querySelector('#adminList [data-admin-id]')),true,'Unchanged snapshots preserve existing controls');
 // A burst is coalesced; unrelated screen refreshes may request additional fresh reads.
 await page.evaluate(()=>AtelierAdmin.enhance());await page.waitForTimeout(100);reads=0;maxLive=0;let release;hold=new Promise(r=>release=r);
 const burst=page.evaluate(()=>Promise.all(Array.from({length:20},()=>AtelierAdmin.enhance())));await page.waitForTimeout(150);assert.equal(reads,1);release();hold=null;await burst;await page.waitForTimeout(200);assert.ok(reads<20,'Twenty callers must be coalesced despite background refreshes');assert.equal(maxLive,1);
 offline=true;await page.evaluate(()=>{showView('calendar');showView('admin');showView('tasks');showView('admin')});await page.locator('#adminConnectionNotice').getByText('Les dernières données chargées restent affichées.',{exact:false}).waitFor();assert.equal(await page.locator('#adminList [data-admin-id]').count(),1);assert.equal(await page.locator('#toastArea .error-toast').filter({hasText:'Administratif'}).count(),0);
 await page.getByRole('button',{name:'Nouvelle démarche',exact:true}).click();await page.locator('#modalBody [name=title]').fill('Brouillon à préserver');await page.evaluate(()=>AtelierAdmin.enhance());assert.equal(await page.locator('#modalBody [name=title]').inputValue(),'Brouillon à préserver');
 offline=false;await page.evaluate(()=>window.dispatchEvent(new Event('online')));await page.waitForFunction(()=>document.getElementById('adminConnectionNotice').hidden);assert.equal(await page.locator('#modalBody [name=title]').inputValue(),'Brouillon à préserver');await page.locator('#modalClose').click();
 invalid=true;await page.evaluate(()=>AtelierAdmin.enhance());await page.getByText('Impossible de charger les démarches : Réponse administrative incomplète.',{exact:false}).waitFor();assert.equal(await page.locator('#adminList [data-admin-id]').count(),1);await retryFromNotice();
 const snapshot=await api('/api/admin-workspace');assert.equal(snapshot.cases.length,1);assert.equal(snapshot.cases[0].notes,'Note intacte');assert.deepEqual(errors,[]);
 console.log('PASS: startup failure without duplicate/background toast, navigation outage, single-flight plus fresh read, manual/online recovery, incomplete response visible, last data and form draft retained, no writes on retry');
}finally{await browser?.close();server.kill();await new Promise(r=>setTimeout(r,500));fs.rmSync(data,{recursive:true,force:true,maxRetries:10,retryDelay:200})}})().catch(e=>{console.error(e);process.exitCode=1});
