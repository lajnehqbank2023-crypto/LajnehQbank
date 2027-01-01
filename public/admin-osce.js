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
  $("osceCancel").onclick = () => { reset(); note(""); };
  filter.onchange = list;
  document.querySelector('[data-main="osceAdmin"]').addEventListener("click", load);
})();
