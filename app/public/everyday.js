/* Windows TEST. Keep existing controls, data and module-specific handlers. */
(()=>{
'use strict';
const by=id=>document.getElementById(id);
function el(tag,text,cls){const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n}
function button(label,fn,cls='secondary'){
 const b=el('button',label,cls);b.type='button';
 b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await fn()}catch(err){showUiError(err,label)}finally{b.disabled=false}};
 return b;
}
const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const storage='atelier-settings-section';
function settings(){
 const {nav,grid}=window.atelierSettingsLayout;
 const groups=[
  ['Apparence et lecture',['Affichage et couleurs','Date & heure','Mes dessins','Icône de l’application'],'zoom taille police texte thème image'],
  ['Accueil et navigation',['Navigation','Post-it sur le Bureau Windows'],'tiroir bureau notes fenêtres'],
  ['Rappels et sons',['Notifications','Liste des rappels'],'son volume alerte cloche'],
  ['Calendrier et connexions',['Google Agenda','Cycle & calendrier'],'agenda téléphone synchronisation partager'],
  ['Saisie et raccourcis',['Capture rapide','Raccourcis pratiques'],'clavier note touche'],
  ['Données et confidentialité',['Archives','Historique des trackers','Sauvegardes et diagnostic'],'restaurer retrouver copie export diagnostic albums habitudes routines mesures'],
  ['Application et aide',['Mises à jour'],'version redémarrer installer']
 ];
 const ids={'Affichage et couleurs':'display','Date & heure':'date','Notifications':'notifications','Navigation':'navigation','Raccourcis pratiques':'keys','Liste des rappels':'alerts'};
 const search=el('input');search.type='search';search.placeholder='Chercher un réglage';search.setAttribute('aria-label',search.placeholder);
 const empty=el('p','Aucun réglage trouvé.');empty.hidden=true;nav.replaceChildren(search);
 const list=[],sections=[];
 for(const [name,labels,words] of groups){
   const part=el('details'),head=el('summary',name);part.append(head);nav.append(part);sections.push(part);
   for(const label of labels){
    const c=[...grid.children].find(x=>x.querySelector('h3')?.textContent.trim()===label);
    if(!c)continue;
    if(!c.id)c.id='settings-'+ids[label];
    const b=button(label,()=>choose(c.id));b.dataset.target=c.id;b.setAttribute('aria-controls',c.id);
    part.append(b);list.push({c,b,part,match:normalize(name+' '+label+' '+words)});
   }
 }
 for(const c of grid.querySelectorAll(':scope > .settings-card')){
   if(list.some(x=>x.c===c))continue;
   const title=c.querySelector('h3')?.textContent.trim();
   if(title==='À venir'){c.remove();continue}
   if(!c.id)c.id='settings-other-'+list.length;
   const part=sections.at(-1),b=button(title||'Autres réglages',()=>choose(c.id));
   b.dataset.target=c.id;part.append(b);list.push({c,b,part,match:normalize(title)});
 }
 nav.append(empty);
 let active;
 function filter(){
   const q=normalize(search.value);
   for(const x of list)x.b.hidden=!x.c.isConnected||!x.match.includes(q);
   for(const part of sections){
     part.hidden=!part.querySelector('button:not([hidden])');
     part.open=q?!part.hidden:active?.part===part;
   }
   empty.hidden=sections.some(p=>!p.hidden);
 }
 function choose(id){
   active=list.find(x=>x.c.id===id&&x.c.isConnected)||list.find(x=>x.c.isConnected);
   if(!active)return;
   for(const x of list){x.c.hidden=x!==active;x.b.classList.toggle('active',x===active);x.b.setAttribute('aria-current',x===active?'page':'false')}
   search.value='';filter();localStorage.setItem(storage,active.c.id);
   if(state.view==='settings')active.c.scrollIntoView({block:'nearest'});
 }
 search.oninput=filter;
 search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();nav.querySelector('button:not([hidden])')?.click()}};
 const migrations={atelierSettingsSection4:'settings-date',atelierSettingsSection6:'settings-notifications',atelierSettingsSection7:'settings-navigation',atelierSettingsSection10:'settings-keys',atelierSettingsSection14:'settings-display',atelierSettingsSection15:'settings-alerts'};
 const prev=localStorage.getItem(storage);choose(migrations[prev]||prev);
 new MutationObserver(()=>{if(!active.c.isConnected)choose('settings-display');else filter()}).observe(grid,{childList:true});
 window.openSetting=id=>{showView('settings');choose(id)};
 const history=by('settingsTrackerArchivesCard');
 if(history){
   const section=el('details'),list=el('div');
   section.id='measureHistory';
   section.append(el('summary','Anciennes mesures et notes'),list);
   history.append(section);
   section.ontoggle=async()=>{
     list.replaceChildren();
     if(!section.open)return;
     try{
       const measures=await api('/api/trackers/history');
       if(!section.open)return;
       list.replaceChildren();
       if(!measures.length)list.textContent='Aucune ancienne mesure.';
       for(const m of measures){
         const group=el('details'),body=el('div');
         group.append(el('summary',m.title+(m.archived?' · archivé':'')),body);
         let serial=0;
         async function page(offset){
           const ticket=++serial;
           const result=await api('/api/trackers/history?id='+m.id+'&offset='+offset);
           if(ticket!==serial||!group.open)return;
           body.replaceChildren();
           if(!result.entries.length)body.textContent='Aucune valeur enregistrée.';
           for(const e of result.entries){
             const row=el('p',lifeDate(e.entry_date)+' · '+Number(e.value).toLocaleString('fr-FR',{maximumSignificantDigits:17})+' '+(m.unit||''));
             if(e.notes)row.append(el('span',e.notes));
             body.append(row);
           }
           if(offset)body.append(button('Plus récentes',()=>page(offset-30)));
           if(result.more)body.append(button('Plus anciennes',()=>page(offset+30)));
         }
         group.ontoggle=()=>{body.replaceChildren();if(group.open)page(0).catch(e=>body.textContent=e.message)};
         list.append(group);
       }
     }catch(e){list.textContent=e.message}
   };
 }
 const archive=by('workspaceArchives');
 if(archive){
   const section=el('details'),rows=el('div');
   section.id='routineArchives';
   section.append(el('summary','Habitudes et routines'),rows);
   archive.append(section);
   let serial=0;
   async function load(){
     const ticket=++serial;
     rows.textContent='Chargement…';
     try{
       const list=await api('/api/habits?archived=1');
       if(ticket!==serial)return;
       rows.replaceChildren();
       if(!list.length)rows.textContent='Aucune habitude archivée.';
       for(const h of list){
         const row=el('div',null,'workspace-archive-row');
         row.append(el('span',h.title),button('Restaurer',async()=>{
           await api('/api/habits/'+h.id+'/restore',{method:'PUT',body:'{}'});
           await refreshOrganisation();
         }));
         rows.append(row);
       }
     }catch(e){if(serial===ticket)rows.textContent=e.message}
   }
   section.ontoggle=()=>{if(section.open)load()};
   section.addEventListener('refresh-archives',()=>{if(section.open)load()});
 }
 if(archive)archive.append(button('Tâches archivées',()=>tasks('archived')),button('Post-it et corbeille',()=>{window.openSetting('settingsDesktopPostitsCard');by('settingsDesktopPostitArchives').open=true}));
}
function tasks(which='all'){by('taskFilter').value=which;showView('tasks');renderTasks()}
function due(t){
 const today=ymd(new Date());
 return !t.archived&&!t.completed&&!!((t.due_date&&t.due_date<=today)||(t.start_date&&t.start_date<=today));
}
function taskLinks(rows){
 const links=by('dailyTaskLinks'),count=rows.filter(t=>!t.completed).length;
 const undated=state.tasks.filter(t=>!t.completed&&!t.due_date).length;
 links.replaceChildren();
 if(rows.length>10)links.append(button('À faire · '+count,()=>tasks('today')));
 if(undated)links.append(button('Sans date · '+undated,()=>tasks('undated')));
 by('homeTodoOpenTasks').textContent=rows.length>6?'Tout voir · '+rows.length:'To-do list';
}
async function restoreTask(id){
 await api('/api/tasks/'+id,{method:'PUT',body:JSON.stringify({archived:false,_sync:{id:'desktop-'+crypto.randomUUID(),base:{archived:1}}})});
 await refresh();tasks('all');by('taskUndo')?.remove();
}
function undoTask(task){
 by('taskUndo')?.remove();
 const box=el('div','Tâche archivée. ');box.id='taskUndo';box.setAttribute('role','status');
 box.append(button('Annuler',()=>restoreTask(task.id)));by('taskList').before(box);
 setTimeout(()=>box.remove(),12000);
}
let requestNumber=0;
async function archives(root){
 const ticket=++requestNumber;
 root.textContent='Chargement des archives…';
 try{
  const rows=await api('/api/tasks?archived=1');
  if(ticket!==requestNumber||by('taskFilter').value!=='archived')return;
  root.replaceChildren();
  if(!rows.length)root.textContent='Aucune tâche archivée.';
  for(const t of rows){const line=el('div',null,'dayLine');line.append(el('span',t.title),button('Restaurer',()=>restoreTask(t.id)));root.append(line)}
 }catch(e){if(ticket===requestNumber&&by('taskFilter').value==='archived')root.textContent='Archives indisponibles. '+e.message}
}
function habits(root,day,inTracker=false){
 const routines=state.routines||[];
 if(routines.length)root.querySelector('.home-daily-empty')?.remove();
 for(const h of routines){
  const row=el('label',null,'home-daily-tracker-row routineRow'),box=el('input');
  box.type='checkbox';box.checked=h.checked_dates.includes(day);
  box.setAttribute('aria-label',h.title+' · routine');
  const label=el('span',null,'home-daily-tracker-text');
  label.append(el('span',h.title,'home-daily-tracker-name'),el('small',h.frequency==='weekly'?'Objectif · '+h.target_per_week+' jours par semaine':'Routine quotidienne','home-daily-tracker-board'));
  box.onchange=async()=>{
    box.disabled=true;
    try{await api('/api/habits/'+h.id+'/check',{method:'PUT',body:JSON.stringify({date:day,done:box.checked})});await refreshOrganisation();await loadLifeTools()}
    catch(e){box.checked=!box.checked;showUiError(e,'Routine')}finally{box.disabled=false}
  };
  if(inTracker){
    row.className='routineRow';
    row.classList.toggle('is-done',box.checked);
    row.append(box,el('span',h.title,'studio-todo-title'));
  }else row.append(box,label);
  root.append(row);
 }
 if(inTracker&&!routines.length)return;
 root.append(button('Gérer les routines',()=>showView('organisation'),'routineLink'));
}
const panel=el('dialog');panel.id='everydayDialog';panel.setAttribute('aria-labelledby','dayTitle');document.body.append(panel);
function go(fn){panel.close();return fn()}
function showPanel(light=false){
 panel.replaceChildren();
 const heading=el('h2',light?'Journée légère':'Retrouver dans L’Atelier');heading.id='dayTitle';
 const line=el('div',null,'dayLine');line.append(heading,button('Fermer',()=>panel.close()));panel.append(line);
 const results=el('div',null,'dayResults');
 function item(group,title,fn){
   const b=button('',()=>go(fn));b.append(el('small',group),el('span',title));results.append(b)
 }
 if(light){
   panel.append(button('Revenir à la recherche',()=>showPanel(false)),results);
   const today=ymd(new Date()),upcoming=state.events.filter(e=>e.event_date===today&&!['done','cancelled'].includes(e.status));
   for(const e of upcoming)item(e.start_time||'Aujourd’hui',e.title,()=>openEventModal(e));
   const todo=state.tasks.filter(due),priority=todo.filter(t=>t.important||t.due_date<today&&t.due_date);
   for(const t of priority)item(t.important?'Important':'En retard',t.title,()=>openTaskModal(t));
   const rest=todo.filter(t=>!priority.includes(t));
   if(rest.length){
    const choice=el('select');choice.setAttribute('aria-label','Choisir mon action');
    rest.forEach(t=>choice.add(new Option(t.title,t.id)));
    results.append(el('strong','Une action à la fois'),choice,button('Ouvrir cette tâche',()=>go(()=>openTaskModal(rest[choice.selectedIndex]))));
   }
   if(!results.childElementCount)results.append(el('p','Rien de prévu pour aujourd’hui.'));
   results.append(button('Voir toutes mes tâches',()=>go(()=>tasks())));
 }else{
   const q=el('input');q.type='search';q.placeholder='Tâches, recettes, démarches, domaines…';q.setAttribute('aria-label',q.placeholder);
   const actions=el('div',null,'dayLine');
   actions.append(button('Journée légère',()=>showPanel(true)),button('Tâches',()=>go(()=>tasks())),button('Captures',()=>go(()=>showView('captures'))));
   let last;try{last=JSON.parse(localStorage.getItem('atelierResumePage'))}catch{}
   if(last&&state.objectiveNodes.some(d=>d.id===last.domain))actions.append(button('Reprendre mon carnet',()=>go(async()=>{
     if(typeof flushLibraryAutosave==='function'&&await flushLibraryAutosave()===false)return;
     showView('library');openLibraryDomain(last.domain);await loadLibraryNotebooks(last.domain,last.book,last.page)
   })));
   panel.append(q,actions,results);
   q.oninput=()=>{
     const key=normalize(q.value);results.replaceChildren();
     if(!key){results.append(el('p','Recherche locale dans les titres, hors coffre et journal privé. Les rendez-vous couvrent les mois chargés.'));return}
     const add=(rows,group,fn)=>{for(const r of rows||[])if(normalize(r.title).includes(key))item(group,r.title,()=>fn(r))};
     add(state.tasks,'Tâche',t=>openTaskModal(t));
     add(state.events,'Rendez-vous',e=>openEventModal(e));
     add(state.recipes,'Recette',r=>openRecipePage(r));
     add(state.objectiveNodes,'Bibliothèque',o=>{showView('library');openLibraryForNode(o.id)});
     add(state.routines,'Routine',()=>showView('organisation'));
     add(lifeAdmin,'Démarche',d=>{showView('admin');const input=by('adminSearch'),filter=by('adminStatusFilter');if(filter)filter.value='all';if(input){input.value=d.title;input.dispatchEvent(new Event('input',{bubbles:true}));}});
     if(!results.childElementCount)results.textContent='Aucun résultat dans les titres chargés.';
   };
   q.oninput();requestAnimationFrame(()=>q.focus());
 }
 if(!panel.open)panel.showModal();
}
window.atelierEveryday={tasks,due,taskLinks,habits,archives,undoTask};
by('everydayOpen').onclick=()=>showPanel();
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!e.target.closest('input,textarea,[contenteditable],dialog')&&!document.querySelector('dialog[open]')){e.preventDefault();showPanel()}});
settings();
})();
