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
    say(data.length ? "Choose a subject." : "No subjects yet.");
    for (const s of data) {
      const b = el("button", s.name);
      b.onclick = () => showQuestions(s);
      $("subjects").append(b);
      if (new URLSearchParams(location.search).get("s") === String(s.id)) showQuestions(s);
    }
  }
})();

let latest;
async function showQuestions(subject) {
  latest = subject.id;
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
