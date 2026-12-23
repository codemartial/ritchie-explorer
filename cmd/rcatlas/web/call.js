// Builds the line that calls one entry of the program: the entry, its inputs, the outcome of a branch, and what the trace does now.
(() => {
  "use strict";
  const T = Atlas.trace;
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (k in n && k !== "list") n[k] = v; else n.setAttribute(k, v);
    n.append(...kids.filter((x) => x !== null));
    return n;
  };
  // `open` shows one request alone.
  Atlas.call = (host, ix, open) => {
    if (!host) return { show() {} };
    const { session } = Atlas.loom, view = () => Atlas.loom.view();
    const typed = new Map();
    let built = "", inputs = [], store = session.stored;
    const pause = el("button", { type: "button", className: "pause key", onclick: () => { if (session.paused) view().play(); else view().hold(); tell(); } });
    const back = el("button", { type: "button", className: "back key", ariaLabel: "Step back", title: "Step back (,)", onclick: () => { view().stepBy(-1); tell(); } }), ahead = el("button", { type: "button", className: "ahead key", title: "Step (.)", onclick: () => { view().stepBy(1); tell(); } }, "Step"), count = el("span", { className: "count" });
    const entry = el("select", { ariaLabel: "Entry", onchange: () => { Object.assign(session, { entry: entry.value, args: null, choice: null }); open(entry.value); if (view()) view().retrace(); } });
    const fields = el("span", { style: "display:contents" }), send = el("button", { type: "submit", className: "send" }, "Call"), outcome = el("select", { ariaLabel: "Outcome", onchange: () => { const [arm, key] = outcome.value.split("@"); session.choice = key ? { key, arm: Number(arm) } : null; view().retrace(); } }), said = el("p", { className: "said" });
    const tell = () => { pause.dataset.paused = String(session.paused); pause.setAttribute("aria-label", session.paused ? "Play the trace" : "Pause the trace"); };
    const read = () => {
      let good = true;
      const values = inputs.map(({ input, node }) => { const v = T.valueOf(input, node.value), bad = v === undefined && input.kind !== "none"; node.setAttribute("aria-invalid", String(bad)); good = good && !bad; return v; });
      send.disabled = !good;
      return good ? values : null;
    };
    const build = (id) => {
      built = id; entry.value = id;
      inputs = ix.routines.get(id).params.map((p) => {
        const input = T.inputOf(ix, p), key = `${id} ${p.label}`, value = typed.has(key) ? typed.get(key) : input.sample, keep = (e) => { typed.set(key, e.target.value); read(); };
        const node = input.kind === "choice" ? el("select", { oninput: keep }, ...input.options.map((o) => el("option", { value: o }, o))) : el("input", { type: "text", spellcheck: false, autocomplete: "off", oninput: keep, disabled: input.kind === "none", placeholder: input.kind === "none" ? p.type : "" });
        node.dataset.kind = input.kind; node.value = value;
        return { input, node, label: el("label", { title: p.type }, p.label, node) };
      });
      fields.replaceChildren(...inputs.map((x) => x.label));
      read();
    };
    let latest = null;
    session.told = (trace) => {
      latest = trace;
      if (built !== trace.section.id) build(trace.section.id);
      const seen = new Set(), rows = [el("option", { value: "" }, "Outcome: from the source")];
      for (const c of trace.choices) {
        if (seen.has(c.key) || !(c.open || (session.choice && session.choice.key === c.key))) continue;
        seen.add(c.key);
        for (const o of c.options) if (o.arm !== c.taken || (session.choice && session.choice.key === c.key)) rows.push(el("option", { value: `${o.arm}@${c.key}` }, `${c.title.replace(/^if .*/, "if")} -> ${o.label}`));
      }
      outcome.replaceChildren(...rows);
      outcome.value = session.choice ? `${session.choice.arm}@${session.choice.key}` : "";
      outcome.hidden = rows.length < 2;
    };
    session.moved = (n, all) => { count.textContent = `${n + 1} / ${all}`; back.disabled = n < 0; tell(); };
    session.beat = (step) => { if (latest) said.replaceChildren(step ? line(step) : "Press Step to call the entry."); };
    const line = (step) => {
      const failed = step.response ? latest.raised : step.failed;
      return el("span", { className: failed ? "is-failed" : "" }, step.response ? `response ${latest.response || "(the value depends on stored data)"}` : step.failed && !step.text.includes("!") ? `${step.text} -> ${step.failed}` : step.text);
    };
    host.addEventListener("submit", (e) => {
      e.preventDefault();
      const args = read();
      if (!args || !view()) return;
      // An earlier call has stored its instances before this call starts.
      Object.assign(session, { args, stored: store, choice: null });
      view().retrace();
      store = view().trace().stored;
      if (session.paused) view().stepBy(1);
      tell();
    });
    host.addEventListener("keydown", (e) => { if (e.key !== "Escape") e.stopPropagation(); });
    host.append(el("span", { className: "steps" }, back, ahead, pause, count), entry, fields, send, outcome, said);
    tell();
    // The entries are read when the page first shows them, because their order measures text and the fonts load before that.
    let entries = null;
    return { show(on) {
      if (!entries) { entries = Atlas.forms.find((f) => f.id === "loom").requests(ix); entry.append(...entries.map((e) => el("option", { value: e.id }, e.label))); if (built) entry.value = built; }
      host.hidden = !on || !entries.length;
    } };
  };
})();
