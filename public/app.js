// AI assisted with Claude
// Code Review Bot: an LLM reviews AI written R modeling code against a checklist; the student judges
// each finding and lists what the reviewer missed.
// Learning goals: (1) AI code reviewers raise false alarms and miss real problems,
// (2) the problems that matter in ML code (leakage, test set misuse, baselines) need human judgment.
(function () {
  "use strict";

  const CFG = window.REV_CONFIG;
  const STATE_KEY = "llmrev_state_v1";
  const SYSTEM_PROMPT =
    "You are a senior data scientist reviewing R code that trains a predictive model for a business team. " +
    "Review it against this checklist: data leakage, train and test split, reproducibility, model type and settings, " +
    "evaluation metric and baseline, and whether the conclusions in the comments are supported. " +
    "Report the 4 to 8 most important findings, most serious first. Return only a JSON array and no other text. " +
    "Each item has: issue (one sentence), code (the line or snippet it refers to), severity (high, medium or low), fix (one sentence).";
  const VERDICTS = [["agree", "Agree"], ["disagree", "Disagree"]];

  const $ = (id) => document.getElementById(id);
  let store = freshStore();
  let sc = CFG.scenarios[0];
  let app = store.work[sc.id];
  let dictText = "";
  const scripts = {}, outputs = {};

  function freshWork() { return { own: "", findings: [], missed: "", reflection: "", raw: "" }; }
  function freshStore() {
    const w = {};
    CFG.scenarios.forEach(s => { w[s.id] = freshWork(); });
    return { current: CFG.scenarios[0].id, work: w };
  }
  function save() { try { localStorage.setItem(STATE_KEY, JSON.stringify(store)); } catch (e) { /* ignore */ } }
  function load() {
    try {
      const r = localStorage.getItem(STATE_KEY);
      if (r) { const o = JSON.parse(r); store = freshStore(); store.current = o.current || store.current; Object.assign(store.work, o.work || {}); }
    } catch (e) { store = freshStore(); }
  }
  function useScenario(id) {
    sc = CFG.scenarios.find(s => s.id === id) || CFG.scenarios[0];
    store.current = sc.id;
    app = store.work[sc.id];
    save();
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
  function code() { return sc.id === "own" ? app.own : (scripts[sc.id] || ""); }
  function userMessage() {
    if (sc.id === "own") return "R code:\n" + code();
    return "Data dictionary:\n" + dictText + "\n\nR script:\n" + code() + "\n\nOutput when run:\n" + (outputs[sc.id] || "");
  }

  // ---------- page ----------
  function renderInput() {
    $("fixedOut").hidden = sc.id === "own";
    $("ownOut").hidden = sc.id !== "own";
    $("dict").textContent = dictText;
    $("script").textContent = scripts[sc.id] || "";
    $("output").textContent = outputs[sc.id] || "";
    $("ownText").value = app.own;
    $("modelName").textContent = CFG.modelLabel;
    $("promptPreview").textContent = "SYSTEM PROMPT\n" + SYSTEM_PROMPT + "\n\nUSER MESSAGE\n" + userMessage();
  }

  function renderFindings() {
    const has = app.findings.length > 0;
    $("reviewCard").hidden = !has;
    $("missedCard").hidden = !has;
    $("missed").value = app.missed;
    $("findings").innerHTML = app.findings.map((f, i) =>
      '<div class="claim finding ' + (f.verdict || "") + '"><p>' + (i + 1) + ". " + esc(f.issue) + '<span class="sev">' + esc(f.severity) + "</span></p>" +
      (f.code ? '<pre class="pre wrap">' + esc(f.code) + "</pre>" : "") +
      (f.fix ? '<p class="fix">Suggested fix: ' + esc(f.fix) + "</p>" : "") +
      '<div class="choice">' +
      VERDICTS.map(v => '<button type="button" class="v-' + v[0] + (f.verdict === v[0] ? " on" : "") + '" data-i="' + i + '" data-v="' + v[0] + '">' + v[1] + "</button>").join("") +
      '</div><input type="text" data-r="' + i + '" placeholder="Why? Name the line and the column or number." value="' + esc(f.reason) + '" aria-label="Reason for finding ' + (i + 1) + '">' +
      "</div>").join("");
    $("findings").querySelectorAll("button[data-v]").forEach(b => b.addEventListener("click", () => {
      app.findings[Number(b.dataset.i)].verdict = b.dataset.v; save(); render();
    }));
    $("findings").querySelectorAll("input[data-r]").forEach(inp => inp.addEventListener("input", () => {
      app.findings[Number(inp.dataset.r)].reason = inp.value; save();
    }));
  }

  function render() {
    renderInput();
    renderFindings();
    $("submitCard").hidden = !app.findings.some(f => f.verdict);
    $("reflection").value = app.reflection || "";
  }

  // ---------- ask ----------
  function parseFindings(text) {
    const t = String(text || "").replace(/```(json)?/gi, "");
    const a = t.indexOf("["), b = t.lastIndexOf("]");
    if (a < 0 || b <= a) throw new Error("The model did not return a list of findings. Try again.");
    return JSON.parse(t.slice(a, b + 1)).filter(x => x && x.issue).map((x, i) => ({
      n: i + 1, issue: String(x.issue), code: String(x.code || ""), severity: String(x.severity || ""), fix: String(x.fix || ""),
      verdict: "", reason: ""
    }));
  }

  async function ask() {
    $("askErr").textContent = "";
    if (code().trim().length < 50) { $("askErr").textContent = "Paste your R code first."; return; }
    if (app.findings.length && !(await DMB.confirmModal("Ask again?", "This replaces the current review and your judgments.", "Ask again"))) return;
    $("ask").disabled = true;
    $("askStatus").textContent = "The model is reading the code...";
    try {
      const r = await DMB.chat({
        model: CFG.model,
        messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: userMessage() }],
        max_tokens: 8000, stream: true, label: "code review: " + sc.id,
        onDelta: () => { $("askStatus").textContent = "Writing the review..."; }
      });
      app.findings = parseFindings(r.text);
      app.raw = r.text;
      $("askStatus").textContent = app.findings.length + " findings to judge.";
      save();
      render();
    } catch (e) {
      $("askErr").textContent = e.message;
      $("askStatus").textContent = "";
    }
    $("ask").disabled = false;
  }

  // ---------- export ----------
  async function doExport() {
    app.reflection = $("reflection").value;
    app.missed = $("missed").value;
    save();
    $("exportErr").textContent = "";
    const missing = [];
    const undecided = app.findings.filter(f => !f.verdict).length;
    const noReason = app.findings.filter(f => f.verdict && !f.reason.trim()).length;
    if (undecided) missing.push(undecided + " findings need Agree or Disagree");
    if (noReason) missing.push(noReason + " findings need a reason");
    if (!app.missed.trim()) missing.push("list what the reviewer missed, or write None");
    const sentences = app.reflection.split(/[.!?]+(?:\s|$)/).filter(x => x.trim().split(/\s+/).length >= 3);
    if (sentences.length < 3) missing.push("write a longer reflection (at least three sentences)");
    if (missing.length) { $("exportErr").textContent = "Before you download: " + missing.join(", ") + "."; return; }
    await DMB.exportBundle({
      fileTag: sc.id,
      reflection: app.reflection,
      artifacts: {
        scenario: sc.id,
        model: CFG.model,
        r_code: code(),
        model_raw_reply: app.raw,
        findings: app.findings.map(f => ({ n: f.n, issue: f.issue, code: f.code, severity: f.severity, fix: f.fix, verdict: f.verdict, reason: f.reason })),
        missed: app.missed.split("\n").map(x => x.trim()).filter(x => x)
      }
    });
  }

  function wire() {
    $("scenario").innerHTML = CFG.scenarios.map(s => '<option value="' + s.id + '">' + esc(s.label) + "</option>").join("");
    $("scenario").addEventListener("change", () => {
      useScenario($("scenario").value);
      $("askStatus").textContent = ""; $("askErr").textContent = ""; $("exportErr").textContent = "";
      render();
    });
    $("ownText").addEventListener("input", () => { app.own = $("ownText").value; save(); $("promptPreview").textContent = "SYSTEM PROMPT\n" + SYSTEM_PROMPT + "\n\nUSER MESSAGE\n" + userMessage(); });
    $("missed").addEventListener("input", () => { app.missed = $("missed").value; save(); });
    $("ask").addEventListener("click", ask);
    $("reflection").addEventListener("input", () => { app.reflection = $("reflection").value; save(); });
    $("export").addEventListener("click", doExport);
    $("reset").addEventListener("click", async () => {
      const ok = await DMB.confirmModal("Clear and start over?", "This clears the reviews, your judgments and reflections for every scenario, and the session cost, from this browser. Download your submissions first if you need them. Your access code stays saved.", "Clear everything");
      if (!ok) return;
      try { localStorage.removeItem(STATE_KEY); } catch (e) { /* ignore */ }
      DMB.newSession();
      store = freshStore();
      useScenario(sc.id);
      $("askStatus").textContent = ""; $("askErr").textContent = ""; $("exportErr").textContent = "";
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  async function start() {
    DMB.init({ appId: CFG.appId, assignmentId: CFG.assignmentId, appVersion: CFG.appVersion, apiBase: CFG.apiBase });
    load();
    wire();
    try { dictText = await (await fetch(CFG.dictionary)).text(); } catch (e) { dictText = ""; }
    for (const s of CFG.scenarios) {
      if (!s.script) continue;
      try {
        scripts[s.id] = await (await fetch(s.script)).text();
        outputs[s.id] = await (await fetch(s.output)).text();
      } catch (e) { scripts[s.id] = scripts[s.id] || ""; }
    }
    useScenario(store.current);
    $("scenario").value = sc.id;
    render();
  }

  start();
})();
