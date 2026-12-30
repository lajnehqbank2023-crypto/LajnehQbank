// Light / dark mode: dark until the student chooses
const root = document.documentElement;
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
const say = (text) => ($("msg").textContent = text);

(async () => {
  const { data: { session } } = await db.auth.getSession();
  if (session) {
    document.querySelector("nav a")?.setAttribute("href", "dashboard.html");
    const space = Object.assign(document.createElement("a"), { href: "dashboard.html", textContent: "Student Space" });
    if (/dashboard|profile/.test(location.pathname)) space.setAttribute("aria-current", "page");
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
      }
    };
    const mine = await myCourses(data, cards);
    // Show either the subjects list or one subject's questions, based on the address
    const show = () => {
      const id = new URLSearchParams(location.search).get("s");
      const subject = data.find((s) => String(s.id) === id);
      $("subjects").hidden = !!subject;
      mine.bar.hidden = !!subject;
      document.querySelector("main h1").hidden = !!subject;
      $("questions").replaceChildren();
      latest = null;
      if (subject) showQuestions(subject);
      else {
        mine.apply();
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

// Admin page: choose which courses each year sees
(async () => {
  if (!/\/admin(\.html)?$/.test(location.pathname)) return;
  const { data: admin } = await db.rpc("is_admin");
  if (!admin) return;
  const { data, error } = await db.from("subjects").select("*").order("name");
  const panel = Object.assign(el("section", ""), { className: "year-courses" });
  const select = Object.assign(el("select", ""), { ariaLabel: "Year" });
  select.append(...YEARS.map((y) => new Option("Year " + y, y)));
  const list = el("div", "");
  const status = Object.assign(el("p", ""), { role: "status" });
  panel.append(el("h2", "Courses by year"), select, list, status);
  (document.querySelector("main") ?? document.body).append(panel);
  if (error) return (status.textContent = "Couldn't load courses. Refresh to try again.");

  const draw = () => {
    const year = Number(select.value);
    status.textContent = "";
    list.replaceChildren(...data.map((s) => {
      const box = Object.assign(el("input", ""), { type: "checkbox", checked: !!s.study_years?.includes(year) });
      box.onchange = async () => {
        box.disabled = select.disabled = true;
        const next = YEARS.filter((y) => (y === year ? box.checked : s.study_years?.includes(y)));
        const saved = await db.from("subjects").update({ study_years: next }).eq("id", s.id).select("id");
        if (saved.error || !saved.data?.length) {
          box.checked = !box.checked;
          status.textContent = "Couldn't save. Check that the SQL setup was run.";
        } else {
          s.study_years = next;
          status.textContent = "Saved.";
        }
        box.disabled = select.disabled = false;
      };
      const row = el("label", "");
      row.append(box, el("span", s.name));
      return row;
    }));
  };
  select.onchange = draw;
  draw();
})();

let latest;
async function showQuestions(subject) {
  latest = subject.id;
  say("Loading questions…");
  const [qs, at] = await Promise.all([
    db.from("questions").select("*").eq("subject_id", subject.id).order("id"),
    db.from("attempts").select("question_id,correct,questions!inner(subject_id)").eq("questions.subject_id", subject.id).order("id", { ascending: false }),
  ]);
  if (latest !== subject.id) return;
  if (qs.error || at.error) return say("Couldn't load questions. Choose the course again.");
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
  const picture = (q) => (q.image ? [Object.assign(make("img", "pic"), { src: q.image, alt: "Question picture" })] : []);
  const content = make("div", "content");
  $("questions").replaceChildren(make("div", "quiz",
    button("chip", "‹ All courses", () => window.showCourses()), content));

  // Radio-style cards: returns the row and remembers the pick in state
  const EXAMS = { mid: "Mid", final: "Final", "mini-osce": "Mini OSCE", lab: "Lab" };
  const exams = Object.keys(EXAMS).filter((e) => all.some((q) => q.exam === e));
  const picked = new Set();
  const inExam = (q) => !picked.size || picked.has(q.exam);
  const state = { progress: "all", mode: "study", count: 10 };
  const topics = [...new Set(all.map((q) => q.topic).filter(Boolean))].sort();
  const chosen = new Set(topics);
  const progress = { all: () => true, unsolved: (q) => !last.has(q.id), incorrect: (q) => last.get(q.id) === false, correct: (q) => last.get(q.id) === true };
  const fits = (q) => inExam(q) && progress[state.progress](q);
  setup();

  async function save(q, correct) {
    const { error } = await db.from("attempts").insert({ question_id: q.id, correct });
    if (!error) last.set(q.id, correct);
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

    const course = make("select", "", ...window.courseList.map((c) => new Option(c.name, c.id)));
    course.value = subject.id;
    course.setAttribute("aria-label", "Course");
    course.onchange = () => window.openCourse(course.value);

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
    const rows = topics.map((name) => {
      const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: chosen.has(name) });
      const total = el("b", "");
      const row = make("label", "subject", box, el("span", name), total);
      box.onchange = () => { box.checked ? chosen.add(name) : chosen.delete(name); update(); };
      return { name, box, total, row };
    });
    const toggle = button("chip", "Select / clear all", () => {
      const on = chosen.size < topics.length;
      topics.forEach((t) => (on ? chosen.add(t) : chosen.delete(t)));
      rows.forEach((r) => (r.box.checked = on));
      update();
    });

    const number = Object.assign(document.createElement("input"), { type: "number", min: 1, max: 100, value: state.count, inputMode: "numeric" });
    number.setAttribute("aria-label", "Number of questions");
    number.oninput = () => { state.count = Number(number.value); update(); };
    const available = el("small", "");
    const presets = make("div", "presets", ...[10, 20, 40, 100].map((n) => button("chip", String(n), () => { number.value = state.count = n; update(); })));
    const start = button("btn start", "Start", () => {
      if (state.mode === "browse") return read(pool());
      const list = pool().sort(() => Math.random() - 0.5).slice(0, Math.min(Math.max(1, Math.floor(state.count) || 10), 100));
      state.mode === "exam" ? exam(list) : play(list);
    });
    // Questions without topics stay in while every box is ticked
    const pool = () => all.filter((q) => fits(q) && (chosen.size === topics.length || chosen.has(q.topic)) && (state.mode !== "exam" || q.choices?.length));
    const update = () => {
      examCards.forEach((c) => c.setAttribute("aria-pressed", c.value ? picked.has(c.value) : !picked.size));
      for (const r of rows) {
        r.row.hidden = !all.some((q) => q.topic === r.name && inExam(q));
        const n = all.filter((q) => q.topic === r.name && fits(q)).length;
        r.total.textContent = n + (n === 1 ? " question" : " questions");
        r.row.classList.toggle("empty", !n);
      }
      const n = pool().length;
      available.textContent = n + " available · up to 100 per test";
      presets.childNodes.forEach((c) => c.setAttribute("aria-pressed", Number(c.textContent) === state.count));
      number.parentNode && (number.parentNode.hidden = state.mode === "browse");
      start.disabled = !n;
      start.textContent = !n ? "No questions match" : state.mode === "browse" ? "Browse questions" : "Start test · " + Math.min(n, Math.max(1, Math.floor(state.count) || 10), 100) + " questions";
    };

    content.replaceChildren(make("div", "card",
      el("h2", "Build your test"),
      part("Course", course),
      ...(exams.length ? [part("Exam", make("div", "options-grid", ...examCards))] : []),
      part("Your progress", options("progress", [["all", "All"], ["unsolved", "Unsolved"], ["incorrect", "Incorrect"], ["correct", "Correct"]], update)),
      ...(rows.length ? [part("Subjects", toggle, ...rows.map((r) => r.row))] : []),
      part("Number of questions", number, presets, available),
      part("Test mode", options("mode", [["study", "Study mode", "See the answer and explanation after each question"], ["exam", "Exam mode", "Answer everything, then see your result"], ["browse", "Browse mode", "Read questions with their answers"]], update)),
      start));
    update();
  }

  function exam(list) {
    say("");
    const picks = new Map();
    const cards = list.map((q, i) => {
      const options = q.choices.map((c) => button("option", c, () => {
        picks.set(q, c);
        options.forEach((o) => o.setAttribute("aria-pressed", o.textContent === c));
      }));
      return make("div", "card", el("small", "Question " + (i + 1)), el("h3", q.question), ...picture(q), make("div", "options", ...options));
    });
    const finish = button("btn start", "Finish exam", async () => {
      const left = list.length - picks.size;
      if (left && !finish.dataset.sure) {
        finish.dataset.sure = 1;
        return (finish.textContent = left + " unanswered. Press again to finish");
      }
      finish.disabled = true;
      const answers = [...picks].map(([q, c]) => ({ question_id: q.id, correct: c === q.answer }));
      if (answers.length) {
        const { error } = await db.from("attempts").insert(answers);
        if (error) { finish.disabled = false; return say("Couldn't save your answers. Try again."); }
        answers.forEach((a) => last.set(a.question_id, a.correct));
      }
      const score = answers.filter((a) => a.correct).length;
      content.replaceChildren(
        make("div", "card", el("h3", "Your result: " + score + " of " + list.length), button("btn", "New test", setup)),
        ...list.map((q) => make("div", "card", el("h3", q.question), ...picture(q),
          el("p", "Your answer: " + (picks.get(q) ?? "none") + (picks.get(q) === q.answer ? " ✓" : " ✗")),
          el("p", "Correct answer: " + q.answer), ...(q.explanation ? [plain(q.explanation)] : []))));
      scrollTo(0, 0);
    });
    content.replaceChildren(...cards, finish);
    scrollTo(0, 0);
  }

  function play(list) {
    let i = 0, score = 0;
    const step = () => {
      say("");
      if (i === list.length) {
        content.replaceChildren(make("div", "card", el("h3", "Session finished"),
          el("p", "You got " + score + " of " + list.length + " right."), button("btn", "New test", setup)));
        return;
      }
      const q = list[i];
      const bar = Object.assign(document.createElement("progress"), { max: list.length, value: i });
      const answer = el("p", q.answer);
      answer.className = "answer";
      const marks = make("div", "");
      answer.hidden = marks.hidden = true;
      for (const [label, correct] of [["I got it right", true], ["I got it wrong", false]]) {
        marks.append(button("btn alt", label, async () => {
          marks.querySelectorAll("button").forEach((b) => (b.disabled = true));
          if (await save(q, correct)) {
            if (!content.contains(marks)) return;
            score += correct;
            i++;
            step();
          } else marks.querySelectorAll("button").forEach((b) => (b.disabled = false));
        }));
      }
      const reveal = button("btn", "Show answer", () => { answer.hidden = marks.hidden = false; reveal.hidden = true; });
      let body = [reveal, answer, marks];
      if (q.choices?.length) {
        const next = button("btn", "Next", () => { i++; step(); });
        next.hidden = true;
        const after = plain(q.explanation || "Correct answer: " + q.answer);
        after.hidden = true;
        const options = q.choices.map((c) => button("tab", c, async () => {
          options.forEach((o) => (o.disabled = true));
          if (!(await save(q, c === q.answer))) return options.forEach((o) => (o.disabled = false));
          score += c === q.answer;
          options[q.choices.indexOf(q.answer)]?.classList.add("right");
          if (c !== q.answer) options[q.choices.indexOf(c)].classList.add("wrong");
          after.hidden = next.hidden = false;
        }));
        body = [make("div", "options", ...options), after, next];
      }
      content.replaceChildren(make("div", "card",
        el("small", "Question " + (i + 1) + " of " + list.length), bar, el("h3", q.question), ...picture(q), ...body,
        button("chip", "End session", setup)));
    };
    step();
  }

  function read(list) {
    say("");
    content.replaceChildren(button("btn", "Back to setup", setup), ...list.map((q) => make("details", "card", el("summary", q.question), ...picture(q), ...(q.choices ?? []).map((c) => el("div", "• " + c)), el("p", "Answer: " + q.answer), ...(q.explanation ? [plain(q.explanation)] : []))));
    scrollTo(0, 0);
  }
}
