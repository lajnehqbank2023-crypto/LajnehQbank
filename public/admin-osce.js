// إدارة ستيشنات الأوسكي من لوحة التحكم
(() => {
  const SUBJECTS = { medicine: "Internal Medicine", pediatrics: "Pediatrics", surgery: "Surgery", obgyn: "Obstetrics and Gynecology" };
  const form = $("osceForm"), f = form.elements, filter = $("osceSubject");
  const options = () => Object.entries(SUBJECTS).map(([v, t]) => new Option(t, v));
  f.subject.append(...options());
  filter.append(new Option("All subjects", ""), ...options());
  let stations = [], editing = null;
  const note = (text) => ($("osceStatus").textContent = text);
  const reset = () => {
    const subject = f.subject.value;
    editing = null;
    form.reset();
    f.subject.value = subject;
    $("osceHeading").textContent = "Add station";
  };
  const button = (text, cls, onclick) => Object.assign(el("button", text), { type: "button", className: cls, onclick });
  function list() {
    const shown = stations.filter((s) => !filter.value || s.subject === filter.value);
    $("osceRows").replaceChildren(...(shown.length ? shown.map((s) => {
      const row = Object.assign(el("div", ""), { className: "box" });
      const title = Object.assign(el("strong", s.title), { dir: "auto" });
      row.append(title, el("p", [SUBJECTS[s.subject], s.type, s.yield + " yield", s.hidden ? "Hidden" : "Visible"].join(" | ")),
        button("Edit", "btn alt", () => {
          editing = s.id;
          for (const k of ["subject", "type", "level", "yield", "title", "about", "task", "explanation"]) f[k].value = s[k];
          f.extra.value = s.extra.map((x) => x.q + " | " + x.a).join("\n");
          f.checklist.value = s.checklist.join("\n");
          f.hidden.checked = s.hidden;
          $("osceHeading").textContent = "Edit station";
          note("");
          form.scrollIntoView();
        }), " ",
        button("Delete", "btn danger", async () => {
          if (!confirm(`Delete "${s.title}"?`)) return;
          const { error } = await db.from("osce_stations").delete().eq("id", s.id);
          if (error) return note("Not deleted: " + error.message);
          if (editing === s.id) reset();
          load();
        }));
      return row;
    }) : [el("p", "No stations yet.")]));
  }
  async function load() {
    const { data, error } = await db.from("osce_stations").select("*").order("id", { ascending: false });
    if (error) return note("Couldn't load stations: " + error.message);
    stations = data;
    list();
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    const lines = f.extra.value.split("\n").map((x) => x.trim()).filter(Boolean);
    const extra = lines.map((line) => {
      const [q, ...a] = line.split("|");
      return { q: q.trim(), a: a.join("|").trim() };
    });
    if (extra.some((x) => !x.q || !x.a)) return note("Each additional question needs this form: question | answer");
    const station = {
      extra, task: f.task.value.trim(), explanation: f.explanation.value.trim(),
      subject: f.subject.value, type: f.type.value.trim(), level: Number(f.level.value), yield: f.yield.value,
      title: f.title.value.trim(), about: f.about.value.trim(), hidden: f.hidden.checked,
      checklist: f.checklist.value.split("\n").map((x) => x.trim()).filter(Boolean),
    };
    if (!station.title || !station.type || !station.checklist.length) return note("Add a title, a type and at least one checklist item.");
    const save = form.querySelector("[type=submit]");
    save.disabled = true;
    const table = db.from("osce_stations");
    const { error } = await (editing ? table.update(station).eq("id", editing) : table.insert(station));
    save.disabled = false;
    if (error) return note("Not saved: " + error.message);
    reset();
    note("Saved.");
    load();
  };
  // استيراد JSON: ستيشن واحد، أو مصفوفة، أو {"stations": [...]}
  const clean = (s) => String(s ?? "").trim();
  function toStation(s, n) {
    const station = {
      subject: clean(s?.subject), type: clean(s?.type) || "History", level: Number(s?.level ?? 3), yield: clean(s?.yield) || "Medium",
      title: clean(s?.title), about: clean(s?.about), task: clean(s?.task), explanation: clean(s?.explanation), hidden: s?.hidden === true,
      checklist: Array.isArray(s?.checklist) ? s.checklist.map(clean).filter(Boolean) : [],
      extra: Array.isArray(s?.extra) ? s.extra.map((x) => ({ q: clean(x?.q), a: clean(x?.a) })) : [],
    };
    const wrong = !Object.hasOwn(SUBJECTS, station.subject) ? "subject"
      : !station.title ? "title"
      : !Number.isInteger(station.level) || station.level < 1 || station.level > 5 ? "level"
      : !["High", "Medium", "Low"].includes(station.yield) ? "yield"
      : !station.checklist.length ? "checklist"
      : (s.extra && !Array.isArray(s.extra)) || station.extra.some((x) => !x.q || !x.a) ? "extra" : "";
    if (wrong) throw new Error(`Station ${n}: check "${wrong}".`);
    return station;
  }
  $("osceImport").onclick = async () => {
    const report = (text) => ($("osceReport").textContent = text);
    const button = $("osceImport");
    button.disabled = true;
    try {
      const texts = await Promise.all([...$("osceFiles").files].map((file) => file.text()));
      if ($("osceJson").value.trim()) texts.push($("osceJson").value);
      const raw = texts.flatMap((t) => { const j = JSON.parse(t); return j.stations ?? j; });
      if (!raw.length) return report("Choose a file or paste JSON first.");
      const all = raw.map((s, i) => toStation(s, i + 1));
      // الستيشن الموجود (نفس المادة والعنوان) يتم تخطيه
      const { data, error } = await db.from("osce_stations").select("subject,title");
      if (error) throw error;
      const id = (s) => JSON.stringify([s.subject, s.title.toLowerCase()]);
      const seen = new Set(data.map(id));
      const fresh = all.filter((s) => !seen.has(id(s)) && seen.add(id(s)));
      if (fresh.length) {
        const result = await db.from("osce_stations").insert(fresh);
        if (result.error) throw result.error;
      }
      $("osceFiles").value = $("osceJson").value = "";
      report("Added: " + fresh.length + ". Skipped: " + (all.length - fresh.length) + ".");
      load();
    } catch (error) {
      report("Nothing imported. " + error.message);
    } finally {
      button.disabled = false;
    }
  };
  $("osceCancel").onclick = () => { reset(); note(""); };
  filter.onchange = list;
  document.querySelector('[data-main="osceAdmin"]').addEventListener("click", load);
})();
