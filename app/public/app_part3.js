async function applyEventTemplate(f,touched={}){
  const title=f.title.value.trim(); if(!title) return;
  try{
    const tpl=await api(`/api/event-template?title=${encodeURIComponent(title)}`);
    if(!tpl?.found) return;
    if(!touched.category) f.category.value=tpl.category||'general';
    if(!touched.contact && !f.contact.value.trim()) f.contact.value=tpl.contact||'';
    if(!touched.travel_time && !f.travel_time.value.trim()) f.travel_time.value=tpl.travel_time||'';
    const hint=$('#eventTemplateHint'); if(hint) hint.textContent='Habitudes reprises du dernier rendez-vous portant ce nom.';
  }catch(e){}
}

// Only expose actual web links as clickable actions. Do not execute URLs
// received from old data or pasted into the editable event URL field.
function safeCalendarEventUrl(raw){
  const value=String(raw||'').trim();
  if(!value)return '';
  try{
    const link=new URL(value);
    return (link.protocol==='https:'||link.protocol==='http:')&&link.hostname?link.href:'';
  }catch(_){return ''}
}

/* Les pièces jointes sont liées au rendez-vous de base, pas à une date de
   répétition. Aucun fichier n'est transmis à un serveur distant. */
function wireEventDocumentEditor(event){
  const root=$('#eventAttachmentList'),input=$('#eventAttachmentInput');
  if(!root||!input||!event?.id)return;
  const eventId=Number(event.id);
  if(!Number.isSafeInteger(eventId)||eventId<1)return;
  const endpoint='/api/events/'+eventId+'/attachments';
  const render=items=>{
    root.replaceChildren();
    const current=Array.isArray(items)?items:[];
    if(!current.length){const empty=document.createElement('p');
      empty.className='muted';empty.textContent='Aucun document joint.';root.append(empty);}
    for(const file of current){
      const id=Number(file.id);if(!Number.isSafeInteger(id)||id<1)continue;
      const line=document.createElement('div');line.className='event-document-row';
      const link=document.createElement('a');link.href=endpoint+'/'+id;
      link.download=file.filename;link.textContent=file.filename+' · '+Math.max(1,Math.round(file.byte_size/1024))+' Ko';
      link.title='Télécharger '+file.filename;
      const remove=document.createElement('button');remove.type='button';remove.className='event-document-delete';
      remove.textContent='Retirer';remove.setAttribute('aria-label','Retirer '+file.filename);
      remove.addEventListener('click',async()=>{
        const confirmed=await askUiConfirm('Retirer le document',
          'Supprimer définitivement « '+file.filename+' » de ce rendez-vous ?','Retirer',true);
        if(!confirmed)return;
        remove.disabled=true;
        try{await api(endpoint+'/'+id,{method:'DELETE'});await reload();}
        catch(error){showUiError(error,'Document du rendez-vous');remove.disabled=false;}
      });
      line.append(link,remove);root.append(line);
    }
    // Les événements récurrents partagent les documents du rendez-vous de base.
    event.attachments=current;
    (state.events||[]).filter(e=>Number(e.id)===eventId).forEach(e=>e.attachments=current);
  };
  const reload=async()=>{const files=await api(endpoint);render(files);};
  render(event.attachments||[]);
  reload().catch(error=>showUiError(error,'Documents du rendez-vous'));
  input.addEventListener('change',async()=>{
    const file=input.files?.[0];if(!file)return;
    if(!file.size||file.size>4*1024*1024){
      showUiError(new Error('Fichier vide ou de plus de 4 Mo.'),'Document du rendez-vous');
      input.value='';return;
    }
    input.disabled=true;
    try{
      const encoded=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');
        reader.onerror=()=>reject(new Error('Impossible de lire le fichier local.'));
        reader.readAsDataURL(file);
      });
      await api(endpoint,{method:'POST',body:JSON.stringify({
        filename:file.name,mime_type:file.type||'text/plain',base64:encoded
      })});
      await reload();
    }catch(error){showUiError(error,'Document du rendez-vous')}
    finally{input.disabled=false;input.value=''}
  });
}
function openEventModal(e=null,presetDate=null,presetTime=null,duplicate=false){
  if(e?.span_days && e.last_date){
    e={...e,instance_date:e.event_date,start_time:e.original_start??e.start_time,end_time:e.original_end??e.end_time};
  }
  const editing=!!e&&!duplicate;
  const reminders=Array.isArray(e?.reminders)
    ? e.reminders
    : e?.id
      ? (state.reminderRules||state.reminders).filter(r=>r.entity_type==='event'&&Number(r.entity_id)===Number(e.id)&&r.status!=='done').map(r=>({title:r.title||'',remind_at:(r.snoozed_until||r.remind_at||'').slice(0,16)}))
      : [];
  // Une occurrence de série affiche les rappels à sa date effective,
  // sans modifier les rappels modèles de la série.
  if(!Array.isArray(e?.reminders)&&e?.recurrence&&e.recurrence!=='none'&&e.instance_date&&e.event_date&&e.instance_date!==e.event_date){
    const difference=parseYMD(e.instance_date).getTime()-parseYMD(e.event_date).getTime();
    for(const reminder of reminders){
      if(reminder.remind_at){
        const d=new Date(new Date(reminder.remind_at).getTime()+difference);
        reminder.remind_at=`${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      }
    }
  }
  openModal(`<h2>${duplicate?'Dupliquer le rendez-vous':editing?'Modifier le rendez-vous':'Nouveau rendez-vous'}</h2><form id="eventForm" class="form-grid event-form-compact">
    <div class="field full"><label>Titre</label><input name="title" required value="${esc(e?.title||'')}"></div>
    <div class="field"><label>Date</label><input name="event_date" type="date" required value="${esc(e?.instance_date||e?.event_date||presetDate||ymd(state.cursor))}"></div>
    <div class="field"><label>Dernier jour (facultatif)</label><input name="last_date" type="date" value="${esc(e?.last_date||'')}"></div>
    <div class="field"><label>Catégorie</label><select name="category"><option value="general">Général</option><option value="medical">Médical</option><option value="important">Important / deadline</option></select></div>
    <div class="field"><label>Couleur</label><select name="color"><option value="auto">Automatique (catégorie)</option><option value="sage">Vert sauge</option><option value="mauve">Mauve pastel</option><option value="gold">Doré doux</option><option value="red">Rouge pastel</option><option value="pink">Rose poudré</option><option value="blue">Bleu grisé</option><option value="peach">Pêche</option><option value="cream">Jaune crème</option><option value="deep-blue">Bleu ardoise pastel</option><option value="deep-green">Vert forêt doux</option></select></div>
    <div class="field"><label>Début</label><input name="start_time" type="time" value="${esc(e?.start_time||presetTime||'')}"></div>
    <div class="field"><label>Fin</label><input name="end_time" type="time" value="${esc(e?.end_time||'')}"></div>
    <div class="field"><label>Lieu</label><input name="location" value="${esc(e?.location||'')}"></div>
    <div class="field"><label>Contact</label><input name="contact" value="${esc(e?.contact||'')}"></div>
    <div class="field"><label>Temps de trajet</label><input name="travel_time" placeholder="ex. 25 min ou 1h10" value="${esc(e?.travel_time||'')}"></div>
    <div id="eventTemplateHint" class="field-help full"></div>
    <div class="field full"><label for="eventUrlField">URL du rendez-vous</label><input id="eventUrlField" name="url" type="url" placeholder="https://…" value="${esc(e?.url||'')}"><a id="eventOpenUrl" class="event-open-url hidden" href="#" target="_blank" rel="noopener noreferrer" aria-label="Ouvrir le lien du rendez-vous">↗ Ouvrir le lien dans le navigateur</a></div>
    ${editing&&Array.isArray(e?.admin_links)&&e.admin_links.length?`<div class="field full"><div class="event-admin-links"><strong>Démarches liées</strong><span>${e.admin_links.map(x=>esc(x.title)).join(" · ")}</span><button type="button" id="eventOpenAdmin" class="secondary">↗ Ouvrir dans Administratif</button></div></div>`:""}
    <div class="field"><label>Récurrence</label><select name="recurrence"><option value="none">Aucune</option><option value="daily">Tous les jours</option><option value="weekly">Toutes les semaines</option><option value="monthly">Tous les mois</option><option value="yearly">Tous les ans</option><option value="years">Tous les N ans</option></select></div><div class="field" id="eventYearsField" hidden><label>Intervalle en années<input name="repeat_years" type="number" min="1" max="50" step="1" value="1"></label></div>
    <div class="field"><label>Statut</label><select name="status"><option value="planned">Prévu</option><option value="done">Effectué</option><option value="cancelled">Annulé</option></select></div>
    <div class="field full checkline"><input id="showInMonth" name="show_in_month" type="checkbox" ${e?.show_in_month===0?'':'checked'}><label for="showInMonth">Afficher aussi dans le mensuel</label></div>
    <div class="field full"><label>Notes du rendez-vous</label><textarea name="notes">${esc(e?.notes||'')}</textarea></div>
    ${editing?'<fieldset class="field full event-document-editor"><legend>Documents du rendez-vous</legend><p class="field-help">PDF, images ou TXT, 4 Mo par fichier. Ces documents restent locaux et sont communs aux occurrences d’un rendez-vous récurrent.</p><div id="eventAttachmentList" class="event-document-list"></div><label class="event-document-upload">＋ Joindre un document<input id="eventAttachmentInput" type="file" accept=".pdf,.png,.jpg,.jpeg,.txt" aria-label="Joindre un fichier à ce rendez-vous"></label></fieldset>':'<p class="field full field-help">Enregistre d’abord le rendez-vous pour pouvoir lui joindre des documents locaux.</p>'}
    ${reminderEditor(reminders,'du rendez-vous',e?.instance_date||e?.event_date||presetDate||ymd(state.cursor))}
    <div id="eventSaveError" class="form-error field full hidden"></div>
    <div class="form-actions field full event-form-actions">${editing?'<button type="button" id="eventMore" class="event-more" aria-label="Actions du rendez-vous" title="Actions du rendez-vous">⋯</button>':''}<button type="button" id="cancelEvent">Annuler</button><button id="saveEvent" class="primary" type="submit">${duplicate?'Créer la copie':'Enregistrer'}</button></div>
  </form>`);
  $('#eventOpenAdmin')?.addEventListener('click',async()=>{
    closeModal();showView('admin');
    if(typeof loadLifeTools==='function')await loadLifeTools();
    const adminId=e.admin_links[0]?.id;
    const card=$('#adminList .life-card[data-admin-id="'+adminId+'"]');
    if(card){card.scrollIntoView({block:'center',behavior:'smooth'});card.classList.add('life-admin-highlight')}
  });
  if(editing)wireEventDocumentEditor(e);
  const f=$('#eventForm'); f.category.value=e?.category||'general'; f.color.value=e?.color||'auto'; f.recurrence.value=e?.recurrence?.startsWith('years:')?'years':e?.recurrence||'none';f.repeat_years.value=e?.recurrence?.startsWith('years:')?e.recurrence.split(':')[1]:'1';const yearlyFields=()=>{$('#eventYearsField').hidden=f.recurrence.value!=='years';f.repeat_years.required=f.recurrence.value==='years'};f.recurrence.addEventListener('change',yearlyFields);yearlyFields(); f.status.value=e?.status||'planned'; wireReminderEditor(); $('#cancelEvent').onclick=closeModal;
  // Link remains visible in the form while editing; changing the URL updates
  // its target immediately, without requiring a save or hidden menu.
  const urlInput=f.elements.url,link=$('#eventOpenUrl');
  const refreshEventLink=()=>{
    const valid=safeCalendarEventUrl(urlInput.value);
    link.classList.toggle('hidden',!valid);
    if(valid){link.href=valid;link.title=valid}
    else{link.removeAttribute('href');link.removeAttribute('title')}
  };
  urlInput.addEventListener('input',refreshEventLink);
  refreshEventLink();
  $('#eventMore')?.addEventListener('click',ev=>{
    const valid=safeCalendarEventUrl(urlInput.value);
    showAtelierContextMenu(ev.currentTarget,[
      {label:'Dupliquer le rendez-vous',run:()=>$('#duplicateEventAction')?.click()},
      ...(valid?[{label:'↗ Ouvrir le lien',run:()=>window.open(valid,'_blank','noopener,noreferrer')}]:[]),
      {label:'Supprimer le rendez-vous',danger:true,run:()=>$('#deleteEventAction')?.click()}
    ]);
  });
  if(editing){
    const hidden=document.createElement('div');hidden.hidden=true;
    hidden.innerHTML='<button type="button" id="duplicateEventAction"></button><button type="button" id="deleteEventAction"></button>';f.appendChild(hidden);
  }
  $('#duplicateEventAction')?.addEventListener('click',()=>{
    const fd=new FormData(f); const copy=Object.fromEntries(fd.entries());
    copy.show_in_month=f.show_in_month.checked; copy.all_day=!copy.start_time;
    try{copy.reminders=collectReminders()}catch(err){
      const error=$('#eventSaveError');error.textContent=err.message;error.classList.remove('hidden');return;
    }
    // Le titre reste strictement identique : jamais de « (1) » ajouté automatiquement.
    openEventModal(copy,copy.event_date,copy.start_time,true);
  });
  $('#deleteEventAction')?.addEventListener('click',async()=>{
    const confirmed=await askUiConfirm('Supprimer le rendez-vous','Supprimer « '+(e.title||'ce rendez-vous')+' » et ses rappels associés ? Si ce rendez-vous est récurrent, toutes ses occurrences seront supprimées.','Supprimer',true);
    if(!confirmed)return;
    const result=await runUiAction('Impossible de supprimer le rendez-vous',()=>api('/api/events/'+e.id,{method:'DELETE'}));
    if(!result.ok)return;
    closeModal();
    await refresh();
  });
  const touched={category:false,contact:false,travel_time:false}; let templateTimer=null;
  if(!editing){
    f.category.addEventListener('change',()=>touched.category=true);
    f.contact.addEventListener('input',()=>touched.contact=true);
    f.travel_time.addEventListener('input',()=>touched.travel_time=true);
    f.title.addEventListener('input',()=>{clearTimeout(templateTimer);templateTimer=setTimeout(()=>applyEventTemplate(f,touched),300)});
  }
  f.addEventListener('submit',async ev=>{
    ev.preventDefault();
    const submit=$('#saveEvent'), error=$('#eventSaveError');
    error.classList.add('hidden'); error.textContent='';
    submit.disabled=true; submit.textContent='Enregistrement…';
    if(!editing) await applyEventTemplate(f,touched);
    const fd=new FormData(f);
    const payload=Object.fromEntries(fd.entries());
    if(payload.recurrence==='years')payload.recurrence='years:'+payload.repeat_years;delete payload.repeat_years;
    payload.show_in_month=f.show_in_month.checked;
    payload.all_day=!payload.start_time;
    try{payload.reminders=collectReminders()}catch(err){
      error.textContent=err.message;error.classList.remove('hidden');
      submit.disabled=false;submit.textContent=duplicate?'Créer la copie':'Enregistrer';return;
    }
    let route=editing?`/api/events/${e.id}`:'/api/events';
    if(editing&&e.recurrence&&e.recurrence!=='none'){
      const scope=await chooseRecurringEventScope('Modifier');
      if(!scope){
        openEventModal({...e,...payload,id:e.id,instance_date:e.instance_date,reminders:payload.reminders});
        return;
      }
      const instanceDate=e.instance_date||e.event_date;
      if(scope==='single'){
        route=`/api/events/${e.id}/edit-instance`;
        payload.instance_date=instanceDate;
        payload.recurrence='none';
      }else{
        // Adapter la date de base de toute la série sans déplacer son ancrage
        // lorsque l'on édite une occurrence autre que la première.
        const gap=parseYMD(instanceDate).getTime()-parseYMD(e.event_date).getTime();
        const newBase=new Date(parseYMD(payload.event_date).getTime()-gap);
        payload.event_date=ymd(newBase);
        payload.reminders=payload.reminders.map(rem=>{
          const d=new Date(new Date(rem.remind_at).getTime()-gap);
          return {...rem,remind_at:`${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`};
        });
      }
    }
    const result=await runUiAction("Impossible d’enregistrer le rendez-vous",()=>api(route,{method:editing?'PUT':'POST',body:JSON.stringify(payload)}));
    if(!result.ok){
      if(!document.contains(f)){
        openEventModal({...e,...payload,id:e.id,instance_date:e.instance_date,reminders:payload.reminders});
      }else{
        error.textContent=result.error?.message||'Le rendez-vous n’a pas pu être enregistré.';
        error.classList.remove('hidden');
        submit.disabled=false; submit.textContent=duplicate?'Créer la copie':'Enregistrer';
      }
      return;
    }
    closeModal();
    state.cursor=parseYMD(payload.event_date);
    await refresh();
  });
}

function openTaskModal(t=null,presetObjectiveNodeId=null){
  const editing=!!t?.id;
  const originView=state.view;
  const libraryContext=originView==='library'&&typeof librarySelectedDomainId!=='undefined'
    ? {domainId:librarySelectedDomainId,notebookId:librarySelectedNotebookId,pageId:librarySelectedPageId,editorMode:typeof libraryEditorMode!=='undefined'?libraryEditorMode:'write'}
    : null;
  const linkedObjectiveId=editing?t.objective_node_id:presetObjectiveNodeId;
  const reminders=editing
    ? state.reminders.filter(r=>r.entity_type==='task'&&r.entity_id===t.id&&r.status!=='done').map(r=>({title:r.title||'',remind_at:(r.snoozed_until||r.remind_at).slice(0,16)}))
    : [];
  openModal(`<h2>${editing?'Modifier la tâche':'Nouvelle tâche'}</h2><form id="taskForm" class="form-grid">
    <div class="field full"><label>Tâche</label><input name="title" required value="${esc(t?.title||'')}"></div>
    <div class="field"><label>Date</label><input name="due_date" type="date" value="${esc(t?.due_date||ymd(new Date()))}"></div>
    <div class="field"><label>Heure</label><input name="due_time" type="time" value="${esc(t?.due_time||'')}"></div>
    <div class="field full"><label>Bibliothèque / sous-objectif lié</label><select name="objective_node_id">${objectiveSelectOptions(linkedObjectiveId)}</select><div class="field-help">Facultatif : la tâche apparaîtra aussi dans le domaine ou le sous-objectif choisi.</div></div>
    <div class="field full checkline"><input id="important" name="important" type="checkbox" ${t?.important?'checked':''}><label for="important">Important 👺</label></div>
    <div class="field full"><label>Notes</label><textarea name="notes">${esc(t?.notes||'')}</textarea></div>
    ${reminderEditor(reminders,'de la tâche',t?.due_date||ymd(new Date()))}
    <div class="form-actions field full"><button type="button" id="cancelTask">Annuler</button><button id="saveTask" class="primary" type="button">Enregistrer</button></div>
  </form>`);
  const f=$('#taskForm');wireReminderEditor();if(typeof wireNoEnterSubmit==='function')wireNoEnterSubmit(f);
  $('#cancelTask').onclick=closeModal;
  $('#saveTask').onclick=async()=>{
    if(!f.reportValidity())return;
    const submit=$('#saveTask');submit.disabled=true;submit.textContent='Enregistrement…';
    const fd=new FormData(f),payload=Object.fromEntries(fd.entries());
    payload.objective_node_id=payload.objective_node_id||null;
    payload.important=f.important.checked;
    payload.reminders=collectReminders();
    const result=await runUiAction("Impossible d’enregistrer la tâche",()=>api(editing?`/api/tasks/${t.id}`:'/api/tasks',{method:editing?'PUT':'POST',body:JSON.stringify(payload)}));
    if(!result.ok){submit.disabled=false;submit.textContent='Enregistrer';return}
    closeModal();await refresh();
    if(originView==='library'&&libraryContext?.domainId&&typeof loadLibraryNotebooks==='function'){
      librarySelectedDomainId=libraryContext.domainId;
      librarySelectedNotebookId=libraryContext.notebookId;
      librarySelectedPageId=libraryContext.pageId;
      libraryEditorMode=libraryContext.editorMode;
      showView('library');
      $('#libraryHubPanel')?.classList.add('hidden');
      $('#libraryDomainPanel')?.classList.remove('hidden');
      await loadLibraryNotebooks(libraryContext.domainId,libraryContext.notebookId,libraryContext.pageId);
    }else if(originView&&originView!==state.view){
      showView(originView);
    }
  };
}

function openPostponeEventModal(e){
  const date=e?.instance_date||e?.event_date||ymd(new Date());
  const time=e?.start_time||'09:00';
  openModal(`<h2>Reporter le rendez-vous</h2><form id="postponeEventForm" class="form-grid">
    <div class="field"><label>Nouvelle date</label><input id="postponeEventDate" type="date" required value="${esc(date)}"></div>
    <div class="field"><label>Nouvelle heure</label><input id="postponeEventTime" type="time" required value="${esc(time)}"></div>
    <div id="postponeEventError" class="form-error field full hidden"></div>
    <div class="form-actions field full"><button type="button" id="cancelPostponeEvent">Annuler</button><button id="submitPostponeEvent" class="primary" type="submit">Reporter</button></div>
  </form>`);
  $('#cancelPostponeEvent').onclick=closeModal;
  $('#postponeEventForm').onsubmit=async ev=>{
    ev.preventDefault();
    const submit=$('#submitPostponeEvent'), error=$('#postponeEventError');
    const new_date=$('#postponeEventDate').value, new_time=$('#postponeEventTime').value;
    error.classList.add('hidden'); error.textContent='';
    submit.disabled=true; submit.textContent='Report…';
    try{
      await api(`/api/events/${e.id}/postpone-instance`,{method:'PUT',body:JSON.stringify({instance_date:e.instance_date||e.event_date,new_date,new_time})});
      closeModal();
      await refresh();
    }catch(err){
      error.textContent=err?.message||'Le report a échoué.';
      error.classList.remove('hidden');
      submit.disabled=false; submit.textContent='Reporter';
      showUiError(err,'Impossible de reporter le rendez-vous');
    }
  };
}

function openSnooze(r){
  const raw=(r.snoozed_until||r.remind_at||'').slice(0,16);
  const deliveryKey=r.id+':'+(r.snoozed_until||r.remind_at);
  openModal(`<h2>Reporter le rappel</h2><form id="snoozeForm" class="form-grid">
    <div class="field"><label>Nouvelle date</label><input id="snoozeDate" type="date" required value="${esc(raw.slice(0,10)||ymd(new Date()))}"></div>
    <div class="field"><label>Nouvelle heure</label><input id="snoozeTime" type="time" required value="${esc(raw.length>=16?raw.slice(11,16):'')}"></div>
    <div id="snoozeError" class="form-error field full hidden" role="status"></div>
    <div class="form-actions field full"><button type="button" id="cancelSnooze">Annuler</button><button id="submitSnooze" class="primary">Reporter</button></div>
  </form>`);
  $('#cancelSnooze').onclick=closeModal;
  $('#snoozeForm').onsubmit=async e=>{
    e.preventDefault();
    const form=e.currentTarget,submit=form.querySelector('#submitSnooze'),error=form.querySelector('#snoozeError');
    if(submit.disabled)return;
    const when=`${form.querySelector('#snoozeDate').value}T${form.querySelector('#snoozeTime').value}`;
    error.classList.add('hidden');error.textContent='';submit.disabled=true;submit.textContent='Report…';
    try{
      await api(`/api/reminders/${r.id}/snooze`,{method:'PUT',body:JSON.stringify({snoozed_until:when})});
      const update=item=>item.id===r.id?{...item,snoozed_until:when}:item;
      state.reminders=state.reminders.map(update);
      state.reminderRules=(state.reminderRules||[]).map(update);
      shown.delete(deliveryKey);
      if(form.isConnected)closeModal();
      // A report changes this reminder only; don't wait for eleven unrelated lists.
      renderReminders();
    }catch(err){
      error.textContent=err?.message||'Le report a échoué. Réessaie.';
      error.classList.remove('hidden');
    }finally{submit.disabled=false;submit.textContent='Reporter'}
  };
}

function localIsoSeconds(d=new Date()){
  return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
async function checkDue(){
  try{
    const native=await api('/api/native-reminders/status');
    if(native.available&&native.enabled&&!native.error)return;
    const due=await api(`/api/reminders/due?now=${encodeURIComponent(localIsoSeconds())}`);
    due.forEach(r=>notifyReminder(r));
  }catch(e){
    console.warn('[Atelier] Vérification des rappels impossible',e);
  }
}
const shown=new Set();
function notifyReminder(r){
  const deliveryKey=r.id+':'+(r.snoozed_until||r.remind_at);
  if(shown.has(deliveryKey))return;
  if(typeof lifeReminderChime==='function')lifeReminderChime();
  const title=r.title||r.entity_title||`Rappel #${r.id}`;
  const kind=reminderKindLabel(r);
  const when=formatReminderMoment(r.snoozed_until||r.remind_at);

  try{
    if('Notification' in window && Notification.permission==='granted'){
      const systemNotification=new Notification(`🔔 Rappel : ${title}`,{
        body:`${when} · ${kind}\nClique pour ouvrir L’Atelier.`,
        requireInteraction:notificationPersistentPreference(),
        tag:`atelier-reminder-${r.id}`,
        renotify:true
      });
      systemNotification.onclick=()=>{
        try{window.focus()}catch(_){}
        showView('reminders');
        systemNotification.close();
      };
    }
  }catch(e){
    console.warn('[Atelier] Notification système impossible',e);
  }

  const t=document.createElement('div');
  t.className='toast';
  t.innerHTML=`<strong>🔔 ${esc(title)}</strong><div class="task-meta">${esc(when)} · ${esc(kind)}</div><div class="task-actions"><button class="finish reminder-icon-action" title="Fini" aria-label="Fini">✓</button><button class="later reminder-icon-action" title="Reporter" aria-label="Reporter">↪</button></div>`;
  t.querySelector('.finish').onclick=async()=>{await api(`/api/reminders/${r.id}/done`,{method:'PUT',body:'{}'});shown.delete(deliveryKey);t.remove();await refresh()};
  t.querySelector('.later').onclick=()=>{shown.delete(deliveryKey);t.remove();openSnooze(r)};
  $('#toastArea').appendChild(t);
  shown.add(deliveryKey);
}

async function checkRuntimeCompatibility(){
  try{
    const r=await fetch('/api/runtime-version',{cache:'no-store'});
    if(!r.ok) throw new Error('runtime endpoint unavailable');
    const data=await r.json();
    const uiText=document.querySelector('.eyebrow')?.textContent||'';
    const m=uiText.match(/(\d+\.\d+\.\d+)/);
    const uiVersion=m?m[1]:'';
    if(uiVersion && data.version!==uiVersion){
      showUiError(new Error(`Interface ${uiVersion}, serveur Python ${data.version}. Arrête puis relance complètement L’Atelier.`),'Serveur Python à redémarrer');
      return false;
    }
    return true;
  }catch(err){
    showUiError(new Error("Un ancien serveur Python de L’Atelier est probablement encore actif. Ferme complètement L’Atelier puis relance-le."),'Serveur Python trop ancien');
    return false;
  }
}

document.getElementById('globalHomeShortcut')?.addEventListener('click',()=>{
  if(state.view==='library'&&typeof libraryLeaveExpanded==='function')libraryLeaveExpanded();
  showView('home');
});
// Replier le tiroir après la sélection d'une rubrique, sans gêner son déplacement.
document.querySelectorAll('#sideNav [data-view]').forEach(button=>button.addEventListener('click',()=>{
  setSideNavCollapsed(true);
}));
function showView(view){
  // Users who last visited a retired page must not get a blank view on F5.
  if(!document.getElementById(view+'View'))view='home';
  const enteringLibrary=view==='library'&&state.view!=='library';
  const changingView=view!==state.view;
  if(state.view==='library'&&view!=='library'&&typeof persistLibraryBeforeNavigation==='function')persistLibraryBeforeNavigation();
  if(state.view==='library'&&view!=='library'&&typeof libraryLeaveExpanded==='function')libraryLeaveExpanded();
  state.view=view;
  // Le menu flottant ne doit pas recouvrir les actions de la nouvelle rubrique,
  // notamment « + Rendez-vous » du semainier ouvert depuis l'Accueil.
  // Sa position mémorisée reste inchangée : seul le tiroir est replié.
  if(changingView && !$('#sideNav').classList.contains('is-collapsed')) setSideNavCollapsed(true);
  if(view!=='recipe' && view!=='settings') localStorage.setItem('atelierLastView',view);
  $$('.tabs button').forEach(x=>x.classList.toggle('active',x.dataset.view===view));
  $$('.view').forEach(v=>v.classList.remove('active-view'));
  $(`#${view}View`).classList.add('active-view');
  const titles={home:'Accueil',calendar:'Calendrier',tasks:'Tâches',library:'Bibliothèque',reminders:'Rappels',organisation:'Habitudes & routines',budget:'Budget et dépenses',kitchen:'Alimentation',cuisine:'Cuisine',recipe:'Recette',settings:'Paramètres',trackers:'Trackers',admin:'Administratif',captures:'Boîte de réception'};
  $('#pageTitle').textContent=localStorage.getItem('atelierNavLabel_'+view)||titles[view]||'L’Atelier';
  if(view==='settings'){
    renderSettings();
    if(typeof loadTrackerArchiveHistory==='function')loadTrackerArchiveHistory();
  }
  if(view==='budget')loadBudget();
  if(['trackers','admin','captures'].includes(view)&&typeof loadLifeTools==='function')loadLifeTools();
  document.body.classList.toggle('home-active',view==='home');
  if(view==='calendar') applyCalendarMode();
  if(view==='home')reflowHomeCanvasViewport();
  if(view==='organisation'||view==='calendar') refreshOrganisation();
  syncGlobalLayoutEditing();
  // Ne pas reconstruire un éditeur à partir d'un état ancien pendant le changement d'onglet.
  if(enteringLibrary&&typeof librarySelectedDomainId!=='undefined'&&librarySelectedDomainId){
    window.__atelierLibraryViewRestoring=true;
    render();
    Promise.all([...librarySaveQueues.values()].map(p=>p.catch(()=>false))).then(async()=>{
      const domain=librarySelectedDomainId,notebook=librarySelectedNotebookId,page=librarySelectedPageId;
      if(domain&&state.view==='library')await loadLibraryNotebooks(domain,notebook,page);
    }).catch(err=>showUiError(err,'Impossible de restaurer la Bibliothèque')).finally(()=>{window.__atelierLibraryViewRestoring=false});
  }else render();
  // Si l'utilisateur quitte l'Accueil pendant le chargement initial,
  // activer le canvas à son retour une fois les données disponibles.
  if(view==='home'&&homeCanvasActivationReady&&!homeCanvasReady)requestAnimationFrame(activateHomeCanvas);
}
function setCalendarMode(mode){state.calendarMode=mode;applyCalendarMode();}
function applyCalendarMode(){
  $$('.calendar-modes button').forEach(b=>b.classList.toggle('active',b.dataset.calendarMode===state.calendarMode));
  $$('.calendar-panel').forEach(p=>p.classList.remove('active-calendar-panel'));
  $(`#${state.calendarMode}Panel`).classList.add('active-calendar-panel');
}

document.querySelectorAll('.tabs button[data-view]').forEach(b=>b.addEventListener('click',()=>showView(b.dataset.view)));

function syncSideNavEdge(left){
  const nav=$('#sideNav');
  if(!nav)return;
  const width=nav.offsetWidth||220;
  const onLeft=left+(width/2)<window.innerWidth/layoutUiScale()/2;
  nav.classList.toggle('side-nav-on-left',onLeft);
  const collapseX=onLeft?-(left+width):(window.innerWidth/layoutUiScale()-left);
  nav.style.setProperty('--side-nav-collapse-x',collapseX+'px');
}

function setSideNavCollapsed(collapsed){
  const nav=$('#sideNav');
  if(!nav)return;
  const storedLeft=parseFloat(nav.style.left);
  const left=Number.isFinite(storedLeft)?storedLeft:nav.getBoundingClientRect().left/layoutUiScale();
  syncSideNavEdge(left);
  nav.classList.toggle('is-collapsed',collapsed);
  nav.inert=!!collapsed;
  nav.setAttribute('aria-hidden',String(!!collapsed));
  localStorage.setItem('atelierSideNavCollapsed',collapsed?'1':'0');
  const headerButton=$('#sideNavHeaderToggle');
  if(headerButton){
    headerButton.setAttribute('aria-expanded',String(!collapsed));
    headerButton.setAttribute('aria-label',collapsed?'Ouvrir le tiroir des rubriques':'Fermer le tiroir des rubriques');
    headerButton.title=collapsed?'Ouvrir le tiroir des rubriques':'Fermer le tiroir des rubriques';
  }

}

function clampSideNavPosition(left,top){
  const nav=$('#sideNav');
  const width=nav?.offsetWidth||220;
  const height=nav?.offsetHeight||260;
  const minLeft=0;
  const maxLeft=Math.max(minLeft,window.innerWidth/layoutUiScale()-width);
  const minTop=8;
  const maxTop=Math.max(minTop,window.innerHeight/layoutUiScale()-height-8);
  return {left:Math.min(maxLeft,Math.max(minLeft,left)),top:Math.min(maxTop,Math.max(minTop,top))};
}

function applySideNavPosition(pos=null){
  const nav=$('#sideNav');
  if(!nav)return;
  let saved=pos;
  if(!saved){
    try{saved=JSON.parse(localStorage.getItem('atelierSideNavPosition')||'null')}catch(e){saved=null}
  }
  const fallback={left:window.innerWidth/layoutUiScale()-(nav.offsetWidth||220),top:84};
  // Une position intermédiaire est valide pendant le glisser : ne jamais
  // effacer la préférence lorsque le tiroir traverse le milieu de l'écran.
  // Le clamp suivant suffit à garder le tiroir visible à l'écran.
  // null/chaîne vide ne doivent jamais être interprétés comme une coordonnée zéro.
  // Sinon un réglage partiel replaçait silencieusement le tiroir à gauche.
  const coordinate=(value,defaultValue)=>{
    if(value===null||value===undefined||value==='')return defaultValue;
    const numeric=Number(value);
    return Number.isFinite(numeric)?numeric:defaultValue;
  };
  const next=clampSideNavPosition(coordinate(saved?.left,fallback.left),coordinate(saved?.top,fallback.top));
  nav.style.left=next.left+'px';
  nav.style.right='auto';
  nav.style.top=next.top+'px';
  syncSideNavEdge(next.left);
  return next;
}

function initSideNavDrag(){
  const nav=$('#sideNav'), handle=$('#sideNavDragHandle');
  if(!nav||!handle)return;
  let active=false,startX=0,startY=0,startLeft=0,startTop=0;
  handle.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    e.preventDefault();
    const rect=nav.getBoundingClientRect();
    active=true;startX=e.clientX;startY=e.clientY;startLeft=parseFloat(nav.style.left)||rect.left/layoutUiScale();startTop=parseFloat(nav.style.top)||rect.top/layoutUiScale();
    handle.setPointerCapture?.(e.pointerId);
    nav.classList.add('is-dragging');
  });
  handle.addEventListener('pointermove',e=>{
    if(!active)return;
    const next=applySideNavPosition({left:startLeft+(e.clientX-startX)/layoutUiScale(),top:startTop+(e.clientY-startY)/layoutUiScale()});
    if(next)localStorage.setItem('atelierSideNavPosition',JSON.stringify(next));
  });
  const stop=e=>{
    if(!active)return;
    active=false;
    nav.classList.remove('is-dragging');
    try{handle.releasePointerCapture?.(e.pointerId)}catch(_){}
  };
  handle.addEventListener('pointerup',stop);
  handle.addEventListener('pointercancel',stop);
}

applySideNavPosition();
const sideNavInitiallyCollapsed=localStorage.getItem('atelierSideNavCollapsed')==='1';
setSideNavCollapsed(sideNavInitiallyCollapsed);
initSideNavDrag();
window.addEventListener('resize',()=>{
  const next=applySideNavPosition();
  if(next)localStorage.setItem('atelierSideNavPosition',JSON.stringify(next));
});
$('#sideNavHeaderToggle')?.addEventListener('click',()=>setSideNavCollapsed(!$('#sideNav').classList.contains('is-collapsed')));
$('#addStandaloneReminder').onclick=()=>openReminderModal();
$$('.calendar-modes button').forEach(b=>b.addEventListener('click',()=>setCalendarMode(b.dataset.calendarMode)));
$('#openCalendarCard').onclick=()=>{if(!globalLayoutEditing)showView('calendar')};
$('#upcomingTitle')?.addEventListener('click',()=>{if(!globalLayoutEditing)showView('calendar')});
$('#homeBudgetTitle')?.addEventListener('keydown',event=>{
  if(!globalLayoutEditing&&(event.key==='Enter'||event.key===' ')){
    event.preventDefault();showView('budget');
  }
});
$('#homeBudgetWidget')?.addEventListener('click',event=>{
  if(globalLayoutEditing||event.target.closest('button,a,input,[data-layout-control]'))return;
  showView('budget');
});
$('#homeTodoOpenTasks')?.addEventListener('click',()=>{if(!globalLayoutEditing)showView('tasks')});
$('#homeDeadlineTitle')?.addEventListener('click',()=>{if(!globalLayoutEditing)showView('reminders')});
$('#openCalendarFromUpcoming').onclick=()=>{if(!globalLayoutEditing)showView('calendar')};
$('#openTasksFromHome').onclick=()=>showView('tasks');
$('#addLibraryDomain').onclick=()=>openLibraryDomainCreateModal();
$('#libraryBack').onclick=()=>closeLibraryDomain();
$('#addLibraryNotebook').onclick=()=>{if(librarySelectedDomainId)openLibraryNotebookModal(librarySelectedDomainId)};
$('#addLibrarySubgoal').onclick=()=>{if(librarySelectedDomainId)openLibrarySubgoalModal(librarySelectedDomainId)};
$('#addLibraryTask').onclick=()=>{if(librarySelectedDomainId)openTaskModal(null,librarySelectedDomainId)};
$('#libraryDomainConfigure').onclick=()=>{const d=objectiveNodeById(librarySelectedDomainId);if(d)openLibraryDomainConfigModal(d)};
$('#libraryDomainDelete').onclick=()=>{const d=objectiveNodeById(librarySelectedDomainId);if(d)deleteLibraryDomain(d)};
$('#libraryNotebookEdit').onclick=()=>{const n=(libraryNotebookState.sections||[]).find(x=>Number(x.id)===Number(librarySelectedNotebookId));if(n)openLibraryNotebookModal(librarySelectedDomainId,n)};
$('#libraryNotebookDelete').onclick=()=>{const n=(libraryNotebookState.sections||[]).find(x=>Number(x.id)===Number(librarySelectedNotebookId));if(n)deleteLibraryNotebook(librarySelectedDomainId,n)};
const addCurrentLibraryPage=()=>{const n=(libraryNotebookState.sections||[]).find(x=>Number(x.id)===Number(librarySelectedNotebookId));if(n)createLibraryPage(n)};
$('#addLibraryPage').onclick=addCurrentLibraryPage;
$('#addLibraryPageSmall').onclick=addCurrentLibraryPage;


$('#prevMonth').onclick=()=>{state.cursor=new Date(state.cursor.getFullYear(),state.cursor.getMonth()-1,1);refresh()}; $('#nextMonth').onclick=()=>{state.cursor=new Date(state.cursor.getFullYear(),state.cursor.getMonth()+1,1);refresh()};
$('#prevWeek').onclick=()=>{state.cursor.setDate(state.cursor.getDate()-7);state.cursor=new Date(state.cursor);refresh()}; $('#nextWeek').onclick=()=>{state.cursor.setDate(state.cursor.getDate()+7);state.cursor=new Date(state.cursor);refresh()};
const DATE_FORMAT_OPTIONS={
  long:{day:'numeric',month:'long',year:'numeric'},
  weekday:{weekday:'long',day:'numeric',month:'long',year:'numeric'},
  numeric:{day:'2-digit',month:'2-digit',year:'numeric'}
};
function dateFormatPreference(){
  const value=localStorage.getItem('atelierDateFormat')||'long';
  return DATE_FORMAT_OPTIONS[value]?value:'long';
}
function notificationPersistentPreference(){
  return localStorage.getItem('atelierNotificationPersistent')!=='0';
}
function formatTopDate(value,format=dateFormatPreference()){
  if(!value)return '';
  return parseYMD(value).toLocaleDateString('fr-FR',DATE_FORMAT_OPTIONS[format]||DATE_FORMAT_OPTIONS.long);
}
function syncTopDate(){
  const input=$('#jumpDate'), label=$('#jumpDateLabel');
  if(input&&label)label.textContent=formatTopDate(input.value);
}
const jumpDateInput=$('#jumpDate');
jumpDateInput.value=ymd(new Date());
syncTopDate();
$('#jumpDateLabel').onclick=()=>{
  if(typeof jumpDateInput.showPicker==='function')jumpDateInput.showPicker();
  else jumpDateInput.click();
};
jumpDateInput.onchange=e=>{
  syncTopDate();
  if(e.target.value){state.cursor=parseYMD(e.target.value);showView('calendar');refresh()}
};
$('#addTask').onclick=()=>openTaskModal(); $('#addEventWeek').onclick=()=>openEventModal(null,ymd(state.cursor)); $('#modalClose').onclick=closeModal;
$('#addShopping').onclick=()=>openShoppingModal(); $('#addFood').onclick=()=>openFoodModal(); $('#chooseMealIdea').onclick=()=>openMealIdeaPicker(); $('#validateShopping').onclick=()=>validateShoppingPurchases();
$('#homeMealIdeaPicker').onclick=()=>openMealIdeaPicker();
$('#addRecipe').onclick=()=>openRecipeModal(); $('#importRecipe').onclick=()=>openRecipeImportModal(); $('#addRecipeBook').onclick=()=>openRecipeBookModal();
// Un clic accidentel autour d'un formulaire ne le ferme plus : on protège ce qui est en cours d'écriture.
$('#modalBackdrop').addEventListener('click',e=>{ if(e.target===$('#modalBackdrop')) e.preventDefault(); });
function syncNotifyButton(){
  const b=$('#notifyBtn'); if(!b)return;
  const granted=('Notification' in window)&&Notification.permission==='granted';
  b.textContent=granted?'🔔':'🔕';
  b.classList.toggle('is-active',granted);
  b.title=granted?'Notifications activées':'Activer les notifications';
  b.setAttribute('aria-label',b.title);
}
$('#notifyBtn').onclick=async()=>{ if(!('Notification' in window)){showUiMessage('Notifications indisponibles','Cette version du moteur d’affichage ne prend pas en charge les notifications système.');return} await Notification.requestPermission(); syncNotifyButton(); renderSettings(); };

let settingsReturnView='home';
function notificationPermissionLabel(){
  if(!('Notification' in window))return 'Indisponibles';
  if(Notification.permission==='granted')return 'Autorisées';
  if(Notification.permission==='denied')return 'Bloquées';
  return 'Non autorisées';
}
function renderSettings(){
  const dateSelect=$('#settingsDateFormat');
  const preview=$('#settingsDatePreview');
  const persistent=$('#settingsNotificationPersistent');
  const status=$('#settingsNotificationStatus');
  const permission=$('#settingsNotificationPermission');
  if(dateSelect){
    dateSelect.value=dateFormatPreference();
    if(preview)preview.textContent=formatTopDate(ymd(new Date()),dateSelect.value);
  }
  if(persistent)persistent.checked=notificationPersistentPreference();
  if(status)status.textContent=notificationPermissionLabel();
  if(typeof renderCycleSettings==='function')renderCycleSettings();
  if(typeof lifeRenderSettings==='function')lifeRenderSettings();
  if(permission){
    const granted=('Notification' in window)&&Notification.permission==='granted';
    permission.textContent=granted?'Notifications autorisées':'Autoriser les notifications';
    permission.disabled=granted||!('Notification' in window);
  }
}

/* ALPHA 0.18.0 — mises à jour TEST et Nathan : même interface, données séparées. */
function atelierEditionChannel(){return location.port==='8877'?'Nathan':'TEST';}
let atelierUpdateCandidate=null,atelierUpdatePolling=false;
let atelierUpdateLastCheck=0,atelierUpdateCheckActive=false,atelierUpdateStarting=false;
let atelierUpdateVerified=false,atelierUpdateRetryTimer=null,atelierUpdateRetryCount=0;
const ATELIER_UPDATE_RETRY_DELAYS=[1000,3000,10000];
const ATELIER_UPDATE_NOTICE_INTERVAL=60*1000;
function atelierSetUpdateNotice(available){
  const dot=$('#settingsUpdateDot'),label=$('#settingsUpdateAvailable');
  const gear=$('#settingsBtn');
  if(dot)dot.classList.add('hidden');
  const star=$('#atelierUpdateStar');if(star){star.classList.toggle('has-update',available);star.title=available?'Installer la mise à jour et redémarrer':atelierUpdateVerified?'L’Atelier est à jour':'Vérifier les mises à jour';star.setAttribute('aria-label',star.title)}
  if(label)label.classList.toggle('hidden',!available);
  if(gear){
    gear.title=available?'Paramètres — mise à jour disponible':'Paramètres';
    gear.setAttribute('aria-label',gear.title);
  }
}
function atelierUpdateErrorMessage(error){
  if(error?.name==='AbortError')return 'La vérification prend trop de temps.';
  if(error instanceof TypeError)return 'Connexion à L’Atelier interrompue.';
  return error?.message||'La vérification n’a pas abouti.';
}
function atelierRetryUpdateCheck(){
  if(atelierUpdateRetryTimer||atelierUpdateRetryCount>=ATELIER_UPDATE_RETRY_DELAYS.length)return;
  const delay=ATELIER_UPDATE_RETRY_DELAYS[atelierUpdateRetryCount++];
  atelierUpdateRetryTimer=setTimeout(()=>{
    atelierUpdateRetryTimer=null;
    atelierCheckForUpdates({automatic:true,force:true});
  },delay);
}
async function atelierCheckForUpdates({automatic=false,force=false}={}){
  if(atelierUpdatePolling||atelierUpdateCheckActive)return;
  if(automatic&&(document.visibilityState==='hidden'||
      !force&&Date.now()-atelierUpdateLastCheck<ATELIER_UPDATE_NOTICE_INTERVAL))return;
  atelierUpdateCheckActive=true;
  if(atelierUpdateRetryTimer){clearTimeout(atelierUpdateRetryTimer);atelierUpdateRetryTimer=null}
  atelierUpdateLastCheck=Date.now();
  const check=$('#settingsCheckUpdates'),message=$('#settingsUpdateMessage');
  const install=$('#settingsInstallUpdate');
  if(check)check.disabled=true;
  if(!automatic&&message)message.textContent='Recherche de la dernière révision '+atelierEditionChannel()+' sur GitHub…';
  try{
    const result=await atelierUpdateRequest('/api/update/check',{timeout:45000});
    if(!result||typeof result.available!=='boolean'||
       !/^[0-9a-f]{40}$/.test(result.revision||'')){
      throw new Error('Réponse de mise à jour inattendue');
    }
    atelierUpdateCandidate=result.available?result.revision:null;
    atelierUpdateVerified=true;atelierUpdateRetryCount=0;
    const build=result.installed_build?' · build '+result.installed_build:'';
    const version=$('#settingsInstalledVersion');
    if(version)version.textContent=result.installed_version+' · '+atelierEditionChannel()+build;
    atelierSetUpdateNotice(result.available);
    if(install){
      install.hidden=!result.available;
      install.disabled=!result.available;
    }
    if(message){
      message.textContent=result.available
        ? (result.repair_required?'Des fichiers de cette installation sont incomplets ou modifiés. Réinstaller la livraison TEST réparera l’application. ':'Nouvelle livraison '+(result.latest_build?'build '+result.latest_build:'0.18.0')+' disponible. ')+ 'Une sauvegarde des données '+atelierEditionChannel()+' sera créée avant le redémarrage.'
        : 'L’Atelier '+atelierEditionChannel()+' est à jour · build '+(result.installed_build||'inconnu')+'. Référence de livraison : '+result.revision.slice(0,8)+'.';
    }
  }catch(error){
    // Keep an already verified immutable delivery; a failed check proves neither
    // that an update exists nor that this installation is current.
    atelierUpdateVerified=false;
    atelierSetUpdateNotice(!!atelierUpdateCandidate);
    if(message)message.textContent=atelierUpdateErrorMessage(error)+
      (atelierUpdateCandidate?' La mise à jour déjà détectée reste disponible.':' Aucune modification effectuée.')+
      (atelierUpdateRetryCount<ATELIER_UPDATE_RETRY_DELAYS.length?' Nouvelle tentative automatique…':' Tu peux réessayer avec l’étoile.');
    atelierRetryUpdateCheck();
  }finally{
    atelierUpdateCheckActive=false;
    if(check&&!atelierUpdatePolling)check.disabled=false;
  }
}

async function atelierUpdateRequest(url,opts={}){
  // Never time out or replay an installation POST: it may already be running.
  const {timeout=(opts.method||'GET')==='GET'?15000:0,...requestOptions}=opts;
  const controller=new AbortController(),timer=timeout?setTimeout(()=>controller.abort(),timeout):null;
  try{
    const response=await fetch(url,{cache:'no-store',...requestOptions,signal:controller.signal});
    let result;
    try{result=await response.json()}catch{throw new Error('Réponse de L’Atelier illisible. Relance la vérification.')}
    if(!response.ok)throw new Error(response.status===502?
      'Le serveur de mises à jour est momentanément inaccessible.':result.error||'Serveur indisponible');
    return result;
  }finally{clearTimeout(timer)}
}
async function atelierPollUpdate(){
  if(atelierUpdatePolling)return;
  atelierUpdatePolling=true;
  const message=$('#settingsUpdateMessage'),install=$('#settingsInstallUpdate'),check=$('#settingsCheckUpdates');
  const started=Date.now();
  let lastPhase='';
  while(Date.now()-started<15*60*1000){
    try{
      const state=await atelierUpdateRequest('/api/update/status');
      if(state.phase==='success'){
        message.textContent='Mise à jour installée. Redémarrage complet…';
        if(location.port==='8876' && window.chrome?.webview){
          try{
            const restart=await atelierUpdateRequest('/api/update/restart-window',{method:'POST',headers:{'X-Atelier-Update':'1'}});
            // The native host closes its server. Let the new window load the UI.
            if(restart.scheduled){
              setTimeout(()=>{
                message.textContent='Si cette fenêtre reste ouverte, ferme-la puis relance L’Atelier TEST.';
                atelierUpdatePolling=false;
                check.disabled=false;
              },55000);
              return;
            }
          }catch{
            message.textContent='Mise à jour installée. Ferme cette fenêtre puis relance L’Atelier TEST.';
            atelierUpdatePolling=false;
            check.disabled=false;
            return;
          }
        }
        atelierUpdatePolling=false;
        check.disabled=false;
        await atelierReloadWhenReady();
        return;
      }
      if(state.phase==='error'){
        message.textContent='Mise à jour interrompue : '+state.detail;
        check.disabled=false;install.disabled=false;
        atelierUpdatePolling=false;return;
      }
      if(state.detail)message.textContent=state.detail;
      lastPhase=state.phase;
    }catch(error){
      // Le serveur s'arrête temporairement; c'est normal.
      if(lastPhase==='stopping'||lastPhase==='backup'||lastPhase==='installing'){
        message.textContent='Redémarrage de L’Atelier '+atelierEditionChannel()+'… La page se reconnecte automatiquement.';
      }else{
        message.textContent='Connexion au serveur '+atelierEditionChannel()+' interrompue. Nouvelle tentative…';
      }
    }
    await new Promise(resolve=>setTimeout(resolve,1600));
  }
  message.textContent='Le redémarrage prend plus de temps que prévu. Vérifie la fenêtre '+atelierEditionChannel()+' et la sauvegarde avant de recommencer.';
  atelierUpdatePolling=false;check.disabled=false;
}
$('#settingsCheckUpdates').onclick=()=>atelierCheckForUpdates({automatic:false});
let atelierReloadPending=false;
async function atelierReloadWhenReady(){
  if(atelierReloadPending)return;
  atelierReloadPending=true;
  const message=$('#settingsUpdateMessage');
  try{
    if(location.port==='8876'){
      const deadline=Date.now()+30000;
      let ready=false;
      while(Date.now()<deadline){
        try{
          const runtime=await atelierUpdateRequest('/api/runtime-version',{timeout:1500});
          if(runtime.version==='0.18.0'){ready=true;break;}
        }catch{}
        if(message)message.textContent='Connexion à L’Atelier en cours…';
        await new Promise(resolve=>setTimeout(resolve,750));
      }
      if(!ready){
        const detail='Serveur local indisponible. Ferme puis relance L’Atelier TEST.';
        if(message)message.textContent=detail;
        if(!message?.getClientRects().length)window.alert(detail);
        return;
      }
    }
    window.location.replace('/?atelier_reloaded='+Date.now());
  }finally{atelierReloadPending=false;}
}
$('#settingsReloadUi')?.addEventListener('click',atelierReloadWhenReady);
if(location.port==='8876'){
  window.addEventListener('keydown',event=>{
    if(event.defaultPrevented || event.altKey || event.shiftKey)return;
    if(event.key==='F5' || (event.ctrlKey && event.key.toLowerCase()==='r')){
      event.preventDefault();
      atelierReloadWhenReady();
    }
  });
}
function atelierShowEdition(){
  const port=location.port;
  const edition=port==='8876'?'ALPHA TEST (8876)':port==='8877'?'Nathan (8877)':port==='8765'?'Stable (8765)':'Installation locale (port '+port+')';
  const label=$('#settingsRunningEdition');
  if(label)label.textContent='Fenêtre actuellement ouverte : '+edition+'. Si rien ne change, vérifie que tu as bien mis à jour cette installation.';
  const install=$('#settingsInstallUpdate');
  if(install)install.textContent='↓ Installer la mise à jour '+atelierEditionChannel();
}
atelierShowEdition();
// Alertes discrètes : jamais de mise à jour sans confirmation explicite.
setTimeout(()=>atelierCheckForUpdates({automatic:true,force:true}),1200);
atelierSetUpdateNotice(false);
setInterval(()=>atelierCheckForUpdates({automatic:true}),ATELIER_UPDATE_NOTICE_INTERVAL);
window.addEventListener('focus',()=>atelierCheckForUpdates({automatic:true,force:true}));
window.addEventListener('online',()=>atelierCheckForUpdates({automatic:true,force:true}));
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible')atelierCheckForUpdates({automatic:true,force:true});
});
async function atelierInstallUpdate({confirm=true}={}){
  if(!atelierUpdateCandidate||atelierUpdatePolling||atelierUpdateStarting)return;
  const message=$('#settingsUpdateMessage'),button=$('#settingsInstallUpdate'),check=$('#settingsCheckUpdates');
  const accepted=!confirm||await askUiConfirm('Installer la mise à jour '+atelierEditionChannel(),
    'L’Atelier enregistrera une sauvegarde, s’arrêtera brièvement, puis redémarrera seul. La version habituelle ne sera pas touchée.',
    'Installer et redémarrer');
  if(!accepted)return;
  atelierUpdateStarting=true;const star=$('#atelierUpdateStar');if(star)star.disabled=true;
  button.disabled=true;check.disabled=true;
  message.textContent='Démarrage de l’assistant de mise à jour…';
  try{
    if(window.atelierSafety){await window.atelierSafety.flush();await window.atelierSafety.request('snapshot',{browser:await window.atelierSafety.browserCopy()})}
    await atelierUpdateRequest('/api/update/start',{
      method:'POST',headers:{'Content-Type':'application/json','X-Atelier-Update':'1'},
      body:JSON.stringify({revision:atelierUpdateCandidate})
    });
    atelierPollUpdate();
  }catch(error){
    message.textContent='Impossible de commencer : '+(error?.message||'erreur inconnue');
    button.disabled=false;check.disabled=false;
  }finally{atelierUpdateStarting=false;if(star)star.disabled=false}
}
$('#settingsInstallUpdate').onclick=()=>atelierInstallUpdate();
const updateStar=$('#atelierUpdateStar'),updateToast=$('#atelierUpdateProgress');
updateStar.onclick=async()=>{if(atelierUpdateStarting||atelierUpdatePolling||atelierUpdateCheckActive)return;updateToast.hidden=false;if(!atelierUpdateCandidate)await atelierCheckForUpdates();if(atelierUpdateCandidate)await atelierInstallUpdate({confirm:false});else updateToast.textContent=$('#settingsUpdateMessage').textContent};
new MutationObserver(()=>{if(!updateToast.hidden)updateToast.textContent=$('#settingsUpdateMessage').textContent}).observe($('#settingsUpdateMessage'),{childList:true,subtree:true,characterData:true});
// Also bootstrap a full native restart when this update was installed by the older UI.
setTimeout(async()=>{try{const s=await atelierUpdateRequest('/api/update/status');if(s.phase==='success')await atelierUpdateRequest('/api/update/restart-window',{method:'POST',headers:{'X-Atelier-Update':'1'}})}catch{}},1500);
$('#settingsExportBrowserData').onclick=()=>{
  const message=$('#settingsUpdateMessage');
  try{
    const settings={};
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);
      if(/^atelier/i.test(key)&&!/^atelier-mental-(drafts-v1|ancienne-copie)/.test(key))settings[key]=localStorage.getItem(key);
    }
    const backup={format:'atelier-browser-backup-v1',origin:location.origin,exported_at:new Date().toISOString(),settings};
    const data=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});
    const fileUrl=URL.createObjectURL(data),link=document.createElement('a');
    link.href=fileUrl;link.download='atelier-reglages-navigateur-'+new Date().toISOString().slice(0,10)+'.json';
    document.body.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(fileUrl),2000);
    message.textContent='Les réglages du navigateur ont été téléchargés. Conserve ce fichier dans un endroit privé.';
  }catch(error){message.textContent='Sauvegarde des réglages impossible : '+(error?.message||'erreur inconnue');}
};

function openSettings(){
  if(state.view!=='settings'&&state.view!=='recipe')settingsReturnView=state.view;
  showView('settings');
}
$('#settingsBtn').onclick=openSettings;
$('#settingsBack').onclick=()=>showView(settingsReturnView||localStorage.getItem('atelierLastView')||'home');
$('#settingsDateFormat').onchange=e=>{
  localStorage.setItem('atelierDateFormat',e.target.value);
  syncTopDate();
  renderSettings();
};
$('#settingsNotificationPersistent').onchange=e=>{
  localStorage.setItem('atelierNotificationPersistent',e.target.checked?'1':'0');
};
$('#settingsNotificationPermission').onclick=async()=>{
  if(!('Notification' in window)){renderSettings();return}
  await Notification.requestPermission();
  syncNotifyButton();
  renderSettings();
};
$('#settingsNavReset').onclick=()=>{
  localStorage.removeItem('atelierSideNavPosition');
  setSideNavCollapsed(false);
  const nav=$('#sideNav');
  if(nav){
    const next=applySideNavPosition({left:window.innerWidth/layoutUiScale()-(nav.offsetWidth||220),top:84});
    if(next)localStorage.setItem('atelierSideNavPosition',JSON.stringify(next));
  }
};

function createLayoutEditor({view, toggle, reset, hint, specs, prefix}){
  if(!view||!toggle||!reset)return;
  specs=specs.filter(x=>x.el);
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const key=id=>prefix+id;

  function read(id){
    try{
      const v=JSON.parse(localStorage.getItem(key(id)));
      return v&&typeof v==='object'?{x:Number(v.x)||0,y:Number(v.y)||0,scale:Number(v.scale)||1}:{x:0,y:0,scale:1};
    }catch(e){return{x:0,y:0,scale:1}}
  }
  function save(id,d){localStorage.setItem(key(id),JSON.stringify(d))}
  function apply(item,d){
    item.el.style.setProperty('--layout-x',(d.x||0)+'px');
    item.el.style.setProperty('--layout-y',(d.y||0)+'px');
    item.el.style.setProperty('--layout-scale',String(d.scale||1));
    const value=item.el.querySelector('.layout-scale-value');
    if(value)value.textContent=Math.round((d.scale||1)*100)+'%';
  }
  function setScale(item,next){
    const d=read(item.id); d.scale=clamp(next,.45,3.5); save(item.id,d); apply(item,d);
  }
  function beginMove(e,item){
    if(!view.classList.contains('layout-editing')||e.button!==0)return;
    if(e.target.closest('.layout-size-btn,.layout-resize-handle'))return;
    e.preventDefault(); e.stopPropagation();
    const d=read(item.id), sx=e.clientX, sy=e.clientY, ox=d.x||0, oy=d.y||0;
    item.el.classList.add('layout-selected');
    const move=ev=>{d.x=ox+(ev.clientX-sx);d.y=oy+(ev.clientY-sy);apply(item,d)};
    const up=()=>{save(item.id,d);item.el.classList.remove('layout-selected');document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',up)};
    document.addEventListener('mousemove',move); document.addEventListener('mouseup',up);
  }
  function beginResize(e,item){
    if(!view.classList.contains('layout-editing')||e.button!==0)return;
    e.preventDefault();e.stopPropagation();
    const d=read(item.id), startScale=d.scale||1, sx=e.clientX, sy=e.clientY;
    item.el.classList.add('layout-selected');
    const move=ev=>{const delta=((ev.clientX-sx)+(ev.clientY-sy))/650;d.scale=clamp(startScale+delta,.45,3.5);apply(item,d)};
    const up=()=>{save(item.id,d);item.el.classList.remove('layout-selected');document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',up)};
    document.addEventListener('mousemove',move); document.addEventListener('mouseup',up);
  }

  // Reposition the modules proportionally after moving between screens.
  let previousViewport={width:window.innerWidth,height:window.innerHeight};
  window.addEventListener('resize',()=>{
    const current={width:window.innerWidth,height:window.innerHeight};
    if(current.width===previousViewport.width&&current.height===previousViewport.height)return;
    const rx=current.width/Math.max(1,previousViewport.width);
    const ry=current.height/Math.max(1,previousViewport.height);
    specs.forEach(item=>{
      const d=read(item.id);
      if(!d.x&&!d.y)return;
      d.x=Math.round(d.x*rx);
      d.y=Math.round(d.y*ry);
      save(item.id,d);
      apply(item,d);
    });
    previousViewport=current;
  });

  specs.forEach(item=>{
    item.el.classList.add('layout-object');
    let controls=item.el.querySelector(':scope > .layout-controls');
    if(!controls){
      controls=document.createElement('div');
      controls.className='layout-controls';
      controls.innerHTML='<span class="layout-move-handle">✥ Déplacer</span><div class="layout-size-controls"><button type="button" class="layout-size-btn minus">−</button><span class="layout-scale-value">100%</span><button type="button" class="layout-size-btn plus">+</button></div><span class="layout-resize-handle" title="Tirer pour redimensionner">↘</span>';
      item.el.appendChild(controls);
    }
    apply(item,read(item.id));
    item.el.addEventListener('click',e=>{
      if(view.classList.contains('layout-editing') && !e.target.closest('.layout-controls')){
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },true);
    item.el.addEventListener('mousedown',e=>beginMove(e,item));
    controls.querySelector('.layout-move-handle').addEventListener('mousedown',e=>beginMove(e,item));
    controls.querySelector('.layout-resize-handle').addEventListener('mousedown',e=>beginResize(e,item));
    controls.querySelector('.minus').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();const d=read(item.id);setScale(item,(d.scale||1)-.05)});
    controls.querySelector('.plus').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();const d=read(item.id);setScale(item,(d.scale||1)+.05)});
  });

  toggle.addEventListener('click',()=>{
    const editing=view.classList.toggle('layout-editing');
    toggle.textContent=editing?'✓ Terminer':'✥ Modifier la disposition';
    reset.classList.toggle('hidden',!editing);
    if(hint)hint.classList.toggle('hidden',!editing);
  });
  reset.addEventListener('click',()=>{
    specs.forEach(item=>{const d={x:0,y:0,scale:1};save(item.id,d);apply(item,d)});
  });
}

/* ALPHA 0.16.0 — catalogue utilitaire de modules déjà existants.
   Les choix sont locaux au navigateur ; aucune donnée de carnet n'est déplacée. */
const homeShortcutDefs=[
  {id:'tasks',title:'Tâches',description:'Retrouver tes tâches et tes échéances.',view:'tasks'},
  {id:'reminders',title:'Rappels',description:'Voir les rappels à traiter.',view:'reminders'},
  {id:'library',title:'Bibliothèque',description:'Ouvrir les domaines et les carnets.',view:'library'},
  {id:'organisation',title:'Habitudes & cycle',description:'Accéder à tes suivis personnels.',view:'organisation'},
  {id:'kitchen',title:'Alimentation',description:'Retrouver les listes et les aliments.',view:'kitchen'},
  {id:'cuisine',title:'Recettes',description:'Ouvrir la bibliothèque de recettes.',view:'cuisine'},
  {id:'settings',title:'Paramètres',description:'Configurer L’Atelier.',view:'settings'}
];
const homeModuleOrder=[
  ['budget','Budget'],['calendar','Calendrier'],['upcoming','À venir'],['journal','Journal'],
  ['dailyTrackers','Trackers du jour'],
  ...homeShortcutDefs.map(item=>[item.id,item.title])
];
const homeModuleVisibilityKey=id=>'atelierHomeModuleVisible_'+id;
function homeModuleIsVisible(id){
  const stored=localStorage.getItem(homeModuleVisibilityKey(id));
  return stored===null?['budget','calendar','upcoming','journal','dailyTrackers'].includes(id):stored==='1';
}
function syncHomeModuleVisibility(){
  const sections=[...document.querySelectorAll('#homeView [data-home-module]')];
  for(const section of sections)section.classList.toggle('home-module-off',!homeModuleIsVisible(section.dataset.homeModule));
  const visible=sections.filter(el=>!el.classList.contains('home-module-off'));
  const notice=$('#homeModulesEmpty');
  if(notice)notice.classList.toggle('hidden',visible.length!==0);
  if(homeCanvasReady)requestHomeCanvasMeasure();
}
function initHomeModuleLibrary(){
  const shelf=$('#homeShortcutShelf');
  if(!shelf)return;
  for(const info of homeShortcutDefs){
    const section=document.createElement('section');
    section.className='home-shortcut-card';
    section.dataset.homeModule=info.id;
    section.id='homeShortcut_'+info.id;
    const h=document.createElement('h3');h.textContent=info.title;
    const p=document.createElement('p');p.textContent=info.description;
    const button=document.createElement('button');button.type='button';button.textContent='Ouvrir →';
    button.dataset.homeOpen=info.view;
    button.addEventListener('click',()=>{if(!globalLayoutEditing)showView(info.view)});
    section.append(h,p,button);shelf.appendChild(section);
  }
  const empty=document.createElement('p');empty.id='homeModulesEmpty';empty.className='home-modules-empty muted hidden';
  empty.textContent='Aucun module affiché. Utilise « Bibliothèque de modules » pour en ajouter.';
  shelf.after(empty);
  syncHomeModuleVisibility();
  $('#quickAddHomeModule').onclick=()=>$('#openHomeModuleLibrary').click();
  $('#openHomeModuleLibrary').onclick=()=>{
    const controls=homeModuleOrder.map(([id,label])=>{
      const el=$('#homeView [data-home-module="'+id+'"]');
      const spec=globalLayoutItems.find(item=>item.el===el);
      const title=spec?moduleTitleElement(spec):null;
      const name=title?.textContent.trim()||label;
      return '<label class="home-library-item"><input type="checkbox" data-module="'+esc(id)+'" '+(homeModuleIsVisible(id)?'checked':'')+'><span><strong>'+esc(name)+'</strong><small>'+(id==='journal'||id==='budget'||id==='calendar'||id==='upcoming'?'Module de l’Accueil':'Accès à une rubrique existante')+'</small></span></label>';
    }).join('');
    openModal('<h2>Bibliothèque de modules</h2><p class="muted">Choisis ce que tu souhaites voir sur l’Accueil. Les modules retirés restent disponibles ici, sans suppression de données.</p><form id="homeModulePicker"><div class="home-library-list">'+controls+'</div><div class="form-actions"><button type="button" id="homeModuleAll">Tout afficher</button><button type="submit" class="primary">Appliquer</button></div></form><div class="home-layout-proposal"><strong>Disposition de l’Accueil</strong><p>Replacer les modules autour du grand carnet, selon le schéma de référence. Tes positions actuelles seront conservées et récupérables.</p><div class="form-actions"><button type="button" id="homeRestorePreviousLayout">Restaurer mes positions</button><button type="button" id="homeApplyReferenceLayout">Essayer cette disposition</button></div></div>');
    const form=$('#homeModulePicker');
    $('#homeModuleAll').onclick=()=>form.querySelectorAll('input[type="checkbox"]').forEach(input=>input.checked=true);
    const backupKey='atelierHomeReferenceBackup_20261029';
    const restoreButton=$('#homeRestorePreviousLayout');
    restoreButton.disabled=!localStorage.getItem(backupKey);
    $('#homeApplyReferenceLayout').onclick=()=>{
      if(!homeCanvasReady)return;
      const items=globalLayoutItems.filter(isHomeCanvasItem);
      if(!localStorage.getItem(backupKey)){
        const backup={};
        for(const item of items)backup[item.id]=readGlobalLayout(item);
        localStorage.setItem(backupKey,JSON.stringify(backup));
      }
      for(const item of items){
        const spec=homeSuggestedLayout(item);
        saveGlobalLayout(item,spec);
        applyGlobalLayout(item,spec);
      }
      requestHomeCanvasMeasure();
      closeModal();
    };
    restoreButton.onclick=()=>{
      let backup;
      try{backup=JSON.parse(localStorage.getItem(backupKey)||'{}');}catch(_){backup={}}
      for(const item of globalLayoutItems.filter(isHomeCanvasItem)){
        const value=backup[item.id];
        if(!value)continue;
        saveGlobalLayout(item,value);
        applyGlobalLayout(item,value);
      }
      localStorage.removeItem(backupKey);
      requestHomeCanvasMeasure();
      closeModal();
    };
    form.onsubmit=event=>{
      event.preventDefault();
      const inputs=[...form.querySelectorAll('input[data-module]')];
      // Distinguer un module réellement ajouté d’un module simplement conservé
      // ou masqué. Ne toucher ni aux coordonnées ni aux dimensions des autres.
      const additions=inputs.filter(input=>input.checked&&!homeModuleIsVisible(input.dataset.module));
      for(const input of inputs){
        localStorage.setItem(homeModuleVisibilityKey(input.dataset.module),input.checked?'1':'0');
      }
      syncHomeModuleVisibility();
      if(additions.length){
        // Chaque ajout arrive dans la zone haute de l'Accueil et au milieu,
        // sans écraser les positions sauvegardées des autres modules.
        let cursorY=12;
        for(const input of additions){
          const item=globalLayoutItems.find(entry=>entry.view==='home'&&entry.el.dataset.homeModule===input.dataset.module);
          if(!item||!homeCanvasReady)continue;
          const d=readGlobalLayout(item);
          const bounds=item.el.getBoundingClientRect();
          d.x=Math.max(0,Math.round((homeCanvas.clientWidth-bounds.width)/2));
          d.y=cursorY;
          saveGlobalLayout(item,d);
          applyGlobalLayout(item,d);
          item.el.classList.add('home-module-new');
          selectHomeCanvasItem(item);
          cursorY+=Math.ceil(Math.max(120,bounds.height))+18;
        }
        globalLayoutEditing=true;
      }
      syncGlobalLayoutEditing();
      closeModal();
      if(additions.length)window.scrollTo({top:0,behavior:'instant'});
    };
  };
}

let globalLayoutEditing=false;
let globalLayoutItems=[];
let globalLayoutKeyboardReady=false;
const globalLayoutRegistered=new WeakSet();

function getGlobalLayoutSpecs(){
  const base=[
    {view:'home',id:'calendar',el:$('#openCalendarCard'),key:'atelierLayout_calendar'},
    {view:'home',id:'upcoming',el:$('.desk-top-row .desk-note:nth-child(2)'),key:'atelierLayout_upcoming'},
    {view:'home',id:'journal',el:$('#journalBook'),key:'atelierLayout_journal'},
    {view:'calendar',id:'month',el:$('#monthPanel'),key:'atelierViewLayout_calendar_month'},
    {view:'calendar',id:'week',el:$('#weekPanel'),key:'atelierViewLayout_calendar_week'},
    {view:'tasks',id:'tasks',el:$('#taskList'),key:'atelierViewLayout_tasks_list'},
    {view:'reminders',id:'reminders',el:$('#reminderList'),key:'atelierViewLayout_reminders_list'},
    {view:'home',id:'shopping',el:$('#shoppingPanel'),key:'atelierHomeShoppingLayout'},
    {view:'kitchen',id:'foods',el:$('#foodPanel'),key:'atelierKitchenLayout_foods'},
    {view:'kitchen',id:'meals',el:$('#mealPanel'),key:'atelierKitchenLayout_meals'},
    {view:'cuisine',id:'library',el:$('.cuisine-library'),key:'atelierViewLayout_cuisine_library'},
    {view:'recipe',id:'recipe',el:$('.recipe-carnet'),key:'atelierViewLayout_recipe_carnet'}
  ].filter(x=>x.el);
  // Ajouter toutes les cartes et sections stables de chaque rubrique,
  // y compris la Bibliothèque, le Budget et les sections du journal.
  const selector=[
    '#homeBudgetWidget','#homeDailyTrackersWidget','#homeShortcutShelf .home-shortcut-card','#homeView .journal-section',
    '#organisationView .organisation-module',
    '#budgetSummaryPanel','#budgetSummaryPanel article','#budgetView .budget-action-bar',
    '#budgetRulesPanel','#budgetDebtsPanel','#budgetOpeningPanel','#budgetLedgerPanel','#budgetNotesPanel',
    '#libraryHubPanel','#libraryView .library-side-module','#libraryOverviewPanel',
    '#libraryNotebookPanel','#libraryNotebookPages','#libraryView .library-tasks-module',
    '#libraryView .library-page-sidebar',
    '#kitchenView .kitchen-panel',
    '#calendarView .mini-panel',
    '#cuisineView .recipe-library-sidebar','#cuisineView .recipe-library-content',
    '#settingsView .settings-card',
    '.studio-budget-columns > section','.studio-budget-summary','.studio-todo-list',
    '.studio-tracker-document','.health-content','.studio-spread','#studioTools > section','#studioSport > section',
    '#capturesView > section','#albumsView .studio-album-shelf'
  ].join(',');
  const extra=[...document.querySelectorAll(selector)].map((el,index)=>{
    const view=el.closest('.view')?.id.replace(/View$/,'')||'home';
    const board=el.dataset.trackerBoardId||el.dataset.boardId;
    const heading=el.querySelector('h2,h3,.studio-tracker-title')?.textContent?.trim();
    const stable=board?'board_'+board:heading?Array.from(heading).map(c=>c.codePointAt(0).toString(16)).join('_'):null;
    const id=el.id||stable||'panel_'+index;
    return {view,id,el,key:'atelierModuleLayout_'+view+'_'+id};
  });
  for(const view of document.querySelectorAll('main .view[id]')){
    const name=view.id.replace(/View$/,'');
    if([...base,...extra].some(item=>item.view===name))continue;
    const panels=[...view.children].filter(el=>el.matches('section,article,div,iframe')&&!el.matches('.toolbar,.studio-tabs,.layout-controls'));
    for(const [index,el]of panels.entries())extra.push({view:name,id:el.id||'content_'+index,el,key:'atelierViewLayout_'+name+'_'+(el.id||'content_'+index)});
  }
  const seen=new Set();
  return [...base,...extra].filter(item=>{
    if(seen.has(item.el))return false;
    seen.add(item.el);
    return true;
  });
}
function moduleTitleElement(item){
  const el=item.el;
  if(el.id==='budgetSummaryPanel')return null;
  if(el.closest('#budgetSummaryPanel')&&el.tagName==='ARTICLE')return el.querySelector(':scope > span');
  if(el.id==='libraryNotebookPanel'||el.id==='libraryNotebookPages'||el.id==='libraryOverviewPanel')return null;
  if(el.classList.contains('journal-section')){
    const label=el.querySelector('.journal-heading');
    return label?.tagName==='BUTTON'?null:label;
  }
  if(el.id==='homeBudgetWidget')return el.querySelector('.budget-home-title strong');
  return el.querySelector(':scope > h3, :scope > h2, :scope > .library-head h2, :scope > .library-module-head strong, :scope > .kitchen-head h3, :scope > .settings-card-title h3, :scope > .recipe-books-title, :scope > .budget-home-title strong');
}
function moduleCustomNameKey(item){return 'atelierModuleName_'+item.view+'_'+item.id}
function applyModuleCustomName(item){
  const title=moduleTitleElement(item);if(!title)return;
  if(!title.dataset.defaultModuleName)title.dataset.defaultModuleName=title.textContent.trim();
  const saved=localStorage.getItem(moduleCustomNameKey(item));
  title.textContent=saved||title.dataset.defaultModuleName;
}
function openModuleNameEditor(item){
  const title=moduleTitleElement(item);
  if(!title)return;
  const oldName=title.dataset.defaultModuleName||title.textContent.trim();
  const saved=localStorage.getItem(moduleCustomNameKey(item))||oldName;
  openModal(`<h2>Renommer l'encadré</h2>
    <p class="muted">Tu modifies seulement le titre affiché, pas le contenu.</p>
    <form id="moduleRenameForm" class="form-grid">
      <div class="field full"><label>Nouveau nom</label>
        <input name="name" value="${esc(saved)}" required maxlength="70"></div>
      <div class="form-actions field full">
        <button type="button" id="moduleResetName">Nom d'origine</button>
        <button type="submit" class="primary">Enregistrer</button>
      </div>
    </form>`);
  const form=$('#moduleRenameForm');
  $('#moduleResetName').onclick=()=>{localStorage.removeItem(moduleCustomNameKey(item));applyModuleCustomName(item);closeModal()};
  form.onsubmit=e=>{
    e.preventDefault();
    const value=form.elements.name.value.trim();
    if(!value)return;
    if(value===oldName)localStorage.removeItem(moduleCustomNameKey(item));
    else localStorage.setItem(moduleCustomNameKey(item),value);
    applyModuleCustomName(item);closeModal();
  };
}
/* Réglages individuels des cartes, accessibles via ⋯ ou double-clic en mode Modifier. */
function openLayoutModuleSettings(item){
  if(!globalLayoutEditing||state.view!==item.view)return;
  const title=moduleTitleElement(item);
  const original=title?.dataset.defaultModuleName||title?.textContent.trim()||item.id;
  const saved=localStorage.getItem(moduleCustomNameKey(item))||original;
  const homeModule=item.view==='home'?item.el.dataset.homeModule:null;
  const visible=homeModule?homeModuleIsVisible(homeModule):true;
  openModal('<h2>Réglages de cet encadré</h2><p class="muted">Ces réglages concernent seulement cet encadré. Ils ne modifient pas les données qu’il contient.</p><form id="layoutModuleSettingsForm" class="form-grid">'+
    (title?'<div class="field full"><label>Nom affiché</label><input name="name" maxlength="70" required value="'+esc(saved)+'"></div>':'')+
    (homeModule?'<label class="field full home-module-settings-check"><input type="checkbox" name="visible" '+(visible?'checked':'')+'> Afficher sur l’Accueil</label>':'')+
    (homeModule?'<div class="field full"><button type="button" id="layoutBringHomeTop">Remonter en haut de l’Accueil</button><small class="muted">Déplace uniquement ce module, sans modifier les autres ni sa taille.</small></div>':'')+
    '<div class="field full"><button type="button" id="layoutResetSingle">Replacer et redimensionner cet encadré</button><small class="muted">Le reste de la rubrique ne sera pas réinitialisé.</small></div>'+
    '<div class="form-actions field full"><button type="button" id="layoutSettingsCancel">Annuler</button><button type="submit" class="primary">Enregistrer</button></div></form>');
  const form=$('#layoutModuleSettingsForm');
  $('#layoutSettingsCancel').onclick=closeModal;
  const bringTop=$('#layoutBringHomeTop');
  if(bringTop)bringTop.onclick=()=>{
    if(!homeCanvasReady||!isHomeCanvasItem(item))return;
    const d=readGlobalLayout(item);
    d.y=12;
    d.x=Math.max(0,Math.min(d.x,Math.max(0,homeCanvas.clientWidth-item.el.getBoundingClientRect().width/layoutUiScale())));
    saveGlobalLayout(item,d);applyGlobalLayout(item,d);
    closeModal();window.scrollTo({top:0,behavior:'instant'});
  };
  $('#layoutResetSingle').onclick=()=>{
    if(!confirm('Remettre uniquement cet encadré à sa place et à sa taille d’origine ?'))return;
    const d=isHomeCanvasItem(item)&&homeCanvasReady?homeSuggestedLayout(item):{x:0,y:0,scale:1,width:null,height:null};
    saveGlobalLayout(item,d);applyGlobalLayout(item,d);
    closeModal();
  };
  form.onsubmit=event=>{
    event.preventDefault();
    if(title){
      const name=form.elements.name.value.trim();
      if(!name)return;
      if(name===original)localStorage.removeItem(moduleCustomNameKey(item));
      else localStorage.setItem(moduleCustomNameKey(item),name);
      applyModuleCustomName(item);
    }
    if(homeModule){
      localStorage.setItem(homeModuleVisibilityKey(homeModule),form.elements.visible.checked?'1':'0');
      syncHomeModuleVisibility();
    }
    syncGlobalLayoutEditing();
    closeModal();
  };
}
function initNavCustomization(){
  const buttons=[...document.querySelectorAll('#sideNav [data-view]')];
  for(const b of buttons){
    b.dataset.originalLabel=b.textContent.trim();
    const saved=localStorage.getItem('atelierNavLabel_'+b.dataset.view);
    if(saved)b.textContent=saved;
  }
  $('#renameNavButton').onclick=()=>{
    openModal(`<h2>Renommer le tiroir</h2>
      <p class="muted">Ces noms ne changent pas les fonctionnalités ni tes données.</p>
      <form id="atelierNavRenameForm" class="form-grid">${buttons.map(b=>
        `<div class="field"><label>${esc(b.dataset.originalLabel)}</label>
         <input name="${esc(b.dataset.view)}" maxlength="60" required value="${esc(b.textContent.trim())}"></div>`
      ).join('')}
        <div class="form-actions field full">
          <button type="button" id="atelierNavReset">Noms d'origine</button>
          <button class="primary" type="submit">Enregistrer</button>
        </div>
      </form>`);
    $('#atelierNavReset').onclick=()=>{
      buttons.forEach(b=>{localStorage.removeItem('atelierNavLabel_'+b.dataset.view);b.textContent=b.dataset.originalLabel});
      closeModal();showView(state.view);
    };
    $('#atelierNavRenameForm').onsubmit=e=>{
      e.preventDefault();
      const form=e.currentTarget;
      buttons.forEach(b=>{
        const value=form.elements[b.dataset.view].value.trim();
        if(!value)return;
        if(value===b.dataset.originalLabel)localStorage.removeItem('atelierNavLabel_'+b.dataset.view);
        else localStorage.setItem('atelierNavLabel_'+b.dataset.view,value);
        b.textContent=value;
      });
      closeModal();showView(state.view);
    };
  };
}

/* ALPHA 0.16.1 — Accueil en positions indépendantes.
   Les positions 0.16.0 restent intactes dans leurs anciennes clés localStorage.
   La migration prend une photographie visuelle UNE FOIS, après chargement des données,
   et enregistre les positions absolues dans de nouvelles clés. */
let homeCanvasReady=false;
let homeCanvasActivationReady=false;
let homeCanvas=null;
let homeCanvasMeasurePending=false;
let homeCanvasReflowPending=false;
function layoutUiScale(){return window.AtelierDisplay?.factor||1}
function homeVisibleX(savedX,canvasWidth,elementWidth){
  const x=Number.isFinite(Number(savedX))?Number(savedX):0;
  return Math.round(Math.max(0,Math.min(x,Math.max(0,canvasWidth-elementWidth))));
}
// Display-only adaptation: never mutate the saved layout on resize or F5.
function reflowHomeCanvasViewport(){
  if(!homeCanvasReady||!homeCanvas||state.view!=='home'||homeCanvasReflowPending)return;
  homeCanvasReflowPending=true;
  requestAnimationFrame(()=>{
    homeCanvasReflowPending=false;
    if(!homeCanvasReady||!homeCanvas||state.view!=='home')return;
    for(const item of globalLayoutItems.filter(isHomeCanvasItem)){
      if(!item.el.classList.contains('home-module-off'))
        applyGlobalLayout(item,readGlobalLayout(item));
    }
    requestHomeCanvasMeasure();
  });
}
function isHomeCanvasItem(item){return item.view==='home'&&Boolean(item.el.dataset.homeModule)}
function homeCanvasStorageKey(item){return 'atelierHomeCanvasV2_'+item.id}
/* Déplacement ponctuel demandé par Léo (capture 29/10) : la To-do list doit
   occuper l'espace libre en haut à droite, autour de 640 × 250. Ne jamais
   décaler silencieusement les autres cartes ni écraser un réglage manuel.
   On photographie son ancien emplacement et on ne migre qu'une seule fois,
   sur un écran suffisamment large et seulement si la place est libre. */
function applyTodoTopRightReferenceOnce(items){
  const flag='atelierTodoTopRightApplied_20261030';
  const backup='atelierTodoTopRightPrevious_20261030';
  if(localStorage.getItem(flag)==='1'||!homeCanvas||homeCanvas.clientWidth<1450)return;
  const todo=items.find(item=>item.id==='homeDailyTrackersWidget');
  if(!todo||todo.el.classList.contains('home-module-off'))return;
  const width=640,marginRight=67;
  const x=Math.max(0,Math.round(homeCanvas.clientWidth-width-marginRight)),y=10;
  const origin=homeCanvas.getBoundingClientRect();
  // Le rectangle dessiné est juste au-dessus du livre. Si le livre est
  // placé un peu plus haut que sur la capture, raccourcir légèrement la
  // carte plutôt que recouvrir les pages ou bouger le livre.
  const occupied=[];
  for(const item of items){
    if(item===todo||item.el.classList.contains('home-module-off'))continue;
    const elRect=item.el.getBoundingClientRect();
    if(!elRect.width||!elRect.height)continue;
    occupied.push({left:elRect.left-origin.left,top:elRect.top-origin.top,
      right:elRect.right-origin.left,bottom:elRect.bottom-origin.top});
  }
  let height=250;
  for(const other of occupied){
    if(x>=other.right+8||x+width+8<=other.left)continue;
    if(other.top>y+210&&other.top<y+height+10)
      height=Math.min(height,Math.floor(other.top-y-10));
  }
  const rect={left:x,top:y,right:x+width,bottom:y+height};
  const touches=(a,b,gap=8)=>a.left<b.right+gap&&a.right+gap>b.left&&
    a.top<b.bottom+gap&&a.bottom+gap>b.top;
  if(height<210||occupied.some(other=>touches(rect,other)))return;
  const previous=localStorage.getItem(homeCanvasStorageKey(todo));
  if(previous==null)return;
  if(localStorage.getItem(backup)==null)localStorage.setItem(backup,previous);
  const prior=readGlobalLayout(todo);
  const next={...prior,x,y,width,height};
  saveGlobalLayout(todo,next);
  applyGlobalLayout(todo,next);
  localStorage.setItem(flag,'1');
}
function requestHomeCanvasMeasure(){
  if(!homeCanvasReady||homeCanvasMeasurePending)return;
  homeCanvasMeasurePending=true;
  requestAnimationFrame(()=>{
    homeCanvasMeasurePending=false;
    if(!homeCanvas||state.view!=='home')return;
    // If the viewport clamps a card onto the book, move only its displayed
    // rectangle. Never rewrite a position the user chose in the editor.
    const daily=$('#homeDailyTrackersWidget'),book=$('#journalBook');
    if(!globalLayoutEditing&&daily&&book){
      const a=daily.getBoundingClientRect(),b=book.getBoundingClientRect();
      if(a.width&&b.width&&a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top){
        daily.style.top=(daily.offsetTop+Math.ceil((b.bottom-a.top+14)/layoutUiScale()))+'px';
      }
    }
    const frame=homeCanvas.getBoundingClientRect();
    let bottom=0;
    for(const item of globalLayoutItems.filter(isHomeCanvasItem)){
      if(item.el.classList.contains('home-module-off'))continue;
      const r=item.el.getBoundingClientRect();
      if(!r.width||!r.height)continue;
      bottom=Math.max(bottom,(r.bottom-frame.top)/layoutUiScale());
    }
    // Hors édition, la page doit s'arrêter après le dernier module réellement
    // visible. Aucun espace artificiel ne doit forcer une barre de défilement.
    let height=Math.max(64,Math.ceil(bottom+12));
    if(globalLayoutEditing){
      // Laisser temporairement de la place au déplacement même lorsque tous
      // les modules tiennent sur l'écran. Ce surplus disparaît à « Terminer ».
      const canvasDocumentTop=frame.top+window.scrollY;
      const editingRoom=Math.max(
        (window.innerHeight-canvasDocumentTop)/layoutUiScale()+440,
        bottom+440
      );
      height=Math.max(height,Math.ceil(editingRoom));
    }
    homeCanvas.style.height=height+'px';
  });
}
function homeSuggestedLayout(item){
  const width=homeCanvas?.clientWidth||Math.max(700,window.innerWidth-40);
  const narrow=width<1160;
  const left=14,bookWidth=narrow?Math.min(780,width-28):Math.min(820,Math.max(570,width-710));
  const bookX=narrow?left:Math.max(312,Math.round((width-bookWidth)/2));
  const calendarWidth=Math.min(255,Math.max(200,width-32));
  const right=Math.max(left,width-calendarWidth-left);
  const defaults={
    homeBudgetWidget:{x:left,y:14,width:280},
    upcoming:{x:left,y:175,width:280},
    journal:{x:bookX,y:narrow?530:88,width:bookWidth,height:460},
    calendar:{x:right,y:14,width:calendarWidth},
    homeDailyTrackersWidget:{x:left,y:narrow?1130:510,width:280,height:250}
  };
  const shortcutIndex=homeShortcutDefs.findIndex(entry=>entry.id===item.id.replace(/^homeShortcut_/,''));
  const x=shortcutIndex<0?left:narrow?left:14+(shortcutIndex%3)*Math.max(200,Math.floor((width-40)/3));
  const y=shortcutIndex<0?0:(narrow?1550+shortcutIndex*170:770+Math.floor(shortcutIndex/3)*170);
  const base=defaults[item.id]||{x,y,width:Math.min(300,width-28)};
  return {...base,scale:1,height:null};
}
function activateHomeCanvas(){
  if(homeCanvasReady||state.view!=='home')return;
  const home=$('#homeView'),toolbar=home?.querySelector('.home-module-toolbar');
  if(!home||!toolbar)return;
  const items=globalLayoutItems.filter(isHomeCanvasItem);
  // Mesurer les positions de la version précédente AVANT de modifier le DOM.
  const measurements=items.map(item=>({
    item,rect:item.el.getBoundingClientRect(),old:readGlobalLayout(item),
    persisted:localStorage.getItem(homeCanvasStorageKey(item))
  }));
  const visible=measurements.filter(m=>m.rect.width>0&&m.rect.height>0);
  const minTop=visible.length?Math.min(...visible.map(m=>m.rect.top)):toolbar.getBoundingClientRect().bottom+14;
  const homeLeft=home.getBoundingClientRect().left;
  const hasLegacy=measurements.some(m=>localStorage.getItem(m.item.key)!==null);
  const canvas=document.createElement('div');
  canvas.id='homeCanvas';
  toolbar.after(canvas);
  const budget=$('#homeBudgetWidget'),row=home.querySelector('.desk-top-row');
  const journal=$('#journalBook'),daily=$('#homeDailyTrackersWidget'),shelf=$('#homeShortcutShelf'),empty=$('#homeModulesEmpty');
  for(const element of [budget,row,journal,daily,shelf,empty])if(element)canvas.appendChild(element);
  homeCanvas=canvas;
  canvas.insertAdjacentHTML('beforeend','<div id="homeAlignmentGuideX" class="home-alignment-guide vertical" aria-hidden="true"></div><div id="homeAlignmentGuideY" class="home-alignment-guide horizontal" aria-hidden="true"></div>');
  canvas.addEventListener('pointerdown',event=>{
    if(globalLayoutEditing&&state.view==='home'&&!event.target.closest('[data-home-module]'))
      clearHomeCanvasSelection();
  });
  for(const m of measurements){
    const item=m.item;
    const key=homeCanvasStorageKey(item);
    // Only migrate a card once. A saved canvas position always wins over
    // measurements from the responsive legacy layout after F5/reopening.
    const saved=(()=>{try{
      const v=JSON.parse(m.persisted);
      return v&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&v.x>=0&&v.y>=0;
    }catch(_){return false}})();
    if(!saved){
      let next;
      if(item.id==='homeDailyTrackersWidget'){
        // A new module must not adopt an arbitrary legacy-flow position.
        next=homeSuggestedLayout(item);
      }else if(hasLegacy&&m.rect.width>0&&m.rect.height>0){
        next={...m.old,x:Math.round((m.rect.left-homeLeft)/layoutUiScale()),y:Math.round((m.rect.top-minTop)/layoutUiScale()+14)};
      }else{
        next=homeSuggestedLayout(item);
        if(hasLegacy&&m.rect.width===0){
          const index=homeModuleOrder.findIndex(([id])=>id===item.el.dataset.homeModule);
          next.y=720+Math.max(0,index)*158;
        }
      }
      localStorage.setItem(key,JSON.stringify(next));
    }
    item.key=key; // Les remises à zéro et leur annulation ciblent désormais la bonne version.
  }
  homeCanvasReady=true;
  home.classList.add('home-free-ready');
  items.forEach(item=>applyGlobalLayout(item,readGlobalLayout(item)));
  applyTodoTopRightReferenceOnce(items);
  const freshDaily=measurements.find(m=>m.item.id==='homeDailyTrackersWidget');
  if(freshDaily&&!freshDaily.persisted){
    const target=freshDaily.item, a=target.el.getBoundingClientRect(), b=journal.getBoundingClientRect();
    if(a.width&&b.width&&a.right>b.left&&a.left<b.right&&a.top<b.bottom&&a.bottom>b.top){
      const layout=readGlobalLayout(target);
      const room=Math.floor((b.left-a.left-12)/layoutUiScale());
      if(room>=200)layout.width=room;
      else layout.y+=Math.ceil((b.bottom-a.top+14)/layoutUiScale());
      localStorage.setItem(homeCanvasStorageKey(target),JSON.stringify(layout));
      applyGlobalLayout(target,layout);
    }
  }
  if(typeof ResizeObserver==='function'){
    const observer=new ResizeObserver(()=>{
      requestHomeCanvasMeasure();
      reflowHomeCanvasViewport();
    });
    items.forEach(item=>observer.observe(item.el));
  }
  window.addEventListener('resize',reflowHomeCanvasViewport);
  reflowHomeCanvasViewport();
  requestHomeCanvasMeasure();
  // Old versions let the calendar protrude outside the page. WebView could
  // restore that horizontal scroll after F5, hiding cards at the left.
  if(window.scrollX!==0)window.scrollTo({left:0,top:window.scrollY,behavior:'instant'});
}

/* ALPHA 0.16.4 — édition visuelle de l'Accueil : une sélection à la fois.
   Ne modifie ni les clés localStorage ni les contenus des modules. */
let selectedHomeCanvasItem=null;
function selectHomeCanvasItem(item){
  for(const other of globalLayoutItems.filter(isHomeCanvasItem))
    other.el.classList.toggle('layout-selected',other===item);
  selectedHomeCanvasItem=item;
}
function clearHomeCanvasSelection(){
  selectedHomeCanvasItem=null;
  for(const item of globalLayoutItems.filter(isHomeCanvasItem))
    item.el.classList.remove('layout-selected');
  clearHomeCanvasGuides();
}
function clearHomeCanvasGuides(){
  homeCanvas?.querySelectorAll('.home-alignment-guide').forEach(el=>el.classList.remove('is-visible'));
}
function homeCanvasMagnet(item,x,y,event){
  clearHomeCanvasGuides();
  if(!homeCanvas||event?.altKey)return {x,y};
  const rect=item.el.getBoundingClientRect(),w=rect.width/layoutUiScale(),h=rect.height/layoutUiScale();
  const candidatesX=[{value:(homeCanvas.clientWidth-w)/2,line:homeCanvas.clientWidth/2}];
  const candidatesY=[];
  for(const other of globalLayoutItems.filter(isHomeCanvasItem)){
    if(other===item||other.el.classList.contains('home-module-off'))continue;
    const r=other.el.getBoundingClientRect();
    if(!(r.width/layoutUiScale())||!(r.height/layoutUiScale()))continue;
    const left=parseFloat(other.el.style.left)||0,top=readGlobalLayout(other).y;
    candidatesX.push({value:left,line:left},{value:left+(r.width/layoutUiScale())-w,line:left+(r.width/layoutUiScale())},
      {value:left+((r.width/layoutUiScale())-w)/2,line:left+(r.width/layoutUiScale())/2});
    candidatesY.push({value:top,line:top},{value:top+(r.height/layoutUiScale())-h,line:top+(r.height/layoutUiScale())},
      {value:top+((r.height/layoutUiScale())-h)/2,line:top+(r.height/layoutUiScale())/2});
  }
  function closest(value,candidates,guide){
    let nearest=null,dist=8;
    for(const candidate of candidates){
      const delta=Math.abs(value-candidate.value);
      if(delta<dist){dist=delta;nearest=candidate}
    }
    if(nearest){
      const line=homeCanvas.querySelector(guide);
      if(line){line.style[guide.endsWith('X')?'left':'top']=nearest.line+'px';line.classList.add('is-visible')}
      return nearest.value;
    }
    return value;
  }
  return {x:closest(x,candidatesX,'#homeAlignmentGuideX'),
    y:closest(y,candidatesY,'#homeAlignmentGuideY')};
}
function setupHomeCanvasKeyboard(){
  window.addEventListener('keydown',event=>{
    if(!homeCanvasReady||!globalLayoutEditing||state.view!=='home')return;
    if(event.target.closest?.('input,textarea,select,[contenteditable="true"],.modal'))return;
    if(event.key==='Escape'){clearHomeCanvasSelection();return}
    if(!selectedHomeCanvasItem||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();
    const item=selectedHomeCanvasItem,d=readGlobalLayout(item),step=event.shiftKey?10:1;
    d.x=parseFloat(item.el.style.left)||0;
    const w=item.el.getBoundingClientRect().width/layoutUiScale();
    if(event.key==='ArrowLeft')d.x-=step;
    if(event.key==='ArrowRight')d.x+=step;
    if(event.key==='ArrowUp')d.y-=step;
    if(event.key==='ArrowDown')d.y+=step;
    d.x=Math.round(Math.max(0,Math.min(homeCanvas.clientWidth-w,d.x)));
    d.y=Math.round(Math.max(0,d.y));
    saveGlobalLayout(item,d);applyGlobalLayout(item,d);
  });
}

/* ALPHA 0.16.2 — glisser sur plusieurs écrans avec défilement automatique.
   La coordonnée sauvegardée est indépendante du défilement de la page.
   Les dispositions des autres rubriques ne sont pas modifiées. */
function beginHomeCanvasDrag(event,item){
  event.preventDefault();event.stopPropagation();
  const handle=event.currentTarget;
  const pointerId=event.pointerId;
  try{handle.setPointerCapture?.(pointerId)}catch(_){}
  selectHomeCanvasItem(item);
  const d=readGlobalLayout(item);
  const initial={x:parseFloat(item.el.style.left)||0,y:d.y,clientX:event.clientX,clientY:event.clientY,scrollY:window.scrollY};
  let clientX=event.clientX,clientY=event.clientY,altHeld=event.altKey,active=true,frameId=0;
  item.el.classList.add('layout-selected');
  function updatePosition(){
    if(!active||!homeCanvas)return;
    const maxX=Math.max(0,homeCanvas.clientWidth-item.el.getBoundingClientRect().width/layoutUiScale());
    let x=Math.max(0,Math.min(maxX,initial.x+(clientX-initial.clientX)/layoutUiScale()));
    let y=Math.max(0,initial.y+(clientY-initial.clientY+window.scrollY-initial.scrollY)/layoutUiScale());
    const positioned=homeCanvasMagnet(item,x,y,{altKey:altHeld});
    d.x=Math.round(Math.max(0,Math.min(maxX,positioned.x)));
    d.y=Math.round(Math.max(0,positioned.y));
    applyGlobalLayout(item,d);
    saveGlobalLayout(item,d);
  }
  function move(e){
    if(e.pointerId!==pointerId)return;
    clientX=e.clientX;clientY=e.clientY;altHeld=e.altKey;
    updatePosition();
  }
  function finish(){
    if(!active)return;
    active=false;
    cancelAnimationFrame(frameId);
    window.removeEventListener('pointermove',move);
    window.removeEventListener('pointerup',finish);
    window.removeEventListener('pointercancel',finish);
    window.removeEventListener('blur',finish);
    try{if(handle.hasPointerCapture?.(pointerId))handle.releasePointerCapture(pointerId)}catch(_){}
    clearHomeCanvasGuides();
    saveGlobalLayout(item,d);
    item.el.classList.remove('home-module-new');
    requestHomeCanvasMeasure();
  }
  function autoScroll(){
    if(!active)return;
    const topEdge=Math.max(100,(document.querySelector('.topbar')?.getBoundingClientRect().bottom||0)+30);
    const bottomEdge=window.innerHeight-85;
    let amount=0;
    if(clientY<topEdge)amount=-Math.min(34,Math.max(7,Math.round((topEdge-clientY)*0.28)));
    else if(clientY>bottomEdge)amount=Math.min(34,Math.max(7,Math.round((clientY-bottomEdge)*0.28)));
    if(amount!==0){
      const before=window.scrollY;
      window.scrollBy(0,amount);
      if(window.scrollY!==before)updatePosition();
    }
    frameId=requestAnimationFrame(autoScroll);
  }
  window.addEventListener('pointermove',move);
  window.addEventListener('pointerup',finish);
  window.addEventListener('pointercancel',finish);
  window.addEventListener('blur',finish);
  frameId=requestAnimationFrame(autoScroll);
}

/* ALPHA 0.15.2 : dimensions indépendantes, interactions protégées et annulation de réinitialisation. */
function readGlobalLayout(item){
  try{
    const data=JSON.parse(localStorage.getItem(item.key));
    if(!data||typeof data!=='object')return {x:0,y:0,scale:1,width:null,height:null};
    const sane=n=>Number.isFinite(Number(n))?Number(n):null;
    return {x:sane(data.x)||0,y:sane(data.y)||0,scale:sane(data.scale)||1,
      width:data.width==null?null:sane(data.width),height:data.height==null?null:sane(data.height)};
  }catch(_){return {x:0,y:0,scale:1,width:null,height:null}}
}
function saveGlobalLayout(item,d){
  const value={x:d.x||0,y:d.y||0,scale:d.scale||1,
    width:d.width==null?null:Math.round(d.width),
    height:d.height==null?null:Math.round(d.height)};
  localStorage.setItem(item.key,JSON.stringify(value));
}
// Chaque carte conserve la place qu'elle occupait dans la grille.
 // Les dimensions ajoutées doivent être visuelles, sans repousser les cartes suivantes.
function ensureLayoutNaturalHeight(item){
  if(item.layoutNaturalHeight>0)return;
  const el=item.el;
  const oldHeight=el.style.minHeight,oldMargin=el.style.marginBottom;
  el.style.minHeight='';
  el.style.marginBottom='';
  const rect=el.getBoundingClientRect();
  if(rect.height>0){
    item.layoutNaturalHeight=rect.height/layoutUiScale();
    item.layoutNaturalMarginBottom=parseFloat(getComputedStyle(el).marginBottom)||0;
  }
  el.style.minHeight=oldHeight;
  el.style.marginBottom=oldMargin;
}
function applyGlobalLayout(item,d){
  if(homeCanvasReady&&isHomeCanvasItem(item)){
    // Apply size first, then clamp the DISPLAY coordinate. The user's original
    // x/width remain in localStorage and return when the window gets wider.
    const canvasWidth=Math.max(1,homeCanvas.clientWidth);
    item.el.style.width=d.width!=null?Math.round(d.width)+'px':'';
    item.el.style.maxWidth=canvasWidth+'px';
    item.el.style.left='0px';
    const renderedWidth=item.el.getBoundingClientRect().width/layoutUiScale();
    item.el.style.left=homeVisibleX(d.x,canvasWidth,renderedWidth)+'px';
    item.el.style.top=Math.max(0,d.y||0)+'px';
    item.el.style.setProperty('--layout-x','0px');
    item.el.style.setProperty('--layout-y','0px');
    item.el.style.setProperty('--layout-scale',String(d.scale||1));
    // Le livre possède une hauteur CSS par défaut : un minHeight seul
    // ne permettait pas de le RÉTRÉCIR. Appliquer une vraie hauteur.
    if(item.id==='journal'||item.id==='homeDailyTrackersWidget'){
      // Comme pour le livre, utiliser une vraie hauteur : le minHeight
      // empêchait de ramener une liste déjà étirée à 250 px.
      item.el.style.height=d.height!=null?Math.round(d.height)+'px':'';
      item.el.style.minHeight='';
    }else{
      item.el.style.minHeight=d.height!=null?Math.round(d.height)+'px':'';
    }
    item.el.style.marginBottom='';
    const value=item.el.querySelector(':scope > .layout-controls .layout-scale-value');
    if(value){
      const rect=item.el.getBoundingClientRect();
      value.textContent=Math.round(rect.width/layoutUiScale())+' × '+Math.round(rect.height/layoutUiScale());
    }
    requestHomeCanvasMeasure();
    return;
  }
  item.el.style.setProperty('--layout-x',(d.x||0)+'px');
  item.el.style.setProperty('--layout-y',(d.y||0)+'px');
  item.el.style.setProperty('--layout-scale',String(d.scale||1));
  item.el.style.width=d.width!=null?Math.round(d.width)+'px':'';
  // L'agrandissement vertical ne doit pas modifier la position des autres cartes.
  // Une marge négative compense strictement la hauteur supplémentaire dans le flux.
  // La hauteur naturelle reste le minimum, afin de préserver le contenu.
  if(d.height!=null){
    ensureLayoutNaturalHeight(item);
    item.el.style.minHeight=Math.round(d.height)+'px';
    if(item.layoutNaturalHeight>0){
      const excess=Math.max(0,Math.round(d.height)-item.layoutNaturalHeight);
      item.el.style.marginBottom=(item.layoutNaturalMarginBottom-excess)+'px';
    }
  }else{
    item.el.style.minHeight='';
    item.el.style.marginBottom='';
  }
  const value=item.el.querySelector(':scope > .layout-controls .layout-scale-value');
  if(value){
    const rect=item.el.getBoundingClientRect();
    value.textContent=Math.round(rect.width/layoutUiScale())+' × '+Math.round(rect.height/layoutUiScale());
  }
}
function layoutUndoKey(view){return 'atelierLayoutResetUndo_'+view}
function syncGlobalLayoutEditing(){
  if(!globalLayoutEditing||state.view!=='home')clearHomeCanvasSelection();
  if(!globalLayoutEditing)$$('#homeView .home-module-new').forEach(el=>el.classList.remove('home-module-new'));
  $$('.view').forEach(v=>v.classList.remove('layout-editing'));
  if(globalLayoutEditing){
    const view=$('#'+state.view+'View');if(view)view.classList.add('layout-editing');
  }
  // Les rubriques initialement masquées ne peuvent être mesurées qu'une fois visibles.
  globalLayoutItems.filter(item=>item.view===state.view).forEach(item=>{
    applyGlobalLayout(item,readGlobalLayout(item));
  });
  const toggle=$('#globalLayoutEdit'),reset=$('#globalLayoutReset'),undo=$('#globalLayoutUndo');
  if(toggle){
    toggle.innerHTML=globalLayoutEditing?"<svg class=\"top-ui-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m4 12 5 5L20 6\"/></svg><span class=\"top-action-label\">Terminer</span>":"<svg class=\"top-ui-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m4 20 4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20zM14.5 6.5l3 3\"/></svg><span class=\"top-action-label\">Modifier</span>";
    toggle.setAttribute('aria-label',globalLayoutEditing?'Terminer la modification des modules':'Modifier la disposition des modules');
    toggle.title=globalLayoutEditing?'Terminer la modification des modules':'Modifier la disposition des modules';
    toggle.classList.toggle('is-active',globalLayoutEditing);
    toggle.setAttribute('aria-pressed',globalLayoutEditing?'true':'false');
  }
  if(reset)reset.classList.toggle('hidden',!globalLayoutEditing);
  if(undo)undo.classList.toggle('hidden',!globalLayoutEditing||!localStorage.getItem(layoutUndoKey(state.view)));
  if(homeCanvasReady&&state.view==='home')requestHomeCanvasMeasure();
}
/* ALPHA 0.18 — géométrie type Canva, indépendante de la souris et du DOM.
   Le bord opposé reste ancré. Un coin garde les proportions par défaut ;
   maintenir Maj permet un étirement libre des deux axes. */
function layoutResizeGeometry(axis,start,dx,dy,limits,freeform=false){
  const directions={nw:[-1,-1],ne:[1,-1],sw:[-1,1],se:[1,1],
    left:[-1,0],right:[1,0],top:[0,-1],bottom:[0,1],
    width:[1,0],height:[0,1]};
  const [horizontal,vertical]=directions[axis]||[0,0];
  const x0=start.x,y0=start.y,w0=start.width,h0=start.height;
  const right=x0+w0,bottom=y0+h0;
  const minX=limits.minX??-Infinity,minY=limits.minY??-Infinity;
  const maxRight=limits.maxRight??Infinity;
  const capW=Math.max(1,Math.min(limits.maxWidth??Infinity,
    horizontal<0?right-minX:maxRight-x0));
  const capH=Math.max(1,Math.min(limits.maxHeight??Infinity,
    vertical<0?bottom-minY:Infinity));
  const minW=Math.min(capW,limits.minWidth??1),minH=Math.min(capH,limits.minHeight??1);
  const clampSize=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  let width=w0,height=h0;
  if(horizontal&&vertical&&!freeform){
    // The movement in the stronger proportional direction controls the corner.
    const dw=horizontal*dx/w0,dh=vertical*dy/h0;
    const amount=Math.abs(dw)>=Math.abs(dh)?dw:dh;
    const factor=clampSize(1+amount,Math.max(minW/w0,minH/h0),
      Math.min(capW/w0,capH/h0));
    width=w0*factor;height=h0*factor;
  }else{
    if(horizontal)width=clampSize(w0+horizontal*dx,minW,capW);
    if(vertical)height=clampSize(h0+vertical*dy,minH,capH);
  }
  return {
    x:Math.round(horizontal<0?right-width:x0),
    y:Math.round(vertical<0?bottom-height:y0),
    width:Math.round(width),height:Math.round(height)
  };
}

function initGlobalLayoutEditor(){
  const existing=new Map(globalLayoutItems.map(item=>[item.el,item]));
  globalLayoutItems=getGlobalLayoutSpecs().map(item=>existing.get(item.el)||item);
  if(!globalLayoutKeyboardReady){setupHomeCanvasKeyboard();globalLayoutKeyboardReady=true}
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  // Le clic normal d'un encadré (notamment le mini-calendrier) ne doit PAS
  // activer ses boutons et liens pendant la manipulation de la disposition.
  $$('.view').forEach(view=>{if(view.dataset.layoutCapture)return;view.dataset.layoutCapture='1';view.addEventListener('click',event=>{
    if(!globalLayoutEditing||view.id!==state.view+'View')return;
    const target=event.target.closest?.('.layout-object');
    if(!target||event.target.closest('.layout-controls'))return;
    event.preventDefault();
    event.stopImmediatePropagation();
  },true)});

  globalLayoutItems.forEach(item=>{
    if(globalLayoutRegistered.has(item.el)&&item.el.querySelector(':scope > .layout-controls'))return;
    globalLayoutRegistered.add(item.el);
    item.el.classList.add('layout-object');
    let controls=item.el.querySelector(':scope > .layout-controls');
    if(!controls){
      controls=document.createElement('div');
      controls.className='layout-controls';
      controls.innerHTML=`<span class="layout-move-handle" title="Glisser pour déplacer cet encadré">✥ Déplacer</span>
        <button class="layout-rename-handle" type="button" title="Renommer cet encadré">⋯ Renommer</button>
        <button class="layout-settings-handle" type="button" aria-label="Réglages de cet encadré" title="Réglages de cet encadré">⋯</button>
        <span class="layout-scale-value" aria-label="Dimensions">—</span>
        <span class="layout-width-handle" title="Étirer la largeur" aria-label="Étirer la largeur">↔</span>
        <span class="layout-height-handle" title="Étirer la hauteur" aria-label="Étirer la hauteur">↕</span>
        <span class="layout-resize-handle" title="Étirer largeur et hauteur" aria-label="Étirer largeur et hauteur">↘</span>
        <span class="layout-corner layout-corner-nw" title="Tirer le coin haut gauche" aria-label="Tirer le coin haut gauche">↖</span>
        <span class="layout-corner layout-corner-ne" title="Tirer le coin haut droit" aria-label="Tirer le coin haut droit">↗</span>
        <span class="layout-corner layout-corner-sw" title="Tirer le coin bas gauche" aria-label="Tirer le coin bas gauche">↙</span>
        <span class="layout-side layout-side-left" title="Étirer par la gauche" aria-label="Étirer par la gauche">↔</span>
        <span class="layout-side layout-side-top" title="Étirer par le haut" aria-label="Étirer par le haut">↕</span>`;
      item.el.appendChild(controls);
    }
    applyGlobalLayout(item,readGlobalLayout(item));
    applyModuleCustomName(item);
    // Les contrôles sont parfois dans une carte cliquable (mini-calendrier).
    // On laisse leurs actions fonctionner sans faire remonter le clic à la carte.
    controls.addEventListener('click',event=>event.stopPropagation());
    const settings=controls.querySelector('.layout-settings-handle');
    settings?.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();openLayoutModuleSettings(item)});
    item.el.addEventListener('dblclick',event=>{
      if(!globalLayoutEditing||state.view!==item.view)return;
      if(state.view==='home'&&!isHomeCanvasItem(item))return;
      if(event.target.closest('.layout-controls, input, textarea, select, button, a, [contenteditable="true"]'))return;
      event.preventDefault();event.stopPropagation();openLayoutModuleSettings(item);
    });
    const rename=controls.querySelector('.layout-rename-handle');
    if(rename){
      const canRename=!!moduleTitleElement(item);
      rename.hidden=!canRename;
      if(canRename)rename.addEventListener('click',event=>{
        event.preventDefault();event.stopPropagation();openModuleNameEditor(item);
      });
    }
    function finishInteraction(d,move,up,cancel){
      if(!item.el.classList.contains('layout-selected'))return;
      saveGlobalLayout(item,d);
      if(!(homeCanvasReady&&isHomeCanvasItem(item)))item.el.classList.remove('layout-selected');
      window.removeEventListener('pointermove',move);
      window.removeEventListener('pointerup',up);
      window.removeEventListener('pointercancel',cancel);
      applyGlobalLayout(item,d);
    }
    // Modules such as Courses can join the home canvas after registration.
    // Check their current role on interaction, not just during initialization.
    item.el.addEventListener('pointerdown',event=>{
      if(!isHomeCanvasItem(item)||!homeCanvasReady||!globalLayoutEditing||state.view!=='home'||event.button!==0)return;
      if(event.target.closest('.layout-controls'))return;
      beginHomeCanvasDrag(event,item);
    });
    const beginMove=event=>{
      if(!globalLayoutEditing||state.view!==item.view||event.button!==0)return;
      if(homeCanvasReady&&isHomeCanvasItem(item)){beginHomeCanvasDrag(event,item);return;}
      event.preventDefault();event.stopPropagation();
      try{event.currentTarget.setPointerCapture?.(event.pointerId)}catch(_){}
      const d=readGlobalLayout(item),sx=event.clientX,sy=event.clientY,ox=d.x,oy=d.y;
      item.el.classList.add('layout-selected');
      const move=ev=>{
        d.x=clamp(ox+(ev.clientX-sx)/layoutUiScale(),-window.innerWidth+100,window.innerWidth-100);
        d.y=clamp(oy+(ev.clientY-sy)/layoutUiScale(),-window.innerHeight+100,window.innerHeight*2);
        applyGlobalLayout(item,d);
        // Persist also during dragging: a lost pointerup must never lose a placement.
        saveGlobalLayout(item,d);
      };
      const up=()=>finishInteraction(d,move,up,cancel);
      const cancel=()=>finishInteraction(d,move,up,cancel);
      // Capture ensures release is received even when the pointer leaves the handle.
      event.currentTarget.addEventListener('pointerup',up,{once:true});
      event.currentTarget.addEventListener('pointercancel',cancel,{once:true});
      window.addEventListener('pointermove',move);
      window.addEventListener('pointerup',up);
      window.addEventListener('pointercancel',cancel);
    };
    // Au redimensionnement, largeur/hauteur deviennent de vraies dimensions CSS,
    // contrairement à l'ancien zoom qui agrandissait également tout le texte.
    const beginResize=(axis,event)=>{
      if(!globalLayoutEditing||state.view!==item.view||event.button!==0)return;
      event.preventDefault();event.stopPropagation();
      const handle=event.currentTarget,pointerId=event.pointerId;
      try{handle.setPointerCapture?.(pointerId)}catch(_){}
      const d=readGlobalLayout(item),rect=item.el.getBoundingClientRect();
      const original={...d};
      const canvasItem=homeCanvasReady&&isHomeCanvasItem(item);
      const initial={x:d.x,y:d.y,width:rect.width/layoutUiScale(),height:rect.height/layoutUiScale()};
      const minWidth=item.id==='journal'?480:item.id==='calendar'?175:180;
      const minHeight=item.id==='journal'?340:item.id==='homeDailyTrackersWidget'?185:item.id==='calendar'?130:90;
      const bounds={
        minX:canvasItem?0:-Infinity,minY:canvasItem?0:-Infinity,
        maxRight:canvasItem?homeCanvas.clientWidth:Infinity,
        minWidth,maxWidth:Math.max(minWidth,Math.min(1600,window.innerWidth-32)),
        minHeight,maxHeight:2000
      };
      if(canvasItem)selectHomeCanvasItem(item);
      else item.el.classList.add('layout-selected');
      const sx=event.clientX,sy=event.clientY,scrollY=window.scrollY;
      let active=true;
      const apply=ev=>{
        if(!active||ev.pointerId!==pointerId)return;
        const next=layoutResizeGeometry(axis,initial,
          (ev.clientX-sx)/layoutUiScale(),(ev.clientY-sy+window.scrollY-scrollY)/layoutUiScale(),bounds,ev.shiftKey);
        d.x=next.x;d.y=next.y;d.scale=1;
        if(!['top','bottom','height'].includes(axis))d.width=next.width;
        if(!['left','right','width'].includes(axis))d.height=next.height;
        applyGlobalLayout(item,d);
        // Enregistrer également pendant le glisser si Windows perd le pointerup.
        saveGlobalLayout(item,d);
      };
      const cleanup=(cancel=false)=>{
        if(!active)return;
        active=false;
        window.removeEventListener('pointermove',apply);
        window.removeEventListener('pointerup',up);
        window.removeEventListener('pointercancel',cancelDrag);
        window.removeEventListener('blur',cancelDrag);
        try{if(handle.hasPointerCapture?.(pointerId))handle.releasePointerCapture(pointerId)}catch(_){}
        if(cancel){
          Object.assign(d,original);
        }
        saveGlobalLayout(item,d);
        applyGlobalLayout(item,d);
        if(!canvasItem)item.el.classList.remove('layout-selected');
        if(canvasItem)requestHomeCanvasMeasure();
      };
      const up=ev=>{if(ev.pointerId===pointerId)cleanup()};
      const cancelDrag=ev=>{if(ev?.pointerId!=null&&ev.pointerId!==pointerId)return;cleanup(true)};
      window.addEventListener('pointermove',apply);
      window.addEventListener('pointerup',up);
      window.addEventListener('pointercancel',cancelDrag);
      window.addEventListener('blur',cancelDrag);
    };
    controls.querySelector('.layout-move-handle')?.addEventListener('pointerdown',beginMove);
    controls.querySelector('.layout-width-handle')?.addEventListener('pointerdown',event=>beginResize('width',event));
    controls.querySelector('.layout-height-handle')?.addEventListener('pointerdown',event=>beginResize('height',event));
    controls.querySelector('.layout-resize-handle')?.addEventListener('pointerdown',event=>beginResize('se',event));
    for(const direction of ['nw','ne','sw']){
      controls.querySelector('.layout-corner-'+direction)?.addEventListener('pointerdown',event=>beginResize(direction,event));
    }
    controls.querySelector('.layout-side-left')?.addEventListener('pointerdown',event=>beginResize('left',event));
    controls.querySelector('.layout-side-top')?.addEventListener('pointerdown',event=>beginResize('top',event));
  });
  $('#globalLayoutEdit').onclick=()=>{globalLayoutEditing=!globalLayoutEditing;syncGlobalLayoutEditing()};
  $('#globalLayoutReset').onclick=()=>{
    const items=globalLayoutItems.filter(x=>x.view===state.view);
    if(!items.length)return;
    if(!confirm('Remettre la disposition par défaut ? Tu pourras annuler cette réinitialisation avec « Annuler la remise à zéro ».'))return;
    const snapshot=items.map(item=>({key:item.key,raw:localStorage.getItem(item.key)}));
    localStorage.setItem(layoutUndoKey(state.view),JSON.stringify(snapshot));
    items.forEach(item=>{
      const d=homeCanvasReady&&isHomeCanvasItem(item)?homeSuggestedLayout(item):{x:0,y:0,scale:1,width:null,height:null};
      saveGlobalLayout(item,d);applyGlobalLayout(item,d);
    });
    syncGlobalLayoutEditing();
  };
  $('#globalLayoutUndo').onclick=()=>{
    const key=layoutUndoKey(state.view);
    let snapshot;
    try{snapshot=JSON.parse(localStorage.getItem(key)||'[]')}catch(_){snapshot=[]}
    for(const entry of snapshot){
      if(!entry||!entry.key)continue;
      if(entry.raw===null)localStorage.removeItem(entry.key);
      else localStorage.setItem(entry.key,entry.raw);
    }
    localStorage.removeItem(key);
    globalLayoutItems.filter(x=>x.view===state.view).forEach(item=>applyGlobalLayout(item,readGlobalLayout(item)));
    syncGlobalLayoutEditing();
  };
  syncGlobalLayoutEditing();
}

initHomeModuleLibrary(); initNavCustomization();
applyCalendarMode(); syncNotifyButton(); initGlobalLayoutEditor();
let layoutMountTimer;
new MutationObserver(records=>{if(!records.some(r=>[...r.addedNodes].some(n=>n.nodeType===1&&!n.matches('.layout-controls')&&!n.closest('.layout-controls'))))return;clearTimeout(layoutMountTimer);layoutMountTimer=setTimeout(initGlobalLayoutEditor,150)}).observe(document.querySelector('main')||document.body,{childList:true,subtree:true});
// Toujours démarrer sur l'Accueil, sans réouvrir l'onglet de la session précédente.
localStorage.setItem('atelierLastView','home');
refresh().then(()=>{
  homeCanvasActivationReady=true;
  if(state.view==='home'){showView('home');activateHomeCanvas()}
}); checkRuntimeCompatibility();
setInterval(checkDue,10000); setInterval(updateClock,30000); setTimeout(checkDue,1000);
// Auto-read shared tasks created or edited by Goblin Android, without a page reload.
// Update only the task-related views and never replace a form currently being edited.
let atelierTaskPollBusy=false;
let atelierTaskPollAt=0;
function atelierTaskEditorIsBusy(){
  const modal=document.getElementById('modalBackdrop');
  if(modal && !modal.classList.contains('hidden'))return true;
  const active=document.activeElement;
  return !!(active && (active.isContentEditable ||
    active.tagName==='TEXTAREA' ||
    (active.tagName==='INPUT' && !['checkbox','radio','button'].includes(active.type))));
}
async function atelierPollSharedTasks(){
  if(document.hidden || atelierTaskPollBusy || atelierTaskEditorIsBusy())return;
  if(Date.now()-atelierTaskPollAt<8000)return;
  atelierTaskPollAt=Date.now();
  atelierTaskPollBusy=true;
  const previous=JSON.stringify(state.tasks);
  try{
    const latest=await api('/api/tasks');
    if(!Array.isArray(latest) || document.hidden || atelierTaskEditorIsBusy())return;
    // Do not overwrite state updated by a local save during the network request.
    if(JSON.stringify(state.tasks)!==previous || JSON.stringify(latest)===previous)return;
    state.tasks=latest;
    if(state.view==='tasks')renderTasks();
    else if(state.view==='home')renderHome();
  }catch(error){
    console.warn('[Atelier] Actualisation des tâches différée',error);
  }finally{
    atelierTaskPollBusy=false;
  }
}
setInterval(atelierPollSharedTasks,12000);
window.addEventListener('focus',atelierPollSharedTasks);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)atelierPollSharedTasks()});

window.addEventListener('focus',checkDue);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkDue()});
let atelierLastDay=ymd(new Date());
setInterval(()=>{const d=ymd(new Date());if(d!==atelierLastDay){atelierLastDay=d;refresh();}},60000);
/* ALPHA 0.14 — habitudes et cycle : aucune donnée de cycle dans le journal d'Accueil. */
const organisationState={habits:[],periods:[],cycleOverrides:[]};
let organisationRefreshSerial=0;
async function refreshOrganisation(){
  const serial=++organisationRefreshSerial;
  try{
    const [habits,periods,tracking]=await Promise.all([api('/api/habits'),api('/api/cycle-periods'),api('/api/cycle-tracking')]);
    if(serial!==organisationRefreshSerial)return;
    state.routines=habits;
    if(typeof renderHomeDailyTrackers==='function')renderHomeDailyTrackers();
    organisationState.habits=habits;organisationState.periods=periods;organisationState.cycleOverrides=tracking.overrides;
    renderOrganisation();
    if(state.view==='trackers')renderTrackerBoards();
    $('#routineArchives')?.dispatchEvent(new Event('refresh-archives'));
    renderMonth();renderWeek();
    if(typeof renderCycleHeader==='function')renderCycleHeader();
  }catch(err){showUiError(err,'Impossible de charger le suivi')}
}
function localDayAdd(iso,days){
  const date=parseYMD(iso);date.setDate(date.getDate()+days);return ymd(date);
}
function dayDistance(start,end){
  return Math.round((parseYMD(end)-parseYMD(start))/86400000);
}
function cycleActivePeriod(){return organisationState.periods.find(p=>!!p.ongoing&&p.start_date<=ymd(new Date()))||null}
function isRecordedCycleDay(day){
  const override=organisationState.cycleOverrides.find(x=>x.day===day);if(override)return !!override.recorded;
  return organisationState.periods.some(p=>p.start_date<=day&&day<=(p.ongoing?ymd(new Date()):(p.end_date||p.start_date)));
}
function cycleEstimate(){
  const dates=[...new Set(organisationState.periods.map(p=>p.start_date))].sort();
  if(dates.length<2)return null;
  const intervals=[];
  for(let i=1;i<dates.length;i++){
    const length=dayDistance(dates[i-1],dates[i]);
    if(length>=21&&length<=45)intervals.push(length);
  }
  if(!intervals.length)return null;
  // Les six derniers cycles comptent davantage que les plus anciens.
  // Une valeur très éloignée de la médiane est écartée seulement si
  // au moins quatre cycles ont été mesurés (évite les sauts aberrants).
  const recent=intervals.slice(-6);
  const ordered=[...recent].sort((a,b)=>a-b);
  const median=ordered[Math.floor(ordered.length/2)];
  const reliable=recent.length>=4?recent.filter(v=>Math.abs(v-median)<=9):recent;
  const values=reliable.length>=2?reliable:recent;
  const weighted=values.reduce((sum,v,i)=>sum+v*(i+1),0);
  const weight=values.reduce((sum,_,i)=>sum+i+1,0);
  const avg=Math.max(21,Math.min(45,Math.round(weighted/weight)));
  const spread=Math.max(2,Math.min(7,Math.ceil((Math.max(...values)-Math.min(...values))/2)));
  // Durée probable : médiane des périodes réellement complétées,
  // sinon 5 jours de visualisation, clairement identifiés comme estimés.
  const durations=organisationState.periods.filter(p=>p.end_date).map(p=>dayDistance(p.start_date,p.end_date)+1).filter(d=>d>=1&&d<=15).sort((a,b)=>a-b);
  const duration=durations.length?durations[Math.floor((durations.length-1)/2)]:5;
  const last=dates[dates.length-1];
  let next=localDayAdd(last,avg);
  const today=ymd(new Date());
  // Keep an overdue estimate visible until the user confirms or postpones it.
  return {next,average:avg,approxDays:Math.max(0,dayDistance(today,next)),
    duration,spread,last,sampleCount:values.length,observedDuration:durations.length>0};
}
function cycleForecastForDay(day){
  if(cycleActivePeriod())return null;
  if(typeof cycleShowMarksPreference!=='function'||!cycleShowMarksPreference())return null;
  if(isRecordedCycleDay(day)||day<ymd(new Date()))return null;
  const estimate=cycleEstimate();
  if(!estimate||day<=estimate.last)return null;
  for(let n=0;n<6;n++){
    const start=localDayAdd(estimate.next,n*estimate.average);
    const end=localDayAdd(start,estimate.duration-1);
    if(day>=start&&day<=end){
      return {start,end,spread:estimate.spread,duration:estimate.duration,
        observedDuration:estimate.observedDuration,index:n};
    }
    if(day<start)break;
  }
  return null;
}

let habitWeekOffset=0,editingHabit=null;
function editHabit(h=null){
  editingHabit=h?.id??null;
  $('#habitTitle').value=h?.title||'';
  $('#habitFrequency').value=h?.frequency||'daily';
  $('#habitTarget').value=h?.target_per_week||7;
  $('#cancelHabitEdit').hidden=!h;
  $('#habitCreateForm [type=submit]').textContent=h?'Enregistrer':'+ Ajouter';
  $('#habitTitle').focus();
}
$('#cancelHabitEdit').onclick=()=>editHabit();
$('#habitPrevious').onclick=()=>{habitWeekOffset--;renderOrganisation()};
$('#habitNext').onclick=()=>{habitWeekOffset=Math.min(0,habitWeekOffset+1);renderOrganisation()};
$('#habitNow').onclick=()=>{habitWeekOffset=0;renderOrganisation()};
function renderOrganisation(){
  const habits=$('#habitList');
  if(habits){
    const week=monday(new Date());
    week.setDate(week.getDate()+7*habitWeekOffset);
    const days=Array.from({length:7},(_,i)=>ymd(new Date(week.getFullYear(),week.getMonth(),week.getDate()+i)));
    $('#habitDates').textContent=days.map(d=>parseYMD(d).toLocaleDateString('fr-FR')).filter((_,i)=>i===0||i===6).join(' – ');
    $('#habitNext').disabled=$('#habitNow').disabled=habitWeekOffset===0;
    habits.innerHTML=organisationState.habits.length?'':'<p class="muted">Aucune habitude enregistrée pour le moment.</p>';
    const completed=organisationState.habits.filter(habit=>{
      const checked=new Set(habit.checked_dates||[]);
      return days.filter(day=>checked.has(day)).length>=habit.target_per_week;
    }).length;
    const summary=$('#habitsSummary');
    if(summary)summary.textContent=organisationState.habits.length?completed+' objectif'+(completed>1?'s':'')+' hebdomadaire'+(completed>1?'s':'')+' atteint'+(completed>1?'s':'')+' sur '+organisationState.habits.length+' habitude'+(organisationState.habits.length>1?'s':''):'Aucune habitude à suivre.';
    for(const habit of organisationState.habits){
      const checked=new Set(habit.checked_dates||[]);
      const count=days.filter(day=>checked.has(day)).length;
      const card=document.createElement('article');card.className='habit-card';
      card.innerHTML='<div class="habit-card-head"><strong>'+esc(habit.title)+'</strong><small>'+count+' / '+habit.target_per_week+' sur la semaine</small><button type="button" class="habit-archive" title="Archiver cette habitude">Archiver</button></div><div class="habit-week">'+days.map((day,i)=>'<label title="'+['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche'][i]+'"><input type="checkbox" aria-label="'+esc(habit.title)+' — '+['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche'][i]+'" data-day="'+day+'" '+(checked.has(day)?'checked':'')+'><span>'+['L','M','M','J','V','S','D'][i]+'</span></label>').join('')+'</div>';
      const modify=document.createElement('button');
      modify.type='button';modify.textContent='Modifier';modify.className='habit-edit';
      modify.onclick=()=>editHabit(habit);
      card.querySelector('.habit-archive').before(modify);
      card.querySelectorAll('[data-day]').forEach(input=>input.onchange=async()=>{
        input.disabled=true;
        const ok=await runUiAction('Enregistrer cette journée',()=>api('/api/habits/'+habit.id+'/check',{method:'PUT',body:JSON.stringify({date:input.dataset.day,done:input.checked})}));
        if(!ok.ok)input.checked=!input.checked;
        else await refreshOrganisation();
        input.disabled=false;
      });
      card.querySelector('.habit-archive').onclick=async()=>{
        if(!confirm('Archiver cette habitude ? Les journées enregistrées seront conservées.'))return;
        const result=await runUiAction('Archiver cette habitude',()=>api('/api/habits/'+habit.id,{method:'DELETE'}));
        if(result.ok){if(editingHabit===habit.id)editHabit();await refreshOrganisation()}
      };
      habits.appendChild(card);
    }
  }

}
$('#habitFrequency')?.addEventListener('change',event=>{
  $('#habitTarget').value=event.target.value==='daily'?'7':'3';
});
$('#habitCreateForm')?.addEventListener('submit',async event=>{
  event.preventDefault();
  const title=$('#habitTitle').value.trim();if(!title)return;
  const id=editingHabit,submit=$('#habitCreateForm [type=submit]');
  if(submit.disabled)return;
  submit.disabled=true;
  const result=await runUiAction(id?'Modifier une habitude':'Créer une habitude',()=>api('/api/habits'+(id?'/'+id:''),{method:id?'PUT':'POST',body:JSON.stringify({title,frequency:$('#habitFrequency').value,target_per_week:Number($('#habitTarget').value)})}));
  submit.disabled=false;
  if(result.ok){if(editingHabit===id)editHabit();await refreshOrganisation()}
});
/* ALPHA 0.15.1 — Budget financier local. Pas de données bancaires synchronisées. */
let budgetData=null;
let budgetSelectedMonth=ymd(new Date()).slice(0,7);
const budgetMoney=cents=>(Number(cents||0)/100).toLocaleString('fr-FR',{style:'currency',currency:'EUR'});
const budgetSafeDate=s=>String(s||'').slice(0,10);
function budgetFormData(form){const values=Object.fromEntries(new FormData(form).entries());values.planned=form.elements.planned?.checked||false;return values;}
async function budgetRequest(url,method,body,label){
  const result=await runUiAction(label,()=>api(url,{method,body:JSON.stringify(body)}));
  if(result.ok)await loadBudget();
  return result.ok;
}
async function loadBudget(month=budgetSelectedMonth){
  const previous=budgetSelectedMonth;
  budgetSelectedMonth=month;
  const result=await runUiAction('Impossible de charger le Budget',()=>api('/api/budget?month='+encodeURIComponent(month)));
  if(!result.ok){budgetSelectedMonth=previous;if($('#budgetMonth'))$('#budgetMonth').value=previous;return;}
  budgetData=result.value;
  renderBudget();
  renderHomeBudgetWidget();
}
function askBudgetPaymentAmount(entry){
  return new Promise(resolve=>{
    openModal(`<div class="atelier-dialog"><h2>Confirmer ${entry.kind==='income'?'le revenu':'la dépense'}</h2>
      <p>${esc(entry.title)} · montant réellement ${entry.kind==='income'?'reçu':'payé'}</p>
      <form id="budgetConfirmForm" class="budget-form">
        <label>Montant réel (€) <input name="amount" type="number" min="0" step=".01" required value="${(entry.amount_cents/100).toFixed(2)}"></label>
        <label>Date effective <input name="actual_date" type="date" required value="${ymd(new Date())}"></label>
        <div class="form-actions"><button id="budgetCancelConfirm" type="button">Annuler</button>
          <button class="primary" type="submit">Confirmer</button></div>
      </form></div>`);
    const close=result=>{closeModal();resolve(result)};
    $('#budgetCancelConfirm').onclick=()=>close(null);
    $('#modalClose').onclick=()=>close(null);
    $('#budgetConfirmForm').onsubmit=ev=>{
      ev.preventDefault();
      const f=ev.currentTarget;close({amount:f.elements.amount.value,actual_date:f.elements.actual_date.value});
    };
  });
}
function budgetRow(entry){
  const row=document.createElement('div');row.className='budget-entry';
  const desc=document.createElement('div');
  desc.innerHTML='<strong>'+esc(entry.title)+'</strong><small>'+esc(entry.scheduled_date)+' · '+esc(entry.category||'Général')+' · '+esc(({pending:'Prévu',presumed:'Présumé payé',confirmed:'Confirmé',skipped:'Non effectué'})[entry.status]||entry.status)+'</small>';
  const money=document.createElement('span');money.className=entry.kind==='income'?'budget-positive':'budget-negative';money.textContent=(entry.kind==='income'?'+':'−')+budgetMoney(entry.amount_cents);
  row.append(desc,money);
  if(entry.status!=='confirmed'&&entry.status!=='skipped'){
    const confirm=document.createElement('button');confirm.textContent='Confirmer';confirm.onclick=async()=>{
      const value=await askBudgetPaymentAmount(entry);
      if(value===null)return;
      await budgetRequest('/api/budget/'+entry.id+'/status','PUT',{status:'confirmed',revision:entry.revision,...value},'Confirmation impossible');
    };row.appendChild(confirm);
  }
  if(entry.status==='pending'||entry.status==='presumed'){
    const skip=document.createElement('button');skip.textContent='Non effectué';skip.onclick=()=>budgetRequest('/api/budget/'+entry.id+'/status','PUT',{status:'skipped',revision:entry.revision},'Modification impossible');row.appendChild(skip);
  }
  return row;
}
function renderBudget(){
  if(!budgetData)return;
  const b=budgetData, root=$('#budgetView');if(!root)return;
  $('#budgetMonth').value=budgetSelectedMonth;
  $('#budgetBalance').textContent=budgetMoney(b.balance_cents);
  $('#budgetForecast').textContent=budgetMoney(b.forecast_cents);
  $('#budgetIncome').textContent=budgetMoney(b.income_cents);
  $('#budgetExpenses').textContent=budgetMoney(b.expenses_cents);
  const entries=$('#budgetEntries');entries.innerHTML='';
  if(!b.entries.length)entries.innerHTML='<p class="muted">Aucune opération ce mois-ci.</p>';
  b.entries.forEach(e=>entries.appendChild(budgetRow(e)));
  const rules=$('#budgetRules');rules.innerHTML='';
  for(const r of b.rules){
    const el=document.createElement('div');el.className='budget-rule';
    el.innerHTML='<span><strong>'+esc(r.title)+'</strong><small>'+esc(r.kind==='income'?'Revenu':'Charge fixe')+' · jour '+r.day_of_month+' · '+esc(r.start_date)+(r.end_date?' au '+esc(r.end_date):'')+(r.active?'':' · arrêtée')+'</small></span><span>'+budgetMoney(r.amount_cents)+'</span>';
    if(r.active){const stop=document.createElement('button');stop.textContent='Arrêter';stop.onclick=()=>budgetRequest('/api/budget/'+r.id+'/archive','PUT',{kind:'rule'},'Arrêt impossible');el.appendChild(stop)}
    rules.appendChild(el);
  }
  const debts=$('#budgetDebts');debts.innerHTML='';
  for(const d of b.debts){
    const el=document.createElement('div');el.className='budget-rule';
    const box=document.createElement('span');box.innerHTML='<strong>'+esc(d.title)+'</strong><small>'+budgetMoney(d.repaid_cents)+' remboursés sur '+budgetMoney(d.total_cents)+' · reste '+budgetMoney(d.remaining_cents)+(d.archived?' · arrêtée':'')+'</small>';
    el.appendChild(box);
    if(!d.archived){const btn=document.createElement('button');btn.textContent='Arrêter';btn.onclick=()=>budgetRequest('/api/budget/'+d.id+'/archive','PUT',{kind:'debt'},'Arrêt impossible');el.appendChild(btn)}
    debts.appendChild(el);
  }
  $('#budgetNotes').value=b.notes||'';
  const settings=$('#budgetSettingsForm');settings.elements.opening_balance.value=(b.opening_balance_cents/100).toFixed(2);settings.elements.opening_date.value=b.opening_date;
}
function renderHomeBudgetWidget(){
  const root=$('#homeBudgetContent');if(!root)return;
  if(!budgetData){root.textContent='Ouvre le Budget pour configurer tes revenus et charges.';return}
  root.innerHTML='';
  const b=budgetData;
  const waiting=b.pending_income.filter(x=>x.scheduled_date<=ymd(new Date()));
  const coming=b.upcoming_charges.slice(0,3);
  if(!waiting.length&&!coming.length){root.textContent='Aucun revenu à confirmer ni prélèvement proche.';return}
  for(const e of waiting){
    const line=document.createElement('div');line.className='budget-home-line';
    const label=document.createElement('span');label.textContent='Reçu : '+e.title+' ('+budgetMoney(e.amount_cents)+') ?';
    const yes=document.createElement('button');yes.textContent='Oui';yes.onclick=()=>budgetRequest('/api/budget/'+e.id+'/status','PUT',{status:'confirmed',actual_date:ymd(new Date())},'Impossible de confirmer le revenu');
    line.append(label,yes);root.appendChild(line);
  }
  for(const e of coming){
    const p=document.createElement('div');p.className='budget-home-line';p.textContent=e.scheduled_date+' · '+e.title+' · '+budgetMoney(e.amount_cents);root.appendChild(p);
  }
}

/* Un seul éditeur pour les revenus, dépenses, abonnements et remboursements. */
function openBudgetEditor(){
  const today=ymd(new Date());
  openModal(`<div class="atelier-dialog budget-editor">
    <h2>Ajouter une opération</h2>
    <p class="muted">Le minimum d'abord. Les détails sont facultatifs.</p>
    <form id="budgetUnifiedForm" class="budget-unified-form">
      <div class="budget-type-switch" role="group" aria-label="Type d'opération">
        <button type="button" class="budget-kind is-selected" data-kind="expense">− Dépense</button>
        <button type="button" class="budget-kind" data-kind="income">＋ Revenu</button>
      </div>
      <label class="budget-primary-input">Montant (€)
        <input name="amount" inputmode="decimal" type="number" step=".01" min=".01" required placeholder="0,00" autofocus>
      </label>
      <label class="budget-primary-input">Nom
        <input name="title" required maxlength="120" placeholder="Ex. : Courses">
      </label>
      <fieldset class="budget-timing">
        <legend>Quand ?</legend>
        <label><input type="radio" name="timing" value="now" checked> Maintenant</label>
        <label><input type="radio" name="timing" value="later"> Plus tard</label>
      </fieldset>
      <label id="budgetWhenWrap" class="budget-editor-date hidden">Date prévue
        <input name="date" type="date" value="${today}" required>
      </label>
      <label class="budget-editor-repeat"><input name="repeat" type="checkbox"> Chaque mois</label>
      <details class="budget-more" id="budgetMoreOptions">
        <summary>Plus d'options</summary>
        <div class="budget-editor-advanced">
          <label>Catégorie <input name="category" maxlength="80" placeholder="Général"></label>
          <label id="budgetEndWrap" class="hidden">Date de fin (facultative)
            <input name="end_date" type="date"></label>
          <label id="budgetDebtWrap" class="budget-editor-repeat">
            <input name="is_debt" type="checkbox"> Suivre comme un crédit ou une dette
          </label>
          <label id="budgetMonthlyWrap" class="hidden">Mensualité (€)
            <input name="monthly" type="number" step=".01" min=".01" placeholder="Montant à rembourser chaque mois"></label>
          <label id="budgetNotesWrap">Note (facultative)
            <textarea name="notes" rows="2" maxlength="2000"></textarea></label>
        </div>
      </details>
      <div id="budgetEditorError" class="form-error hidden" role="alert"></div>
      <div class="form-actions">
        <button type="button" id="budgetEditorCancel">Annuler</button>
        <button type="submit" id="budgetEditorSave" class="primary">Enregistrer</button>
      </div>
    </form></div>`);
  const form=$('#budgetUnifiedForm');
  let kind='expense';
  const sync=()=>{
    const later=form.elements.timing.value==='later';
    const repeat=form.elements.repeat.checked;
    const debt=kind==='expense'&&form.elements.is_debt.checked;
    $('#budgetWhenWrap').classList.toggle('hidden',!later);
    $('#budgetEndWrap').classList.toggle('hidden',!repeat&&!debt);
    $('#budgetDebtWrap').classList.toggle('hidden',kind!=='expense');
    $('#budgetMonthlyWrap').classList.toggle('hidden',!debt);
    $('#budgetNotesWrap').classList.toggle('hidden',repeat||debt);
    form.elements.monthly.required=debt;
    form.elements.date.value=(!later&&form.elements.date.value!==today)?today:form.elements.date.value;
    const amountTitle=form.querySelector('.budget-primary-input');
    amountTitle.firstChild.textContent=debt?'Montant total de la dette (€)':'Montant (€)';
    $$('.budget-kind').forEach(b=>b.classList.toggle('is-selected',b.dataset.kind===kind));
  };
  $$('.budget-kind').forEach(button=>button.onclick=()=>{kind=button.dataset.kind;if(kind==='income')form.elements.is_debt.checked=false;sync()});
  form.querySelectorAll('input[name="timing"],input[name="repeat"],input[name="is_debt"]').forEach(el=>el.addEventListener('change',sync));
  $('#budgetEditorCancel').onclick=closeModal;
  sync();
  form.onsubmit=async ev=>{
    ev.preventDefault();
    const fields=Object.fromEntries(new FormData(form).entries());
    const debt=kind==='expense'&&form.elements.is_debt.checked;
    const recurring=form.elements.repeat.checked;
    const later=form.elements.timing.value==='later';
    const when=later?fields.date:ymd(new Date());
    const day=Number(when.slice(-2));
    let endpoint,body;
    if(debt){
      endpoint='/api/budget/debts';
      body={title:fields.title,total:fields.amount,monthly:fields.monthly,
        day_of_month:day,start_date:when,end_date:fields.end_date||null};
    }else if(recurring){
      endpoint='/api/budget/rules';
      body={kind:kind==='income'?'income':'fixed',title:fields.title,category:fields.category||'Général',
        amount:fields.amount,day_of_month:day,start_date:when,end_date:fields.end_date||null};
    }else{
      endpoint='/api/budget/entries';
      body={title:fields.title,amount:fields.amount,kind,category:fields.category||'Général',
        date:when,planned:later,notes:fields.notes||''};
    }
    const save=$('#budgetEditorSave');save.disabled=true;
    const result=await runUiAction('Impossible d’enregistrer cette opération',()=>api(endpoint,{method:'POST',body:JSON.stringify(body)}));
    if(result.ok){closeModal();await loadBudget();}
    else{const err=$('#budgetEditorError');if(err){err.textContent=result.error?.message||'Erreur inconnue';err.classList.remove('hidden')}}
    if(document.contains(save))save.disabled=false;
  };
}
function shiftBudgetMonth(delta){
  const parts=budgetSelectedMonth.split('-').map(Number);
  const shifted=new Date(parts[0],parts[1]-1+delta,1);
  return loadBudget(ymd(shifted).slice(0,7));
}
function initBudget(){
  const month=$('#budgetMonth');if(!month)return;
  month.value=budgetSelectedMonth;
  month.onchange=()=>{if(/^\d{4}-\d{2}$/.test(month.value))loadBudget(month.value)};
  $('#budgetPrevMonth').onclick=()=>shiftBudgetMonth(-1);
  $('#budgetNextMonth').onclick=()=>shiftBudgetMonth(1);
  $('#budgetCurrentMonth').onclick=()=>loadBudget(ymd(new Date()).slice(0,7));
  $('#homeBudgetOpen').onclick=()=>showView('budget');
  $('#budgetAddOperation').onclick=openBudgetEditor;
  $('#budgetSettingsForm').addEventListener('submit',async ev=>{
    ev.preventDefault();
    await budgetRequest('/api/budget/settings','PUT',budgetFormData(ev.currentTarget),'Impossible d’enregistrer le solde initial');
  });
  $('#budgetSaveNotes').onclick=()=>budgetRequest('/api/budget/notes','PUT',{month:budgetSelectedMonth,notes:$('#budgetNotes').value},'Impossible d’enregistrer les notes');
  loadBudget();
}

initBudget();
