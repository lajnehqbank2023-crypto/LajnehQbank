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
    $("auth").textContent = "Log out";
    $("auth").onclick = async (e) => { e.preventDefault(); await db.auth.signOut(); location.href = "index.html"; };
  }
  if ($("subjects")) {
    if (!session) return location.replace("login.html");
    const { data, error } = await db.from("subjects").select("id,name").order("name");
    if (error) return say("Couldn't load subjects. Refresh to try again.");
    for (const s of data) {
      const b = el("button", s.name);
      b.onclick = () => go("?s=" + s.id);
      $("subjects").append(b);
    }
    // Show either the subjects list or one subject's questions, based on the address
    const show = () => {
      const id = new URLSearchParams(location.search).get("s");
      const subject = data.find((s) => String(s.id) === id);
      $("subjects").hidden = !!subject;
      document.querySelector("main h1").hidden = !!subject;
      $("questions").replaceChildren();
      latest = null;
      if (subject) showQuestions(subject);
      else say(data.length ? "Choose a subject." : "No subjects yet.");
      scrollTo(0, 0);
    };
    const go = (query) => { history.pushState(null, "", location.pathname + query); show(); };
    document.querySelector('nav a[href="subjects.html"]').onclick = (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      go("");
    };
    addEventListener("popstate", show);
    show();
  }
})();

let latest;
async function showQuestions(subject) {
  latest = subject.id;
  say("Loading questions…");
  const { data, error } = await db.from("questions").select("id,question,answer").eq("subject_id", subject.id).order("id");
  if (latest !== subject.id) return;
  if (error) return say("Couldn't load questions. Choose the subject again.");
  say(data.length ? "" : "No questions in this subject yet.");
  $("questions").replaceChildren(el("h2", subject.name), ...data.map((q) => {
    const d = el("details", "");
    d.append(el("summary", q.question), el("p", q.answer));
    for (const [label, correct] of [["I got it right", true], ["I got it wrong", false]]) {
      const b = el("button", label);
      b.className = "btn alt";
      b.onclick = async () => {
        const { error } = await db.from("attempts").insert({ question_id: q.id, correct });
        say(error ? "Couldn't save your answer. Try again." : "Saved to your progress.");
      };
      d.append(b);
    }
    return d;
  }));
}
