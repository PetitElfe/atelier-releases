/* L'Atelier du Goblin TEST — Windows desktop sticky notes only.
   Never display or edit a Post-it card inside the application's web UI. */
async function getDesktopPostitsStatus(){
  return await api('/api/desktop-postits/status');
}
function displayDesktopPostitsStatus(info){
  const status=$('#settingsDesktopPostitsStatus');
  const launch=$('#settingsOpenDesktopPostits');
  const make=$('#settingsNewDesktopPostit');
  const startup=$('#settingsDesktopPostitStartup');
  if(!status||!launch||!startup)return;
  const ready=!!info?.available;
  launch.disabled=!ready;
  if(make)make.disabled=!ready;
  startup.disabled=!ready;
  startup.checked=ready&&!!info.startup;
  if(!ready){
    status.textContent=info?.error||
      'Disponible seulement dans L’Atelier du Goblin TEST sous Windows.';
  }else if(info.needs_restart){
    status.textContent='Ancien compagnon ouvert : près de l’horloge Windows, choisis Quitter les Post-it, puis rouvre-les ici pour appliquer la mise à jour.';
  }else{
    status.textContent=(info.running
      ? (info.display_ready?'✓ Compagnon prêt · '+(info.visible_count||0)+' Post-it visible(s).':'Compagnon démarré, affichage à confirmer.')
      : 'Les notes sont actuellement fermées.')+
      (info.startup?' Elles reviendront au démarrage de Windows.':'');
  }
}
async function refreshDesktopPostitsStatus(){
  try{displayDesktopPostitsStatus(await getDesktopPostitsStatus())}
  catch(error){
    const status=$('#settingsDesktopPostitsStatus');
    if(status)status.textContent='Compagnon Windows inaccessible.';
  }
}
async function desktopPostitsCommand(action,body={}){
  return api('/api/desktop-postits/'+action,{
    method:'POST',
    headers:{'Content-Type':'application/json','X-Atelier-Desktop':'1'},
    body:JSON.stringify(body)
  });
}
function showDesktopPostitLaunchError(error){
  document.getElementById('desktopPostitLaunchError')?.remove();
  const dialog=document.createElement('dialog');dialog.id='desktopPostitLaunchError';dialog.className='calendar-decor-dialog';
  const title=document.createElement('h3');title.textContent='Post-it non affiché';
  const message=document.createElement('p');message.textContent=error.message||String(error);
  const hint=document.createElement('p');hint.textContent='Après correction, réessaie avec l’icône : la même demande sera reprise sans ajouter de doublon.';
  const close=document.createElement('button');close.type='button';close.textContent='Fermer';close.onclick=()=>dialog.close();
  dialog.append(title,message,hint,close);document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove());dialog.showModal();
}
function desktopPostitRequestId(){
  if(desktopPostitPendingId)return desktopPostitPendingId;
  try{desktopPostitPendingId=localStorage.getItem('atelier-postit-pending-request')}catch(_){}
  desktopPostitPendingId=desktopPostitPendingId||crypto.randomUUID();
  try{localStorage.setItem('atelier-postit-pending-request',desktopPostitPendingId)}catch(_){}
  return desktopPostitPendingId;
}
let desktopPostitPendingId=null;
let desktopPostitsBusy=false;
async function startDesktopPostits(create=false){
  if(desktopPostitsBusy)return;
  desktopPostitsBusy=true;
  const launch=$('#settingsOpenDesktopPostits'),make=$('#settingsNewDesktopPostit');
  if(launch)launch.disabled=true;
  if(make)make.disabled=true;
  const header=$('#quickPostitsHeader');header?.setAttribute('aria-busy','true');
  try{
    const result=await desktopPostitsCommand(create?'new':'start',create?{operation_id:desktopPostitRequestId()}:{});
    if(!result.display_confirmed)throw new Error('Le compagnon n’a pas confirmé de fenêtre visible. Vérifie la mise à jour de L’Atelier puis réessaie.');
    if(create){desktopPostitPendingId=null;try{localStorage.removeItem('atelier-postit-pending-request')}catch(_){}}
    const status=$('#settingsDesktopPostitsStatus');
    if(status)status.textContent=create
      ? 'Nouveau Post-it créé sur le Bureau Windows.'
      : 'Affichage des Post-it demandé sur le Bureau Windows.';
    setTimeout(refreshDesktopPostitsStatus,1700);
  }catch(error){
    showDesktopPostitLaunchError(error);
    await refreshDesktopPostitsStatus();
  }finally{
    desktopPostitsBusy=false;
    header?.removeAttribute('aria-busy');
    if(launch)launch.disabled=false;
    if(make)make.disabled=false;
  }
}
/* Paramètres : seulement les titres archivés sont visibles ici, jamais les
   fenêtres ni le corps des Post-it : les notes vivent sur le Bureau Windows. */
async function refreshDesktopPostitArchives(){
  const list=$('#settingsDesktopPostitArchiveList'),counter=$('#settingsDesktopPostitArchiveCount');
  if(!list)return;
  let archived;
  try{archived=(await Promise.all([api('/api/postits?archived=1'),api('/api/postits?archived=2')])).flat()}
  catch(error){
    list.replaceChildren();
    const failed=document.createElement('p');
    failed.className='muted';failed.textContent='Impossible de charger les Post-it archivés.';
    list.append(failed);
    showUiError(error,'Archives des Post-it');
    return;
  }
  if(counter)counter.textContent='('+archived.length+')';
  list.replaceChildren();
  if(!archived.length){
    const empty=document.createElement('p');empty.className='muted';
    empty.textContent='Aucun Post-it archivé.';list.append(empty);return;
  }
  for(const note of archived){
    const row=document.createElement('div');row.className='postit-archive-entry';
    row.dataset.postitId=String(note.id);
    const title=document.createElement('strong');title.textContent=(note.archived===2?'Corbeille · ':'')+(note.title||'Sans titre');
    const restore=document.createElement('button');restore.type='button';
    restore.textContent='Restaurer sur le Bureau';
    restore.setAttribute('aria-label','Restaurer le Post-it '+title.textContent);
    restore.addEventListener('click',async()=>{
      restore.disabled=true;
      try{
        await api('/api/postits/'+note.id,{
          method:'PUT',body:JSON.stringify({archived:false})
        });
        await refreshDesktopPostitArchives();
        let launched=false;
        try{
          const availability=await getDesktopPostitsStatus();
          if(availability.available){
            await desktopPostitsCommand('start',{note_id:note.id});
            launched=true;
          }
        }catch(error){console.warn('[Atelier] Post-it restauré, compagnon non lancé',error)}
        const status=$('#settingsDesktopPostitsStatus');
        if(status)status.textContent=launched
          ? '✓ Post-it restauré ; affichage demandé sur le Bureau Windows.'
          : '✓ Post-it restauré en base locale. Ouvre le compagnon Windows pour l’afficher.';
      }catch(error){
        showUiError(error,'Restaurer le Post-it');
        restore.disabled=false;
      }
    });
    const remove=document.createElement('button');remove.type='button';
    const purge=note.archived===2;
    remove.textContent=purge?'Supprimer définitivement':'Mettre à la corbeille';
    remove.setAttribute('aria-label',remove.textContent+' · '+title.textContent);
    remove.addEventListener('click',async()=>{
      if(purge&&!window.confirm('Supprimer définitivement « '+title.textContent+' » ?\n\nCette opération est irréversible.'))return;
      remove.disabled=true;restore.disabled=true;
      try{
        await api('/api/postits/'+note.id,purge?{method:'DELETE'}:{method:'PUT',body:JSON.stringify({trash:true})});
        await refreshDesktopPostitArchives();
      }catch(error){showUiError(error,'Supprimer le Post-it');remove.disabled=false;restore.disabled=false}
    });
    row.append(title,restore,remove);list.append(row);
  }
}
function initDesktopPostitsControls(){
  const launch=$('#settingsOpenDesktopPostits');
  const make=$('#settingsNewDesktopPostit');
  const startup=$('#settingsDesktopPostitStartup');
  if(launch)launch.onclick=()=>startDesktopPostits(false);
  const header=$('#quickPostitsHeader');
  if(header)header.onclick=async()=>{
    // One click creates one note. Showing every saved note is a separate action.
    if(header.disabled)return;
    header.disabled=true;
    try{
      await startDesktopPostits(true);
    }catch(error){
      showUiError(error,'Post-it Windows');
    }finally{header.disabled=false}
  };
  if(make)make.onclick=()=>startDesktopPostits(true);
  const archives=$('#settingsDesktopPostitArchives');
  archives?.addEventListener('toggle',()=>{
    if(archives.open)refreshDesktopPostitArchives();
  });
  if(startup)startup.onchange=async()=>{
    const enabled=startup.checked;
    startup.disabled=true;
    try{
      await desktopPostitsCommand('startup',{enabled});
      await refreshDesktopPostitsStatus();
    }catch(error){
      showUiError(error,'Démarrage Windows des Post-it');
      await refreshDesktopPostitsStatus();
    }
  };
  refreshDesktopPostitsStatus();
}
initDesktopPostitsControls();
