let courses = [], rows = [];
const course = () => Number($("course").value);
const fail = (error) => { if (error) say("Not saved: " + error.message); return !!error; };
const hiddenFromStudents = (q) => q.review !== null || (q.image !== null && !q.image.startsWith("https://"));
const EXAMS = [["", "No exam type"], ["mid", "Mid"], ["final", "Final"], ["mini-osce", "Mini OSCE"], ["lab", "Lab"]];
const examOptions = () => EXAMS.map(([v, t]) => new Option(t, v));
// A numbered picture stays the same question before ("img:30 - ...") and after (".../questions/30.jpg") its upload
const imageNo = (s) => Number(s?.match(/^img:(\d+)\b/)?.[1] ?? s?.match(/\/images\/questions\/(?:\d+\/)?(\d+)\.\w+/)?.[1] ?? s?.match(/\/courses\/\d+\/\d+-(\d+)\.\w+$/)?.[1]) || null;
const key = (q) => JSON.stringify([q.section, q.question, [...q.choices].sort(), imageNo(q.image) ?? q.image]);
// Question pictures are stored in Cloudflare R2, one folder per course
const UPLOAD_URL = "https://upload-images.lajnehqbank2023.workers.dev";
// Shrinks a picture before upload: longest side 1600px, WebP. Keeps the original if that is not smaller
const MAX_SIDE = 1600, QUALITY = 0.85;
async function compressImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file; // GIFs would lose their animation
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
    const ctx = canvas.getContext("2d");
    const encode = (type) => new Promise((done) => canvas.toBlob(done, type, QUALITY));
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let out = await encode("image/webp");
    if (out?.type !== "image/webp") { // Browsers that cannot write WebP get JPEG on a white background
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      out = await encode("image/jpeg");
    }
    img.close();
    return out && out.size < file.size ? out : file;
  } catch { return file; }
}
async function uploadToR2(original, courseId, name) {
  const file = await compressImage(original);
  // The file name must match the new type
  if (file !== original) name = name.replace(/\.\w+$/, "") + (file.type === "image/webp" ? ".webp" : ".jpg");
  const { data } = await db.auth.getSession();
  const res = await fetch(UPLOAD_URL + "/?course=" + courseId + "&name=" + encodeURIComponent(name), {
    method: "POST",
    headers: { Authorization: "Bearer " + data.session?.access_token, "Content-Type": file.type },
    body: file,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.url) throw new Error(out.error ?? "Upload failed (" + res.status + ")");
  return out.url;
}
// Drawings inside explanations: "[img:12 - ...]" waits for its file, "[pic:https://...]" is uploaded
const expPics = (text) => [...(text ?? "").matchAll(/\[pic:(https:\/\/[^\]\s]+)\]/g)].map((m) => m[1]);
const expWaiting = (text) => [...(text ?? "").matchAll(/\[img:(\d+)[^\]\n]*\]/g)].map((m) => Number(m[1]));
const expNumbers = (text) => [...expWaiting(text), ...expPics(text).map(imageNo)];
const picturesOf = (q) => [q.image, ...expPics(q.explanation)];
// Deletes picture files that no question or course uses any more. Returns a warning, or "" when all went well
async function deletePictures(urls) {
  const list = [...new Set(urls.filter((u) => u?.startsWith("https://")))];
  let failed = 0;
  for (let i = 0; i < list.length; i += 50) {
    const part = list.slice(i, i + 50);
    const results = await Promise.all(["questions", "subjects"].map((t) => db.from(t).select("image").in("image", part)));
    // If the check itself fails, keep the files
    if (results.some((r) => r.error)) { failed += part.length; continue; }
    const used = new Set(results.flatMap((r) => r.data.map((x) => x.image)));
    for (const url of part.filter((u) => !used.has(u))) {
      try {
        const inText = await db.from("questions").select("id").like("explanation", "%[pic:" + url + "]%").limit(1);
        if (inText.error) { failed++; continue; }
        if (inText.data.length) continue;
        const stored = url.match(/\/storage\/v1\/object\/public\/images\/([^?#]+)/);
        if (stored) {
          const { data, error } = await db.storage.from("images").remove([decodeURIComponent(stored[1])]);
          if (error || !data?.length) failed++;
        } else if (/\/courses\/\d+\//.test(url)) {
          const { data } = await db.auth.getSession();
          const res = await fetch(UPLOAD_URL + "/?url=" + encodeURIComponent(url), { method: "DELETE", headers: { Authorization: "Bearer " + data.session?.access_token } });
          const out = await res.json().catch(() => ({}));
          if (!res.ok || !out.deleted) failed++;
        } // Links to other websites are not ours to delete
      } catch { failed++; }
    }
  }
  return failed ? " " + failed + " picture file(s) could not be deleted from storage." : "";
}
const view = (name) => {
  for (const b of document.querySelectorAll("[data-view]")) {
    if (b.dataset.view === "list") b.hidden = name === "list";
    $(b.dataset.view).hidden = b.dataset.view !== name;
  }
};

async function loadCourses(select) {
  const { data, error } = await db.from("subjects").select("*").order("name");
  if (error) return say("Couldn't load courses.");
  const keep = select ?? course();
  courses = data;
  $("course").replaceChildren(...data.map((c) => new Option(c.name, c.id)));
  if (data.some((c) => c.id === keep)) $("course").value = keep;
  await loadRows();
}

async function fetchAll(id) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("questions").select("*").eq("subject_id", id).order("id").range(from, from + 999);
    if (error) throw error;
    all.push(...data);
    if (data.length < 1000) return all;
  }
}

async function loadRows() {
  loadReports();
  const id = course();
  try { const data = id ? await fetchAll(id) : []; if (id !== course()) return; rows = data; }
  catch { return say("Couldn't load questions."); }
  const topics = [...new Set(rows.map((q) => q.topic).filter(Boolean))].sort();
  const keep = $("topic").value;
  $("topic").replaceChildren(new Option("All lectures", ""), ...topics.map((t) => new Option(t + " (" + examSummary(t) + ")", t)));
  if (topics.includes(keep)) $("topic").value = keep;
  showExam();
  $("topics").replaceChildren(...topics.map((t) => new Option(t)));
  boxes.clear();
  draw();
}

// Where each lecture's questions are now, e.g. "Mid" or "Mid 12, Final 3"
function examSummary(topic) {
  const list = rows.filter((q) => q.topic === topic);
  const found = EXAMS.map(([v, t]) => [t, list.filter((q) => (q.exam || "") === v).length]).filter(([, n]) => n);
  return found.length === 1 ? found[0][0] : found.map(([t, n]) => t + " " + n).join(", ");
}
// The exam list follows the selected lecture
function showExam() {
  const topic = $("topic").value;
  const values = [...new Set(rows.filter((q) => q.topic === topic).map((q) => q.exam || ""))];
  $("bulkExam").value = !topic ? "" : values.length === 1 ? values[0] : "mixed";
}

const boxes = new Map();
const same = (q) => JSON.stringify([q.question.trim().toLowerCase(), [...q.choices].sort(), q.image]);
let page = 0;
function draw() {
  const text = $("search").value.toLowerCase(), topic = $("topic").value, status = $("status").value;
  const seen = new Map();
  rows.forEach((q) => seen.set(same(q), (seen.get(same(q)) ?? 0) + 1));
  const checks = {
    hidden: ["Hidden from students", hiddenFromStudents],
    noexp: ["No explanation", (q) => !q.explanation?.trim()],
    noexam: ["No exam type", (q) => !q.exam],
    dup: ["Possible duplicates", (q) => seen.get(same(q)) > 1],
  };
  $("health").replaceChildren(...Object.entries(checks).map(([id, [label, test]]) => {
    const b = el("button", label + " (" + rows.filter(test).length + ")");
    b.type = "button"; b.className = status === id ? "btn" : "btn alt";
    b.onclick = () => { $("status").value = status === id ? "" : id; filter(); };
    return b;
  }));
  const found = rows.filter((q) => (!topic || q.topic === topic) && (!status || checks[status][1](q)) && q.question.toLowerCase().includes(text));
  if (status === "dup") found.sort((a, b) => same(a).localeCompare(same(b)));
  shownRows = found;
  const shownIds = new Set(found.map((q) => q.id));
  selected.forEach((id) => { if (!shownIds.has(id)) selected.delete(id); });
  drawSelection();
  const pages = Math.max(1, Math.ceil(found.length / 50));
  page = Math.min(page, pages - 1);
  $("count").textContent = found.length + " questions";
  $("pageNo").textContent = "Page " + (page + 1) + " of " + pages;
  $("prev").disabled = !page; $("next").disabled = page >= pages - 1;
  // One compact line per question, under its lecture's heading
  if (status !== "dup") found.sort((a, b) => (a.topic || "General").localeCompare(b.topic || "General"));
  let heading;
  $("rows").replaceChildren(...found.slice(page * 50, page * 50 + 50).flatMap((q, i) => {
    const out = [], lecture = q.topic || "General";
    if (status !== "dup" && lecture !== heading) {
      heading = lecture;
      out.push(node("h3", "qgroup", lecture + " (" + found.filter((x) => (x.topic || "General") === lecture).length + ")"));
    }
    out.push(questionRow(q, page * 50 + i + 1));
    return out;
  }));
  $("open").href = "subjects.html?s=" + course();
}

const openRows = new Set();
// Multi-select: only questions that match the current course and filters can stay selected
const selected = new Set();
let shownRows = [];
function drawSelection() {
  $("selBar").hidden = !shownRows.length;
  $("selAll").checked = !!shownRows.length && selected.size === shownRows.length;
  $("selAll").indeterminate = selected.size > 0 && selected.size < shownRows.length;
  $("selAllText").textContent = " Select all (" + shownRows.length + ")";
  $("selDelete").textContent = "Delete selected (" + selected.size + ")";
  $("selDelete").disabled = !selected.size;
}
$("selAll").onchange = (e) => {
  selected.clear();
  if (e.target.checked) shownRows.forEach((q) => selected.add(q.id));
  draw();
};
$("selDelete").onclick = async () => {
  const ids = [...selected];
  if (!ids.length || !confirm("Delete " + ids.length + " selected question(s)? This cannot be undone.")) return;
  $("selDelete").disabled = true;
  say("Deleting " + ids.length + " questions…");
  const gone = [];
  let problem = "";
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from("questions").delete().in("id", ids.slice(i, i + 100)).select("image,explanation");
    if (error) { problem = " " + error.message; break; }
    gone.push(...data);
  }
  const warning = await deletePictures(gone.flatMap(picturesOf));
  selected.clear();
  await loadRows();
  say("Deleted " + gone.length + " of " + ids.length + " questions." + problem + warning);
};
document.head.append(el("style", `
.qgroup{margin:20px 0 6px}
.qrow{border:1px solid var(--line);border-radius:10px;margin:6px 0;background:var(--panel)}
.qrow summary{display:grid;grid-template-columns:1.25rem 2.5rem minmax(0,1fr) 6rem 8rem;gap:10px;align-items:center;padding:10px 12px;cursor:pointer}
.qrow summary input{width:18px;height:18px;margin:0;padding:0;cursor:pointer}
.qrow summary span:nth-child(3){overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.qrow[open] summary{border-bottom:1px solid var(--line)}
.qrow .qcard{margin:0;border:0}
@media(max-width:600px){.qrow summary{grid-template-columns:1.25rem 2rem minmax(0,1fr) auto}.qrow summary span:nth-child(4){display:none}}`));
function questionRow(q, number) {
  const row = node("details", "qrow"), line = el("summary", "");
  const exam = EXAMS.find(([v]) => v && v === q.exam)?.[1] ?? "-";
  const tick = Object.assign(el("input", ""), { type: "checkbox", checked: selected.has(q.id) });
  tick.setAttribute("aria-label", "Select question " + number);
  tick.onclick = (e) => e.stopPropagation(); // ticking must not open the question
  tick.onchange = () => { selected[tick.checked ? "add" : "delete"](q.id); drawSelection(); };
  line.append(tick, el("span", number), node("span", "", q.question), el("span", exam), el("span", hiddenFromStudents(q) ? "Hidden" : "Visible"));
  row.append(line);
  const fill = () => {
    if (!boxes.has(q)) boxes.set(q, card(q));
    row.append(boxes.get(q));
  };
  if (openRows.has(q.id)) { row.open = true; fill(); }
  row.ontoggle = () => {
    if (!row.open) return openRows.delete(q.id);
    openRows.add(q.id);
    fill();
  };
  return row;
}
const node = (tag, cls, text = "") => Object.assign(el(tag, text), { className: cls, dir: "auto" });
const letter = (i) => String.fromCharCode(65 + i);
// Open reports from students, shown at the top of the admin page
let reportsBox;
async function loadReports() {
  const { data, error } = await db.from("reports").select("id,note,created_at,questions(*)").eq("done", false).order("id", { ascending: false }).limit(100);
  if (!reportsBox) {
    reportsBox = node("details", "box");
    (document.querySelector("main") ?? document.body).prepend(reportsBox);
  }
  if (error) return reportsBox.replaceChildren(el("summary", "⚠️ Reports couldn't be loaded: " + error.message));
  const items = data.map((r) => {
    const done = node("button", "btn", "✓ Resolved");
    done.type = "button";
    done.onclick = async () => {
      done.disabled = true;
      const { error } = await db.from("reports").update({ done: true }).eq("id", r.id);
      if (fail(error)) return (done.disabled = false);
      loadReports();
    };
    const item = node("div", "");
    item.style.marginTop = "18px";
    item.append(node("p", "", "📝 " + r.note + " (" + new Date(r.created_at).toLocaleDateString("en-GB") + ")"), card(r.questions), done);
    return item;
  });
  reportsBox.replaceChildren(el("summary", "⚠️ Reported questions (" + data.length + ")"), ...items);
}

async function remove(q) {
  if (!confirm("Delete this question?")) return;
  const { data, error } = await db.from("questions").delete().eq("id", q.id).select("image,explanation");
  if (fail(error)) return;
  if (!data.length) return say("Not deleted: no permission, or it was already deleted.");
  const warning = await deletePictures(data.flatMap(picturesOf));
  await loadRows();
  say("Deleted." + warning);
}
function card(q) {
  const box = node("article", "box qcard");
  const show = () => {
    const exam = q.exam && EXAMS.find(([v]) => v === q.exam)?.[1];
    const tags = node("div", "tags");
    tags.append(...[hiddenFromStudents(q) && "Hidden", exam, q.topic || "General", q.years?.length && "Past years: " + q.years.join(", ")].filter(Boolean).map((t) => node("span", "pill", t)));
    const list = node("div", "choices");
    list.append(...q.choices.map((c, i) => {
      const item = node("div", c === q.answer ? "choice right" : "choice");
      item.append(node("b", "", letter(i)), node("span", "", c));
      return item;
    }));
    box.replaceChildren(tags, node("p", "stem", q.question));
    if (q.image?.startsWith("https://")) box.append(Object.assign(node("img", "qpic"), { src: q.image, alt: "Question picture", loading: "lazy" }));
    box.append(q.choices.length ? list : node("p", "choice right", q.answer || "No answer yet"));
    if (q.explanation) {
      const more = node("details", "why");
      more.append(el("summary", "Explanation"), node("p", "", q.explanation.replace(/\[pic:[^\]]*\]/g, "").replaceAll("**", "")),
        ...expPics(q.explanation).map((src) => Object.assign(node("img", "qpic"), { src, alt: "Illustration", loading: "lazy" })));
      box.append(more);
    }
    const bar = node("div", "bar"), edit = node("button", "btn alt", "Edit"), del = node("button", "btn alt danger", "Delete");
    edit.onclick = () => {
      const cancel = node("button", "btn alt", "Cancel");
      cancel.onclick = show;
      box.replaceChildren(editor(q), cancel);
    };
    del.onclick = () => remove(q);
    bar.append(edit, del);
    box.append(bar);
  };
  show();
  return box;
}

// One form for both adding and editing
function editor(q) {
  const form = document.createElement("form");
  const field = (label, tag, value) => {
    const input = document.createElement(tag);
    input.value = value;
    const wrap = el("label", label); wrap.append(input); form.append(wrap);
    return input;
  };
  const topic = field("Lecture (pick or type). For a sub-title: Main > Sub", "input", q?.topic ?? $("topic").value);
  topic.setAttribute("list", "topics"); topic.required = true;
  const exam = field("Exam", "select", "");
  exam.append(...examOptions());
  exam.value = q?.exam ?? "";
  const stem = field("Question", "textarea", q?.question ?? ""); stem.required = true;
  const group = node("fieldset", ""), grid = node("div", "choices"), radio = crypto.randomUUID();
  const addChoice = (text = "", right = false) => {
    const row = node("div", "choice edit"), mark = el("input", ""), letterBox = el("label", ""), input = el("input", "");
    Object.assign(mark, { type: "radio", name: radio, checked: right });
    Object.assign(input, { value: text, dir: "auto", placeholder: "Choice " + letter(grid.children.length) });
    input.setAttribute("aria-label", input.placeholder);
    letterBox.title = "Mark as the correct answer";
    letterBox.append(mark, el("b", letter(grid.children.length)));
    row.append(letterBox, input);
    grid.append(row);
  };
  (q?.choices.length ? q.choices : ["", "", "", ""]).forEach((c) => addChoice(c, !!q && c === q.answer));
  const more = node("button", "btn alt", "+ Add choice");
  more.type = "button"; more.onclick = () => addChoice();
  group.append(el("legend", "Choices: click a letter to mark the correct answer"), grid, more);
  form.append(group);
  const written = field("Written answer (no choices). For several parts: a line starting with ? is the sub-question, its answer goes under it", "textarea", q && !q.choices.length ? q.answer : "");
  const explanation = field("Explanation", "textarea", q?.explanation ?? "");
  const years = field("Years, e.g. 2023, 2024", "input", (q?.years ?? []).join(", "));
  const image = field("Picture link", "input", q?.image ?? "");
  const file = field("Or upload a picture", "input", ""); file.type = "file"; file.accept = "image/*";
  if (q?.image) {
    const drop = el("button", "Delete picture"); drop.type = "button"; drop.className = "btn alt danger";
    drop.onclick = () => { image.value = ""; file.value = ""; say("Press Save to delete the picture."); };
    form.append(drop);
  }
  const review = field("Review note (clear it to publish)", "input", q?.review ?? "");
  const save = el("button", "Save"); save.className = "btn"; form.append(save);
  if (q) {
    const del = el("button", "Delete"); del.type = "button"; del.className = "btn alt"; form.append(" ", del);
    del.onclick = () => remove(q);
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!course()) return say("Add a course first.");
    const filled = [...grid.children].map((r) => ({ text: r.querySelector("input:not([type=radio])").value.trim(), right: r.querySelector("[type=radio]").checked })).filter((c) => c.text);
    const list = filled.map((c) => c.text);
    const answer = list.length ? (filled.find((c) => c.right)?.text ?? "") : written.value.trim();
    const note = review.value.trim() || null;
    if (new Set(list).size !== list.length) return say("Two choices have the same text.");
    if (!answer && !note) return say("Mark the correct answer, or write a review note to keep it hidden.");
    save.disabled = true;
    let link = image.value.trim() || null;
    if (file.files[0]) {
      const name = "manual-" + crypto.randomUUID() + "." + file.files[0].name.split(".").pop().toLowerCase();
      try { link = await uploadToR2(file.files[0], q?.subject_id ?? course(), name); }
      catch (error) { fail(error); return (save.disabled = false); }
    }
    const row = { subject_id: q?.subject_id ?? course(), topic: topic.value.trim(), exam: exam.value, question: stem.value.trim(), choices: list, answer,
      explanation: explanation.value.trim(), years: (years.value.match(/\d{4}/g) ?? []).map(Number), image: link, review: note };
    const { error } = q ? await db.from("questions").update(row).eq("id", q.id) : await db.from("questions").insert(row);
    save.disabled = false;
    if (fail(error)) return;
    // The old file goes only after the new value is saved
    const kept = [link, ...expPics(row.explanation)];
    const warning = q ? await deletePictures(picturesOf(q).filter((u) => !kept.includes(u))) : "";
    say("Saved." + warning);
    await loadRows();
    if (!q) newForm(row.topic);
  };
  return form;
}
function newForm(topic) {
  const box = el("div", ""); box.className = "box";
  box.append(editor());
  if (topic) box.querySelector("input").value = topic;
  $("add").replaceChildren(box);
}

async function importFile(file) {
  const data = JSON.parse(await file.text());
  if (data.format !== "lajneh-questions/v1" || !data.course?.name || !Array.isArray(data.questions)) throw new Error("not a lajneh-questions/v1 file");
  const list = data.questions.map((q, i) => {
    const bad = !q.stem || !Array.isArray(q.choices) || (q.answer && q.choices.length && !q.choices.includes(q.answer)) || (!q.answer && !q.review);
    if (bad) throw new Error("question " + (i + 1) + " is incomplete or its answer matches no choice");
    return { exam: $("importExam").value || q.exam || "", section: data.section ?? "theory", topic: q.topic ?? "", question: q.stem, choices: q.choices, answer: q.answer ?? "",
      explanation: q.explanation ?? "", years: q.years ?? [], repeated: q.repeated ?? null, ref: q.ref ?? null,
      generated: q.generated ?? null, image: q.image ?? null, review: q.review ?? null };
  });
  let target = courses.find((c) => c.name.toLowerCase() === data.course.name.toLowerCase());
  const created = !target;
  const have = new Set((target ? await fetchAll(target.id) : []).map(key));
  const fresh = list.filter((q) => !have.has(key(q)));
  // Refuse picture numbers that another question or stored file already uses
  const used = await usedNumbers(target?.id);
  const clash = [...new Set(fresh.flatMap((q) => [imageNo(q.image), ...expNumbers(q.explanation)]).filter((n) => used.has(n)))];
  if (clash.length) throw new Error("picture numbers already used in this course: " + clash.join(", ") + ". The next free number is " + (Math.max(...used) + 1));
  if (!target) {
    const res = await db.from("subjects").insert({ name: data.course.name, level: data.course.level }).select("id,name").single();
    if (res.error) throw res.error;
    courses.push((target = res.data));
  }
  if (fresh.length) { const { error } = await db.from("questions").insert(fresh.map((q) => ({ ...q, subject_id: target.id }))); if (error) {
    if (created) { await db.from("subjects").delete().eq("id", target.id); courses = courses.filter((c) => c !== target); }
    throw error;
  } }
  return { id: target.id, text: `${file.name}: ${fresh.length} added, ${list.length - fresh.length} skipped, ${fresh.filter(hiddenFromStudents).length} hidden` };
}

async function commitImport(sources) {
  const report = [], failed = [];
  let last;
  $("files").disabled = $("importText").disabled = true;
  $("report").textContent = "Importing…";
  for (const source of sources) {
    try { const r = await importFile(source); last = r.id; report.push(r.text); }
    catch (error) { failed.push(source.name); report.push(source.name + " not imported: " + error.message); }
  }
  $("files").disabled = $("importText").disabled = false;
  if (last) { $("importExam").value = ""; await loadCourses(last); }
  $("report").textContent = report.join(" · ");
  say(report.join(" · "));
  return failed;
}

// ---------- Preview before import: nothing is saved until "Approve" ----------
let drafts = [], pictureFiles = [];
addEventListener("beforeunload", (e) => { if (drafts.length) e.preventDefault(); });

async function runImport(sources) {
  if (drafts.length && !confirm("Replace the current preview? Your edits will be lost.")) return false;
  const next = [], errors = [];
  for (const source of sources) {
    try {
      const data = JSON.parse(await source.text());
      if (data.format !== "lajneh-questions/v1" || !data.course?.name || !Array.isArray(data.questions) || data.questions.some((q) => !q || !Array.isArray(q.choices))) throw new Error("not a lajneh-questions/v1 file");
      next.push({ name: source.name, data });
    } catch (error) { errors.push(source.name + ": " + error.message); }
  }
  if (next.length) { drafts = next; pictureFiles = []; previewFilter = ""; drawPreview(); }
  $("report").textContent = errors.join(" · ");
  return !errors.length;
}

const needsCheck = (q) => !!q.review?.trim() || !q.answer;
const statusOf = (q) => q.skip ? "Excluded" : needsCheck(q) ? "Needs a check" : imageNo(q.image) ? "Picture " + imageNo(q.image) : q.image && !q.image.startsWith("https://") ? "Needs a picture" : "Ready";
let previewFilter = "";
document.head.append(el("style", `
.pv-sum{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:8px 0}
.pv-list{max-height:60vh;overflow:auto;border-block:1px solid var(--line);margin:12px 0}
.pv-row{display:grid;grid-template-columns:3rem minmax(0,3fr) 3rem 3rem minmax(0,2fr) 8rem auto;gap:12px;align-items:center;padding:10px 4px;border-bottom:1px solid var(--line)}
.pv-row .stem{margin:0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.pv-dialog{box-sizing:border-box;width:min(720px,94vw);max-height:90vh;overflow:auto;padding:20px;background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:12px}
.pv-dialog h3{margin:0 0 16px}
.pv-dialog label{display:flex;flex-direction:column;align-items:stretch;gap:6px;margin:0 0 16px;font-weight:500}
.pv-dialog textarea,.pv-dialog input:not([type=radio]):not([type=checkbox]){box-sizing:border-box;width:100%;max-width:100%;margin:0;font-weight:400}
.pv-dialog textarea{resize:vertical}
.pv-dialog .qpic{display:block;max-width:100%;max-height:320px;margin:0 auto 16px}
.pv-dialog .pv-note{margin:0 0 12px;font-size:.85em;opacity:.7;overflow-wrap:anywhere}
.pv-dialog .choice.edit{display:flex;gap:10px;align-items:center;margin:0 0 10px}
.pv-dialog .choice.edit label{flex-direction:row;align-items:center;margin:0}
.pv-dialog .choice.edit>input{flex:1;min-width:0}
.pv-dialog label.pv-skip{flex-direction:row;align-items:center}
@media(max-width:700px){.pv-row{grid-template-columns:2.5rem minmax(0,1fr) auto}.pv-row .extra{display:none}}`));

function editDraft(q, number) {
  const dialog = node("dialog", "pv-dialog");
  const field = (label, prop, tag = "textarea", rows = 3) => {
    const input = Object.assign(el(tag, ""), { value: q[prop] ?? "", dir: "auto" });
    if (tag === "textarea") input.rows = rows;
    input.oninput = () => (q[prop] = input.value);
    const wrap = el("label", label);
    wrap.append(input);
    return wrap;
  };
  dialog.append(node("h3", "", "Question " + number), field("Question", "stem"));
  if (q.image) {
    dialog.append(node("p", "pv-note", q.image));
    const file = pictureFiles.find((f) => parseInt(f.name, 10) === imageNo(q.image));
    const src = q.image.startsWith("https://") ? q.image : file && URL.createObjectURL(file);
    if (src) dialog.append(Object.assign(node("img", "qpic"), { src, alt: "Question picture" }));
  }
  const radio = "preview-" + crypto.randomUUID();
  let right = q.choices.indexOf(q.answer);
  q.choices.forEach((c, j) => {
    const row = node("div", "choice edit"), pick = el("label", ""), mark = el("input", ""), text = el("input", "");
    Object.assign(mark, { type: "radio", name: radio, checked: j === right });
    Object.assign(text, { value: c, dir: "auto" });
    text.setAttribute("aria-label", "Choice " + letter(j));
    mark.onchange = () => { right = j; q.answer = q.choices[j]; };
    text.oninput = () => { q.choices[j] = text.value; if (right === j) q.answer = text.value; };
    pick.append(mark, el("b", letter(j)));
    row.append(pick, text);
    dialog.append(row);
  });
  if (!q.choices.length) dialog.append(field("Written answer", "answer", "textarea", 8));
  if (q.generated?.length) dialog.append(node("p", "", "Choices written by AI: " + q.generated.join(", ")));
  const skip = el("input", ""), skipLabel = node("label", "pv-skip", " Exclude this question");
  Object.assign(skip, { type: "checkbox", checked: !!q.skip });
  skip.onchange = () => (q.skip = skip.checked);
  skipLabel.prepend(skip);
  const done = node("button", "btn", "Done");
  done.type = "button";
  done.onclick = () => dialog.close();
  dialog.append(field("Explanation (edit it if you change the answer)", "explanation", "textarea", 12), field("Lecture", "topic", "input"),
    field("Review note (clear it to publish)", "review", "input"), skipLabel, done);
  dialog.onclose = () => {
    const top = document.querySelector(".pv-list")?.scrollTop ?? 0;
    dialog.remove();
    drawPreview();
    const list = document.querySelector(".pv-list");
    if (list) list.scrollTop = top;
  };
  document.body.append(dialog);
  dialog.showModal();
}

function drawPreview() {
  const box = $("preview");
  box.replaceChildren();
  // One picture picker at a time: the later-upload box is hidden while a preview is open
  $("laterPictures").hidden = !!drafts.length;
  if (!drafts.length) return;
  const all = drafts.flatMap((d) => d.data.questions);
  const kept = all.filter((q) => !q.skip);
  const card = node("div", "box");
  card.append(el("h2", "Check and import"));
  for (const [id, label, count, note] of [
    ["ready", "Ready", kept.filter((q) => !needsCheck(q)).length, "Published on import. Ones with a picture wait for it."],
    ["check", "Need a check", kept.filter(needsCheck).length, "Saved hidden, with the reason in the review note."]]) {
    const line = node("div", "pv-sum"), b = node("button", previewFilter === id ? "btn" : "btn alt", count + "  " + label);
    b.type = "button";
    b.setAttribute("aria-pressed", previewFilter === id);
    b.onclick = () => { previewFilter = previewFilter === id ? "" : id; drawPreview(); };
    line.append(b, el("small", note));
    card.append(line);
  }
  const picker = Object.assign(el("input", ""), { type: "file", accept: "image/*", multiple: true });
  const pickLabel = el("label", "Numbered pictures (" + pictureFiles.length + " chosen)");
  pickLabel.append(picker);
  picker.onchange = () => { pictureFiles = [...picker.files]; drawPreview(); };
  card.append(pickLabel);
  const list = node("div", "pv-list");
  for (const { name, data } of drafts) {
    if (drafts.length > 1) list.append(el("h3", name));
    data.questions.forEach((q, i) => {
      if (previewFilter && (q.skip || needsCheck(q) !== (previewFilter === "check"))) return;
      const row = node("div", "pv-row"), open = node("button", "btn alt", "Preview");
      open.type = "button";
      open.onclick = () => editDraft(q, i + 1);
      row.append(el("span", i + 1), node("p", "stem", q.stem), node("span", "extra", q.choices.length),
        node("b", "extra", q.choices.includes(q.answer) ? letter(q.choices.indexOf(q.answer)) : "-"),
        node("span", "extra", q.topic || "General"), node("span", "extra", statusOf(q)), open);
      list.append(row);
    });
  }
  const names = [...new Set(drafts.map((d) => d.data.course.name))].join(", ");
  const approve = node("button", "btn", "Import " + kept.length + " questions into " + names), cancel = node("button", "btn alt", "Cancel");
  approve.type = cancel.type = "button";
  approve.disabled = !kept.length;
  cancel.onclick = () => { if (confirm("Discard this preview?")) { drafts = []; drawPreview(); } };
  approve.onclick = async () => {
    for (const { name, data } of drafts) {
      const i = data.questions.findIndex((q) => !q.skip && (!String(q.stem ?? "").trim() || q.choices.some((c) => !String(c).trim()) || new Set(q.choices).size !== q.choices.length || (!q.answer && !q.review?.trim())));
      if (i >= 0) return ($("report").textContent = name + ", question " + (i + 1) + ": needs a question, distinct non-empty choices, and an answer or a review note.");
    }
    approve.disabled = cancel.disabled = true;
    const imported = new Set(drafts.map((d) => d.data.course.name.toLowerCase()));
    const failed = await commitImport(drafts.map(({ name, data }) => ({ name, text: async () => JSON.stringify({ ...data,
      questions: data.questions.filter((q) => !q.skip).map((q) => ({ ...q, review: q.review?.trim() || null })) }) })));
    drafts = drafts.filter((d) => failed.includes(d.name));
    const files = pictureFiles;
    drawPreview();
    if (!files.length) return;
    // Numbers repeat between courses, so pictures go only to a single known course
    const target = imported.size === 1 && courses.find((c) => c.name.toLowerCase() === [...imported][0]);
    if (target) await uploadPictures(files, target.id);
    else say("Pictures not uploaded. Choose each course and upload its pictures.");
  };
  card.append(list, approve, " ", cancel);
  box.append(card);
}
$("files").onchange = async (e) => { await runImport([...e.target.files]); e.target.value = ""; };
$("importText").onclick = async () => {
  // Accept text copied with ```json fences around it
  const text = $("jsonText").value.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  if (!text) return ($("report").textContent = "Paste the JSON text first.");
  if (await runImport([{ name: "Pasted text", text: async () => text }])) $("jsonText").value = "";
};
document.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => { if (b.dataset.view === "add") newForm($("topic").value); view(b.dataset.view); }));
const filter = () => { page = 0; draw(); };
$("search").oninput = $("topic").onchange = $("status").onchange = filter;
$("prev").onclick = () => { page--; draw(); };
$("next").onclick = () => { page++; draw(); $("rows").scrollIntoView(); };

function download(name, text, type) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// Same format that "Import JSON" reads, one file per section
$("export").onclick = async () => {
  const c = courses.find((x) => x.id === course());
  if (!c) return say("Choose a course first.");
  let all;
  try { all = await fetchAll(c.id); } catch { return say("Couldn't load questions."); }
  if (!all.length) return say("This course has no questions yet.");
  for (const section of new Set(all.map((q) => q.section || "theory"))) {
    const questions = all.filter((q) => (q.section || "theory") === section).map((q) => ({
      stem: q.question, choices: q.choices, answer: q.answer, topic: q.topic, exam: q.exam, explanation: q.explanation,
      years: q.years, repeated: q.repeated, ref: q.ref, generated: q.generated, image: q.image, review: q.review }));
    download(`${c.name}-${section}.json`, JSON.stringify({ format: "lajneh-questions/v1", course: { name: c.name, level: c.level }, section, questions }, null, 2), "application/json");
  }
  say("Exported " + all.length + " questions.");
};
$("course").onchange = () => { $("courseForm").hidden = true; $("topic").value = ""; view("list"); loadRows(); };
let editing = null;
function courseForm(c) {
  const form = $("courseForm"), same = !form.hidden && editing === (c?.id ?? null);
  editing = c?.id ?? null;
  form.reset();
  form.elements.name.value = c?.name ?? "";
  form.elements.level.value = c?.level ?? "";
  form.hidden = same;
}
$("newCourse").onclick = () => courseForm();
$("editCourse").onclick = () => { const c = courses.find((x) => x.id === course()); if (c) courseForm(c); };
$("courseForm").onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target, button = form.querySelector("button");
  const row = { name: form.elements.name.value.trim(), level: form.elements.level.value || null };
  const file = form.elements.picture.files[0];
  button.disabled = true;
  if (file) {
    const path = crypto.randomUUID() + "." + file.name.split(".").pop();
    const { error } = await db.storage.from("images").upload(path, file);
    if (fail(error)) return (button.disabled = false);
    row.image = db.storage.from("images").getPublicUrl(path).data.publicUrl;
  }
  const old = courses.find((c) => c.id === editing)?.image;
  const query = editing ? db.from("subjects").update(row).eq("id", editing) : db.from("subjects").insert(row);
  const { data, error } = await query.select("id").single();
  button.disabled = false;
  if (fail(error)) return;
  const warning = row.image && old ? await deletePictures([old]) : "";
  form.hidden = true; say("Course saved." + warning); loadCourses(data.id);
};
let students = [], shown = [];
const accuracy = (p) => (Number(p.answered) ? p.correct / p.answered : -1);
function drawStudents() {
  const text = $("who").value.toLowerCase();
  const found = students.filter((p) => [p.full_name, p.phone, p.email].join(" ").toLowerCase().includes(text));
  const time = (d) => Date.parse(d) || 0;
  const orders = {
    active: (a, b) => time(b.last_active) - time(a.last_active),
    answers: (a, b) => b.answered - a.answered,
    accuracy: (a, b) => accuracy(b) - accuracy(a),
    joined: (a, b) => time(b.joined) - time(a.joined),
  };
  shown = found.sort(orders[$("order").value]);
  const date = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { timeZone: "Asia/Amman" }) : "never");
  $("total").textContent = found.length + " students";
  $("people").replaceChildren(...found.map((p) => {
    const box = el("details", ""); box.className = "box person";
    box.append(el("summary", (p.full_name || p.email || "No name") + (p.year ? " · Year " + p.year : "")),
      el("div", "Phone: " + (p.phone ?? "-")), el("div", "Email: " + (p.email ?? "-")),
      el("div", "Joined: " + date(p.joined)), el("div", "Last answer: " + date(p.last_active)),
      el("div", "Answers: " + p.answered + " (" + p.correct + " correct)"));
    if (p.email) {
      const pick = el("select", "");
      pick.append(new Option("Not set", ""), ...YEARS.map((y) => new Option("Year " + y, y)));
      pick.value = p.year ?? "";
      pick.onchange = async () => {
        if (!pick.value) return (pick.value = p.year ?? "");
        pick.disabled = true;
        const { error } = await db.rpc("admin_set_year", { p_email: p.email, p_year: Number(pick.value) });
        pick.disabled = false;
        if (fail(error)) return (pick.value = p.year ?? "");
        p.year = Number(pick.value);
        box.firstChild.textContent = (p.full_name || p.email) + " · Year " + p.year;
        say("Year saved.");
      };
      const label = el("label", "Study year");
      label.append(pick);
      box.append(label);
    }
    return box;
  }));
}
$("who").oninput = $("order").onchange = drawStudents;
$("csv").onclick = () => {
  if (!shown.length) return say("No students to export.");
  // A leading quote stops spreadsheets from running a value as a formula
  const cell = (v) => '"' + String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""') + '"';
  const fields = ["full_name", "email", "phone", "year", "joined", "last_active", "answered", "correct"];
  download("students.csv", "\ufeff" + [fields, ...shown.map((p) => fields.map((f) => p[f]))].map((r) => r.map(cell).join(",")).join("\r\n"), "text/csv");
};
async function analytics() {
  const people = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.rpc("admin_students").range(from, from + 999);
    if (error) return say("Couldn't load analytics: " + error.message);
    people.push(...data);
    if (data.length < 1000) break;
  }
  students = people;
  drawStudents();
  const counts = await Promise.all(courses.map((c) => db.from("questions").select("id", { count: "exact", head: true }).eq("subject_id", c.id)));
  const sum = (field) => people.reduce((n, p) => n + Number(p[field]), 0);
  const answered = sum("answered"), week = Date.now() - 7 * 864e5;
  $("stats").replaceChildren(...[
    ["Students", people.length],
    ["Active in 7 days", people.filter((p) => Date.parse(p.last_active) > week).length],
    ["Answers", answered],
    ["Correct", answered ? Math.round((100 * sum("correct")) / answered) + "%" : "-"],
    ["Courses", courses.length],
    ["Questions", counts.reduce((n, r) => n + (r.count ?? 0), 0)],
  ].map(([label, value]) => {
    const box = el("div", label); box.className = "box"; box.prepend(el("b", value));
    return box;
  }));
  const best = people.filter((p) => p.answered > 0).sort((a, b) => b.answered - a.answered).slice(0, 5);
  $("top").replaceChildren(...(best.length ? best.map((p, i) => {
    const line = el("div", ""); line.className = "line";
    line.append(el("span", i + 1 + ". " + (p.full_name || p.email || "No name")), el("b", p.answered));
    return line;
  }) : [el("p", "No answers yet.")]));
  $("perCourse").replaceChildren(...courses.map((c, i) => {
    const line = el("div", ""); line.className = "line";
    const bar = Object.assign(el("progress", ""), { max: Math.max(1, ...counts.map((r) => r.count ?? 0)), value: counts[i].count ?? 0 });
    line.append(el("span", c.name), el("b", counts[i].count ?? "-"), bar);
    return line;
  }));
}
// Courses by year: pick a year, then add or remove its courses
let year = 1;
const inYear = (c, y) => !!c.study_years?.includes(y);
function drawYears() {
  $("yearTabs").replaceChildren(...YEARS.map((y) => {
    const b = el("button", "Year " + y);
    b.type = "button";
    b.append(el("small", courses.filter((c) => inYear(c, y)).length));
    b.setAttribute("aria-pressed", y === year);
    b.onclick = () => { year = y; $("yearStatus").textContent = ""; drawYears(); };
    return b;
  }));
  const text = $("yearSearch").value.trim().toLowerCase();
  const found = courses.filter((c) => c.name.toLowerCase().includes(text));
  $("inTitle").textContent = "Courses in year " + year;
  for (const [id, added] of [["inYear", true], ["outYear", false]]) {
    const list = found.filter((c) => inYear(c, year) === added).map((c) => {
      const row = el("div", ""), button = el("button", added ? "Remove" : "Add");
      row.className = "row";
      button.type = "button"; button.className = added ? "btn alt" : "btn";
      button.setAttribute("aria-label", button.textContent + " " + c.name);
      button.onclick = () => setYear(c, !added, button);
      row.append(el("span", c.name), button);
      return row;
    });
    $(id).replaceChildren(...(list.length ? list : [el("p", text ? "No courses match." : added ? "No courses yet. Add them from the list below." : "Every course is in this year.")]));
  }
}
async function setYear(c, add, button) {
  const y = year;
  document.querySelectorAll("#years .row button").forEach((b) => (b.disabled = true));
  const next = YEARS.filter((n) => (n === y ? add : inYear(c, n)));
  const { data, error } = await db.from("subjects").update({ study_years: next }).eq("id", c.id).select("id");
  if (!error && data?.length) c.study_years = next;
  $("yearStatus").textContent = error || !data?.length ? "Couldn't save " + c.name + ". " + (error?.message ?? "No permission to change it.") : (add ? "Added " : "Removed ") + c.name;
  drawYears();
}
$("yearSearch").oninput = drawYears;
const section = (name) => {
  for (const b of document.querySelectorAll("[data-main]")) {
    b.className = b.dataset.main === name ? "btn" : "btn alt";
    $(b.dataset.main).hidden = b.dataset.main !== name;
  }
  if (name === "analytics") analytics();
  if (name === "years") drawYears();
};
document.querySelectorAll("[data-main]").forEach((b) => (b.onclick = () => section(b.dataset.main)));
$("delCourse").onclick = async () => {
  const c = courses.find((x) => x.id === course());
  if (!c || !confirm(`Delete "${c.name}", all its questions and the students' answers to them?`)) return;
  // Collect the picture links before the rows are gone
  let pictures;
  try { pictures = [c.image, ...(await fetchAll(c.id)).flatMap(picturesOf)]; }
  catch { return say("Couldn't load questions, so nothing was deleted."); }
  const { data, error } = await db.from("subjects").delete().eq("id", c.id).select("id");
  if (fail(error)) return;
  if (!data.length) return say("Not deleted: no permission.");
  say("Deleting pictures…");
  const warning = await deletePictures(pictures);
  await loadCourses();
  say("Course deleted." + warning);
};
$("importExam").append(...examOptions());
$("bulkExam").append(...examOptions(), Object.assign(new Option("Mixed (choose one)", "mixed"), { disabled: true }));
$("topic").addEventListener("change", showExam);
$("doExam").onclick = async () => {
  const topic = $("topic").value;
  if (!topic) return say("Choose a lecture first.");
  if ($("bulkExam").value === "mixed") return say("This lecture is mixed. Choose the exam to move it to.");
  const label = $("bulkExam").selectedOptions[0].text;
  if (!confirm(`Set "${label}" for every question in "${topic}"?`)) return;
  const { error } = await db.from("questions").update({ exam: $("bulkExam").value }).eq("subject_id", course()).eq("topic", topic);
  if (!fail(error)) { say("Exam set for " + topic + "."); loadRows(); }
};
$("doRename").onclick = async () => {
  const from = $("topic").value, to = $("rename").value.trim();
  if (!from || !to) return say("Choose a lecture and type its new name.");
  if (to !== from && rows.some((q) => q.topic === to) && !confirm(`"${to}" already exists. Merge the two lectures?`)) return;
  const { error } = await db.from("questions").update({ topic: to }).eq("subject_id", course()).eq("topic", from);
  if (!fail(error)) { $("rename").value = ""; say("Renamed."); loadRows(); }
};

(async () => {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return location.replace("login.html");
  const { data, error } = await db.rpc("is_admin");
  if (error || !data) return say("This account doesn't have admin access.");
  say(""); $("panel").hidden = false;
  await loadCourses();
  section("content");
})();

// Close the "More" menu after a choice or a click elsewhere
document.addEventListener("click", (e) => { if (!e.target.closest("#menu summary")) $("menu").open = false; });

$("promote").onclick = async () => {
  if (!confirm("Move every student in years 1 to 5 up one year?")) return;
  $("promote").disabled = true;
  const { data, error } = await db.rpc("admin_promote_students");
  $("promote").disabled = false;
  if (fail(error)) return;
  await analytics();
  say(data + " students moved up one year.");
};
$("undo").onclick = async () => {
  if (!confirm("Undo the last move and return those students to their previous year?")) return;
  $("undo").disabled = true;
  const { data, error } = await db.rpc("admin_undo_promote");
  $("undo").disabled = false;
  if (fail(error)) return;
  await analytics();
  say(data ? data + " students returned to their previous year." : "There is no recent move to undo.");
};

// ---------- Numbered question pictures ----------
async function imageRows(pattern, courseId) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("questions").select("id,image").eq("subject_id", courseId).like("image", pattern).order("id").range(from, from + 999);
    if (error) throw error;
    all.push(...data);
    if (data.length < 1000) return all;
  }
}
async function usedNumbers(courseId) {
  if (!courseId) return new Set();
  const used = new Set((await imageRows("%", courseId)).map((q) => imageNo(q.image)));
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from("images").list("questions/" + courseId, { limit: 1000, offset });
    if (error) throw error;
    data.forEach((f) => used.add(parseInt(f.name, 10)));
    if (data.length < 1000) break;
  }
  (await fetchAll(courseId)).forEach((q) => expNumbers(q.explanation).forEach((n) => used.add(n)));
  return new Set([...used].filter((n) => n > 0));
}

$("copyPrompt").onclick = async () => {
  try {
    const c = courses.find((x) => x.id === course());
    if (!c) throw new Error("choose the course first (More, then New course if it is new)");
    // Years 1 to 3 share one prompt. Other courses get theirs when it is added here
    const pediatric = /p(a)?ediatric/i.test(c.name);
    if (!pediatric && !["year-1", "year-2", "year-3"].includes(c.level)) throw new Error(c.level ? "no prompt for " + c.level + " courses yet" : "set the course level first (More, then Edit course)");
    const res = await fetch(pediatric ? "prompt-pediatrics.txt" : "prompt.txt", { cache: "no-store" });
    if (!res.ok) throw new Error("the prompt file is missing from the site");
    // Pictures added by hand have no number, so the count of the course's pictures counts too
    const pictures = new Set((await imageRows("%", c.id)).map((q) => q.image)).size;
    // Pediatrics numbers continue after the question count: 10 questions, so pictures start at 11
    const next = Math.max(pictures, pediatric ? (await fetchAll(c.id)).length : 0, ...(await usedNumbers(c.id))) + 1;
    const text = "IMPORTANT: start numbering the new pictures from " + next + " (details at the end).\n\n" + (await res.text()) + `

EXPLANATION STYLE (adds to the explanation rules above and replaces any fixed box routine)
- Do not give every question the same shape. Apart from the required boxes below, use only the boxes that help this question. Keep 📚 Sources last.
- REQUIRED in every question: 🎯 Idea of the question (explain what the question is testing and how to think about it).
- REQUIRED in every multiple-choice question: ❌ Why the other choices are wrong, one line for every other choice. Written questions have no ❌ box.
- Three extra one-line callouts may go anywhere inside the explanation. Each is one whole line:
  "📝 ..." a short note
  "🚨 ..." an important alert or exam trap
  "📌 ..." one key sentence shown in large text
- Use them only when they add something: at most 2 callouts per question and at most one 📌. Many questions need none.
- Use ⚠️ only for a real confusion, not in every question.

PICTURE NUMBERING (this replaces every earlier instruction about the "image" format)
- This conversion is for the course "${c.name}"${c.level ? " (level " + c.level + ")" : ""}. Use exactly that as the course name.
- Number the pictures in order, starting from ${next}. Numbers go on across batches and files of this conversion.
- "image" is "img:<number> - p<page>: <what the picture shows>", e.g. "img:${next} - p6: culture plate with black colonies".
- Questions that share one picture use the same number. Theory and lab files never share a number.
- A question has one picture only: combine several into one.
- If you can run code, extract each picture from the PDF, crop out anything that shows the answer, save it as <number>.jpg and give me all of them in one zip. Otherwise list each number with its page.
- A correct answer's note that relies on the source key starts "Correct. Per the source key."
`;
    $("promptText").value = text;
    $("promptText").hidden = false;
    try { await navigator.clipboard.writeText(text); say("Prompt for " + c.name + " copied. Pictures start from " + next + "."); }
    catch { $("promptText").select(); say("Select and copy the prompt below."); }
  } catch (error) { say("Couldn't prepare the prompt: " + error.message); }
};

async function uploadPictures(files, courseId = course()) {
  if (!courseId) return say("Choose a course first.");
  const input = $("pictures"), done = [], problems = [];
  input.disabled = true;
  $("laterPictures").open = true;
  $("pictureReport").textContent = "Uploading…";
  try {
    const all = await fetchAll(courseId);
    const waiting = all.filter((q) => q.image?.startsWith("img:"));
    for (const file of files) {
      const found = file.name.match(/^(\d+)\.(jpe?g|png|webp|gif)$/i);
      if (!found) { problems.push(file.name + ": name it like 30.jpg"); continue; }
      const n = Number(found[1]);
      const ids = waiting.filter((q) => imageNo(q.image) === n).map((q) => q.id);
      const inText = all.filter((q) => expWaiting(q.explanation).includes(n));
      if (!ids.length && !inText.length) { problems.push(file.name + ": no question is waiting for it"); continue; }
      let link;
      try { link = await uploadToR2(file, courseId, n + "." + found[2].toLowerCase()); }
      catch (error) { problems.push(file.name + ": " + error.message); continue; }
      const updates = ids.length ? [db.from("questions").update({ image: link }).in("id", ids).select("id")] : [];
      for (const q of inText) {
        q.explanation = q.explanation.replace(new RegExp("\\[img:" + n + "(?!\\d)[^\\]\\n]*\\]", "g"), () => "[pic:" + link + "]");
        updates.push(db.from("questions").update({ explanation: q.explanation }).eq("id", q.id).select("id"));
      }
      const results = await Promise.all(updates);
      const bad = results.find((r) => r.error || !r.data?.length);
      if (bad) { problems.push(file.name + ": uploaded but not linked. " + (bad.error?.message ?? "No permission.")); continue; }
      done.push(n);
    }
    const left = [...new Set((await fetchAll(courseId)).flatMap((q) => [...(q.image?.startsWith("img:") ? [imageNo(q.image)] : []), ...expWaiting(q.explanation)]))].sort((a, b) => a - b);
    $("pictureReport").textContent = [done.length + " pictures linked", ...problems, left.length ? "Still waiting: " + left.join(", ") : "No numbered pictures waiting"].join(" · ");
    await loadRows();
  } catch (error) { $("pictureReport").textContent = "Upload stopped: " + error.message; }
  input.disabled = false;
  input.value = "";
}
$("pictures").onchange = (e) => uploadPictures([...e.target.files]);
