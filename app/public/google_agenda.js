(() => {
  if (location.port !== '8876') return;
  const card = document.getElementById('googleAgendaCard');
  const message = card.querySelector('output');
  const setup = card.querySelector('details');
  const file = card.querySelector('input');
  const connect = card.querySelector('[data-action="connect"]');
  const sync = card.querySelector('[data-action="sync"]');
  const toggle = card.querySelector('[data-action="toggle"]');
  const issues = card.querySelector('ul');
  const renew = card.querySelector('[data-action=reauthorize]');
  renew.onclick = () => send('reauthorize');
  const previous=document.createElement('p');previous.className='muted';message.after(previous);
  let active = false;
  let polling = false;
  async function send(action, body = {}) {
    if (polling) return;
    polling = true;
    try {
      const response = await fetch('/api/google-agenda/' + action, {
        method:'POST', headers:{'Content-Type':'application/json','X-Atelier-Agenda':'1'},
        body:JSON.stringify(body),cache:'no-store'
      });
      const result = await response.json();
      if (response.status===404) { setup.hidden=true;message.textContent='La connexion à Google Agenda nécessite la version Windows TEST.';return }
      if (!response.ok) throw Error(result.error);
      // Panel visibility belongs to the settings navigator.
      active = result.enabled;
      setup.hidden = result.connected;
      sync.hidden = !active;
      renew.hidden = toggle.hidden = !result.connected;
      renew.disabled = result.busy;
      toggle.textContent = active ? 'Mettre en pause' : 'Reprendre';
      connect.disabled = sync.disabled = toggle.disabled = result.busy;
      message.textContent = result.message;
      previous.textContent=result.last_complete?'Dernier passage sans conflit · '+new Date(result.last_complete).toLocaleString('fr-FR'):'';
      if(result.pending)previous.textContent+=' · Modifications en attente';
      issues.replaceChildren();
      for (const text of result.issues) {
        const li = document.createElement('li');
        li.textContent = text;
        issues.append(li);
      }
    } catch (error) {
      message.textContent = error.message || 'Connexion indisponible.';
    } finally {
      polling = false;
    }
  }
  connect.onclick = async () => {
    try {
      const selected = file.files[0];
      if (!selected || selected.size > 32000) throw Error();
      const data = JSON.parse(await selected.text()).installed;
      if (!data?.client_id || !data.client_secret) throw Error();
      if (!confirm('Créer un agenda Google dédié et y envoyer les titres, dates, horaires, lieux et couleurs des rendez-vous, historique et séries compris ? Les modifications et suppressions seront synchronisées dans les deux sens.')) return;
      await send('connect',{installed:{client_id:data.client_id,client_secret:data.client_secret}});
      file.value = '';
    } catch {
      message.textContent = 'Sélectionne le fichier JSON de ton client Google pour ordinateur.';
    }
  };
  sync.onclick = () => send('sync');
  toggle.onclick = () => send(active ? 'pause' : 'resume');
  send('status');
  setInterval(() => {
    if (!document.hidden && card.getClientRects().length) send('status');
  }, 5000);
})();
