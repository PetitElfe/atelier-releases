/* Life guide: editable steps, explicit creation, no eligibility or medical decisions. */
(()=>{'use strict';const S=window.AtelierStudio,N=S.node,$=id=>document.getElementById(id),key='atelier-guide-plan-v1';
const guides=[
 {id:'logement',title:'Préparer mon logement',category:'Logement',url:'https://www.service-public.gouv.fr/particuliers/vosdroits/comment-faire-si',steps:['Faire le point sur ma situation de logement et mes ressources','Vérifier ma demande de logement et les pièces manquantes','Examiner les aides à l’installation avec le service compétent','Préparer les questions sur le bail, l’assurance et les frais d’entrée']},
 {id:'droits',title:'Mes ressources vont changer',category:'Ressources',url:'https://www.mesdroitssociaux.gouv.fr/accueil/',steps:['Noter la date de fin et le montant de mes ressources actuelles','Faire une simulation de droits avec ma situation à jour','Demander un rendez-vous pour examiner les aides possibles','Conserver les demandes déposées et prévoir une relance']},
 {id:'mdph',title:'Préparer mon dossier MDPH',category:'Santé',url:'https://www.monparcourshandicap.gouv.fr/aides/le-depot-du-dossier-et-le-traitement-de-la-demande-par-la-maison-departementale-des-personnes',steps:['Relire ma dernière notification et identifier la démarche adaptée','Vérifier les documents et justificatifs demandés','Décrire mes difficultés quotidiennes et préparer le certificat médical','Conserver la preuve de dépôt et choisir une date de suivi']},
 {id:'identite',title:'Renouveler mes papiers',category:'Identité',url:'https://www.service-public.gouv.fr/particuliers/vosdroits/F21089',steps:['Vérifier les dates et les conditions de validité de mes documents','Consulter les justificatifs officiels nécessaires à ma demande','Préparer le dossier et prendre le rendez-vous adapté','Noter le retrait et conserver les références de ma demande']},
 {id:'sante',title:'Préparer un suivi de santé',category:'Santé',url:'https://www.service-public.gouv.fr/particuliers/vosdroits/F163',steps:['Retrouver ma prescription ou mes dernières consignes','Préparer mes questions et les documents à apporter','Contacter le professionnel pour convenir du suivi adapté','Noter ce qui a été fait et la prochaine échéance confirmée']}
];
const command=(path,body)=>api('/api/admin-workspace/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function pending(){try{return JSON.parse(localStorage.getItem(key)||'null')}catch{return null}}
function openGuide(){
 const body=N('div','companion-guides');body.append(N('p','','Choisis une situation, puis adapte les étapes. Les dates et les démarches restent sous ton contrôle.'));
 if(pending())body.append(S.button('Reprendre la préparation en cours',()=>planForm(null,pending())));
 for(const guide of guides)body.append(S.button(guide.title,()=>planForm(guide)));
 openModal('');$('modalBody').append(N('h2','','Par où commencer ?'),body);
}
function planForm(guide,job=null){
 if(!job&&pending()){showUiMessage('Préparation en cours','Reprends la préparation précédente avant d’en créer une autre. Les étapes déjà enregistrées sont conservées.');return}
 const body=N('form','companion-plan'),title=N('input'),category=N('input'),rows=[];let current=job,busy=false;
 title.value=job?.title||guide.title;title.required=true;title.maxLength=180;category.value=job?.category||guide.category;category.required=true;category.maxLength=80;
 const field=(label,input)=>{const l=N('label','',label);l.append(input);return l};body.append(field('Nom de la démarche',title),field('Classeur',category));
 const source=N('a','','Consulter la source officielle');source.href=job?.url||guide.url;source.target='_blank';source.rel='noopener noreferrer';body.append(source,N('small','','Parcours préparé le 04/12/2026. Vérifie la source pour ta situation ; aucune aide ou échéance médicale n’est attribuée automatiquement.'));
 for(const step of job?.steps||guide.steps.map(title=>({title,selected:true,due_date:''}))){const row=N('div','companion-step'),check=N('input'),name=N('input'),date=N('input');check.type='checkbox';check.checked=step.selected;check.setAttribute('aria-label','Créer cette étape : '+step.title);name.value=step.title;name.maxLength=180;name.setAttribute('aria-label','Texte de l’étape');date.type='date';date.value=step.due_date||'';date.setAttribute('aria-label','Date facultative de l’étape');row.append(check,name,date);body.append(row);rows.push({check,name,date,step})}
 const message=N('p','companion-status');message.setAttribute('role','status');const save=N('button','primary',job?'Reprendre l’enregistrement':'Créer les étapes choisies');save.type='submit';body.append(message,save);
 const freeze=()=>{for(const r of rows)for(const e of [r.check,r.name,r.date])e.disabled=true;title.disabled=category.disabled=true};if(job)freeze();
 body.onsubmit=async e=>{e.preventDefault();if(busy)return;
  if(!current){if(!rows.some(r=>r.check.checked&&r.name.value.trim())){message.textContent='Choisis au moins une étape.';return}current={title:title.value.trim(),category:category.value.trim(),url:guide.url,operation_id:crypto.randomUUID(),steps:rows.map(r=>({title:r.name.value.trim(),due_date:r.date.value||null,selected:r.check.checked,operation_id:crypto.randomUUID()}))};try{localStorage.setItem(key,JSON.stringify(current))}catch{current=null;message.textContent='La préparation ne peut pas être conservée sur ce navigateur. Libère de l’espace avant de continuer.';return}freeze()}
  busy=true;save.disabled=true;message.textContent='Enregistrement…';try{
   const result=await command('dossier',{title:current.title,category:current.category,state:'todo',rhythm:'none',notes:'Parcours préparé depuis '+current.url,operation_id:current.operation_id});
   for(const step of current.steps.filter(s=>s.selected&&s.title))await command('action',{title:step.title,admin_id:result.admin_id,due_date:step.due_date,state:'todo',rhythm:'none',links:[current.url],operation_id:step.operation_id});
   localStorage.removeItem(key);closeModal();await window.AtelierAdmin.enhance();showView('admin');
  }catch(error){message.textContent='Enregistrement interrompu : '+error.message+'. Les étapes déjà créées sont conservées. Réessaie pour terminer sans doublon.';save.textContent='Réessayer'}finally{busy=false;save.disabled=false}
 };
 openModal('');$('modalBody').append(N('h2','','Préparer les étapes'),body);
}
function adminEntry(){const toolbar=document.querySelector('#adminWorkspace .admin-toolbar');if(toolbar&&!$('adminGuideOpen')){const b=S.button('Être guidée',openGuide);b.id='adminGuideOpen';toolbar.append(b)}}
function homeClarity(){const pane=document.querySelector('#homeDailyTrackersWidget .home-tasks-pane');if(pane)pane.hidden=homeModuleIsVisible('journal')}
const oldHome=renderHome;renderHome=function(...args){const result=oldHome(...args);homeClarity();return result};
const oldVisibility=syncHomeModuleVisibility;syncHomeModuleVisibility=function(...args){const result=oldVisibility(...args);homeClarity();return result};
// Albums leave daily navigation. Existing creations remain recoverable in Settings.
document.querySelector('[data-view="albums"]')?.remove();const archive=N('details');archive.append(N('summary','','Albums conservés'),S.button('Consulter mes anciens albums',()=>showView('albums')));$('workspaceArchives')?.append(archive);
S.sectionOptions('admin',()=>[['Être guidée',openGuide],['Nouveau classeur',()=>document.querySelector('[aria-label="Nouveau classeur"]')?.click()],['Dossier des documents',()=>AtelierAdmin.documentSettings()]]);
document.addEventListener('DOMContentLoaded',()=>{const render=AtelierAdmin.render;AtelierAdmin.render=function(...args){const r=render(...args);adminEntry();return r};const legacy=renderLifeAdmin;renderLifeAdmin=function(...args){const r=legacy(...args);adminEntry();return r};adminEntry();homeClarity()});
window.AtelierCompanion={openGuide,guides};
})();
