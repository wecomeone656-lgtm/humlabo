import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { configured } from "./supabase.js";
import * as api from "./data.js";

/* ---------- Datumhjälpare ---------- */
const pad = (n) => String(n).padStart(2, "0");
const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
const wdIndex = (d) => (d.getDay() + 6) % 7;
const isoWeek = (date) => {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
};
const MONTHS = ["januari","februari","mars","april","maj","juni","juli","augusti","september","oktober","november","december"];
const WEEKDAYS = ["mån","tis","ons","tor","fre","lör","sön"];
const WEEKDAYS_LONG = ["måndag","tisdag","onsdag","torsdag","fredag","lördag","söndag"];

const ENTITIES = ["V","R1","R2","R3","R4","R5","R6","BIL"];
const CLIENTS = ["R1","R2","R3","R4","R5","R6"];
const entityLabel = (e) => (e === "V" ? "Verksamheten" : e === "BIL" ? "Bilen" : e);
const DEFAULT_COLORS = { V:"#B96F24", R1:"#3E6E93", R2:"#4E8A5A", R3:"#7B5EA7", R4:"#B85C79", R5:"#2E8C8C", R6:"#C25B4E", BIL:"#4A4E57" };
const REPEATS = [
  { id:"once", label:"Engång" },
  { id:"weekly", label:"Varje vecka" },
  { id:"biweekly", label:"Varannan vecka" },
];
const repeatLabel = (r) => REPEATS.find((x) => x.id === r)?.label || "";
const CAR_DAY_START = 6, CAR_DAY_END = 22;
const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fmtMin = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const nowHM = () => { const n = new Date(); return pad(n.getHours()) + ":" + pad(n.getMinutes()); };
const emptyForm = { title:"", date:"", timeStart:"", timeEnd:"", entity:"V", hur:"", ansvarig:"", repeat:"once", days:[], transport:"ingen", ibic:"" };

/* ---------- IBIC/ICF: vanliga koder grupperade per livsområde ---------- */
const IBIC_GROUPS = [
  ["Personlig vård", [
    "d510 Att tvätta sig", "d520 Kroppsvård", "d540 Att klä sig",
    "d550 Att äta", "d560 Att dricka", "d570 Att sköta sin egen hälsa",
  ]],
  ["Hemliv", [
    "d620 Att skaffa varor och tjänster", "d630 Att bereda måltider",
    "d640 Hushållsarbete", "d650 Att ta hand om hemmets föremål",
  ]],
  ["Allmänna uppgifter och krav", [
    "d230 Att genomföra daglig rutin", "d240 Att hantera stress och andra psykologiska krav",
  ]],
  ["Förflyttning", [
    "d450 Att gå", "d460 Att röra sig omkring", "d470 Att använda transportmedel",
  ]],
  ["Kommunikation", [
    "d350 Konversation", "d360 Att använda kommunikationsutrustning",
  ]],
  ["Mellanmänskliga interaktioner och relationer", [
    "d710 Grundläggande mellanmänskliga interaktioner",
    "d750 Informella sociala relationer", "d760 Familjerelationer",
  ]],
  ["Samhällsgemenskap, socialt och medborgerligt liv", [
    "d910 Samhällsgemenskap", "d920 Rekreation och fritid",
  ]],
  ["Känsla av trygghet", [
    "Känsla av trygghet",
  ]],
];
const IBIC_FLAT = IBIC_GROUPS.flatMap(([, codes]) => codes);

const findConflicts = (list, vehicleOf) => {
  const timed = list.filter((a) => a.timeStart && a.timeEnd && a.timeEnd > a.timeStart);
  const pairs = []; const ids = new Set();
  for (let i = 0; i < timed.length; i++) for (let j = i + 1; j < timed.length; j++) {
    const a = timed[i], b = timed[j];
    const sameEntity = a.entity === b.entity;
    const va = vehicleOf(a), vb = vehicleOf(b);
    const carClash = va !== null && va === vb;
    if (!sameEntity && !carClash) continue;
    if (a.timeStart < b.timeEnd && b.timeStart < a.timeEnd) { pairs.push([a, b]); ids.add(a.id); ids.add(b.id); }
  }
  return { pairs, ids };
};

const HOURS = Array.from({ length: 24 }, (_, i) => pad(i));
const MINUTES = Array.from({ length: 12 }, (_, i) => pad(i * 5));
function TimeSelect({ value, onChange, label }) {
  const [h, m] = value ? value.split(":") : ["", ""];
  const set = (nh, nm) => { if (nh === "" && nm === "") { onChange(""); return; } onChange((nh || "08") + ":" + (nm || "00")); };
  return (
    <label className="f-label">{label}
      <div className="time-sel">
        <select value={h} onChange={(e) => set(e.target.value, m)} aria-label={label + " timme"}>
          <option value="">--</option>{HOURS.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        <span className="time-colon">:</span>
        <select value={m} onChange={(e) => set(h, e.target.value)} aria-label={label + " minut"}>
          <option value="">--</option>{MINUTES.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        {value && <button type="button" className="time-clear" onClick={() => onChange("")} aria-label="Rensa tid">✕</button>}
      </div>
    </label>
  );
}

export default function App() {
  const today = new Date();
  const [view, setView] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const [selected, setSelected] = useState(toKey(today));
  const [activities, setActivities] = useState([]);
  const [colors, setColors] = useState(DEFAULT_COLORS);
  const [assignments, setAssignments] = useState({});
  const [staff, setStaff] = useState([]);
  const [handovers, setHandovers] = useState({});
  const [handoverDraft, setHandoverDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [saveError, setSaveError] = useState(false);
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [expandedHur, setExpandedHur] = useState({});
  const [colorPanel, setColorPanel] = useState(false);
  const [asgForm, setAsgForm] = useState(null);
  const [activeAsg, setActiveAsg] = useState(null);
  const [clientView, setClientView] = useState(null);
  const [dayOverview, setDayOverview] = useState(false);
  const [staffPanel, setStaffPanel] = useState(false);
  const [staffDraft, setStaffDraft] = useState({ code: "", name: "", phone: "" });
  const [currentCode, setCurrentCode] = useState(() => localStorage.getItem("humans-code") || "");
  const [signModal, setSignModal] = useState(null);
  const [noteModal, setNoteModal] = useState(null);
  const [weekView, setWeekView] = useState(null);
  const [mittPass, setMittPass] = useState(false);
  const [followUp, setFollowUp] = useState(null);
  const [carWeek, setCarWeek] = useState(null);
  const [entities, setEntities] = useState([]); // klienter & fordon från databasen
  const [org, setOrg] = useState(""); // verksamhetens namn
  const [entityDraft, setEntityDraft] = useState({ code: "", label: "", kind: "client" });
  const [selectedVehicle, setSelectedVehicle] = useState("");
  const [exportView, setExportView] = useState(null); // {code, text}
  const [toast, setToast] = useState(null); // {msg, undoFn}
  const toastTimer = useRef(null);

  useEffect(() => { localStorage.setItem("humans-code", currentCode); }, [currentCode]);

  /* ---------- Hämtning & realtid ---------- */
  const reload = useCallback(async () => {
    try {
      const d = await api.loadAll();
      setActivities(d.activities);
      setStaff(d.staff);
      setEntities(d.entities);
      setOrg(d.org || "");
      setAssignments(d.assignments);
      setHandovers(d.handovers);
      if (d.colors) setColors({ ...DEFAULT_COLORS, ...d.colors });
      setSaveError(false);
    } catch (e) {
      console.error(e); setSaveError(true);
    } finally { setLoading(false); }
  }, []);

  const debRef = useRef(null);
  useEffect(() => {
    if (!configured) { setLoading(false); return; }
    reload();
    const off = api.subscribe(() => {
      clearTimeout(debRef.current);
      debRef.current = setTimeout(reload, 250);
    });
    return () => { off(); clearTimeout(debRef.current); };
  }, [reload]);

  const run = async (fn) => {
    try { setSaveError(false); await fn(); await reload(); }
    catch (e) { console.error(e); setSaveError(true); }
  };

  /* ---------- Dynamiska enheter (skuggar modulkonstanterna) ---------- */
  const clientRows = entities.filter((e) => e.kind === "client");
  const vehicleRows = entities.filter((e) => e.kind === "vehicle");
  const CLIENTS = clientRows.filter((e) => e.active).map((e) => e.code);
  const VEHICLES = vehicleRows.filter((e) => e.active).map((e) => e.code);
  const ENTITIES = ["V", ...CLIENTS, ...VEHICLES];
  const entityByCode = Object.fromEntries(entities.map((e) => [e.code, e]));
  const entityLabel = (e) => (e === "V" ? "Verksamheten" : entityByCode[e]?.label || e);
  const isVehicle = (e) => entityByCode[e]?.kind === "vehicle";
  const vehicleOf = (a) => (isVehicle(a.entity) ? a.entity : a.transport && isVehicle(a.transport) ? a.transport : null);
  const curVeh = VEHICLES.includes(selectedVehicle) ? selectedVehicle : (VEHICLES[0] || "");

  if (!configured) {
    return (
      <div className="app"><style>{css}</style>
        <div className="card" style={{ padding: 24, marginTop: 40 }}>
          <h1 style={{ fontSize: 22 }}>Humlabo är inte kopplat till databasen ännu</h1>
          <p className="hint" style={{ marginTop: 10 }}>
            Skapa filen <code>.env</code> (kopiera <code>.env.example</code>) och fyll i
            VITE_SUPABASE_URL och VITE_SUPABASE_ANON_KEY från ditt Supabase-projekt.
            Se GUIDE.md för alla steg.
          </p>
        </div>
      </div>
    );
  }

  /* ---------- Aktiviteter per dag ---------- */
  const activitiesOn = (dateKey) => {
    const d = fromKey(dateKey);
    const wd = wdIndex(d);
    return activities
      .filter((a) => {
        const start = fromKey(a.date);
        if (a.repeat === "weekly" || a.repeat === "biweekly") {
          const days = a.days && a.days.length ? a.days : [wdIndex(start)];
          if (!days.includes(wd) || d < new Date(start.getFullYear(), start.getMonth(), start.getDate())) return false;
          if (a.repeat === "weekly") return true;
          const diffWeeks = Math.round((mondayOf(d) - mondayOf(start)) / (7 * 86400000));
          return diffWeeks % 2 === 0;
        }
        return a.date === dateKey;
      })
      .sort((a, b) => ((a.timeStart || "99") < (b.timeStart || "99") ? -1 : 1));
  };

  /* ---------- Kvittering ---------- */
  const staffByCode = (code) => staff.find((s) => s.code === code);
  const validCode = (c) => /^\d{3}$/.test(c);
  const currentStaff = validCode(currentCode) ? staffByCode(currentCode) : null;
  const completionFor = (a, dateKey) => (a.completions || {})[dateKey] || null;

  const toggleDone = (a, dateKey) => {
    const comp = completionFor(a, dateKey);
    if (comp) {
      const who = staffByCode(comp.code)?.name || comp.code || "okänd";
      if (!window.confirm("Ångra kvitteringen? (Utförd av " + who + (comp.at ? " kl " + comp.at : "") + ")")) return;
      run(() => api.unsign(a.id, dateKey));
      return;
    }
    if (currentStaff) run(() => api.sign(a.id, dateKey, currentCode, nowHM(), null));
    else setSignModal({ activity: a, dateKey, code: validCode(currentCode) ? currentCode : "", newName: "" });
  };

  const confirmSign = () => {
    if (!signModal || !validCode(signModal.code)) return;
    const needReg = !staffByCode(signModal.code);
    if (needReg && !signModal.newName?.trim()) return;
    const code = signModal.code;
    setCurrentCode(code);
    const m = signModal;
    setSignModal(null);
    run(async () => {
      if (needReg) await api.addStaff(code, m.newName.trim());
      await api.sign(m.activity.id, m.dateKey, code, nowHM(), m.note?.trim() || null);
    });
  };

  const saveNote = () => {
    if (!noteModal) return;
    const m = noteModal; setNoteModal(null);
    run(() => api.setNote(m.activityId, m.dateKey, m.text.trim() || null));
  };

  /* ---------- Överlämning ---------- */
  const addHandover = () => {
    if (!currentStaff) { setSignModal({ activity: null, dateKey: null, code: currentCode, newName: "" }); return; }
    if (!handoverDraft.trim()) return;
    const text = handoverDraft.trim(); setHandoverDraft("");
    run(() => api.addHandover(selected, currentCode, nowHM(), text));
  };
  const removeHandover = (id) => {
    if (!window.confirm("Ta bort meddelandet från tavlan?")) return;
    run(() => api.deleteHandover(id));
  };

  const showToast = (msg, undoFn) => {
    clearTimeout(toastTimer.current);
    setToast({ msg, undoFn });
    toastTimer.current = setTimeout(() => setToast(null), 8000);
  };

  const removeActivity = (id) => {
    const act = activities.find((a) => a.id === id);
    if (!window.confirm("Ta bort ”" + (act?.title || "aktiviteten") + "”? Du kan ångra direkt efteråt.")) return;
    run(() => api.deleteActivity(id));
    if (act) showToast("”" + act.title + "” togs bort", () => run(() => api.restoreActivity(act)));
  };

  const openNew = (preset = {}) => { setEditingId(null); setForm({ ...emptyForm, date: selected, days: [wdIndex(fromKey(selected))], ...preset }); };
  const openEdit = (a) => { setEditingId(a.id); setForm({ ...emptyForm, ...a, days: a.days && a.days.length ? a.days : [wdIndex(fromKey(a.date))] }); };

  const saveForm = () => {
    if (!form.title.trim() || !form.date) return;
    if (form.repeat !== "once" && (!form.days || form.days.length === 0)) return;
    const f = form, eid = editingId;
    setForm(null); setEditingId(null);
    run(() => (eid ? api.updateActivity(eid, f) : api.insertActivity(f)));
  };

  const toggleFormDay = (i) => setForm((f) => ({ ...f, days: f.days.includes(i) ? f.days.filter((x) => x !== i) : [...f.days, i].sort((a, b) => a - b) }));

  const timeChip = (a) => (a.timeStart && a.timeEnd ? a.timeStart + "–" + a.timeEnd : a.timeStart || null);
  const repeatChip = (a) => {
    if (a.repeat === "once") return null;
    const days = (a.days || []).map((i) => WEEKDAYS[i]).join(", ");
    return repeatLabel(a.repeat) + (days ? " · " + days : "");
  };
  const stampText = (h) => {
    if (!h.created) return "kl " + h.at;
    const d = new Date(h.created);
    return d.getDate() + "/" + (d.getMonth() + 1) + " kl " + h.at;
  };
  const signatureText = (comp) => {
    if (!comp) return null;
    const who = staffByCode(comp.code)?.name || comp.code || "";
    return "✓ " + (who ? who + " " : "") + (comp.at ? "kl " + comp.at : "");
  };

  /* ---------- Personal ---------- */
  const addStaffRow = () => {
    if (!validCode(staffDraft.code) || !staffDraft.name.trim()) return;
    if (staffByCode(staffDraft.code)) { window.alert("Koden " + staffDraft.code + " används redan."); return; }
    const d = staffDraft; setStaffDraft({ code: "", name: "", phone: "" });
    run(() => api.upsertStaff({ code: d.code, name: d.name.trim(), phone: d.phone.trim(), demo: false }));
  };
  const removeStaffRow = (code) => {
    if (!window.confirm("Ta bort " + (staffByCode(code)?.name || code) + " (" + code + ") ur personallistan?")) return;
    run(() => api.removeStaff(code));
  };

  /* ---------- Exempeldata ---------- */
  const hasDemo = activities.some((a) => a.demo);
  const seedDemo = () => {
    const mon = mondayOf(new Date());
    const mk = (o) => ({ completions: {}, ansvarig: "", repeat: "weekly", timeStart: "", timeEnd: "", hur: "", transport: "ingen", demo: true, date: toKey(addDays(mon, (o.days && o.days[0]) || 0)), ...o });
    const demo = [
      mk({ entity:"V", title:"Städ av gemensamma utrymmen", days:[0,3], timeStart:"10:00", timeEnd:"11:00", hur:"Kök, vardagsrum och hall. Dammsug först, våttorka golv sist. Klienter som vill deltar med enklare moment – fråga alltid först." }),
      mk({ entity:"V", title:"Storhandling", days:[1], timeStart:"10:00", timeEnd:"12:00", transport:"BIL", hur:"Inköpslistan står på whiteboardtavlan i köket. Handla på Willys. Spara kvittot i ekonomipärmen, fack 3." }),
      mk({ entity:"V", title:"Återvinning & soprum", days:[2], timeStart:"09:00", timeEnd:"09:30", hur:"Töm alla kärl, sortera i miljörummet. Kontrollera att papperskorgar i gemensamma utrymmen har nya påsar." }),
      mk({ entity:"V", title:"Brandrond", days:[4], timeStart:"13:00", timeEnd:"13:30", hur:"Följ checklistan i brandpärmen: utrymningsvägar fria, branddörrar stängda, släckare på plats. Signera i SBA-protokollet." }),
      mk({ entity:"V", title:"Kontroll av läkemedelsförråd", days:[0], timeStart:"14:00", timeEnd:"14:30", repeat:"biweekly", hur:"Räkna narkotikaklassade preparat mot förbrukningsjournal. Kontrollera temperatur i kyl (2–8 °C). Avvikelser rapporteras direkt till sjuksköterska." }),
      mk({ entity:"R1", ibic:"d460 Att röra sig omkring", title:"Promenad", days:[0,2,4], timeStart:"10:30", timeEnd:"11:15", hur:"Samma runda varje gång (runt dammen) – förutsägbarhet är viktigt. Gå på höger sida om R1. Undvik att byta samtalsämne abrupt." }),
      mk({ entity:"R1", ibic:"d510 Att tvätta sig", title:"Dusch med stöd", days:[1,5], timeStart:"18:30", timeEnd:"19:15", hur:"R1 klarar det mesta själv. Stöd med hårtvätt och att kontrollera vattentemperaturen. Lägg fram kläder i den ordning de tas på." }),
      mk({ entity:"R1", title:"Musikstund", days:[6], timeStart:"15:00", timeEnd:"16:00", hur:"R1 väljer musik själv från spellistan på plattan. Personal sitter med. Avsluta i god tid före middagen – annars svår övergång." }),
      mk({ entity:"R2", ibic:"d640 Hushållsarbete", title:"Tvätt", days:[0], timeStart:"09:30", timeEnd:"11:00", hur:"R2 sorterar och startar maskinen självständigt. Personalen påminner om att hänga upp – använd bildstödet vid tvättmaskinen." }),
      mk({ entity:"R2", ibic:"d630 Att bereda måltider", title:"Matlagning med stöd", days:[2], timeStart:"16:00", timeEnd:"17:30", hur:"R2 väljer recept i receptpärmen (bildstöd). Personal hanterar spisen. Låt R2 göra momenten i egen takt, avbryt inte." }),
      mk({ entity:"R2", title:"Bowling", days:[3], timeStart:"18:00", timeEnd:"20:00", repeat:"biweekly", hur:"Fritidsaktivitet med ledsagare. Ta med eget klot (finns i förrådet). R2 bjuder gärna på läsk – max en, enligt överenskommelse i genomförandeplanen." }),
      mk({ entity:"R2", ibic:"d760 Familjerelationer", title:"Ringa anhörig", days:[6], timeStart:"17:00", timeEnd:"17:30", hur:"R2 ringer sin bror via video på plattan. Personal hjälper till att starta samtalet och finns i närheten men deltar inte." }),
      mk({ entity:"R3", ibic:"d920 Rekreation och fritid", title:"Simhall", days:[1], timeStart:"14:00", timeEnd:"16:00", transport:"BIL", hur:"Åk med bilen (bokas automatiskt). R3 behöver stöd i omklädningsrummet. Simglasögon finns i väskan. Duscha på boendet efteråt, inte i simhallen." }),
      mk({ entity:"R3", ibic:"d620 Att skaffa varor och tjänster", title:"Veckohandling med stöd", days:[4], timeStart:"10:00", timeEnd:"11:30", hur:"R3 handlar efter egen lista med bildstöd. Betalar själv med kort. Personal finns bredvid men låter R3 sköta kassan." }),
      mk({ entity:"R3", ibic:"d510 Att tvätta sig", title:"Dusch med stöd", days:[0,3], timeStart:"19:00", timeEnd:"19:45", hur:"Full assistans vid hårtvätt. R3 vill ha handduken förvärmd på elementet. Berätta varje moment innan du gör det." }),
      mk({ entity:"R4", ibic:"d460 Att röra sig omkring", title:"Promenad", days:[1,3,6], timeStart:"13:00", timeEnd:"13:45", hur:"R4 väljer runda själv – erbjud två alternativ, inte fler. Ta med vattenflaska. Vid regn: erbjud inneaktivitet istället, tvinga aldrig." }),
      mk({ entity:"R4", ibic:"d920 Rekreation och fritid", title:"Bakning", days:[5], timeStart:"14:00", timeEnd:"15:30", hur:"R4:s favoritaktivitet. Baka efter bildrecept. R4 ansvarar för degen, personal för ugnen. Bjud grannarna på fika efteråt om R4 vill." }),
      mk({ entity:"R4", ibic:"d640 Hushållsarbete", title:"Städ av lägenheten", days:[2], timeStart:"10:00", timeEnd:"11:00", hur:"Följ städschemat på kylskåpet. R4 dammsuger själv, personal stödjer med badrummet. Paus efter halva – R4 blir trött." }),
      mk({ entity:"R5", title:"Promenad, kort runda", days:[0,4], timeStart:"11:00", timeEnd:"11:30", hur:"Kort runda på gården. Gå alltid två personal enligt rutin. Ha larmtelefonen med. Avbryt vid minsta tecken på trötthet." }),
      mk({ entity:"R5", title:"Sinnesstimulering", days:[2], timeStart:"15:00", timeEnd:"15:45", hur:"Använd materialet i blå lådan (taktila föremål, ljusslinga). Dämpad belysning, ingen bakgrundsmusik. Följ R5:s initiativ." }),
      mk({ entity:"R5", ibic:"Känsla av trygghet", title:"Vilostund med tillsyn", days:[0,1,2,3,4,5,6], timeStart:"13:00", timeEnd:"14:00", hur:"R5 vilar i sin lägenhet. Tillsyn var 15:e minut enligt rutin, dokumentera i tillsynslistan. Stör inte i onödan." }),
      mk({ entity:"R6", title:"Gym med ledsagare", days:[2], timeStart:"17:00", timeEnd:"18:30", repeat:"biweekly", hur:"Träningsprogrammet sitter i R6:s träningsdagbok. R6 klarar maskinerna själv – personalen finns med för motivation och sällskap." }),
      mk({ entity:"R6", ibic:"d640 Hushållsarbete", title:"Tvätt", days:[1], timeStart:"10:00", timeEnd:"11:30", hur:"R6 behöver bara påminnelse om att starta – klarar därefter allt själv. Kvittera först när tvätten är upphängd." }),
      mk({ entity:"R6", ibic:"d750 Informella sociala relationer", title:"Spelkväll", days:[4], timeStart:"18:30", timeEnd:"20:00", hur:"R6 väljer spel och bjuder in grannar som vill. Personal deltar. R6 tål att förlora dåligt – förbered med ”det är övning” och håll lätt ton." }),
      mk({ entity:"R2", title:"Tandläkarbesök", days:[], repeat:"once", date: toKey(addDays(mon, 3)), timeStart:"09:00", timeEnd:"10:30", transport:"BIL", hur:"Folktandvården Nyhem. Åk med bilen (bokas automatiskt). R2 blir orolig i väntrum – ta med hörlurar och plattan." }),
    ];
    const demoStaff = [
      { code:"101", name:"Anna", phone:"070-123 45 61", demo:true },
      { code:"102", name:"Johan", phone:"070-123 45 62", demo:true },
      { code:"103", name:"Sara", phone:"070-123 45 63", demo:true },
    ].filter((s) => !staffByCode(s.code));
    const tkey = toKey(new Date());
    const codes = ["101","102","103"];
    const comps = [];
    let skip = 0;
    demo.forEach((a, ai) => {
      if (isVehicle(a.entity)) return;
      const days = a.days && a.days.length ? a.days : [wdIndex(fromKey(a.date))];
      days.forEach((di) => {
        const k = toKey(addDays(mon, di));
        const occurs = a.repeat === "once" ? a.date === k : true;
        if (occurs && k < tkey) {
          skip++;
          if (skip % 6 === 0) return;
          const h = 8 + ((ai + di) % 12);
          comps.push({ key: a.title + "|" + a.entity + "|" + a.date, date_key: k, code: codes[(ai + di) % 3], at: pad(h) + ":" + pad(((ai * 7 + di * 13) % 12) * 5) });
        }
      });
    });
    run(() => api.seedDemo(demo, comps, demoStaff));
  };
  const clearDemoAll = () => {
    if (!window.confirm("Ta bort all exempeldata? Egna aktiviteter påverkas inte.")) return;
    run(() => api.clearDemo());
  };

  /* ---------- Ansvarsplanering ---------- */
  const dayAssignments = assignments[selected] || [];
  const asgStaff = asgForm && validCode(asgForm.code) ? staffByCode(asgForm.code) : null;
  const asgNeedsName = asgForm && validCode(asgForm.code) && !asgStaff;

  const saveAsg = () => {
    if (!asgForm || !validCode(asgForm.code) || asgForm.clients.length === 0) return;
    const needReg = !asgStaff;
    if (needReg && !asgForm.newName?.trim()) return;
    const name = asgStaff?.name || asgForm.newName.trim();
    const f = asgForm;
    setCurrentCode(f.code);
    setAsgForm(null);
    run(async () => {
      if (needReg) await api.addStaff(f.code, name);
      await api.upsertAssignment({ id: f.id, code: f.code, name, clients: f.clients }, selected);
    });
  };
  const removeAsg = (id) => {
    if (!window.confirm("Ta bort ansvaret för dagen?")) return;
    if (activeAsg === id) setActiveAsg(null);
    run(() => api.deleteAssignment(id));
  };
  const toggleAsgClient = (c) => setAsgForm((f) => ({ ...f, clients: f.clients.includes(c) ? f.clients.filter((x) => x !== c) : [...f.clients, c] }));

  /* ---------- Kalenderns rutnät ---------- */
  const grid = useMemo(() => {
    const first = new Date(view.y, view.m, 1);
    const startWd = (first.getDay() + 6) % 7;
    const start = new Date(view.y, view.m, 1 - startWd);
    const weeks = [];
    let cur = new Date(start);
    for (let w = 0; w < 6; w++) {
      const days = [];
      for (let i = 0; i < 7; i++) { days.push(new Date(cur)); cur.setDate(cur.getDate() + 1); }
      weeks.push(days);
      if (cur.getMonth() !== view.m && w >= 4) break;
    }
    return weeks;
  }, [view]);

  const shiftMonth = (dir) => { let m = view.m + dir, y = view.y; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } setView({ y, m }); };
  const goToday = () => { setView({ y: today.getFullYear(), m: today.getMonth() }); setSelected(toKey(today)); setActiveAsg(null); };

  const col = (e) => (e === "V" ? (colors.V || DEFAULT_COLORS.V) : entityByCode[e]?.color || colors[e] || DEFAULT_COLORS[e] || "#5E6F69");
  const tint = (hex, alpha = "22") => hex + alpha;

  const selDate = fromKey(selected);
  const todayKey = toKey(today);
  const isPastDay = selected < todayKey;

  const allDay = activitiesOn(selected);
  const carBookings = allDay.filter((a) => curVeh && vehicleOf(a) === curVeh);
  const fullDayList = allDay.filter((a) => !isVehicle(a.entity));
  const dayConflicts = useMemo(() => findConflicts(allDay, vehicleOf), [allDay, entities]);

  const activeAssignment = dayAssignments.find((x) => x.id === activeAsg) || null;
  const dayList = activeAssignment
    ? fullDayList.filter((a) => a.entity === "V" || activeAssignment.clients.includes(a.entity))
    : fullDayList;

  const selectDay = (k) => {
    if (k === selected) { setDayOverview(true); return; } // andra trycket på samma dag öppnar dagens schema
    setSelected(k); setActiveAsg(null);
  };

  const myAssignment = currentStaff ? dayAssignments.find((x) => x.code === currentCode) : null;
  const openMittPass = () => {
    if (!currentStaff) { setSignModal({ activity: null, dateKey: null, code: currentCode, newName: "" }); return; }
    if (!myAssignment) { setAsgForm({ code: currentCode, newName: "", clients: [] }); return; }
    setMittPass(true);
  };

  /* ---------- Bilens lediga tider ---------- */
  const carDayInfo = (dateKey) => {
    const startM = CAR_DAY_START * 60, endM = CAR_DAY_END * 60;
    const bookings = activitiesOn(dateKey).filter((a) => curVeh && vehicleOf(a) === curVeh);
    const booked = bookings
      .filter((b) => b.timeStart && b.timeEnd)
      .map((b) => ({ s: Math.max(toMin(b.timeStart), startM), e: Math.min(toMin(b.timeEnd), endM), b }))
      .filter((x) => x.e > x.s)
      .sort((a, b) => a.s - b.s);
    const free = [];
    let cursor = startM;
    for (const seg of booked) { if (seg.s > cursor) free.push([cursor, seg.s]); cursor = Math.max(cursor, seg.e); }
    if (cursor < endM) free.push([cursor, endM]);
    return { bookings, booked, free, startM, endM };
  };
  const carTimeline = useMemo(() => carDayInfo(selected), [activities, selected]);

  const weekDays = clientView ? Array.from({ length: 7 }, (_, i) => addDays(clientView.weekStart, i)) : [];

  /* ---------- Export: genomförandeplansunderlag per klient ---------- */
  const buildUnderlag = (code) => {
    const acts = activities.filter((a) => a.entity === code);
    const fmtDays = (a) => (a.days || []).map((i) => WEEKDAYS_LONG[i]).join(", ");
    const fmtNar = (a) => {
      if (a.repeat === "once") return fromKey(a.date).getDate() + " " + MONTHS[fromKey(a.date).getMonth()] + (timeChip(a) ? " " + timeChip(a) : "");
      return fmtDays(a) + (timeChip(a) ? " " + timeChip(a) : "") + " · " + repeatLabel(a.repeat).toLowerCase();
    };
    const groups = {};
    acts.filter((a) => a.repeat !== "once").forEach((a) => {
      const key = (a.ibic || "").trim() || "Övrigt (utan IBIC-kod)";
      (groups[key] ||= []).push(a);
    });
    const onceActs = acts.filter((a) => a.repeat === "once");
    const lines = [];
    lines.push("GENOMFÖRANDEPLANSUNDERLAG · " + entityLabel(code));
    lines.push("Genererat från Humlabo " + toKey(new Date()) + ". Innehåller endast klientkod – kompletteras med person- och måluppgifter i ordinarie dokumentationssystem.");
    lines.push("");
    Object.keys(groups).sort().forEach((g) => {
      lines.push("── " + g + " " + "─".repeat(Math.max(0, 40 - g.length)));
      groups[g].forEach((a) => {
        lines.push("VAD:  " + a.title);
        lines.push("NÄR:  " + fmtNar(a));
        if (a.hur) lines.push("HUR:  " + a.hur.replace(/\n/g, "\n      "));
        if (a.transport && a.transport !== "ingen") lines.push("TRANSPORT: " + (isVehicle(a.transport) ? entityLabel(a.transport) : "Annan"));
        lines.push("");
      });
    });
    if (onceActs.length) {
      lines.push("── Inplanerade enstaka händelser " + "─".repeat(9));
      onceActs.forEach((a) => { lines.push("• " + fmtNar(a) + ": " + a.title); });
      lines.push("");
    }
    if (acts.length === 0) lines.push("(Inga aktiviteter inlagda för " + entityLabel(code) + " ännu.)");
    return lines.join("\n");
  };

  const buildAllUnderlag = () => {
    const parts = CLIENTS.map((c) => buildUnderlag(c));
    const head = "GENOMFÖRANDEPLANSUNDERLAG · SAMTLIGA KLIENTER\nGenererat från Humlabo " + toKey(new Date()) + "\n\n";
    return head + parts.join("\n\n" + "=".repeat(52) + "\n\n");
  };

  const downloadUnderlag = () => {
    if (!exportView) return;
    const blob = new Blob([exportView.text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const aEl = document.createElement("a");
    aEl.href = url; aEl.download = "underlag-" + exportView.code + "-" + toKey(new Date()) + ".txt";
    document.body.appendChild(aEl); aEl.click(); aEl.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="app">
      <style>{css}</style>

      <header className="top">
        <div className="brand">
          <svg className="logo" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <rect width="48" height="48" rx="11" fill="#2F5D51" />
            <path d="M11.5 22.5 L24 11.5 L36.5 22.5 V35 a3.5 3.5 0 0 1 -3.5 3.5 H15 a3.5 3.5 0 0 1 -3.5 -3.5 Z"
              fill="none" stroke="#FFFFFF" strokeWidth="2.7" strokeLinejoin="round" />
            <g transform="translate(24 29)">
              <ellipse cx="-4.2" cy="-5" rx="4.4" ry="2.6" fill="#FFFFFF" opacity=".92" transform="rotate(-26 -4.2 -5)" />
              <ellipse cx="4.2" cy="-5" rx="4.4" ry="2.6" fill="#FFFFFF" opacity=".92" transform="rotate(26 4.2 -5)" />
              <circle cx="0" cy="0" r="6.4" fill="#E8A657" />
              <g clipPath="url(#beeclip)">
                <rect x="-7.5" y="-2.7" width="15" height="2.4" fill="#2F5D51" opacity=".9" />
                <rect x="-7.5" y="1.6" width="15" height="2.4" fill="#2F5D51" opacity=".9" />
              </g>
              <clipPath id="beeclip"><circle cx="0" cy="0" r="6.4" /></clipPath>
              <circle cx="-2.1" cy="-3.6" r="0.95" fill="#234A40" />
              <circle cx="2.1" cy="-3.6" r="0.95" fill="#234A40" />
            </g>
          </svg>
          <div>
            <div className="eyebrow">{org || "Din verksamhet"}</div>
            <h1>Humlab<span style={{ color: "#E8A657" }}>o</span></h1>
          </div>
        </div>
        <div className="top-right">
          <button className="whoami" onClick={() => setSignModal({ activity: null, dateKey: null, code: currentCode, newName: "" })}>
            {currentStaff ? "👤 " + currentStaff.name + " · " + currentCode : "👤 Ange din kod"}
          </button>
          <button className="btn primary" onClick={() => openNew()}>+ Ny aktivitet</button>
        </div>
      </header>

      {saveError && <div className="banner">Kunde inte nå databasen. Kontrollera anslutningen – ändringen kan behöva göras om.</div>}

      <section className="cal card">
        <div className="cal-head">
          <button className="nav" onClick={() => shiftMonth(-1)} aria-label="Föregående månad">‹</button>
          <div className="cal-title">{MONTHS[view.m]} {view.y}<button className="todaybtn" onClick={goToday}>Idag</button></div>
          <button className="nav" onClick={() => shiftMonth(1)} aria-label="Nästa månad">›</button>
        </div>
        <div className="cal-grid">
          <div className="wk-label">v.</div>
          {WEEKDAYS.map((d) => <div key={d} className="wd">{d}</div>)}
          {grid.map((week, wi) => (
            <FragmentRow key={wi} week={week} wi={wi} activitiesOn={activitiesOn} col={col} selected={selected} todayKey={todayKey} view={view} selectDay={selectDay} />
          ))}
        </div>
        <div className="legend">
          {ENTITIES.map((e) => (<span key={e}><span className="dot" style={{ background: col(e) }} /> {entityLabel(e)}</span>))}
          <button className="linkbtn" onClick={() => setColorPanel(true)}>Klienter, fordon & färger</button>
        </div>
      </section>

      <section className="clients card">
        <div className="asg-head">
          <h2 className="asg-title">Veckoscheman</h2>
          <div className="asg-actions">
            {hasDemo
              ? <button className="linkbtn" onClick={clearDemoAll}>Rensa exempel</button>
              : <button className="linkbtn" onClick={seedDemo}>Fyll med exempel</button>}
            <button className="btn small" onClick={() => setExportView({ code: "ALLA", text: buildAllUnderlag(), copied: false })}>📄 Underlag</button>
            <button className="btn small" onClick={() => setFollowUp({ weekStart: mondayOf(selDate) })}>📊 Uppföljning</button>
            <button className="btn small" onClick={() => setWeekView({ weekStart: mondayOf(selDate) })}>📅 Hela veckan</button>
          </div>
        </div>
        <p className="hint tight">Öppna hela veckans översikt, eller en enskild klient/verksamheten.</p>
        <div className="client-btns">
          {["V", ...CLIENTS].map((e) => (
            <button key={e} className="client-btn" style={{ background: tint(col(e), "1A"), borderColor: col(e), color: col(e) }}
              onClick={() => setClientView({ entity: e, weekStart: mondayOf(selDate) })}>
              {entityLabel(e)}
            </button>
          ))}
        </div>
      </section>

      <section className="asg card">
        <div className="asg-head">
          <h2 className="asg-title">Dagens ansvar</h2>
          <div className="asg-actions">
            <button className="linkbtn" onClick={() => setStaffPanel(true)}>Personal</button>
            <button className="btn small" onClick={() => setAsgForm({ code: currentCode, newName: "", clients: [] })}>+ Mitt ansvar</button>
          </div>
        </div>
        {dayAssignments.length === 0 && (
          <p className="empty tight">Ingen har valt ansvar för den här dagen ännu. Tryck på ”Mitt ansvar”, ange din kod och välj vilka klienter du jobbar med.</p>
        )}
        {dayAssignments.length > 0 && (
          <div className="asg-list">
            {dayAssignments.map((p) => {
              const active = activeAsg === p.id;
              return (
                <div key={p.id} className={"asg-chip" + (active ? " active" : "")}>
                  <button className="asg-main" onClick={() => setActiveAsg(active ? null : p.id)} aria-pressed={active}>
                    <span className="asg-name">{p.name}{p.code ? " · " + p.code : ""}</span>
                    <span className="asg-dots">{p.clients.map((c) => (<span key={c} className="mini" style={{ background: col(c) }}>{c.slice(1)}</span>))}</span>
                  </button>
                  <button className="icon sm" onClick={() => setAsgForm({ ...p, newName: "" })} aria-label="Redigera ansvar">✎</button>
                  <button className="icon sm" onClick={() => removeAsg(p.id)} aria-label="Ta bort ansvar">🗑</button>
                </div>
              );
            })}
          </div>
        )}
        {activeAssignment && (
          <div className="filterbar">
            Visar {activeAssignment.name}s dag: {activeAssignment.clients.join(", ")} + verksamheten
            <button className="linkbtn" onClick={() => setActiveAsg(null)}>Visa alla</button>
          </div>
        )}
      </section>

      <section className="asg card">
        <h2 className="asg-title">📌 Anslagstavlan</h2>
        {(handovers[selected] || []).length === 0 && (
          <p className="empty tight">Inget på tavlan för den här dagen. Skriv ett meddelande till kollegorna – överlämning till nästa pass, påminnelser eller korta besked.</p>
        )}
        {(handovers[selected] || []).map((h) => (
          <div key={h.id} className="ho-row">
            <div className="ho-head">
              <span className="ho-who">{staffByCode(h.code)?.name || h.code} <span className="ho-at">{stampText(h)}</span></span>
              <button className="icon sm" onClick={() => removeHandover(h.id)} aria-label="Ta bort anteckning">🗑</button>
            </div>
            <p className="ho-text">{h.text}</p>
          </div>
        ))}
        <div className="ho-add">
          <textarea rows={2} value={handoverDraft} onChange={(e) => setHandoverDraft(e.target.value)}
            placeholder={currentStaff ? "T.ex. överlämning, ”möte 13–14”, ”beställ handskar” …" : "Ange din kod (👤 uppe till höger) för att skriva."} />
          <button className="btn small kvitt" disabled={!handoverDraft.trim()} onClick={addHandover}>Lägg till</button>
        </div>
      </section>

      <section className="carbox card">
        <div className="asg-head">
          <h2 className="asg-title">🚗 {VEHICLES.length === 1 ? entityLabel(curVeh) : "Fordon"}</h2>
          <div className="asg-actions">
            <button className="btn small" onClick={() => setCarWeek({ weekStart: mondayOf(selDate) })}>📅 Veckan</button>
            <button className="btn small" onClick={() => openNew({ entity: curVeh })} disabled={!curVeh}>+ Boka</button>
          </div>
        </div>
        {VEHICLES.length > 1 && (
          <div className="seg" style={{ marginTop: 8 }}>
            {VEHICLES.map((v) => (
              <button key={v} className={v === curVeh ? "on rep" : ""} onClick={() => setSelectedVehicle(v)}>🚗 {entityLabel(v)}</button>
            ))}
          </div>
        )}

        <div className="car-timeline" role="img" aria-label="Bilens bokningar under dagen">
          {[8,10,12,14,16,18,20].map((h) => (<div key={h} className="car-grid" style={{ left: ((h - 6) / 16) * 100 + "%" }} />))}
          {carTimeline.booked.map((seg, i) => (
            <div key={i} className="car-seg" style={{
              left: ((seg.s - carTimeline.startM) / (carTimeline.endM - carTimeline.startM)) * 100 + "%",
              width: ((seg.e - seg.s) / (carTimeline.endM - carTimeline.startM)) * 100 + "%",
              background: col("BIL"),
            }} title={fmtMin(seg.s) + "–" + fmtMin(seg.e) + " " + seg.b.title} />
          ))}
        </div>
        <div className="car-ticks">{[6,8,10,12,14,16,18,20,22].map((h) => <span key={h}>{pad(h)}</span>)}</div>

        {carBookings.length === 0 ? (
          <p className="car-free">{curVeh ? entityLabel(curVeh) + " är ledig hela dagen." : "Inget aktivt fordon – lägg till under Klienter & fordon."}</p>
        ) : (
          <>
            <div className="car-list">
              {carBookings.map((b) => (
                <div key={b.id} className={"car-row" + (dayConflicts.ids.has(b.id) ? " clash" : "")}>
                  <span className="car-time">{dayConflicts.ids.has(b.id) ? "⚠ " : ""}{timeChip(b) || "Tid saknas"}</span>
                  <span className="car-title">{!isVehicle(b.entity) ? <span className="car-ent" style={{ background: col(b.entity) }}>{b.entity === "V" ? "V" : b.entity}</span> : null}{b.title}{b.ansvarig ? " · " + b.ansvarig : ""}{b.repeat !== "once" ? " · " + repeatChip(b).toLowerCase() : ""}</span>
                  <span className="car-actions">
                    <button className="icon sm" onClick={() => openEdit(b)} aria-label="Redigera bokning">✎</button>
                    <button className="icon sm" onClick={() => removeActivity(b.id)} aria-label="Ta bort bokning">🗑</button>
                  </span>
                </div>
              ))}
            </div>
            {carTimeline.free.length > 0 && (
              <p className="car-free">Ledig: {carTimeline.free.map(([s, e]) => fmtMin(s) + "–" + fmtMin(e)).join(", ")}</p>
            )}
          </>
        )}
      </section>

      <section className="daypane">
        <div className="day-head">
          <h2>{WEEKDAYS_LONG[wdIndex(selDate)]} {selDate.getDate()} {MONTHS[selDate.getMonth()]}<span className="weektag">v. {isoWeek(selDate)}</span></h2>
          <div className="asg-actions">
            <button className="btn small mypass" onClick={openMittPass}>⭐ Mitt pass</button>
            <button className="btn small" onClick={() => setDayOverview(true)}>Dagens schema</button>
          </div>
        </div>

        {dayConflicts.pairs.length > 0 && (
          <button className="conflictbanner" onClick={() => setDayOverview(true)}>
            ⚠ {dayConflicts.pairs.length === 1 ? "En tidskrock" : dayConflicts.pairs.length + " tidskrockar"} idag – öppna dagens schema för detaljer
          </button>
        )}

        {loading && <div className="empty">Hämtar planeringen …</div>}
        {!loading && dayList.length === 0 && (
          <div className="empty">
            {activeAssignment
              ? "Inget planerat för " + activeAssignment.name + "s klienter eller verksamheten den här dagen."
              : "Inget planerat den här dagen. Tryck på ”Ny aktivitet” för att lägga till."}
          </div>
        )}

        {dayList.map((a) => {
          const comp = completionFor(a, selected);
          const hurOpen = !!expandedHur[a.id];
          const c = col(a.entity);
          const tc = timeChip(a);
          const rc = repeatChip(a);
          const missed = isPastDay && !comp;
          return (
            <article key={a.id} className={"act card" + (comp ? " done" : "")} style={{ borderLeftColor: c, background: comp ? undefined : tint(c, "0D") }}>
              <div className="act-row">
                <label className="check">
                  <input type="checkbox" checked={!!comp} onChange={() => toggleDone(a, selected)} />
                  <span className="box" aria-hidden="true">{comp ? "✓" : ""}</span>
                </label>
                <div className="act-main">
                  <div className="act-title">{dayConflicts.ids.has(a.id) ? "⚠ " : ""}{a.title}</div>
                  <div className="act-meta">
                    {tc && <span className="chip time">{tc}</span>}
                    <span className="chip solid" style={{ background: c }}>{entityLabel(a.entity)}</span>
                    {rc && <span className="chip weekly">{rc}</span>}
                    {isVehicle(a.transport) && <span className="chip carchip">🚗 {entityLabel(a.transport)} bokad</span>}
                    {a.transport === "annan" && <span className="chip">Annan transport</span>}
                    {a.ansvarig && <span className="chip">Ansvarig: {a.ansvarig}</span>}
                    {comp && (
                      <button className="chip signed clickable" onClick={() => setNoteModal({ activityId: a.id, dateKey: selected, text: comp.note || "" })} title="Lägg till/ändra anteckning">
                        {signatureText(comp)}{comp.note ? " 💬" : " ✎"}
                      </button>
                    )}
                    {missed && <span className="chip missed">Ej kvitterad</span>}
                  </div>
                  {comp?.note && <p className="comp-note">💬 {comp.note}</p>}
                </div>
                <div className="act-actions">
                  <button className="icon" onClick={() => openEdit(a)} aria-label="Redigera">✎</button>
                  <button className="icon" onClick={() => removeActivity(a.id)} aria-label="Ta bort">🗑</button>
                </div>
              </div>

              {a.hur && (
                <div className="hur">
                  <button className="hur-toggle" onClick={() => setExpandedHur((s) => ({ ...s, [a.id]: !hurOpen }))} aria-expanded={hurOpen}>
                    HUR gör vi? {hurOpen ? "▾" : "▸"}
                  </button>
                  {hurOpen && <p className="hur-text">{a.hur}</p>}
                </div>
              )}
            </article>
          );
        })}
      </section>

      {/* Modaler */}
      {dayOverview && (
        <div className="overlay" onClick={() => setDayOverview(false)}>
          <div className="modal card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>Dagens schema · {WEEKDAYS_LONG[wdIndex(selDate)]} {selDate.getDate()} {MONTHS[selDate.getMonth()]} <span className="weektag">v. {isoWeek(selDate)}</span></h3>
              <button className="icon" onClick={() => setDayOverview(false)} aria-label="Stäng">✕</button>
            </div>
            {dayAssignments.length > 0 && (
              <div className="ov-asg">{dayAssignments.map((p) => (<span key={p.id} className="chip">{p.name}{p.code ? " (" + p.code + ")" : ""}: {p.clients.join(", ")}</span>))}</div>
            )}
            {(handovers[selected] || []).length > 0 && (
              <div className="ov-notes">
                {(handovers[selected] || []).map((h) => (
                  <p key={h.id}>📌 {h.text} <span className="ov-note-who">– {staffByCode(h.code)?.name || h.code} {stampText(h)}</span></p>
                ))}
              </div>
            )}
            {dayConflicts.pairs.length > 0 && (
              <div className="ov-warn">
                <strong>⚠ Tidskrockar</strong>
                {dayConflicts.pairs.map(([a, b], i) => (
                  <p key={i}>{vehicleOf(a) && vehicleOf(a) === vehicleOf(b) && a.entity !== b.entity ? entityLabel(vehicleOf(a)) : entityLabel(a.entity)}: ”{a.title}” ({a.timeStart}–{a.timeEnd}) krockar med ”{b.title}” ({b.timeStart}–{b.timeEnd})</p>
                ))}
              </div>
            )}
            {allDay.length === 0 && <p className="empty">Inget planerat den här dagen.</p>}
            <div className="ov-list">
              {allDay.map((a) => {
                const c = col(a.entity);
                const comp = completionFor(a, selected);
                const missed = isPastDay && !comp && !isVehicle(a.entity);
                return (
                  <div key={a.id} className={"ov-row" + (dayConflicts.ids.has(a.id) ? " clash" : "") + (comp ? " done" : "")}>
                    <span className="ov-time">{timeChip(a) || "—"}</span>
                    <span className="ov-ent solid" style={{ background: tint(c, "E6"), color: "#fff" }}>{entityLabel(a.entity)}</span>
                    <span className="ov-title">
                      {dayConflicts.ids.has(a.id) ? "⚠ " : ""}{a.title}
                      {a.ansvarig ? <span className="ov-resp"> · {a.ansvarig}</span> : null}
                      {comp ? <span className="ov-sign"> {signatureText(comp)}</span> : null}
                      {missed ? <span className="ov-missed"> Ej kvitterad</span> : null}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="f-actions"><button className="btn primary" onClick={() => setDayOverview(false)}>Stäng</button></div>
          </div>
        </div>
      )}

      {clientView && (
        <div className="overlay" onClick={() => setClientView(null)}>
          <div className="modal card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{ color: col(clientView.entity) }}>{entityLabel(clientView.entity)} · vecka {isoWeek(addDays(clientView.weekStart, 3))}</h3>
              {clientView.entity !== "V" && (
                <button className="btn small" onClick={() => setExportView({ code: clientView.entity, text: buildUnderlag(clientView.entity), copied: false })}>📄 Underlag</button>
              )}
              <button className="icon" onClick={() => setClientView(null)} aria-label="Stäng">✕</button>
            </div>
            <div className="week-nav">
              <button className="nav" onClick={() => setClientView((v) => ({ ...v, weekStart: addDays(v.weekStart, -7) }))} aria-label="Föregående vecka">‹</button>
              <span>{clientView.weekStart.getDate()} {MONTHS[clientView.weekStart.getMonth()]} – {addDays(clientView.weekStart, 6).getDate()} {MONTHS[addDays(clientView.weekStart, 6).getMonth()]}</span>
              <button className="nav" onClick={() => setClientView((v) => ({ ...v, weekStart: addDays(v.weekStart, 7) }))} aria-label="Nästa vecka">›</button>
            </div>
            {weekDays.map((d, i) => {
              const k = toKey(d);
              const acts = activitiesOn(k).filter((a) => a.entity === clientView.entity);
              return (
                <div key={k} className={"wk-day" + (k === todayKey ? " istoday" : "")}>
                  <div className="wk-day-name">{WEEKDAYS_LONG[i]} {d.getDate()}/{d.getMonth() + 1}</div>
                  {acts.length === 0 && <div className="wk-none">–</div>}
                  {acts.map((a) => {
                    const comp = completionFor(a, k);
                    return (
                      <div key={a.id} className="wk-act" style={{ borderLeftColor: col(clientView.entity) }}>
                        <div className="wk-act-top">
                          <span className="wk-time">{timeChip(a) || ""}</span>
                          <span className="wk-title">{a.title}{a.repeat !== "once" ? " ↻" : ""}</span>
                          {comp && <span className="wk-sign">{signatureText(comp)}</span>}
                        </div>
                        {a.hur && <div className="wk-hur">{a.hur}</div>}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            <div className="f-actions"><button className="btn primary" onClick={() => setClientView(null)}>Stäng</button></div>
          </div>
        </div>
      )}

      {weekView && (
        <div className="overlay" onClick={() => setWeekView(null)}>
          <div className="modal card xwide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>Veckoöversikt <span className="weektag">v. {isoWeek(addDays(weekView.weekStart, 3))}</span></h3>
              <button className="icon" onClick={() => setWeekView(null)} aria-label="Stäng">✕</button>
            </div>
            <div className="week-nav">
              <button className="nav" onClick={() => setWeekView((v) => ({ weekStart: addDays(v.weekStart, -7) }))} aria-label="Föregående vecka">‹</button>
              <span>{weekView.weekStart.getDate()} {MONTHS[weekView.weekStart.getMonth()]} – {addDays(weekView.weekStart, 6).getDate()} {MONTHS[addDays(weekView.weekStart, 6).getMonth()]}</span>
              <button className="nav" onClick={() => setWeekView((v) => ({ weekStart: addDays(v.weekStart, 7) }))} aria-label="Nästa vecka">›</button>
            </div>
            <div className="matrix-wrap">
              <table className="matrix">
                <thead>
                  <tr><th className="m-day"></th>{ENTITIES.map((e) => (<th key={e} style={{ color: col(e) }}>{e === "V" ? "Verks." : isVehicle(e) ? "🚗 " + entityLabel(e) : e}</th>))}</tr>
                </thead>
                <tbody>
                  {Array.from({ length: 7 }, (_, i) => addDays(weekView.weekStart, i)).map((d, i) => {
                    const k = toKey(d);
                    const acts = activitiesOn(k);
                    return (
                      <tr key={k} className={k === todayKey ? "m-today" : ""}>
                        <td className="m-day"><span className="m-dayname">{WEEKDAYS[i]}</span><span className="m-daynum">{d.getDate()}/{d.getMonth() + 1}</span></td>
                        {ENTITIES.map((e) => {
                          const cell = acts.filter((a) => a.entity === e);
                          return (
                            <td key={e}>
                              {cell.map((a) => {
                                const comp = completionFor(a, k);
                                const missed = k < todayKey && !comp && !isVehicle(e);
                                return (
                                  <div key={a.id} className={"m-act" + (comp ? " done" : "") + (missed ? " miss" : "")}
                                    style={{ borderLeftColor: col(e), background: tint(col(e), "10") }}
                                    title={a.title + (a.hur ? "\n\nHUR: " + a.hur : "")}>
                                    {timeChip(a) && <span className="m-time">{timeChip(a)}</span>}
                                    <span className="m-title">{comp ? "✓ " : missed ? "! " : ""}{a.title}</span>
                                  </div>
                                );
                              })}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="hint" style={{ marginTop: 10, marginBottom: 0 }}>✓ = kvitterad · ! = passerad utan kvittering. Dra i sidled för att se alla kolumner på mobil.</p>
            <div className="f-actions"><button className="btn primary" onClick={() => setWeekView(null)}>Stäng</button></div>
          </div>
        </div>
      )}

      {carWeek && (
        <div className="overlay" onClick={() => setCarWeek(null)}>
          <div className="modal card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>🚗 {entityLabel(curVeh) || "Fordon"} · veckan <span className="weektag">v. {isoWeek(addDays(carWeek.weekStart, 3))}</span></h3>
              <button className="icon" onClick={() => setCarWeek(null)} aria-label="Stäng">✕</button>
            </div>
            <div className="week-nav">
              <button className="nav" onClick={() => setCarWeek((v) => ({ weekStart: addDays(v.weekStart, -7) }))} aria-label="Föregående vecka">‹</button>
              <span>{carWeek.weekStart.getDate()} {MONTHS[carWeek.weekStart.getMonth()]} – {addDays(carWeek.weekStart, 6).getDate()} {MONTHS[addDays(carWeek.weekStart, 6).getMonth()]}</span>
              <button className="nav" onClick={() => setCarWeek((v) => ({ weekStart: addDays(v.weekStart, 7) }))} aria-label="Nästa vecka">›</button>
            </div>
            <div className="cw-ticks">
              <span className="cw-dayspace"></span>
              <div className="cw-tickline">{[6,8,10,12,14,16,18,20,22].map((h) => <span key={h}>{pad(h)}</span>)}</div>
            </div>
            {Array.from({ length: 7 }, (_, i) => addDays(carWeek.weekStart, i)).map((d, i) => {
              const k = toKey(d);
              const info = carDayInfo(k);
              return (
                <div key={k} className={"cw-row" + (k === todayKey ? " istoday" : "")}>
                  <button className="cw-day" onClick={() => { selectDay(k); setCarWeek(null); }} title="Gå till dagen">
                    <span className="cw-dayname">{WEEKDAYS[i]}</span>
                    <span className="cw-daynum">{d.getDate()}/{d.getMonth() + 1}</span>
                  </button>
                  <div className="cw-line">
                    <div className="car-timeline slim">
                      {[8,10,12,14,16,18,20].map((h) => (<div key={h} className="car-grid" style={{ left: ((h - 6) / 16) * 100 + "%" }} />))}
                      {info.booked.map((seg, j) => (
                        <div key={j} className="car-seg" style={{
                          left: ((seg.s - info.startM) / (info.endM - info.startM)) * 100 + "%",
                          width: ((seg.e - seg.s) / (info.endM - info.startM)) * 100 + "%",
                          background: col("BIL"),
                        }} title={fmtMin(seg.s) + "–" + fmtMin(seg.e) + " " + seg.b.title + (seg.b.ansvarig ? " · " + seg.b.ansvarig : "")} />
                      ))}
                    </div>
                    <div className="cw-info">
                      {info.bookings.length === 0
                        ? <span className="cw-free">Ledig hela dagen</span>
                        : <>
                            {info.bookings.map((b) => (
                              <span key={b.id} className="cw-booking">{timeChip(b) || "tid saknas"} {!isVehicle(b.entity) ? <span className="car-ent" style={{ background: col(b.entity) }}>{b.entity === "V" ? "V" : b.entity}</span> : null}{b.title}{b.ansvarig ? " · " + b.ansvarig : ""}</span>
                            ))}
                            {info.free.length > 0 && (<span className="cw-free">Ledig: {info.free.map(([s, e]) => fmtMin(s) + "–" + fmtMin(e)).join(", ")}</span>)}
                          </>}
                    </div>
                  </div>
                </div>
              );
            })}
            <p className="hint" style={{ marginTop: 10, marginBottom: 0 }}>Mörka block = bokad (06–22). Tryck på en dag för att gå dit och boka.</p>
            <div className="f-actions"><button className="btn primary" onClick={() => setCarWeek(null)}>Stäng</button></div>
          </div>
        </div>
      )}

      {mittPass && myAssignment && (() => {
        const mine = fullDayList.filter((a) => a.entity === "V" || myAssignment.clients.includes(a.entity));
        const isToday = selected === todayKey;
        const nextId = isToday ? (mine.find((a) => !completionFor(a, selected))?.id || null) : null;
        return (
          <div className="overlay" onClick={() => setMittPass(false)}>
            <div className="modal card wide" onClick={(e) => e.stopPropagation()}>
              <div className="modal-head">
                <h3>⭐ Mitt pass · {myAssignment.name} <span className="weektag">{myAssignment.clients.join(", ")} + verksamheten</span></h3>
                <button className="icon" onClick={() => setMittPass(false)} aria-label="Stäng">✕</button>
              </div>
              <p className="hint">{WEEKDAYS_LONG[wdIndex(selDate)]} {selDate.getDate()} {MONTHS[selDate.getMonth()]} · aktiviteterna i tidsordning med HUR:et framme.</p>
              {mine.length === 0 && <p className="empty">Inget planerat för dina klienter eller verksamheten idag.</p>}
              {mine.map((a) => {
                const comp = completionFor(a, selected);
                const c = col(a.entity);
                const isNext = a.id === nextId;
                return (
                  <div key={a.id} className={"mp-act" + (comp ? " done" : "") + (isNext ? " next" : "")} style={{ borderLeftColor: c, background: comp ? undefined : tint(c, "0D") }}>
                    {isNext && <div className="mp-next">NÄSTA</div>}
                    <div className="mp-top">
                      <span className="mp-time">{timeChip(a) || "—"}</span>
                      <span className="mp-ent" style={{ background: c }}>{entityLabel(a.entity)}</span>
                      <span className="mp-title">{a.title}</span>
                    </div>
                    {a.hur && <p className="mp-hur">{a.hur}</p>}
                    <div className="mp-foot">
                      {comp
                        ? <button className="chip signed clickable" onClick={() => setNoteModal({ activityId: a.id, dateKey: selected, text: comp.note || "" })}>{signatureText(comp)}{comp.note ? " 💬" : " ✎"}</button>
                        : <button className="btn small kvitt" onClick={() => toggleDone(a, selected)}>Kvittera ✓</button>}
                    </div>
                    {comp?.note && <p className="comp-note">💬 {comp.note}</p>}
                  </div>
                );
              })}
              <div className="f-actions"><button className="btn primary" onClick={() => setMittPass(false)}>Stäng</button></div>
            </div>
          </div>
        );
      })()}

      {followUp && (() => {
        const days = Array.from({ length: 7 }, (_, i) => addDays(followUp.weekStart, i));
        const stats = {};
        ["V", ...CLIENTS].forEach((e) => { stats[e] = { planned: 0, done: 0, missed: 0 }; });
        const missedList = [];
        days.forEach((d) => {
          const k = toKey(d);
          activitiesOn(k).forEach((a) => {
            if (isVehicle(a.entity)) return;
            const s = stats[a.entity];
            if (!s) return; // t.ex. inaktiverad klient – historiken finns kvar i dagsvyerna men räknas inte här
            s.planned++;
            const comp = completionFor(a, k);
            if (comp) s.done++;
            else if (k < todayKey) { s.missed++; missedList.push({ a, k }); }
          });
        });
        const tot = Object.values(stats).reduce((acc, s) => ({ planned: acc.planned + s.planned, done: acc.done + s.done, missed: acc.missed + s.missed }), { planned: 0, done: 0, missed: 0 });
        return (
          <div className="overlay" onClick={() => setFollowUp(null)}>
            <div className="modal card wide" onClick={(e) => e.stopPropagation()}>
              <div className="modal-head">
                <h3>📊 Uppföljning <span className="weektag">v. {isoWeek(addDays(followUp.weekStart, 3))}</span></h3>
                <button className="icon" onClick={() => setFollowUp(null)} aria-label="Stäng">✕</button>
              </div>
              <div className="week-nav">
                <button className="nav" onClick={() => setFollowUp((v) => ({ weekStart: addDays(v.weekStart, -7) }))} aria-label="Föregående vecka">‹</button>
                <span>{followUp.weekStart.getDate()} {MONTHS[followUp.weekStart.getMonth()]} – {addDays(followUp.weekStart, 6).getDate()} {MONTHS[addDays(followUp.weekStart, 6).getMonth()]}</span>
                <button className="nav" onClick={() => setFollowUp((v) => ({ weekStart: addDays(v.weekStart, 7) }))} aria-label="Nästa vecka">›</button>
              </div>
              {["V", ...CLIENTS].map((e) => {
                const s = stats[e];
                const pct = s.planned ? Math.round((s.done / s.planned) * 100) : null;
                return (
                  <div key={e} className="fu-row">
                    <span className="fu-name" style={{ color: col(e) }}>{entityLabel(e)}</span>
                    <div className="fu-barwrap"><div className="fu-bar" style={{ width: (pct ?? 0) + "%", background: col(e) }} /></div>
                    <span className="fu-nums">{s.planned === 0 ? "–" : s.done + " av " + s.planned + (s.missed > 0 ? " · " + s.missed + " missad" + (s.missed > 1 ? "e" : "") : "")}</span>
                  </div>
                );
              })}
              <div className="fu-total">
                Totalt: {tot.done} av {tot.planned} kvitterade{tot.planned ? " (" + Math.round((tot.done / tot.planned) * 100) + " %)" : ""}
                {tot.missed > 0 ? " · " + tot.missed + " ej kvitterade på passerade dagar" : ""}
              </div>
              {missedList.length > 0 && (
                <div className="fu-missed">
                  <strong>Ej kvitterade (passerade dagar)</strong>
                  {missedList.slice(0, 10).map(({ a, k }, i) => (
                    <p key={i}><span style={{ color: col(a.entity), fontWeight: 800 }}>{entityLabel(a.entity)}</span> · {WEEKDAYS[wdIndex(fromKey(k))]} {fromKey(k).getDate()}/{fromKey(k).getMonth() + 1} · {a.title}{timeChip(a) ? " (" + timeChip(a) + ")" : ""}</p>
                  ))}
                  {missedList.length > 10 && <p>… och {missedList.length - 10} till.</p>}
                </div>
              )}
              <div className="f-actions"><button className="btn primary" onClick={() => setFollowUp(null)}>Stäng</button></div>
            </div>
          </div>
        );
      })()}

      {form && (
        <div className="overlay" onClick={() => setForm(null)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <h3>{editingId ? "Redigera" : isVehicle(form.entity) ? "Boka " + entityLabel(form.entity).toLowerCase() : "Ny aktivitet"}</h3>
            <label className="f-label">{isVehicle(form.entity) ? "Ärende" : "Vad ska göras?"}
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder={isVehicle(form.entity) ? "T.ex. Läkarbesök, inköp Willys" : "T.ex. Storstädning gemensamma utrymmen"} />
            </label>
            <label className="f-label">{form.repeat === "once" ? "Datum" : "Startdatum"}
              <input type="date" value={form.date} onChange={(e) => {
                const nd = e.target.value;
                setForm((f) => ({ ...f, date: nd, days: f.repeat !== "once" && f.days.length ? f.days : nd ? [wdIndex(fromKey(nd))] : [] }));
              }} />
            </label>
            <div className="f-row">
              <TimeSelect label="Starttid" value={form.timeStart} onChange={(v) => setForm({ ...form, timeStart: v })} />
              <TimeSelect label="Sluttid" value={form.timeEnd} onChange={(v) => setForm({ ...form, timeEnd: v })} />
            </div>
            {form.timeStart && form.timeEnd && form.timeEnd <= form.timeStart && (
              <p className="warn">Sluttiden ligger före starttiden – kontrollera tiderna.</p>
            )}
            <div className="f-label">Hur ofta?
              <div className="seg">
                {REPEATS.map((r) => (
                  <button key={r.id} className={form.repeat === r.id ? "on rep" : ""}
                    onClick={() => setForm((f) => ({ ...f, repeat: r.id, days: f.days.length ? f.days : f.date ? [wdIndex(fromKey(f.date))] : [] }))}>
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
            {form.repeat !== "once" && (
              <div className="f-label">Vilka veckodagar?
                <div className="seg daysseg">
                  {WEEKDAYS.map((d, i) => (
                    <button key={d} className={form.days.includes(i) ? "on rep" : ""} onClick={() => toggleFormDay(i)}>{d}</button>
                  ))}
                </div>
                {form.days.length === 0 && <p className="warn" style={{ marginTop: 8 }}>Välj minst en veckodag.</p>}
                {form.repeat === "biweekly" && form.date && (
                  <p className="hint" style={{ marginTop: 6, marginBottom: 0 }}>
                    Återkommer varannan vecka från och med v. {isoWeek(fromKey(form.date))} ({isoWeek(fromKey(form.date)) % 2 === 0 ? "jämna" : "udda"} veckor).
                  </p>
                )}
              </div>
            )}
            <div className="f-label">Gäller
              <div className="seg">
                {ENTITIES.map((e) => {
                  const on = form.entity === e;
                  const c = col(e);
                  return (
                    <button key={e} className={on ? "on" : ""} style={on ? { background: tint(c), borderColor: c, color: c } : {}}
                      onClick={() => setForm({ ...form, entity: e })}>
                      {entityLabel(e)}
                    </button>
                  );
                })}
              </div>
            </div>
            {!isVehicle(form.entity) && (
              <div className="f-label">Transport
                <div className="seg">
                  {[["ingen","Ingen"], ...VEHICLES.map((v) => [v, "🚗 " + entityLabel(v)]), ["annan","Annan (buss, taxi …)"]].map(([id, label]) => (
                    <button key={id} className={form.transport === id ? "on rep" : ""} onClick={() => setForm({ ...form, transport: id })}>{label}</button>
                  ))}
                </div>
                {isVehicle(form.transport) && (
                  <p className="hint" style={{ marginTop: 6, marginBottom: 0 }}>
                    {form.timeStart && form.timeEnd
                      ? entityLabel(form.transport) + " bokas automatiskt " + form.timeStart + "–" + form.timeEnd + " och syns i fordonets kalender. Vid krock med annan bokning varnar verktyget."
                      : "Ange start- och sluttid så bokas " + entityLabel(form.transport).toLowerCase() + " automatiskt på de tiderna."}
                  </p>
                )}
              </div>
            )}
            <label className="f-label hur-label">HUR ska det genomföras?
              <textarea rows={4} value={form.hur} onChange={(e) => setForm({ ...form, hur: e.target.value })}
                placeholder="Beskriv tillvägagångssättet – t.ex. bemötande, hjälpmedel, ordning på moment, vad som är viktigt att tänka på." />
            </label>
            {!isVehicle(form.entity) && (() => {
              const custom = form.ibicCustom || (form.ibic && !IBIC_FLAT.includes(form.ibic));
              return (
                <div className="f-label">IBIC/ICF-kod (valfritt)
                  <select
                    className="ibic-select"
                    value={custom ? "__custom" : (form.ibic || "")}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === "__custom") setForm({ ...form, ibicCustom: true, ibic: "" });
                      else setForm({ ...form, ibicCustom: false, ibic: v });
                    }}
                  >
                    <option value="">– Ingen kod –</option>
                    {IBIC_GROUPS.map(([group, codes]) => (
                      <optgroup key={group} label={group}>
                        {codes.map((c) => <option key={c} value={c}>{c}</option>)}
                      </optgroup>
                    ))}
                    <option value="__custom">Egen kod …</option>
                  </select>
                  {custom && (
                    <input style={{ marginTop: 6 }} value={form.ibic || ""} autoFocus
                      onChange={(e) => setForm({ ...form, ibic: e.target.value })}
                      placeholder="Skriv egen kod, t.ex. d155 Att förvärva färdigheter" />
                  )}
                </div>
              );
            })()}
            <label className="f-label">{isVehicle(form.entity) ? "Vem bokar? (valfritt)" : "Ansvarig (valfritt)"}
              <input value={form.ansvarig} onChange={(e) => setForm({ ...form, ansvarig: e.target.value })} placeholder="Namn eller kod" />
            </label>
            <div className="f-actions">
              <button className="btn" onClick={() => setForm(null)}>Avbryt</button>
              <button className="btn primary" disabled={!form.title.trim() || !form.date || (form.repeat !== "once" && form.days.length === 0)} onClick={saveForm}>
                {editingId ? "Spara ändringar" : isVehicle(form.entity) ? "Boka" : "Lägg till"}
              </button>
            </div>
          </div>
        </div>
      )}

      {signModal && (
        <div className="overlay" onClick={() => setSignModal(null)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <h3>{signModal.activity ? "Kvittera: " + signModal.activity.title : "Vem är du?"}</h3>
            <p className="hint">
              {signModal.activity
                ? "Ange din kod så syns det för kollegorna att aktiviteten är utförd och av vem."
                : "Ange din kod så kvitteras dina aktiviteter automatiskt med din signatur."}
            </p>
            <label className="f-label">Din kod (3 siffror)
              <input inputMode="numeric" maxLength={3} autoFocus value={signModal.code}
                onChange={(e) => setSignModal({ ...signModal, code: e.target.value.replace(/\D/g, "").slice(0, 3) })}
                placeholder="T.ex. 104" />
            </label>
            {validCode(signModal.code) && staffByCode(signModal.code) && (<p className="found">✓ {staffByCode(signModal.code).name}</p>)}
            {validCode(signModal.code) && !staffByCode(signModal.code) && (
              <>
                <p className="hint">Koden finns inte i personallistan ännu. Skriv ditt namn så registreras du.</p>
                <label className="f-label">Ditt namn
                  <input value={signModal.newName || ""} onChange={(e) => setSignModal({ ...signModal, newName: e.target.value })} placeholder="Förnamn räcker" />
                </label>
              </>
            )}
            {signModal.activity && (
              <label className="f-label">Anteckning (valfritt)
                <textarea rows={2} value={signModal.note || ""} onChange={(e) => setSignModal({ ...signModal, note: e.target.value })}
                  placeholder="T.ex. ”åt bra”, ”avböjde promenad, erbjöd igen kl 14”" />
              </label>
            )}
            <div className="f-actions">
              <button className="btn" onClick={() => setSignModal(null)}>Avbryt</button>
              <button className="btn primary"
                disabled={!validCode(signModal.code) || (!staffByCode(signModal.code) && !signModal.newName?.trim())}
                onClick={() => {
                  if (signModal.activity) { confirmSign(); return; }
                  const m = signModal;
                  const needReg = !staffByCode(m.code);
                  setCurrentCode(m.code);
                  setSignModal(null);
                  if (needReg) run(() => api.addStaff(m.code, m.newName.trim()));
                }}>
                {signModal.activity ? "Kvittera ✓" : "Spara"}
              </button>
            </div>
          </div>
        </div>
      )}

      {noteModal && (
        <div className="overlay" onClick={() => setNoteModal(null)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <h3>Anteckning</h3>
            <p className="hint">En kort notering om hur aktiviteten gick. Syns för kollegorna på aktivitetskortet.</p>
            <label className="f-label">Anteckning
              <textarea rows={3} autoFocus value={noteModal.text} onChange={(e) => setNoteModal({ ...noteModal, text: e.target.value })}
                placeholder="T.ex. ”åt bra”, ”avböjde promenad, erbjöd igen kl 14”" />
            </label>
            <div className="f-actions">
              <button className="btn" onClick={() => setNoteModal(null)}>Avbryt</button>
              <button className="btn primary" onClick={saveNote}>Spara</button>
            </div>
          </div>
        </div>
      )}

      {asgForm && (
        <div className="overlay" onClick={() => setAsgForm(null)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <h3>{asgForm.id ? "Redigera ansvar" : "Mitt ansvar " + selDate.getDate() + " " + MONTHS[selDate.getMonth()]}</h3>
            <label className="f-label">Din kod (3 siffror)
              <input inputMode="numeric" maxLength={3} value={asgForm.code}
                onChange={(e) => setAsgForm({ ...asgForm, code: e.target.value.replace(/\D/g, "").slice(0, 3) })}
                placeholder="T.ex. 104" />
            </label>
            {asgStaff && <p className="found">✓ {asgStaff.name}</p>}
            {asgNeedsName && (
              <>
                <p className="hint">Koden finns inte i personallistan ännu. Skriv ditt namn så registreras du.</p>
                <label className="f-label">Ditt namn
                  <input value={asgForm.newName || ""} onChange={(e) => setAsgForm({ ...asgForm, newName: e.target.value })} placeholder="Förnamn räcker" />
                </label>
              </>
            )}
            <div className="f-label">Vilka klienter jobbar du med idag?
              <div className="seg">
                {CLIENTS.map((c) => {
                  const on = asgForm.clients.includes(c);
                  const cc = col(c);
                  return (
                    <button key={c} className={on ? "on" : ""} style={on ? { background: tint(cc), borderColor: cc, color: cc } : {}}
                      onClick={() => toggleAsgClient(c)}>{c}</button>
                  );
                })}
              </div>
            </div>
            <p className="hint">Verksamhetens aktiviteter visas alltid i din vy, oavsett vilka klienter du väljer.</p>
            <div className="f-actions">
              <button className="btn" onClick={() => setAsgForm(null)}>Avbryt</button>
              <button className="btn primary"
                disabled={!validCode(asgForm.code) || asgForm.clients.length === 0 || (asgNeedsName && !asgForm.newName?.trim())}
                onClick={saveAsg}>
                {asgForm.id ? "Spara ändringar" : "Spara ansvar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {staffPanel && (
        <div className="overlay" onClick={() => setStaffPanel(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <h3>Personal</h3>
            <p className="hint">Varje person får en kod på tre siffror – den används för dagens ansvar och kvitteringar. Telefonnummer är valfritt och blir tryckbart: perfekt när en vikarie snabbt behöver ringa ordinarie personal.</p>
            {staff.length === 0 && <p className="empty tight">Ingen personal tillagd ännu.</p>}
            {staff.map((s) => (
              <div key={s.code} className="color-row">
                <span className="ent-code">{s.code}</span>
                <input className="ent-label" defaultValue={s.name} key={"n" + s.code + s.name}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== s.name) run(() => api.upsertStaff({ ...s, name: v })); }} />
                <input className="ent-label phone" defaultValue={s.phone || ""} key={"p" + s.code + (s.phone || "")}
                  placeholder="Telefon" inputMode="tel"
                  onBlur={(e) => { const v = e.target.value.trim(); if (v !== (s.phone || "")) run(() => api.upsertStaff({ ...s, phone: v })); }} />
                {s.phone ? <a className="callbtn" href={"tel:" + s.phone.replace(/[^+\d]/g, "")} aria-label={"Ring " + s.name}>📞</a> : null}
                <button className="icon sm" onClick={() => removeStaffRow(s.code)} aria-label={"Ta bort " + s.name}>🗑</button>
              </div>
            ))}
            <div className="f-row" style={{ marginTop: 14 }}>
              <label className="f-label" style={{ maxWidth: 110 }}>Kod
                <input inputMode="numeric" maxLength={3} value={staffDraft.code}
                  onChange={(e) => setStaffDraft({ ...staffDraft, code: e.target.value.replace(/\D/g, "").slice(0, 3) })} placeholder="123" />
              </label>
              <label className="f-label">Namn
                <input value={staffDraft.name} onChange={(e) => setStaffDraft({ ...staffDraft, name: e.target.value })} placeholder="Förnamn räcker" />
              </label>
              <label className="f-label" style={{ maxWidth: 150 }}>Telefon (valfritt)
                <input inputMode="tel" value={staffDraft.phone} onChange={(e) => setStaffDraft({ ...staffDraft, phone: e.target.value })} placeholder="070-…" />
              </label>
            </div>
            <div className="f-actions">
              <button className="btn" onClick={() => setStaffPanel(false)}>Stäng</button>
              <button className="btn primary" disabled={!validCode(staffDraft.code) || !staffDraft.name.trim()} onClick={addStaffRow}>Lägg till</button>
            </div>
          </div>
        </div>
      )}

      {colorPanel && (
        <div className="overlay" onClick={() => setColorPanel(false)}>
          <div className="modal card" onClick={(e) => e.stopPropagation()}>
            <h3>Klienter, fordon & färger</h3>
            <label className="f-label">Verksamhetens namn
              <input key={org} defaultValue={org} placeholder="T.ex. Nyby gruppbostad"
                onBlur={(e) => { const v = e.target.value.trim(); if (v !== org) run(() => api.saveOrg(v)); }} />
            </label>
            <p className="hint">Namnet visas i appens sidhuvud, för alla som använder verktyget. Inaktivera en klient om lägenheten står tom eller någon flyttar – historiken finns kvar på gamla datum, men klienten försvinner ur alla väljare. Lägg till fler fordon om verksamheten får det.</p>

            <div className="color-row">
              <span className="color-name">Verksamheten</span>
              <input type="color" value={col("V")} onChange={(ev) => { const c = { ...colors, V: ev.target.value }; setColors(c); run(() => api.saveColors(c)); }} aria-label="Färg för verksamheten" />
            </div>

            {[...clientRows, ...vehicleRows].map((e) => (
              <div key={e.code} className={"color-row" + (e.active ? "" : " inactive")}>
                <span className="ent-code">{e.kind === "vehicle" ? "🚗" : e.code}</span>
                <input className="ent-label" value={e.label}
                  onChange={(ev) => setEntities(entities.map((x) => x.code === e.code ? { ...x, label: ev.target.value } : x))}
                  onBlur={(ev) => run(() => api.upsertEntity({ ...e, label: ev.target.value.trim() || e.code }))} />
                <input type="color" value={e.color}
                  onChange={(ev) => setEntities(entities.map((x) => x.code === e.code ? { ...x, color: ev.target.value } : x))}
                  onBlur={(ev) => run(() => api.upsertEntity({ ...e, color: ev.target.value }))}
                  aria-label={"Färg för " + e.label} />
                <button className={"btn small toggle" + (e.active ? " on" : "")}
                  onClick={() => run(() => api.upsertEntity({ ...e, active: !e.active }))}>
                  {e.active ? "Aktiv" : "Inaktiv"}
                </button>
              </div>
            ))}

            <div className="f-row" style={{ marginTop: 16, alignItems: "flex-end" }}>
              <div className="f-label" style={{ maxWidth: 130 }}>Typ
                <div className="seg">
                  <button className={entityDraft.kind === "client" ? "on rep" : ""} onClick={() => setEntityDraft({ ...entityDraft, kind: "client" })}>Klient</button>
                  <button className={entityDraft.kind === "vehicle" ? "on rep" : ""} onClick={() => setEntityDraft({ ...entityDraft, kind: "vehicle" })}>Fordon</button>
                </div>
              </div>
              <label className="f-label" style={{ maxWidth: 90 }}>Kod
                <input value={entityDraft.code} maxLength={6}
                  onChange={(e) => setEntityDraft({ ...entityDraft, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
                  placeholder={entityDraft.kind === "vehicle" ? "BIL2" : "R7"} />
              </label>
              <label className="f-label">Namn
                <input value={entityDraft.label} onChange={(e) => setEntityDraft({ ...entityDraft, label: e.target.value })}
                  placeholder={entityDraft.kind === "vehicle" ? "T.ex. Bussen" : "T.ex. R7"} />
              </label>
            </div>
            <div className="f-actions">
              <button className="btn" onClick={() => setColorPanel(false)}>Stäng</button>
              <button className="btn primary"
                disabled={!entityDraft.code || entityByCode[entityDraft.code] !== undefined}
                onClick={() => {
                  const palette = ["#3E6E93","#4E8A5A","#7B5EA7","#B85C79","#2E8C8C","#C25B4E","#8A6FBF","#5B8A3C"];
                  const d = entityDraft;
                  setEntityDraft({ code: "", label: "", kind: d.kind });
                  run(() => api.upsertEntity({
                    code: d.code, label: d.label.trim() || d.code, kind: d.kind,
                    color: d.kind === "vehicle" ? "#4A4E57" : palette[clientRows.length % palette.length],
                    active: true, sort: entities.length + 1,
                  }));
                }}>
                Lägg till
              </button>
            </div>
          </div>
        </div>
      )}

      {exportView && (
        <div className="overlay" onClick={() => setExportView(null)}>
          <div className="modal card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>📄 Genomförandeplansunderlag · {exportView.code === "ALLA" ? "alla klienter" : entityLabel(exportView.code)}</h3>
              <button className="icon" onClick={() => setExportView(null)} aria-label="Stäng">✕</button>
            </div>
            <p className="hint">Sammanställt från klientens aktiviteter (VAD–NÄR–HUR, grupperat på IBIC-kod). Kopiera in i ordinarie dokumentationssystem och komplettera där – underlaget innehåller inga sekretessuppgifter.</p>
            <textarea className="export-text" readOnly rows={16} value={exportView.text} onFocus={(e) => e.target.select()} />
            <div className="f-actions">
              <button className="btn" onClick={downloadUnderlag}>Ladda ner (.txt)</button>
              <button className="btn primary" onClick={async () => {
                try { await navigator.clipboard.writeText(exportView.text); setExportView({ ...exportView, copied: true }); }
                catch (e) { window.alert("Markera texten och kopiera manuellt (Ctrl/Cmd+C)."); }
              }}>{exportView.copied ? "Kopierad ✓" : "Kopiera"}</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.msg}</span>
          <button onClick={() => { clearTimeout(toastTimer.current); const f = toast.undoFn; setToast(null); f(); }}>Ångra</button>
        </div>
      )}

      <footer className="app-foot">
        © 2026 Alexander Lundgren. Utvecklat på egen tid med privata verktyg.<br />
        Verktyget och dess design skyddas av upphovsrätt.
      </footer>

      <nav className="bottombar" aria-label="Snabbval">
        <button onClick={goToday}><span className="bb-ico">📅</span>Idag</button>
        <button onClick={openMittPass}><span className="bb-ico">⭐</span>Mitt pass</button>
        <button onClick={() => setDayOverview(true)}><span className="bb-ico">🗓</span>Schema</button>
        <button onClick={() => setCarWeek({ weekStart: mondayOf(selDate) })}><span className="bb-ico">🚗</span>Bilen</button>
        <button className="bb-add" onClick={() => openNew()}><span className="bb-ico">＋</span>Ny</button>
      </nav>
    </div>
  );
}

/* En kalenderrad (för att undvika fragment-nycklar i loopen) */
function FragmentRow({ week, wi, activitiesOn, col, selected, todayKey, view, selectDay }) {
  return (
    <>
      <div className="wk-num">{isoWeek(week[3])}</div>
      {week.map((d) => {
        const k = toKey(d);
        const acts = activitiesOn(k);
        const dim = d.getMonth() !== view.m;
        return (
          <button key={k}
            className={"day" + (dim ? " dim" : "") + (k === selected ? " sel" : "") + (k === todayKey ? " today" : "")}
            onClick={() => selectDay(k)}>
            <span className="daynum">{d.getDate()}</span>
            <span className="dots">{acts.slice(0, 5).map((a, i) => (<span key={i} className="dot" style={{ background: col(a.entity) }} />))}</span>
          </button>
        );
      })}
    </>
  );
}

/* ---------- Stil (samma som artifact-versionen) ---------- */
const css = `
  :root{
    --bg:#EEF2F0; --ink:#1E2B27; --muted:#5E6F69; --card:#FFFFFF;
    --pine:#2F5D51; --pine-dk:#234A40;
    --line:#D8DFDC; --radius:14px;
  }
  *{box-sizing:border-box; margin:0}
  .app{
    min-height:100vh; background:var(--bg); color:var(--ink);
    font-family:"Avenir Next","Segoe UI",system-ui,sans-serif;
    max-width:760px; margin:0 auto; padding:16px 14px 60px;
  }
  .top{display:flex; align-items:flex-end; justify-content:space-between; gap:12px; padding:8px 2px 16px; flex-wrap:wrap}
  .top-right{display:flex; align-items:center; gap:10px; flex-wrap:wrap}
  .whoami{border:1.5px solid var(--line); background:#fff; border-radius:999px; padding:8px 14px; font-size:13px; font-weight:700; cursor:pointer; color:var(--pine); font-family:inherit}
  .eyebrow{font-size:11px; letter-spacing:.14em; text-transform:uppercase; color:var(--pine); font-weight:700}
  .brand{display:flex; align-items:center; gap:12px}
  .logo{width:46px; height:46px; flex-shrink:0; border-radius:13px; box-shadow:0 2px 6px rgba(30,43,39,.18)}
  h1{font-size:30px; font-weight:800; letter-spacing:-.02em}
  h2{font-size:17px; font-weight:700; margin:0; display:flex; align-items:center; gap:10px; flex-wrap:wrap}
  .weektag{font-size:12px; font-weight:700; color:var(--pine); background:#DDE8E4; border-radius:999px; padding:2px 10px}
  .card{background:var(--card); border:1px solid var(--line); border-radius:var(--radius); box-shadow:0 1px 3px rgba(30,43,39,.06)}
  .banner{background:#F8E2DE; color:#7A2E22; border-radius:10px; padding:10px 14px; font-size:14px; margin-bottom:12px}
  .hint{font-size:13px; color:var(--muted); margin-bottom:14px; line-height:1.5}
  .hint.tight{margin-bottom:8px}
  .warn{font-size:13px; color:#9A4A2A; background:#F8ECE2; border-radius:8px; padding:7px 11px; margin:-4px 0 12px}
  .found{font-size:14px; font-weight:700; color:#3D7A4E; margin:-6px 0 12px}

  .btn{border:1px solid var(--line); background:#fff; color:var(--ink); border-radius:10px; padding:10px 16px; font-size:14px; font-weight:600; cursor:pointer}
  .btn.small{padding:7px 13px; font-size:13px; white-space:nowrap}
  .btn.primary{background:var(--pine); border-color:var(--pine); color:#fff}
  .btn.primary:disabled{opacity:.45; cursor:default}
  .btn.primary:not(:disabled):hover{background:var(--pine-dk)}
  .linkbtn{border:none; background:none; color:var(--pine); font-size:12px; font-weight:700; cursor:pointer; text-decoration:underline; padding:0}

  /* Kalender */
  .cal{padding:14px}
  .cal-head{display:flex; align-items:center; justify-content:space-between; margin-bottom:10px}
  .cal-title{font-weight:800; font-size:17px; text-transform:capitalize; display:flex; align-items:center; gap:10px}
  .todaybtn{border:1.5px solid var(--line); background:#fff; border-radius:999px; padding:4px 12px; font-size:12px; font-weight:700; cursor:pointer; color:var(--pine); font-family:inherit; text-transform:none}
  .nav{border:none; background:#EDF2F0; border-radius:8px; width:34px; height:34px; font-size:19px; cursor:pointer; color:var(--pine)}
  .cal-grid{display:grid; grid-template-columns:26px repeat(7,1fr); gap:3px}
  .wk-label,.wd{font-size:11px; color:var(--muted); text-align:center; padding:4px 0; font-weight:600}
  .wk-num{font-size:11px; color:var(--pine); font-weight:700; display:flex; align-items:center; justify-content:center; background:#E6EEEB; border-radius:6px}
  .day{border:none; background:transparent; border-radius:9px; padding:5px 2px 4px; min-height:46px; cursor:pointer; display:flex; flex-direction:column; align-items:center; gap:3px}
  .day:hover{background:#E7EDEA}
  .day.dim .daynum{color:#B7C2BD}
  .day.today .daynum{outline:2px solid var(--pine); outline-offset:2px; border-radius:50%}
  .day.sel{background:var(--pine)}
  .day.sel .daynum{color:#fff}
  .day.sel .dot{box-shadow:0 0 0 1.5px #fff}
  .daynum{font-size:13px; font-weight:600; width:22px; height:22px; display:flex; align-items:center; justify-content:center}
  .dots{display:flex; gap:2px; flex-wrap:wrap; justify-content:center}
  .dot{width:7px; height:7px; border-radius:50%; display:inline-block; flex-shrink:0}
  .legend{display:flex; gap:12px 16px; margin-top:12px; font-size:12px; color:var(--muted); flex-wrap:wrap; align-items:center}
  .legend span{display:flex; align-items:center; gap:6px}

  /* Klientscheman */
  .clients{margin-top:14px; padding:14px}
  .client-btns{display:flex; flex-wrap:wrap; gap:8px; margin-top:6px}
  .client-btn{border:1.5px solid; border-radius:999px; padding:9px 17px; font-size:14px; font-weight:800; cursor:pointer; font-family:inherit}

  /* Dagens ansvar */
  .asg{margin-top:14px; padding:14px}
  .asg-head{display:flex; align-items:center; justify-content:space-between; gap:10px}
  .asg-actions{display:flex; align-items:center; gap:12px}
  .asg-title{margin:0; font-size:15px}
  .asg-list{display:flex; flex-wrap:wrap; gap:8px; margin-top:10px}
  .asg-chip{display:flex; align-items:center; gap:2px; border:1.5px solid var(--line); border-radius:12px; padding:4px 6px 4px 4px; background:#FBFCFB}
  .asg-chip.active{border-color:var(--pine); background:#E9F1EE; box-shadow:0 0 0 1px var(--pine) inset}
  .asg-main{border:none; background:none; cursor:pointer; display:flex; align-items:center; gap:8px; padding:5px 6px; font-family:inherit}
  .asg-name{font-size:14px; font-weight:700; color:var(--ink)}
  .asg-dots{display:flex; gap:3px}
  .mini{width:20px; height:20px; border-radius:50%; color:#fff; font-size:10.5px; font-weight:800; display:flex; align-items:center; justify-content:center}
  .filterbar{margin-top:12px; background:#E9F1EE; border-radius:10px; padding:9px 12px; font-size:13px; font-weight:600; color:var(--pine-dk); display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap}

  /* Bilen */
  .carbox{margin-top:14px; padding:14px}
  .car-timeline{position:relative; height:22px; background:#E4EAE7; border-radius:7px; margin-top:12px; overflow:hidden}
  .car-seg{position:absolute; top:0; bottom:0; border-radius:5px; opacity:.92}
  .car-ticks{display:flex; justify-content:space-between; font-size:10.5px; color:var(--muted); margin-top:4px; font-weight:600}
  .car-list{margin-top:10px}
  .car-row{display:flex; align-items:center; gap:10px; padding:7px 0; border-bottom:1px solid #EDF1EF; font-size:14px}
  .car-row:last-child{border-bottom:none}
  .car-row.clash .car-time{color:#A33B2A}
  .car-time{font-weight:800; color:var(--ink); min-width:96px; font-variant-numeric:tabular-nums}
  .car-title{flex:1; min-width:0; color:var(--ink)}
  .car-actions{display:flex; gap:0}
  .car-free{margin-top:10px; font-size:13px; font-weight:700; color:#3D7A4E; background:#E7F2E9; border-radius:8px; padding:8px 12px}

  /* Dagens lista */
  .daypane{margin-top:8px}
  .day-head{display:flex; align-items:center; justify-content:space-between; gap:10px; margin:22px 2px 10px}
  .conflictbanner{display:block; width:100%; text-align:left; border:1.5px solid #D9A08F; background:#FBEBE4; color:#8A3A26; font-weight:700; font-size:13.5px; border-radius:10px; padding:10px 14px; margin-bottom:12px; cursor:pointer; font-family:inherit}

  /* Aktivitetskort */
  .act{padding:12px 14px; margin-bottom:10px; border-left:6px solid var(--line)}
  .act.done .act-title{text-decoration:line-through; color:var(--muted)}
  .act-row{display:flex; gap:10px; align-items:flex-start}
  .act-main{flex:1; min-width:0}
  .act-title{font-weight:700; font-size:15px; line-height:1.3}
  .act-meta{display:flex; flex-wrap:wrap; gap:6px; margin-top:6px}
  .chip{font-size:11.5px; font-weight:600; padding:2px 9px; border-radius:999px; background:#EFF2F1; color:var(--muted)}
  .chip.time{background:#E6EEEB; color:var(--pine)}
  .chip.weekly{background:#EDE7F4; color:#6B4FA1}
  .chip.signed{background:#E7F2E9; color:#3D7A4E; font-weight:700}
  .chip.carchip{background:#E8E9EB; color:#3A3E45; font-weight:700}
  .chip.signed.clickable{border:none; cursor:pointer; font-family:inherit}
  .chip.signed.clickable:hover{background:#D9EBDD}
  .comp-note{font-size:13px; color:var(--muted); font-style:italic; margin-top:6px; line-height:1.45}

  /* Överlämning */
  .ho-row{border-left:3px solid var(--pine); background:#FBFCFB; border-radius:0 10px 10px 0; padding:8px 12px; margin-top:10px}
  .ho-head{display:flex; align-items:center; justify-content:space-between; gap:8px}
  .ho-who{font-size:13px; font-weight:800; color:var(--pine)}
  .ho-at{font-weight:600; color:var(--muted); font-size:12px}
  .ho-text{font-size:14px; line-height:1.5; margin-top:3px; white-space:pre-wrap}
  .ho-add{display:flex; gap:8px; align-items:flex-end; margin-top:12px}
  .ho-add textarea{flex:1; border:1.5px solid var(--line); border-radius:10px; padding:9px 12px; font-size:14px; font-family:inherit; background:#FCFDFC; resize:vertical}
  .ho-add textarea:focus{outline:none; border-color:var(--pine)}
  .ho-add .btn{flex-shrink:0}
  .car-ent{display:inline-flex; align-items:center; justify-content:center; color:#fff; font-size:10px; font-weight:800; border-radius:5px; padding:1px 6px; margin-right:6px; vertical-align:1px}
  .chip.missed{background:#FBEBE4; color:#A33B2A; font-weight:700}
  .act-actions{display:flex; gap:2px}
  .icon{border:none; background:transparent; font-size:15px; cursor:pointer; padding:6px; border-radius:8px; color:var(--muted)}
  .icon.sm{font-size:13px; padding:4px}
  .icon:hover{background:#EFF2F1}

  .check input{position:absolute; opacity:0}
  .check .box{width:24px; height:24px; border:2px solid var(--pine); border-radius:8px; display:flex; align-items:center; justify-content:center; color:#fff; font-size:14px; cursor:pointer; margin-top:1px}
  .check input:checked + .box{background:var(--pine)}
  .check input:focus-visible + .box{outline:2px solid #B96F24; outline-offset:2px}

  /* HUR-panelen – verktygets signatur */
  .hur{margin-top:10px; margin-left:34px}
  .hur-toggle{border:none; background:#F2F0E9; color:#6B5B2E; font-weight:800; font-size:12px; letter-spacing:.08em; padding:6px 12px; border-radius:8px 8px 0 0; cursor:pointer; text-transform:uppercase}
  .hur-text{background:#FBFAF4; border:1px solid #E7E2CF; border-radius:0 10px 10px 10px; padding:12px 14px; font-size:14px; line-height:1.55; white-space:pre-wrap}

  .empty{color:var(--muted); font-size:14px; padding:18px 6px}
  .empty.tight{padding:10px 2px 2px}

  /* Överblick: dagens schema */
  .modal-head{display:flex; align-items:flex-start; justify-content:space-between; gap:10px; margin-bottom:12px}
  .modal-head h3{margin:0}
  .ov-asg{display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px}
  .ov-warn{background:#FBEBE4; border:1.5px solid #D9A08F; border-radius:10px; padding:10px 14px; margin-bottom:14px; font-size:13.5px; color:#8A3A26}
  .ov-warn strong{display:block; margin-bottom:4px}
  .ov-warn p{margin:3px 0; line-height:1.45}
  .ov-list{border-top:1px solid #EDF1EF}
  .ov-row{display:flex; align-items:baseline; gap:10px; padding:9px 2px; border-bottom:1px solid #EDF1EF; font-size:14px}
  .ov-row.clash{background:#FDF3EF}
  .ov-row.done .ov-title{color:var(--muted)}
  .ov-time{font-weight:800; min-width:96px; font-variant-numeric:tabular-nums; flex-shrink:0}
  .ov-ent{font-size:11.5px; font-weight:700; padding:2px 9px; border-radius:999px; flex-shrink:0}
  .ov-title{flex:1; min-width:0; font-weight:600}
  .ov-resp{font-weight:500; color:var(--muted)}
  .ov-sign{font-weight:700; color:#3D7A4E; font-size:12.5px}
  .ov-missed{font-weight:700; color:#A33B2A; font-size:12.5px}

  /* Klientens vecka */
  .week-nav{display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:14px; font-size:14px; font-weight:700}
  .wk-day{padding:10px 2px; border-top:1px solid #EDF1EF}
  .wk-day.istoday{background:#F2F7F5; border-radius:10px; padding-left:8px; padding-right:8px}
  .wk-day-name{font-size:13px; font-weight:800; text-transform:capitalize; color:var(--muted); margin-bottom:6px}
  .wk-none{color:#B7C2BD; font-size:14px; padding-left:2px}
  .wk-act{border-left:3px solid; padding:6px 10px; margin-bottom:6px; background:#FBFCFB; border-radius:0 9px 9px 0}
  .wk-act-top{display:flex; gap:10px; align-items:baseline; flex-wrap:wrap}
  .wk-time{font-weight:800; font-size:13px; font-variant-numeric:tabular-nums; min-width:86px; flex-shrink:0}
  .wk-title{font-weight:700; font-size:14px}
  .wk-sign{font-size:12px; font-weight:700; color:#3D7A4E}
  .wk-hur{font-size:13px; color:var(--muted); margin-top:4px; line-height:1.5; white-space:pre-wrap}

  /* Formulär */
  .overlay{position:fixed; inset:0; background:rgba(30,43,39,.45); display:flex; align-items:flex-end; justify-content:center; z-index:20; padding:0}
  .modal{width:100%; max-width:560px; max-height:92vh; overflow-y:auto; padding:20px 18px 24px; border-radius:18px 18px 0 0}
  .modal.wide{max-width:640px}
  .modal.xwide{max-width:980px}

  .chip.solid{color:#fff; font-weight:800}
  .btn.small.mypass{border-color:var(--pine); color:var(--pine); font-weight:800}
  .btn.small.kvitt{background:var(--pine); border-color:var(--pine); color:#fff; font-weight:700}

  /* Mitt pass */
  .mp-act{border-left:6px solid; border-radius:0 12px 12px 0; padding:12px 14px; margin-bottom:12px; position:relative; border-top:1px solid var(--line); border-right:1px solid var(--line); border-bottom:1px solid var(--line)}
  .mp-act.done{opacity:.6; background:#F6F8F7}
  .mp-act.done .mp-title{text-decoration:line-through}
  .mp-act.next{box-shadow:0 0 0 2px var(--pine)}
  .mp-next{position:absolute; top:-9px; right:12px; background:var(--pine); color:#fff; font-size:10px; font-weight:800; letter-spacing:.1em; padding:2px 10px; border-radius:999px}
  .mp-top{display:flex; align-items:baseline; gap:9px; flex-wrap:wrap}
  .mp-time{font-weight:800; font-variant-numeric:tabular-nums; font-size:14px}
  .mp-ent{color:#fff; font-size:11px; font-weight:800; padding:2px 9px; border-radius:999px}
  .mp-title{font-weight:700; font-size:15px}
  .mp-hur{background:#FBFAF4; border:1px solid #E7E2CF; border-radius:10px; padding:9px 12px; font-size:13.5px; line-height:1.5; margin-top:8px; white-space:pre-wrap}
  .mp-foot{margin-top:9px}

  /* Uppföljning */
  .fu-row{display:flex; align-items:center; gap:10px; padding:8px 0; border-bottom:1px solid #EDF1EF}
  .fu-name{min-width:96px; font-weight:800; font-size:14px; flex-shrink:0}
  .fu-barwrap{flex:1; height:12px; background:#E4EAE7; border-radius:999px; overflow:hidden}
  .fu-bar{height:100%; border-radius:999px; transition:width .3s ease}
  .fu-nums{min-width:120px; text-align:right; font-size:12.5px; font-weight:600; color:var(--muted); flex-shrink:0}
  .fu-total{margin-top:12px; background:#E9F1EE; border-radius:10px; padding:10px 14px; font-size:14px; font-weight:700; color:var(--pine-dk)}
  .fu-missed{margin-top:12px; background:#FBEBE4; border:1.5px solid #D9A08F; border-radius:10px; padding:10px 14px; font-size:13px; color:#8A3A26}
  .fu-missed strong{display:block; margin-bottom:5px}
  .fu-missed p{margin:3px 0; line-height:1.45}

  /* Bilens vecka */
  .car-grid{position:absolute; top:0; bottom:0; width:1px; background:rgba(30,43,39,.13)}
  .car-timeline.slim{height:16px; margin-top:0}
  .cw-ticks{display:flex; align-items:center; margin-bottom:6px}
  .cw-dayspace{width:64px; flex-shrink:0}
  .cw-tickline{flex:1; display:flex; justify-content:space-between; font-size:10px; color:var(--muted); font-weight:700; font-variant-numeric:tabular-nums}
  .cw-row{display:flex; gap:10px; padding:8px 0; border-bottom:1px solid #EDF1EF; align-items:flex-start}
  .cw-row.istoday{background:#F2F7F5; border-radius:10px; padding-left:4px; padding-right:4px}
  .cw-day{width:64px; flex-shrink:0; border:none; background:none; cursor:pointer; text-align:left; font-family:inherit; padding:0}
  .cw-dayname{display:block; font-weight:800; font-size:13px; text-transform:capitalize; color:var(--ink)}
  .cw-daynum{display:block; font-size:11px; color:var(--muted)}
  .cw-line{flex:1; min-width:0}
  .cw-info{display:flex; flex-direction:column; gap:2px; margin-top:5px}
  .cw-booking{font-size:12.5px; font-weight:600; color:var(--ink)}
  .cw-free{font-size:12px; font-weight:700; color:#3D7A4E}

  .app-foot{text-align:center; font-size:11px; font-weight:600; color:var(--muted); line-height:1.6; padding:22px 10px 4px}

  /* Snabbval (mobil) */
  .bottombar{display:none}
  @media(max-width:639px){
    .app{padding-bottom:96px}
    .bottombar{
      display:flex; position:fixed; left:0; right:0; bottom:0; z-index:15;
      background:#fff; border-top:1.5px solid var(--line);
      padding:6px 6px calc(6px + env(safe-area-inset-bottom, 0px));
      box-shadow:0 -2px 10px rgba(30,43,39,.08);
    }
    .bottombar button{
      flex:1; border:none; background:none; font-family:inherit; cursor:pointer;
      display:flex; flex-direction:column; align-items:center; gap:2px;
      font-size:11px; font-weight:700; color:var(--muted); padding:5px 2px; border-radius:10px;
    }
    .bottombar button:active{background:#EFF2F1}
    .bottombar .bb-ico{font-size:17px; line-height:1}
    .bottombar .bb-add{color:var(--pine)}
    .bottombar .bb-add .bb-ico{background:var(--pine); color:#fff; width:24px; height:24px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:15px}
  }

  /* Veckoöversikt: rutnät */
  .matrix-wrap{overflow-x:auto; border:1px solid var(--line); border-radius:10px; -webkit-overflow-scrolling:touch}
  .matrix{border-collapse:collapse; width:100%; min-width:720px; font-size:12.5px}
  .matrix th{padding:8px 6px; font-size:12px; font-weight:800; text-align:left; background:#F4F7F5; border-bottom:1.5px solid var(--line); white-space:nowrap}
  .matrix td{padding:5px 6px; border-bottom:1px solid #EDF1EF; vertical-align:top; min-width:88px}
  .matrix tr:last-child td{border-bottom:none}
  .matrix .m-day{position:sticky; left:0; background:#F4F7F5; z-index:2; min-width:64px; border-right:1.5px solid var(--line); white-space:nowrap}
  .matrix .m-dayname{display:block; font-weight:800; text-transform:capitalize}
  .matrix .m-daynum{display:block; font-size:11px; color:var(--muted)}
  .matrix tr.m-today td{background:#F0F6F3}
  .matrix tr.m-today .m-day{background:#E4EFEA}
  .m-act{border-left:3px solid; background:#FBFCFB; border-radius:0 7px 7px 0; padding:3px 6px; margin:2px 0; line-height:1.3}
  .m-act.done{opacity:.62}
  .m-act.done .m-title{text-decoration:line-through}
  .m-act.miss{background:#FBEBE4}
  .m-act.miss .m-title{color:#A33B2A; font-weight:700}
  .m-time{display:block; font-weight:800; font-size:11px; font-variant-numeric:tabular-nums; color:var(--pine)}
  .m-title{font-weight:600}
  @media(min-width:640px){ .overlay{align-items:center; padding:20px} .modal{border-radius:18px} }
  .modal h3{font-size:19px; font-weight:800; margin-bottom:14px}
  .f-label{display:block; font-size:13px; font-weight:700; color:var(--ink); margin-bottom:12px}
  .f-label input,.f-label textarea{width:100%; margin-top:5px; border:1.5px solid var(--line); border-radius:10px; padding:10px 12px; font-size:15px; font-family:inherit; background:#FCFDFC}
  .f-label input:focus,.f-label textarea:focus{outline:none; border-color:var(--pine)}
  .f-row{display:flex; gap:10px} .f-row .f-label{flex:1}
  .seg{display:flex; gap:6px; margin-top:6px; flex-wrap:wrap}
  .seg button{border:1.5px solid var(--line); background:#fff; border-radius:999px; padding:8px 15px; font-size:14px; font-weight:700; cursor:pointer; color:var(--muted); font-family:inherit}
  .seg.daysseg button{padding:8px 12px}
  .seg button.on.rep{background:#E9F1EE; border-color:var(--pine); color:var(--pine)}
  .hur-label textarea{background:#FBFAF4; border-color:#E7E2CF}
  .f-actions{display:flex; justify-content:flex-end; gap:10px; margin-top:14px}

  /* Tidväljare 24h */
  .time-sel{display:flex; align-items:center; gap:4px; margin-top:5px}
  .time-sel select{border:1.5px solid var(--line); border-radius:10px; padding:10px 8px; font-size:16px; font-family:inherit; background:#FCFDFC; font-variant-numeric:tabular-nums; flex:1; min-width:0}
  .time-sel select:focus{outline:none; border-color:var(--pine)}
  .time-colon{font-weight:800; font-size:16px}
  .time-clear{border:none; background:#EFF2F1; border-radius:8px; width:30px; height:30px; cursor:pointer; color:var(--muted); font-size:12px; flex-shrink:0}

  /* Klienter & fordon */
  .color-row.inactive .ent-label, .color-row.inactive .ent-code{opacity:.45}
  .ent-code{min-width:34px; font-weight:800; font-size:13px}
  .ent-label{flex:1; margin:0 10px; border:1.5px solid var(--line); border-radius:8px; padding:7px 10px; font-size:14px; font-family:inherit; min-width:0}
  .ent-label:focus{outline:none; border-color:var(--pine)}
  .btn.small.toggle{margin-left:8px; color:var(--muted)}
  .btn.small.toggle.on{background:#E7F2E9; border-color:#3D7A4E; color:#3D7A4E; font-weight:700}
  .ibic-select{width:100%; margin-top:5px; border:1.5px solid var(--line); border-radius:10px; padding:10px 12px; font-size:16px; font-family:inherit; background:#FCFDFC}
  .ibic-select:focus{outline:none; border-color:var(--pine)}
  .ent-label.phone{max-width:132px; flex:0 1 auto}
  .callbtn{font-size:16px; text-decoration:none; margin-left:4px}
  .ov-notes{background:#FBF6EC; border:1px solid #EAD9BC; border-radius:10px; padding:10px 12px; margin-bottom:12px; font-size:13.5px; line-height:1.55}
  .ov-notes p{margin:0 0 6px}
  .ov-notes p:last-child{margin-bottom:0}
  .ov-note-who{color:var(--muted); font-size:12px}
  .toast{position:fixed; left:50%; transform:translateX(-50%); bottom:88px; z-index:60;
    background:#234A40; color:#fff; border-radius:12px; padding:11px 16px;
    display:flex; align-items:center; gap:16px; font-size:13.5px; font-weight:600;
    box-shadow:0 6px 20px rgba(30,43,39,.35); max-width:92vw; white-space:nowrap; overflow:hidden}
  .toast span{overflow:hidden; text-overflow:ellipsis}
  .toast button{background:none; border:none; color:#E8A657; font-weight:800; font-size:13.5px;
    cursor:pointer; font-family:inherit; letter-spacing:.04em; flex-shrink:0}
  .export-text{width:100%; border:1.5px solid var(--line); border-radius:10px; padding:12px; font:13px/1.5 ui-monospace,Consolas,monospace; background:#FCFDFC; resize:vertical; white-space:pre}

  /* Färgpanel & personal */
  .color-row{display:flex; align-items:center; justify-content:space-between; padding:9px 2px; border-bottom:1px solid #EDF1EF}
  .color-name{font-size:14px; font-weight:600}
  .color-row input[type=color]{width:46px; height:32px; border:1px solid var(--line); border-radius:8px; padding:2px; background:#fff; cursor:pointer}

  @media (prefers-reduced-motion: no-preference){
    .act{animation:rise .18s ease}
    @keyframes rise{from{opacity:0; transform:translateY(4px)} to{opacity:1; transform:none}}
  }
`;
