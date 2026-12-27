
(() => {
  'use strict';

  const hub = document.getElementById('modal-course-detail');
  const tr = (ro, en) => window.currentLang === 'en' ? en : ro;
  const $ = id => document.getElementById(id);

  const icons = {
    general: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    grades: 'm2 9 10-5 10 5-10 5z M6 11v6q6 5 12 0v-6',
    attendance: 'M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 15l3 3 5-5',
    study: 'm3 7 9-4 9 4-9 4z M3 12l9 4 9-4 M3 17l9 4 9-4',
    settings: 'M4 6h16 M4 12h16 M4 18h16 M8 4v4 M16 10v4 M10 16v4'
  };

  const tabs = [
    ['general', 'General', 'Overview'],
    ['grades', 'Note', 'Grades'],
    ['attendance', 'Prezențe', 'Attendance'],
    ['study', 'Studiu', 'Study'],
    ['settings', 'Configurări', 'Settings']
  ];

  let loadedAttendance = false;

  const course = () =>
    state.courses.find(c => c.id === activeCourseDetailId);

  const svg = k => `
    <svg viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true">
      <path d="${icons[k]}"/>
    </svg>
  `;

  const nav = $('ch-nav');
  const head = hub.querySelector('.ch-head');

  // Course identity

  const identity = document.createElement('div');
  identity.className = 'ch-identity';

  const emblem = document.createElement('div');
  emblem.className = 'ch-emblem ov-course-mark';
  emblem.id = 'ov-course-detail-mark';
  emblem.innerHTML = svg('study');

  const meta = document.createElement('div');
  meta.className = 'ch-meta';

  for (const id of [
    'course-detail-name',
    'course-detail-professor',
    'ch-period-summary'
  ]) {
    meta.append($(id));
  }

  identity.append(emblem, meta);
  head.append(identity);

  const back = head.querySelector('.ch-back span');

  back.removeAttribute('data-i18n');
  back.dataset.chRo = 'Înapoi';
  back.dataset.chEn = 'Back';

  // Card decoration

  function decorate(el, key) {
    const icon = document.createElement('span');

    icon.className = 'ch-item-icon';
    icon.innerHTML = svg(key);

    el.prepend(icon);
  }

  hub.querySelectorAll('.ch-tile').forEach((el, i) => {
    decorate(el, [
      'grades',
      'grades',
      'attendance',
      'study'
    ][i]);
  });

  hub.querySelectorAll('.ch-row').forEach(el => {
    decorate(
      el,
      el.dataset.chGo ||
      (el.dataset.chAction === 'schedule'
        ? 'attendance'
        : 'grades')
    );

    const arrow = document.createElement('span');

    arrow.className = 'ch-chevron';
    arrow.textContent = '›';
    arrow.setAttribute('aria-hidden', 'true');

    el.append(arrow);
  });

  // Next scheduled activity

  const next = document.createElement('div');

  next.className = 'ch-next ch-row';

  decorate(next, 'attendance');

  const nextTitle = document.createElement('strong');

  nextTitle.dataset.chRo = 'Următoarea activitate';
  nextTitle.dataset.chEn = 'Next activity';

  const nextText = document.createElement('small');

  next.append(nextTitle, nextText);

  $('ch-general').append(next);

  // Course Hub 30.3.1 — integrated catalog using the existing grade API.
  const gradesPanel = $('ch-grades');
  const settingsPanel = $('ch-settings');
  const oldCatalogLink = gradesPanel.querySelector('[data-ch-action="grades"]');
  const setupToggle = settingsPanel.querySelector('[data-ch-action="grades"]');
  const gradeSummary = document.createElement('div');
  gradeSummary.className = 'chg-summary';
  const gradeList = document.createElement('div');
  gradeList.className = 'chg-stack';
  const setup = document.createElement('section');
  setup.id = 'ch-grading-setup';
  setup.className = 'chg-stack chg-setup';
  setup.hidden = true;
  setupToggle.setAttribute('aria-controls', setup.id);
  setupToggle.setAttribute('aria-expanded', 'false');
  setupToggle.after(setup);
  const mainSettings = Array.from(settingsPanel.children).filter(el=>el!==setup);
  mainSettings.forEach(el=>el.classList.add('ug-main-settings'));
  const plannerEntry=document.createElement('button');
  plannerEntry.type='button';plannerEntry.className='gp-entry';
  oldCatalogLink.replaceWith(plannerEntry,gradeSummary,gradeList);
  let setupExpanded = false;
  let expandedCategories = new Set();
  let gradeViewVersion = 0;
  const gradeWrites = new Set();

  const escapeGrade = v => String(v ?? '').replace(/[&<>"']/g, ch =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch]);
  const gradeNum = n => Number(n).toLocaleString(tr('ro-RO','en-GB'), {
    maximumFractionDigits: 6
  });
  const gradeAverage = n => n == null ? '—' :
    Number(n).toLocaleString(tr('ro-RO','en-GB'), {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
  const weightTotal = (c, exceptId) => (c.gradingCategories || [])
    .filter(x => x.id !== exceptId && !isBonus(c,x.id))
    .reduce((sum, x) => sum + Number(x.weight || 0), 0);
  const scopeFor = c => ({ id: c.id, user: state.user?.id, token });
  const scopeKey = s => JSON.stringify([s.user, s.token, s.id]);
  const sameAccount = s => Boolean(s.user && s.token &&
    state.user?.id === s.user && token === s.token);
  const hubVisible = () => !hub.classList.contains('hidden') &&
    !$('modal-overlay').classList.contains('hidden');
  const sameView = s => sameAccount(s) && activeCourseDetailId === s.id && hubVisible();
  const isGradeBusy = c => gradeWrites.has(scopeKey(scopeFor(c)));

  function setGradeBusy(c) {
    const busy = isGradeBusy(c);
    for (const root of [gradeSummary, gradeList, setup]) {
      root.querySelectorAll('button, input, select').forEach(el => { el.disabled = busy; });
      root.setAttribute('aria-busy', String(busy));
    }
  }

  const counts = (n, roOne, roMany, enOne, enMany) =>
    n + ' ' + tr(n === 1 ? roOne : roMany, n === 1 ? enOne : enMany);

  function gradeButton(action, text, id = '', extra = '') {
    return `<button type="button" class="chg-btn ${extra}" data-chg-action="${action}"
      ${id ? `data-chg-id="${escapeGrade(id)}"` : ''}>${escapeGrade(text)}</button>`;
  }

  // 30.3.3 — the saved policy is authoritative; a draft never mutates course state.
  let policyDraft = null;
  let policyDirty = false;
  let policyMessage = '';
  function clearPolicyDraft() {
    policyDraft = null;
    policyDirty = false;
    policyMessage = '';
    pendingCategoryAction = null;
  }
  const modes = ['weighted','average','points'];
  function modeLabel(mode) {
    return mode === 'weighted' ? tr('Medie ponderată','Weighted average') : mode === 'average' ? tr('Medie aritmetică','Arithmetic average') : tr('Punctaj acumulat','Accumulated points');
  }
  function policyOf(c) {
    const engine=window.OrbivyxGrading;
    try { return engine.normalizePolicy(c.gradingPolicy??null,c.gradingCategories||[])||engine.defaultPolicy(); }
    catch { return engine?.defaultPolicy() || {mode:'weighted',scaleMax:10,pointsTarget:null,passMark:null,minimums:[],bonus:{categoryIds:[],maxExtra:0}}; }
  }
  const isBonus = (c,id) => policyOf(c).bonus.categoryIds.includes(id);
  function categoryWeightLimit(c,cat) {
    const p = policyOf(c);
    if(p.mode !== 'weighted' || (cat && isBonus(c,cat.id))) return 100;
    return Math.max(0,100-weightTotal(c,cat?.id));
  }
  function makePolicyDraft(c) {
    const p = policyOf(c);
    return {mode:p.mode, scale:String(p.scaleMax), target:String(p.pointsTarget ?? ''), pass:String(p.passMark ?? ''),
      cap:String(p.bonus.maxExtra || ''), rows:(c.gradingCategories || []).map(cat=>({id:cat.id, weight:String(cat.weight ?? 0),
        bonus:p.bonus.categoryIds.includes(cat.id), minimum:String(p.minimums.find(m=>m.categoryId===cat.id)?.minPercent ?? '')}))};
  }
  const escaped = escapeGrade;
  function inputNumber(name,value,min,max, extra='') {
    return `<input name="${name}" type="number" inputmode="decimal" step="any" min="${min}" max="${max}" value="${escaped(value)}" ${extra}>`;
  }
  // 30.3.4: simple editor; advanced rules stay collapsed unless requested.
  let advancedOpen = false;
  let pendingCategoryAction = null;
  let categoryEditorOpen = false;
  let editorIntent = 0;
  function gradingMethodShort(k) {
    return k==='weighted'?tr('Ponderi','Weights'):k==='average'?tr('Medie','Average'):tr('Puncte','Points');
  }
  function gradingMethodExample(k) {
    return k==='weighted'?tr('Laborator 40% + examen 60%.','Lab 40% + exam 60%.'):
      k==='average'?tr('Notele 8 și 10 → media 9.','Grades 8 and 10 → average 9.'):
      tr('20 + 30 = 50 de puncte.','20 + 30 = 50 points.');
  }
  function renderPolicyForm(c) {
    if(!policyDraft) policyDraft = makePolicyDraft(c);
    const d = policyDraft, categories = c.gradingCategories || [];
    const categoryName = row => categories.find(x=>x.id===row.id)?.name || '';
    const nGrades = id => (c.grades||[]).filter(g=>g.categoryId===id).length;
    return `<form class="chg-form ug-form ug-simple" data-ug-form data-chg-version="${gradeViewVersion}" novalidate>
      <section class="ug-block">
        <h4>${tr('Cum se calculează nota?', 'How is the grade calculated?')}</h4>
        <div class="ug-methods" role="group" aria-label="${tr('Metodă de calcul','Calculation method')}">
          ${modes.map(k=>`<label class="ug-method" title="${modeLabel(k)}"><input type="radio" name="mode" value="${k}" ${d.mode===k?'checked':''}><span>${gradingMethodShort(k)}</span></label>`).join('')}
        </div>
        <small class="ug-example" data-ug-example>${gradingMethodExample(d.mode)}</small>
        <div class="ug-scale-fields">
          <label>${tr('Nota maximă','Final maximum')}${inputNumber('scale',d.scale,1,1000000,'required')}</label>
          <label data-ug-points>${tr('Total puncte posibile','Total possible points')}${inputNumber('target',d.target,0.000001,1000000,'placeholder="100"')}</label>
        </div>
      </section>
      <section class="ug-block">
        <div class="ug-heading"><h4>${tr('Categorii de note','Grade categories')}</h4>${gradeButton('add-category',tr('+ Adaugă','+ Add'),'','ug-small-action')}</div>
        ${d.rows.length?`<div class="ug-categories">${d.rows.map((row,i)=>`<div class="ug-category" data-ug-row="${i}">
          <div class="ug-cat-name"><strong>${escaped(categoryName(row))}</strong><small>${counts(nGrades(row.id),'notă','note','grade','grades')}</small></div>
          <label class="ug-weight-input" data-ug-weight-field><span class="ug-sr-only">${tr('Pondere','Weight')} · ${escaped(categoryName(row))}</span>${inputNumber('weight'+i,row.weight,0,100)}<span aria-hidden="true">%</span></label>
          <span class="ug-bonus-label" data-ug-bonus-label hidden>${tr('Bonus','Bonus')}</span>
          ${gradeButton('edit-category',tr('Editează','Edit'),row.id,'ug-small-action')}
        </div>`).join('')}</div>`:`<div class="ug-empty-cats"><span>${tr('Ex. examen, laborator, proiect.','e.g. exam, lab, project.')}</span></div>`}
        <div class="ug-weight-meter" data-ug-weight-box>
          <div class="ug-meter-head"><span data-ug-weight-hint>${tr('Pondere totală','Total weight')}</span><strong data-ug-weight></strong></div>
          <div class="chg-progress" role="progressbar" aria-label="${tr('Pondere totală','Total weight')}" aria-valuemin="0" aria-valuemax="100" data-ug-meter><span></span></div>
        </div>
      </section>
      <details class="ug-advanced" data-ug-advanced ${advancedOpen?'open':''}>
        <summary><span>${tr('Praguri și bonusuri','Thresholds and bonuses')}</span><small data-ug-advanced-status></small><span class="ug-chevron" aria-hidden="true">⌄</span></summary>
        <div class="ug-advanced-body">
          <label>${tr('Nota minimă de promovare','Minimum passing grade')}${inputNumber('pass',d.pass,0,1000000,`placeholder="${tr('Fără prag','No threshold')}"`)}</label>
          ${d.rows.map((row,i)=>`<div class="ug-advanced-row" data-ug-advanced-row="${i}"><strong>${escaped(categoryName(row))}</strong>
            <label data-ug-min-field>${tr('Minim (%)','Minimum (%)')}${inputNumber('min'+i,row.minimum,0,100,'placeholder="—"')}</label>
            <label class="ug-check"><input type="checkbox" name="bonus${i}" ${row.bonus?'checked':''}> ${tr('Bonus','Bonus')}</label>
          </div>`).join('')}
          <label data-ug-cap>${tr('Bonus maxim la nota finală','Maximum bonus to final grade')}${inputNumber('cap',d.cap,0.000001,1000000,'placeholder="1"')}</label>
          <div class="ug-rule-preview" data-ug-rule-preview hidden></div>
          ${c.gradingPolicy?gradeButton('reset-policy',tr('Revino la sistemul implicit','Restore default'),'','ug-reset chg-link'):''}
        </div>
      </details>
      <div class="ug-footer">
        <p class="chg-error" data-ug-error role="alert" hidden></p>
        <div class="ug-footer-main">
          <div class="ug-live" aria-live="polite">
            <small data-ug-preview-caption>${tr('Estimare cu regulile alese','Estimated grade with these rules')}</small>
            <strong data-ug-preview>—</strong>
          </div>
          <button type="submit" class="chg-btn chg-primary ug-save" data-ug-save>${tr('Salvează','Save')}</button>
        </div>
        <div class="ug-footer-extra" data-ug-dirty hidden><span>${tr('Modificări nesalvate','Unsaved changes')}</span>${gradeButton('discard-policy',tr('Anulează','Discard'),'','chg-link')}</div>
      </div>
    </form>`;
  }

  function pullPolicyDraft(form) {
    const d=policyDraft;
    if(!d)return;
    const e=form.elements;
    Object.assign(d,{mode:e.mode.value,scale:e.scale.value,pass:e.pass.value,target:e.target.value,cap:e.cap.value});
    d.rows.forEach((row,i)=>{
      row.weight=e['weight'+i].value; row.bonus=e['bonus'+i].checked;
      row.minimum=row.bonus?'':e['min'+i].value;
      if(row.bonus)e['min'+i].value='';
    });
  }
  function showPolicyStatus(form) {
    const d=policyDraft;if(!d||!form)return;
    const c=course();
    form.querySelector('[data-ug-example]').textContent=gradingMethodExample(d.mode);
    form.querySelector('[data-ug-points]').hidden=d.mode!=='points';
    form.querySelector('[data-ug-cap]').hidden=!d.rows.some(r=>r.bonus);
    const total=d.rows.filter(r=>!r.bonus).reduce((n,r)=>n+Number(r.weight||0),0);
    const totalBadge=form.querySelector('[data-ug-weight]');
    const meter=form.querySelector('[data-ug-meter]');
    form.querySelector('[data-ug-weight-box]').hidden=d.mode!=='weighted'||!d.rows.length;
    totalBadge.textContent=gradeNum(total)+' / 100%';
    totalBadge.classList.toggle('chg-ok',Math.abs(total-100)<1e-8);
    totalBadge.classList.toggle('ug-over',total>100+1e-8);
    meter.setAttribute('aria-valuenow',String(Math.max(0,Math.min(100,total))));
    meter.querySelector('span').style.width=Math.max(0,Math.min(100,total))+'%';
    meter.classList.toggle('ug-meter-over',total>100+1e-8);
    form.querySelector('[data-ug-weight-hint]').textContent=total>100+1e-8
      ?tr('Depășești 100%','Over 100%')
      :Math.abs(total-100)<1e-8?tr('Ponderi complete','Weights complete'):tr('Mai ai','Remaining')+' '+gradeNum(Math.max(0,100-total))+'%';
    d.rows.forEach((row,i)=>{
      const el=form.querySelector(`[data-ug-row="${i}"]`);
      el.querySelector('[data-ug-weight-field]').hidden=d.mode!=='weighted'||row.bonus;
      el.querySelector('[data-ug-bonus-label]').hidden=!row.bonus;
      const adv=form.querySelector(`[data-ug-advanced-row="${i}"]`);
      adv.querySelector('[data-ug-min-field]').hidden=row.bonus;
    });
    const extraCount=(d.pass.trim()!==''?1:0)+d.rows.filter(r=>r.bonus||r.minimum.trim()!=='').length;
    form.querySelector('[data-ug-advanced-status]').textContent=extraCount
      ?counts(extraCount,'regulă','reguli','rule','rules'):tr('Opțional','Optional');
    const error=form.querySelector('[data-ug-error]');error.hidden=!policyMessage;error.textContent=policyMessage;
    form.querySelector('[data-ug-dirty]').hidden=!policyDirty;
    // Local preview uses exactly the same engine as the existing backend.
    let r=null;
    try{if(c)r=policyCandidateUI(c).result;}catch{}
    const preview=form.querySelector('[data-ug-preview]');
    preview.textContent=r?.score==null?'—':gradeAverage(r.score)+' / '+gradeNum(r.scaleMax);
    const caption=form.querySelector('[data-ug-preview-caption]');
    caption.textContent=!r?tr('Verifică valorile','Check values'):r.score==null?tr('Fără note încă','No grades yet'):tr('Nota estimată','Estimated grade');
    const rulesPreview=form.querySelector('[data-ug-rule-preview]');
    const detailed=r?renderRequirements(r):'';
    const applied=r?.policy.bonus.categoryIds.length&&r.score!=null?'<small>'+tr('Bonus aplicat','Bonus applied')+': +'+gradeNum(r.bonusApplied)+'</small>':'';
    rulesPreview.innerHTML=detailed+applied;
    rulesPreview.hidden=!(detailed||applied);
    const save=form.querySelector('[data-ug-save]');
    save.textContent=pendingCategoryAction?tr('Salvează și continuă','Save and continue'):tr('Salvează','Save');
    save.disabled=Boolean(c&&isGradeBusy(c))||!policyDirty;
  }

  function policyCandidateUI(c) {
    const d=policyDraft;
    const number=(v,code,optional=false)=>{
      if(!String(v).trim()){if(optional)return null;throw Object.assign(new Error('Missing number'),{code});}
      const n=Number(v);if(!Number.isFinite(n))throw Object.assign(new Error('Invalid number'),{code});return n;
    };
    const bonus=d.rows.filter(r=>r.bonus).map(r=>r.id);
    const policy={version:1,mode:d.mode,scaleMax:number(d.scale,'invalid_grading_policy'),pointsTarget:d.mode==='points'?number(d.target,'invalid_points_target'):null,
      passMark:number(d.pass,'invalid_pass_mark',true),minimums:d.rows.filter(r=>!r.bonus&&r.minimum.trim()!=='').map(r=>({categoryId:r.id,minPercent:number(r.minimum,'invalid_minimums')})),
      bonus:{categoryIds:bonus,maxExtra:bonus.length?number(d.cap,'invalid_bonus'):0}};
    const body={policy};
    if(d.mode==='weighted') body.categoryWeights=d.rows.map(r=>({categoryId:r.id,weight:number(r.weight,'invalid_weight')}));
    const categories=(c.gradingCategories||[]).map(cat=>({...cat,weight:body.categoryWeights?.find(r=>r.categoryId===cat.id)?.weight??cat.weight}));
    const engine=window.OrbivyxGrading;
    const normalized=engine.normalizePolicy(policy,categories);
    engine.checkCategoryWeights(categories,normalized);
    const r=engine.calculate({...c,gradingCategories:categories,gradingPolicy:normalized});
    if(r.warnings.includes('recorded_max_exceeds_target'))throw Object.assign(new Error('Point target'),{code:'points_target_exceeded'});
    return {body,result:r};
  }
  function policyBody(c) {return policyCandidateUI(c).body;}
  function gradingError(error) {
    const code=error?.data?.code||error?.code;
    const pair={
      invalid_grading_policy:['Nota maximă trebuie să fie între 1 și 1.000.000.','The final maximum must be between 1 and 1,000,000.'],
      invalid_points_target:['Introdu totalul de puncte posibile.','Enter the total possible points.'],
      points_target_exceeded:['Maximul evaluărilor înregistrate depășește totalul planificat.','Recorded assessment maxima exceed the planned total.'],
      invalid_pass_mark:['Pragul trebuie să fie între 0 și nota maximă finală.','Pass mark must be between zero and the final maximum.'],
      invalid_minimums:['Pragurile categoriilor trebuie să fie între 0 și 100%.','Category thresholds must be from 0 to 100%.'],
      invalid_bonus:['Alege un bonus maxim pozitiv, cel mult egal cu nota maximă finală.','Choose a positive bonus cap no larger than the final maximum.'],
      invalid_weight:['Fiecare categorie obișnuită trebuie să aibă o pondere mai mare de 0%.','Each regular category must have a weight above 0%.'],
      weight_exceeds_total:['Ponderile normale nu pot depăși 100% în total.','Regular weights cannot exceed 100% in total.'],
      category_in_policy:['Elimină întâi pragul sau bonusul categoriei din regulile salvate.','Remove the category threshold or bonus from saved rules first.'],
      offline_grades_pending:['Sincronizează notele înainte să modifici regulile.','Sync pending grades before changing the rules.'],
      grade_out_of_range:['Nota trebuie să fie între zero și maximul posibil.','Grade must be between zero and its maximum.']
    }[code];
    return pair?tr(...pair):tr('Operațiunea nu a reușit. Verifică datele și conexiunea.','Operation failed. Check the values and connection.');
  }
  function renderWarnings(r) {
    const labels={weight_total_not_100:tr('Ponderile normale nu totalizează 100%.','Regular weights do not total 100%.'),invalid_weights:tr('Ponderi nevalide. Verifică regulile.','Invalid weights. Check the rules.'),invalid_legacy_grades:tr('Unele note vechi sunt nevalide și au fost excluse.','Some invalid legacy grades were excluded.'),recorded_max_exceeds_target:tr('Maximele înregistrate depășesc totalul planificat.','Recorded maxima exceed the planned total.')};
    return (r.warnings||[]).map(k=>`<p class="ug-warning">${escaped(labels[k]||tr('Verifică regulile de evaluare.','Check assessment rules.'))}</p>`).join('');
  }
  function renderRequirements(r) {
    const list=[];
    if(r.globalThreshold)list.push({label:tr('Prag general','Overall threshold'),detail:gradeNum(r.globalThreshold.minimum)+' / '+gradeNum(r.scaleMax),status:r.globalThreshold.status});
    for(const m of r.requirements||[])list.push({label:r.categories.find(c=>c.id===m.categoryId)?.name||'',detail:gradeNum(m.minPercent)+'%'+(m.actualPercent===null?'':` · ${tr('acum','now')} ${gradeNum(m.actualPercent)}%`),status:m.status});
    return list.length?`<div class="ug-requirements"><small>${tr('Condiții de promovare provizorii','Provisional passing requirements')}</small>${list.map(m=>`<div class="ug-requirement"><span>${escaped(m.label)}<small>${escaped(m.detail)}</small></span><span class="ug-status ${m.status==='met_so_far'?'chg-ok':m.status==='below_so_far'?'ug-over':''}">${m.status==='met_so_far'?tr('Atins momentan','Met so far'):m.status==='below_so_far'?tr('Sub prag','Below threshold'):tr('În așteptare','Pending')}</span></div>`).join('')}</div>`:'';
  }
  function policyAction(c,form,kind) {
    if(!policyDraft||!form)return;
    if(kind==='discard') {clearPolicyDraft();renderGradeSetup(c);return;}
    if(kind==='reset') {
      if(!confirm(tr('Revii la media ponderată implicită (/10)? Notele rămân intacte. Ponderile trebuie să fie compatibile.','Restore the default weighted average (/10)? Grades are kept. Weights must be compatible.')))return;
      void writeGrade(c,'PUT','/grading-policy',{policy:null},form);return;
    }
    pullPolicyDraft(form);
    let body;
    try{body=policyBody(c);}catch(error){policyMessage=gradingError(error);showPolicyStatus(form);return;}
    if(kind==='save') {
      if(!policyDirty)return;
      const followup=pendingCategoryAction,s=scopeFor(c),version=gradeViewVersion,intent=editorIntent;
      void (async()=>{
        const ok=await writeGrade(c,'PUT','/grading-policy',body,form);
        if(ok&&followup&&sameView(s)&&setupExpanded&&!settingsPanel.hidden&&editorIntent===intent&&gradeViewVersion===version+1){
          const current=course();
          if(current)performCategoryAction(current,followup);
        }
      })();
      return;
    }
  }
  function draftKey(d) {
    return JSON.stringify({mode:d.mode,scale:d.scale,target:d.mode==='points'?d.target:'',pass:d.pass,
      cap:d.rows.some(r=>r.bonus)?d.cap:'',rows:d.rows.map(r=>({id:r.id,weight:d.mode==='weighted'?r.weight:'',
        minimum:r.bonus?'':r.minimum,bonus:r.bonus}))});
  }
  setup.addEventListener('input',e=>{
    const form=e.target.closest('[data-ug-form]'),c=course();
    if(!form||!policyDraft||!c||isGradeBusy(c))return;
    pullPolicyDraft(form);policyDirty=draftKey(policyDraft)!==draftKey(makePolicyDraft(c));
    if(!policyDirty)pendingCategoryAction=null;
    policyMessage='';showPolicyStatus(form);
  });

  setup.addEventListener('toggle',e=>{
    if(e.target.matches?.('[data-ug-advanced]')&&e.target.isConnected)advancedOpen=e.target.open;
  },true);

  // 30.5.1 — open the dedicated Notes workspace with this course selected.
  function renderPlannerShortcut() {
    plannerEntry.innerHTML=`<span class="gp-entry-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19h18M5 15l5-5 4 3 6-7M15 6h5v5"/></svg></span><span><strong>${tr('Planificator de note','Grade planner')}</strong><small>${tr('Planifică evaluările și nota finală','Plan assessments and your final grade')}</small></span><span class="ch-chevron" aria-hidden="true">›</span>`;
  }
  plannerEntry.addEventListener('click',()=>{
    const c=course();
    if(c&&sameAccount(scopeFor(c))&&hubVisible())window.OrbivyxGradePlannerUI?.open(c.id);
  });

  function renderGradebook(c) {
    const categories = c.gradingCategories || [];
    const allGrades = c.grades || [];
    const r = computeGradingResult(c);
    if (!r) {
      gradeSummary.innerHTML = `<p class="chg-error">${tr('Configurația nu poate fi calculată. Verifică regulile.','Unable to calculate. Check the rules.')}</p>`;
    } else {
      const p=r.policy;
      const progress=p.mode==='weighted' ? r.assessedWeight : p.mode==='points' ? r.recordedMaxPoints/p.pointsTarget*100 : null;
      const meta=p.mode==='weighted' ? `${gradeNum(r.assessedWeight??0)}% ${tr('pondere evaluată','weight assessed')} · ${gradeNum(r.configuredWeight??0)}% ${tr('configurat','configured')}` : p.mode==='points' ? `${gradeNum(r.earnedPoints)} / ${gradeNum(p.pointsTarget)} ${tr('puncte obținute','points earned')} · ${gradeNum(r.recordedMaxPoints)} ${tr('maxim înregistrat','recorded maximum')}` : tr('Toate notele contează egal.','All grades count equally.');
      gradeSummary.innerHTML = `<div class="chg-summary-top"><div><small>${tr('Rezultat curent','Current result')} · ${modeLabel(p.mode)}</small><div class="chg-score">${gradeAverage(r.score)}<span>/ ${gradeNum(r.scaleMax)}</span></div></div><span class="chg-count">${counts(allGrades.length,'notă','note','grade','grades')}</span></div>
        ${progress===null?'':`<div class="chg-progress" role="progressbar" aria-label="${tr('Evaluări înregistrate','Recorded assessments')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.max(0,Math.min(100,progress))}"><span style="width:${Math.max(0,Math.min(100,progress))}%"></span></div>`}
        <p class="chg-hint">${meta}</p>
        ${p.bonus.categoryIds.length?`<div class="ug-requirement"><span>${tr('Rezultat de bază','Base score')} · ${gradeAverage(r.baseScore)}</span><strong>+${gradeNum(r.bonusApplied)} ${tr('bonus aplicat','bonus applied')}</strong></div>`:''}
        ${renderRequirements(r)}${renderWarnings(r)}
        <p class="chg-hint">${tr('Rezultat provizoriu, pe baza notelor introduse.','Provisional result from recorded grades.')}</p>`;
    }

    if (!categories.length) {
      gradeList.innerHTML = `<div class="chg-empty">
        <strong>${tr('Adaugă prima categorie', 'Add your first category')}</strong>
        <p>${tr('Examen, laborator, seminar sau proiect.',
                   'Exam, lab, seminar or project.')}</p>
        ${gradeButton('setup', tr('Configurează evaluările', 'Set up assessments'), '', 'chg-primary')}
      </div>`;
    } else {
      gradeList.innerHTML = `
        <div class="chg-section-head">
          <h4>${tr('Evaluările tale', 'Your assessments')}</h4>
          ${gradeButton('setup', tr('Configurări', 'Settings'), '', 'chg-link')}
        </div>
        ${categories.map(cat => {
          const grades = allGrades.filter(g => g.categoryId === cat.id);
          const row = r?.categories.find(x=>x.id===cat.id);
          const p=r?.policy||policyOf(c);
          const catAvg = row?.percent == null ? null : row.percent/100*p.scaleMax;
          const catMeta = row?.bonus ? tr('Bonus','Bonus') : p.mode==='weighted' ? gradeNum(cat.weight)+'%' : p.mode==='points' ? tr('Punctaj','Points') : tr('Medie','Average');
          const catScore = row?.bonus ? '+'+gradeNum(row.earnedPoints) : p.mode==='points' ? (row?.gradeCount?gradeNum(row.earnedPoints)+' / '+gradeNum(row.recordedMaxPoints):'—') : gradeAverage(catAvg)+' <small>/ '+gradeNum(p.scaleMax)+'</small>';
          return `<details class="chg-card" data-chg-category="${escapeGrade(cat.id)}"
            ${expandedCategories.has(cat.id) ? 'open' : ''}>
            <summary>
              <span class="chg-cat-main"><strong>${escapeGrade(cat.name)}</strong>
                <small>${catMeta} · ${counts(grades.length,'notă','note','grade','grades')}</small></span>
              <span class="chg-cat-average">${catScore}</span>
              <span class="chg-arrow" aria-hidden="true">⌄</span>
            </summary>
            <div class="chg-card-body">
              ${grades.length ? grades.map(g => `<div class="chg-grade-row">
                <span>${escapeGrade(g.label || tr('Notă', 'Grade'))}</span>
                <strong>${gradeNum(g.value)} <small>/ ${gradeNum(g.maxValue || 10)}</small></strong>
                <button type="button" class="offline-grade-edit" data-chg-action="edit-grade" data-chg-id="${escapeGrade(g.id)}" aria-label="${tr('Editează nota','Edit grade')}" title="${tr('Editează nota','Edit grade')}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 5 5 5M4 20l5-1 12-12-5-5L4 14z"/></svg></button>
                <button type="button" class="chg-remove" data-chg-action="remove-grade"
                  data-chg-id="${escapeGrade(g.id)}"
                  aria-label="${tr('Șterge nota', 'Delete grade')}" title="${tr('Șterge nota', 'Delete grade')}">×</button>
              </div>`).join('') : `<p class="chg-hint">${tr('Nicio notă înregistrată.', 'No grades recorded.')}</p>`}
              ${gradeButton('add-grade', tr('+ Adaugă o notă', '+ Add a grade'), cat.id, 'chg-add')}
              <div class="chg-form-slot"></div>
            </div>
          </details>`;
        }).join('')}`;
      gradeList.querySelectorAll('details').forEach(d => {
        d.addEventListener('toggle', () => {
          if (!d.isConnected) return;
          if (d.open) expandedCategories.add(d.dataset.chgCategory);
          else expandedCategories.delete(d.dataset.chgCategory);
        });
      });
    }
    setGradeBusy(c);
    renderPlannerShortcut();
  }

  function renderGradeSetup(c) {
    setupToggle.setAttribute('aria-expanded', String(setupExpanded));
    setup.hidden = !setupExpanded;
    settingsPanel.classList.toggle('ug-editor-open',setupExpanded);
    categoryEditorOpen=false;
    const p=policyOf(c);
    const setupLabel=setupToggle.querySelector('small');
    if(setupLabel) setupLabel.textContent=modeLabel(p.mode)+' · / '+gradeNum(p.scaleMax);
    if (!setupExpanded) {
      setup.replaceChildren();
      return;
    }
    setup.innerHTML = `<div class="ug-page-header">
      ${gradeButton('back-setup',tr('‹ Configurări','‹ Settings'),'','ug-back chg-link')}
      <h3 tabindex="-1">${tr('Sistem de evaluare','Grading system')}</h3>
    </div>${renderPolicyForm(c)}<div class="chg-form-slot"></div>`;
    setGradeBusy(c);
    showPolicyStatus(setup.querySelector('[data-ug-form]'));
  }
  function openSettingsHome(c) {
    if(categoryEditorOpen) {
      categoryEditorOpen=false;
      renderGradeSetup(c);
      $('ch-scroll').scrollTop=0;
      setup.querySelector('[data-chg-action="back-setup"]')?.focus({preventScroll:true});
      return;
    }
    if(policyDirty&&!confirm(tr('Renunți la modificările nesalvate?','Discard unsaved changes?')))return;
    editorIntent++;clearPolicyDraft();advancedOpen=false;setupExpanded=false;
    renderGradeSetup(c);
    $('ch-scroll').scrollTop=0;
    setupToggle.focus({preventScroll:true});
  }
  function performCategoryAction(c,action) {
    const cat=(c.gradingCategories||[]).find(x=>x.id===action.id);
    if(action.kind==='add-category'){
      if(policyOf(c).mode==='weighted'&&categoryWeightLimit(c)<=1e-8){
        policyMessage=tr('Ponderile sunt la 100%. Redu o pondere și salvează pentru a adăuga o categorie.','Weights total 100%. Reduce a weight and save to add a category.');
        showPolicyStatus(setup.querySelector('[data-ug-form]'));
        return;
      }
      openGradeForm(c,setup,'new');
    }else if(action.kind==='edit-category'&&cat)openGradeForm(c,setup,'edit',cat);
  }
  function requestCategoryAction(c,action) {
    if(policyDirty){
      pendingCategoryAction=action;
      policyMessage=tr('Salvează mai întâi regulile de evaluare.','Save the grading rules first.');
      const f=setup.querySelector('[data-ug-form]');
      showPolicyStatus(f);
      f?.querySelector('[data-ug-save]')?.focus({preventScroll:true});
      return;
    }
    performCategoryAction(c,action);
  }

  function renderActiveGrades(c) {
    if (!$('ch-grades').hidden) renderGradebook(c);
    if (!$('ch-settings').hidden) renderGradeSetup(c);
  }

  function openGradeForm(c, button, kind, category, grade=null) {
    const root = kind === 'grade' ? button.closest('details') : setup;
    const slot = root?.querySelector('.chg-form-slot');
    if (!slot) return;
    hub.querySelectorAll('.chg-form-slot').forEach(x => x.replaceChildren());
    const isGrade = kind === 'grade';
    if(!isGrade){
      categoryEditorOpen=true;
      setup.querySelector('[data-ug-form]').hidden=true;
      setup.querySelector('.ug-page-header h3').textContent=kind==='edit'?tr('Editează categoria','Edit category'):tr('Categorie nouă','New category');
      setup.querySelector('[data-chg-action="back-setup"]').textContent=tr('‹ Sistem de evaluare','‹ Grading system');
    }
    const maxWeight = categoryWeightLimit(c,category);
    const p=policyOf(c);
    const minWeight=p.mode==='weighted'&&!isBonus(c,category?.id)?0.000001:0;
    const maxDefault=isGrade&&isBonus(c,category?.id)?p.bonus.maxExtra:p.mode==='points'?'':p.scaleMax;
    const form = document.createElement('form');
    form.className = 'chg-form';
    form.dataset.chgForm = kind;
    form.dataset.chgVersion = String(gradeViewVersion);
    if (category) form.dataset.chgId = category.id;
    if(grade){form.dataset.gradeId=grade.id;form.gradeBaseline=structuredClone(grade);}
    form.innerHTML = `
      ${isGrade?`<strong>${grade?tr('Editează nota','Edit grade'):tr('Adaugă o notă','Add a grade')}</strong>`:''}
      <label>${isGrade ? tr('Denumire (opțional)', 'Label (optional)') : tr('Denumire', 'Name')}
        <input name="name" type="text" ${isGrade ? '' : 'required'} maxlength="120"
          value="${escapeGrade(isGrade ? grade?.label||'' : category?.name || '')}"
          placeholder="${isGrade ? tr('Ex. Test 1', 'e.g. Test 1') : tr('Ex. Laborator', 'e.g. Lab')}">
      </label>
      ${isGrade ? `<div class="chg-field-grid">
        <label>${tr('Nota / punctele', 'Grade / points')}
          <input type="number" name="value" min="0" step="any" inputmode="decimal" value="${escapeGrade(grade?.value??'')}" required></label>
        <label>${tr('Maxim posibil', 'Maximum possible')}
          <input type="number" name="maxValue" min="0.000001" step="any" inputmode="decimal" value="${escapeGrade(grade?.maxValue??maxDefault)}" required></label>
      </div>${isBonus(c,category?.id)?`<p class="chg-hint">${tr('Introdu bonusul direct în unitățile notei finale.','Enter the bonus directly in final-grade units.')}</p>`:''}` : `<label ${p.mode!=='weighted'||kind==='edit'?'hidden':''}>${tr('Pondere (%)', 'Weight (%)')}
        <input type="number" name="weight" min="${minWeight}" max="${maxWeight}"
          step="any" inputmode="decimal" required value="${escapeGrade(category?.weight ?? (minWeight===0?0:''))}">
        <small>${tr('Maxim disponibil', 'Maximum available')}: ${gradeNum(maxWeight)}%</small>
      </label>`}
      <p class="chg-error" role="alert" hidden></p>
      <div class="chg-form-actions">
        ${gradeButton('cancel', tr('Anulează', 'Cancel'))}
        <button type="submit" class="chg-btn chg-primary">${kind==='new'?tr('Adaugă','Add'):tr('Salvează', 'Save')}</button>
      </div>${kind==='edit'?`<button type="button" class="chg-btn ug-delete" data-chg-action="remove-category" data-chg-id="${escapeGrade(category.id)}">${tr('Șterge categoria','Delete category')}</button>`:''}`;
    slot.append(form);
    if(!isGrade)$('ch-scroll').scrollTop=0;
    form.querySelector('input').focus({preventScroll:true});
    if(isGrade)form.scrollIntoView({block:'nearest'});
  }

  async function writeGrade(c, method, suffix, body, form) {
    const s = scopeFor(c);
    const key = scopeKey(s);
    if (!sameView(s) || gradeWrites.has(key)) return false;
    gradeWrites.add(key);
    setGradeBusy(c);
    let ok = false;
    try {
      const isCatalog=/^\/grades(?:\/|$)/.test(suffix);
      const response=isCatalog?await persistCourseGrade(s.id,method,suffix.startsWith('/grades/')?decodeURIComponent(suffix.slice(8)):null,body,form?.gradeBaseline)
        :await api(method, '/courses/' + encodeURIComponent(s.id) + suffix, body);
      if(!sameAccount(s))return false;
      const updated = suffix==='/grading-policy' ? response?.course : response;
      if (!updated || updated.id !== s.id || !Array.isArray(updated.grades) ||
          !Array.isArray(updated.gradingCategories)) throw new Error('Invalid grade response');
      if (!sameAccount(s)) return false;
      const latest = state.courses.find(x => x.id === s.id);
      if (!latest) return false;
      // Do not overwrite unrelated course state that may have changed.
      updateCourseInState({...latest, grades: updated.grades, gradingCategories: updated.gradingCategories, gradingPolicy:updated.gradingPolicy??null});
      if(sameView(s)) {
        if(suffix==='/grading-policy'||suffix.startsWith('/grading-categories')) clearPolicyDraft();
      }
      ok = true;
    } catch (error) {
      if (sameView(s)) {
        const message = gradingError(error);
        if(suffix==='/grading-policy') {
          policyMessage=message;
          showPolicyStatus(setup.querySelector('[data-ug-form]'));
        }
        const errorBox = form?.isConnected && form.querySelector('.chg-error');
        if (errorBox) { errorBox.textContent = message; errorBox.hidden = false; }
        else if(suffix!=='/grading-policy') showToast(message);
      }
    } finally {
      gradeWrites.delete(key);
      if (sameView(s)) {
        const current = course();
        if (current) {
          if (ok) {
            gradeViewVersion++;
            const restoreFocus = form?.isConnected && form.contains(document.activeElement);
            refresh();
            if (restoreFocus) {
              const categoryId = form.dataset.chgId;
              const target = form.dataset.chgForm === 'grade'
                ? [...gradeList.querySelectorAll('details')].find(x => x.dataset.chgCategory === categoryId)?.querySelector('[data-chg-action="add-grade"]')
                : (setupExpanded?setup.querySelector('[data-ug-save]:not(:disabled)')||setup.querySelector('[data-chg-action="back-setup"]'):setupToggle);
              target?.focus({preventScroll:true});
            }
            showToast(window.OrbivyxOfflineEdit?.offline()?tr('Salvat local.','Saved locally.'):tr('Modificare salvată.', 'Changes saved.'));
          } else {setGradeBusy(current);showPolicyStatus(setup.querySelector('[data-ug-form]'));}
        }
      }
      // Also refresh the global view if the user left the Hub during the request.
      if (ok && sameAccount(s) && activeGradesCourseId === s.id && $('tab-grades')?.classList.contains('active')) renderGradesBody();
      if (ok && sameAccount(s) && $('tab-summary')?.classList.contains('active')) void renderSummaryTab(true);
    }
    return ok;
  }

  function goToGradeSetup() {
    setupExpanded = true;
    select('settings');
    $('ch-scroll').scrollTop=0;
    setup.querySelector('.ug-page-header h3')?.focus({preventScroll:true});
  }

  function onGradeClick(e) {
    const button = e.target.closest('[data-chg-action]');
    if (!button || button.disabled) return;
    const c = course();
    if (!c || !state.user || !hubVisible() || isGradeBusy(c)) return;
    const action = button.dataset.chgAction;
    const id = button.dataset.chgId;
    const cat = (c.gradingCategories || []).find(x => x.id === id);
    if (action === 'setup') return goToGradeSetup();
    if(['discard-policy','reset-policy'].includes(action)) return policyAction(c,button.closest('[data-ug-form]'),action.split('-')[0]);
    if(action==='back-setup')return openSettingsHome(c);
    if(action==='add-category'||action==='edit-category')return requestCategoryAction(c,{kind:action,id});

    if (action === 'cancel') {
      const form = button.closest('form');
      const parent = form?.closest('details');
      if(form?.dataset.chgForm==='new'||form?.dataset.chgForm==='edit'){
        categoryEditorOpen=false;renderGradeSetup(c);
        setup.querySelector('[data-chg-action="add-category"]')?.focus({preventScroll:true});
        return;
      }
      form?.remove();
      if(parent){const categoryId=parent.dataset.chgCategory;renderGradebook(c);const fresh=[...gradeList.querySelectorAll("details")].find(x=>x.dataset.chgCategory===categoryId);fresh?.querySelector('[data-chg-action="add-grade"]')?.focus({preventScroll:true});return;}
      (parent?.querySelector('[data-chg-action="add-grade"]') ||
        setupToggle).focus({preventScroll:true});
      return;
    }
    if (action === 'add-grade' && cat) return openGradeForm(c, button, 'grade', cat);
    if (action === 'edit-grade') {
      const g=c.grades.find(x=>x.id===id),category=g&&c.gradingCategories.find(x=>x.id===g.categoryId);
      if(g&&category)return openGradeForm(c,button,'grade',category,g);
    }
    if (action === 'remove-grade' && (c.grades || []).some(g => g.id === id)) {
      if (confirm(tr('Ștergi această notă?', 'Delete this grade?')))
        void writeGrade(c, 'DELETE', '/grades/' + encodeURIComponent(id));
    }
    if (action === 'remove-category' && cat) {
      const n = (c.grades || []).filter(g => g.categoryId === id).length;
      const msg = n
        ? tr('Ștergi categoria și toate notele ei (' + n + ')? Acțiunea nu poate fi anulată.',
             'Delete the category and all its grades (' + n + ')? This cannot be undone.')
        : tr('Ștergi această categorie?', 'Delete this category?');
      if (confirm(msg)) void writeGrade(c, 'DELETE', '/grading-categories/' + encodeURIComponent(id),undefined,button.closest('form'));
    }
  }

  function onGradeSubmit(e) {
    const form = e.target.closest('.chg-form');
    if (!form) return;
    e.preventDefault();
    const c = course();
    if (!c || !state.user || !hubVisible() || !form.isConnected || isGradeBusy(c) ||
        form.dataset.chgVersion !== String(gradeViewVersion)) return;
    if(form.matches('[data-ug-form]')) return policyAction(c,form,'save');
    const kind = form.dataset.chgForm;
    const id = form.dataset.chgId;
    const cat = (c.gradingCategories || []).find(x => x.id === id);
    const name = form.elements.name.value.trim();
    const fail = message => {
      const box = form.querySelector('.chg-error');
      box.textContent = message;
      box.hidden = false;
    };
    if (kind === 'grade' && cat) {
      const value = Number(form.elements.value.value);
      const maxValue = Number(form.elements.maxValue.value);
      if (!form.elements.value.value.trim() || !Number.isFinite(value) ||
          !Number.isFinite(maxValue) || maxValue <= 0 || maxValue>1000000 || value < 0 || value > maxValue)
        return fail(tr('Nota trebuie să fie între 0 și maximul posibil.',
          'The grade must be between 0 and the maximum possible.'));
      expandedCategories.add(cat.id);
      void writeGrade(c, form.dataset.gradeId?'PATCH':'POST', '/grades'+(form.dataset.gradeId?'/'+encodeURIComponent(form.dataset.gradeId):''), {categoryId:cat.id, label:name, value, maxValue}, form);
    } else if (kind === 'new' || (kind === 'edit' && cat)) {
      if(kind==='edit'){
        if(!name)return fail(tr('Introdu o denumire.','Enter a name.'));
        void writeGrade(c,'PATCH','/grading-categories/'+encodeURIComponent(cat.id),{name},form);
        return;
      }
      const weight = Number(form.elements.weight.value);
      const remaining = categoryWeightLimit(c,kind==='edit'?cat:undefined);
      const min=policyOf(c).mode==='weighted'&&!(cat&&isBonus(c,cat.id))?0.000001:0;
      if (!name || !form.elements.weight.value.trim() || !Number.isFinite(weight) || weight < min || weight > remaining+1e-8)
        return fail(policyOf(c).mode==='weighted'?tr('Introdu o denumire și o pondere validă, în limita disponibilă.','Enter a name and a valid weight within the available limit.'):tr('Introdu o denumire validă.','Enter a valid name.'));
      const suffix = '/grading-categories' + (kind === 'edit' ? '/' + encodeURIComponent(cat.id) : '');
      void writeGrade(c, kind === 'edit' ? 'PATCH' : 'POST', suffix, {name, weight}, form);
    }
  }

  gradesPanel.addEventListener('click', onGradeClick);
  setup.addEventListener('click', onGradeClick);
  gradesPanel.addEventListener('submit', onGradeSubmit);
  setup.addEventListener('submit', onGradeSubmit);

  function refreshNext(c) {
    const now = new Date();

    let found = null;

    for (let i = 0; i < 15 && !found; i++) {
      const day = new Date(now);

      day.setDate(day.getDate() + i);

      const parity = getWeekParityForDate(day);

      const rows = state.scheduleEntries
        .filter(e =>
          e.course_id === c.id &&
          Number(e.day) === day.getDay() &&
          (
            normalizeScheduleParity(e.parity) === 'all' ||
            (
              parity &&
              normalizeScheduleParity(e.parity) === parity
            )
          )
        )
        .sort((a, b) =>
          String(a.startTime).localeCompare(
            String(b.startTime)
          )
        );

      for (const e of rows) {
        const [h, m] = String(e.startTime)
          .split(':')
          .map(Number);

        const start = new Date(day);

        start.setHours(h, m, 0, 0);

        if (start >= now) {
          found = { e, day };
          break;
        }
      }
    }

    nextText.textContent = found
      ? `${found.day.toLocaleDateString(
          tr('ro-RO', 'en-GB'),
          {
            weekday: 'short',
            day: 'numeric',
            month: 'short'
          }
        )} · ${String(found.e.startTime).slice(0, 5)}–${String(found.e.endTime).slice(0, 5)}${found.e.room ? ' · ' + found.e.room : ''}`
      : tr(
          'Nicio activitate confirmată în următoarele 14 zile.',
          'No confirmed activity in the next 14 days.'
        );
  }

  // Navigation

  for (const [id, ro, en] of tabs) {
    const b = document.createElement('button');

    b.type = 'button';
    b.dataset.chTab = id;
    b.id = 'ch-tab-' + id;

    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'ch-' + id);

    b.innerHTML = svg(id) + '<span></span>';

    nav.append(b);
  }

  // Translations

  function labels() {
    for (const [id, ro, en] of tabs) {
      $('ch-tab-' + id)
        .querySelector('span')
        .textContent = tr(ro, en);
    }

    hub.querySelectorAll('[data-ch-ro]').forEach(e => {
      e.textContent = tr(
        e.dataset.chRo,
        e.dataset.chEn
      );
    });
    const c=course();
    if(c){const p=policyOf(c),small=setupToggle.querySelector('small');if(small)small.textContent=modeLabel(p.mode)+' · / '+gradeNum(p.scaleMax);}
  }

  // Refresh course information

  function refresh() {
    const c = course();

    if (!c) return;

    const r=computeGradingResult(c);
    $('ch-average').textContent = r?.score==null?'—':gradeAverage(r.score)+' / '+gradeNum(r.scaleMax);

    $('ch-grade-count').textContent =
      String((c.grades || []).length);

    $('ch-activity-count').textContent =
      String(
        state.scheduleEntries.filter(
          e => e.course_id === c.id
        ).length
      );

    $('ch-deck-count').textContent =
      String((c.flashcardDecks || []).length);

    $('ch-period-summary').textContent =
      c.period || '';

    $('ch-period-summary').hidden =
      !c.period;

    emblem.style.setProperty(
      '--ch-course',
      CSS.supports('color', c.color || '')
        ? c.color
        : 'var(--primary)'
    );

    renderActiveGrades(c);

    refreshNext(c);
  }

  // Tab selection

  function select(id, focus = false) {
    const c = course();

    if (!c) return;
    if(id!=='settings'){editorIntent++;pendingCategoryAction=null;categoryEditorOpen=false;}
    for (const [key] of tabs) {
      const b = $('ch-tab-' + key);

      b.setAttribute(
        'aria-selected',
        String(key === id)
      );

      b.tabIndex = key === id ? 0 : -1;

      $('ch-' + key).hidden = key !== id;
    }

    $('ch-scroll').scrollTop = 0;

    refresh();

    if (id === 'attendance' && !loadedAttendance) {
      loadedAttendance = true;
      renderAttendanceWidget(c);
    }

    if (focus) {
      $('ch-tab-' + id).focus();
    }
  }

  // Keyboard accessibility

  nav.addEventListener('keydown', e => {
    const i = tabs.findIndex(
      ([k]) => e.target.id === 'ch-tab-' + k
    );

    if (i < 0) return;

    let n;

    if (e.key === 'ArrowRight') {
      n = (i + 1) % tabs.length;
    } else if (e.key === 'ArrowLeft') {
      n = (i + tabs.length - 1) % tabs.length;
    } else if (e.key === 'Home') {
      n = 0;
    } else if (e.key === 'End') {
      n = tabs.length - 1;
    } else {
      return;
    }

    e.preventDefault();

    select(tabs[n][0], true);
  });

  // Course Hub actions

  hub.addEventListener('click', e => {
    const b = e.target.closest('button');

    if (!b) return;

    if (b.dataset.chTab) {
      select(b.dataset.chTab);
    }

    if (b.dataset.chGo) {
      select(b.dataset.chGo);
    }

    if (b.dataset.chAction === 'grades') {
      const c = course();
      if (!c) return;
      if(setupExpanded)return openSettingsHome(c);
      goToGradeSetup();
    }

    if (b.dataset.chAction === 'schedule') {
      closeModal();
      switchTab('schedule');

      $('smart-schedule-btn')?.click();
    }
  });

  // Language changes

  new MutationObserver(() => {
    labels();
    refresh();
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang']
  });

  labels();

  // Public Course Hub interface

  window.OrbivyxCourseHub = {
    open(c) {
      loadedAttendance = false;
      gradeViewVersion++;
      setupExpanded = false;
      editorIntent++;advancedOpen=false;categoryEditorOpen=false;
      settingsPanel.classList.remove('ug-editor-open');
      clearPolicyDraft();
      expandedCategories = new Set((c.gradingCategories || []).slice(0, 1).map(x => x.id));
      gradeList.replaceChildren();
      gradeSummary.replaceChildren();
      setup.replaceChildren();
      setup.hidden = true;
      setupToggle.setAttribute('aria-expanded', 'false');
      renderGradeSetup(c);

      $('attendance-widget').replaceChildren();

      $('ai-generate-form').classList.add('hidden');

      $('ai-topic-input').value = '';

      labels();

      select('general');
    },
    offlineGradesChanged(id) {
      const c=course();
      if(!c||c.id!==id||!sameView(scopeFor(c))||isGradeBusy(c))return;
      // Do not destroy a form the user is currently typing in.
      if(gradeList.querySelector('form.chg-form')||setupExpanded&&!settingsPanel.hidden)return;
      refresh();
    },
    showGrades() { select('grades'); },
    showSettings() { goToGradeSetup(); }
  };

})();
