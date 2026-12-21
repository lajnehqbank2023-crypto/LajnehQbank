const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
const say = (text) => ($("msg").textContent = text);

(async () => {
  const { data: { session } } = await db.auth.getSession();
  if (session) {
    $("auth").textContent = "Log out";
    $("auth").onclick = async (e) => { e.preventDefault(); await db.auth.signOut(); location.href = "index.html"; };
  }
  if ($("login")) $("login").onsubmit = async (e) => {
    e.preventDefault();
    const creds = Object.fromEntries(new FormData(e.target));
    const signUp = e.submitter?.value === "up";
    const { data, error } = signUp ? await db.auth.signUp(creds) : await db.auth.signInWithPassword(creds);
    if (error) return say(error.message);
    if (!data.session) return say("Check your email to confirm your account, then log in.");
    location.href = "subjects.html";
  };
  if ($("subjects")) {
    if (!session) return location.replace("login.html");
    const { data, error } = await db.from("subjects").select("id,name").order("name");
    if (error) return say("Couldn't load subjects. Refresh to try again.");
    say(data.length ? "Choose a subject." : "No subjects yet.");
    for (const s of data) {
      const b = el("button", s.name);
      b.onclick = () => showQuestions(s);
      $("subjects").append(b);
    }
  }
})();

let latest;
async function showQuestions(subject) {
  latest = subject.id;
  const { data, error } = await db.from("questions").select("question,answer").eq("subject_id", subject.id).order("id");
  if (latest !== subject.id) return;
  if (error) return say("Couldn't load questions. Choose the subject again.");
  say(data.length ? "" : "No questions in this subject yet.");
  $("questions").replaceChildren(el("h2", subject.name), ...data.map((q) => {
    const d = el("details", "");
    d.append(el("summary", q.question), el("p", q.answer));
    return d;
  }));
}
