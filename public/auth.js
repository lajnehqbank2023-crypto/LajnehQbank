const show = (id) => { for (const f of document.querySelectorAll(".auth form")) f.hidden = f.id !== id; say(""); };
document.querySelectorAll("[data-show]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); show(a.dataset.show); }));
const here = location.origin + location.pathname;
if (new URLSearchParams(location.search).has("reset")) show("new");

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
  const { error } = await db.auth.signUp({ email, password, options: { emailRedirectTo: here, data: { full_name, year, phone } } });
  if (error) return say(/database/i.test(error.message) ? "This mobile number may already be registered." : error.message);
  say("Check your email to confirm your account, then log in.");
});

handle("forgot", async ({ email }) => {
  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: here + "?reset=1" });
  say(error ? error.message : "If this email is registered, a reset link is on its way.");
});

handle("new", async ({ password }) => {
  const { error } = await db.auth.updateUser({ password });
  if (error) return say("Couldn't save the password. Request a new reset link.");
  location.href = "dashboard.html";
});
