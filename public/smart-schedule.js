(() => {
  'use strict';
  const trigger = document.getElementById('smart-schedule-btn');
  if (!trigger) return;
  const tr = (ro,en) => window.currentLang === 'en' ? en : ro;
  const esc = v => escapeHtml(String(v ?? ''));
  const norm = v => String(v ?? '').normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
  const days = [['Duminică','Sunday'],['Luni','Monday'],['Marți','Tuesday'],['Miercuri','Wednesday'],['Joi','Thursday'],['Vineri','Friday'],['Sâmbătă','Saturday']];
  const order = [1,2,3,4,5,6,0];
  const types = [['curs','Curs','Lecture','book'],['seminar','Seminar','Seminar','users'],['lab','Laborator','Laboratory','flask'],['ora','Oră','Class','clock']];
  const paths = {book:'M4 5h6a2 2 0 0 1 2 2v13a3 3 0 0 0-3-3H4z M20 5h-6a2 2 0 0 0-2 2v13a3 3 0 0 1 3-3h5z',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-4',flask:'M9 3h6 M10 3v7L4 19a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-9V3 M7 15h10',clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2',close:'M6 6l12 12M18 6 6 18',plus:'M12 5v14M5 12h14',edit:'M4 20l5-1L20 8l-4-4L5 15z M14 6l4 4',check:'m5 12 4 4L19 6',copy:'M8 8h12v12H8z M16 8V4H4v12h4',trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',arrow:'m9 18 6-6-6-6'};
  const icon = key => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
  // Promote the existing translated trigger, without adding a second handler.
  const toolsMenu=document.getElementById('schedule-tools');
  if(toolsMenu?.contains(trigger)){
    const label=trigger.querySelector('[data-i18n]');
    trigger.className='smart-direct-edit';
    trigger.innerHTML=icon('edit');
    if(label)trigger.append(label);else{const span=document.createElement('span');span.textContent=tr('Editează','Edit');trigger.append(span);}
    toolsMenu.before(trigger);
  }
  const dialog = document.createElement('dialog');
  dialog.id='smart-schedule-dialog'; dialog.className='smart-schedule-dialog'; dialog.setAttribute('aria-labelledby','smart-schedule-title'); document.body.append(dialog);
  let entries=[], day=1, expanded=null, next=1, view='day', saving=false, key=null, stored=false, notice='', pending=false, errors={};
  let lastDuration=110;
  let baseline=[], fresh=[], legacyKey=null, opening=false, removedOpen=false;
  const advancedOpen = new Set();
  const validTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const mins = s => Number(s.slice(0,2))*60+Number(s.slice(3,5));
  const time = n => `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
  const dayName = d => tr(...days[d]);
  const typeName = t => {const a=types.find(x=>x[0]===t)||types[3];return tr(a[1],a[2]);};
  const parityName = p => p==='odd'?tr('Impară','Odd week'):p==='even'?tr('Pară','Even week'):tr('Săptămânal','Weekly');
  const sorted = d => entries.filter(e=>e.day===d).sort((a,b)=>a.startTime.localeCompare(b.startTime)||a.id-b.id);
  const subjects = () => [...new Map([...entries.map(e=>e.name),...state.courses.map(c=>c.name)].filter(n=>n.trim()).map(n=>[norm(n),n.trim()])).values()];
  const payloadEntry = e => ({name:e.name.trim(),day:e.day,type:e.type,startTime:e.startTime,endTime:e.endTime,room:e.room.trim(),parity:e.parity});
  function changes(){
    const old=new Map(baseline.map(b=>[b.local.id,b]));
    const current=new Set(entries.map(e=>e.id));
    const additions=[],updates=[],deletions=[];
    for(const e of entries){const b=old.get(e.id);const entry=payloadEntry(e);if(!b)additions.push(entry);else if(JSON.stringify(entry)!==JSON.stringify(payloadEntry(b.local)))updates.push({id:b.expected.id,expected:b.expected,entry});}
    for(const b of baseline)if(!current.has(b.local.id))deletions.push({id:b.expected.id,expected:b.expected});
    return {additions,updates,deletions};
  }
  function entryStatus(e){const b=baseline.find(x=>x.local.id===e.id);return !b?'new':JSON.stringify(payloadEntry(e))!==JSON.stringify(payloadEntry(b.local))?'modified':'';}
  function statusLabel(e){const status=entryStatus(e);return status?`<span class="smart-status smart-status-${status}">${status==='new'?tr('Nouă','New'):tr('Modificată','Edited')}</span>`:'';}
  function deletedOriginals(){const ids=new Set(entries.map(e=>e.id));return baseline.filter(b=>!ids.has(b.local.id));}
  function deletedPanel(){const removed=deletedOriginals();if(!removed.length)return '';return `<details class="smart-removed" ${removedOpen?'open':''}><summary>${icon('trash')}<b>${tr('Eliminate din ciornă','Removed from draft')} (${removed.length})</b>${icon('arrow')}</summary><p>${tr('Poți recupera activitățile în forma lor originală, înainte de salvare.','Restore the original activities before saving.')}</p>${removed.map(({local:e})=>`<div class="smart-removed-row"><span><b>${esc(e.name)}</b><small>${esc(dayName(e.day))} · ${esc(e.startTime)}–${esc(e.endTime)}</small></span><button type="button" class="smart-choice" data-restore="${e.id}">${tr('Recuperează','Restore')}</button></div>`).join('')}</details>`;}
  function reviewPanel(){if(!pending)return '';const c=changes();const overlaps=conflicts();return `<section class="smart-review" aria-label="${tr('Rezumatul modificărilor','Change summary')}"><b>${tr('Confirmă modificările','Review changes')}</b><div class="smart-review-counts">${[[c.additions.length,tr('Noi','New'),'new'],[c.updates.length,tr('Modificate','Edited'),'modified'],[c.deletions.length,tr('Eliminate','Removed'),'removed']].map(([n,label,status])=>`<div class="smart-review-${status}"><strong>${n}</strong><small>${label}</small></div>`).join('')}</div>${overlaps.length?`<p class="smart-review-warning" role="alert">${tr('Suprapuneri detectate','Overlaps detected')} (${overlaps.length}): ${esc(overlaps.slice(0,4).join(' • '))}${overlaps.length>4?' …':''}</p>`:''}${c.deletions.length?`<small>${tr('Materiile asociate nu sunt șterse.','Associated subjects will not be deleted.')}</small>`:''}</section>`;}
  const countChanges = c => c.additions.length+c.updates.length+c.deletions.length;
  function persist(){stored=false;if(!key)return;try{if(countChanges(changes()))localStorage.setItem(key,JSON.stringify({baseline,entries,day,expanded,next}));else localStorage.removeItem(key);stored=true;}catch{} }
  function clearDraft(){try{if(key)localStorage.removeItem(key);}catch{} }
  function fromServer(rows){return rows.map((r,i)=>({expected:r,local:{id:i+1,day:Number(r.day),name:String(state.courses.find(c=>c.id===r.course_id)?.name||r.title||''),type:r.type||'ora',startTime:String(r.startTime).slice(0,5),endTime:String(r.endTime).slice(0,5),room:r.room||'',parity:r.parity||'all'}}));}
  function resetToFresh(){baseline=JSON.parse(JSON.stringify(fresh));entries=baseline.map(b=>({...b.local}));next=Math.max(0,...entries.map(e=>e.id))+1;expanded=null;}
  function validLocal(e){return e&&Number.isSafeInteger(e.id)&&e.id>0&&order.includes(e.day)&&typeof e.name==='string'&&typeof e.room==='string'&&typeof e.startTime==='string'&&typeof e.endTime==='string'&&types.some(t=>t[0]===e.type)&&['all','odd','even'].includes(e.parity);}
  function restore(){
    day=1;resetToFresh();
    try{
      const d=JSON.parse(localStorage.getItem(key)||'null');
      if(d&&Array.isArray(d.entries)&&Array.isArray(d.baseline)&&d.entries.every(validLocal)&&d.baseline.every(b=>b&&validLocal(b.local)&&typeof b.expected?.id==='string')&&new Set(d.entries.map(e=>e.id)).size===d.entries.length&&new Set(d.baseline.map(b=>b.local.id)).size===d.baseline.length){
        baseline=d.baseline;entries=d.entries;day=order.includes(d.day)?d.day:1;expanded=entries.some(e=>e.id===d.expanded&&e.day===day)?d.expanded:null;next=Math.max(0,...entries.map(e=>e.id),...baseline.map(b=>b.local.id))+1;
      }else if(!d){
        const old=JSON.parse(localStorage.getItem(legacyKey)||'null');
        if(old&&Array.isArray(old.entries)&&old.entries.length&&old.entries.every(validLocal)){
          entries.push(...old.entries.map(e=>({...e,id:next++})));day=order.includes(old.day)?old.day:1;persist();if(stored)localStorage.removeItem(legacyKey);
        }
      }
    }catch{}
  }
  function readDuration(){try{const n=Number(localStorage.getItem(key+'.duration')||localStorage.getItem(legacyKey+'.duration'));return n>=1&&n<=720?n:110;}catch{return 110;}}
  function rememberDuration(e){if(!validTime(e.startTime)||!validTime(e.endTime))return;const n=mins(e.endTime)-mins(e.startTime);if(n<1||n>720)return;lastDuration=n;try{localStorage.setItem(key+'.duration',String(n));}catch{}}
  function stats(){const c=changes(),n=countChanges(c), subjectsCount=new Set(entries.map(e=>norm(e.name)).filter(Boolean)).size;const el=dialog.querySelector('[data-stats]');if(el)el.textContent=tr(`${entries.length} ${entries.length===1?'activitate':'activități'} · ${subjectsCount} ${subjectsCount===1?'materie':'materii'}`,`${entries.length} ${entries.length===1?'activity':'activities'} · ${subjectsCount} ${subjectsCount===1?'subject':'subjects'}`);const draft=dialog.querySelector('[data-draft]');if(draft)draft.textContent=n?tr(`${n} modificări · ${stored?'ciornă salvată':'ciornă nesalvată'}`,`${n} changes · ${stored?'draft saved':'draft not saved'}`):tr('Nicio modificare nesalvată','No unsaved changes');const discard=dialog.querySelector('[data-discard]');if(discard)discard.hidden=!n;const saveBtn=dialog.querySelector('[data-save]');if(saveBtn)saveBtn.disabled=saving||!n; }
  function changed(){persist();stats();}
  function add(){if(changes().additions.length>=100){notice=tr('Maximum 100 activități per salvare.','Maximum 100 activities per save.');render();return;}const ends=sorted(day).map(e=>e.endTime).filter(validTime).map(mins);const latest=ends.length?Math.max(...ends)+10:480;const start=latest+lastDuration<=1439?latest:Math.min(480,1439-lastDuration);const e={id:next++,day,name:'',type:(state.user?.education_level||state.user?.educationLevel||'facultate')==='facultate'?'curs':'ora',startTime:time(start),endTime:time(start+lastDuration),room:'',parity:'all'};entries.push(e);expanded=e.id;view='day';notice='';persist();render();const field=dialog.querySelector(`[data-card="${e.id}"] input[data-field="name"]`);field?.focus({preventScroll:true});field?.scrollIntoView({block:'nearest'});}
  function options(values,selected){return values.map(([v,l])=>`<option value="${esc(v)}" ${String(v)===String(selected)?'selected':''}>${esc(l)}</option>`).join('');}
  function summary(e){return `<span class="smart-time"><b>${esc(e.startTime||'--:--')}</b><small>${esc(e.endTime||'--:--')}</small></span><span class="smart-activity-mark smart-type-${e.type}">${icon((types.find(t=>t[0]===e.type)||types[3])[3])}</span><span class="smart-summary-text"><span class="smart-name-line"><b>${esc(e.name||tr('Activitate nouă','New activity'))}</b>${statusLabel(e)}</span><small>${esc(typeName(e.type))} · ${esc(parityName(e.parity))}${e.room?' · '+esc(e.room):''}</small></span>`;}
  function suggestions(e){return subjects().filter(n=>norm(n)!==norm(e.name)&&(!e.name.trim()||norm(n).includes(norm(e.name)))).slice(0,6).map(n=>`<button type="button" class="smart-chip" data-subject="${esc(n)}">${esc(n)}</button>`).join('');}
  function advancedSummary(e){return esc([e.room||tr('Fără sală','No room'),parityName(e.parity),dayName(e.day)].join(' · '));}
  function card(e){const open=expanded===e.id;const err=errors[e.id];return `<article class="smart-entry-card ${open?'is-open':''}" data-card="${e.id}"><button type="button" class="smart-summary" data-expand="${e.id}" aria-expanded="${open}">${summary(e)}${icon(open?'check':'edit')}</button>${open?`<div class="smart-form"><label for="smart-name-${e.id}">${tr('Ce materie ai?','What subject?')} <span class="smart-required">*</span></label><input id="smart-name-${e.id}" data-field="name" maxlength="150" autocomplete="off" value="${esc(e.name)}" placeholder="${tr('Ex. Transfer termic','E.g. Mathematics')}" aria-required="true" ${err?.field==='name'?'aria-invalid="true"':''}><div class="smart-chips smart-subject-chips" data-suggestions>${suggestions(e)}</div><label>${tr('Tipul activității','Activity type')}</label><div class="smart-types">${types.map(([v,ro,en,i])=>`<button type="button" class="smart-choice ${v===e.type?'active':''}" data-type="${v}" aria-pressed="${v===e.type}">${icon(i)} ${tr(ro,en)}</button>`).join('')}</div><div class="smart-entry-fields"><label>${tr('Începe la','Start')}<input data-field="startTime" inputmode="numeric" placeholder="08:00" maxlength="5" value="${esc(e.startTime)}"></label><label>${tr('Se termină la','End')}<input data-field="endTime" inputmode="numeric" placeholder="09:50" maxlength="5" value="${esc(e.endTime)}"></label></div><div class="smart-chips">${[50,90,110,120].map(n=>`<button type="button" class="smart-chip ${validTime(e.startTime)&&validTime(e.endTime)&&mins(e.endTime)-mins(e.startTime)===n?'active':''}" data-duration="${n}">${n} min</button>`).join('')}</div><details class="smart-advanced" ${advancedOpen.has(e.id)?'open':''}><summary><span class="smart-advanced-text"><b>${tr('Opțiuni suplimentare','More options')}</b><small data-advanced-summary>${advancedSummary(e)}</small></span>${icon('arrow')}</summary><div class="smart-advanced-fields"><label>${tr('Sală (opțional)','Room (optional)')}<input data-field="room" maxlength="100" value="${esc(e.room)}" placeholder="${tr('Ex. D204','E.g. D204')}"></label><div class="smart-entry-fields"><label>${tr('Periodicitate','Recurrence')}<select data-field="parity">${options(['all','odd','even'].map(p=>[p,parityName(p)]),e.parity)}</select></label><label>${tr('Ziua','Day')}<select data-field="day">${options(order.map(d=>[d,dayName(d)]),e.day)}</select></label></div></div></details><div class="smart-field-error" data-error role="alert" ${err?'':'hidden'}>${esc(err?.message||'')}</div><div class="smart-form-actions"><button type="button" class="smart-choice" data-copy aria-label="${tr('Duplică','Duplicate')}" title="${tr('Duplică','Duplicate')}">${icon('copy')}</button><button type="button" class="smart-choice smart-delete" data-remove aria-label="${tr('Șterge','Delete')}">${icon('trash')}</button><button type="button" class="smart-choice smart-done" data-done>${tr('Gata','Done')}</button><button type="button" class="smart-primary smart-next" data-next>${tr('Următoarea','Next')} ${icon('arrow')}</button></div></div>`:''}</article>`;}
  function render(){const scroll=dialog.querySelector('.smart-body')?.scrollTop||0;dialog.innerHTML=`<header class="smart-header"><div><h3 id="smart-schedule-title">${tr('Editor de orar','Schedule editor')}</h3><small>${tr('Materiile noi se creează automat.','New subjects are created automatically.')}</small></div><button type="button" class="smart-close" data-close aria-label="${tr('Închide','Close')}">${icon('close')}</button></header><div class="smart-toolbar"><div class="smart-switch"><button type="button" data-view="day" class="${view==='day'?'active':''}">${tr('Pe zile','By day')}</button><button type="button" data-view="week" class="${view==='week'?'active':''}">${tr('Săptămână','Week')}</button></div><span data-stats></span></div>${view==='day'?`<nav class="smart-days">${order.map(d=>`<button type="button" data-day="${d}" class="${day===d?'active':''}" aria-pressed="${day===d}"><b>${dayName(d).slice(0,2)}</b><small>${sorted(d).length}</small></button>`).join('')}</nav>`:''}<main class="smart-body">${view==='day'?`<h4>${dayName(day)}</h4><div class="smart-entries">${sorted(day).map(card).join('')||`<div class="smart-empty">${icon('clock')}<b>${tr('Nicio activitate adăugată','No activities added')}</b><small>${tr('Începe cu prima activitate a zilei.','Start with the first activity of the day.')}</small></div>`}</div><button type="button" class="smart-add-btn ${sorted(day).length?'':'is-empty'}" data-add>${icon('plus')} ${tr('Adaugă activitate','Add activity')}</button>`:`<div class="smart-week">${order.map(d=>`<section><button type="button" data-day="${d}"><b>${dayName(d)}</b><small>${sorted(d).length}</small>${icon('arrow')}</button>${sorted(d).map(e=>`<button type="button" class="smart-summary" data-week-entry="${e.id}">${summary(e)}</button>`).join('')}</section>`).join('')}</div>`}${deletedPanel()}</main><footer class="smart-footer"><div class="smart-notice" role="alert" ${notice?'':'hidden'}>${esc(notice)}</div>${reviewPanel()}${pending?`<button type="button" class="smart-choice" data-back>${tr('Revizuiește','Review')}</button>`:''}<div class="smart-footer-info"><span data-draft></span><button type="button" class="smart-link" data-discard>${tr('Anulează modificările','Discard changes')}</button></div><button type="button" class="smart-primary" data-save>${pending?tr('Confirmă salvarea','Confirm save'):tr('Salvează orarul','Save schedule')} ${icon('check')}</button></footer>`;stats();dialog.querySelector('.smart-body').scrollTop=scroll;}
  function errorFor(e){if(!e.name.trim())return {field:'name',message:tr('Introdu numele materiei pentru a continua.','Enter the subject name to continue.')};if(!validTime(e.startTime))return {field:'startTime',message:tr('Introdu ora de început în format 24h.','Enter the start time in 24-hour format.')};if(!validTime(e.endTime)||e.startTime>=e.endTime)return {field:'endTime',message:tr('Introdu ore valide în format 24h, cu sfârșitul după început.','Enter valid 24-hour times, with end after start.')};return null;}
  function reveal(e,err){errors[e.id]=err;day=e.day;view='day';expanded=e.id;render();const field=dialog.querySelector(`[data-card="${e.id}"] [data-field="${err.field}"]`);field?.setAttribute('aria-invalid','true');field?.focus();field?.scrollIntoView({block:'nearest'});}
  function conflicts(){const c=changes(), changedIds=new Set(c.updates.map(u=>u.id));const original=new Map(baseline.map(b=>[b.local.id,b.expected.id]));const changed=e=>!original.has(e.id)||changedIds.has(original.get(e.id));const same=(a,b)=>norm(a.name)===norm(b.name)&&a.startTime===b.startTime&&a.endTime===b.endTime&&a.type===b.type&&a.parity===b.parity&&norm(a.room)===norm(b.room);const out=[];entries.forEach((a,i)=>entries.slice(i+1).forEach(b=>{if((changed(a)||changed(b))&&a.day===b.day&&(a.parity==='all'||b.parity==='all'||a.parity===b.parity)&&a.startTime<b.endTime&&b.startTime<a.endTime&&!same(a,b))out.push(`${dayName(a.day)}: ${a.name} / ${b.name}`);}));return out;}
  async function save(){
    if(saving)return;
    const c=changes(), n=countChanges(c);if(!n)return;
    if(n>200){notice=tr('Maximum 200 modificări per salvare.','Maximum 200 changes per save.');render();return;}
    const originals=new Map(baseline.map(b=>[b.local.id,b]));
    for(const e of entries){const b=originals.get(e.id);if(b&&JSON.stringify(payloadEntry(e))===JSON.stringify(payloadEntry(b.local)))continue;const err=errorFor(e);if(err){pending=false;reveal(e,err);return;}}
    if(!pending){pending=true;notice='';render();return;}
    saving=true;dialog.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);dialog.querySelector('[data-save]').textContent=tr('Se salvează…','Saving…');let result;
    try{result=await api('POST','/schedule/changes',c);}catch(e){saving=false;pending=false;notice=e.data?.code==='schedule_conflict'?tr('Orarul a fost modificat între timp. Ciorna a fost păstrată. Anulează modificările pentru a încărca orarul actualizat.','Schedule changed elsewhere. Draft retained. Discard changes to load the latest schedule.'):e.message||tr('Salvarea a eșuat.','Save failed.');render();return;}
    entries=[];baseline=[];clearDraft();let refreshed=true;
    try{const [courses,scheduleEntries]=await Promise.all([api('GET','/courses'),api('GET','/schedule')]);state.courses=courses.map(c=>window.OrbivyxOfflineEdit?.overlayGrades?.(c)||c);state.scheduleEntries=scheduleEntries;renderAll();}catch(e){refreshed=false;console.error(e);}
    saving=false;dialog.innerHTML=`<div class="smart-success"><div class="smart-success-icon">${icon('check')}</div><h3 id="smart-schedule-title">${tr('Orar actualizat!','Schedule updated!')}</h3><p>${result.queued?tr('Salvat local. Sincronizare automată la reconectare.','Saved locally. Syncs automatically when connected.'):tr('Toate modificările acceptate au fost salvate.','All accepted changes were saved.')}</p><div class="smart-success-stats">${[[result.createdEntries,tr('Adăugate','Added')],[result.updatedEntries,tr('Modificate','Updated')],[result.deletedEntries,tr('Eliminate','Removed')],[result.createdCourses,tr('Materii noi','New subjects')],[result.skippedEntries,tr('Duplicate evitate','Duplicates skipped')]].map(([v,l])=>`<div><strong>${Number(v)||0}</strong><span>${l}</span></div>`).join('')}</div>${refreshed?'':`<p>${tr('Reîncarcă pagina pentru actualizare.','Reload to refresh.')}</p>`}<button type="button" class="smart-primary" data-close>${tr('Vezi orarul meu','View my schedule')}</button></div>`;
  }
  async function discardChanges(){if(!confirm(tr('Anulezi toate modificările nesalvate?','Discard all unsaved changes?')))return;saving=true;dialog.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);try{const [courses,rows]=await Promise.all([api('GET','/courses'),api('GET','/schedule')]);state.courses=courses.map(c=>window.OrbivyxOfflineEdit?.overlayGrades?.(c)||c);state.scheduleEntries=rows;fresh=fromServer(rows);resetToFresh();removedOpen=false;clearDraft();errors={};advancedOpen.clear();notice='';pending=false;renderAll();}catch(e){notice=e.message||tr('Nu am putut reîncărca orarul.','Could not reload schedule.');}finally{saving=false;render();}}
  function close(){if(saving)return;persist();dialog.close();}
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.addEventListener('toggle',ev=>{const el=ev.target;if(!el.isConnected)return;if(el.matches?.('.smart-removed')){removedOpen=el.open;return;}if(!el.matches?.('.smart-advanced'))return;const id=Number(el.closest('[data-card]')?.dataset.card);if(el.open)advancedOpen.add(id);else advancedOpen.delete(id);},true);
  const timeDurations=new WeakMap();
  dialog.addEventListener('focusin',ev=>{const el=ev.target;if(el.dataset.field!=='startTime')return;const e=entries.find(x=>x.id===Number(el.closest('[data-card]')?.dataset.card));if(e&&validTime(e.startTime)&&validTime(e.endTime)&&mins(e.endTime)>mins(e.startTime))timeDurations.set(el,mins(e.endTime)-mins(e.startTime));});
  dialog.addEventListener('input',ev=>{const el=ev.target,f=el.dataset.field;if(!f||saving)return;const e=entries.find(x=>x.id===Number(el.closest('[data-card]')?.dataset.card));if(!e)return;pending=false;notice='';delete errors[e.id];e[f]=f==='day'?Number(el.value):el.value;if(f==='day'){day=e.day;changed();render();return;}el.removeAttribute('aria-invalid');const cardEl=el.closest('[data-card]');if(f==='startTime'&&validTime(e.startTime)){const duration=timeDurations.get(el)||lastDuration;if(mins(e.startTime)+duration<=1439){e.endTime=time(mins(e.startTime)+duration);cardEl.querySelector('[data-field="endTime"]').value=e.endTime;}}if(f==='endTime')rememberDuration(e);const adv=cardEl.querySelector('[data-advanced-summary]');if(adv)adv.textContent=[e.room||tr('Fără sală','No room'),parityName(e.parity),dayName(e.day)].join(' · ');cardEl.querySelector('[data-error]').hidden=true;const header=cardEl.querySelector('.smart-summary');header.innerHTML=summary(e)+icon('check');if(f==='name')cardEl.querySelector('[data-suggestions]').innerHTML=suggestions(e);if(f==='startTime'||f==='endTime')cardEl.querySelectorAll('[data-duration]').forEach(b=>b.classList.toggle('active',validTime(e.startTime)&&validTime(e.endTime)&&mins(e.endTime)-mins(e.startTime)===Number(b.dataset.duration)));dialog.querySelector('.smart-notice').hidden=true;dialog.querySelector('[data-back]')?.remove();dialog.querySelector('.smart-review')?.remove();dialog.querySelector('[data-save]').innerHTML=tr('Salvează orarul','Save schedule')+' '+icon('check');changed();});
  dialog.addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b||saving)return;const d=b.dataset;const e=entries.find(x=>x.id===Number(b.closest('[data-card]')?.dataset.card));if('close'in d){close();return;}if('save'in d){save();return;}if('back'in d){pending=false;notice='';render();return;}if('discard'in d){discardChanges();return;}if('restore'in d){const original=deletedOriginals().find(x=>x.local.id===Number(d.restore));if(original){entries.push({...original.local});pending=false;notice='';day=original.local.day;view='day';expanded=null;persist();render();dialog.querySelector(`[data-card="${original.local.id}"]`)?.scrollIntoView({block:'nearest'});}return;}if('view'in d){view=d.view;render();return;}if('day'in d){day=Number(d.day);view='day';expanded=null;persist();render();return;}if('weekEntry'in d){const a=entries.find(x=>x.id===Number(d.weekEntry));if(a){day=a.day;expanded=a.id;view='day';persist();render();}return;}if('add'in d){pending=false;add();return;}if('expand'in d){expanded=expanded===Number(d.expand)?null:Number(d.expand);persist();render();return;}if(!e)return;pending=false;notice='';if('subject'in d)e.name=d.subject;if('type'in d)e.type=d.type;if('duration'in d){if(!validTime(e.startTime)||mins(e.startTime)+Number(d.duration)>1439){reveal(e,{field:'startTime',message:tr('Alege o oră de început compatibilă cu durata.','Choose a start time compatible with this duration.')});return;}e.endTime=time(mins(e.startTime)+Number(d.duration));rememberDuration(e);}if('copy'in d){if(changes().additions.length>=100){notice=tr('Maximum 100 activități.','Maximum 100 activities.');render();return;}const copy={...e,id:next++};entries.push(copy);expanded=copy.id;}if('remove'in d){if(baseline.some(x=>x.local.id===e.id))removedOpen=true;entries=entries.filter(x=>x.id!==e.id);expanded=null;}if('done'in d||'next'in d){const err=errorFor(e);if(err){reveal(e,err);return;}rememberDuration(e);expanded=null;advancedOpen.delete(e.id);if('next'in d){delete errors[e.id];day=e.day;persist();add();return;}}delete errors[e.id];persist();render();if('done'in d)dialog.querySelector('[data-add]')?.scrollIntoView({block:'nearest'});});
 // Instant Schedule Editor
let editorOpenVersion = 0;

trigger.addEventListener('click', async () => {
    if (!state.user?.id || opening || dialog.open || saving) return;

    opening = true;

    const userId = state.user.id;
    const version = ++editorOpenVersion;

    let interacted = false;

    const markInteraction = () => {
        interacted = true;
    };

    document.getElementById('schedule-tools')
        ?.removeAttribute('open');

    function initializeEditor(rows) {
        fresh = fromServer(rows);

        legacyKey = 'orbivyx.scheduleDraft.v2.' + userId;
        key = 'orbivyx.scheduleDraft.v3.' + userId;

        restore();

        removedOpen = false;
        advancedOpen.clear();
        lastDuration = readDuration();

        view = 'day';
        notice = '';
        errors = {};
        pending = false;

        persist();
        render();
    }

    try {
        // 1. Open immediately using existing application state.
        if (
            !Array.isArray(state.courses) ||
            !Array.isArray(state.scheduleEntries)
        ) {
            throw new Error(
                tr(
                    'Orarul nu este încă disponibil.',
                    'Schedule is not available yet.'
                )
            );
        }

        initializeEditor(state.scheduleEntries);

        dialog.showModal();

        dialog.addEventListener('pointerdown', markInteraction);
        dialog.addEventListener('keydown', markInteraction);
        dialog.addEventListener('input', markInteraction);

    } catch (e) {
        showToast(
            e.message || tr(
                'Nu am putut încărca orarul.',
                'Could not load schedule.'
            )
        );

        return;

    } finally {
        opening = false;
        trigger.disabled = false;
    }

    // 2. Refresh in the background without blocking the UI.
    try {
        const [courses, rows] = await Promise.all([
            api('GET', '/courses'),
            api('GET', '/schedule')
        ]);

        if (
            version !== editorOpenVersion ||
            state.user?.id !== userId ||
            !dialog.open ||
            saving ||
            interacted ||
            countChanges(changes()) > 0
        ) {
            return;
        }

        if (
            !Array.isArray(courses) ||
            !Array.isArray(rows)
        ) {
            return;
        }

        // Do not render again if the data is unchanged.
        const hasChanged =
            JSON.stringify(state.courses) !== JSON.stringify(courses) ||
            JSON.stringify(state.scheduleEntries) !== JSON.stringify(rows);

        if (!hasChanged) return;

        state.courses=courses.map(c=>window.OrbivyxOfflineEdit?.overlayGrades?.(c)||c);
        state.scheduleEntries = rows;

        initializeEditor(rows);
        renderAll();

    } catch (e) {
        // A failed refresh must not close the editor.
        console.warn('Schedule background refresh failed:', e.message);

    } finally {
        dialog.removeEventListener('pointerdown', markInteraction);
        dialog.removeEventListener('keydown', markInteraction);
        dialog.removeEventListener('input', markInteraction);
    }
});
})();

/* Orbivyx — Orar 3.3: timeline presentation; existing handlers and API unchanged. */
(() => {
  'use strict';
  const page = document.getElementById('tab-schedule');
  const header = page?.querySelector('.schedule-page-header');
  const controls = header?.querySelector('.schedule-header-actions');
  const title = header?.querySelector('.page-title');
  const filters = document.getElementById('schedule-filters');
  const tools = document.getElementById('schedule-tools');
  const edit = document.getElementById('smart-schedule-btn');
  const grid = document.getElementById('schedule-grid');
  const panel = tools?.querySelector('.schedule-tools-panel');
  const toolTrigger = tools?.querySelector('summary');
  if (!page || !header || !controls || !title || !filters || !tools || !edit || !grid || !panel || !toolTrigger || page.classList.contains('schedule-view-timeline')) return;
  const buttons = [...filters.querySelectorAll('[data-schedule-filter]')];
  if (!buttons.length) return;
  const tr = (ro, en) => window.currentLang === 'en' ? en : ro;
  const svg = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  const chevron = svg('m6 9 6 6 6-6');
  const head = document.createElement('div');
  head.className = 'schedule-timeline-heading';
  header.prepend(head);
  head.append(title, edit, tools);
  const toolLabel = toolTrigger.querySelector('#schedule-tools-label');
  // Retain original i18n label for accessibility, but use an ellipsis visually.
  const dots = document.createElement('span');
  dots.className = 'schedule-more-icon';
  dots.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';
  toolTrigger.append(dots);
  // The old individual action stays available to existing programmatic callers.
  const oldAdd = document.getElementById('new-schedule-entry-btn');
  if (oldAdd) oldAdd.hidden = true;
  panel.querySelector('.schedule-tools-divider')?.setAttribute('hidden','');
  const notice = document.getElementById('university-scan-notice');
  const headerScan = document.getElementById('scan-schedule-btn');
  if (headerScan) { headerScan.classList.add('schedule-tools-item'); panel.append(headerScan); }
  if (notice) panel.append(notice);
  const menu = document.createElement('details');
  menu.className = 'schedule-type-menu';
  const summary = document.createElement('summary');
  summary.className = 'schedule-type-trigger';
  summary.innerHTML = `${svg('M4 7h16M7 12h10M10 17h4')}<span></span>${chevron}`;
  const label = summary.querySelector('span');
  controls.append(menu);
  menu.append(summary, filters);
  const updateFilter = () => {
    const active = buttons.find(button => button.classList.contains('active')) || buttons[0];
    const all = active.dataset.scheduleFilter === 'all';
    label.textContent = all ? tr('Toate tipurile','All types') : active.textContent.trim();
    summary.title = tr('Filtru: ','Filter: ') + label.textContent;
    menu.classList.toggle('has-filter', !all);
    buttons.forEach(button => button.setAttribute('aria-pressed',String(button===active)));
    toolTrigger.title = toolLabel?.textContent.trim() || tr('Acțiuni','Actions');
  };
  filters.addEventListener('click', event => {
    if (!event.target.closest('[data-schedule-filter]')) return;
    updateFilter(); menu.open = false; summary.focus();
  });
  document.addEventListener('click', event => { if(menu.open && !menu.contains(event.target)) menu.open = false; });
  menu.addEventListener('keydown', event => { if(event.key==='Escape' && menu.open){event.stopPropagation();menu.open=false;summary.focus();} });
  menu.addEventListener('toggle', () => {if(menu.open) tools.open=false;});
  tools.addEventListener('toggle', () => {if(tools.open) menu.open=false;});

  const dayLabel = document.getElementById('schedule-current-day-label');
  function updateCards(){
    const rows = new Map((state.scheduleEntries || []).map(entry => [String(entry.id),entry]));
    const courses = new Map((state.courses || []).map(course=>[course.id,course]));
    const names = {curs:tr('Curs','Lecture'),seminar:'Seminar',lab:'Lab',ora:tr('Oră','Class')};
    grid.querySelectorAll('.schedule-entry[data-entry]').forEach(card=>{
      const entry=rows.get(card.dataset.entry); if(!entry) return;
      const course=courses.get(entry.course_id);
      let body=card.querySelector('.schedule-timeline-body');
      const name=String(entry.title || course?.name || '—').trim();
      // Only split an explicit short acronym followed by a parenthesized name.
      const parts=name.match(/^([\p{Lu}\d][\p{Lu}\d._-]{1,14})\s*\(([^()]+)\)$/u);
      if(!body){
        card.replaceChildren();
        const clock=document.createElement('div');clock.className='schedule-timeline-clock';
        const start=document.createElement('span');start.className='schedule-timeline-start';
        const end=document.createElement('span');end.className='schedule-timeline-end';
        clock.append(start,end);
        body=document.createElement('div');body.className='schedule-timeline-body';
        for(const cls of ['schedule-entry-title','schedule-timeline-subtitle','schedule-entry-meta']){const el=document.createElement('div');el.className=cls;body.append(el);}
        card.append(clock,body);
        card.tabIndex=0;card.setAttribute('role','button');
        card.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();card.click();}});
      }
      const start=String(entry.startTime||'').slice(0,5), end=String(entry.endTime||'').slice(0,5);
      card.querySelector('.schedule-timeline-start').textContent=start;
      card.querySelector('.schedule-timeline-end').textContent=end;
      body.querySelector('.schedule-entry-title').textContent=parts?parts[1]:name;
      const subtitle=body.querySelector('.schedule-timeline-subtitle');subtitle.textContent=parts?parts[2].trim():'';subtitle.hidden=!parts;
      const items=[];
      if(entry.room)items.push(entry.room);
      if(entry.type&&!isSchoolSchedule())items.push(names[entry.type]||entry.type);
      if(entry.parity==='odd')items.push(tr('Săpt. impară','Odd week'));
      if(entry.parity==='even')items.push(tr('Săpt. pară','Even week'));
      const meta=body.querySelector('.schedule-entry-meta');meta.textContent=items.join(' · ');meta.hidden=!items.length;
      card.setAttribute('aria-label',[name,`${start} – ${end}`,...items].join(', '));
      const raw=entry.color||course?.color||'#6c5ce7';
      card.style.setProperty('--schedule-accent',/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(raw)?raw:'#6c5ce7');
    });
    if(dayLabel){
      const day=grid.querySelector('.schedule-day-card');
      dayLabel.dataset.today=day && Number(day.dataset.day)===new Date().getDay()?tr('Astăzi','Today'):'';
    }
  }
  new MutationObserver(updateCards).observe(grid,{childList:true});
  new MutationObserver(()=>{updateFilter();updateCards();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  new MutationObserver(updateFilter).observe(filters,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
  page.classList.add('schedule-view-clean','schedule-view-timeline');
  updateFilter();updateCards();
})();
