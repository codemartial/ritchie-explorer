// Holds the state of the page, keeps it in the URL fragment, and connects the
// map, the body view, the frame, the finder, and the lenses.
window.Atlas = window.Atlas || {};
(() => {
  "use strict";

  const PROGRAM = Atlas.PROGRAM, list = (x) => x || [], $ = (s) => document.querySelector(s);
  const WORDS = { call: "call", message: "message", publish: "publication", consume: "consumption", store: "create or lookup", query: "query", read: "read of a view", changes: "change stream" };
  const UNIT = { entry: "entry", service: "service", entity: "entity", stream: "event stream", changes: "change stream", queries: "queries", functions: "local functions" };

  const el = (tag, attrs, ...children) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (typeof v === "function") e.addEventListener(k.replace(/^on/, "").toLowerCase(), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    const put = (c) => { if (Array.isArray(c)) c.forEach(put); else if (c != null && c !== false) e.append(c); };
    children.forEach(put);
    return e;
  };
  const store = Atlas.store;
  const attempt = (what, run, fallback) => {
    try { return run(); } catch (error) {
      console.error(`${what} failed: ${error && error.stack || error}`);
      return typeof fallback === "function" ? fallback(error) : fallback;
    }
  };
  const announce = (text) => { $(".visually-hidden[role=status]").textContent = text; };

  let restyle = () => {};
  Atlas.theme((theme) => { restyle(); if (theme) announce(`Theme: ${theme}`); });

  // A hidden page receives no frames, so it shows each end state at once.
  const seen = () => document.body.classList.toggle("is-unseen", document.hidden);
  document.addEventListener("visibilitychange", seen);
  seen();

  let model = null;
  attempt("The model", () => { model = JSON.parse($("#atlas-model").textContent); });
  const stage = $(".stage");

  const refuse = (heading, items) => {
    $(".frame").classList.add("is-rejected");
    document.title = `${heading} - Program navigator`;
    stage.append(el("div", { class: "workspace diagnostics", tabindex: 0 }, el("h2", {}, heading), el("ol", {}, items.map((d) => el("li", {},
      d.path || d.line ? el("span", { class: "where" }, [d.path, d.line, d.column].filter(Boolean).join(":")) : null,
      el("p", { class: "message" }, d.message || d.reason || "The compiler gave no message."),
      d.reason && d.message && d.reason !== d.message ? el("span", { class: "where" }, d.reason) : null)))));
    $(".trail ol").append(el("li", {}, el("span", { "aria-current": "page" }, "Rejected program")));
  };
  if (!model || (!model.units && !model.diagnostics)) return refuse("The page holds no program", [{ message: "Run rcatlas with the path of a Ritchie program." }]);
  if (model.diagnostics) return refuse("The compiler rejects this program", model.diagnostics);

  const ix = Atlas.index(model), analysis = Atlas.analysis || {};
  // A program with several modules opens with their map. A program with one module opens with another view of the whole program when there is one.
  const map = Atlas.forms.findIndex((f) => f.id === "modules");
  if (map >= 0) { const [form] = Atlas.forms.splice(map, 1); if (ix.single && Atlas.forms.some((f) => f.whole)) Atlas.forms.push(form); else Atlas.forms.unshift(form); }
  Atlas.source = (span) => Atlas.sourceOf(ix, span, el);

  const structure = {
    id: "structure", label: "Structure", question: "What does the program consist of?",
    legend: [["call", "call"], ["message", "message"], ["publish", "event"], ["changes", "change stream"], ["store", "create or lookup"], ["query", "query"]].map(([sample, text]) => ({ sample, text })),
    workspaces: [],
  };
  const lenses = list(Atlas.lenses).length ? Atlas.lenses : [structure];
  const lensOf = (id) => lenses.find((l) => l.id === id) || lenses[0];
  const groupings = new Map();
  const groupingOf = (lens) => ix.single ? "container" : groupings.get(lens) || (/^arch/.test(lens) ? "module" : "container");
  const LEVELS = ["context", "containers", "units", "routines", "body"], NAMES = [...LEVELS, "modules"];
  const position = (level) => level === "modules" ? 1 : Math.max(0, LEVELS.indexOf(level));
  const division = (grouping) => grouping === "module" ? "modules" : "containers";
  const formsAt = (level) => Atlas.forms.filter((f) => list(f.levels).includes(level));
  const formOf = (s) => formsAt(s.level).find((f) => f.id === s.form) || formsAt(s.level)[0];

  let state = {
    lens: lenses[0].id, profile: model.profiles[0].id, level: division(groupingOf(lenses[0].id)), focus: PROGRAM, grouping: groupingOf(lenses[0].id),
    form: "", request: "", selection: "", workspace: "map", impact: false,
  };
  // The parts of the state that need a new drawing when they change.
  const DRAWN = ["lens", "profile", "level", "focus", "grouping", "form", "request", "workspace"];

  const AFTER = ["()", "::", "~>", "!"];
  let again = null;
  const ref = (id) => {
    const sigil = ix.sigilOf(id), title = ix.titleOf(id), known = !!ix.kindOf(id), bare = Atlas.stripSigil(title).replace(/!$/, "");
    const text = sigil === "R" || !sigil || /[$@%~!]/.test(title) ? title : AFTER.includes(sigil) ? bare + sigil : sigil + bare;
    const a = el("a", { class: "ref", href: "#", "data-kind": ix.nameOf(id), "data-id": id, title: ix.moduleOf(id) && !ix.single ? `in ${ix.moduleOf(id)}` : null }, text);
    if (state.selection === id) a.classList.add("is-selected");
    a.addEventListener("click", (e) => {
      e.preventDefault();
      if (known) pick(id, e);
    });
    return a;
  };
  // Selects an element, or opens it when it is the selection.
  const pick = (id, e) => {
    if (state.selection === id) return open(id);
    again = { id, at: e.timeStamp, x: e.clientX, y: e.clientY };
    select(id);
  };
  // The pane changes with the first click of a double click, so the second
  // click opens the element that the first one selected.
  document.addEventListener("click", (e) => {
    if (!again || !e.detail || e.timeStamp - again.at > 420 || Math.hypot(e.clientX - again.x, e.clientY - again.y) > 6) return;
    const { id } = again;
    again = null;
    e.preventDefault();
    e.stopPropagation();
    open(id);
  }, true);

  const ctx = {
    ix, analysis, el, ref,
    get state() { return state; },
    get profile() { return ix.profiles.get(state.profile); },
    select: (id) => select(id),
    open: (id) => open(id),
    pick: (id, e) => pick(id, e),
    go: (patch) => go(patch),
  };

  // ------------------------------------------------------------- state --

  const inProfile = (id, profile) => {
    const c = ix.containers.get(id);
    if (!c || c.profile === profile) return id;
    const suffix = id.slice(c.profile.length + 1), same = `${profile}/${suffix}`;
    return ix.containers.has(same) ? same : suffix === "log" && ix.containers.has(`${profile}/store`) ? `${profile}/store` : "";
  };

  const requests = new Map();
  const requestsOf = (form) => {
    if (!requests.has(form)) requests.set(form, form.requests ? attempt(`The form ${form.id}`, () => list(form.requests(ix)), []) : []);
    return requests.get(form);
  };
  const isWhole = () => !!Atlas.forms.find((f) => f.id === state.form && f.whole);

  // Makes the parts of a state agree with each other and with the model.
  const settled = (s) => {
    const next = { ...s };
    next.lens = lensOf(s.lens).id;
    const form = Atlas.forms.find((f) => f.id === s.form) || Atlas.forms[0];
    next.form = form.id;
    if (!requestsOf(form).some((r) => r.id === next.request)) next.request = "";
    // The page without the lenses shows the first profile only.
    if (!full || !ix.profiles.has(next.profile)) next.profile = model.profiles[0].id;
    if (ix.single || !["container", "module"].includes(next.grouping)) next.grouping = ix.single ? "container" : groupingOf(next.lens);
    if (!NAMES.includes(next.level)) next.level = division(next.grouping);
    const known = ix.kindOf(next.selection);
    if (next.selection && !next.selection.startsWith("link:")) next.selection = known === "container" ? inProfile(next.selection, next.profile) : known && known !== "program" ? next.selection : "";
    if (next.level === "body" && !ix.routines.has(next.focus)) next.level = "routines";
    if (next.level === "routines" && !ix.units.has(next.focus)) {
      const unit = ix.unitOf(next.focus);
      if (unit) next.focus = unit;
      else next.level = "units";
    }
    if (next.level === "routines" && ix.units.get(next.focus).kind === "changes") {
      next.selection = next.selection || next.focus;
      next.focus = ix.units.get(next.focus).entity;
    }
    const kind = ix.kindOf(next.focus);
    if (next.level === "units") {
      if (kind === "container") {
        next.focus = inProfile(next.focus, next.profile) || PROGRAM;
        const sole = ix.soleUnit(next.focus);
        if (sole) { next.level = "routines"; next.focus = sole; }
        else if (next.focus !== PROGRAM && !ix.unitsOf(next.focus).some((u) => ix.drawn(u.id))) Object.assign(next, { level: "containers", selection: next.focus });
      } else if (kind !== "module" || ix.single) next.focus = PROGRAM;
    }
    if (position(next.level) < 2) {
      next.focus = PROGRAM;
      if (next.level !== "context") next.level = division(next.grouping);
    }
    if (next.workspace !== "map" && (!full || !list(lensOf(next.lens).workspaces).some((w) => w.id === next.workspace))) next.workspace = "map";
    // A form of the whole program can also show one of its modules.
    if (form.whole && next.level !== "body") Object.assign(next, { level: "units", focus: form.focuses && !ix.single && ix.modules.has(next.focus) ? next.focus : PROGRAM });
    next.impact = !!next.impact;
    return next;
  };

  const encode = (id) => encodeURIComponent(id).replace(/%(3A|40|24|2F|7E|3E|7C)/g, (m) => decodeURIComponent(m));
  const address = (s) => {
    const parts = full ? [`lens=${s.lens}`, `profile=${s.profile}`, `group=${s.grouping}`] : [];
    if (s.form && s.form !== Atlas.forms[0].id) parts.push(`form=${encode(s.form)}`);
    if (s.request) parts.push(`request=${encode(s.request)}`);
    if (s.workspace !== "map") parts.push(`view=${encode(s.workspace)}`);
    if (s.selection) parts.push(`sel=${encode(s.selection)}`);
    if (s.impact) parts.push("impact=1");
    return `#/${s.level}${s.focus === PROGRAM ? "" : `/${encode(s.focus)}`}${parts.length ? `?${parts.join("&")}` : ""}`;
  };
  const parse = (hash) => {
    const m = /^#\/([a-z]+)(?:\/([^?]*))?(?:\?(.*))?$/.exec(hash || "");
    if (!m) return null;
    const read = (text) => { try { return decodeURIComponent(text || ""); } catch { return ""; } };
    const fields = {};
    for (const part of (m[3] || "").split("&")) { const at = part.indexOf("="); if (at > 0) fields[part.slice(0, at)] = read(part.slice(at + 1)); }
    const lens = lensOf(fields.lens || state.lens).id;
    return settled({
      lens, profile: fields.profile || state.profile, level: m[1], focus: read(m[2]) || PROGRAM, grouping: fields.group || (m[1] === "modules" ? "module" : m[1] === "containers" ? "container" : groupingOf(lens)),
      form: fields.form || "", request: fields.request || "", selection: fields.sel || "", workspace: fields.view || "map", impact: fields.impact === "1",
    });
  };
  const same = (a, b, keys) => keys.every((k) => a[k] === b[k]);
  const ALL = [...DRAWN, "selection", "impact"];

  const go = (patch) => {
    const changed = { ...state, ...patch };
    if (patch.lens && patch.lens !== state.lens && !patch.grouping) {
      changed.grouping = groupingOf(patch.lens);
      if (!patch.workspace) changed.workspace = "map";
    }
    if (patch.grouping && patch.grouping !== state.grouping) groupings.set(changed.lens, patch.grouping);
    if (changed.grouping !== state.grouping && !patch.focus && ["module", "container"].includes(ix.kindOf(state.focus)) && changed.workspace === "map") changed.focus = PROGRAM;
    const next = settled(changed);
    if (same(next, state, ALL)) return false;
    const before = state;
    state = next;
    attempt("The address", () => history[same(next, before, DRAWN) ? "replaceState" : "pushState"](null, "", address(state)));
    render(before);
    return true;
  };
  const back = () => {
    const next = parse(location.hash) || settled({ ...state, level: division(state.grouping), focus: PROGRAM, selection: "", workspace: "map", impact: false });
    if (same(next, state, ALL)) return;
    const before = state;
    state = next;
    if (!ix.single) groupings.set(state.lens, state.grouping);
    render(before);
  };
  window.addEventListener("popstate", back);
  window.addEventListener("hashchange", back);

  const select = (id) => {
    const next = id && id !== PROGRAM ? id : "";
    if (next !== state.selection) go({ selection: next, impact: state.impact && !!next && !next.startsWith("link:") });
  };

  // Returns the state that shows the inside of an element, or the reason why
  // the element has none.
  const inside = (id) => {
    const map = { workspace: "map", selection: "", impact: false };
    // A form that shows the whole program opens bodies and selects the rest.
    const focuses = !ix.single && Atlas.forms.some((f) => f.id === state.form && f.focuses);
    if (focuses && ix.modules.has(id)) return { ...map, level: "units", focus: id };
    if (focuses && state.level === "units" && state.focus !== PROGRAM && !ix.routines.has(id) && ix.moduleOf(id)) return { ...map, level: "units", focus: ix.moduleOf(id), selection: id };
    if (isWhole()) return ix.routines.has(id) ? { ...map, level: "body", focus: id } : id === PROGRAM ? { ...map, level: "units", focus: PROGRAM, request: "" } : ix.kindOf(id) ? { ...map, level: "units", focus: PROGRAM, selection: id } : "This element has no inside.";
    switch (ix.kindOf(id)) {
      case "program": return state.level === "context" ? { ...map, level: division(state.grouping), focus: PROGRAM } : { ...map, level: "context", focus: PROGRAM };
      case "container": {
        const sole = ix.soleUnit(id);
        if (sole) return { ...map, level: "routines", focus: sole };
        return ix.unitsOf(id).some((u) => ix.drawn(u.id)) ? { ...map, level: "units", focus: id } : `The ${ix.labelOf(id)} holds no unit of the program.`;
      }
      case "module": return { ...map, level: "units", focus: id };
      case "unit": {
        if (ix.units.get(id).kind === "changes") return { ...map, level: "routines", focus: ix.units.get(id).entity, selection: id };
        if (ix.routines.has(id) && (state.level === "body" || (state.level === "routines" && state.focus === id))) return { ...map, level: "body", focus: id };
        return { ...map, level: "routines", focus: id };
      }
      case "routine": return { ...map, level: "body", focus: id };
      case "event": return { ...map, level: "routines", focus: ix.unitOf(id), selection: id };
      case "declaration": {
        const { owner } = ix.declarations.get(id);
        if (owner && ix.drawn(owner)) return { ...map, level: "routines", focus: owner, selection: id };
        return { ...map, level: "units", focus: ix.single ? PROGRAM : ix.moduleOf(id), selection: id };
      }
      case "platform": return `${ix.labelOf(id)} is outside the program.`;
      default: return "This element has no inside.";
    }
  };
  const open = (id) => {
    const next = inside(id);
    if (typeof next === "string") { say(next); return false; }
    if (next.level === state.level && next.focus === state.focus && state.workspace === "map") return next.selection ? go({ selection: next.selection }) : false;
    return go(next);
  };
  const up = () => {
    const map = { workspace: "map", impact: false };
    if (state.level === "context") return false;
    if (isWhole()) {
      if (state.level === "body") return go({ ...map, level: "units", focus: ix.moduleOf(state.focus) || PROGRAM, selection: state.focus });
      return state.focus !== PROGRAM ? go({ ...map, focus: PROGRAM, selection: "" }) : !!state.request && go({ request: "" });
    }
    if (state.level === "body") return go({ ...map, level: "routines", focus: ix.routines.get(state.focus).unit, selection: state.focus });
    if (state.level === "routines") {
      const parent = ix.parentOf(state.focus, state), holder = ix.containerOf(state.focus, state.profile);
      if (parent === PROGRAM && holder && ix.soleUnit(holder) && state.grouping === "container") return go({ ...map, level: "containers", focus: PROGRAM, selection: holder });
      return go({ ...map, level: "units", focus: parent, selection: state.focus });
    }
    if (state.level === "units") return go({ ...map, level: division(state.grouping), focus: PROGRAM, selection: state.focus === PROGRAM ? "" : state.focus });
    return go({ ...map, level: "context", focus: PROGRAM, selection: "" });
  };

  const holderOf = (id) => id === PROGRAM || !id ? "" : state.grouping === "module" ? ix.moduleOf(id) || "" : ix.kindOf(id) === "container" ? id : ix.containerOf(id, state.profile);
  // The state for a position of the scale, or the reason why it has none.
  const reach = (at) => {
    const map = { workspace: "map", impact: false }, chosen = state.selection.startsWith("link:") ? "" : state.selection, here = position(state.level);
    if (at === 0) return { ...map, level: "context", focus: PROGRAM, selection: "" };
    if (at === 1) return { ...map, level: division(state.grouping), focus: PROGRAM, selection: here > 1 ? holderOf(state.focus) : "" };
    if (at === 2) {
      if (here > 2) return { ...map, level: "units", focus: ix.parentOf(ix.unitOf(state.focus), state), selection: ix.unitOf(state.focus) };
      const holds = ["module", "container"].includes(ix.kindOf(chosen)) && !ix.soleUnit(chosen) && ix.unitsOf(chosen).length;
      return { ...map, level: "units", focus: holds ? chosen : PROGRAM, selection: "" };
    }
    const unit = ix.unitOf(state.focus) || ix.unitOf(chosen) || ix.soleUnit(chosen);
    if (at === 3) return unit ? { ...map, level: "routines", focus: unit, selection: state.level === "body" ? state.focus : chosen !== unit && ix.unitOf(chosen) === unit ? chosen : "" } : "Select a unit to show its routines.";
    const routine = state.level === "body" ? state.focus : ix.routines.has(chosen) ? chosen : state.level === "routines" && ix.routines.has(state.focus) ? state.focus : "";
    return routine ? { ...map, level: "body", focus: routine, selection: "" } : "Select a routine to show its body.";
  };

  // -------------------------------------------------------------- stage --

  // The element of a scene that is or contains an element of the model.
  const shown = (scene, id) => {
    const has = (x) => !!x && scene.nodes.some((n) => n.id === x);
    return [id, ix.unitOf(id), ix.containerOf(id, state.profile), ix.moduleOf(id), scene.level === "context" ? PROGRAM : ""].find(has) || "";
  };
  // The frame has the controls that the page contains. Without a lens switch it
  // is the reduced frame, which shows one picture and a pane for the selection.
  const full = !!$(".lenses");
  const canvas = Atlas.canvas(stage, ix, {
    context: () => ctx,
    select: (id) => { closeMenu(); select(id); },
    open: (id) => open(id),
    hover: (id, link) => readout(id, link),
    sync: shown,
    zoomIn: (id) => open(id),
    zoomOut: () => up(),
  });

  const sceneOf = (s) => {
    const scene = Atlas.scene(ix, s.level, s.focus, s), lens = lensOf(s.lens);
    if (formOf(s).whole) return scene;
    if (lens.node) for (const n of scene.nodes) attempt(`The lens ${lens.id}`, () => lens.node(n, ctx));
    if (lens.link) for (const l of scene.links) attempt(`The lens ${lens.id}`, () => lens.link(l, ctx));
    return scene;
  };

  const impactOf = (scene) => {
    if (!scene || !state.impact || !state.selection || !analysis.impact) return null;
    const result = new Map(), starts = ix.kindOf(state.selection) === "container" ? ix.unitsOf(state.selection).map((u) => u.id) : [state.selection];
    const put = (id, side, distance) => {
      for (const x of new Set([id, ix.unitOf(id), ix.moduleOf(id), ix.containerOf(id, state.profile)])) {
        const old = result.get(x);
        if (x && (!old || (old.side !== "start" && old.distance > distance))) result.set(x, { side, distance });
      }
    };
    for (const id of starts) put(id, "start", 0);
    if (ix.kindOf(state.selection) === "container") result.set(state.selection, { side: "start", distance: 0 });
    for (const id of starts) {
      const r = attempt("The impact", () => analysis.impact(ix, id));
      if (r) for (const side of ["up", "down"]) for (const [x, way] of r[side]) put(x, side, way.distance);
    }
    return result;
  };

  // The placements are kept, so that a scene looks the same when it returns.
  const plans = new Map();
  let body = null, showing = null, board = null;
  const paneWidth = () => parseInt(root.style.getPropertyValue("--pane"), 10) || 392;
  const render = (before) => {
    const s = state, moved = !before || !same(before, s, DRAWN), planned = ctx.profile.available === false;
    if (full) document.body.dataset.lens = s.lens;
    document.body.toggleAttribute("data-planned", planned);
    canvas.inset(planned ? 44 : 24);
    closeMenu();
    if (moved) show(before);
    else if (showing) fillWorkspace();
    if (canvas.scene) canvas.state(s.selection, impactOf(canvas.scene), full || !s.selection ? 0 : paneWidth());
    if (board && !moved) board.select(s.selection, paneWidth());
    frame();
    inspect();
    readout("");
    const where = s.focus === PROGRAM ? "" : ix.titleOf(s.focus);
    document.title = `${where ? `${where} - ` : ""}${model.program.name || "program"} - Program navigator`;
    if (moved && before) announce(`${LABELS[s.level]}${where ? `: ${where}` : ""}`);
    else if (s.selection && before && before.selection !== s.selection) announce(`Selected ${titled(s.selection)}`);
  };

  const show = (before) => {
    const s = state, from = before ? position(before.level) : -1, to = position(s.level);
    const pages = s.workspace !== "map" || (before && before.workspace !== "map"), turned = before && before.level === s.level && before.focus !== s.focus && !!formOf(s).page, way = !before || pages ? "same" : to > from || (turned && before.focus === PROGRAM) ? "in" : to < from || (turned && s.focus === PROGRAM) ? "out" : "same";
    let pivot = "";
    if (way === "in" && canvas.scene) {
      const cluster = canvas.clusters().map((c) => c.id).find((c) => c === s.focus || c === ix.moduleOf(s.focus) || c === ix.containerOf(s.focus, s.profile));
      pivot = [s.focus, shown(canvas.scene, s.focus), cluster || ""];
    }
    // A view of the modules zooms into the module that opens, and out of the module that closes.
    const left = turned && way !== "none" && board && board.from ? board : null;
    if (board && board.land) board.land();
    if (body) body.stop();
    body = showing = board = null;
    for (const button of document.querySelectorAll(".whole-key, .redraw-key, .export-key")) button.hidden = true;
    if (s.workspace !== "map") {
      const workspace = list(lensOf(s.lens).workspaces).find((w) => w.id === s.workspace);
      showing = { workspace, host: el("div", { class: "workspace", tabindex: -1, "data-workspace": workspace.id }) };
      canvas.page(showing.host, { way: "same" });
      return fillWorkspace();
    }
    if (s.level === "body") {
      const routine = ix.routines.get(s.focus), lens = lensOf(s.lens), notes = full && lens.body ? attempt(`The lens ${lens.id}`, () => lens.body(routine, ctx)) : null;
      body = Atlas.body(routine, ctx, notes);
      canvas.page(body.page, { way: before && before.level === "body" && before.focus === s.focus && before.workspace === "map" ? "none" : way, pivot });
      return body.arrange();
    }
    const form = formOf(s);
    if (form.page) {
      board = form.page(ctx);
      board.select(s.selection, paneWidth());
      canvas.page(board.page, { way: before && !left ? way : "none", pivot });
      for (const button of document.querySelectorAll(".redraw-key, .export-key")) button.hidden = !board.picture || (!!board.focus && button.classList.contains("redraw-key"));
      if ($(".whole-key")) $(".whole-key").hidden = !board.focus || s.focus === PROGRAM;
      board.draw();
      if (left && board.from) board.from(left, s.focus === PROGRAM ? before.focus : s.focus);
      return;
    }
    const scene = sceneOf(s);
    if (way === "out") {
      const left = before.focus === PROGRAM ? (s.level === "context" ? PROGRAM : "") : before.focus;
      pivot = [left, shown(scene, left)];
    }
    // A container of another profile moves from the container that held its unit.
    const alias = before && before.profile !== s.profile ? (id) => ix.containers.has(id) ? inProfile(id, before.profile) || ix.containerOf(list(ix.containers.get(id).units)[0], before.profile) : id : null;
    const key = [form.id, s.request, s.level, s.focus, s.profile, s.grouping, stage.clientWidth, stage.clientHeight].join(" "), known = plans.get(key);
    canvas.show(scene, form, { way: before ? way : "none", pivot, alias, plan: known, center: shown(scene, s.selection || (before ? before.focus : "")) });
    if (!known && canvas.plan) plans.set(key, canvas.plan);
  };

  const fillWorkspace = () => {
    const { workspace, host } = showing, top = host.scrollTop, left = host.scrollLeft;
    const stops = () => [...host.querySelectorAll("a, button, input, select, [tabindex]")], at = stops().indexOf(document.activeElement);
    host.replaceChildren();
    attempt(`The view ${workspace.id}`, () => workspace.render(host, ctx), () => host.append(el("div", { class: "empty" }, el("h2", {}, workspace.label), el("p", {}, "This view failed. The console states the error."))));
    host.scrollTop = top;
    host.scrollLeft = left;
    if (at >= 0 && stops()[at]) stops()[at].focus({ preventScroll: true });
  };

  // -------------------------------------------------------------- frame --

  const LABELS = { context: "System", containers: "Containers", modules: "Modules", units: "Units", routines: "Routines", body: "Body" };
  const titled = (id) => {
    if (!id.startsWith("link:")) return ix.titleOf(id);
    const [from, kind, to] = id.slice(5).split("|");
    return `${WORDS[kind] || kind} from ${ix.titleOf(from)} to ${ix.titleOf(to)}`;
  };

  // A group of radio buttons or tabs that the arrow keys move through.
  const dial = (host, items, current, choose, role = "radio") => {
    if (!host) return;
    const kept = host.contains(document.activeElement), flag = role === "tab" ? "aria-selected" : "aria-checked";
    host.replaceChildren(...items.map((it) => el("button", {
      type: "button", role, [flag]: String(it.id === current), tabindex: it.id === current ? 0 : -1, title: it.title, "data-planned": it.planned, disabled: it.disabled,
      onclick: () => choose(it.id),
    }, it.label, it.planned ? el("small", {}, "planned") : null)));
    if (kept) { const b = host.querySelector(`[${flag}="true"]`); if (b) b.focus({ preventScroll: true }); }
    host.onkeydown = (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      e.stopPropagation();
      const able = items.filter((it) => !it.disabled), at = able.findIndex((it) => it.id === current);
      choose(able[(at + step + able.length) % able.length].id);
    };
  };

  const scale = $(".scale"), index = $(".scale-index");
  const buildScale = () => {
    if (!scale) return;
    const names = ["context", division(state.grouping), "units", "routines", "body"], at = position(state.level);
    const counts = [1, state.grouping === "module" ? model.modules.length : ix.containersOf(state.profile).length, model.units.filter((u) => ix.drawn(u.id)).length, model.routines.length, 0];
    const held = scale.contains(document.activeElement);
    for (const i of scale.querySelectorAll("i")) i.remove();
    scale.querySelector("ol").replaceChildren(...names.map((name, i) => {
      const to = reach(i), off = typeof to === "string";
      return el("li", {}, el("button", {
        type: "button", "aria-current": i === at ? "step" : null, "aria-disabled": off ? "true" : null, title: off ? to : null, tabindex: i === at ? 0 : -1, onclick: () => move(i),
      }, LABELS[name], counts[i] ? el("span", { class: "scale-count" }, String(counts[i])) : null));
    }));
    for (const n of [...counts.slice(1, 4), counts[3]]) scale.insertBefore(el("i", { style: `--n:${Math.max(1, n)}` }), index);
    scale.style.setProperty("--at", at);
    if (held) scale.querySelectorAll("button")[at].focus({ preventScroll: true });
  };
  const move = (at) => {
    const to = reach(at);
    if (typeof to === "string") say(to);
    if (typeof to === "string" || (at === position(state.level) && state.workspace === "map")) return scale && scale.style.setProperty("--at", position(state.level));
    go(to);
  };
  if (scale) scale.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], buttons = [...scale.querySelectorAll("button")], at = buttons.indexOf(document.activeElement);
    if (!step || at < 0) return;
    e.preventDefault();
    e.stopPropagation();
    buttons[Math.max(0, Math.min(4, at + step))].focus();
  });
  // Follows a pointer until it is released.
  const follow = (handle, e, track, done) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const end = (v) => {
      handle.removeEventListener("pointermove", track);
      for (const type of ["pointerup", "pointercancel"]) handle.removeEventListener(type, end);
      if (done) done(v);
    };
    handle.addEventListener("pointermove", track);
    for (const type of ["pointerup", "pointercancel"]) handle.addEventListener(type, end);
  };
  if (index) index.addEventListener("pointerdown", (e) => {
    scale.classList.add("is-dragging");
    const box = scale.getBoundingClientRect(), where = (v) => Math.max(0, Math.min(4, (v.clientY - box.top) / box.height * 4));
    follow(index, e, (v) => scale.style.setProperty("--at", where(v)), (v) => {
      scale.classList.remove("is-dragging");
      if (v.type === "pointerup") move(Math.round(where(v)));
      else scale.style.setProperty("--at", position(state.level));
    });
  });

  let menu = null;
  function closeMenu() {
    if (!menu) return;
    menu.key.setAttribute("aria-expanded", "false");
    menu.host.remove();
    menu = null;
  }
  const openMenu = (key, ids, current, choose, label) => {
    if (menu && menu.key === key) return closeMenu();
    closeMenu();
    const host = el("div", { class: "menu", role: "menu" }, ids.map((id) => el("button", { type: "button", role: "menuitem", "aria-current": id === current ? "true" : null, onclick: () => { closeMenu(); choose(id); } },
      label ? label(id) : [el("span", { class: "sigil" }, ix.sigilOf(id)), Atlas.stripSigil(ix.labelOf(id))], !label && ix.kindOf(id) === "unit" && !ix.single ? el("small", {}, ix.moduleOf(id)) : null)));
    const r = key.getBoundingClientRect();
    host.style.left = `${Math.max(8, r.left - 40)}px`;
    host.style.top = `${r.bottom + 8}px`;
    host.addEventListener("keydown", (e) => {
      const items = [...host.querySelectorAll("button")], at = items.indexOf(document.activeElement), step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      e.stopPropagation();
      if (step) items[(at + step + items.length) % items.length].focus();
      else if (e.key === "Escape") { closeMenu(); key.focus(); }
      else return;
      e.preventDefault();
    });
    document.body.append(host);
    menu = { key, host };
    key.setAttribute("aria-expanded", "true");
    (host.querySelector("[aria-current]") || host.querySelector("button")).focus();
  };
  document.addEventListener("pointerdown", (e) => { if (menu && !menu.host.contains(e.target) && !menu.key.contains(e.target)) closeMenu(); });

  // The line below the picture calls one entry of the program with inputs.
  const caller = Atlas.call(Atlas.forms.some((f) => f.id === "loom") ? $(".call") : null, ix, (id) => { if (requestsOf(formOf({ ...state, level: "units" })).length > 1) go({ level: "units", focus: PROGRAM, selection: "", workspace: "map", impact: false, request: id }); });

  // The path of a form that shows the whole program: the program, the request
  // that the form shows, and the routine whose body is open.
  const wholePath = () => {
    const items = requestsOf(formOf({ ...state, level: "units" })), at = items.find((r) => r.id === state.request), isBody = state.level === "body";
    const crumb = (label, patch) => patch ? el("a", { href: address(settled({ ...state, ...patch })), onclick: (e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go(patch); } }, label) : el("span", { "aria-current": "page" }, label);
    const home = { level: "units", focus: PROGRAM, selection: "", workspace: "map", impact: false };
    const choose = items.length ? el("button", { type: "button", class: "crumb-more", "aria-haspopup": "menu", "aria-expanded": "false", "aria-label": "Requests", title: "Requests", onclick: (e) => openMenu(e.currentTarget, ["", ...items.map((r) => r.id)], state.request, (id) => go({ ...home, request: id }), (id) => id ? items.find((r) => r.id === id).label : "whole program") }) : null;
    // The module of the page, with the way to the other modules.
    const module = ix.single || !Atlas.forms.some((f) => f.id === state.form && f.focuses) ? "" : isBody ? ix.moduleOf(state.focus) : state.focus === PROGRAM ? "" : state.focus;
    const modules = module ? el("button", { type: "button", class: "crumb-more", "aria-haspopup": "menu", "aria-expanded": "false", "aria-label": "Other modules", title: "Other modules", onclick: (e) => openMenu(e.currentTarget, model.modules.map((m) => m.id), module, (id) => go({ ...home, focus: id })) }) : null;
    return [
      el("li", {}, crumb(model.program.name || "program", isBody || at || module ? { ...home, request: "" } : null), at ? null : choose),
      module ? el("li", {}, crumb(ix.labelOf(module), isBody ? { ...home, focus: module } : null), modules) : null,
      at ? el("li", {}, crumb(at.label, isBody ? { ...home, request: at.id } : null), choose) : null,
      isBody ? el("li", {}, crumb(ix.titleOf(state.focus))) : null,
    ].filter(Boolean);
  };
  const crumbs = () => {
    if (isWhole()) {
      caller.show(state.level !== "body" && state.form === "loom");
      return $(".trail ol").replaceChildren(...wholePath());
    }
    const path = Atlas.path(ix, state.level, state.focus, state), whole = state.focus === PROGRAM && state.level !== "context", last = path.length - (whole ? 0 : 1);
    const items = path.map((id, i) => {
      const inBody = state.level === "body" && i === last, holder = ["module", "container"].includes(ix.kindOf(id)), sigil = ix.sigilOf(id), title = Atlas.stripSigil(ix.labelOf(id));
      const mark = sigil && sigil !== "R" ? el("span", { class: AFTER.includes(sigil) ? "sigil is-after" : "sigil" }, sigil) : null, parts = AFTER.includes(sigil) ? [title, mark] : [mark, title];
      const target = i === 0 ? { level: "context", focus: PROGRAM } : holder ? { level: "units", focus: id } : { level: "routines", focus: id };
      const jump = { ...target, selection: i && path[i + 1] ? path[i + 1] : "", impact: false, workspace: holder ? state.workspace : "map" };
      const others = i === 0 ? [] : Atlas.siblings(ix, inBody ? "body" : "", id, state);
      return el("li", {},
        i === last ? el("span", { "aria-current": "page" }, parts) : el("a", { href: address(settled({ ...state, ...jump })), onclick: (e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go(jump); } }, parts),
        others.length > 1 ? el("button", { type: "button", class: "crumb-more", "aria-haspopup": "menu", "aria-expanded": "false", "aria-label": `Other elements beside ${title}`, onclick: (e) => openMenu(e.currentTarget, others, id, (x) => {
          if (inBody) go({ level: "body", focus: x, selection: "", workspace: "map", impact: false });
          else if (state.workspace !== "map" && holder) go({ focus: x, selection: "" });
          else open(x);
        }) }) : null);
    });
    if (whole) items.push(el("li", {}, el("span", { "aria-current": "page" }, LABELS[state.level].toLowerCase())));
    $(".trail ol").replaceChildren(...items);
  };

  const sample = (s) => {
    if (s && s.nodeType) return s;
    if (WORDS[s]) return el("i", { class: "sample", "data-kind": s });
    return s ? el("span", { class: "sigil" }, String(s)) : null;
  };
  const frame = () => {
    const lens = lensOf(state.lens), forms = formsAt(state.level), onMap = state.workspace === "map";
    crumbs();
    dial($(".lenses"), lenses.map((l) => ({ id: l.id, label: l.label, title: l.question })), state.lens, (id) => go({ lens: id }));
    dial($(".workspaces"), [{ id: "map", label: state.level === "body" ? "Body" : "Map" }, ...list(lens.workspaces)], state.workspace, (id) => go({ workspace: id }), "tab");
    dial($(".profiles"), model.profiles.map((p) => ({ id: p.id, label: p.label, planned: p.available === false, title: p.summary })), state.profile, (id) => go({ profile: id }));
    dial($(".grouping"), [
      { id: "container", label: "Containers", title: "Divide the units by the containers of the profile" },
      { id: "module", label: "Modules", title: ix.single ? "The program has one module." : "Divide the units by module", disabled: ix.single },
    ], state.grouping, (id) => go({ grouping: id }));
    if (full) $(".grouping").hidden = !onMap || position(state.level) > 2 || state.level === "context";
    dial($(".forms"), forms.map((f) => ({ id: f.id, label: f.label })), (formOf(state) || {}).id, (id) => go({ form: id }));
    const views = full ? [] : Atlas.forms.filter((f) => f.whole);
    dial($(".view-dial"), views.map((f) => ({ id: f.id, label: f.label })), state.form, (id) => go({ form: id, level: "units", focus: PROGRAM, selection: "", request: "" }));
    if ($(".view-dial")) $(".view-dial").hidden = views.length < 2;
    if ($(".forms")) $(".forms").hidden = !onMap || forms.length < 2;
    buildScale();
    const planned = ctx.profile.available === false, note = $(".profile-note");
    if (note) note.hidden = !planned || !onMap || state.level === "body";
    if (note) note.textContent = planned ? "The compiler does not build this target yet. The layout follows the current direction of the platform." : "";
    $(".pane").hidden = !full && !state.selection;
    if (!full) return;
    const key = $(".impact-key"), can = !!analysis.impact && !!state.selection && !state.selection.startsWith("link:") && ix.kindOf(state.selection) !== "platform";
    key.setAttribute("aria-pressed", String(state.impact));
    key.disabled = !can;
    key.title = can ? "Show what a change to the selection can affect" : "Select an element to show what a change to it can affect";
    // The map explains only the kinds of link that it shows.
    const kinds = canvas.scene ? new Set(canvas.scene.links.map((l) => ({ consume: "publish", read: "query" }[l.kind] || l.kind))) : null;
    const legend = list(lens.legend).filter((x) => !kinds || !WORDS[x.sample] || kinds.has(x.sample)).map((x) => el("span", { title: x.text }, sample(x.sample), x.text));
    if (canvas.scene && canvas.scene.grouping !== "module" && canvas.scene.links.some((l) => l.crosses)) legend.push(el("span", {}, el("i", { class: "sample", "data-crosses": true }), "crosses the network"));
    $(".legend").replaceChildren(...legend);
  };

  const size = () => [["module", model.modules.length], ["unit", model.units.filter((u) => ix.drawn(u.id)).length], ["routine", model.routines.length]].map(([what, n]) => Atlas.plural(n, what)).join(", ");
  let held = "";
  function readout(id, link) {
    const host = $(".readout");
    if (!host || (held && !id)) return;
    held = "";
    const put = (text, note) => host.replaceChildren(el("span", {}, text), el("span", { class: "readout-note" }, note || ""));
    if (link) return put(`${ix.titleOf(link.from)} -> ${ix.titleOf(link.to)}`, `${WORDS[link.kind] || link.kind}${link.count > 1 ? `, ${link.count} places` : ""}`);
    const at = id || (state.selection && !state.selection.startsWith("link:") ? state.selection : state.focus);
    if (at === PROGRAM) return put(model.program.name || "program", size());
    const unit = ix.units.get(at), r = ix.routines.get(at), c = ix.containers.get(at), { span } = r || unit || ix.events.get(at) || ix.declarations.get(at) || {};
    put(r && r.signature ? r.signature : ix.titleOf(at), [unit ? UNIT[unit.kind] : r ? r.kind : c ? c.form || c.kind : ix.kindOf(at), ix.placeOf(span)].filter(Boolean).join("  "));
  }
  function say(text) {
    announce(text);
    held = text;
    const host = $(".readout, .notice");
    host.hidden = false;
    host.replaceChildren(el("span", {}, text));
    clearTimeout(say.timer);
    say.timer = setTimeout(() => { if (held !== text) return; held = ""; if (full) readout(""); else host.hidden = true; }, 3200);
  }

  // --------------------------------------------------------------- pane --

  const heading = (id) => {
    const sigil = ix.sigilOf(id), title = Atlas.stripSigil(ix.titleOf(id)).replace(/!$/, ""), mark = sigil && sigil !== "R" ? el("span", { class: "sigil" }, sigil) : null;
    return el("h2", {}, AFTER.includes(sigil) ? [title, mark] : [mark, title]);
  };
  const refs = (label, items) => items.length ? [el("h3", {}, label, el("output", {}, String(items.length))), el("ul", { class: "refs" }, items.map(([id, kind, aside]) => el("li", {}, kind ? el("i", { class: "sample", "data-kind": kind, "data-target": kind === "call" ? Atlas.targetOf(ix, id) : null }) : null, ref(id), aside ? el("span", { class: "aside" }, aside) : null)))] : [];
  const where = (...parts) => el("p", { class: "where" }, parts.filter(Boolean).join(", "));
  const facts = (rows) => rows.some(([, v]) => v) ? el("dl", { class: "facts" }, rows.filter(([, v]) => v).map(([k, v]) => [el("dt", {}, k), el("dd", {}, v)])) : null;
  const doc = (text) => text ? el("p", { class: "doc" }, text) : null;

  // The heading of an element, above what the lens states about it.
  const introduce = (id) => {
    const at = id || PROGRAM, unit = ix.units.get(at), r = ix.routines.get(at), c = ix.containers.get(at), { span, kind } = ix.events.get(at) || ix.declarations.get(at) || ix.errors.get(at) || {};
    const place = ix.single || !ix.moduleOf(at) || ix.kindOf(at) === "module" ? "" : `in ${ix.moduleOf(at)}`;
    if (r && !unit) return [heading(at), where(r.kind, place, ix.placeOf(r.span)), el("p", { class: "sig" }, r.signature), doc(r.comment)];
    if (unit) return [heading(at), where(UNIT[unit.kind], place, ix.placeOf(unit.span)), doc(unit.comment)];
    if (c) return [heading(at), where(c.form || c.kind, c.scaling)];
    if (at === PROGRAM) return [heading(at), where(size()), doc(lensOf(state.lens).question)];
    if (ix.kindOf(at) === "platform") return [heading(at), where("outside the program")];
    return [heading(at), where(kind || ix.kindOf(at), place, ix.placeOf(span))];
  };

  // The description of an element for a lens that does not supply one.
  const describe = (id) => {
    const out = document.createDocumentFragment(), put = (...x) => x.flat(3).forEach((c) => { if (c) out.append(c); });
    const unique = (items) => [...new Map(items.map((x) => [`${x[0]} ${x[1]}`, x])).values()], drawn = (units) => units.filter((u) => ix.drawn(u.id));
    const kind = id ? ix.kindOf(id) : "program";
    if (kind === "program") {
      put(el("h3", {}, ctx.profile.label), el("p", {}, ctx.profile.summary));
      put(refs("Containers", ix.containersOf(state.profile).map((c) => [c.id, "", c.form])), refs("Modules", model.modules.map((m) => [m.id, "", ""])));
    } else if (kind === "module") {
      put(refs("Depends on", list(ix.modules.get(id).dependsOn).map((x) => [x])), refs("Used by", model.modules.filter((x) => list(x.dependsOn).includes(id)).map((x) => [x.id])));
      put(refs("Units", drawn(ix.unitsOf(id)).filter((u) => u.kind !== "entry").map((u) => [u.id, "", UNIT[u.kind]])));
    } else if (kind === "container") {
      const c = ix.containers.get(id);
      put(refs("Units", drawn(ix.unitsOf(id)).map((u) => [u.id, "", ix.moduleOf(u.id)])), refs("Uses", list(c.uses).map((x) => [x])));
    } else if (kind === "unit") {
      const u = ix.units.get(id), links = ix.links("units", id, state.profile);
      if (list(u.fields).length) put(el("h3", {}, "Fields"), el("table", { class: "grid" }, el("tbody", {}, u.fields.map((f) => el("tr", {}, el("td", {}, f.label), el("td", {}, f.type), el("td", {}, [f.key && "key", f.unique && "unique"].filter(Boolean).join(", ")))))));
      put(refs("Events", list(u.events).map((e) => [`${id}${e.label}`])), refs("Routines", ix.routinesOf(id).map((r) => [r.id, "", r.published ? "published" : ""])));
      if (u.kind === "changes") put(refs("Changes of", [[u.entity]]), refs("Consumed by", unique(ix.out(id).map((e) => [e.to, "changes"]))));
      put(refs("Used by", links.filter((l) => l.to === id).map((l) => [l.from, l.kind])), refs("Uses", links.filter((l) => l.from === id).map((l) => [l.to, l.kind])));
    } else if (kind === "routine") {
      const r = ix.routines.get(id), kindOf = (e) => (ix.flow(e) || { kind: "read" }).kind;
      put(facts(list(ix.routes.get(id)).map((x) => [x.external ? "route" : "internal route", el("code", {}, x.path)])));
      put(refs("Used by", unique(ix.in(id).map((e) => [e.from, kindOf(e)]))), refs("Uses", unique(ix.out(id).map((e) => [e.to, kindOf(e)]))));
      if (list(r.raises).length) put(el("h3", {}, "Errors", el("output", {}, String(r.raises.length))), el("p", { class: "err" }, r.raises.join(" ")));
    } else if (kind === "event") {
      const e = ix.events.get(id);
      put(refs("Published by", unique(ix.in(e.unit).filter((x) => x.event === e.label).map((x) => [x.from, "publish"]))), refs("Consumed by", unique(ix.out(e.unit).filter((x) => !x.event || x.event === e.label).map((x) => [x.to, "consume"]))));
      put(Atlas.source(e.span));
    } else if (kind === "declaration") {
      const d = ix.declarations.get(id);
      put(facts([["reach", d.reach]]), refs("Used by", unique(ix.uses(id).map((r) => [r.from, "", r.role]))), Atlas.source(d.span));
    } else if (kind === "error") {
      const e = ix.errors.get(id);
      put(facts([["HTTP status", e.status ? String(e.status) : ""]]), Atlas.source(e.span));
      put(refs("Raised by", model.routines.filter((r) => list(r.raises).includes(e.label)).map((r) => [r.id])));
    } else if (kind === "platform") {
      const near = canvas.scene ? canvas.scene.links.filter((l) => l.from === id || l.to === id) : [];
      put(refs("Related elements", near.map((l) => [l.from === id ? l.to : l.from, l.kind, l.count > 1 ? String(l.count) : ""])));
    }
    return out;
  };
  const describeLink = (id) => {
    const [from, kind, to] = id.slice(5).split("|"), link = canvas.scene && canvas.scene.links.find((l) => Atlas.linkId(l) === id), word = WORDS[kind] || kind;
    const uses = list(link && link.edges).map((e) => ix.edges[e]).filter(Boolean);
    return [el("h2", {}, word[0].toUpperCase() + word.slice(1)), facts([["from", ref(from)], ["to", ref(to)], ["note", link && link.note]]),
      ...(uses.length ? [el("h3", {}, "Places", el("output", {}, String(uses.length))), el("ul", { class: "refs" }, uses.map((e) => el("li", {}, ref(e.from), el("span", { class: "aside" }, ix.placeOf(e.span)))))] : [])];
  };

  const inspect = () => {
    const host = $(".pane-body"), lens = lensOf(state.lens), id = state.selection || (state.focus === PROGRAM ? null : state.focus), held = host.contains(document.activeElement);
    const isLink = !!id && id.startsWith("link:"), own = full && lens.inspect && !isLink && ix.kindOf(id) !== "platform" ? attempt(`The lens ${lens.id}`, () => lens.inspect(id, ctx)) : null;
    const safely = (run) => attempt("The inspector", run, () => el("p", {}, "The inspector failed. The console states the error."));
    const parts = isLink ? [safely(() => describeLink(id))] : [safely(() => introduce(id)), own && own.childNodes && own.childNodes.length ? own : safely(() => describe(id)), !full && state.level !== "body" && ix.routines.has(id) ? el("p", {}, el("button", { type: "button", class: "jump", onclick: () => open(id) }, "Show the body")) : null];
    host.replaceChildren(...parts.flat().filter(Boolean));
    host.scrollTop = 0;
    if (held) host.focus({ preventScroll: true });
  };

  const root = $(".frame"), pane = $(".pane"), grip = $(".pane-grip");
  const widen = (w) => {
    const most = Math.round(window.innerWidth * 0.6), width = Math.round(Math.max(280, Math.min(most, w)));
    root.style.setProperty("--pane", `${width}px`);
    grip.setAttribute("aria-valuenow", width);
    grip.setAttribute("aria-valuemin", 280);
    grip.setAttribute("aria-valuemax", most);
    store.set("pane", width);
  };
  const fold = (closed) => {
    if (!full) return closed && select("");
    root.classList.toggle("is-paneless", closed);
    store.set("paneless", closed ? "1" : "");
  };
  $(".pane-body").tabIndex = -1;
  pane.append(el("button", { class: "pane-close", type: "button", "aria-label": "Hide the inspector", title: "Hide the inspector (H)", onclick: () => fold(true) }));
  if (full) stage.append(el("button", { class: "pane-open", type: "button", "aria-label": "Show the inspector", title: "Show the inspector (H)", onclick: () => fold(false) }));
  if (Number(store.get("pane"))) widen(Number(store.get("pane")));
  else grip.setAttribute("aria-valuenow", 392);
  if (full && (store.get("paneless") || window.innerWidth < 720)) root.classList.add("is-paneless");
  grip.addEventListener("pointerdown", (e) => follow(grip, e, (v) => widen(window.innerWidth - v.clientX)));
  grip.addEventListener("dblclick", () => fold(true));
  grip.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: 24, ArrowRight: -24 }[e.key];
    if (e.key === "Enter") fold(true);
    else if (step) widen(pane.getBoundingClientRect().width + step);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  // ------------------------------------------------------------- finder --

  let targets = null;
  const collect = () => {
    const all = [], seen = new Set();
    const add = (id, label, what, module, rank, route) => {
      const key = `${label} ${module} ${what}`;
      if (seen.has(key)) return;
      seen.add(key);
      all.push({ id, label, what, module, rank, route, sigil: route ? "->" : ix.sigilOf(id) });
    };
    for (const m of ix.single ? [] : model.modules) add(m.id, m.label || m.id, "module", "", 0);
    for (const u of model.units) if (ix.drawn(u.id)) add(u.id, u.kind === "queries" ? (ix.single ? "queries" : `queries of ${u.module}`) : Atlas.stripSigil(ix.titleOf(u.id)), UNIT[u.kind], u.module, 1);
    for (const r of model.routines) if (!ix.units.has(r.id)) add(r.id, Atlas.stripSigil(ix.titleOf(r.id)), r.kind === "service" || r.kind === "entity" ? "method" : r.kind, ix.moduleOf(r.id), 2);
    for (const [id, e] of ix.events) add(id, ix.titleOf(id), "event", ix.units.get(e.unit).module, 3);
    for (const u of model.units) if (u.kind === "changes") add(u.id, ix.titleOf(u.id), "change stream", u.module, 4);
    for (const r of model.routes) add(r.routine, r.path, r.external ? "route" : "internal route", ix.moduleOf(r.routine), 3, true);
    for (const e of model.errors) add(e.id, e.label.replace(/!$/, ""), "error", e.module || "", 4);
    for (const d of model.declarations) if (["struct", "enum", "sum", "distinct", "alias", "constant", "contract"].includes(d.kind)) add(d.id, d.label, d.kind, d.module, 4);
    return all;
  };
  // Scores a subsequence match, with more for runs and for starts of words.
  const match = (query, text) => {
    const q = query.toLowerCase(), t = text.toLowerCase(), whole = t.indexOf(q);
    if (whole >= 0) return { score: 100 - whole * 0.5 - (t.length - q.length) * 0.3 + (whole === 0 || /\W/.test(t[whole - 1]) ? 30 : 0), at: [...q].map((_, i) => whole + i) };
    const at = [];
    let score = 0;
    for (let i = 0, from = 0; i < q.length; i++) {
      if (q[i] === " ") continue;
      const found = t.indexOf(q[i], from);
      if (found < 0) return null;
      const start = found === 0 || /[\W_]/.test(t[found - 1]) || (/[A-Z]/.test(text[found]) && /[a-z]/.test(text[found - 1]));
      score += 4 + (start ? 9 : 0) + (at.length && found === at[at.length - 1] + 1 ? 7 : 0) - Math.min(4, (found - from) * 0.3);
      at.push(found);
      from = found + 1;
    }
    return { score: score - t.length * 0.1, at };
  };
  const dialog = (label, ...children) => {
    const d = el("dialog", { class: "palette", "aria-label": label }, children), before = document.activeElement;
    d.addEventListener("click", (e) => { const r = d.getBoundingClientRect(); if (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close(); });
    d.addEventListener("close", () => { d.remove(); if (before && before.isConnected && !d.chosen) before.focus({ preventScroll: true }); });
    d.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); d.close(); } });
    document.body.append(d);
    d.showModal();
    return d;
  };
  const find = () => {
    if ($("dialog.palette")) return;
    closeMenu();
    targets = targets || collect();
    const results = el("ol", { id: "found", role: "listbox", "aria-label": "Results" });
    const input = el("input", { type: "text", placeholder: "Find an element", "aria-label": "Find an element", role: "combobox", "aria-expanded": "true", "aria-controls": "found", autocomplete: "off", spellcheck: "false", autocapitalize: "off" });
    const d = dialog("Find", input, results, full ? null : el("p", { class: "where" }, "The key ? shows the legend and the keys."));
    let found = [], at = 0;
    const choose = (t) => {
      if (!t) return;
      d.chosen = true;
      d.close();
      if (t.route && requestsOf(formOf({ ...state, level: "units" })).some((r) => r.id === t.id)) go({ level: "units", focus: PROGRAM, request: t.id, selection: "", workspace: "map", impact: false });
      else if (t.route) go({ level: "body", focus: t.id, selection: "", workspace: "map", impact: false });
      else if (ix.kindOf(t.id) === "error" || !open(t.id)) select(t.id);
    };
    const point = (to) => {
      at = Math.max(0, Math.min(found.length - 1, to));
      [...results.children].forEach((li, i) => { li.setAttribute("aria-selected", String(i === at && !!found.length)); if (i === at) li.scrollIntoView({ block: "nearest" }); });
      if (found.length) input.setAttribute("aria-activedescendant", `found-${at}`);
      else input.removeAttribute("aria-activedescendant");
    };
    const search = () => {
      const q = input.value.trim().replace(/^[@$%]|~>$|\(\)$|::$/g, "");
      found = !q ? targets.filter((t) => t.rank < 2).slice(0, 40).map((t) => ({ t, at: [] }))
        : targets.map((t) => {
          const m = match(q, t.label), wide = m ? null : match(q, `${t.module} ${t.label} ${t.what}`);
          return m ? { t, at: m.at, score: m.score - t.rank } : wide ? { t, at: [], score: wide.score - 40 - t.rank } : null;
        }).filter(Boolean).sort((a, b) => b.score - a.score || a.t.label.localeCompare(b.t.label)).slice(0, 40);
      results.replaceChildren(...(found.length ? found.map(({ t, at: hit }, i) => {
        const label = el("span", { class: "label" });
        for (let k = 0; k < t.label.length;) {
          let end = k + 1;
          while (end < t.label.length && hit.includes(end) === hit.includes(k)) end++;
          label.append(hit.includes(k) ? el("mark", {}, t.label.slice(k, end)) : t.label.slice(k, end));
          k = end;
        }
        return el("li", { role: "option", id: `found-${i}`, onclick: () => choose(t), onpointermove: () => { if (at !== i) point(i); } }, el("span", { class: "sigil" }, t.sigil), label, el("span", { class: "where" }, [t.what, ix.single ? "" : t.module].filter(Boolean).join(" in ")));
      }) : [el("li", { "aria-disabled": "true" }, el("span", {}), el("span", { class: "label" }, "No element matches."))]));
      point(0);
    };
    input.addEventListener("input", search);
    input.addEventListener("keydown", (e) => {
      const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
      if (step) { e.preventDefault(); point(at + step); }
      if (e.key === "Enter") { e.preventDefault(); choose(found[at] && found[at].t); }
    });
    search();
    input.focus();
  };
  $(".finder").addEventListener("click", find);
  // The map of the modules has two actions. A drawing can take some seconds, so the button changes before the work starts.
  const action = (selector, busy, work) => $(selector).addEventListener("click", async (e) => {
    const button = e.currentTarget, label = button.textContent;
    button.disabled = true;
    button.textContent = busy;
    try {
      await new Promise((painted) => { requestAnimationFrame(() => setTimeout(painted)); setTimeout(painted, 200); });
      if (board) announce(await work(board));
    } catch (error) {
      announce(`${label} failed: ${error.message}`);
      button.title = `${label} failed: ${error.message}`;
      console.error(error);
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  });
  $(".whole-key").addEventListener("click", () => go({ level: "units", focus: PROGRAM, selection: "", workspace: "map", impact: false }));
  action(".redraw-key", "Drawing", (map) => { map.redraw(); return "The map is arranged again"; });
  action(".export-key", "Exporting", async (map) => {
    const link = el("a", { href: URL.createObjectURL(new Blob([await map.picture()], { type: "image/svg+xml" })), download: `${(map.title || "program").replace(/[^\w.-]+/g, "-")}.svg` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    return `Saved ${link.download}`;
  });

  const help = () => {
    if ($("dialog.palette")) return;
    const rows = [
      ["Click", "Select an element or a link"], ["Double click, Enter", "Open the element"], ["Escape", "Clear the selection, then go up one level"], ["Arrow keys", "Move along the links"], ...(full ? [["1 to 5", "Go to a level"]] : []),
      ...(full ? lenses : []).map((l) => [l.id[0].toUpperCase(), `Lens: ${l.label}`]),
      ["F", "Fit the map to the stage"], ["+  -", "Zoom in and out"], ...(full ? [["P", "Next profile"], ["I", "Show the impact of a change"], ["G", "Divide by container or by module"], ["H", "Hide or show the inspector"]] : []), ...(full && Atlas.forms.length > 1 ? [["V", "Next form of the map"]] : []),
      ["/  Command K", "Find an element"], ["?", "Show the keys"],
    ];
    const form = formOf({ ...state, level: state.level === "body" ? "routines" : state.level }) || Atlas.forms[0], own = form.legend && attempt(`The form ${form.id}`, () => form.legend(ix, el));
    const legend = own || structure.legend.map((x) => el("span", {}, sample(x.sample), x.text));
    dialog("Legend and keys", full ? null : [el("h2", {}, "Legend"), el("div", { class: "legend is-listed" }, legend)], el("h2", {}, "Keys"), el("dl", { class: "keys", tabindex: 0 }, rows.map(([k, text]) => [el("dt", {}, k), el("dd", {}, text)])), el("p", { class: "where" }, "Zoom into an element to open it, and zoom out to go up. Drag or scroll to move the map."));
  };
  if (full) $(".help-key").addEventListener("click", help);
  const toggleImpact = () => {
    if ($(".impact-key").disabled && !state.impact) return say("Select an element to show what a change to it can affect.");
    go({ impact: !state.impact });
  };
  if (full) $(".impact-key").addEventListener("click", toggleImpact);
  if ($(".mark").getAttribute("href").startsWith("#")) $(".mark").addEventListener("click", (e) => { e.preventDefault(); go({ level: "context", focus: PROGRAM, selection: "", workspace: "map", impact: false }); });

  // --------------------------------------------------------------- keys --

  const next = (ids, id) => ids[(ids.indexOf(id) + 1) % ids.length];
  window.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); return find(); }
    if (e.metaKey || e.ctrlKey || e.altKey || $("dialog[open]")) return;
    const near = (s) => e.target.closest && e.target.closest(s);
    if (near("input, textarea, select, [contenteditable]")) return;
    const node = near(".stage [data-id]"), at = node && !near("a, button") ? node.dataset.id : "", scene = canvas.scene;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key, way = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" }[key];
    if (key === "Escape") {
      if (menu) closeMenu();
      else if (state.impact) go({ impact: false });
      else if (state.selection) select("");
      else if (state.workspace !== "map") go({ workspace: "map" });
      else up();
    } else if (key === "Enter" || key === " ") {
      if (at && key === " ") select(at);
      else if (at) open(at);
      else if (near("a, button, [role=separator]") || key === " " || !state.selection || state.selection.startsWith("link:")) return;
      else open(state.selection);
    } else if (way) {
      if (!scene || near(".pane, .workspace")) return;
      const from = at || (state.selection ? shown(scene, state.selection) : ""), to = from ? canvas.step(from, way) : (scene.nodes.find((n) => n.role === "part") || {}).id;
      if (to) {
        select(to);
        canvas.reveal(to);
        canvas.focus(to);
      }
    } else if (key === "f" || key === "0") canvas.fit(true);
    else if (key === "+" || key === "=") canvas.zoom(1.25);
    else if (key === "-" || key === "_") canvas.zoom(0.8);
    else if ((key === "." || key === ",") && Atlas.loom.view()) Atlas.loom.view().stepBy(key === "." ? 1 : -1);
    else if (key === "/") find();
    else if (key === "?") help();
    else if (!full) return;
    else if (key === "p") { go({ profile: next(model.profiles.map((p) => p.id), state.profile) }); announce(`Profile: ${ctx.profile.label}`); }
    else if (/^[1-5]$/.test(key)) move(Number(key) - 1);
    else if (key === "i") toggleImpact();
    else if (key === "h") fold(!root.classList.contains("is-paneless"));
    else if (key === "v") { const forms = formsAt(state.level).map((f) => f.id); if (forms.length > 1) go({ form: next(forms, formOf(state).id) }); }
    else if (key === "g") { if (ix.single) say("The program has one module."); else go({ grouping: state.grouping === "module" ? "container" : "module" }); }
    else {
      const lens = lenses.find((l) => l.id[0] === key);
      if (!lens) return;
      go({ lens: lens.id });
    }
    e.preventDefault();
  });

  let wait = 0, opened = false;
  new ResizeObserver(() => {
    if (!opened || !canvas.changed()) return;
    if (board) { clearTimeout(wait); board.fit(); wait = setTimeout(() => { if (board) board.draw(); }, 220); return; }
    if (canvas.scene && !canvas.view.moved) canvas.fit(false);
    clearTimeout(wait);
    // The placement is computed again for the new size of the stage.
    wait = setTimeout(() => {
      if (!canvas.scene || canvas.view.moved) return;
      const scene = sceneOf(state);
      canvas.show(scene, formOf(state), { way: formOf(state).whole ? "none" : "same", center: shown(scene, state.selection) });
      canvas.state(state.selection, impactOf(scene));
    }, 220);
  }).observe(stage);

  restyle = () => canvas.restyle();
  Atlas.fontsReady().then(() => {
    state = parse(location.hash) || settled(state);
    if (!ix.single) groupings.set(state.lens, state.grouping);
    attempt("The address", () => history.replaceState(null, "", address(state)));
    opened = true;
    canvas.changed();
    render(null);
  });
})();
