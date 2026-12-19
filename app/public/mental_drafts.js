/* Private local drafts. A failed or conflicting write never clears the text. */
const mentalDraftKey='atelier-mental-drafts-v1';
let mentalDrafts={},mentalConfirmed=null,mentalSavedFields=[];
try{mentalDrafts=JSON.parse(localStorage.getItem(mentalDraftKey)||'{}')}catch{}
const encryptedKey='atelier-mental-sealed-v1',cryptoDraft=window.AtelierVaultCrypto;
let sealKey=null,wrapped=null,locked=!!localStorage.getItem(encryptedKey),pendingWrites=0,queue=Promise.resolve(),failed=false;
function mentalPersist(){
 if(locked)return false;
 try{
  if(!sealKey){
   if(localStorage.getItem(encryptedKey))throw Error('Ouvre de nouveau le carnet protégé.');
   localStorage.setItem(mentalDraftKey,JSON.stringify(mentalDrafts));return true
  }
  const copy=structuredClone(mentalDrafts);
  pendingWrites++;
  queue=queue.then(async()=>{
   const next=await cryptoDraft.encrypt(wrapped,sealKey,copy);
   if(localStorage.getItem(encryptedKey)!==JSON.stringify(wrapped))throw Error('Une autre fenêtre a modifié les brouillons. Exporte ta version avant de fermer.');
   localStorage.setItem(encryptedKey,JSON.stringify(next));wrapped=next;failed=false
  }).catch(e=>{failed=true;announce(e.message)}).finally(()=>pendingWrites--);
  return true
 }catch(e){announce('Brouillon non enregistré. '+e.message);return false}
}
window.addEventListener('beforeunload',e=>{if(pendingWrites||failed){e.preventDefault();e.returnValue=''}});
function restoreContext(){
 const c=mentalDrafts.context;if(c&&groups.some(g=>g[0]===c.category)){category=c.category;editing=c.editing||null}
}
function startDrafts(){
 if(locked){askProtection(true);return}
 restoreContext();pull();
}
function askProtection(unlock){
 const dialog=node('dialog'),title=node('h3',unlock?'Déverrouiller mes brouillons':'Protéger mes brouillons');
 const info=node('p',unlock?'Utilise ta phrase ou ton code de récupération.':'Seuls les brouillons de ce navigateur seront chiffrés. Les entrées déjà enregistrées et les anciennes copies restent inchangées.');
 const secret=node('input');secret.type='password';secret.autocomplete=unlock?'current-password':'new-password';secret.placeholder=unlock?'Phrase de passe':'Phrase de passe · 16 caractères minimum';secret.setAttribute('aria-label','Phrase de passe');
 const recovery=node('input');recovery.type='checkbox';const label=node('label','Utiliser mon code de récupération ');label.append(recovery);
 const hint=node('p');hint.setAttribute('role','status');
 const submit=button(unlock?'Déverrouiller':'Préparer le chiffrement',async()=>{
   submit.disabled=true;
   try{
    if(unlock){
      const packet=JSON.parse(localStorage.getItem(encryptedKey));
      const result=await cryptoDraft.unlock(packet,secret.value,recovery.checked);
      sealKey=result.key;wrapped=packet;mentalDrafts=result.data;locked=false;
      dialog.close();dialog.remove();restoreContext();protectedControls();await pull()
    }else{
      const original=JSON.stringify(mentalDrafts),legacy=localStorage.getItem(mentalDraftKey);
      const bundle=await cryptoDraft.create(secret.value,mentalDrafts);
      const check=await cryptoDraft.unlock(bundle.envelope,secret.value);
      if(JSON.stringify(check.data)!==original)throw Error('Vérification impossible.');
      const code=node('textarea');code.readOnly=true;code.value=bundle.recoveryCode;code.setAttribute('aria-label','Code de récupération');
      const confirmKey=button('Mon code est sauvegardé · Activer',()=>{
       try{
        if(localStorage.getItem(encryptedKey)||localStorage.getItem(mentalDraftKey)!==legacy||JSON.stringify(mentalDrafts)!==original)throw Error('Les brouillons ont changé. Recommence.');
        const encoded=JSON.stringify(bundle.envelope);
        localStorage.setItem(encryptedKey,encoded);
        if(localStorage.getItem(encryptedKey)!==encoded)throw Error('Vérification impossible.');
        sealKey=bundle.key;wrapped=bundle.envelope;
        localStorage.removeItem(mentalDraftKey);
        dialog.close();dialog.remove();protectedControls();announce('Brouillons protégés sur cet appareil.')
       }catch(e){hint.textContent=e.message}
      });
      dialog.replaceChildren(node('h3','Conserve ce code séparément'),node('p','Il permet de rouvrir tes brouillons si tu oublies ta phrase.'),code,confirmKey,cancel,hint)
    }
   }catch(e){hint.textContent=unlock?'Déverrouillage impossible. Vérifie la phrase ou le code.':e.message;submit.disabled=false}
 });
 const cancel=button('Annuler',()=>{dialog.close();dialog.remove()});
 dialog.append(title,info,secret);if(unlock)dialog.append(label);dialog.append(submit,hint);
 if(!unlock)dialog.append(cancel);
 else dialog.oncancel=e=>e.preventDefault();
 dialog.style.cssText='max-width:min(440px,90vw);border-radius:16px;padding:24px;color:var(--ink);background:var(--paper);border:1px solid var(--line)';
 document.body.append(dialog);dialog.showModal();secret.focus();
}
function protectedControls(){
 protection.textContent='Verrouiller les brouillons';
 protection.onclick=async()=>{mentalCapture();await queue;if(!failed&&!pendingWrites)location.reload()};
}
function mentalFieldKey(field){return JSON.stringify([category,editing?.kind||'',editing?.id||'',field.closest('[data-draft-card]')?.dataset.draftCard||'',field.placeholder])}
function mentalCapture(){if(locked)return;for(const f of document.querySelectorAll('#editor input,#editor textarea,#entries textarea')){const key=mentalFieldKey(f);if(f.value)mentalDrafts[key]=f.value;else delete mentalDrafts[key]}mentalDrafts.context={category,editing};mentalPersist()}
function mentalExport(){if(locked||!confirm('Exporter une copie non chiffrée des brouillons sur cet ordinateur ?'))return;mentalCapture();const blob=new Blob([JSON.stringify({format:'atelier-mental-drafts-v1',...mentalDrafts},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Goblin-brouillons-carnet.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
const mentalBar=node('div','','row');mentalBar.append(button('Exporter mes brouillons',mentalExport));$('notice').after(mentalBar);
const mentalOldRender=render;
render=function(){mentalOldRender();for(const f of document.querySelectorAll('#editor input,#editor textarea,#entries textarea')){const v=mentalDrafts[mentalFieldKey(f)];if(typeof v==='string')f.value=v}mentalBar.querySelector('[data-recovery]')?.remove();if(mentalDrafts.pending){const recover=button('Revoir ma sauvegarde non envoyée',()=>{if(!confirm('Rouvrir la version locale non envoyée ? Le PC ne sera modifié qu’après un nouvel enregistrement.'))return;data=structuredClone(mentalDrafts.pending.data);rev=mentalDrafts.pending.rev;render();announce('Version locale rouverte. Si le PC a changé, l’enregistrement sera refusé et tes brouillons resteront disponibles.');});recover.dataset.recovery='1';mentalBar.append(recover)}};
document.addEventListener('input',e=>{if(e.target.matches('#editor input,#editor textarea,#entries textarea'))mentalCapture()});
document.addEventListener('click',e=>{if(locked||e.target.closest('dialog'))return;const b=e.target.closest('button');if(!b)return;mentalCapture();const area=b.closest('article')||b.closest('#editor');mentalSavedFields=area?[...area.querySelectorAll('input,textarea')].map(mentalFieldKey):[]},true);
const mentalOldPull=pull;
pull=async function(){mentalCapture();await mentalOldPull();mentalConfirmed=structuredClone(data)};
const mentalOldWrite=write;
write=async function(){mentalCapture();mentalDrafts.pending={data:structuredClone(data),rev};mentalPersist();let ok=false;try{ok=await mentalOldWrite()}catch{announce('Connexion interrompue. Le texte et la version non envoyée sont conservés dans tes brouillons.')}if(ok){mentalConfirmed=structuredClone(data);delete mentalDrafts.pending;for(const key of mentalSavedFields)delete mentalDrafts[key];mentalPersist()}else{if(mentalConfirmed)data=structuredClone(mentalConfirmed);render()}return ok};
window.addEventListener('pagehide',()=>{if(!locked&&!sealKey)mentalCapture()});
const protection=button('Chiffrer mes brouillons',()=>askProtection(false));mentalBar.append(protection);
