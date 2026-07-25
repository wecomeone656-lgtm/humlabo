/* Demoläge: samma API som data.js men lagrar lokalt i telefonen (localStorage).
   Gör att exakt samma App.jsx kan köras utan Supabase. */
const KEY = "humans-demo-v2";
const mem = {};
let ls = null;
try { localStorage.setItem("__t", "1"); localStorage.removeItem("__t"); ls = localStorage; } catch (e) { ls = null; }

const DEFAULT_ENTITIES = [
  { code: "R1", label: "R1", kind: "client", color: "#3E6E93", active: true, sort: 1 },
  { code: "R2", label: "R2", kind: "client", color: "#4E8A5A", active: true, sort: 2 },
  { code: "R3", label: "R3", kind: "client", color: "#7B5EA7", active: true, sort: 3 },
  { code: "R4", label: "R4", kind: "client", color: "#B85C79", active: true, sort: 4 },
  { code: "R5", label: "R5", kind: "client", color: "#2E8C8C", active: true, sort: 5 },
  { code: "R6", label: "R6", kind: "client", color: "#C25B4E", active: true, sort: 6 },
  { code: "BIL", label: "Bilen", kind: "vehicle", color: "#4A4E57", active: true, sort: 10 },
];

const blank = () => ({ activities: [], staff: [], assignments: {}, handovers: {}, colors: null, org: "Nyby gruppbostad", entities: DEFAULT_ENTITIES.map((e) => ({ ...e })) });

function readState() {
  try {
    const raw = ls ? ls.getItem(KEY) : mem[KEY];
    if (!raw) return blank();
    const s = JSON.parse(raw);
    return { ...blank(), ...s, entities: s.entities && s.entities.length ? s.entities : blank().entities };
  } catch (e) { return blank(); }
}
function writeState(s) {
  const raw = JSON.stringify(s);
  if (ls) ls.setItem(KEY, raw); else mem[KEY] = raw;
}
const mut = (fn) => { const s = readState(); fn(s); writeState(s); };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export async function loadAll() { return readState(); }
export function subscribe() { return () => {}; }

export async function insertActivity(a) { mut((s) => s.activities.push({ ...a, id: newId(), completions: a.completions || {} })); }
export async function updateActivity(id, a) {
  mut((s) => { s.activities = s.activities.map((x) => (x.id === id ? { ...x, ...a, id, completions: x.completions || {} } : x)); });
}
export async function deleteActivity(id) { mut((s) => { s.activities = s.activities.filter((x) => x.id !== id); }); }

export async function sign(activityId, dateKey, code, at, note) {
  mut((s) => { const a = s.activities.find((x) => x.id === activityId); if (a) { a.completions = a.completions || {}; a.completions[dateKey] = { code, at, ...(note ? { note } : {}) }; } });
}
export async function unsign(activityId, dateKey) {
  mut((s) => { const a = s.activities.find((x) => x.id === activityId); if (a && a.completions) delete a.completions[dateKey]; });
}
export async function setNote(activityId, dateKey, note) {
  mut((s) => { const c = s.activities.find((x) => x.id === activityId)?.completions?.[dateKey]; if (c) { if (note) c.note = note; else delete c.note; } });
}

export async function addStaff(code, name, demo = false) { mut((s) => { if (!s.staff.find((x) => x.code === code)) s.staff.push({ code, name, demo }); }); }
export async function removeStaff(code) { mut((s) => { s.staff = s.staff.filter((x) => x.code !== code); }); }

export async function upsertAssignment(rec, dateKey) {
  mut((s) => {
    const list = s.assignments[dateKey] || (s.assignments[dateKey] = []);
    const r = { ...rec, id: rec.id || newId() };
    const i = list.findIndex((x) => x.id === r.id);
    if (i >= 0) list[i] = r; else list.push(r);
  });
}
export async function deleteAssignment(id) {
  mut((s) => { for (const k of Object.keys(s.assignments)) s.assignments[k] = s.assignments[k].filter((x) => x.id !== id); });
}

export async function addHandover(dateKey, code, at, text) {
  mut((s) => { (s.handovers[dateKey] || (s.handovers[dateKey] = [])).push({ id: newId(), code, at, text, created: new Date().toISOString() }); });
}
export async function deleteHandover(id) {
  mut((s) => { for (const k of Object.keys(s.handovers)) s.handovers[k] = s.handovers[k].filter((x) => x.id !== id); });
}

export async function saveColors(colors) { mut((s) => { s.colors = colors; }); }
export async function upsertEntity(e) {
  mut((s) => { const i = s.entities.findIndex((x) => x.code === e.code); if (i >= 0) s.entities[i] = { ...s.entities[i], ...e }; else s.entities.push({ sort: s.entities.length + 1, ...e }); });
}

export async function seedDemo(activityRows, completionRows, staffRows) {
  mut((s) => {
    (staffRows || []).forEach((r) => { if (!s.staff.find((x) => x.code === r.code)) s.staff.push(r); });
    const byKey = {};
    activityRows.forEach((a) => {
      const row = { ...a, id: newId(), completions: {} };
      byKey[a.title + "|" + a.entity + "|" + a.date] = row;
      s.activities.push(row);
    });
    (completionRows || []).forEach((c) => {
      const row = byKey[c.key];
      if (row) row.completions[c.date_key] = { code: c.code, at: c.at };
    });
  });
}
export async function clearDemo() {
  mut((s) => { s.activities = s.activities.filter((a) => !a.demo); s.staff = s.staff.filter((x) => !x.demo); });
}

export async function saveOrg(name) { mut((s) => { s.org = name; }); }

export async function restoreActivity(a) {
  mut((s) => { if (!s.activities.find((x) => x.id === a.id)) s.activities.push(JSON.parse(JSON.stringify(a))); });
}

export async function upsertStaff(st) {
  mut((s) => {
    const i = s.staff.findIndex((x) => x.code === st.code);
    if (i >= 0) s.staff[i] = { ...s.staff[i], ...st };
    else s.staff.push({ demo: false, ...st });
  });
}
