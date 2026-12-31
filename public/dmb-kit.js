// AI assisted with Claude
// DMB kit: shared front end for the CSCI E-96 homework websites.
// Copy this file into each app repo (do not hotlink), so each site is self contained.
//
//   DMB.init({ appId, assignmentId, appVersion, apiBase, mount: "#dmb-access" })
//   const r = await DMB.chat({ model, messages, stream: true, onDelta: t => ..., label: "Model A" })
//   DMB.addArtifact("scores", {...});  DMB.exportBundle({ reflection: "..." })
//
// Key modes:
//   "class" (default) calls the course Worker with the student's access code. Usage is signed.
//   "own"   the student's own OpenRouter key pays. With an access code saved, calls still go
//           through the course Worker (logged and signed, no class caps). Without one, calls go
//           straight to OpenRouter and are NOT verified.
// Neither the access code nor an own key is ever written to an export.

(function () {
  "use strict";

  const LS = { mode: "dmb_key_mode", code: "dmb_access_code", key: "dmb_openrouter_key" };
  const OPENROUTER = "https://openrouter.ai/api/v1";
  const state = {
    opts: null, steps: [], artifacts: {}, sessionStarted: null,
    me: null, costListeners: [], totalCost: 0
  };

  // ---------- storage (localStorage can throw in some contexts) ----------
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function lsDel(k) { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  function sessionKey() { return "dmb_session_" + state.opts.appId; }

  function saveSession() {
    lsSet(sessionKey(), JSON.stringify({ steps: state.steps, artifacts: state.artifacts, started: state.sessionStarted }));
  }
  function loadSession() {
    const raw = lsGet(sessionKey());
    if (!raw) return;
    try {
      const s = JSON.parse(raw);
      state.steps = s.steps || [];
      state.artifacts = s.artifacts || {};
      state.sessionStarted = s.started || null;
      state.totalCost = state.steps.reduce((a, x) => a + Number((x.usage && x.usage.cost_usd) || 0), 0);
    } catch (e) { /* ignore corrupt session */ }
  }

  function mode() { return lsGet(LS.mode) === "own" ? "own" : "class"; }

  // ---------- small DOM helpers ----------
  function el(tag, attrs, kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    for (const c of kids || []) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    return n;
  }

  async function sha256Hex(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  }

  function fmtUsd(x) {
    const v = Number(x || 0);
    if (v >= 1) return "$" + v.toFixed(2);
    return v < 0.01 ? "$" + v.toFixed(5) : "$" + v.toFixed(3);
  }

  // ---------- access panel ----------
  // The class access code identifies the student in both modes. In own key mode
  // the student's OpenRouter key pays, and calls still go through the course
  // Worker (logged and signed) when an access code is saved.
  function secretRow(kind) {
    const isCode = kind === "code";
    const lsKey = isCode ? LS.code : LS.key;
    const saved = lsGet(lsKey);
    const label = isCode ? "Access code" : "Your OpenRouter key";
    if (saved) {
      const forget = el("button", { class: "dmb-x", type: "button", title: "Remove " + label.toLowerCase(), "aria-label": "Remove " + label.toLowerCase(), text: "\u00d7" });
      forget.addEventListener("click", () => { lsDel(lsKey); if (isCode) state.me = null; renderAccess(); });
      return el("div", { class: "dmb-access-row" }, [
        el("span", { class: "dmb-saved", text: "\u2713 " + label + " saved" }), forget
      ]);
    }
    const input = el("input", {
      id: "dmb-" + kind, type: "password", autocomplete: "off", spellcheck: "false",
      placeholder: isCode ? "XXXX-XXXX-XXXX-XXXX" : "sk-or-...", "aria-label": label
    });
    const save = el("button", { class: "dmb-btn", type: "button", text: "Save" });
    save.addEventListener("click", async () => {
      const v = input.value.trim();
      if (!v) return;
      lsSet(lsKey, v);
      renderAccess();
    });
    return el("div", { class: "dmb-access-row" }, [el("label", { for: "dmb-" + kind, text: label }), input, save]);
  }

  function renderAccess() {
    const mount = document.querySelector(state.opts.mount || "#dmb-access");
    if (!mount) return;
    // Keep anything typed but not yet saved, so saving one field or switching mode
    // does not wipe the other field.
    const pending = {};
    ["code", "key"].forEach(k => { const f = document.getElementById("dmb-" + k); if (f && f.value) pending[k] = f.value; });
    mount.innerHTML = "";
    const m = mode();
    const modeSel = el("select", { id: "dmb-mode", "aria-label": "Who pays for the AI calls" }, [
      el("option", { value: "class", text: "Class access code" }),
      el("option", { value: "own", text: "My own OpenRouter key" })
    ]);
    modeSel.value = m;
    modeSel.addEventListener("change", () => { lsSet(LS.mode, modeSel.value); renderAccess(); });

    mount.appendChild(el("div", { class: "dmb-access-row" }, [el("label", { for: "dmb-mode", text: "Connect with" }), modeSel]));
    mount.appendChild(secretRow("code"));
    if (m === "own") mount.appendChild(secretRow("key"));
    Object.keys(pending).forEach(k => { const f = document.getElementById("dmb-" + k); if (f) f.value = pending[k]; });
    mount.appendChild(el("p", { class: "dmb-status", id: "dmb-status", "aria-live": "polite" }));
    refreshStatus();
  }

  // Shows a line only when something needs the student's attention.
  async function refreshStatus() {
    const s = document.getElementById("dmb-status");
    const say = (t) => { if (s) s.textContent = t; };
    const m = mode();
    const code = lsGet(LS.code);
    if (m === "own" && !lsGet(LS.key)) { say("Enter your OpenRouter key."); return; }
    if (!code) { say(m === "own" ? "Add your class access code too, so your work is verified for grading." : "Enter the access code from Canvas."); return; }
    try {
      const r = await fetch(state.opts.apiBase + "/api/me", { headers: { Authorization: "Bearer " + code } });
      const j = await r.json();
      if (!r.ok) { state.me = null; say(j.message || "Access code problem."); return; }
      state.me = j;
      if (m === "class" && j.paused) say("The class service is paused by the instructor. You can switch to your own OpenRouter key.");
      else if (m === "class" && j.remaining_term_usd <= 0) say("You have used your class budget. You can switch to your own OpenRouter key.");
      else say("");
    } catch (e) {
      say("Could not reach the course service. Check your connection.");
    }
  }

  function emitCost() {
    for (const f of state.costListeners) { try { f(state.totalCost); } catch (e) { /* ignore */ } }
    const meter = document.getElementById("dmb-cost");
    if (meter) meter.textContent = fmtUsd(state.totalCost);
  }

  // ---------- models ----------
  async function models() {
    const r = await fetch(state.opts.apiBase + "/api/models?app=" + encodeURIComponent(state.opts.appId));
    const j = await r.json();
    return j.models || [];
  }

  // ---------- SSE parsing ----------
  async function readSSE(response, onEvent) {
    const reader = response.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let eventName = "message";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).replace(/\r$/, "");
        buf = buf.slice(idx + 1);
        if (line === "") { eventName = "message"; continue; }
        if (line.startsWith("event:")) { eventName = line.slice(6).trim(); continue; }
        if (line.startsWith("data:")) {
          const data = line.slice(5).trim();
          if (data === "[DONE]") continue;
          onEvent(eventName, data);
        }
      }
    }
  }

  // ---------- chat ----------
  async function chat(opts) {
    const m = mode();
    const messages = opts.messages;
    const stream = opts.stream !== false;
    const body = { model: opts.model, messages: messages, stream: stream };
    if (opts.temperature != null) body.temperature = opts.temperature;
    if (opts.max_tokens != null) body.max_tokens = opts.max_tokens;

    let url, headers, direct = false;
    const code = lsGet(LS.code);
    const ownKey = lsGet(LS.key);
    if (m === "own" && !ownKey) throw dmbError("no_key", "Enter your OpenRouter key first.");
    if (m === "class" && !code) throw dmbError("no_code", "Enter the access code from Canvas first.");
    if (code) {
      // Through the course Worker: logged and signed in both modes.
      url = state.opts.apiBase + "/api/chat";
      headers = {
        "Content-Type": "application/json", Authorization: "Bearer " + code,
        "X-DMB-App": state.opts.appId, "X-DMB-Assignment": state.opts.assignmentId || "", "X-DMB-Version": state.opts.appVersion || ""
      };
      if (m === "own") headers["X-OpenRouter-Key"] = ownKey;
    } else {
      // Own key with no access code: straight to OpenRouter, not verified.
      direct = true;
      url = OPENROUTER + "/chat/completions";
      headers = { "Content-Type": "application/json", Authorization: "Bearer " + ownKey, "X-Title": "CSCI E-96 course apps" };
      body.usage = { include: true };
    }

    const t0 = performance.now();
    let ttft = null;
    const res = await fetch(url, { method: "POST", headers: headers, body: JSON.stringify(body) });
    if (!res.ok) {
      let j = {};
      try { j = await res.json(); } catch (e) { j = {}; }
      let msg = j.message || (j.error && j.error.message) || ("Request failed (" + res.status + ").");
      const errCode = j.error && typeof j.error === "string" ? j.error : "http_" + res.status;
      const limitCodes = ["student_daily_cap", "student_term_cap", "class_daily_cap", "class_term_cap", "kill_switch"];
      if (m === "class" && limitCodes.includes(errCode)) {
        msg += " To keep working now, choose \"My own OpenRouter key\" under Connect. Keep your access code saved so your work is still verified.";
      }
      throw dmbError(errCode, msg);
    }

    let text = "", reasoning = "", usage = null, modelUsed = opts.model, finish = null, signed = null, streamErr = "";
    if (stream) {
      await readSSE(res, (ev, data) => {
        let j;
        try { j = JSON.parse(data); } catch (e) { return; }
        if (ev === "dmb_usage") { signed = j; return; }
        if (j.error) { streamErr = (j.error.message || "The model stopped with an error."); return; }
        const ch = j.choices && j.choices[0];
        const r = ch && ch.delta && (ch.delta.reasoning || ch.delta.reasoning_content);
        if (typeof r === "string" && r.length) {
          if (ttft === null) ttft = Math.round(performance.now() - t0);
          reasoning += r;
          if (opts.onReasoning) opts.onReasoning(r, reasoning);
        }
        if (ch && ch.delta && typeof ch.delta.content === "string" && ch.delta.content.length) {
          if (ttft === null) ttft = Math.round(performance.now() - t0);
          text += ch.delta.content;
          if (opts.onDelta) opts.onDelta(ch.delta.content, text);
        }
        if (ch && ch.finish_reason) finish = ch.finish_reason;
        if (j.model) modelUsed = j.model;
        if (j.usage) usage = j.usage;
      });
    } else {
      const j = await res.json();
      if (!direct) {
        text = j.text || ""; usage = j.usage; modelUsed = j.model || modelUsed; finish = j.finish_reason; signed = j.dmb || null;
      } else {
        text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "";
        usage = j.usage; modelUsed = j.model || modelUsed; finish = j.choices && j.choices[0] && j.choices[0].finish_reason;
      }
      ttft = Math.round(performance.now() - t0);
    }
    const totalMs = Math.round(performance.now() - t0);
    if (streamErr && !text) throw dmbError("stream_error", "This model's provider returned an error. " + streamErr + " Try again, or pick another model.");
    const u = usage || {};
    const rec = signed && signed.record ? signed.record : null;
    const out = {
      text: text,
      model_used: modelUsed,
      finish_reason: finish,
      ttft_ms: ttft,
      total_ms: totalMs,
      usage: {
        input_tokens: rec ? rec.input_tokens : Number(u.prompt_tokens || 0),
        output_tokens: rec ? rec.output_tokens : Number(u.completion_tokens || 0),
        cost_usd: rec ? rec.cost_usd : (u.cost != null ? Number(u.cost) : null),
        cost_estimated: rec ? rec.cost_estimated : (u.cost == null ? 1 : 0),
        reasoning_tokens: rec ? Number(rec.reasoning_tokens || 0) : Number((u.completion_tokens_details && u.completion_tokens_details.reasoning_tokens) || 0),
        cached_tokens: rec ? Number(rec.cached_tokens || 0) : Number((u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) || 0)
      },
      reasoning_text: reasoning,
      verified: !!(signed && signed.sig)
    };

    if (!state.sessionStarted) state.sessionStarted = new Date().toISOString();
    const step = {
      step: state.steps.length + 1,
      ts: new Date().toISOString(),
      label: opts.label || null,
      key_mode: direct ? "own_unverified" : m,
      model: opts.model,
      model_used: modelUsed,
      params: { temperature: body.temperature ?? null, max_tokens: body.max_tokens ?? null, stream: stream },
      messages: messages,
      messages_json: JSON.stringify(messages), // exact string the Worker hashed
      response_text: text,
      reasoning_text: reasoning || null,
      finish_reason: finish,
      ttft_ms: ttft,
      total_ms: totalMs,
      usage: out.usage,
      signed: signed ? { payload: signed.payload, sig: signed.sig, kid: signed.kid } : null
    };
    state.steps.push(step);
    state.totalCost += Number(out.usage.cost_usd || 0);
    saveSession();
    emitCost();
    refreshStatus();
    out.step = step.step;
    return out;
  }

  function dmbError(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }

  // ---------- artifacts and export ----------
  function addArtifact(name, value) {
    state.artifacts[name] = value;
    saveSession();
  }

  function newSession() {
    state.steps = []; state.artifacts = {}; state.sessionStarted = null; state.totalCost = 0;
    lsDel(sessionKey());
    emitCost();
    refreshStatus();
  }

  async function buildBundle(extra) {
    extra = extra || {};
    const m = mode();
    const totals = state.steps.reduce((a, s) => {
      a.calls += 1;
      a.input_tokens += Number(s.usage.input_tokens || 0);
      a.output_tokens += Number(s.usage.output_tokens || 0);
      a.cost_usd += Number(s.usage.cost_usd || 0);
      return a;
    }, { calls: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 });
    totals.cost_usd = Math.round(totals.cost_usd * 1e6) / 1e6;
    const verified = state.steps.length > 0 && state.steps.every(s => s.signed && s.signed.sig);
    const bundle = {
      schema: "dmb-export/1",
      app_id: state.opts.appId,
      assignment_id: state.opts.assignmentId || null,
      app_version: state.opts.appVersion || null,
      site: location.origin,
      student_id: state.me ? state.me.student_id : null,
      student_name: extra.student_name || (state.me ? state.me.name : null),
      key_mode: m,
      usage_verified: verified,
      session_started: state.sessionStarted,
      exported_at: new Date().toISOString(),
      totals: totals,
      artifacts: Object.assign({}, state.artifacts, extra.artifacts || {}),
      reflection: extra.reflection || null,
      steps: state.steps
    };
    // Light integrity check. The real proof is the Worker signature on each step.
    bundle.content_sha256 = await sha256Hex(JSON.stringify(bundle.steps));
    return bundle;
  }

  async function exportBundle(extra) {
    const bundle = await buildBundle(extra);
    const who = (bundle.student_id || "student").replace(/[^A-Za-z0-9_-]/g, "");
    const day = bundle.exported_at.slice(0, 10);
    const tag = extra && extra.fileTag ? "_" + String(extra.fileTag).replace(/[^A-Za-z0-9_-]/g, "") : "";
    download(state.opts.appId + tag + "_" + who + "_" + day + ".json", JSON.stringify(bundle, null, 2), "application/json");
    return bundle;
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type: type || "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ---------- confirmation modal ----------
  function confirmModal(title, body, okLabel) {
    return new Promise((resolve) => {
      const back = el("div", { class: "dmb-modal-back", role: "presentation" });
      const ok = el("button", { class: "dmb-btn", type: "button", text: okLabel || "OK" });
      const cancel = el("button", { class: "dmb-btn dmb-btn-ghost", type: "button", text: "Cancel" });
      const box = el("div", { class: "dmb-modal", role: "dialog", "aria-modal": "true", "aria-labelledby": "dmb-modal-t" }, [
        el("h3", { id: "dmb-modal-t", text: title }), el("p", { text: body }), el("div", { class: "dmb-access-row" }, [ok, cancel])
      ]);
      back.appendChild(box);
      const done = (v) => { back.remove(); document.removeEventListener("keydown", onKey); resolve(v); };
      const onKey = (e) => { if (e.key === "Escape") done(false); };
      ok.addEventListener("click", () => done(true));
      cancel.addEventListener("click", () => done(false));
      back.addEventListener("click", (e) => { if (e.target === back) done(false); });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(back);
      cancel.focus();
    });
  }

  // ---------- init ----------
  function init(opts) {
    if (!opts || !opts.appId || !opts.apiBase) throw new Error("DMB.init needs appId and apiBase");
    state.opts = Object.assign({ mount: "#dmb-access" }, opts);
    state.opts.apiBase = state.opts.apiBase.replace(/\/$/, "");
    loadSession();
    renderAccess();
    emitCost();
    const yr = document.getElementById("dmb-year");
    if (yr) yr.textContent = String(new Date().getFullYear());
  }

  window.DMB = {
    init: init,
    chat: chat,
    models: models,
    addArtifact: addArtifact,
    buildBundle: buildBundle,
    exportBundle: exportBundle,
    download: download,
    newSession: newSession,
    confirmModal: confirmModal,
    onCost: (f) => state.costListeners.push(f),
    steps: () => state.steps.slice(),
    mode: mode,
    refreshStatus: refreshStatus,
    fmtUsd: fmtUsd
  };
})();
