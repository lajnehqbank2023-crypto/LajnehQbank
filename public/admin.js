// Light / dark mode: follows the device until the student chooses
const root = document.documentElement;
let saved;
try { saved = localStorage.getItem("theme"); } catch {}
root.dataset.theme = saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
const toggle = document.createElement("button");
toggle.type = "button";
toggle.className = "theme";
toggle.setAttribute("aria-label", "Switch light or dark mode");
const icon = () => (toggle.textContent = root.dataset.theme === "dark" ? "☀️" : "🌙");
toggle.onclick = () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  try { localStorage.setItem("theme", root.dataset.theme); } catch {}
  icon();
};
icon();
document.querySelector("nav span, aside")?.append(toggle);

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
      cards.set(s.id, { ring, info });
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
    // Show either the subjects list or one subject's questions, based on the address
    const show = () => {
      const id = new URLSearchParams(location.search).get("s");
      const subject = data.find((s) => String(s.id) === id);
      $("subjects").hidden = !!subject;
      document.querySelector("main h1").hidden = !!subject;
      $("questions").replaceChildren();
      latest = null;
      if (subject) showQuestions(subject);
      else {
        say(data.length ? "Choose a course." : "No courses yet.");
        progress();
      }
      scrollTo(0, 0);
    };
    const go = (query) => { history.pushState(null, "", location.pathname + query); show(); };
    window.showCourses = () => go("");
    addEventListener("popstate", show);
    show();
  }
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
  const chosen = new Set();
  const plain = (t) => Object.assign(el("p", t.replaceAll("**", "")), { className: "answer" });
  const picture = (q) => (q.image ? [Object.assign(el("img", ""), { src: q.image, alt: "Question picture", className: "pic" })] : []);
  if (!all.length) return say("No questions in this course yet.");
  say("");

  // Each question's newest result: true, false, or undefined when unsolved
  const last = new Map();
  for (const a of at.data) if (!last.has(a.question_id)) last.set(a.question_id, a.correct);
  const filters = {
    "All questions": () => true,
    Correct: (q) => last.get(q.id) === true,
    Incorrect: (q) => last.get(q.id) === false,
    Unsolved: (q) => !last.has(q.id),
  };
  let filter = "All questions";
  let count = Math.min(20, all.length);

  const make = (tag, cls, ...kids) => {
    const n = Object.assign(document.createElement(tag), { className: cls });
    n.append(...kids);
    return n;
  };
  const button = (cls, text, onclick) => Object.assign(make("button", cls, text), { type: "button", onclick });
  const content = make("div", "content");
  const tabs = [["Sessions", setup], ["Read mode", read]].map(([name, open]) => {
    const t = button("tab", name, () => { select(t); open(); });
    t.open = open;
    return t;
  });
  const select = (tab) => tabs.forEach((t) => t.setAttribute("aria-pressed", t === tab));
  const side = make("aside", "side",
    button("tab", "‹ All courses", () => window.showCourses()),
    el("h2", subject.name), ...tabs);
  $("questions").replaceChildren(make("div", "course", side, content));
  select(tabs[0]);
  setup();

  async function save(q, correct) {
    const { error } = await db.from("attempts").insert({ question_id: q.id, correct });
    if (!error) last.set(q.id, correct);
    say(error ? "Couldn't save your answer. Try again." : "Saved to your progress.");
    return !error;
  }

  function setup() {
    say("");
    const pool = () => all.filter((q) => filters[filter](q) && (!chosen.size || chosen.has(q.topic)));
    const rows = [...new Set(all.map((q) => q.topic).filter(Boolean))].sort().map((name) => {
      const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: chosen.has(name) });
      const total = el("b", "");
      box.onchange = () => { box.checked ? chosen.add(name) : chosen.delete(name); count = 20; update(); };
      return { name, box, total, row: make("label", "subject", box, el("span", name), total) };
    });
    const clear = button("chip", "All subjects", () => {
      chosen.clear();
      rows.forEach((r) => (r.box.checked = false));
      count = 20;
      update();
    });
    const slider = Object.assign(document.createElement("input"), { type: "range", min: 1 });
    slider.setAttribute("aria-label", "Number of questions");
    const number = el("output", "");
    const available = el("small", "");
    const summary = el("p", "");
    const start = button("btn start", "", () => play(pool().slice().sort(() => Math.random() - 0.5).slice(0, count)));
    const update = () => {
      clear.setAttribute("aria-pressed", !chosen.size);
      for (const r of rows) r.total.textContent = all.filter((q) => q.topic === r.name && filters[filter](q)).length;
      const size = pool().length;
      const n = Math.min(count, size);
      slider.max = Math.max(size, 1);
      slider.value = n;
      slider.disabled = start.disabled = !size;
      number.textContent = n;
      available.textContent = size + " available";
      summary.textContent = filter + " · " + n + (n === 1 ? " question" : " questions");
      start.textContent = size ? "Start session" : "No questions match";
    };
    slider.oninput = () => { count = Number(slider.value); update(); };
    const chips = Object.keys(filters).map((name) => {
      const c = button("chip", name, () => {
        filter = name;
        chips.forEach((x) => x.setAttribute("aria-pressed", x === c));
        update();
      });
      c.setAttribute("aria-pressed", name === filter);
      return c;
    });
    content.replaceChildren(
      ...(rows.length ? [make("div", "card", el("h3", "Choose subjects"), clear, ...rows.map((r) => r.row))] : []),
      make("div", "card", el("h3", "Filter by progress"), make("div", "chips", ...chips)),
      make("div", "card", el("h3", "Number of questions"), available, make("div", "range", slider, number)),
      make("div", "card", el("h3", "Session summary"), summary, start));
    update();
  }

  function play(list) {
    let i = 0, score = 0;
    const step = () => {
      say("");
      if (i === list.length) {
        content.replaceChildren(make("div", "card", el("h3", "Session finished"),
          el("p", "You got " + score + " of " + list.length + " right."), button("btn", "New session", setup)));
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

  function read() {
    say("");
    content.replaceChildren(...all.map((q) => make("details", "", el("summary", q.question), ...picture(q), ...(q.choices ?? []).map((c) => el("div", "• " + c)), el("p", "Answer: " + q.answer), ...(q.explanation ? [plain(q.explanation)] : []))));
  }
}
