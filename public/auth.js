const show = (id) => { for (const f of document.querySelectorAll(".auth form")) f.hidden = f.id !== id; say(""); };
document.querySelectorAll("[data-show]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); show(a.dataset.show); }));
const here = location.origin + location.pathname;
const params = new URLSearchParams(location.search);
// A used or expired email link comes back with the error in the address
const linkFailed = /[#&?]error(_code)?=/.test(location.hash + location.search);

// The tab where the student started also shows the success screen
const TITLES = { up: "تم إنشاء حسابك بنجاح", password: "تم تغيير كلمة المرور بنجاح" };
// Messages between tabs of the same browser
const channel = "BroadcastChannel" in window ? new BroadcastChannel("lajneh-auth") : null;
let waiting = "", timer;
function finish(kind) {
  waiting = "";
  clearInterval(timer);
  done(TITLES[kind]);
}
if (channel) channel.onmessage = (e) => { if (e.data === waiting) finish(e.data); };

// The email may be opened on another phone, so also check whether the new account can log in yet
function watchSignup(email, password) {
  let tries = 0;
  clearInterval(timer);
  timer = setInterval(async () => {
    if (++tries > 40) return clearInterval(timer); // 10 minutes
    if (document.hidden) return;
    const { error } = await db.auth.signInWithPassword({ email, password });
    if (error) return;
    await db.auth.signOut({ scope: "local" });
    if (waiting === "up") finish("up");
  }, 15000);
}

// Success screen: a check mark, the message, and a way back to a clean login
function done(title) {
  show("");
  const box = Object.assign(document.createElement("div"), { id: "done", dir: "rtl", lang: "ar" });
  const button = Object.assign(el("button", "تسجيل الدخول"), { type: "button", className: "btn", onclick: () => location.replace("login.html") });
  box.append(el("span", "✓"), el("h1", title), el("p", "ارجع سجّل دخولك."), button);
  box.setAttribute("role", "status");
  document.querySelector("main.auth").append(box);
  document.body.classList.add("finished");
}

if (linkFailed) say("This link is invalid or has expired. Request a new one, or try logging in.");
else if (params.has("reset")) show("new");
else if (params.has("confirmed")) {
  show("");
  // Wait for the email link to be processed, then sign out so the student logs in themselves
  db.auth.getSession().then(() => db.auth.signOut()).finally(() => { done(TITLES.up); channel?.postMessage("up"); });
}

// Accepts 07XXXXXXXX, +9627XXXXXXXX, 009627XXXXXXXX and Arabic digits
const cleanPhone = (v) => {
  const p = v.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[\s-]/g, "").replace(/^(\+962|00962)/, "0");
  return /^07[789]\d{7}$/.test(p) ? p : null;
};

function handle(id, action) {
  $(id).onsubmit = async (e) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.target));
    if ("phone" in values) {
      values.phone = cleanPhone(values.phone);
      if (!values.phone) return say("Enter a Jordanian mobile number, like 0791234567.");
    }
    const button = e.target.querySelector("button");
    button.disabled = true;
    say("Please wait…");
    try { await action(values); } catch { say("Something went wrong. Try again."); }
    button.disabled = false;
  };
}

handle("in", async ({ phone, password }) => {
  const { data, error } = await db.functions.invoke("phone-login", { body: { phone, password } });
  if (error) return say("Couldn't log in. Check your number and password, and that you've confirmed your email.");
  const { error: failed } = await db.auth.setSession(data);
  if (failed) return say(failed.message);
  const { data: admin } = await db.rpc("is_admin");
  location.href = admin ? "admin.html" : "dashboard.html";
});

handle("up", async ({ email, password, full_name, year, phone }) => {
  const { error } = await db.auth.signUp({ email, password, options: { emailRedirectTo: here + "?confirmed=1", data: { full_name, year, phone } } });
  if (error) return say(/database/i.test(error.message) ? "This mobile number may already be registered." : error.message);
  say("Check your email to confirm your account, then log in.");
  waiting = "up";
  watchSignup(email, password);
});

handle("forgot", async ({ email }) => {
  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: here + "?reset=1" });
  if (!error) { waiting = "password"; clearInterval(timer); }
  say(error ? error.message : "If this email is registered, a reset link is on its way.");
});

handle("new", async ({ password }) => {
  const { error } = await db.auth.updateUser({ password });
  if (error) return say("Couldn't save the password. Request a new reset link.");
  await db.auth.signOut();
  history.replaceState(null, "", location.pathname);
  done(TITLES.password);
  channel?.postMessage("password");
});
