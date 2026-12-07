/* Lift Log: a small offline workout logger. All data stays in this browser (localStorage). */
"use strict";

const STORE_KEY = "liftlog.v1";
const $app = document.getElementById("app");
const $title = document.getElementById("page-title");

// ---------- storage ----------
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY));
    if (d && Array.isArray(d.sessions)) return d;
  } catch (e) {
    /* fall through */
  }
  return { sessions: [], current: null, settings: { gym: "" } };
}
let db = load();
function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(db));
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

// ---------- helpers ----------
const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const todayISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const norm = (s) =>
  String(s || "")
    .trim()
    .toLowerCase();
const fmtDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: y !== new Date().getFullYear() ? "numeric" : undefined,
  });
};
const num = (v) =>
  v === "" || v == null || isNaN(Number(v)) ? null : Number(v);
function sortedSessions() {
  return [...db.sessions].sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : 0,
  );
}
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 2200);
}

/** "8, 6 @ 150" or "8 @ 150→100, 6 @ 140" */
function fmtSets(sets) {
  if (!sets || !sets.length) return "";
  const w = (s) =>
    s.weight == null
      ? "BW"
      : s.weight + (s.drops && s.drops.length ? "→" + s.drops.join("→") : "");
  const sameW = sets.every((s) => w(s) === w(sets[0]));
  const r = (s) => (s.reps == null ? "?" : s.reps);
  if (sameW) {
    const reps = sets.map(r).join(", ");
    return sets[0].weight == null && !(sets[0].drops || []).length
      ? `${reps} reps`
      : `${reps} @ ${w(sets[0])}`;
  }
  return sets.map((s) => `${r(s)} @ ${w(s)}`).join(", ");
}

/** Most recent logged entry for an exercise name, skipping a session id. */
function lastFor(name, skipId) {
  const n = norm(name);
  for (const s of sortedSessions()) {
    if (s.id === skipId) continue;
    const ex = s.exercises.find((e) => norm(e.name) === n);
    if (ex) return { date: s.date, ex };
  }
  return null;
}
function allExerciseNames() {
  const count = new Map();
  for (const s of db.sessions)
    for (const e of s.exercises) {
      const k = e.name.trim();
      count.set(k, (count.get(k) || 0) + 1);
    }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
}
/** Workout types you do most, from the last 40 workouts. */
function recentTitles() {
  const c = new Map();
  for (const s of sortedSessions().slice(0, 40)) {
    const t = norm(s.title);
    if (!t) continue;
    c.set(t, (c.get(t) || 0) + 1);
  }
  return [...c.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map((e) => e[0]);
}
function lastSessionTitled(title) {
  return sortedSessions().find((s) => norm(s.title) === norm(title)) || null;
}

// ---------- workout actions ----------
function blankSet(prev) {
  return {
    reps: null,
    weight: prev ? prev.weight : null,
    drops: [],
    done: false,
  };
}
function startWorkout(title) {
  const base = title ? lastSessionTitled(title) : null;
  db.current = {
    id: uid(),
    date: todayISO(),
    title: title || "",
    gym: db.settings.gym || (base && base.gym) || "",
    exercises: base
      ? base.exercises.map((e) => ({
          name: e.name,
          attachment: e.attachment || "",
          notes: "",
          sets: e.sets.map(() => ({
            reps: null,
            weight: null,
            drops: [],
            done: false,
          })),
        }))
      : [],
    editing: false,
  };
  save();
  location.hash = "#/workout";
}
function editSession(id) {
  const s = db.sessions.find((x) => x.id === id);
  if (!s) return;
  db.current = JSON.parse(JSON.stringify(s));
  db.current.editing = true;
  db.current.exercises.forEach((e) => e.sets.forEach((st) => (st.done = true)));
  save();
  location.hash = "#/workout";
}
function finishWorkout() {
  const c = db.current;
  const exercises = c.exercises
    .map((e) => ({
      name: e.name.trim(),
      attachment: e.attachment || "",
      notes: (e.notes || "").trim(),
      sets: e.sets
        .filter((s) => s.reps != null || s.weight != null)
        .map((s) => ({
          reps: s.reps,
          weight: s.weight,
          drops: (s.drops || []).filter((d) => d != null),
        })),
    }))
    .filter((e) => e.name && e.sets.length);
  if (!exercises.length) {
    toast("Log at least one set first");
    return;
  }
  const session = {
    id: c.id,
    date: c.date,
    title: c.title.trim(),
    gym: (c.gym || "").trim(),
    exercises,
  };
  const i = db.sessions.findIndex((s) => s.id === c.id);
  if (i >= 0) db.sessions[i] = session;
  else db.sessions.push(session);
  if (session.gym) db.settings.gym = session.gym;
  db.current = null;
  save();
  toast("Workout saved");
  location.hash = "#/session/" + session.id;
}

// ---------- views ----------
function setTab(tab, title) {
  document
    .querySelectorAll(".tabs a")
    .forEach((a) => a.classList.toggle("active", a.dataset.tab === tab));
  $title.textContent = title;
}

function viewHome() {
  setTab("home", "Lift Log");
  const titles = recentTitles();
  const c = db.current;
  let html = "";
  if (c) {
    const logged = c.exercises.reduce(
      (n, e) => n + e.sets.filter((s) => s.reps != null).length,
      0,
    );
    html += `<div class="card"><div class="row between"><div><div class="ex-name" style="text-transform:capitalize">${esc(c.title || "Workout")} in progress</div>
      <div class="muted small">${logged} sets logged</div></div><a class="btn primary" href="#/workout">Resume</a></div></div>`;
  }
  html += `<h2>Start a workout</h2>`;
  if (titles.length) {
    html +=
      `<div class="split-btns">` +
      titles
        .map((t) => {
          const last = lastSessionTitled(t);
          return `<button data-start="${esc(t)}">${esc(t)}<span class="sub">Last: ${esc(fmtDate(last.date))}</span></button>`;
        })
        .join("") +
      `</div>`;
  }
  html += `<div class="row" style="margin-top:10px"><input id="new-title" placeholder="Other workout (e.g. shoulders)" autocomplete="off"><button id="start-new">Start</button></div>`;
  const recent = sortedSessions().slice(0, 5);
  html += `<h2>Recent</h2>`;
  html += recent.length
    ? `<div class="card">${recent.map(sessionListItem).join("")}</div>`
    : `<div class="empty">No workouts yet. Import your history in Settings, or start one above.</div>`;
  $app.innerHTML = html;
  $app
    .querySelectorAll("[data-start]")
    .forEach((b) =>
      b.addEventListener("click", () =>
        confirmReplace(() => startWorkout(b.dataset.start)),
      ),
    );
  $app.querySelector("#start-new").addEventListener("click", () => {
    const t = $app.querySelector("#new-title").value.trim();
    confirmReplace(() => startWorkout(t));
  });
}
function confirmReplace(fn) {
  if (
    db.current &&
    !confirm("You have a workout in progress. Discard it and start a new one?")
  )
    return;
  fn();
}
function sessionListItem(s) {
  const n = s.exercises.length;
  return `<a class="list-item" href="#/session/${esc(s.id)}"><div class="row between"><span class="t">${esc(s.title || "Workout")}</span>
    <span class="muted small">${esc(fmtDate(s.date))}</span></div>
    <div class="muted small">${n} exercise${n === 1 ? "" : "s"}${s.gym ? " · " + esc(s.gym) : ""}</div></a>`;
}

function viewWorkout() {
  const c = db.current;
  if (!c) {
    location.hash = "#/";
    return;
  }
  setTab("home", c.editing ? "Edit workout" : "Workout");
  const names = allExerciseNames();
  let html = `<div class="card grid2">
      <div><label for="w-title">Workout</label><input id="w-title" value="${esc(c.title)}" placeholder="push, pull, legs…"></div>
      <div><label for="w-date">Date</label><input id="w-date" type="date" value="${esc(c.date)}"></div>
      <div style="grid-column:1/-1"><label for="w-gym">Gym</label><input id="w-gym" value="${esc(c.gym)}" placeholder="Optional" list="gym-list"></div>
    </div>
    <datalist id="gym-list">${[...new Set(db.sessions.map((s) => s.gym).filter(Boolean))].map((g) => `<option value="${esc(g)}">`).join("")}</datalist>
    <datalist id="ex-list">${names.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>`;
  c.exercises.forEach((e, i) => {
    html += exerciseCard(e, i, c.id);
  });
  html += `<div class="card"><label for="add-ex">Add exercise</label><div class="row">
      <input id="add-ex" list="ex-list" placeholder="Search your exercises" autocomplete="off"><button id="add-ex-btn">Add</button></div></div>
    <div class="sticky-bottom"><button class="good block" id="finish">${c.editing ? "Save changes" : "Finish workout"}</button></div>
    <button class="danger block" id="discard">${c.editing ? "Cancel editing" : "Discard workout"}</button>`;
  $app.innerHTML = html;
  bindWorkout();
}

function exerciseCard(e, i, sessionId) {
  const last = lastFor(e.name, sessionId);
  const lastSets = last ? last.ex.sets : [];
  let h = `<div class="card" data-ex="${i}"><div class="ex-head"><div>
      <div class="ex-name">${esc(e.name)}${e.attachment ? ` <span class="pill">${esc(e.attachment)}</span>` : ""}</div>
      <div class="last">${last ? `Last (${esc(fmtDate(last.date))}): ${esc(fmtSets(lastSets))}` : "First time logging this"}</div>
    </div><button class="icon" data-act="menu" aria-label="More options">⋯</button></div>
    <div class="set-labels"><span>Set</span><span>Weight</span><span>Reps</span><span></span></div>`;
  e.sets.forEach((s, j) => {
    const ls = lastSets[j] || lastSets[lastSets.length - 1] || {};
    h += `<div class="set${s.done ? " done" : ""}" data-set="${j}">
        <span class="num">${j + 1}</span>
        <input inputmode="decimal" data-f="weight" value="${s.weight ?? ""}" placeholder="${ls.weight ?? "BW"}" aria-label="Set ${j + 1} weight">
        <input inputmode="numeric" data-f="reps" value="${s.reps ?? ""}" placeholder="${ls.reps ?? ""}" aria-label="Set ${j + 1} reps">
        <button class="icon" data-act="done" aria-label="Fill from last time">${s.done ? "✓" : "↺"}</button>
      </div>`;
    (s.drops || []).forEach((d, k) => {
      h += `<div class="drop" data-set="${j}" data-drop="${k}"><span class="tag">drop</span>
        <input inputmode="decimal" data-f="drop" value="${d ?? ""}" placeholder="${(ls.drops || [])[k] ?? ""}" aria-label="Drop weight">
        <span></span><button class="icon" data-act="rm-drop" aria-label="Remove drop">×</button></div>`;
    });
  });
  h += `<div class="ex-actions"><button data-act="add-set">+ Set</button><button data-act="add-drop">+ Drop</button>
      <button data-act="rm-set">− Set</button></div>`;
  if (e.showMenu) {
    h += `<div class="note"><label>Note</label><input data-f="notes" value="${esc(e.notes || "")}" placeholder="e.g. strapped, assisted"></div>
      <div class="ex-actions"><button data-act="up">Move up</button><button data-act="down">Move down</button>
      <button class="danger" data-act="remove">Remove exercise</button></div>`;
  }
  return h + `</div>`;
}

function bindWorkout() {
  const c = db.current;
  const rerender = () => {
    save();
    const y = window.scrollY;
    viewWorkout();
    window.scrollTo(0, y);
  };
  $app.querySelector("#w-title").addEventListener("input", (ev) => {
    c.title = ev.target.value;
    save();
  });
  $app.querySelector("#w-date").addEventListener("change", (ev) => {
    c.date = ev.target.value || todayISO();
    save();
  });
  $app.querySelector("#w-gym").addEventListener("input", (ev) => {
    c.gym = ev.target.value;
    save();
  });

  $app.querySelectorAll("[data-ex]").forEach((card) => {
    const e = c.exercises[Number(card.dataset.ex)];
    card.addEventListener("input", (ev) => {
      const f = ev.target.dataset.f;
      if (!f) return;
      if (f === "notes") {
        e.notes = ev.target.value;
        save();
        return;
      }
      const row = ev.target.closest("[data-set]");
      const s = e.sets[Number(row.dataset.set)];
      if (f === "drop")
        s.drops[Number(row.dataset.drop)] = num(ev.target.value);
      else s[f] = num(ev.target.value);
      if (f === "reps") {
        s.done = s.reps != null;
        row.classList.toggle("done", s.done);
        const b = row.querySelector('[data-act="done"]');
        if (b) b.textContent = s.done ? "✓" : "↺";
      }
      save();
    });
    card.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-act]");
      if (!btn) return;
      const act = btn.dataset.act;
      const idx = Number(card.dataset.ex);
      const last = lastFor(e.name, c.id);
      const lastSets = last ? last.ex.sets : [];
      if (act === "done") {
        // Fill blanks from last time, so a repeat of last session is one tap per set.
        const j = Number(btn.closest("[data-set]").dataset.set);
        const s = e.sets[j];
        const ls = lastSets[j] || lastSets[lastSets.length - 1] || {};
        if (s.weight == null && ls.weight != null) s.weight = ls.weight;
        if (s.reps == null && ls.reps != null) s.reps = ls.reps;
        if ((!s.drops || !s.drops.length) && ls.drops && ls.drops.length)
          s.drops = [...ls.drops];
        s.done = s.reps != null;
      } else if (act === "add-set") {
        e.sets.push(blankSet(e.sets[e.sets.length - 1]));
      } else if (act === "rm-set") {
        if (e.sets.length > 1) e.sets.pop();
      } else if (act === "add-drop") {
        const s = e.sets[e.sets.length - 1];
        s.drops = s.drops || [];
        s.drops.push(null);
      } else if (act === "rm-drop") {
        const row = btn.closest("[data-set]");
        e.sets[Number(row.dataset.set)].drops.splice(
          Number(row.dataset.drop),
          1,
        );
      } else if (act === "menu") {
        e.showMenu = !e.showMenu;
      } else if (act === "up" && idx > 0) {
        [c.exercises[idx - 1], c.exercises[idx]] = [
          c.exercises[idx],
          c.exercises[idx - 1],
        ];
      } else if (act === "down" && idx < c.exercises.length - 1) {
        [c.exercises[idx + 1], c.exercises[idx]] = [
          c.exercises[idx],
          c.exercises[idx + 1],
        ];
      } else if (act === "remove") {
        c.exercises.splice(idx, 1);
      }
      rerender();
    });
  });

  const addEx = () => {
    const inp = $app.querySelector("#add-ex");
    const typed = inp.value.trim();
    if (!typed) return;
    const known = allExerciseNames().find((n) => norm(n) === norm(typed));
    const name = known || typed;
    const last = lastFor(name, c.id);
    const n = last ? last.ex.sets.length : 2;
    c.exercises.push({
      name,
      attachment: last ? last.ex.attachment || "" : "",
      notes: "",
      sets: Array.from({ length: n }, () => blankSet()),
    });
    rerender();
  };
  $app.querySelector("#add-ex-btn").addEventListener("click", addEx);
  $app.querySelector("#add-ex").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") addEx();
  });
  $app.querySelector("#finish").addEventListener("click", finishWorkout);
  $app.querySelector("#discard").addEventListener("click", () => {
    const msg = c.editing
      ? "Stop editing? Your changes will be lost."
      : "Discard this workout?";
    if (!confirm(msg)) return;
    db.current = null;
    save();
    location.hash = "#/";
  });
}

function viewHistory() {
  setTab("history", "History");
  const all = sortedSessions();
  if (!all.length) {
    $app.innerHTML = `<div class="empty">No workouts yet.</div>`;
    return;
  }
  let html = `<input id="hist-search" placeholder="Search workouts or exercises" autocomplete="off" style="margin-bottom:8px">`;
  html += `<div id="hist-list"></div>`;
  $app.innerHTML = html;
  let limit = 100; // render in pages so long histories stay fast
  const render = (q) => {
    const nq = norm(q);
    const list = nq
      ? all.filter(
          (s) =>
            norm(s.title).includes(nq) ||
            s.exercises.some((e) => norm(e.name).includes(nq)),
        )
      : all;
    let out = "";
    let month = "";
    for (const s of list.slice(0, limit)) {
      const m = s.date.slice(0, 7);
      if (m !== month) {
        if (month) out += `</div>`;
        month = m;
        const [y, mo] = m.split("-").map(Number);
        out += `<h2>${new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h2><div class="card">`;
      }
      out += sessionListItem(s);
    }
    if (month) out += `</div>`;
    if (list.length > limit) {
      out += `<button class="block" id="more">Show older workouts (${list.length - limit} more)</button>`;
    }
    $app.querySelector("#hist-list").innerHTML =
      out || `<div class="empty">No matches.</div>`;
    const more = $app.querySelector("#more");
    if (more) {
      more.addEventListener("click", () => {
        limit += 100;
        render(q);
      });
    }
  };
  render("");
  $app
    .querySelector("#hist-search")
    .addEventListener("input", (ev) => {
      limit = 100;
      render(ev.target.value);
    });
}

function viewSession(id) {
  const s = db.sessions.find((x) => x.id === id);
  if (!s) {
    location.hash = "#/history";
    return;
  }
  setTab(
    "history",
    s.title ? s.title[0].toUpperCase() + s.title.slice(1) : "Workout",
  );
  let html = `<div class="muted" style="margin-bottom:10px">${esc(fmtDate(s.date))}${s.gym ? " · " + esc(s.gym) : ""}</div><div class="card">`;
  for (const e of s.exercises) {
    html += `<div class="session-ex"><div class="row between"><strong>${esc(e.name)}</strong>${e.attachment ? `<span class="pill">${esc(e.attachment)}</span>` : ""}</div>
      <div class="muted small">${esc(fmtSets(e.sets))}${e.notes ? " · " + esc(e.notes) : ""}</div></div>`;
  }
  html += `</div><div class="grid2"><button id="edit">Edit</button><button class="danger" id="del">Delete</button></div>`;
  $app.innerHTML = html;
  $app
    .querySelector("#edit")
    .addEventListener("click", () => confirmReplace(() => editSession(id)));
  $app.querySelector("#del").addEventListener("click", () => {
    if (!confirm("Delete this workout? This cannot be undone.")) return;
    db.sessions = db.sessions.filter((x) => x.id !== id);
    save();
    toast("Deleted");
    location.hash = "#/history";
  });
}

// ---------- import / export ----------
/** Accepts the app's own export, or the converted Notes history (lift-log-history.json). */
function importData(obj) {
  const src = Array.isArray(obj) ? obj : obj.sessions;
  if (!Array.isArray(src)) throw new Error("No workouts found in that file");
  const key = (s) => s.date + "|" + norm(s.title);
  const have = new Set(db.sessions.map(key));
  let added = 0;
  for (const s of src) {
    const session = {
      id: s.id && typeof s.id === "string" ? s.id : uid(),
      date: String(s.date).slice(0, 10),
      title: s.title || "",
      gym: s.gym_inferred || s.gym || "",
      exercises: (s.exercises || [])
        .map((e) => ({
          name: e.canonical || e.name,
          attachment: e.attachment || "",
          notes: e.notes || "",
          sets: (e.sets || []).map((st) => ({
            reps: num(st.reps),
            weight: num(st.weight),
            drops: (st.drops || []).map(num).filter((d) => d != null),
          })),
        }))
        .filter((e) => e.name),
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(session.date) || have.has(key(session)))
      continue;
    if (db.sessions.some((x) => x.id === session.id)) session.id = uid();
    db.sessions.push(session);
    have.add(key(session));
    added++;
  }
  save();
  return added;
}
function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function toCSV() {
  const q = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const rows = [
    [
      "date",
      "workout",
      "gym",
      "exercise",
      "attachment",
      "set",
      "reps",
      "weight",
      "drops",
      "notes",
    ],
  ];
  for (const s of [...db.sessions].sort((a, b) => (a.date > b.date ? 1 : -1))) {
    for (const e of s.exercises)
      e.sets.forEach((st, i) =>
        rows.push([
          s.date,
          s.title,
          s.gym,
          e.name,
          e.attachment,
          i + 1,
          st.reps,
          st.weight,
          (st.drops || []).join(";"),
          e.notes,
        ]),
      );
  }
  return rows.map((r) => r.map(q).join(",")).join("\n");
}

function viewSettings() {
  setTab("settings", "Settings");
  const sets = db.sessions.reduce(
    (n, s) => n + s.exercises.reduce((m, e) => m + e.sets.length, 0),
    0,
  );
  $app.innerHTML = `
    <h2>Your data</h2>
    <div class="card"><div>${db.sessions.length} workouts · ${sets} sets</div>
      <div class="muted small">Stored only on this device. Export a backup now and then.</div></div>
    <div class="grid2"><button id="exp-json">Export backup</button><button id="exp-csv">Export CSV</button></div>
    <h2>Import</h2>
    <div class="card"><label for="imp">Import a backup or your converted Notes history (.json)</label>
      <input id="imp" type="file" accept=".json,application/json">
      <div class="muted small" style="margin-top:6px">Workouts already here (same date and name) are skipped.</div></div>
    <h2>Default gym</h2>
    <div class="card"><input id="gym" value="${esc(db.settings.gym || "")}" placeholder="Used for new workouts"></div>
    <h2>Danger zone</h2>
    <button class="danger block" id="wipe">Delete all data on this device</button>
    <p class="muted small" style="text-align:center;margin-top:24px">Lift Log · works offline</p>`;
  $app.querySelector("#exp-json").addEventListener("click", () =>
    download(
      `lift-log-backup-${todayISO()}.json`,
      JSON.stringify({
        app: "lift-log",
        version: 1,
        exported: new Date().toISOString(),
        sessions: db.sessions,
      }),
      "application/json",
    ),
  );
  $app
    .querySelector("#exp-csv")
    .addEventListener("click", () =>
      download(`lift-log-${todayISO()}.csv`, toCSV(), "text/csv"),
    );
  $app.querySelector("#imp").addEventListener("change", async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    try {
      const n = importData(JSON.parse(await f.text()));
      toast(`Imported ${n} workouts`);
      viewSettings();
    } catch (e) {
      toast("Import failed: " + e.message);
    }
  });
  $app.querySelector("#gym").addEventListener("input", (ev) => {
    db.settings.gym = ev.target.value;
    save();
  });
  $app.querySelector("#wipe").addEventListener("click", () => {
    if (
      !confirm(
        "Delete every workout on this device? Export a backup first if you want to keep them.",
      )
    )
      return;
    db = { sessions: [], current: null, settings: { gym: "" } };
    save();
    viewSettings();
    toast("All data deleted");
  });
}

// ---------- router ----------
function route() {
  const h = location.hash.replace(/^#/, "") || "/";
  window.scrollTo(0, 0);
  if (h === "/workout") return viewWorkout();
  if (h === "/history") return viewHistory();
  if (h === "/settings") return viewSettings();
  if (h.startsWith("/session/"))
    return viewSession(decodeURIComponent(h.slice(9)));
  return viewHome();
}
window.addEventListener("hashchange", route);
route();

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
