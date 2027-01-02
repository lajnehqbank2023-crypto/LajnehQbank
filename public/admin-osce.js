// إدارة ستيشنات الأوسكي من لوحة التحكم
(() => {
  const SUBJECTS = { medicine: "Internal Medicine", pediatrics: "Pediatrics", surgery: "Surgery", obgyn: "Obstetrics and Gynecology" };
  const form = $("osceForm"), f = form.elements, filter = $("osceSubject");
  const options = () => Object.entries(SUBJECTS).map(([v, t]) => new Option(t, v));
  f.subject.append(...options());
  filter.append(new Option("All subjects", ""), ...options());
  let stations = [], editing = null;
  const note = (text) => ($("osceStatus").textContent = text);
  // يظهر حقول نوع الستيشن المختار فقط
  const sync = () => {
    const video = f.format.value === "video";
    for (const l of form.querySelectorAll("[data-for]")) l.style.display = (l.dataset.for === "video") === video ? "" : "none";
    f.checklist.required = !video;
  };
  f.format.onchange = sync;
  sync();
  // يحذف ملف الفيديو من التخزين إذا لم يعد أي ستيشن يستخدمه
  async function dropVideo(url) {
    if (!url?.includes("/videos/osce/")) return;
    const used = await db.from("osce_stations").select("id").eq("video", url).limit(1);
    if (used.error || used.data.length) return;
    const { data } = await db.auth.getSession();
    await fetch(UPLOAD_URL + "/?url=" + encodeURIComponent(url), { method: "DELETE", headers: { Authorization: "Bearer " + data.session?.access_token } }).catch(() => {});
  }
  const reset = () => {
    const subject = f.subject.value;
    editing = null;
    form.reset();
    f.subject.value = subject;
    sync();
    $("osceHeading").textContent = "Add station";
  };
  const button = (text, cls, onclick) => Object.assign(el("button", text), { type: "button", className: cls, onclick });
  function list() {
    const shown = stations.filter((s) => !filter.value || s.subject === filter.value);
    $("osceRows").replaceChildren(...(shown.length ? shown.map((s) => {
      const row = Object.assign(el("div", ""), { className: "box" });
      const title = Object.assign(el("strong", s.title), { dir: "auto" });
      row.append(title, el("p", [SUBJECTS[s.subject], s.video ? "Video" : "Written case", s.type, s.yield + " yield", s.hidden ? "Hidden" : "Visible"].join(" | ")),
        button("Edit", "btn alt", () => {
          editing = s.id;
          for (const k of ["subject", "type", "reading", "minutes", "level", "yield", "title", "about", "task", "explanation"]) f[k].value = s[k];
          f.extra.value = s.extra.map((x) => x.q + " | " + x.a).join("\n");
          f.checklist.value = s.checklist.join("\n");
          f.hidden.checked = s.hidden;
          f.video.value = s.video ?? "";
          f.videoFile.value = "";
          f.format.value = s.video ? "video" : "case";
          sync();
          $("osceHeading").textContent = "Edit station";
          note("");
          form.scrollIntoView();
        }), " ",
        button("Delete", "btn danger", async () => {
          if (!confirm(`Delete "${s.title}"?`)) return;
          const { error } = await db.from("osce_stations").delete().eq("id", s.id);
          if (error) return note("Not deleted: " + error.message);
          if (editing === s.id) reset();
          await dropVideo(s.video);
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
      subject: f.subject.value, minutes: Number(f.minutes.value), reading: Number(f.reading.value), type: f.type.value.trim(), level: Number(f.level.value), yield: f.yield.value,
      title: f.title.value.trim(), about: f.about.value.trim(), hidden: f.hidden.checked,
      checklist: f.checklist.value.split("\n").map((x) => x.trim()).filter(Boolean),
      video: "",
    };
    const video = f.format.value === "video", file = video ? f.videoFile.files[0] : null;
    if (video) {
      station.video = f.video.value.trim();
      station.checklist = [];
      station.task = "";
    }
    if (!station.title || !station.type) return note("Add a title and a type.");
    if (!video && !station.checklist.length) return note("Add at least one history question.");
    if (video && !file && !station.video) return note("Upload a video or paste its link.");
    if (video && !extra.length) return note("A video station needs at least one question.");
    if (file && (file.type !== "video/mp4" || file.size > 100e6)) return note("The video must be an MP4 of 100 MB or less.");
    const target = editing, old = stations.find((s) => s.id === target)?.video;
    const save = form.querySelector("[type=submit]");
    save.disabled = true;
    if (file) {
      note("Uploading video… keep this page open.");
      try {
        station.video = await uploadToR2(file, "osce", file.name);
      } catch (error) {
        save.disabled = false;
        return note("Video not uploaded: " + error.message);
      }
      f.video.value = station.video; // إذا فشل الحفظ لا نرفع الملف مرة ثانية
      f.videoFile.value = "";
    }
    const table = db.from("osce_stations");
    const { error } = await (target ? table.update(station).eq("id", target) : table.insert(station));
    save.disabled = false;
    if (error) return note("Not saved: " + error.message);
    reset();
    note("Saved.");
    if (old !== station.video) await dropVideo(old);
    load();
  };
  // استيراد JSON: ستيشن واحد، أو مصفوفة، أو {"stations": [...]}
  const clean = (s) => String(s ?? "").trim();
  function toStation(s, n) {
    const station = {
      subject: clean(s?.subject), type: clean(s?.type) || "History", level: Number(s?.level ?? 3), minutes: Number(s?.minutes ?? 8), reading: Number(s?.reading ?? 2), yield: clean(s?.yield) || "Medium",
      title: clean(s?.title), about: clean(s?.about), task: clean(s?.task), explanation: clean(s?.explanation), hidden: s?.hidden === true, video: clean(s?.video),
      checklist: Array.isArray(s?.checklist) ? s.checklist.map(clean).filter(Boolean) : [],
      extra: Array.isArray(s?.extra) ? s.extra.map((x) => ({ q: clean(x?.q), a: clean(x?.a) })) : [],
    };
    const wrong = !Object.hasOwn(SUBJECTS, station.subject) ? "subject"
      : !station.title ? "title"
      : !Number.isInteger(station.level) || station.level < 1 || station.level > 5 ? "level"
      : !Number.isInteger(station.minutes) || station.minutes < 1 || station.minutes > 60 ? "minutes"
      : !Number.isInteger(station.reading) || station.reading < 0 || station.reading > 30 ? "reading"
      : !["High", "Medium", "Low"].includes(station.yield) ? "yield"
      : station.video && !station.video.startsWith("https://") ? "video"
      : !station.video && !station.checklist.length ? "checklist"
      : station.video && !station.extra.length ? "extra"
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
