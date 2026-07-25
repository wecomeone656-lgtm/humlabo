import { supabase } from "./supabase.js";

/* ---------- Mappning DB <-> app ---------- */
const actFromRow = (r, compsByAct) => ({
  id: r.id,
  title: r.title,
  entity: r.entity,
  date: r.date,
  timeStart: r.time_start || "",
  timeEnd: r.time_end || "",
  repeat: r.repeat || "once",
  days: r.days || [],
  hur: r.hur || "",
  ansvarig: r.ansvarig || "",
  transport: r.transport === "bil" ? "BIL" : (r.transport || "ingen"),
  ibic: r.ibic || "",
  demo: !!r.demo,
  completions: compsByAct[r.id] || {},
});

const actToRow = (a) => ({
  title: a.title,
  entity: a.entity,
  date: a.date,
  time_start: a.timeStart || "",
  time_end: a.timeEnd || "",
  repeat: a.repeat || "once",
  days: a.days || [],
  hur: a.hur || "",
  ansvarig: a.ansvarig || "",
  transport: a.transport || "ingen",
  ibic: a.ibic || "",
  demo: !!a.demo,
});

/* ---------- Hämta allt ---------- */
export async function loadAll() {
  const [acts, comps, staff, asgn, hov, settings, ents] = await Promise.all([
    supabase.from("activities").select("*").order("created_at"),
    supabase.from("completions").select("*"),
    supabase.from("staff").select("*").order("code"),
    supabase.from("assignments").select("*"),
    supabase.from("handovers").select("*").order("created_at"),
    supabase.from("settings").select("*"),
    supabase.from("entities").select("*").order("sort"),
  ]);
  const firstError = [acts, comps, staff, asgn, hov, settings, ents].find((r) => r.error)?.error;
  if (firstError) throw firstError;

  const compsByAct = {};
  (comps.data || []).forEach((c) => {
    (compsByAct[c.activity_id] ||= {})[c.date_key] = { code: c.code, at: c.at, ...(c.note ? { note: c.note } : {}) };
  });

  const assignments = {};
  (asgn.data || []).forEach((a) => {
    (assignments[a.date_key] ||= []).push({ id: a.id, code: a.code, name: a.name, clients: a.clients || [] });
  });

  const handovers = {};
  (hov.data || []).forEach((h) => {
    (handovers[h.date_key] ||= []).push({ id: h.id, code: h.code, at: h.at, text: h.text, created: h.created_at });
  });

  const colorsRow = (settings.data || []).find((s) => s.key === "colors");
  const orgRow = (settings.data || []).find((s) => s.key === "org");

  return {
    activities: (acts.data || []).map((r) => actFromRow(r, compsByAct)),
    staff: (staff.data || []).map((s) => ({ code: s.code, name: s.name, demo: !!s.demo, phone: s.phone || "" })),
    assignments,
    handovers,
    colors: colorsRow ? colorsRow.value : null,
    org: orgRow?.value?.name || "",
    entities: (ents.data || []).map((e) => ({ code: e.code, label: e.label, kind: e.kind, color: e.color, active: e.active, sort: e.sort })),
  };
}

/* ---------- Realtid ---------- */
export function subscribe(onChange) {
  const ch = supabase
    .channel("humans-db")
    .on("postgres_changes", { event: "*", schema: "public" }, () => onChange())
    .subscribe();
  return () => supabase.removeChannel(ch);
}

/* ---------- Aktiviteter ---------- */
export async function insertActivity(a) {
  const { error } = await supabase.from("activities").insert(actToRow(a));
  if (error) throw error;
}
export async function updateActivity(id, a) {
  const { error } = await supabase.from("activities").update(actToRow(a)).eq("id", id);
  if (error) throw error;
}
export async function deleteActivity(id) {
  const { error } = await supabase.from("activities").delete().eq("id", id);
  if (error) throw error;
}

/* ---------- Kvittering ---------- */
export async function sign(activityId, dateKey, code, at, note) {
  const { error } = await supabase.from("completions").upsert({
    activity_id: activityId, date_key: dateKey, code, at, note: note || null,
  });
  if (error) throw error;
}
export async function unsign(activityId, dateKey) {
  const { error } = await supabase.from("completions").delete()
    .eq("activity_id", activityId).eq("date_key", dateKey);
  if (error) throw error;
}
export async function setNote(activityId, dateKey, note) {
  const { error } = await supabase.from("completions").update({ note: note || null })
    .eq("activity_id", activityId).eq("date_key", dateKey);
  if (error) throw error;
}

/* ---------- Personal ---------- */
export async function addStaff(code, name, demo = false) {
  const { error } = await supabase.from("staff").insert({ code, name, demo });
  if (error) throw error;
}
export async function removeStaff(code) {
  const { error } = await supabase.from("staff").delete().eq("code", code);
  if (error) throw error;
}

/* ---------- Ansvar ---------- */
export async function upsertAssignment(rec, dateKey) {
  const row = { date_key: dateKey, code: rec.code, name: rec.name, clients: rec.clients };
  const { error } = rec.id
    ? await supabase.from("assignments").update(row).eq("id", rec.id)
    : await supabase.from("assignments").insert(row);
  if (error) throw error;
}
export async function deleteAssignment(id) {
  const { error } = await supabase.from("assignments").delete().eq("id", id);
  if (error) throw error;
}

/* ---------- Överlämning ---------- */
export async function addHandover(dateKey, code, at, text) {
  const { error } = await supabase.from("handovers").insert({ date_key: dateKey, code, at, text });
  if (error) throw error;
}
export async function deleteHandover(id) {
  const { error } = await supabase.from("handovers").delete().eq("id", id);
  if (error) throw error;
}

/* ---------- Färger ---------- */
export async function saveColors(colors) {
  const { error } = await supabase.from("settings").upsert({ key: "colors", value: colors });
  if (error) throw error;
}

/* ---------- Exempeldata ---------- */
export async function seedDemo(activityRows, completionRows, staffRows) {
  if (staffRows.length) {
    const { error } = await supabase.from("staff").upsert(staffRows);
    if (error) throw error;
  }
  const { data, error } = await supabase.from("activities").insert(activityRows.map(actToRow)).select("id, title, entity, date");
  if (error) throw error;
  // Matcha kvitteringar mot de nyskapade raderna via (title, entity, date)
  const byKey = {};
  (data || []).forEach((r) => { byKey[r.title + "|" + r.entity + "|" + r.date] = r.id; });
  const comps = completionRows
    .map((c) => ({ ...c, activity_id: byKey[c.key] }))
    .filter((c) => c.activity_id)
    .map(({ key, ...rest }) => rest);
  if (comps.length) {
    const { error: e2 } = await supabase.from("completions").upsert(comps);
    if (e2) throw e2;
  }
}
export async function clearDemo() {
  const a = await supabase.from("activities").delete().eq("demo", true);
  if (a.error) throw a.error;
  const s = await supabase.from("staff").delete().eq("demo", true);
  if (s.error) throw s.error;
}

/* ---------- Klienter & fordon ---------- */
export async function upsertEntity(e) {
  const { error } = await supabase.from("entities").upsert({
    code: e.code, label: e.label, kind: e.kind, color: e.color, active: e.active, sort: e.sort ?? 0,
  });
  if (error) throw error;
}

/* ---------- Verksamhetens namn ---------- */
export async function saveOrg(name) {
  const { error } = await supabase.from("settings").upsert({ key: "org", value: { name } });
  if (error) throw error;
}

/* ---------- Ångra borttagning ---------- */
export async function restoreActivity(a) {
  const { error } = await supabase.from("activities").insert({ id: a.id, ...actToRow(a) });
  if (error) throw error;
  const comps = Object.entries(a.completions || {}).map(([date_key, c]) => ({
    activity_id: a.id, date_key, code: c.code, at: c.at, note: c.note || null,
  }));
  if (comps.length) {
    const { error: e2 } = await supabase.from("completions").upsert(comps);
    if (e2) throw e2;
  }
}

/* ---------- Personal: uppdatera namn/telefon ---------- */
export async function upsertStaff(s) {
  const { error } = await supabase.from("staff").upsert({
    code: s.code, name: s.name, phone: s.phone || "", demo: !!s.demo,
  });
  if (error) throw error;
}
