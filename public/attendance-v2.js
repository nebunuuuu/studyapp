/* =====================================================
   ORBIVYX — ATTENDANCE TRACKER 2.0
   ===================================================== */

(() => {
  "use strict";

  let renderVersion = 0;

  const paths = {
    curs: '<path d="M12 7v14M3 4h4a5 5 0 0 1 5 3 5 5 0 0 1 5-3h4v15h-4a5 5 0 0 0-5 2 5 5 0 0 0-5-2H3z"/>',
    lab: '<path d="M9 3h6M10 3v7L4 20a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1l-6-10V3M7 15h10"/>',
    seminar: '<path d="M21 11a8 8 0 0 1-8 8H5l-3 3V11a9 9 0 0 1 19 0z"/>',
    ora: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h8"/>'
  };
  const icons = Object.fromEntries(Object.entries(paths).map(([key,path]) => [key, `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`]));
  const expanded = new Set();
  let expandedCourse = null;

  function activityName(type) {
    if (Object.hasOwn(icons, type)) {
      return t(`att_v2_${type}`);
    }

    return type.charAt(0).toUpperCase() + type.slice(1);
  }

  function escape(value) {
    const element = document.createElement("span");
    element.textContent = String(value ?? "");
    return element.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function stat(value, label, style = "") {
    return `
      <div class="av2-stat ${style}">
        <strong>${escape(value ?? "—")}</strong>
        <span>${escape(t(label))}</span>
      </div>
    `;
  }

  function renderActivity(activity, index) {

    const type = activity.activityType;

    const progress = Math.max(
      0,
      Math.min(100, Number(activity.progressPercent) || 0)
    );

    const configured = activity.minPresent !== null;
    const isOpen = expanded.has(type);

    return `
      <article class="av2-card" data-av2-type="${escape(type)}">

        <div class="av2-card-header">

          <div class="av2-activity-icon">
            ${Object.hasOwn(icons,type) ? icons[type] : icons.ora}
          </div>

          <div class="av2-heading">
            <strong>${escape(activityName(type))}</strong>

            ${activity.requiredForExam ? `
              <small>${t("att_v2_exam_required")}</small>
            ` : ""}
          </div>
            <button
  type="button"
  class="av2-config-btn"
  data-av2-config="${escape(type)}"
  aria-label="${t("att_v2_configure")}"
  title="${t("att_v2_configure")}">

  <svg width="19" height="19"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true">

    <path d="M4 7h16M4 17h16"/>
    <circle cx="9" cy="7" r="3" fill="var(--surface)"/>
    <circle cx="15" cy="17" r="3" fill="var(--surface)"/>

  </svg>

</button>
          <button type="button" class="av2-expand" data-av2-expand aria-expanded="${isOpen}" aria-label="${escape(activityName(type))}" aria-controls="av2-body-${index}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg></button>
        </div>

        <div class="av2-status"
          data-status="${escape(activity.progressStatus)}">
          ${escape(t(`att_v2_${activity.progressStatus}`))}
        </div>

        <div class="av2-progress-heading">

          <div class="av2-progress-number">
            ${escape(activity.credited)}
            <span>/ ${escape(activity.minPresent ?? "—")}</span>
          </div>

          <small>${t("att_v2_credited")}</small>

        </div>

        ${configured ? `
          <div class="av2-progress-track"
            role="progressbar"
            aria-label="${t("att_v2_minimum")}"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow="${progress}">
            <div class="av2-progress-fill"
              style="width:${progress}%">
            </div>
          </div>
        ` : ""}

        <div class="av2-body" id="av2-body-${index}" ${isOpen ? "" : "hidden"}>
        <div class="av2-stats">

          ${stat(
            activity.present,
            "att_v2_present",
            "av2-positive"
          )}

          ${stat(
            activity.activeAbsences,
            "att_v2_absent",
            "av2-negative"
          )}

          ${stat(
            activity.recovered,
            "att_v2_recovered",
            "av2-recovered"
          )}

        </div>

        <div class="av2-insights">

          ${activity.remainingSessions !== null ? `
            <div>
              <span>${t("att_v2_remaining")}</span>
              <strong>${escape(activity.remainingSessions)}</strong>
            </div>
          ` : ""}

          ${activity.remainingToMinimum !== null ? `
            <div>
              <span>${t("att_v2_remaining_min")}</span>
              <strong>${escape(activity.remainingToMinimum)}</strong>
            </div>
          ` : ""}

          ${activity.remainingAllowedAbsences !== null ? `
            <div>
              <span>${t("att_v2_allowed_absences")}</span>
              <strong>${escape(activity.remainingAllowedAbsences)}</strong>
            </div>
          ` : ""}

        </div>
        <div class="av2-mark-actions">
          <button type="button" data-av2-mark="present"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>${escape(t("att_v2_mark_present"))}</button>
          <button type="button" data-av2-mark="absent"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>${escape(t("att_v2_mark_absent"))}</button>
        </div>
        <button type="button" class="av2-history-btn" data-av2-history>${escape(t("att_v2_history"))} <span aria-hidden="true">›</span></button>
        </div>
      </article>
    `;
  }

  function renderLegacy(legacy) {

    if (!legacy || (!legacy.present && !legacy.absent)) {
      return "";
    }

    return `
      <details class="av2-legacy">

        <summary>${t("att_v2_legacy_title")}</summary>

        <p>${t("att_v2_legacy_description")}</p>

        <div class="av2-legacy-stats">

          ${stat(
            legacy.present,
            "att_v2_present",
            "av2-positive"
          )}

          ${stat(
            legacy.absent,
            "attendance_absent",
            "av2-negative"
          )}

        </div>

      </details>
    `;
  }
  function openConfig(course, activity, card) {

  if (document.querySelector("dialog.av2-dialog")) return;
  const dialog = document.createElement("dialog");
  dialog.className = "av2-dialog";
  dialog.setAttribute("aria-label", t("att_v2_configure"));
  document.body.appendChild(dialog);
  dialog.addEventListener("close", () => dialog.remove(), {once:true});
  const form = document.createElement("form");
  form.className = "av2-config-form";

  form.innerHTML = `
    <div class="av2-sheet-head"><div class="av2-activity-icon">${Object.hasOwn(icons,activity.activityType) ? icons[activity.activityType] : icons.ora}</div><div><strong>${escape(activityName(activity.activityType))}</strong><small>${t("att_v2_configure")}</small></div></div>

    <div class="av2-config-fields">

      <label>
        <span>${t("att_v2_total")}</span>
        <div class="av2-stepper"><button type="button" data-step="-1" data-field="total" aria-label="−">−</button><input name="total"
          type="number"
          min="1"
          step="1"
          required
          value="${escape(activity.totalSessions ?? "")}" max="2147483647"><button type="button" data-step="1" data-field="total" aria-label="+">+</button></div>
      </label>

      <label>
        <span>${t("att_v2_minimum")}</span>
        <div class="av2-stepper"><button type="button" data-step="-1" data-field="minimum" aria-label="−">−</button><input name="minimum"
          type="number"
          min="0"
          step="1"
          required
          value="${escape(activity.minPresent ?? "")}" max="2147483647"><button type="button" data-step="1" data-field="minimum" aria-label="+">+</button></div>
      </label>

    </div>

    <div class="av2-segments" aria-hidden="true"></div>
    <div class="av2-config-preview">
      <span>${t("att_v2_max_absences")}</span>
      <strong data-av2-allowed>—</strong>
    </div>

    <label class="av2-config-toggle">
      <input type="checkbox" name="recovery"
        ${activity.recoveryAllowed ? "checked" : ""}>
      <span>${t("att_v2_recovery_allowed")}</span>
    </label>

    <label class="av2-config-toggle">
      <input type="checkbox" name="exam"
        ${activity.requiredForExam ? "checked" : ""}>
      <span>${t("att_v2_required_for_exam")}</span>
    </label>

    <div class="av2-config-error" role="alert"></div>

    <div class="av2-config-actions">

      <button type="button"
        class="btn btn-secondary"
        data-av2-cancel>
        ${t("att_v2_cancel")}
      </button>

      <button type="submit"
        class="btn btn-primary">
        ${t("att_v2_save")}
      </button>

    </div>
  `;

  dialog.appendChild(form);
  dialog.showModal();

  const total = form.elements.namedItem("total");
  const minimum = form.elements.namedItem("minimum");
  const recovery = form.elements.namedItem("recovery");
  const exam = form.elements.namedItem("exam");

  const errorBox = form.querySelector(".av2-config-error");

  const submit = form.querySelector('[type="submit"]');
  const cancel = form.querySelector("[data-av2-cancel]");

  const requestToken = token;

  let saving = false;

  function updatePreview() {

    minimum.max = total.value || "2147483647";
    const count = Math.min(30, Math.max(0, Math.floor(Number(total.value) || 0)));
    const filled = Number(total.value) > 0 ? Math.round(count * Number(minimum.value) / Number(total.value)) : 0;
    form.querySelector(".av2-segments").replaceChildren(...Array.from({length:count}, (_,i) => {
      const bar = document.createElement("span");
      if (i < filled) bar.className = "filled";
      return bar;
    }));

    const valid =
      total.value !== "" &&
      minimum.value !== "" &&
      total.checkValidity() &&
      minimum.checkValidity();

    form.querySelector("[data-av2-allowed]").textContent =
      valid
        ? Number(total.value) - Number(minimum.value)
        : "—";

  }

  form.addEventListener("input", updatePreview);
  form.querySelectorAll("[data-step]").forEach(button => button.addEventListener("click", () => {
    if (saving) return;
    const field = form.elements.namedItem(button.dataset.field);
    const lower = Number(field.min);
    const upper = Number(field.max || 2147483647);
    field.value = Math.max(lower, Math.min(upper, (Number(field.value) || 0) + Number(button.dataset.step)));
    updatePreview();
  }));
  dialog.addEventListener("cancel", event => { if (saving) event.preventDefault(); });

  cancel.addEventListener("click", () => {
    if (!saving) dialog.close();
  });

  form.addEventListener("submit", async event => {

    event.preventDefault();

    if (saving) return;

    if (
      requestToken !== token ||
      activeCourseDetailId !== course.id
    ) return;

    const totalSessions = Number(total.value);
    const minPresent = Number(minimum.value);

    if (
      total.value === "" ||
      minimum.value === "" ||
      !Number.isInteger(totalSessions) ||
      !Number.isInteger(minPresent) ||
      totalSessions < 1 ||
      minPresent < 0 ||
      minPresent > totalSessions
    ) {
      errorBox.textContent = t("att_v2_invalid_rule");
      return;
    }

    saving = true;
    submit.disabled = true;
    cancel.disabled = true;
    errorBox.textContent = "";

    try {

      const saved = await api(
        "PUT",
        `/attendance/v2/courses/${course.id}/rules`,
        {
          activityType: activity.activityType,
          totalSessions,
          minPresent,
          recoveryAllowed: recovery.checked,
          requiredForExam: exam.checked
        }
      );

      if (!saved?.ok) throw new Error("Save not confirmed");
      dialog.close();
      if (
        requestToken === token &&
        activeCourseDetailId === course.id
      ) {
        showToast(t("att_v2_saved"));
        await render(course);
      }

    } catch (error) {

      console.error("Attendance configuration:", error);

      errorBox.textContent = t("att_v2_save_error");

    } finally {

      saving = false;
      submit.disabled = false;
      cancel.disabled = false;

    }

  });

  updatePreview();



}
  function attendanceDate() {
    return new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/Bucharest",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  }

  function openSession(course, activity, status) {
    if (document.querySelector("dialog.av2-dialog")) return;
    const requestToken = token;
    const dialog = document.createElement("dialog");
    dialog.className = "av2-dialog";
    dialog.setAttribute("aria-label", t("att_v2_record"));
    const form = document.createElement("form");
    form.className = "av2-config-form av2-session-form";
    form.innerHTML = `
      <div class="av2-sheet-head"><div class="av2-activity-icon">${Object.hasOwn(icons,activity.activityType) ? icons[activity.activityType] : icons.ora}</div><div><strong>${escape(activityName(activity.activityType))}</strong><small>${escape(t("att_v2_record"))}</small></div></div>
      <div class="av2-mark-actions av2-status-picker" role="group" aria-label="${escape(t("att_v2_record"))}">
        <button type="button" data-choice="present" aria-pressed="${status === "present"}">${escape(t("att_v2_mark_present"))}</button>
        <button type="button" data-choice="absent" aria-pressed="${status === "absent"}">${escape(t("att_v2_mark_absent"))}</button>
      </div>
      <label class="av2-session-field"><span>${escape(t("att_v2_date"))}</span><input type="date" name="date" required max="${attendanceDate()}" value="${attendanceDate()}"></label>
      <div class="av2-config-fields">
        <label><span>${escape(t("att_v2_start"))}</span><input type="time" name="start" required></label>
        <label><span>${escape(t("att_v2_end"))}</span><input type="time" name="end"></label>
      </div>
      <label class="av2-session-field"><span>${escape(t("att_v2_notes"))}</span><textarea name="notes" rows="2" maxlength="1000"></textarea></label>
      <div class="av2-config-error" role="alert"></div>
      <div class="av2-config-actions"><button type="button" class="btn btn-secondary" data-av2-cancel>${escape(t("att_v2_cancel"))}</button><button type="submit" class="btn btn-primary">${escape(t("att_v2_record_save"))}</button></div>`;
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), {once:true});
    let saving = false;
    const errorBox = form.querySelector(".av2-config-error");
    form.querySelectorAll("[data-choice]").forEach(button => button.addEventListener("click", () => {
      if (saving) return;
      status = button.dataset.choice;
      form.querySelectorAll("[data-choice]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.choice === status)));
    }));
    dialog.addEventListener("cancel", event => {if (saving) event.preventDefault();});
    form.querySelector("[data-av2-cancel]").addEventListener("click", () => {if (!saving) dialog.close();});
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (saving || requestToken !== token || activeCourseDetailId !== course.id) return;
      const fields = new FormData(form);
      const sessionDate = fields.get("date");
      const startTime = fields.get("start");
      const endTime = fields.get("end") || null;
      if (!sessionDate || sessionDate > attendanceDate() || !startTime || (endTime && endTime <= startTime)) {
        errorBox.textContent = t("att_v2_invalid_session"); return;
      }
      saving = true;
      errorBox.textContent = "";
      const controls = [...form.querySelectorAll("button,input,textarea")];
      controls.forEach(el => el.disabled = true);
      try {
        const result = await api("POST", `/attendance/v2/courses/${encodeURIComponent(course.id)}/sessions`, {activityType:activity.activityType,sessionDate,startTime,endTime,status,notes:String(fields.get("notes") || "").trim()});
        if (!result?.ok || !result.session?.id) throw new Error("Save not confirmed");
        if (requestToken === token) window.invalidateHomeAttendance?.();
        dialog.close();
        if (requestToken === token && activeCourseDetailId === course.id) {
          showToast(t("att_v2_session_saved"));
          await render(course);
        }
      } catch (error) {
        errorBox.textContent = t(error.data?.code === "session_conflict" ? "att_v2_session_conflict" : "att_v2_session_error");
      } finally {
        saving = false;
        controls.forEach(el => el.disabled = false);
      }
    });
    dialog.showModal();
  }

  async function openHistory(course, activity) {
    if (document.querySelector('dialog.av2-dialog')) return;
    const requestToken = token;
    const valid = () => requestToken === token && activeCourseDetailId === course.id;
    const dialog = document.createElement('dialog');
    dialog.className = 'av2-dialog av2-history-dialog';
    dialog.setAttribute('aria-label', t('att_v2_history'));
    dialog.innerHTML = `<div class="av2-history-head"><div><strong>${escape(activityName(activity.activityType))}</strong><small>${escape(t('att_v2_history'))}</small></div><button type="button" class="av2-config-btn" data-close aria-label="${escape(t('att_v2_cancel'))}">×</button></div><div class="av2-config-error" role="alert"></div><div data-list></div>`;
    const list = dialog.querySelector('[data-list]');
    const errorBox = dialog.querySelector('[role=alert]');
    let busy = false;
    const close = dialog.querySelector('[data-close]');
    close.onclick = () => { if (!busy) dialog.close(); };
    dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
    dialog.addEventListener('close', () => dialog.remove(), {once:true});
    document.body.append(dialog);
    dialog.showModal();
    const path = s => `/attendance/v2/sessions/${encodeURIComponent(s.id)}`;
    async function mutate(method, url, body) {
      if (busy || !valid()) return;
      busy = true;
      dialog.querySelectorAll('button,input,textarea').forEach(el => el.disabled = true);
      errorBox.textContent = '';
      try {
        const result = await api(method, url, body);
        if (!result?.ok) throw new Error('Mutation not confirmed');
        if (requestToken === token) window.invalidateHomeAttendance?.();
        if (!valid()) { dialog.close(); return; }
        await render(course);
        await load();
      } catch (e) {
        errorBox.textContent = t('att_v2_history_error');
      } finally {
        busy = false;
        dialog.querySelectorAll('button,input,textarea').forEach(el => el.disabled = false);
      }
    }
    function recoveryForm(s, row) {
      const existing = row.querySelector('form');
      if (existing) { existing.remove(); return; }
      const form = document.createElement('form');
      form.className = 'av2-session-form av2-config-form';
      form.innerHTML = `<label class="av2-session-field"><span>${escape(t('att_v2_recovery_date'))}</span><input name="date" type="date" required min="${escape(s.sessionDate)}" max="${attendanceDate()}" value="${attendanceDate()}"></label><label class="av2-session-field"><span>${escape(t('att_v2_notes'))}</span><textarea name="notes" maxlength="1000" rows="2"></textarea></label><button class="btn btn-primary" type="submit">${escape(t('att_v2_record_save'))}</button>`;
      row.append(form);
      form.onsubmit = e => { e.preventDefault(); const f = new FormData(form); mutate('POST', path(s)+'/recovery', {recoveryDate:f.get('date'),notes:String(f.get('notes')||'').trim()}); };
    }
    async function load() {
      list.textContent = t('att_v2_loading');
      try {
        const data = await api('GET', `/attendance/v2/sessions?courseId=${encodeURIComponent(course.id)}`);
        if (!valid() || !dialog.open) return;
        if (!Array.isArray(data.sessions)) throw new Error('Invalid history');
        const sessions = data.sessions.filter(s => s.courseId === course.id && s.activityType === activity.activityType).sort((a,b) => `${b.sessionDate} ${b.startTime}`.localeCompare(`${a.sessionDate} ${a.startTime}`));
        list.replaceChildren();
        if (!sessions.length) { list.textContent = t('att_v2_history_empty'); return; }
        sessions.forEach(s => {
          const row = document.createElement('article');
          row.className = 'av2-history-row';
          const status = s.recoveryDate ? 'recovered' : s.status;
          const key = status === 'recovered' ? 'att_v2_recovered_status' : status === 'present' ? 'att_v2_mark_present' : 'att_v2_mark_absent';
          row.innerHTML = `<div class="av2-history-line"><strong>${escape(s.sessionDate)}</strong><span class="av2-history-status" data-state="${escape(status)}">${escape(t(key))}</span></div><small>${escape(s.startTime)}${s.endTime ? ' – '+escape(s.endTime) : ''}</small>${s.notes ? `<p>${escape(s.notes)}</p>` : ''}${s.recoveryDate ? `<small>${escape(t('att_v2_recovery_date'))}: ${escape(s.recoveryDate)}</small>${s.recoveryNotes ? `<p>${escape(s.recoveryNotes)}</p>` : ''}` : ''}<div class="av2-history-actions"></div>`;
          const actions = row.querySelector('.av2-history-actions');
          function button(key, action) { const b = document.createElement('button'); b.type='button'; b.textContent=t(key); b.onclick=()=>{if(!busy && valid()) action();}; actions.append(b); }
          if (s.recoveryDate) {
            button('att_v2_undo_recovery', () => {if(confirm(t('att_v2_confirm_undo'))) mutate('DELETE',path(s)+'/recovery');});
          } else {
            if (s.status === 'absent' && activity.recoveryAllowed) button('att_v2_recover', () => recoveryForm(s,row));
            button(s.status === 'present' ? 'att_v2_change_absent' : 'att_v2_change_present', () => {if(confirm(t('att_v2_confirm_change'))) mutate('PATCH',path(s),{status:s.status==='present'?'absent':'present'});});
            button('att_v2_delete_session', () => {if(confirm(t('att_v2_confirm_delete'))) mutate('DELETE',path(s));});
          }
          list.append(row);
        });
      } catch(e) { list.textContent=t('att_v2_history_error'); const retry=document.createElement('button'); retry.type='button'; retry.className='btn btn-secondary'; retry.textContent=t('att_v2_retry'); retry.onclick=load; list.append(retry); }
    }
    await load();
  }

  async function render(course) {

    const box = document.getElementById("attendance-widget");

    if (!box || !course) return;

    const version = ++renderVersion;
    const requestToken = token;

    box.classList.add("av2-root");

    box.innerHTML = `
      <div class="av2-message" role="status">
        ${t("att_v2_loading")}
      </div>
    `;

    try {

      const result = await api(
        "GET",
        "/attendance/v2/overview"
      );

      if (
        version !== renderVersion ||
        requestToken !== token ||
        activeCourseDetailId !== course.id
      ) return;

      const current = result.courses.find(
        item => item.id === course.id
      );

      if (!current) {
        throw new Error("Course unavailable");
      }

      if (expandedCourse !== course.id) {
        expanded.clear();
        if (current.activities.length) expanded.add(current.activities[0].activityType);
        expandedCourse = course.id;
      }
      box.innerHTML = `
        <div class="av2-grid">

          ${current.activities.length
            ? current.activities.map(renderActivity).join("")
            : `
              <div class="av2-message">
                ${t("att_v2_empty")}
              </div>
            `
          }

        </div>

        ${renderLegacy(current.legacyAttendance)}
      `;
      box.querySelectorAll("[data-av2-expand]").forEach(button => button.addEventListener("click", () => {
        const card = button.closest(".av2-card");
        const body = card.querySelector(".av2-body");
        body.hidden = !body.hidden;
        button.setAttribute("aria-expanded", String(!body.hidden));
        if (body.hidden) expanded.delete(card.dataset.av2Type);
        else expanded.add(card.dataset.av2Type);
      }));
      box.querySelectorAll("[data-av2-history]").forEach(button => button.addEventListener("click", () => {
        const activity = current.activities.find(item => item.activityType === button.closest(".av2-card").dataset.av2Type);
        if (activity) openHistory(course, activity);
      }));
      box.querySelectorAll("[data-av2-mark]").forEach(button => button.addEventListener("click", () => {
        const activity = current.activities.find(item => item.activityType === button.closest(".av2-card").dataset.av2Type);
        if (activity) openSession(course, activity, button.dataset.av2Mark);
      }));
      box.querySelectorAll("[data-av2-config]")
  .forEach(button => {

    button.addEventListener("click", () => {

      const activity = current.activities.find(
        item =>
          item.activityType === button.dataset.av2Config
      );

      if (!activity) return;

      openConfig(
        course,
        activity,
        button.closest(".av2-card")
      );

    });

  });
    } catch (error) {

      if (
        version !== renderVersion ||
        requestToken !== token ||
        activeCourseDetailId !== course.id
      ) return;

      console.error("Attendance V2:", error);

      box.innerHTML = `
        <div class="av2-message" role="alert">
          ${t("att_v2_error")}
          <button type="button"
            class="btn btn-secondary"
            data-av2-retry>
            ${t("att_v2_retry")}
          </button>
        </div>
      `;

      box.querySelector("[data-av2-retry]")
        .addEventListener("click", () => render(course));

    }
  }

  window.OrbivyxAttendance = { render };

})();