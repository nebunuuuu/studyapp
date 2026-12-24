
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
  emblem.className = 'ch-emblem';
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
  oldCatalogLink.replaceWith(gradeSummary, gradeList);
  let setupExpanded = false;
  let expandedCategories = new Set();
  let gradeViewVersion = 0;
  const gradeWrites = new Set();

  const escapeGrade = v => String(v ?? '').replace(/[&<>"']/g, ch =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch]);
  const gradeNum = n => Number(n).toLocaleString(tr('ro-RO','en-GB'), {
    maximumFractionDigits: 2
  });
  const gradeAverage = n => n == null ? '—' :
    Number(n).toLocaleString(tr('ro-RO','en-GB'), {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
  const weightTotal = (c, exceptId) => (c.gradingCategories || [])
    .filter(x => x.id !== exceptId)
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
      root.querySelectorAll('button, input').forEach(el => { el.disabled = busy; });
      root.setAttribute('aria-busy', String(busy));
    }
  }

  const counts = (n, roOne, roMany, enOne, enMany) =>
    n + ' ' + tr(n === 1 ? roOne : roMany, n === 1 ? enOne : enMany);

  function gradeButton(action, text, id = '', extra = '') {
    return `<button type="button" class="chg-btn ${extra}" data-chg-action="${action}"
      ${id ? `data-chg-id="${escapeGrade(id)}"` : ''}>${escapeGrade(text)}</button>`;
  }

  function renderGradebook(c) {
    const categories = c.gradingCategories || [];
    const allGrades = c.grades || [];
    const avg = computeWeightedAverage(c);
    const total = weightTotal(c);
    const gradedWeight = categories.reduce((sum, cat) =>
      sum + (allGrades.some(g => g.categoryId === cat.id) ? Number(cat.weight) : 0), 0);
    gradeSummary.innerHTML = `
      <div class="chg-summary-top">
        <div><small>${tr('Media curentă', 'Current average')}</small>
          <div class="chg-score">${gradeAverage(avg)}<span>/ 10</span></div></div>
        <span class="chg-count">${counts(allGrades.length,'notă','note','grade','grades')}</span>
      </div>
      <div class="chg-progress" role="progressbar"
        aria-label="${tr('Pondere evaluată', 'Assessed weight')}"
        aria-valuemin="0" aria-valuemax="100"
        aria-valuenow="${Math.max(0, Math.min(100, gradedWeight))}">
        <span style="width:${Math.max(0, Math.min(100, gradedWeight))}%"></span>
      </div>
      <div class="chg-summary-meta">
        <small>${gradeNum(gradedWeight)}% ${tr('din pondere evaluată', 'of weight assessed')}</small>
        <small class="${Math.abs(total - 100) < 1e-8 ? 'chg-ok' : ''}">
          ${tr('Configurat', 'Configured')}: ${gradeNum(total)}%</small>
      </div>
      <p class="chg-hint">${tr('Media ia în calcul doar categoriile cu note.', 'The average uses only categories with recorded grades.')}</p>`;
    if (!categories.length) {
      gradeList.innerHTML = `<div class="chg-empty">
        <strong>${tr('Configurează prima evaluare', 'Set up your first assessment')}</strong>
        <p>${tr('Adaugă categorii precum examen, laborator sau proiect și stabilește ponderea fiecăreia.',
                   'Add categories such as exam, lab or project and set their weights.')}</p>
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
          const catAvg = categoryAverage(c, cat.id);
          return `<details class="chg-card" data-chg-category="${escapeGrade(cat.id)}"
            ${expandedCategories.has(cat.id) ? 'open' : ''}>
            <summary>
              <span class="chg-cat-main"><strong>${escapeGrade(cat.name)}</strong>
                <small>${gradeNum(cat.weight)}% · ${counts(grades.length,'notă','note','grade','grades')}</small></span>
              <span class="chg-cat-average">${gradeAverage(catAvg)}<small>/ 10</small></span>
              <span class="chg-arrow" aria-hidden="true">⌄</span>
            </summary>
            <div class="chg-card-body">
              ${grades.length ? grades.map(g => `<div class="chg-grade-row">
                <span>${escapeGrade(g.label || tr('Notă', 'Grade'))}</span>
                <strong>${gradeNum(g.value)} <small>/ ${gradeNum(g.maxValue || 10)}</small></strong>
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
  }

  function renderGradeSetup(c) {
    setupToggle.setAttribute('aria-expanded', String(setupExpanded));
    setup.hidden = !setupExpanded;
    if (!setupExpanded) {
      setup.replaceChildren();
      return;
    }
    const total = weightTotal(c);
    const remaining = Math.max(0, 100 - total);
    const categories = c.gradingCategories || [];
    setup.innerHTML = `
      <div class="chg-weight-head">
        <div><small>${tr('Pondere totală', 'Total weight')}</small>
          <strong>${gradeNum(total)}<span> / 100%</span></strong></div>
        <span class="chg-count ${Math.abs(total - 100) < 1e-8 ? 'chg-ok' : ''}">
          ${Math.abs(total - 100) < 1e-8 ? tr('Complet', 'Complete') :
            total > 100 ? tr('Depășit', 'Over limit') : gradeNum(remaining) + '% ' + tr('disponibil', 'available')}
        </span>
      </div>
      <div class="chg-progress" aria-hidden="true"><span style="width:${Math.min(100, Math.max(0,total))}%"></span></div>
      <p class="chg-hint">${tr('Împarte 100% între tipurile de evaluări ale materiei.',
        'Allocate 100% across the course assessment categories.')}</p>
      ${categories.map(cat => `<div class="chg-config-row">
        <div class="chg-config-main"><strong>${escapeGrade(cat.name)}</strong>
          <small>${gradeNum(cat.weight)}% · ${counts((c.grades || []).filter(g => g.categoryId === cat.id).length,'notă','note','grade','grades')}</small></div>
        <div class="chg-config-actions">
          ${gradeButton('edit-category', tr('Editează', 'Edit'), cat.id, 'chg-link')}
          <button type="button" class="chg-remove" data-chg-action="remove-category"
            data-chg-id="${escapeGrade(cat.id)}" aria-label="${tr('Șterge categoria', 'Delete category')}" title="${tr('Șterge categoria', 'Delete category')}">×</button>
        </div>
      </div>`).join('')}
      ${remaining > 1e-8 ? gradeButton('add-category', tr('+ Adaugă categorie', '+ Add category'), '', 'chg-add') : ''}
      <div class="chg-form-slot"></div>`;
    setGradeBusy(c);
  }

  function renderActiveGrades(c) {
    if (!$('ch-grades').hidden) renderGradebook(c);
    if (!$('ch-settings').hidden) renderGradeSetup(c);
  }

  function openGradeForm(c, button, kind, category) {
    const root = kind === 'grade' ? button.closest('details') : setup;
    const slot = root?.querySelector('.chg-form-slot');
    if (!slot) return;
    hub.querySelectorAll('.chg-form-slot').forEach(x => x.replaceChildren());
    const isGrade = kind === 'grade';
    const maxWeight = Math.max(0, 100 - weightTotal(c, category?.id));
    const form = document.createElement('form');
    form.className = 'chg-form';
    form.dataset.chgForm = kind;
    form.dataset.chgVersion = String(gradeViewVersion);
    if (category) form.dataset.chgId = category.id;
    form.innerHTML = `
      <strong>${isGrade ? tr('Adaugă o notă', 'Add a grade') :
        kind === 'edit' ? tr('Editează categoria', 'Edit category') : tr('Categorie nouă', 'New category')}</strong>
      <label>${isGrade ? tr('Denumire (opțional)', 'Label (optional)') : tr('Denumire', 'Name')}
        <input name="name" type="text" ${isGrade ? '' : 'required'} maxlength="120"
          value="${escapeGrade(isGrade ? '' : category?.name || '')}"
          placeholder="${isGrade ? tr('Ex. Test 1', 'e.g. Test 1') : tr('Ex. Laborator', 'e.g. Lab')}">
      </label>
      ${isGrade ? `<div class="chg-field-grid">
        <label>${tr('Nota / punctele', 'Grade / points')}
          <input type="number" name="value" min="0" step="any" inputmode="decimal" required></label>
        <label>${tr('Maxim posibil', 'Maximum possible')}
          <input type="number" name="maxValue" min="0.000001" step="any" inputmode="decimal" value="10" required></label>
      </div>` : `<label>${tr('Pondere (%)', 'Weight (%)')}
        <input type="number" name="weight" min="0.000001" max="${maxWeight}"
          step="any" inputmode="decimal" required value="${escapeGrade(category?.weight ?? '')}">
        <small>${tr('Maxim disponibil', 'Maximum available')}: ${gradeNum(maxWeight)}%</small>
      </label>`}
      <p class="chg-error" role="alert" hidden></p>
      <div class="chg-form-actions">
        ${gradeButton('cancel', tr('Anulează', 'Cancel'))}
        <button type="submit" class="chg-btn chg-primary">${tr('Salvează', 'Save')}</button>
      </div>`;
    slot.append(form);
    form.querySelector('input').focus({preventScroll:true});
    form.scrollIntoView({block:'nearest'});
  }

  async function writeGrade(c, method, suffix, body, form) {
    const s = scopeFor(c);
    const key = scopeKey(s);
    if (!sameView(s) || gradeWrites.has(key)) return;
    gradeWrites.add(key);
    setGradeBusy(c);
    let ok = false;
    try {
      const updated = await api(method, '/courses/' + encodeURIComponent(s.id) + suffix, body);
      if (!updated || updated.id !== s.id || !Array.isArray(updated.grades) ||
          !Array.isArray(updated.gradingCategories)) throw new Error('Invalid grade response');
      if (!sameAccount(s)) return;
      const latest = state.courses.find(x => x.id === s.id);
      if (!latest) return;
      // Do not overwrite unrelated course state that may have changed.
      updateCourseInState({...latest, grades: updated.grades, gradingCategories: updated.gradingCategories});
      ok = true;
    } catch (error) {
      if (sameView(s)) {
        const message = tr('Nu s-a putut salva. Verifică conexiunea și datele introduse.',
          'Could not save. Check the connection and the entered values.');
        const errorBox = form?.isConnected && form.querySelector('.chg-error');
        if (errorBox) { errorBox.textContent = message; errorBox.hidden = false; }
        else showToast(message);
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
                : setupToggle;
              target?.focus({preventScroll:true});
            }
            showToast(tr('Modificare salvată.', 'Changes saved.'));
          } else setGradeBusy(current);
        }
      }
      // Also refresh the global view if the user left the Hub during the request.
      if (ok && sameAccount(s) && activeGradesCourseId === s.id &&
          $('tab-grades')?.classList.contains('active')) {
        renderGradesBody();
      }
    }
  }

  function goToGradeSetup() {
    setupExpanded = true;
    select('settings');
    setupToggle.scrollIntoView({block:'nearest'});
    setupToggle.focus({preventScroll:true});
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
    if (action === 'cancel') {
      const form = button.closest('form');
      const parent = form?.closest('details');
      form?.remove();
      (parent?.querySelector('[data-chg-action="add-grade"]') ||
        setupToggle).focus({preventScroll:true});
      return;
    }
    if (action === 'add-grade' && cat) return openGradeForm(c, button, 'grade', cat);
    if (action === 'add-category') return openGradeForm(c, button, 'new');
    if (action === 'edit-category' && cat) return openGradeForm(c, button, 'edit', cat);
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
      if (confirm(msg)) void writeGrade(c, 'DELETE', '/grading-categories/' + encodeURIComponent(id));
    }
  }

  function onGradeSubmit(e) {
    const form = e.target.closest('.chg-form');
    if (!form) return;
    e.preventDefault();
    const c = course();
    if (!c || !state.user || !hubVisible() || isGradeBusy(c) ||
        form.dataset.chgVersion !== String(gradeViewVersion)) return;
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
          !Number.isFinite(maxValue) || maxValue <= 0 || value < 0 || value > maxValue)
        return fail(tr('Nota trebuie să fie între 0 și maximul posibil.',
          'The grade must be between 0 and the maximum possible.'));
      expandedCategories.add(cat.id);
      void writeGrade(c, 'POST', '/grades', {categoryId:cat.id, label:name, value, maxValue}, form);
    } else if (kind === 'new' || (kind === 'edit' && cat)) {
      const weight = Number(form.elements.weight.value);
      const remaining = Math.max(0, 100 - weightTotal(c, kind === 'edit' ? cat.id : undefined));
      if (!name || !Number.isFinite(weight) || weight <= 0 || weight > remaining)
        return fail(tr('Introdu o denumire și o pondere validă, în limita disponibilă.',
          'Enter a name and a valid weight within the available limit.'));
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
  }

  // Refresh course information

  function refresh() {
    const c = course();

    if (!c) return;

    const avg = computeWeightedAverage(c);

    $('ch-average').textContent =
      avg === null ? '—' : avg.toFixed(2);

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
      setupExpanded = !setupExpanded;
      renderGradeSetup(c);
      if (setupExpanded) setup.scrollIntoView({block:'nearest'});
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
      expandedCategories = new Set((c.gradingCategories || []).slice(0, 1).map(x => x.id));
      gradeList.replaceChildren();
      gradeSummary.replaceChildren();
      setup.replaceChildren();
      setup.hidden = true;
      setupToggle.setAttribute('aria-expanded', 'false');

      $('attendance-widget').replaceChildren();

      $('ai-generate-form').classList.add('hidden');

      $('ai-topic-input').value = '';

      labels();

      select('general');
    }
  };

})();
