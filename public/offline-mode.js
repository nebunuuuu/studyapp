/* Orbivyx 32.3 — default local copy with foreground refresh. */
(() => {
  "use strict";
  const store = window.OrbivyxOfflineStore;
  const TOKEN = "studyapp_token", CONSENT = "orbivyx.offline.enabled.v1",
    DEVICE_PREF = "orbivyx.offline.device-mode.v1", SNAPSHOT_INTERVAL = 5 * 60 * 1000;
  const $ = id => document.getElementById(id);
  const tr = (ro, en) => document.documentElement.lang === "en" ? en : ro;
  const currentToken = () => { try { return localStorage.getItem(TOKEN); } catch { return null; } };
  const permit = () => { try { return localStorage.getItem(CONSENT); } catch { return null; } };
  const dialog = $("offline-workspace");
  let session = null, generation = 0, viewSequence = 0, view = null, viewTimer = null, selected = "schedule";
  let shellReady = false, blockedToken = null, persistence = "unknown", persistencePending = false;
  const supported = () => !!(window.indexedDB && window.crypto?.subtle && navigator.serviceWorker && store);
  const current = s => !!s && s === session && s.token !== blockedToken && s.token === currentToken() && s.ident.expiry > Date.now();
  const deviceOff = () => { try { return localStorage.getItem(DEVICE_PREF) === "off"; } catch { return true; } };
  const enabled = s => current(s) && !deviceOff() && permit() === s.ident.fingerprint;
  const formatDate = time => new Date(time).toLocaleString(tr("ro-RO", "en-GB"), { dateStyle: "medium", timeStyle: "short" });
  function element(tag, value, cls) {
    const node = document.createElement(tag);
    if (value != null) node.textContent = String(value);
    if (cls) node.className = cls;
    return node;
  }
  // Persistent storage is browser-controlled, not a backup guarantee.
  async function checkPersistence(requestGrant = false) {
    if(persistencePending)return;
    const s=session, api=navigator.storage;
    if(!enabled(s)||!api?.persisted)return;
    persistencePending=true;statusHint();
    try {
      const granted=await (requestGrant&&api.persist?api.persist():api.persisted());
      if(enabled(s))persistence=granted?"granted":requestGrant?"denied":"best-effort";
    }catch{if(enabled(s))persistence="unavailable";}
    finally{persistencePending=false;statusHint();}
  }
  function statusHint() {
    const s = session;
    $("offline-settings-title").textContent = tr("Salvare automată", "Automatic saving");
    $("offline-settings-description").textContent = tr(
      "Copia locală se actualizează automat la 5 minute cât timp folosești aplicația. Datele de studiu nu sunt criptate separat.",
      "The local copy refreshes every 5 minutes while you use the app. Study data is not separately encrypted.");
    const on = enabled(s);
    $("offline-toggle").textContent = on ? tr("Oprește pe acest dispozitiv", "Turn off on this device") : tr("Activează pe acest dispozitiv", "Enable on this device");
    $("offline-toggle").disabled = !supported() || !current(s) || !!s?.disabling;
    $("offline-refresh").hidden = !on || !s?.error;
    $("offline-refresh").textContent = tr("Reîncearcă", "Retry");
    $("offline-refresh").disabled = !on || !!s?.pending || !navigator.onLine;
    let hint = tr("Oprit pe acest dispozitiv · util pe calculatoare comune.", "Off on this device · useful on shared computers.");
    if (!supported()) hint = tr("Stocarea locală nu este disponibilă în acest browser.", "Local storage unavailable in this browser.");
    else if (on) {
      if (s.pending) hint = tr("Se actualizează copia locală…", "Updating local copy…");
      else if (s.error) hint = s.savedAt
        ? tr("Actualizare nereușită. Ultima copie: ", "Refresh failed. Last copy: ") + formatDate(s.savedAt)
        : tr("Copia nu a fost salvată. Încearcă din nou.", "Copy not saved. Try again.");
      else if (s.savedAt) hint = (shellReady
        ? tr("Disponibil offline · ", "Available offline · ")
        : tr("Copia salvată; interfața offline se pregătește · ", "Copy saved; offline shell is preparing · ")) + formatDate(s.savedAt);
      else hint = tr("Copia locală nu este încă pregătită.", "Local copy is not ready yet.");
    } else if (s?.error) hint = tr("Nu s-a putut finaliza operația locală.", "Local operation could not be completed.");
    $("offline-status").textContent = hint;
    const pb=$("offline-persist"),ps=$("offline-persist-status");
    if(pb&&ps){
      pb.hidden=!on||!navigator.storage?.persist||persistence==="granted";
      pb.disabled=persistencePending;
      pb.textContent=tr("Protejează stocarea locală","Protect local storage");
      ps.hidden=!on;
      ps.textContent=persistence==="granted"?tr("Stocare persistentă acordată de browser. Ștergerea manuală a datelor rămâne posibilă.","Persistent storage granted by browser. Manual deletion remains possible."):
        persistence==="denied"?tr("Browserul nu a acordat protecție suplimentară. Nu șterge datele site-ului înainte de sincronizare.","Browser did not grant extra protection. Do not clear site data before syncing."):
        tr("Datele locale pot fi eliminate de browser. Sincronizează înainte de a șterge datele site-ului.","Local data may be evicted by the browser. Sync before clearing site data.");
    }
  }
  async function request(path, token, signal) {
    let response;
    try {
      response = await fetch(path, { headers: { Authorization: "Bearer " + token }, cache: "no-store", signal });
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      throw Object.assign(new Error("Connection unavailable"), { offlineNetwork: true });
    }
    if (!response.ok) throw Object.assign(new Error("Request failed"), { status: response.status });
    return response.json();
  }
  function pauseTimers(s) {
    if (!s) return;
    clearTimeout(s.timer);clearTimeout(s.periodicTimer);
    s.timer = s.periodicTimer = null;
  }
  function canSchedule(s) {
    return enabled(s) && !document.hidden && navigator.onLine && !window.OrbivyxOfflineEdit?.offline();
  }
  function planPeriodic(s) {
    if (!s) return;
    clearTimeout(s.periodicTimer);s.periodicTimer = null;
    if (!canSchedule(s) || s.pending || s.timer != null) return;
    // Measure from the latest complete copy or attempt. An error cannot cause a tight retry loop.
    const last = Math.max(s.savedAt || 0, s.lastAttemptAt || 0);
    const delay = last ? Math.max(0, SNAPSHOT_INTERVAL - (Date.now() - last)) : 0;
    s.periodicTimer = setTimeout(() => {
      s.periodicTimer = null;
      if (canSchedule(s)) void refresh(s);
    }, delay);
  }
  function schedule(s) {
    if (!s) return;
    pauseTimers(s);
    if (!canSchedule(s)) return;
    // Coalesce confirmed writes; refresh the copy sooner than the five-minute interval.
    s.timer = setTimeout(() => {s.timer=null;if(canSchedule(s))void refresh(s);}, 2200);
  }
  async function refresh(s, initial) {
    if (!enabled(s) || !navigator.onLine || window.OrbivyxOfflineEdit?.offline()) return false;
    if (s.pending) { s.dirty = true; return s.pending; }
    pauseTimers(s);
    s.lastAttemptAt = Date.now();
    const startedAt=s.lastAttemptAt;
    s.dirty = false;
    const version = s.version;
    const controller = new AbortController();
    s.controller = controller;
    const guard = () => enabled(s) && version === s.version && !controller.signal.aborted;
    const timeout = setTimeout(() => controller.abort(), 12000);
    s.error = false;
    // Defer one microtask so pending is assigned even on an immediate failure.
    s.pending = Promise.resolve().then(async () => {
      try {
        const loadCore = initial ? Promise.resolve(initial) : Promise.all([
          request("/api/courses", s.token, controller.signal),
          request("/api/notes", s.token, controller.signal),
          request("/api/tasks", s.token, controller.signal),
          request("/api/schedule", s.token, controller.signal)
        ]).then(([courses, notes, tasks, scheduleEntries]) => ({ courses, notes, tasks, scheduleEntries }));
        const [core, attendance, rules] = await Promise.all([loadCore, request("/api/attendance/v2/sessions", s.token, controller.signal),
          window.OrbivyxOfflineCampusModel?request("/api/attendance/v2/rules",s.token,controller.signal):Promise.resolve(null)]);
        if (!guard()) return false;
        const record = store.createSnapshot(s.ident, s.user, { ...core, sessions: attendance.sessions, rules:rules?.rules });
        if (!await store.write(record, guard, startedAt) || !guard()) {
          if(guard()){const existing=await store.read();if(guard()&&store.valid(existing,s.ident))s.savedAt=existing.savedAt;}
          return false;
        }
        s.savedAt = record.savedAt;
        return true;
      } catch (error) {
        if (current(s)) {
          if (error.status === 401) revoke(s.token);
          else {s.error = true;if(store.unavailable(error))disconnected();}
        }
        // Never replace a complete copy with a partial response.
        return false;
      } finally {
        clearTimeout(timeout);
        s.pending = null;
        if (current(s)) {
          if (s.dirty || version !== s.version) schedule(s);
          else planPeriodic(s);
          statusHint();
        }
      }
    });
    statusHint();
    return s.pending;
  }
  async function authenticated(token, user, initial) {
    if (!supported()) { statusHint(); return; }
    const sequence = ++generation;
    // Freeze confirmed bootstrap responses before any later edits to state.
    const confirmedInitial = initial ? structuredClone(initial) : undefined;
    if (session) { pauseTimers(session); session.controller?.abort(); session = null; }
    try {
      const ident = await store.identity(token, user.id);
      if (!ident || sequence !== generation || currentToken() !== token) return;
      if (blockedToken === token) blockedToken = null;
      const s = { token, ident, user: { id: user.id, name: user.name, language: user.language },
        savedAt: 0, lastAttemptAt: 0, timer: null, periodicTimer: null,
        version: 0, pending: null, dirty: false, error: false };
      session = s;
      // Authentication establishes the default for this session, never copies another account's data.
      store.enableDefault(ident, localStorage);
      await store.remove(record => current(s) && (record.fingerprint !== ident.fingerprint ||
        !store.valid(record, ident) || permit() !== ident.fingerprint));
      if (!current(s)) return;
      if (enabled(s)) {
        void checkPersistence();
        const record = await store.read();
        if (!current(s)) return;
        if (store.valid(record, ident)) s.savedAt = record.savedAt;
        // The four core responses are already available from bootstrap.
        refresh(s, confirmedInitial);
      }
    } catch {
      if (sequence === generation && session) session.error = true;
    } finally { statusHint(); }
  }
  function changed(method, path, token) {
    if (String(method).toUpperCase() === "GET" || !/^\/(?:courses|notes|tasks|schedule|attendance\/v2)(?:\/|\?|$)/.test(path)) return;
    // A share lookup/plan, scan preview or grading preview is not a study-data write.
    if (/^\/schedule\/shares(?:\/|$)/.test(path) && path !== "/schedule/shares/import") return;
    if (/\/preview(?:\?|$)/.test(path)) return;
    const s = session;
    if (!enabled(s) || s.token !== token) return;
    s.version++;
    s.dirty = true;
    schedule(s);
  }
  async function confirmedChange(kind,id,row,token,courseId) {
    const s=session;
    if(!enabled(s)||s.token!==token)return true;
    // Invalidate any full refresh started before the confirmed server mutation.
    s.version++;s.dirty=true;
    try{await store.patchRow(s.ident,kind,id,row,()=>enabled(s)&&s.token===token,courseId);return true;}
    catch{if(current(s))s.error=true;return false;}
    finally{if(current(s))schedule(s);}
  }
  function clearView() {
    ++viewSequence;
    clearTimeout(viewTimer);
    viewTimer = null;
    view = null;
    if (dialog.open) dialog.close();
    $("offline-content").replaceChildren();
    $("offline-owner").textContent = "";
    $("offline-copy-time").textContent = "";
  }
  function revoke(token) {
    if (!token) return;
    if (currentToken() === token) { blockedToken = token; ++viewSequence; }
    const knownFingerprint = session?.token === token ? session.ident.fingerprint :
      view?.token === token ? view.record?.fingerprint : null;
    // In a cold offline launch there is no live session object, but the
    // displayed record is already bound to this token; revoke consent immediately.
    if (view?.token === token && view.record?.fingerprint === permit()) {
      try { localStorage.removeItem(CONSENT); } catch {}
    }
    if (session?.token === token) {
      pauseTimers(session);
      session.controller?.abort();
      if (permit() === session.ident.fingerprint) {
        try { localStorage.removeItem(CONSENT); } catch {}
      }
      session = null;
    }
    ++generation;
    if (view?.token === token) clearView();
    statusHint();
    if (!supported()) return;
    // The fingerprint can also be calculated when the JWT is expired.
    void Promise.resolve(knownFingerprint || store.fingerprint(token)).then(async fingerprint => {
      if (!fingerprint) return;
      if (permit() === fingerprint) localStorage.removeItem(CONSENT);
      await store.remove(r => r.fingerprint === fingerprint && permit() !== fingerprint);
    }).catch(() => {});
  }
  async function disable(s) {
    if (!current(s) || (window.OrbivyxOfflineEdit && !window.OrbivyxOfflineEdit.beforeLogout(false))) return;
    try {
      s.disabling = true;
      // This is a device-wide privacy preference; survive logout and reload.
      localStorage.setItem(DEVICE_PREF, "off");
      localStorage.removeItem(CONSENT);
      s.version++;
      pauseTimers(s);
      s.controller?.abort();
      await store.remove(r => r.fingerprint === s.ident.fingerprint && permit() !== s.ident.fingerprint);
      s.savedAt = 0;
      s.error = false;
    } catch { s.error = true; }
    finally { s.disabling = false; statusHint(); }
  }
  $("offline-toggle").addEventListener("click", async () => {
    const s = session;
    if (!current(s) || s.disabling) return;
    if (enabled(s)) { await disable(s); return; }
    const ok = window.confirm(tr(
      "Datele de studiu vor fi stocate în browser pe acest dispozitiv, fără a fi criptate separat. La delogare copia va fi ștearsă. Activezi accesul offline?",
      "Study data will be stored in this browser on this device, without separate encryption. Signing out clears the copy. Enable offline access?"));
    if (!ok) return;
    try {
      localStorage.removeItem(DEVICE_PREF);
      if (!store.enableDefault(s.ident, localStorage)) throw new Error("Local storage unavailable");
      await window.OrbivyxOfflineEdit?.resume?.();
      void checkPersistence();
      await refresh(s);
    } catch { s.error = true; statusHint(); }
  });
  $("offline-persist")?.addEventListener("click",()=>void checkPersistence(true));
  $("offline-refresh").addEventListener("click", () => refresh(session));
  async function readCopy(token, expectedUser) {
    if (!supported() || deviceOff() || !token || token === blockedToken || token !== currentToken()) return null;
    try {
      const ident = await store.identity(token, expectedUser);
      if (!ident) {
        if (currentToken() === token && !store.identityClaims(token)) revoke(token);
        return null;
      }
      if (deviceOff() || permit() !== ident.fingerprint || currentToken() !== token) return null;
      const record = await store.read();
      if (deviceOff() || currentToken() !== token || token === blockedToken || permit() !== ident.fingerprint) return null;
      if (!store.valid(record, ident)) {
        await store.remove(r => r.fingerprint === ident.fingerprint && !store.valid(r, ident));
        return null;
      }
      return record;
    } catch { return null; }
  }
  function empty(label) { return element("p", label, "off-empty"); }
  function card(title, meta, body) {
    const item = element("article", null, "off-item");
    item.append(element("strong", title));
    if (meta) item.append(element("small", meta));
    if (body) item.append(element("p", body, "off-note-text"));
    return item;
  }
  function details(title, meta) {
    const item = element("details", null, "off-item off-details");
    const summary = element("summary");
    summary.append(element("strong", title));
    if (meta) summary.append(element("small", meta));
    item.append(summary);
    return item;
  }
  const courseName = (data, id) => data.courses.find(c => c.id === id)?.name || "";
  const dayName = day => [
    tr("Duminică", "Sunday"), tr("Luni", "Monday"), tr("Marți", "Tuesday"),
    tr("Miercuri", "Wednesday"), tr("Joi", "Thursday"), tr("Vineri", "Friday"), tr("Sâmbătă", "Saturday")
  ][day] || "—";
  function attendanceLabel(status) {
    return ({ present: tr("Prezent", "Present"), absent: tr("Absent", "Absent"), recovered: tr("Recuperat", "Recovered") })[status] || status;
  }
  function parityLabel(parity) {
    if (parity === "odd" || parity === "saptamana-impara") return tr("Săpt. impară", "Odd weeks");
    if (parity === "even" || parity === "saptamana-pare") return tr("Săpt. pară", "Even weeks");
    return "";
  }
  function renderContent() {
    const content = $("offline-content");
    content.replaceChildren();
    for (const button of $("offline-tabs").querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.offlineTab === selected));
    }
    if (view?.record && (view.record.expiresAt <= Date.now() || view.token !== currentToken() ||
        permit() !== view.record.fingerprint)) { view.record = null; localizeView(); return; }
    const data = view?.record?.data;
    if (!data) {
      content.append(empty(tr("Nu există o copie locală disponibilă. Activează accesul offline din Configurări când revii online.",
        "No local copy is available. Enable offline access in Settings once you are back online.")));
      return;
    }
    if (selected === "schedule") {
      const rows = [...data.schedule].sort((a,b) => (a.day + 6) % 7 - (b.day + 6) % 7 || a.startTime.localeCompare(b.startTime));
      let day = null;
      for (const entry of rows) {
        if (entry.day !== day) {
          day = entry.day;
          content.append(element("h3", dayName(day)));
        }
        content.append(card(entry.title || courseName(data, entry.course_id) || "—",
          [entry.startTime + " – " + entry.endTime, entry.room, entry.type, parityLabel(entry.parity)].filter(Boolean).join(" · ")));
      }
    } else if (selected === "courses") {
      for (const c of data.courses) {
        const item = details(c.name || "—", [c.professor, c.period].filter(Boolean).join(" · "));
        const grades = element("div", null, "off-sub-list");
        grades.append(element("h4", tr("Note", "Grades")));
        // Old snapshots lack weights/policy; do not guess an average from them.
        if(Object.prototype.hasOwnProperty.call(c,"gradingPolicy")&&c.categories.every(x=>Number.isFinite(x.weight))){
          try{
            const r=window.OrbivyxGrading?.calculate({gradingCategories:c.categories,gradingPolicy:c.gradingPolicy,grades:c.grades});
            if(r?.score!=null)grades.append(element("p",tr("Rezultat estimat: ","Estimated result: ")+Number(r.score.toFixed(2))+" / "+r.scaleMax,"muted"));
          }catch{}
        }
        for (const g of c.grades) grades.append(card(g.label || c.categories.find(cat => cat.id === g.categoryId)?.name || tr("Notă", "Grade"),
          (g.value ?? "—") + " / " + g.maxValue));
        if (!c.grades.length) grades.append(empty(tr("Nicio notă.", "No grades.")));
        const entries = data.attendance.filter(a => a.courseId === c.id).sort((a,b) => b.sessionDate.localeCompare(a.sessionDate));
        const att = element("div", null, "off-sub-list");
        att.append(element("h4", tr("Prezențe", "Attendance")));
        for (const a of entries) att.append(card(attendanceLabel(a.status), [a.sessionDate, a.activityType, a.startTime, a.recoveryDate].filter(Boolean).join(" · ")));
        if (!entries.length) att.append(empty(tr("Nicio prezență înregistrată.", "No attendance recorded.")));
        item.append(grades, att); content.append(item);
      }
    } else if (selected === "notes") {
      for (const n of [...data.notes].sort((a,b) => b.updated_at.localeCompare(a.updated_at))) {
        const item = details(n.title || tr("Fără titlu", "Untitled"), courseName(data, n.course_id));
        item.append(element("p", n.content || "—", "off-note-text"));
        content.append(item);
      }
    } else if (selected === "tasks") {
      for (const task of [...data.tasks].sort((a,b) => Number(a.status === "done") - Number(b.status === "done") || a.due.localeCompare(b.due))) {
        content.append(card(task.title, [courseName(data, task.course_id), task.due,
          task.status === "done" ? tr("Finalizat", "Done") : tr("De făcut", "To do")].filter(Boolean).join(" · ")));
      }
    }
    if (!content.childElementCount) content.append(empty(tr("Nu există date.", "No data.")));
  }
  function localizeView() {
    if (!view) return;
    if (view.record && (view.record.expiresAt <= Date.now() ||
        view.token !== currentToken() || permit() !== view.record.fingerprint)) {
      view.record = null;
    }
    $("offline-heading").textContent = tr("Mod offline", "Offline mode");
    $("offline-badge").textContent = tr("Doar consultare", "Read only");
    $("offline-owner").textContent = view.record?.user?.name || "";
    $("offline-copy-time").textContent = view.record
      ? tr("Ultima copie: ", "Last copy: ") + formatDate(view.record.savedAt)
      : tr("Copie indisponibilă", "Copy unavailable");
    $("offline-connection").textContent = navigator.onLine
      ? tr("Reconectează-te pentru a reveni la aplicație.", "Reconnect to return to the app.")
      : tr("Copia locală este disponibilă pentru consultare. Reconectarea se încearcă automat.", "The local copy is read-only. Reconnection is automatic.");
    $("offline-tabs").hidden = !view.record;
    const labels = [tr("Orar", "Schedule"), tr("Materii", "Courses"), tr("Notițe", "Notes"), tr("Taskuri", "Tasks")];
    Array.from($("offline-tabs").querySelectorAll("button")).forEach((b,i) => { b.textContent = labels[i]; });
    $("offline-reconnect").textContent = tr("Reconectează", "Reconnect");
    $("offline-logout").textContent = tr("Delogare", "Sign out");
    const recovery=window.OrbivyxOfflineEdit?.recoveryStatus?.();
    const coldHint=view.record&&recovery?(recovery.error||!recovery.ready
      ?tr("Copia a fost deschisă, dar modificările în așteptare nu au putut fi verificate. Reconectează-te.","The copy opened, but pending changes could not be checked. Reconnect.")
      :recovery.count?tr(recovery.count+(recovery.count===1?" modificare păstrată local":" modificări păstrate local")+" · sincronizare după reconectare.",recovery.count+(recovery.count===1?" change kept locally":" changes kept locally")+" · sync after reconnecting."):""):"";
    $("offline-draft-hint").hidden = view.cold&&!coldHint;
    $("offline-draft-hint").textContent = view.cold?coldHint:tr("Pagina deschisă rămâne în spate. După reconectare, verifică modificările nesalvate.",
      "Your open page is preserved underneath. Check unsaved changes after reconnecting.");
    renderContent();
  }
  async function openFallback(token, expectedUser, cold = true) {
    if (!token || token === blockedToken || token !== currentToken()) return false;
    const sequence = ++viewSequence;
    const record = await readCopy(token, expectedUser);
    if (sequence !== viewSequence || token === blockedToken || currentToken() !== token) return false;
    if (!record && cold) return false;
    view = { token, record, cold, expectedUser };
    if(record && window.OrbivyxOfflineEdit){
      await window.OrbivyxOfflineEdit.attach(token,record.owner,false,true);
      if(sequence!==viewSequence||token!==currentToken())return false;
      window.OrbivyxOfflineEdit.overlaySnapshot(record.data);
    }
    clearTimeout(viewTimer);
    if (record) viewTimer = setTimeout(() => {
      if (view?.record === record) { view.record = null; localizeView(); }
      void store.remove(r => r.fingerprint === record.fingerprint && r.expiresAt <= Date.now()).catch(() => {});
    }, Math.max(0, record.expiresAt - Date.now()));
    selected = "schedule";
    localizeView();
    if (!dialog.open) dialog.showModal();
    return true;
  }
  function disconnected() {
    pauseTimers(session);
    window.OrbivyxOfflineEdit?.disconnect();
  }
  function connected(){
    if(enabled(session))refresh(session);
  }
  $("offline-tabs").addEventListener("click", event => {
    const a = event.target.closest("button[data-offline-tab]");
    if (a) { selected = a.dataset.offlineTab; renderContent(); }
  });
  dialog.addEventListener("cancel", event => event.preventDefault());
  $("offline-reconnect").addEventListener("click", async () => {
    const active = view;
    if (!active || active.token !== currentToken()) return;
    if(window.OrbivyxOfflineEdit && active.record){
      await window.OrbivyxOfflineEdit.reconnect();return;
    }
    const button = $("offline-reconnect");
    button.disabled = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const result = await request("/auth/me", active.token, controller.signal);
      const identity = await store.identity(active.token, result.user?.id);
      if (view !== active || currentToken() !== active.token) return;
      if (!result.user?.id || !identity || (active.expectedUser && active.expectedUser !== result.user.id))
        throw Object.assign(new Error("Invalid session"), { status: 401 });
      if (active.cold) window.location.reload();
      else {
        clearView();
        if (enabled(session)) refresh(session);
      }
    } catch (error) {
      if (view !== active) return;
      if (error.status === 401 || error.status === 403) {
        // Explicit denial never falls back to private cached data.
        window.logout(true);
      } else {
        $("offline-connection").textContent = tr("Serverul nu este disponibil momentan. Încearcă din nou.",
          "The server is currently unavailable. Try again.");
      }
    } finally { clearTimeout(timeout); button.disabled = false; }
  });
  $("offline-logout").addEventListener("click", () => window.logout());
  window.addEventListener("offline", () => { statusHint(); disconnected(); });
  window.addEventListener("online", () => {
    statusHint();
    if (view) localizeView();
    if(!window.OrbivyxOfflineEdit && enabled(session)) refresh(session);
  });
  window.addEventListener("storage", event => {
    if (event.key === TOKEN && event.oldValue !== event.newValue) {
      revoke(event.oldValue);
      clearView();
      $("app")?.classList.add("hidden");
      // A different account must never inherit the old page or offline view.
      window.location.reload();
    }
    if (event.key === CONSENT || event.key === DEVICE_PREF) {
      if (session && !enabled(session)) {
        session.version++;
        pauseTimers(session);
        session.controller?.abort();
        session.savedAt = 0;
      } else if (session && enabled(session)) {
        planPeriodic(session);
      }
      if (view && event.oldValue !== event.newValue) {
        view.record = null;
        localizeView();
      }
      statusHint();
    }
  });
  if (navigator.serviceWorker) {
    const worker = navigator.serviceWorker;
    const ask = () => worker.controller?.postMessage({ type: "ORBIVYX_SHELL_VERSION" });
    worker.addEventListener("controllerchange", () => { shellReady = false; statusHint(); ask(); });
    worker.addEventListener("message", event => {
      if (event.source === worker.controller && event.data?.type === "ORBIVYX_SHELL_VERSION") {
        shellReady = event.data.release === "market-35.2.1";
        statusHint();
      }
    });
    ask();
  }
  document.addEventListener("visibilitychange", () => {
    const s = session;
    if (document.hidden) { pauseTimers(s); return; }
    if (view) localizeView();
    if (s && s.dirty) schedule(s);
    else planPeriodic(s);
  });
  new MutationObserver(() => { statusHint(); if (view) localizeView(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  statusHint();
  window.OrbivyxOffline = Object.freeze({ authenticated, changed, confirmedChange, readCopy, revoke, openFallback, unavailable: store.unavailable, disconnected, connected });
})();
