// Light / dark mode: dark until the student chooses
const root = document.documentElement;
try { root.dataset.font = localStorage.getItem("lajneh-font") || "medium"; } catch {}
let saved;
try { saved = localStorage.getItem("lajneh-theme") || localStorage.getItem("theme"); } catch {}
const toggle = Object.assign(document.createElement("button"), { type: "button", className: "theme-toggle" });
const apply = (theme) => {
  root.dataset.theme = theme;
  const light = theme === "light";
  toggle.textContent = light ? "☾ Dark" : "☀ Light";
  toggle.setAttribute("aria-label", light ? "Switch to dark mode" : "Switch to light mode");
};
toggle.onclick = () => {
  apply(root.dataset.theme === "dark" ? "light" : "dark");
  try { localStorage.setItem("lajneh-theme", root.dataset.theme); } catch {}
};
apply(saved === "light" ? "light" : "dark");
document.querySelector("#auth")?.before(toggle, " ");

const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
const say = (text) => {
  $("msg").textContent = text;
  $("msg").classList.toggle("loading", text.startsWith("Loading"));
};
// "Loading…" messages sit in the middle of the screen, with a spinner
document.head.append(el("style", `
  #msg.loading { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); z-index: 50; margin: 0; width: max-content; max-width: 90vw; text-align: center; pointer-events: none; }
  #msg.loading::before { content: ""; display: block; width: 44px; height: 44px; margin: 0 auto 12px; border-radius: 50%; border: 4px solid rgba(128,128,128,.3); border-top-color: #0891b2; animation: spin-load .8s linear infinite; }
  @keyframes spin-load { to { transform: rotate(360deg); } }
`));
if ($("msg")?.textContent.startsWith("Loading")) $("msg").classList.add("loading");

// OSCE link under "My courses" in the side menu of every student page
const coursesLink = document.querySelector('aside a[href="subjects.html"]');
if (coursesLink && !document.querySelector('aside a[href="osce.html"]')) {
  const osce = Object.assign(el("a", "OSCE"), { href: "osce.html" });
  if (location.pathname.includes("osce")) osce.className = "on";
  coursesLink.after(osce);
}

(async () => {
  const { data: { session } } = await db.auth.getSession();
  if (session) {
    document.querySelector("nav a")?.setAttribute("href", "dashboard.html");
    const space = Object.assign(document.createElement("a"), { href: "dashboard.html", textContent: "Student Space" });
    if (/dashboard|profile|osce/.test(location.pathname)) space.setAttribute("aria-current", "page");
    $("auth").before(space, " ");
    $("auth").textContent = "Log out";
    db.rpc("is_admin").then(({ data }) => {
      if (!data) return;
      space.remove();
      document.querySelector("nav a").href = "admin.html";
      const link = Object.assign(document.createElement("a"), { href: "admin.html", textContent: "Admin" });
      if (location.pathname.includes("admin")) link.setAttribute("aria-current", "page");
      $("auth").before(link, " ");
    });
    $("auth").onclick = async (e) => { e.preventDefault(); await db.auth.signOut(); location.href = "index.html"; };
  }
  if ($("subjects")) {
    if (!session) return location.replace("login.html");
    const { data, error } = await db.from("subjects").select("*").order("name");
    if (error) return say("Couldn't load courses. Refresh to try again.");
    const cards = new Map();
    for (const s of data) {
      const b = el("button", "");
      b.onclick = () => go("?s=" + s.id);
      const ring = Object.assign(el("span", ""), { className: "ring" });
      ring.append(el("b", "0%"));
      const info = el("small", "");
      const cover = Object.assign(el("span", ""), { className: "cover" });
      if (s.image) cover.style.backgroundImage = `url("${encodeURI(s.image)}")`;
      const body = Object.assign(el("span", ""), { className: "body" });
      const action = el("span", "Go to course");
      action.append(el("i", "➜"));
      action.className = "go";
      body.append(el("strong", s.name), info, action);
      b.append(cover, ring, body);
      cards.set(s.id, { ring, info, button: b });
      $("subjects").append(b);
    }
    // Toolbar: last opened course, search and progress filters
    const tools = Object.assign(el("div", ""), { className: "course-tools" });
    const resume = Object.assign(el("button", ""), { type: "button", className: "resume", hidden: true });
    const search = Object.assign(el("input", ""), { type: "search", placeholder: "Search your courses…", ariaLabel: "Search your courses" });
    const tabs = Object.assign(el("div", ""), { className: "filters" });
    const none = Object.assign(el("p", "No courses match."), { hidden: true });
    let filter = "all";
    const tests = { all: () => true, progress: (p) => p > 0 && p < 100, new: (p) => !p, done: (p) => p === 100 };
    const narrow = () => {
      const text = search.value.trim().toLowerCase();
      let shown = 0;
      for (const s of data) {
        const c = cards.get(s.id);
        const match = s.name.toLowerCase().includes(text) && tests[filter](c.percent || 0);
        c.button.classList.toggle("off", !match);
        if (match && !c.button.hidden) shown++;
      }
      none.hidden = shown > 0 || ![...cards.values()].some((c) => !c.button.hidden);
      [...tabs.children].forEach((b) => b.setAttribute("aria-pressed", b.value === filter));
    };
    for (const [value, label] of [["all", "All"], ["progress", "In progress"], ["new", "Not started"], ["done", "Completed"]]) {
      const b = Object.assign(el("button", label), { type: "button", className: "chip", value });
      b.onclick = () => { filter = value; narrow(); };
      tabs.append(b);
    }
    search.oninput = narrow;
    tools.append(resume, search, tabs, none);
    $("subjects").before(tools);
    const showResume = () => {
      let id;
      try { id = localStorage.getItem("lajneh-last"); } catch {}
      const s = data.find((x) => String(x.id) === id);
      resume.hidden = !s || cards.get(s.id).button.hidden;
      if (resume.hidden) return;
      resume.replaceChildren(el("small", "Continue where you left off"), el("strong", s.name), el("span", (cards.get(s.id).percent || 0) + "% solved ➜"));
      resume.onclick = () => go("?s=" + s.id);
    };
    // Share of each course's questions that this student has answered
    const progress = async () => {
      const { data: stats } = await db.rpc("dashboard_stats");
      for (const { id, total, done } of stats?.subjects ?? []) {
        const card = cards.get(id);
        if (!card) continue;
        const percent = total ? Math.floor((100 * done) / total) : 0;
        card.ring.style.setProperty("--p", percent);
        card.ring.firstChild.textContent = percent + "%";
        card.info.textContent = done + " of " + total + " solved";
        card.percent = percent;
      }
      narrow();
      showResume();
    };
    $("subjects").addEventListener("courses", () => { narrow(); showResume(); });
    const mine = await myCourses(data, cards);
    // Show either the subjects list or one subject's questions, based on the address
    const show = () => {
      const id = new URLSearchParams(location.search).get("s");
      const subject = data.find((s) => String(s.id) === id);
      $("subjects").hidden = !!subject;
      mine.bar.hidden = !!subject;
      document.querySelector("main h1").hidden = !!subject;
      tools.hidden = !!subject;
      document.body.classList.toggle("in-course", !!subject);
      if (subject) try { localStorage.setItem("lajneh-last", String(subject.id)); } catch {}
      $("questions").replaceChildren();
      latest = null;
      if (subject) showQuestions(subject);
      else {
        mine.apply();
        narrow();
        showResume();
        progress();
      }
      scrollTo(0, 0);
    };
    const go = (query) => { history.pushState(null, "", location.pathname + query); show(); };
    window.showCourses = () => go("");
    window.openCourse = (id) => go("?s=" + id);
    addEventListener("popstate", show);
    show();
  }
})();

// "My courses": the courses the admin chose for the student's year, plus any added by hand.
const YEARS = [1, 2, 3, 4, 5, 6];

async function myCourses(data, cards) {
  const [{ data: auth }, { data: admin }] = await Promise.all([db.auth.getUser(), db.rpc("is_admin")]);
  const meta = auth?.user?.user_metadata ?? {};
  let year = YEARS.includes(Number(meta.year)) ? String(meta.year) : "";
  let extra = new Set((meta.extra_courses ?? []).map(String));
  // Admins see everything; until the admin assigns any course to a year, don't hide anything
  const showAll = !!admin || !data.some((s) => s.study_years?.length);

  const ofYear = (s) => !!s.study_years?.includes(Number(year));
  const visible = (s) => showAll || ofYear(s) || extra.has(String(s.id));

  const bar = Object.assign(el("div", ""), { className: "my-bar" });
  const select = Object.assign(el("select", ""), { ariaLabel: "My year" });
  select.append(new Option("Choose your year", ""), ...YEARS.map((y) => new Option("Year " + y, y)));
  select.value = year;
  const add = Object.assign(el("button", "+ Add course"), { type: "button", className: "add-course" });
  const dialog = Object.assign(el("dialog", ""), { className: "add-dialog" });
  // The year comes from sign-up; only accounts without one are asked for it
  if (year) bar.append(add);
  else bar.append(select, add);
  if (!showAll) $("subjects").before(bar);
  document.body.append(dialog);

  const apply = () => {
    let count = 0;
    for (const s of data) {
      const show = visible(s);
      cards.get(s.id).button.hidden = !show;
      if (show) count++;
    }
    window.courseList = data.filter(visible);
    $("subjects").dispatchEvent(new Event("courses"));
    say(!data.length ? "No courses yet."
      : !showAll && !year ? "Choose your year to see your courses."
      : count ? "Choose a course." : "No courses for your year yet. Use “Add course”.");
  };

  const save = async (nextYear, nextExtra) => {
    const { error } = await db.auth.updateUser({ data: { year: nextYear, extra_courses: [...nextExtra] } });
    if (error) {
      select.value = year;
      say("Couldn't save your choice. Try again.");
      return false;
    }
    year = nextYear;
    extra = nextExtra;
    apply();
    return true;
  };

  const fill = () => {
    const others = data.filter((s) => !ofYear(s));
    const rows = others.map((s) => {
      const id = String(s.id), added = extra.has(id);
      const button = Object.assign(el("button", added ? "Remove" : "Add"), { type: "button" });
      button.onclick = async () => {
        button.disabled = true;
        const next = new Set(extra);
        added ? next.delete(id) : next.add(id);
        if (await save(year, next)) fill();
        else button.disabled = false;
      };
      const row = el("div", "");
      row.append(el("span", s.name), button);
      return row;
    });
    const close = Object.assign(el("button", "Done"), { type: "button", className: "done" });
    close.onclick = () => dialog.close();
    dialog.replaceChildren(el("h3", "Add a course"), ...(rows.length ? rows : [el("p", "No other courses.")]), close);
  };

  select.onchange = () => save(select.value, extra);
  add.onclick = () => { fill(); dialog.showModal(); };
  return { bar, apply };
}

// اكتب هون اسم الدفعة جنب كل سنة، سطر لكل سنة وبآخره فاصلة، مثال:
//   2024: "اسم الدفعة",
const BATCHES = {
};

const VACCINE_WORDS = /vaccin|immuni[sz]ation|مطعوم|مطاعيم|تطعيم|\b(BCG|MMR|DTaP|DPT|OPV|IPV|PCV(13)?)\b/i;

// Jordan national immunisation schedule, from the course immunisation lecture (checked January 2027)
const JO_SCHEDULE = `📊 جدول المطاعيم الوطني الأردني
| العمر | المطاعيم |
|---|---|
| الشهر الأول | BCG |
| شهرين (61 يوم) | DTaP-HBV-Hib (1)، IPV (1)، Rota (1)، **PCV13 (1)** |
| 3 أشهر (91 يوم) | DTaP-HBV-Hib (2)، IPV (2)، Rota (2)، OPV (1) |
| 4 أشهر (121 يوم) | DTaP-HBV-Hib (3)، IPV (3)، Rota (3)، OPV (2)، **PCV13 (2)** |
| 9 أشهر (271 يوم) | Measles، OPV (3)، Vitamin A 100,000 IU |
| 12 شهر | MMR (1)، **PCV13 (booster)**، Hepatitis A (1)، **Varicella (جرعة واحدة)** |
| 18 شهر | MMR (2)، DTaP (booster)، OPV (booster)، Hepatitis A (2)، Vitamin A 200,000 IU |
| 6 سنوات (الصف الأول) | Td، OPV |
| 15 سنة (الصف العاشر) | Td |
📝 PCV13 وVaricella لمواليد 1/1/2025 وما بعد (PCV13 من 20/9/2025، وVaricella من 9/5/2026).
📚 المصادر
محاضرة Immunization (البرنامج الوطني الأردني)؛ إعلان إدخال Varicella، وكالة بترا (2026).`;

let latest;
async function showQuestions(subject) {
  latest = subject.id;
  say("Loading questions…");
  const readAll = async (query) => {
    const data = [];
    for (;;) {
      const page = await query().range(data.length, data.length + 999);
      if (page.error) return page;
      data.push(...page.data);
      if (page.data.length < 1000) return { data };
    }
  };
  const [qs, at, who, sv] = await Promise.all([
    readAll(() => db.from("questions").select("*").eq("subject_id", subject.id).order("id")),
    readAll(() => db.from("attempts").select("question_id,correct,questions!inner(subject_id)").eq("questions.subject_id", subject.id).order("id", { ascending: false })),
    db.auth.getUser(),
    readAll(() => db.from("saved_questions").select("question_id").order("question_id")),
  ]);
  if (latest !== subject.id) return;
  if (qs.error || at.error) return say("Couldn't load questions. Choose the course again.");
  // How many answers each choice got, from all students (no names)
  const { data: counts } = await db.rpc("choice_stats", { p_subject: subject.id });
  if (latest !== subject.id) return;
  const stats = new Map();
  const tally = (id, choice, n = 1) => {
    if (!choice) return;
    if (!stats.has(id)) stats.set(id, new Map());
    stats.get(id).set(choice, (stats.get(id).get(choice) ?? 0) + n);
  };
  for (const r of counts ?? []) tally(r.question_id, r.choice, Number(r.n));
  // Optional features the student turns on from the profile page
  const canStrike = !!who.data?.user?.user_metadata?.strike;
  // Questions this student bookmarked; an error here must not stop the quiz
  const saved = new Set((sv.data ?? []).map((r) => r.question_id));
  const canDraw = !!who.data?.user?.user_metadata?.draw;
  let pen = false; // drawing mode, kept while moving between questions
  // Pen layer over a question. Strokes stay in this browser only, measured against the width so they scale with it
  function drawable(q, nodes) {
    const key = "lajneh-draw:" + who.data.user.id + ":" + q.id;
    let strokes = [], line = null, finger = null;
    try { strokes = JSON.parse(localStorage.getItem(key)) || []; } catch {}
    const canvas = make("canvas", "");
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;z-index:2";
    const box = make("div", "", ...nodes, canvas);
    box.style.cssText = "position:relative;display:flow-root";
    const paint = () => {
      const w = box.clientWidth, h = box.clientHeight, r = devicePixelRatio || 1;
      if (!w) return;
      canvas.width = w * r;
      canvas.height = h * r;
      const c = canvas.getContext("2d");
      c.scale(r, r);
      Object.assign(c, { strokeStyle: "#e11d48", lineWidth: 2.5, lineCap: "round", lineJoin: "round" });
      for (const s of strokes) {
        c.beginPath();
        c.moveTo(s[0][0] * w, s[0][1] * w);
        for (const [x, y] of s) c.lineTo(x * w, y * w);
        c.stroke();
      }
    };
    new ResizeObserver(paint).observe(box);
    const keep = () => {
      try { strokes.length ? localStorage.setItem(key, JSON.stringify(strokes)) : localStorage.removeItem(key); }
      catch { say("Couldn't save the drawing on this device."); }
    };
    const point = (e) => {
      const b = canvas.getBoundingClientRect();
      return [e.clientX - b.left, e.clientY - b.top].map((v) => Math.round((v / b.width) * 10000) / 10000);
    };
    canvas.onpointerdown = (e) => {
      if (line) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      finger = e.pointerId;
      line = [point(e)];
      strokes.push(line);
      paint();
    };
    canvas.onpointermove = (e) => {
      if (!line || e.pointerId !== finger) return;
      line.push(point(e));
      paint();
    };
    canvas.onpointerup = canvas.onpointercancel = (e) => {
      if (!line || e.pointerId !== finger) return;
      line = null;
      keep();
    };
    const toggle = button("chip", "", () => { pen = !pen; apply(); });
    const undo = button("chip", "↶ Undo", () => { strokes.pop(); keep(); paint(); });
    const clear = button("chip", "🗑 Clear", () => {
      if (!strokes.length || !confirm("Clear the drawing on this question?")) return;
      strokes = [];
      keep();
      paint();
    });
    const apply = () => {
      toggle.textContent = pen ? "✓ Done drawing" : "✏️ Draw";
      toggle.setAttribute("aria-pressed", pen);
      // Off: taps and scrolling pass through to the question
      canvas.style.pointerEvents = pen ? "auto" : "none";
      canvas.style.touchAction = pen ? "none" : "auto";
      canvas.style.cursor = "crosshair";
      undo.hidden = clear.hidden = !pen;
    };
    apply();
    const bar = make("div", "", toggle, undo, clear);
    bar.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin:8px 0";
    return [bar, box];
  }
  const all = qs.data.filter((q) => !q.review && (!q.image || q.image.startsWith("https://")));
  // Each question's newest result: true, false, or undefined when unsolved
  const last = new Map();
  for (const a of at.data) if (!last.has(a.question_id)) last.set(a.question_id, a.correct);
  const make = (tag, cls, ...kids) => {
    const n = Object.assign(document.createElement(tag), { className: cls });
    n.append(...kids);
    return n;
  };
  const button = (cls, text, onclick) => Object.assign(make("button", cls, text), { type: "button", onclick });
  const plain = (t) => make("p", "answer", t.replaceAll("**", ""));
  // The picture shows at its own size (shrunk only to fit the screen); drag the bottom-right corner to enlarge
  const zoomable = (src) => {
    const img = Object.assign(make("img", ""), { src, alt: "Question picture", draggable: false });
    img.style.cssText = "display:block;max-width:100%;height:auto;border-radius:8px";
    const handle = button("", "⤡", null);
    handle.setAttribute("aria-label", "Resize picture");
    handle.style.cssText = "position:absolute;right:0;bottom:0;width:40px;height:40px;padding:0;border:0;border-radius:10px 0 8px 0;background:rgba(8,27,43,.75);color:#fff;font-size:22px;cursor:nwse-resize;touch-action:none";
    const box = make("div", "", img, handle);
    box.style.cssText = "position:relative;width:fit-content;max-width:100%";
    const frame = make("div", "", box);
    frame.style.cssText = "overflow-x:auto;width:100%;min-width:0;max-width:100%;contain:inline-size;margin:12px 0";
    // From its own size up to three times the available width
    const resize = (width) => {
      const base = Math.min(frame.clientWidth, img.naturalWidth);
      box.style.maxWidth = "none";
      img.style.width = "100%";
      box.style.width = Math.min(Math.max(width, base), frame.clientWidth * 3) + "px";
      frame.scrollLeft = frame.scrollWidth;
    };
    let start = null;
    handle.onpointerdown = (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      start = { x: e.clientX, y: e.clientY, width: box.offsetWidth, ratio: box.offsetWidth / box.offsetHeight };
    };
    handle.onpointermove = (e) => {
      if (!start) return;
      const dx = e.clientX - start.x, dy = (e.clientY - start.y) * start.ratio;
      // Follow the larger movement, so dragging down alone also works on phones
      resize(start.width + (Math.abs(dx) > Math.abs(dy) ? dx : dy));
    };
    handle.onpointerup = handle.onpointercancel = () => { start = null; };
    handle.onkeydown = (e) => {
      const step = { ArrowRight: 40, ArrowDown: 40, ArrowLeft: -40, ArrowUp: -40 }[e.key];
      if (!step) return;
      e.preventDefault();
      resize(box.offsetWidth + step);
    };
    return frame;
  };
  const picture = (q) => (q.image ? [zoomable(q.image)] : []);
  const content = make("div", "content");
  $("questions").replaceChildren(make("div", "quiz",
    button("chip", "‹ All courses", () => window.showCourses()), content));

  // Radio-style cards: returns the row and remembers the pick in state
  const EXAMS = { mid: "Mid", final: "Final", "mini-osce": "Mini OSCE", lab: "Lab" };
  const exams = Object.keys(EXAMS).filter((e) => all.some((q) => q.exam === e));
  const picked = new Set();
  // Past-exam years, newest first
  const years = [...new Set(all.flatMap((q) => q.years ?? []))].sort((a, b) => b - a);
  const pickedYears = new Set();
  const inExam = (q) => (!picked.size || picked.has(q.exam)) && (!pickedYears.size || !!q.years?.some((y) => pickedYears.has(y)));
  const state = { progress: "all", mode: "study", count: 10 };
  const topics = [...new Set(all.map((q) => q.topic).filter(Boolean))].sort();
  const chosen = new Set(topics);
  const progress = { all: () => true, saved: (q) => saved.has(q.id), unsolved: (q) => !last.has(q.id), incorrect: (q) => last.get(q.id) === false, correct: (q) => last.get(q.id) === true };
  const fits = (q) => inExam(q) && progress[state.progress](q);
  setup();

  async function save(q, correct, choice) {
    const { error } = await db.from("attempts").insert({ question_id: q.id, correct, choice });
    if (!error) { last.set(q.id, correct); tally(q.id, choice); }
    say(error ? "Couldn't save your answer. Try again." : "Saved to your progress.");
    return !error;
  }

  function setup() {
    say("");
    const options = (key, list, update) => {
      const cards = list.map(([value, title, note]) => {
        const c = button("option", "", () => { state[key] = value; mark(); update(); });
        c.append(el("strong", title), ...(note ? [el("small", note)] : []));
        c.value = value;
        return c;
      });
      const mark = () => cards.forEach((c) => c.setAttribute("aria-pressed", c.value === state[key]));
      mark();
      return make("div", "options-grid", ...cards);
    };
    const part = (title, ...kids) => make("section", "part", el("h3", title), ...kids);

    const examCards = [["", "All"], ...exams.map((e) => [e, EXAMS[e]])].map(([value, title]) => {
      const c = button("option", "", () => {
        if (!value) picked.clear();
        else picked.has(value) ? picked.delete(value) : picked.add(value);
        update();
      });
      c.append(el("strong", title));
      c.value = value;
      return c;
    });
    const yearCards = [["", "All"], ...years.map((y) => [y, BATCHES[y] ? y + " · " + BATCHES[y] : String(y)])].map(([value, title]) => {
      const c = button("option", "", () => {
        if (!value) pickedYears.clear();
        else pickedYears.has(value) ? pickedYears.delete(value) : pickedYears.add(value);
        update();
      });
      c.append(el("strong", title));
      c.year = value;
      return c;
    });
    const openMains = new Set(); // main titles showing their sub-titles
    const rows = topics.map((name) => {
      const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: chosen.has(name) });
      const total = el("b", "");
      const [main, ...rest] = name.split(">").map((t) => t.trim());
      const grouped = topics.some((t) => t.includes(">") && t.split(">")[0].trim() === main);
      const row = make("label", "subject", box, el("span", grouped ? rest.join(" › ") || "General" : name), total);
      if (grouped) row.style.marginInlineStart = "28px";
      box.onchange = () => { box.checked ? chosen.add(name) : chosen.delete(name); update(); };
      return { name, box, total, row, main: grouped ? main : null };
    });
    const groups = [...new Set(rows.map((r) => r.main).filter(Boolean))].map((main) => {
      const subs = rows.filter((r) => r.main === main);
      const box = Object.assign(document.createElement("input"), { type: "checkbox" });
      const total = el("b", "");
      // The title opens and closes its sub-titles; the checkbox alone selects them
      const arrow = el("span", "▸");
      const opener = button("", "", () => { openMains.has(main) ? openMains.delete(main) : openMains.add(main); update(); });
      opener.append(arrow, el("strong", main));
      opener.style.cssText = "display:flex;flex:1;gap:8px;align-items:center;min-height:32px;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:start;cursor:pointer";
      const row = make("label", "subject", box, opener, total);
      box.onchange = () => {
        subs.forEach((r) => { r.box.checked = box.checked; box.checked ? chosen.add(r.name) : chosen.delete(r.name); });
        update();
      };
      return { main, subs, box, total, row, arrow, opener };
    });
    const topicRows = () => {
      const done = new Set();
      return rows.flatMap((r) => {
        if (!r.main) return [r.row];
        if (done.has(r.main)) return [];
        done.add(r.main);
        const g = groups.find((x) => x.main === r.main);
        return [g.row, ...g.subs.map((x) => x.row)];
      });
    };
    const toggle = button("chip", "Select / clear all", () => {
      const on = chosen.size < topics.length;
      topics.forEach((t) => (on ? chosen.add(t) : chosen.delete(t)));
      rows.forEach((r) => (r.box.checked = on));
      update();
    });

    const number = Object.assign(document.createElement("input"), { type: "number", min: 1, placeholder: "Type a number", value: state.count, inputMode: "numeric" });
    number.setAttribute("aria-label", "Number of questions");
    number.oninput = () => { state.count = Number(number.value); update(); };
    const available = el("small", "");
    const presets = make("div", "presets", ...[10, 20, 40, 100].map((n) => button("chip", String(n), () => { number.value = state.count = n; update(); })));
    const start = button("btn start", "Start", () => {
      if (state.mode === "browse") return read(pool());
      const list = pool().sort(() => Math.random() - 0.5).slice(0, Math.max(1, Math.floor(state.count) || 10));
      state.mode === "exam" ? exam(list) : play(list);
    });
    // Questions without topics stay in while every box is ticked
    const pool = () => all.filter((q) => fits(q) && (chosen.size === topics.length || chosen.has(q.topic)));
    const update = () => {
      examCards.forEach((c) => c.setAttribute("aria-pressed", c.value ? picked.has(c.value) : !picked.size));
      yearCards.forEach((c) => c.setAttribute("aria-pressed", c.year ? pickedYears.has(c.year) : !pickedYears.size));
      for (const r of rows) {
        r.row.hidden = !all.some((q) => q.topic === r.name && inExam(q));
        const n = all.filter((q) => q.topic === r.name && fits(q)).length;
        r.total.textContent = n + (n === 1 ? " question" : " questions");
        r.row.classList.toggle("empty", !n);
      }
      for (const g of groups) {
        const on = g.subs.filter((r) => chosen.has(r.name)).length;
        g.box.checked = on === g.subs.length;
        g.box.indeterminate = on > 0 && on < g.subs.length;
        g.row.hidden = g.subs.every((r) => r.row.hidden);
        const open = openMains.has(g.main);
        g.arrow.textContent = open ? "▾" : "▸";
        g.opener.setAttribute("aria-expanded", open);
        if (!open) g.subs.forEach((r) => (r.row.hidden = true));
        const count = all.filter((q) => g.subs.some((r) => r.name === q.topic) && fits(q)).length;
        g.total.textContent = count + (count === 1 ? " question" : " questions");
      }
      const n = pool().length;
      available.textContent = n + " available · type any number";
      presets.childNodes.forEach((c) => c.setAttribute("aria-pressed", Number(c.textContent) === state.count));
      const box = number.closest(".part");
      if (box) box.hidden = state.mode === "browse";
      start.disabled = !n;
      start.textContent = !n ? "No questions match" : state.mode === "browse" ? "Browse questions" : "Start test · " + Math.min(n, Math.max(1, Math.floor(state.count) || 10)) + " questions";
    };

    content.replaceChildren(make("div", "card setup",
      el("h2", "Build your test"), make("p", "coursename", subject.name),
      ...(exams.length ? [part("Exam", make("div", "options-grid", ...examCards))] : []),
      ...(years.length ? [part("Year", make("div", "options-grid", ...yearCards))] : []),
      part("Your progress", options("progress", [["all", "All"], ["unsolved", "Unsolved"], ["incorrect", "Incorrect"], ["correct", "Correct"], ["saved", "Saved"]], update)),
      ...(rows.length ? [make("section", "part subjects", make("div", "parthead", el("h3", "Subjects"), toggle), ...topicRows())] : []),
      part("Number of questions", make("div", "countrow", number, presets), available),
      part("Test mode", options("mode", [["study", "Study mode", "See the answer and explanation after each question"], ["exam", "Exam mode", "Answer everything, then see your result"], ["browse", "Browse mode", "Read questions with their answers"]], update)),
      start));
    update();
  }

  // ---------- Question display ----------
  const badge = (i) => el("span", String.fromCharCode(65 + i));
  const optionButton = (text, i, onclick) => {
    const b = button("qopt", "", onclick);
    b.append(badge(i), el("em", text.replaceAll("**", "")));
    return b;
  };
  const mark = (b, q, c, pick) => {
    b.disabled = true;
    if (c === q.answer) b.classList.add("right");
    else if (c === pick) b.classList.add("wrong");
    const votes = stats.get(q.id);
    const total = (q.choices ?? []).reduce((n, x) => n + (votes?.get(x) ?? 0), 0);
    if (!total) return;
    const percent = Math.round((100 * (votes.get(c) ?? 0)) / total);
    const fill = c === q.answer ? "rgba(22,163,74,.22)" : c === pick ? "rgba(220,38,38,.18)" : "rgba(128,128,128,.18)";
    b.style.backgroundImage = `linear-gradient(to right, ${fill} ${percent}%, transparent ${percent}%)`;
    b.append(Object.assign(el("b", percent + "%"), { style: "margin-inline-start:auto;padding-inline-start:12px" }));
  };
  const stem = (q) => [el("div", noStars(q.question)), ...picture(q)].map((n, i) => { if (!i) n.className = "qtext"; return n; });
  const yearTag = (y) => Object.assign(el("span", BATCHES[y] ? "🎓 " + BATCHES[y] + " · " + y : "🎓 " + y), { className: "ytag" });
  // اسم الدفعة بييجي من سطر "🎓 الاسم" جوّا التفسير
  const batchTags = (q) => {
    const batch = q.explanation?.match(/^\s*🎓\s*(.+)$/m)?.[1].trim();
    if (!batch) return (q.years ?? []).map(yearTag);
    return (q.years?.length ? q.years.map((y) => batch + " · " + y) : [batch])
      .map((text) => Object.assign(el("span", "🎓 " + text), { className: "ytag" }));
  };
  const tags = (q) => make("div", "qtags", ...batchTags(q), ...[EXAMS[q.exam], q.topic?.replaceAll(">", "›")].filter(Boolean).map((t) => el("span", t)));
  // **bold** and ==highlight== without innerHTML
  const noStars = (t) => String(t).replaceAll("**", "");
  const inline = (text) => text.split(/(\*\*.+?\*\*|==.+?==|`[^`]+`)/).map((t) =>
    /^\*\*.+\*\*$/.test(t) ? make("b", "", ...inline(t.slice(2, -2))) : /^==.+==$/.test(t) ? make("mark", "", ...inline(t.slice(2, -2))) : /^`[^`]+`$/.test(t) ? el("code", t.slice(1, -1)) : noStars(t));
  const rich = (tag, cls, text) => make(tag, cls, ...inline(text));
  // Lines like "| a | b |" become a table; the first row is the header
  const table = (rows) => {
    const cells = rows.map((r) => r.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()))
      .filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
    return make("div", "xtable", make("table", "", ...cells.map((r, i) => make("tr", "", ...r.map((c) => rich(i ? "td" : "th", "", c))))));
  };
  // Lines that start with one of these emojis open a coloured section
  const KINDS = { "⚠": "warn", "📖": "con", "✅": "ok", "❌": "bad", "📊": "tbl", "🧠": "mne", "🎯": "key", "💡": "pearl", "📚": "src", "🧬": "con", "🩺": "con", "🔬": "con", "💊": "ok" };
  const CALLOUTS = { "📝": "note", "🚨": "alert", "📌": "big" };
  if (!document.getElementById("xstyle")) document.head.append(Object.assign(el("style", `
.xsec.warn{border:2px solid rgba(220,38,38,.75)!important;border-inline-start:7px solid #b91c1c!important;background:linear-gradient(135deg,rgba(220,38,38,.42),rgba(190,18,60,.24))!important;color:inherit!important;border-radius:12px;padding:14px 18px;margin:10px 7px;box-sizing:border-box;font-size:1.18rem;font-weight:700;animation:xpulse 1.8s ease-in-out infinite}
@keyframes xpulse{0%,100%{box-shadow:0 0 0 0 rgba(220,38,38,.65)}50%{box-shadow:0 0 0 7px rgba(220,38,38,0)}}
@media (prefers-reduced-motion:reduce){.xsec.warn{animation:none}}
.xbody .xsec.warn:not(.src) h4{font-size:1.3rem!important;font-weight:800}
.xsec.warn h4{display:flex;align-items:center;gap:9px;color:inherit!important;background:none!important}
.xsec.warn h4::before{content:"!";flex:none;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:linear-gradient(135deg,#f43f5e,#b91c1c);color:#fff;font-weight:700;font-size:.95rem}
.xcall{margin:12px 0;padding:10px 14px;border-radius:12px;border-inline-start:5px solid}
.xbody .xcall p{margin:0}
.xcall.note{border-color:#3b82f6;background:linear-gradient(135deg,rgba(59,130,246,.18),rgba(59,130,246,.04))}
.xcall.alert{border-color:#f97316;background:linear-gradient(135deg,rgba(249,115,22,.20),rgba(249,115,22,.04))}
.xbody .xbig{margin:16px 0;text-align:center;font-size:1.35rem!important;line-height:1.6!important;font-weight:700;color:#8b5cf6}
.xsec.src{border:0!important;background:none!important;box-shadow:none!important;padding:0!important;margin:14px 0 0!important;font-size:.72rem;line-height:1.5;opacity:.55}
.xsec.src h4{font-size:inherit!important;margin:0!important;color:inherit!important;background:none!important}
.xbody .xsec.src p{margin:0!important;font-size:inherit!important;opacity:1}
.xbody{font-size:1.05rem;line-height:1.8}
.xbody p,.xbody li{font-size:inherit!important;line-height:inherit!important;margin:6px 0;opacity:1!important}
.xbody .xsec:not(.src) h4{font-size:1.1rem!important;font-weight:700;margin:0 0 6px}
.xbody .xtable table{font-size:1rem;line-height:1.6}
.qtags .ytag{display:inline-block;background:linear-gradient(135deg,#6366f1,#a855f7 55%,#ec4899);color:#fff;font-weight:700;font-size:.9rem;padding:4px 14px;border:0;border-radius:999px;box-shadow:0 3px 10px rgba(168,85,247,.35)}
.xbody ul{margin:6px 0;padding-inline-start:22px}
.xbody h5{font-size:1rem;margin:12px 0 4px;opacity:.8}
.xbody code{font:inherit;font-weight:700;font-size:.92em;color:#0891b2;background:rgba(8,145,178,.12);border:1px solid rgba(8,145,178,.35);border-radius:6px;padding:0 6px}
.xbody mark{background:#fde68a;color:#1b1b1b;border-radius:3px;padding:0 3px}
.xtable{overflow-x:auto;margin:10px 0}
.xtable table{border-collapse:collapse;width:100%;font-size:.9rem}
.xtable th,.xtable td{border:1px solid rgba(128,128,128,.4);padding:7px 10px;text-align:start;vertical-align:top}
.xtable th{background:rgba(8,127,131,.14)}`), { id: "xstyle" }));
  function explain(q) {
    // Pediatric questions about vaccines also get the Jordanian schedule, even with no explanation of their own
    const asked = JSON.stringify({ ...q, explanation: undefined });
    const addSchedule = !q.explanation?.includes("Jordan vaccination schedule") && /p(a)?ediatric|أطفال/i.test(subject.name) && VACCINE_WORDS.test(asked);
    const text = [q.explanation, addSchedule && JO_SCHEDULE].filter(Boolean).join("\n");
    if (!text) return [];
    const body = make("div", "xbody");
    let section = body;
    let rows = [];
    const flush = () => { if (rows.length) section.append(table(rows)); rows = []; };
    for (const line of text.split("\n").filter((l) => l.trim())) {
      if (line.trim().startsWith("|")) { rows.push(line.trim()); continue; }
      flush();
      if (line.trim().startsWith("↳")) continue; // sources are listed once, at the end
      const picLine = line.trim().match(/^\[pic:(https:\/\/[^\]\s]+)\]$/);
      if (picLine) {
        section.append(Object.assign(el("img", ""), { src: picLine[1], alt: "Illustration", loading: "lazy", style: "display:block;max-width:100%;height:auto;margin:10px 0;border-radius:8px" }));
        continue;
      }
      if (/^\[img:\d+/.test(line.trim())) continue; // not uploaded yet
      if (line.trim().startsWith("🎓")) continue; // shown above the question
      // "### " is a sub-heading, "- " is a bullet
      const sub = line.trim().match(/^###\s+(.*)$/);
      if (sub) { section.append(rich("h5", "", sub[1])); continue; }
      const bullet = line.trim().match(/^[-•]\s+(.*)$/);
      if (bullet) {
        if (section.lastElementChild?.tagName !== "UL") section.append(make("ul", ""));
        section.lastElementChild.append(rich("li", "", bullet[1]));
        continue;
      }
      // One-line callouts: they stay inside the current section
      const call = CALLOUTS[Array.from(line.trim())[0]];
      if (call) {
        const text = line.trim().replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u, "");
        section.append(call === "big" ? rich("p", "xbig", text) : make("div", "xcall " + call, rich("p", "", (call === "note" ? "📝 " : "🚨 ") + text)));
        continue;
      }
      const kind = KINDS[Array.from(line.trim())[0]];
      if (kind) {
        section = make("section", "xsec " + kind, rich("h4", "", line.trim().replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u, "")));
        body.append(section);
      } else section.append(rich("p", "", line));
    }
    flush();
    const box = make("details", "xbox", el("summary", "Explanation"), body);
    box.open = true;
    return [box];
  }
  // Written answers: a line starting with "?" opens a sub-question, the lines under it are its answer
  const partsOf = (q) => {
    const parts = [];
    for (const line of String(q.answer ?? "").split("\n")) {
      const head = line.match(/^\s*[?؟]\s*(.*)$/);
      if (head) parts.push({ ask: head[1], lines: [] });
      else if (line.trim()) {
        if (!parts.length) parts.push({ ask: "", lines: [] });
        parts[parts.length - 1].lines.push(line.trim());
      }
    }
    return parts;
  };
  const answerBox = (lines) => {
    const box = make("div", "", ...lines.map((l) => rich("div", "", l)));
    box.style.cssText = "background:rgba(8,127,131,.08);border:1px solid rgba(8,127,131,.35);border-radius:12px;padding:12px 18px;margin:8px 0;line-height:1.7";
    return box;
  };
  // opened: indexes of the sub-questions whose answer is showing
  const writtenParts = (q, opened) => make("div", "", ...partsOf(q).map((p, n) => {
    const box = answerBox(p.lines);
    const toggle = button("btn alt", "", () => { opened.has(n) ? opened.delete(n) : opened.add(n); sync(); });
    const sync = () => {
      box.hidden = !opened.has(n);
      toggle.textContent = opened.has(n) ? "Hide answer" : "👁 Reveal answer";
    };
    sync();
    const part = make("div", "", ...(p.ask ? [el("h4", n + 1 + ") " + noStars(p.ask))] : []), box, toggle);
    part.style.margin = "18px 0";
    return part;
  }));
  const answerList = (q, pick) => q.choices?.length
    ? make("div", "options", ...q.choices.map((c, i) => { const b = optionButton(c, i); mark(b, q, c, pick); return b; }))
    : writtenParts(q, new Set(partsOf(q).keys()));

  // Colour key under the question boxes
  function legend(study, flagged) {
    const item = (color, text) => make("span", "", Object.assign(el("i", ""), {
      style: `display:inline-block;width:12px;height:12px;border-radius:3px;margin-inline-end:6px;border:1px solid ${color};background:color-mix(in srgb, ${color} 15%, transparent)` }), text);
    const box = make("div", "", ...(study ? [item("#16a34a", "Correct"), item("#dc2626", "Wrong")] : [item("#0891b2", "Answered")]),
      item("#9ca3af", "Not answered"), make("span", "", "🚩 Flagged (" + flagged + ")"));
    box.style.cssText = "display:flex;flex-wrap:wrap;gap:8px 14px;font-size:.85rem;margin:10px 0";
    return box;
  }

  // One question at a time, with the question boxes beside it (study and exam modes)
  function run(list, study) {
    let i = 0, sending = false;
    const picks = new Map(), flags = new Set(), results = new Map();
    const opened = new Map(), revealed = new Set();
    const struck = new Map(); // question -> indexes of crossed-out choices, for this session only
    const done = (q) => (study ? results.has(q) : picks.has(q));
    const go = (n) => {
      i = n; say(""); draw();
      // On phones, start at the question itself, leaving room for a fixed top bar
      const card = content.querySelector(".run .card");
      if (card && matchMedia("(max-width: 800px)").matches) { card.style.scrollMarginTop = "70px"; card.scrollIntoView(); }
      else scrollTo(0, 0);
    };
    function draw(confirming) {
      const q = list[i], shown = study && results.has(q);
      const bar = Object.assign(document.createElement("progress"), { max: list.length, value: i });
      let body;
      if (q.choices?.length) {
        if (!struck.has(q)) struck.set(q, new Set());
        const out = struck.get(q);
        const opts = q.choices.map((c, n) => optionButton(c, n, async () => {
          out.delete(n);
          if (!study) { picks.set(q, c); return draw(); }
          opts.forEach((o) => (o.disabled = true));
          picks.set(q, c);
          if (await save(q, c === q.answer, c)) results.set(q, c === q.answer);
          else picks.delete(q);
          if (content.contains(opts[0])) draw();
        }));
        opts.forEach((o, n) => {
          o.setAttribute("aria-pressed", picks.get(q) === q.choices[n]);
          if (shown) mark(o, q, q.choices[n], picks.get(q));
        });
        // The ✕ sits beside each choice, since a button can't hold another button
        const rows = !canStrike || shown ? opts : opts.map((o, n) => {
          const off = out.has(n);
          const x = button("chip", "✕", () => {
            if (o.disabled) return; // an answer is being saved
            if (off) out.delete(n);
            else {
              out.add(n);
              if (!study && picks.get(q) === q.choices[n]) picks.delete(q);
            }
            draw();
          });
          x.setAttribute("aria-label", (off ? "Restore choice " : "Cross out choice ") + String.fromCharCode(65 + n));
          x.setAttribute("aria-pressed", off);
          x.style.cssText = "flex:none;min-width:40px;min-height:40px";
          o.style.cssText = "flex:1;min-width:0" + (off ? ";opacity:.45;text-decoration:line-through" : "");
          const row = make("div", "", o, x);
          row.style.cssText = "display:flex;align-items:center;gap:8px";
          return row;
        });
        body = [make("div", "options", ...rows), ...(shown ? explain(q) : [])];
      } else if (!study) {
        const typed = picks.get(q) ?? [];
        const parts = partsOf(q);
        body = parts.map((p, n) => {
          const input = Object.assign(document.createElement("textarea"), { rows: 3, dir: "auto", placeholder: "Write your answer", value: typed[n] ?? "" });
          input.style.cssText = "display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:10px 12px;border-radius:12px;font:inherit";
          input.setAttribute("aria-label", p.ask || "Your answer");
          input.oninput = () => {
            typed[n] = input.value;
            typed.some((t) => t?.trim()) ? picks.set(q, typed) : picks.delete(q);
            refresh();
          };
          const part = make("div", "", ...(p.ask ? [el("h4", n + 1 + ") " + noStars(p.ask))] : []), input);
          part.style.margin = "18px 0";
          return part;
        });
      } else {
        // Written question: reveal each part (or all of them), then mark yourself
        const marks = make("div", "marks", ...[["I got it right", true], ["I got it wrong", false]].map(([label, ok]) =>
          button("btn alt", label, async () => {
            marks.querySelectorAll("button").forEach((b) => (b.disabled = true));
            if (await save(q, ok)) results.set(q, ok);
            if (content.contains(marks)) draw();
          })));
        if (!opened.has(q)) opened.set(q, new Set());
        const full = shown || revealed.has(q);
        const showAll = button("btn", "📄 Show answer", () => {
          revealed.add(q);
          partsOf(q).forEach((_, n) => opened.get(q).add(n));
          draw();
        });
        showAll.style.width = "100%";
        body = [writtenParts(q, opened.get(q)), ...(full ? [...explain(q), ...(shown ? [] : [marks])] : [showAll])];
      }
      const flag = button("chip", flags.has(q) ? "🚩 Flagged" : "⚑ Flag question", () => { flags.has(q) ? flags.delete(q) : flags.add(q); draw(); });
      const report = button("chip", "⚠️ Report", async () => {
        const note = prompt("What's wrong with this question?")?.trim();
        if (!note) return;
        report.disabled = true;
        const { error } = await db.from("reports").insert({ question_id: q.id, note: note.slice(0, 500) });
        report.disabled = !error;
        say(error ? "Couldn't send your report. Try again." : "Report sent. Thank you.");
      });
      const label = () => (saved.has(q.id) ? "★ Saved" : "☆ Save");
      const keep = button("chip", label(), async () => {
        const on = !saved.has(q.id);
        keep.disabled = true;
        const { error } = on
          ? await db.from("saved_questions").upsert({ question_id: q.id }, { onConflict: "user_id,question_id", ignoreDuplicates: true })
          : await db.from("saved_questions").delete().eq("question_id", q.id);
        keep.disabled = false;
        if (error) return say("Couldn't update your saved questions. Try again.");
        on ? saved.add(q.id) : saved.delete(q.id);
        keep.textContent = label();
        keep.setAttribute("aria-pressed", on);
        say(on ? "Question saved." : "Removed from saved.");
      });
      keep.setAttribute("aria-pressed", saved.has(q.id));
      const prev = button("btn alt", "Previous", () => go(i - 1));
      prev.disabled = !i;
      const next = button("btn", i === list.length - 1 ? "Finish" : "Next question", () => (i === list.length - 1 ? ask() : go(i + 1)));
      next.disabled = !done(q);
      const grid = make("div", "qgrid", ...list.map((x, n) => {
        const state = !done(x) ? "" : !study ? "answered" : results.get(x) ? "right" : "wrong";
        const b = button([state, flags.has(x) ? "flagged" : "", n === i ? "current" : ""].join(" "), String(n + 1), () => go(n));
        b.setAttribute("aria-label", "Question " + (n + 1));
        return b;
      }));
      let count = list.filter(done).length;
      const refresh = () => {
        next.disabled = !done(q);
        grid.children[i].classList.toggle("answered", done(q));
        count = list.filter(done).length;
        content.querySelector(".side h4").textContent = "Questions · " + count + " / " + list.length + " answered";
      };
      const side = confirming
        ? [el("p", "Answered " + list.filter(done).length + " of " + list.length + ". Flagged: " + flags.size + "."),
           button("btn", "Submit now", submit), button("btn alt", "Back to questions", () => draw())]
        : [button("btn", "Finish and submit", ask)];
      content.replaceChildren(
        make("div", "topline", el("span", "Question " + (i + 1) + " of " + list.length), el("span", study ? "📖 Study mode" : "⏱ Exam mode")),
        bar,
        make("div", "run",
          make("div", "card", make("div", "qhead", tags(q), make("div", "", keep, " ", flag, " ", report)), ...(canDraw ? drawable(q, [...stem(q), ...body]) : [...stem(q), ...body]), make("div", "qnav", prev, next)),
          make("div", "card side", el("h4", "Questions · " + count + " / " + list.length + " answered"), grid,
            legend(study, flags.size), ...side)),
        button("chip", "End session", setup));
    }
    const ask = () => { draw(true); content.querySelector(".side").scrollIntoView({ block: "nearest" }); };
    async function submit() {
      if (sending) return;
      sending = true;
      if (!study) {
        const chosenOnes = [...picks].filter(([q]) => q.choices?.length);
        const answers = chosenOnes.map(([q, c]) => ({ question_id: q.id, correct: c === q.answer, choice: c }));
        if (answers.length) {
          const { error } = await db.from("attempts").insert(answers);
          if (error) { sending = false; return say("Couldn't save your answers. Try again."); }
          answers.forEach((a) => { last.set(a.question_id, a.correct); tally(a.question_id, a.choice); });
        }
        chosenOnes.forEach(([q, c]) => results.set(q, c === q.answer));
      }
      const percent = el("b", ""), fraction = el("small", ""), waiting = el("p", "");
      const total = () => {
        const score = list.filter((q) => results.get(q)).length;
        const left = list.filter((q) => picks.has(q) && !results.has(q)).length;
        percent.textContent = Math.round((score / list.length) * 100) + "%";
        fraction.textContent = score + " of " + list.length;
        waiting.textContent = left ? "Written answers left to mark: " + left : "";
      };
      const cards = list.map((q, n) => {
        const status = el("span", "");
        const label = () => { status.textContent = results.get(q) ? "✓ Correct" : results.has(q) ? "✗ Wrong" : picks.has(q) ? "Mark your answer" : "Not answered"; };
        label();
        let review = [answerList(q, picks.get(q))];
        if (!study && !q.choices?.length) {
          // The student's words next to the correct answer, then self-marking
          review = partsOf(q).map((p, k) => {
            const yours = answerBox([]);
            yours.append(Object.assign(make("div", "", picks.get(q)?.[k]?.trim() || "No answer"), { dir: "auto" }));
            yours.firstChild.style.whiteSpace = "pre-wrap";
            yours.style.cssText += ";background:transparent;border-color:rgba(128,128,128,.5)";
            return make("div", "", ...(p.ask ? [el("h4", k + 1 + ") " + noStars(p.ask))] : []),
              el("strong", "Your answer"), yours, el("strong", "Correct answer"), answerBox(p.lines));
          });
          if (picks.has(q)) {
            const marks = make("div", "marks", ...[["I got it right", true], ["I got it wrong", false]].map(([text, ok]) =>
              button("btn alt", text, async () => {
                marks.querySelectorAll("button").forEach((b) => (b.disabled = true));
                if (await save(q, ok)) { results.set(q, ok); marks.remove(); label(); total(); }
                else marks.querySelectorAll("button").forEach((b) => (b.disabled = false));
              })));
            review.push(marks);
          }
        }
        return make("div", "card", make("div", "qhead", el("strong", "Question " + (n + 1)), status), tags(q), ...stem(q), ...review, ...explain(q));
      });
      total();
      content.replaceChildren(
        make("div", "card result", make("div", "score", percent, fraction), waiting, button("btn", "New test", setup)),
        ...cards);
      scrollTo(0, 0);
    }
    go(0);
  }
  const exam = (list) => run(list, false);
  const play = (list) => run(list, true);

  // Browse: every question with its answer and explanation, nothing is recorded
  function read(list) {
    say("");
    content.replaceChildren(button("btn", "Back to setup", setup), ...list.map((q, n) => make("div", "card",
      make("div", "qhead", el("strong", (n + 1) + " / " + list.length), tags(q)), ...stem(q), answerList(q), ...explain(q))));
    scrollTo(0, 0);
  }
}

// ---------- Footer on every page ----------
// A platform appears once its link is filled in
const SOCIAL = { Website: "https://www.msc-mu.com/", Facebook: "https://web.facebook.com/medicine.surgery.mutah", YouTube: "https://www.youtube.com/@medicinesurgerymutah", Instagram: "", Telegram: "" };
(() => {
  // App icons come from the Simple Icons set; the website gets a plain globe
  const globe = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2"><circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4.5" ry="10"/><path d="M2 12h20"/></svg>');
  const icon = (name) => (name === "Website" ? globe : `https://cdn.jsdelivr.net/npm/simple-icons@13.21.0/icons/${name.toLowerCase()}.svg`);
  const style = el("style", `
footer.site-footer{--panel:#081b2b;--ink:#fff;--muted:#b7c6d4;--line:rgba(255,255,255,.18);--cyan:#22d3ee;margin:32px 0 0;padding:36px 20px 16px;background:var(--panel);border:0;border-top:1px solid var(--line);color:var(--muted);font-size:.9rem;line-height:1.6;text-align:left}
.site-footer .in,.site-footer .bottom{max-width:1100px;margin:0 auto}
.site-footer .in{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr);gap:28px 24px;align-items:start}
.site-footer .about{display:flex;flex-direction:column;align-items:flex-start;gap:10px}
.site-footer .about .mark{padding:0;border:0;background:none;box-shadow:none;cursor:pointer;line-height:0;-webkit-tap-highlight-color:transparent;transition:transform .2s ease}
.site-footer .about .mark:active{transform:scale(.95)}
.site-footer .about img{width:64px;height:64px;object-fit:contain;transition:filter .35s ease}
/* White by default, original colours once tapped */
.site-footer .about img:not(.lit){filter:brightness(0) invert(1)}
.site-footer p{margin:0}
.site-footer .about p{max-width:24rem}
.site-footer .about .team{color:var(--ink);font-weight:700}
.site-footer .count{display:flex;flex-direction:column;margin-top:10px;line-height:1.2}
.site-footer .count[hidden]{display:none}
.site-footer .count b{font-size:2.4rem;font-weight:700;color:var(--cyan);font-variant-numeric:tabular-nums}
.site-footer h2{margin:0 0 12px;font-size:1rem;color:var(--ink)}
.site-footer ul{margin:0;padding:0;list-style:none}
.site-footer .pages{display:grid;gap:8px}
.site-footer a{color:var(--muted);text-decoration:none;font-weight:500}
.site-footer .pages a:hover{color:var(--cyan)}
.site-footer .bottom{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;margin-top:28px;padding-top:14px;border-top:1px solid var(--line)}
.site-footer .social{display:flex;flex-wrap:wrap;gap:10px}
.site-footer .social a{display:grid;place-items:center;width:42px;height:42px;border:1px solid var(--line);border-radius:50%;color:var(--ink)}
.site-footer .social a:hover{color:var(--cyan);border-color:var(--cyan)}
.site-footer .social i{width:20px;height:20px;background:currentColor;-webkit-mask:var(--icon) center/contain no-repeat;mask:var(--icon) center/contain no-repeat}
.site-footer .copy{font-size:.8rem}
@media (max-width:640px){.site-footer .in{grid-template-columns:1fr 1fr}.site-footer .about{grid-column:1/-1}}`);
  const link = (href, ...kids) => {
    const a = el("a", "");
    a.href = href;
    if (href.startsWith("https://")) Object.assign(a, { target: "_blank", rel: "noopener" });
    a.append(...kids);
    return a;
  };
  const section = (cls, title, listCls, links) => {
    const box = Object.assign(el("div", ""), { className: cls }), ul = Object.assign(el("ul", ""), { className: listCls });
    ul.append(...links.map((a) => { const li = el("li", ""); li.append(a); return li; }));
    box.append(el("h2", title), ul);
    return box;
  };
  const about = Object.assign(el("div", ""), { className: "about" });
  about.append(Object.assign(el("img", ""), { src: "logo.png", alt: "Lajneh logo" }),
    Object.assign(el("p", "Academic Team of the Medicine and Surgery Committee, Mu’tah University."), { className: "team" }),
    Object.assign(el("p", "Practise questions, save the ones that matter and follow your progress, one day at a time. Made by students, for students."), { className: "more" }));
  // Live total of published questions; stays hidden if it can't be read
  const total = el("b", ""), count = Object.assign(el("p", ""), { className: "count", hidden: true });
  count.append(total, el("span", "Questions"));
  about.append(count);
  // Tapping the footer logo shows its original colours for a moment
  const logo = about.querySelector("img");
  const mark = Object.assign(el("button", ""), { type: "button", className: "mark" });
  mark.setAttribute("aria-label", "Show the logo in colour");
  mark.setAttribute("aria-pressed", "false");
  logo.replaceWith(mark);
  mark.append(logo);
  let fade;
  mark.onclick = () => {
    logo.classList.add("lit");
    mark.setAttribute("aria-pressed", "true");
    clearTimeout(fade);
    fade = setTimeout(() => {
      logo.classList.remove("lit");
      mark.setAttribute("aria-pressed", "false");
    }, 1500);
  };
  const refresh = async () => {
    const { data, error } = await db.rpc("question_count");
    if (error || data == null) return;
    // Rounded down to the nearest hundred, so the "+" is always true
    const n = Number(data);
    total.textContent = (n < 100 ? n : Math.floor(n / 100) * 100).toLocaleString("en") + "+";
    count.hidden = false;
  };
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 5 * 60 * 1000);
  const pages = [["Home", "index.html"], ["Courses", "index.html#courses"], ["Student Space", "dashboard.html"], ["Login", "login.html"]].map(([text, href]) => link(href, text));
  const legal = [["Privacy policy", "privacy.html"], ["Terms", "terms.html"]]
    .map(([text, href]) => link(href, text));
  const social = Object.entries(SOCIAL).filter(([, href]) => href).map(([name, href]) => {
    const i = el("i", "");
    i.style.setProperty("--icon", `url("${icon(name).replaceAll('"', "%22")}")`);
    const a = link(href, i);
    a.title = name;
    a.setAttribute("aria-label", name);
    return a;
  });
  const inner = Object.assign(el("div", ""), { className: "in" });
  inner.append(about, section("links", "Quick links", "pages", pages), section("legal", "Legal", "pages", legal));
  const bottom = Object.assign(el("div", ""), { className: "bottom" });
  const follow = Object.assign(el("ul", ""), { className: "social" });
  follow.setAttribute("aria-label", "Follow us");
  follow.append(...social.map((a) => { const li = el("li", ""); li.append(a); return li; }));
  bottom.append(follow, Object.assign(el("p", "© " + new Date().getFullYear() + " Lajneh"), { className: "copy" }));
  const footer = Object.assign(el("footer", ""), { className: "site-footer" });
  footer.append(inner, bottom);
  document.querySelector("body > footer")?.remove();
  document.head.append(style);
  document.body.append(footer);
})();

// ---------- Push notifications: bell in the top bar, plus a button on the dashboard ----------
const VAPID_PUBLIC_KEY = "BMfpux3sfoFCZ5jzpU3THIxVbc5a3QIl7ymPzJ7TNrMl_1cIPc9o85O-eZ1vkm2aZhPbvv8KZZ5l2e7wP7ixV8g";
(async () => {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return;
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const bell = Object.assign(el("button", "🔔"), { type: "button", className: "theme-toggle" });
  document.querySelector("#auth")?.before(bell, " ");
  const cta = $("subjects") && Object.assign(el("button", "🔔 فعّل الإشعارات"), { type: "button", className: "btn push-cta" });
  if (cta) {
    document.head.append(el("style", "body.in-course .push-cta{display:none}.push-cta{margin:0 0 16px}"));
    const title = document.querySelector("main h1");
    title ? title.after(cta) : $("subjects").before(cta);
  }

  let registration, enabled = false;
  const show = () => {
    const label = enabled ? "الإشعارات مفعّلة" : "فعّل الإشعارات";
    bell.textContent = enabled ? "🔔 ✓" : "🔔";
    bell.title = label;
    bell.setAttribute("aria-label", label);
    if (cta) cta.hidden = enabled;
  };
  const save = async (subscription) => {
    const { endpoint, keys } = subscription.toJSON();
    const { error } = await db.rpc("save_push", { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
    return !error;
  };
  const enable = async () => {
    if (enabled) return alert("الإشعارات مفعّلة على هذا الجهاز.");
    if (!supported) return alert("هذا المتصفح لا يدعم الإشعارات. على الآيفون: أضف التطبيق إلى الشاشة الرئيسية ثم افتحه من هناك.");
    try {
      // Ask first: iPhone only allows this straight from the tap
      if ((await Notification.requestPermission()) !== "granted") return alert("الإشعارات غير مسموحة. اسمح بها من إعدادات المتصفح أو الهاتف.");
      registration ??= (await navigator.serviceWorker.register("sw.js"), await navigator.serviceWorker.ready);
      const raw = atob(VAPID_PUBLIC_KEY.replace(/-/g, "+").replace(/_/g, "/"));
      const subscription = (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) }));
      if (!(await save(subscription))) throw new Error("not saved");
      enabled = true;
      show();
    } catch {
      alert("تعذّر تفعيل الإشعارات. حاول مرة أخرى.");
    }
  };
  bell.onclick = enable;
  if (cta) cta.onclick = enable;
  show();

  if (!supported) return;
  await navigator.serviceWorker.register("sw.js");
  registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  enabled = !!existing && Notification.permission === "granted" && (await save(existing));
  show();
})();

// ---------- "Install the app" message: on each new visit until the app is installed ----------
(() => {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  if (installed) return;
  if (!document.querySelector('link[rel="manifest"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "manifest", href: "manifest.json" }));
  // Closed once = stays closed until the next visit (a new tab or opening the site again)
  const closed = () => { try { return sessionStorage.getItem("lajneh-install-closed") === "1"; } catch { return false; } };
  let box;
  const show = (text, install) => {
    if (box || closed()) return;
    box = Object.assign(el("div", ""), { dir: "rtl" });
    box.style.cssText = "position:fixed;z-index:1000;left:12px;right:12px;max-width:520px;margin-inline:auto;bottom:calc(12px + env(safe-area-inset-bottom));padding:14px 16px;border-radius:14px;background:#081b2b;color:#fff;border:1px solid #ffffff40;box-shadow:0 8px 30px #0006;line-height:1.7";
    const button = (label, onclick) => {
      const b = Object.assign(el("button", label), { type: "button", onclick });
      b.style.cssText = "margin-top:8px;margin-inline-end:8px;padding:6px 18px;border:0;border-radius:8px;background:#fff;color:#081b2b;font:inherit;cursor:pointer";
      return b;
    };
    const close = () => { box.remove(); try { sessionStorage.setItem("lajneh-install-closed", "1"); } catch {} };
    box.append(el("div", text), ...(install ? [button("تثبيت", () => { close(); install(); })] : []), button(install ? "لاحقاً" : "حسناً", close));
    document.body.append(box);
  };
  if (ios) show("لتثبيت التطبيق: افتح الموقع في Safari، اضغط زر المشاركة، ثم «إضافة إلى الشاشة الرئيسية».");
  addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    show("ثبّت تطبيق Lajneh على جهازك للوصول إليه بسرعة.", () => event.prompt());
  });
  addEventListener("appinstalled", () => box?.remove());
})();
