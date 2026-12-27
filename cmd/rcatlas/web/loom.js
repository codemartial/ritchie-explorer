// Draws the program as a loom: a row for each element, a vertical line for each relation, and causal order as the axis.
// Zoom opens a module into its units, a routine into its statements, and the statements into the source.
(() => {
  "use strict";
  const F = Atlas.kit, col = F.col, clamp = F.clamp, lerp = F.lerp, ease = F.ease;
  // The sizes and the distances in pixels. Text keeps its size at every zoom.
  const REST = 16, LABEL = 16, CODE = 13.5, LINE = 20, ROW = 50, DEEP = 4, TOP = 52, LEFT = 30, RIGHT = 34;
  const RANK = { entry: 0, service: 1, entity: 2, stream: 3, queries: 4 };
  const TOKEN = { "t-kw": "t-kw", "t-ty": "t-ty", "t-sv": "t-ty", "t-en": "t-ty", "t-er": "t-er", "t-st": "t-st", "t-nu": "t-nu", "t-co": "t-co", "t-fn": "t-fn" };
  const KIND = { call: "call", message: "message", publish: "publish", consume: "publish", changes: "changes", store: "store", query: "query", read: "query" };
  const WORD = { call: "call", message: "message", publish: "event", changes: "changes of an entity", store: "entity", query: "query", commit: "the entity is stored", network: "crosses the network" };
  const codeWidth = () => F.measure("0", F.font.mono(CODE)), labelFont = F.font.text(LABEL);
  const bracketOf = (ix, id, profile) => { const c = profile === "monolith" ? null : ix.containers.get(ix.containerOf(id, profile)); return c && ix.soleUnit(c.id) ? c.kind : ""; };
  const crosses = (ix, a, b, profile) => { const x = ix.containerOf(a, profile), y = ix.containerOf(b, profile); return profile !== "monolith" && (a === "~http" || (!!x && !!y && x !== y)); };

  // ---- The program ----
  const programs = new WeakMap(), ALL = "*", FULL = "";
  // `entry` is one request, ALL for every request, or FULL for the requests and the start of the program, which decides the order of the rows.
  const program = (ix, entry) => {
    if (!programs.has(ix)) programs.set(ix, new Map());
    const cache = programs.get(ix), all = entry === FULL ? null : program(ix, FULL);
    if (cache.has(entry)) return cache.get(entry);
    const routes = entry === ALL && all.entries.some((e) => e.kind !== "main"), w = Atlas.weave(ix, entry === FULL ? null : entry === ALL ? (e) => !routes || e.kind !== "main" : (e) => e.id === entry), units = ix.model.units.filter((u) => ix.drawn(u.id)), byId = new Map(units.map((u) => [u.id, u])), group = new Map();
    // The groups are the modules. In a program with one module, a group is a service with the elements that it uses first.
    for (const u of units) if (!ix.single) group.set(u.id, u.module); else if (u.kind === "service" || u.kind === "entry") group.set(u.id, u.id);
    if (ix.single) { for (let k = 0; k < 6; k++) for (const s of w.steps) if (byId.has(s.from) && byId.has(s.to) && group.has(s.from) && !group.has(s.to)) group.set(s.to, group.get(s.from)); for (const u of units) if (!group.has(u.id)) group.set(u.id, u.id); }
    if (all) for (const [u, g] of all.group) group.set(u, g);
    const order = all ? null : Atlas.loom.order({ units, steps: w.steps, groupOf: (u) => group.get(u.id), rank: (u) => RANK[u.kind] });
    const used = new Set(w.steps.flatMap((s) => [s.from, s.to])), groups = all ? all.groups.map((g) => ({ ...g, used: g.units.some((u) => used.has(u) || (entry === ALL && byId.get(u).kind !== "entry")) })) : order.groups.map((id) => ({ id, units: order.units.filter((u) => group.get(u) === id) }));
    // The cause of a step is the step that started the routine to which its statement belongs.
    const started = new Map();
    for (const [id, r] of w.expanded) started.set(id, r.origin ? r.origin.i : r.step.i);
    const kids = w.steps.map(() => []);
    for (const s of w.steps) {
      let cause = s.by ? s.by.i : s.via && started.has(s.via.from) ? started.get(s.via.from) : -1;
      if (cause < 0 && !s.entry) { const r = w.runs.filter((r) => r.first < s.i && s.i <= r.last && r.unit === (s.kind === "changes" ? s.to : s.from)).pop(); if (r) cause = r.origin ? r.origin.i : r.step.i; }
      // The data of a query that another query reads has that read as its cause.
      if (cause < 0 && s.kind === "changes") for (let i = s.i - 1; i >= 0 && cause < 0; i--) if (w.steps[i].kind === "read" && w.steps[i].to === s.to) cause = i;
      s.cause = cause;
      if (cause >= 0 && cause !== s.i) kids[cause].push(s.i);
      s.host = s.via && w.expanded.get(s.via.from) || null;
    }
    const effects = (seeds) => { const seen = new Set(), queue = [...seeds]; while (queue.length) { const i = queue.pop(); if (seen.has(i)) continue; seen.add(i); queue.push(...kids[i]); const s = w.steps[i]; if (s.known && started.has(s.target)) queue.push(...kids[started.get(s.target)]); } return seen; };
    // The source of each routine, in which every line knows whether a step starts there.
    for (const r of w.runs) {
      const q = r.routine && ix.routines.get(r.routine);
      if (!q || r.known || w.expanded.get(r.routine) !== r || !q.span || !ix.model.files[q.span.file]) continue;
      const lines = Atlas.highlight(ix.model.files[q.span.file].text).slice(q.span.line - 1, q.span.endLine), hosts = new Set(w.steps.filter((s) => s.host === r).map((s) => s.via.span.line));
      const pad = Math.min(...lines.filter((l) => l.length && l.map((t) => t[0]).join("").trim()).map((l) => /^ */.exec(l.map((t) => t[0]).join(""))[0].length));
      r.key = `r:${r.routine}`;
      r.lines = lines.map((tokens, i) => { let cut = pad; const own = tokens.map(([t, c]) => { const k = Math.min(cut, t.length); cut -= k; return [t.slice(k), c]; }).filter(([t]) => t); return { n: q.span.line + i, tokens: own, length: own.reduce((a, [t]) => a + t.length, 0), step: hosts.has(q.span.line + i) }; });
    }
    const plan = Atlas.loom.plan(w, { units: all ? all.order : order.units, groupOf: (id) => group.get(id) });
    const p = { ix, w, plan, order: all ? all.order : order.units, entries: all ? all.entries : w.entries, groups, group, effects, unit: byId };
    if (all) Object.assign(p, { titles: all.titles, head: all.head });
    else {
      const wide = (u, size) => { const g = F.glyphOf(ix, u); return F.glyphParts(g.sigil, g.label, size).w; }, most = (size) => Math.max(0, ...units.map((u) => wide(u.id, size)));
      p.titles = ix.single ? 0 : Math.max(0, ...groups.map((g) => F.measure(g.id, F.font.display(24))));
      p.head = ix.single ? [Math.max(most(REST) + 20, ...groups.map((g) => wide(g.units[0], 25))), most(22)] : [p.titles + 34 + most(REST), p.titles + 26 + most(22)];
    }
    cache.set(entry, p);
    return p;
  };

  // The view keeps what is open when the page shows another request or profile, or returns from a body.
  let kept = null, shown = null;
  // `deep` puts the branches on planes behind the page. Without it they are faint and on the page itself.
  // The request that the page traces: its inputs, the instances that existed before it, and the outcome that the reader chose for one branch.
  const session = { entry: "", args: null, stored: new Map(), choice: null, paused: true, deep: false, told: null, beat: null, moved: null };
  // The angles of the page in degrees. The reader turns it with a drag.
  const REST_POSE = { a: -18, b: -14 }, pose = { ...REST_POSE };
  const create = (host, ix, { W, H, profile, request: asked }) => {
    // The page shows one entry. Without a request it is the entry that the reader traced last, or the first one of the program.
    const calls = program(ix, FULL).entries, request = asked || (calls.find((e) => e.id === session.entry) || calls.find((e) => e.kind !== "main") || calls[0] || { id: "" }).id;
    const canvas = document.createElement("canvas"), face = canvas.getContext("2d"), dpr = Math.min(3, window.devicePixelRatio || 1), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const P = program(ix, request || ALL), state = { profile, sel: "", hover: null, picked: "" };
    const old = kept && kept.ix === ix && kept.request === request ? kept : null, open = new Map(old ? old.open : []), target = new Map(old ? old.target : []);
    let L = null, cam = old && old.request === request ? { ...old.cam } : { x: 0, y: 0 }, goal = null, anchor = null, last = 0, awake = false, dirty = true, stale = false, snapTimer = 0, glow = 0, right = 0, room = 0, gone = false;
    const over = document.createElement("canvas"), pen = over.getContext("2d");
    let trace = null, beats = [], marks = [], stops = [], aim = null, manual = false, stood = -1, clock = 0, span = 0, spoken = -1, seen = 0, from = 0, until = 0;
    // Each depth has a canvas of its own: the ground, the branches, and the path of the request in front.
    let ctx = face, layer = 0, spread = 0, peek = null, scale = 1;
    const ground = document.createElement("canvas"), air = document.createElement("canvas"), sheets = Array.from({ length: DEEP }, () => document.createElement("canvas")), SIDE = Math.round(W * 0.35);
    const pass = () => 32 * pace;
    const idle = () => 1, on = (s) => L.levelOf(s) === layer;
    const of = (key) => open.get(key) || 0, near = (id) => (P.group.has(id) ? of(`p:${P.group.get(id)}`) : 0), moved = new Map();
    for (const g of P.groups) { const v = g.used ? 1 : 0; target.set(`p:${g.id}`, v); if (!old || still) open.set(`p:${g.id}`, v); }
    if (still) for (const [k, v] of target) open.set(k, v);
    // A program that fits the page with every group open starts with them open.
    // The pace scales every duration on the causal axis, so the order of the calls and the returns is the same at every width.
    let roomy = false, pace = 1;
    const resting = (key) => (key[0] === "g" && roomy ? 1 : 0);

    // ---- Layout ----
    // Every position is a continuous function of how far each element is open.
    const layout = () => {
      const { w, groups, group } = P, steps = w.steps, og = (unit) => (group.has(unit) ? ease(of(`g:${group.get(unit)}`)) : 0), depth = (r) => (r.lines ? of(r.key) * og(r.unit) : 0);
      const l = { rows: new Map(), groups: [], blocks: new Map(), depth, og };
      for (const r of w.runs) {
        const d = depth(r);
        if (d <= 0.001) continue;
        const a = Math.min(1, d), b = Math.max(0, d - 1), cw = codeWidth(), most = (list) => Math.max(0, ...list.map((x) => x.length)) * cw;
        const heights = r.lines.map((x) => LINE * (x.step ? a : b));
        let some = most(r.lines.filter((x) => x.step)), y = 14 * a;
        const block = { r, a, b, width: (lerp(some, most(r.lines), b) + 34) * a, at: heights.map((h) => { const t = y; y += h; return t; }), heights };
        block.height = y + 8 * a;
        l.blocks.set(r, block);
      }
      const here = (g) => ease(of(`p:${g.id}`));
      const wait = 14 * groups.reduce((n, g) => n + here(g), 0), opening = groups.reduce((n, g) => n + here(g) * ease(of(`g:${g.id}`)) * g.units.length, 0), closed = groups.reduce((n, g) => n + here(g) * (1 - ease(of(`g:${g.id}`))) * Math.max(2, g.units.length), 0), blocks = [...l.blocks.values()].reduce((n, b) => n + b.height, 0);
      // The rows of the open groups share the height that the closed groups and the source leave free.
      const tallest = opening > 0.001 ? clamp((H - TOP - 66 - wait - blocks - closed * 84) / opening, ROW, 112) : ROW;
      const tall = new Map(groups.map((g) => [g, g.units.map((u) => tallest + Math.max(0, ...w.runs.filter((r) => r.unit === u && l.blocks.has(r)).map((r) => l.blocks.get(r).height)))]));
      // The rows of a closed module are close to each other and fill the height of the page together with the open ones.
      const part = (g) => ease(of(`g:${g.id}`)), gap = 14, room = H - TOP - 40 - gap * groups.reduce((a, g) => a + here(g), 0), opened = groups.reduce((a, g) => a + here(g) * part(g) * tall.get(g).reduce((x, y) => x + y, 0), 0), folded = groups.reduce((a, g) => a + here(g) * (1 - part(g)) * Math.max(2, g.units.length), 0);
      const pitch = folded > 0.001 ? clamp((room - opened) / folded, 24, 84) : 24;
      l.pitch = pitch;
      for (const id of ["~http", "~operator"]) l.rows.set(id, TOP);
      let y = TOP + 26;
      for (const g of groups) {
        const o = part(g), near = here(g), heights = tall.get(g), full = heights.reduce((a, b) => a + b, 0), rest = pitch * Math.max(2, g.units.length), h = lerp(rest, full, o) * near, line = y + pitch * 0.62 * near;
        let at = y;
        g.units.forEach((u, i) => { l.rows.set(u, lerp(y + pitch * (i + 0.62) * near, at + tallest * 0.62 * near, o)); at += heights[i] * near; });
        l.groups.push({ id: g.id, g, o, near, top: y, bottom: y + h, line: lerp(line, y + tallest * 0.62, o) });
        y += h + gap * near;
      }
      l.height = y + 14;
      const room2 = (s) => Math.max(0.24, visible(s)), visible = (s) => { const a = group.get(s.from), b = group.get(s.to); return a === undefined || b === undefined || a !== b ? 1 : og(s.from); };
      // An event has its label at its source while the row of its stream is folded, and on the stream otherwise.
      const labels = steps.map((s) => {
        const out = [], v = visible(s), put = (row, side, text, alpha, tone) => { if (text && alpha > 0 && s.from !== s.to) { const y = l.rows.get(row); out.push({ s, text, alpha: clamp(alpha * 1.6 - 0.6, 0, 1), side, row, y: side < 0 ? y - 9 : y + 20, y0: side < 0 ? y - 25 : y + 4, y1: side < 0 ? y - 5 : y + 25, w: F.measure(text, labelFont) * Math.min(1, alpha), tone }); } };
        const down = l.rows.get(s.to) >= l.rows.get(s.from) ? 1 : -1, times = s.count > 1 ? ` \u00d7${s.count}` : "", method = (s.label || "").replace(/^%/, "") + times;
        if (s.kind === "consume" || s.kind === "changes") {
          const src = og(s.from), event = s.kind === "changes" ? `${ix.labelOf(s.from)}~>` : (s.by && s.by.label) || s.edges[0].event.replace(/^~>/, "");
          // Two consumers of one event have one line, which has one label.
          const twin = P.plan.share[s.i] >= 0 && steps[P.plan.share[s.i]].by === s.by && s.by;
          if (!twin) put(s.from, down, event, (s.kind === "changes" ? 1 : 1 - src) * v, "async");
          put(s.to, -1, method, Math.max(og(s.to), src) * v, "async");
        } else if (s.kind === "store") {
          put(s.to, -1, s.op === "create" ? "create" : ix.labelOf(s.to), (s.op === "create" ? 1 : 1 - og(s.to)) * v, "data");
          if (s.op === "lookup") put(s.to, -1, "find", og(s.to) * v, "data");
        } else put(s.to, -1, method, v, s.kind === "publish" || s.kind === "message" ? "async" : s.kind === "query" || s.kind === "read" ? "data" : "ink");
        return out;
      });
      // A commit mark stands behind the end of its routine and has room of its own there.
      for (const s of steps) if (s.commit && og(s.to) > 0) { const r = w.runs.find((r) => r.step === s), y = l.rows.get(s.to); labels[r ? r.last : s.i].push({ s, text: "", alpha: 0, side: 1, row: s.to, y, y0: y + 1, y1: y + 19, w: (12 + F.measure("commit", F.font.text(13))) * og(s.to), grown: og(s.to), tone: "data" }); }
      const before = new Float64Array(steps.length + 1);
      for (const b of l.blocks.values()) before[b.r.step.i + 1] += b.width;
      let stretch = 0;
      const most = Math.max(0, ...groups.map(part)), base = (s) => (s.entry && s.i ? 26 : s.wave !== (steps[s.i - 1] || s).wave ? 40 : 30);
      // The steps that the traced request reaches are in front. A branch that it does not take starts at its branch point on a plane behind them, or is faint on the same rows. The branches inside such a branch are not on the page.
      const apart = (s) => (trace && s.section === trace.section && !trace.taken.has(s.i) ? 1 : 0), split = trace && steps.some(apart), TAKES = { leaf: 70 * pace, self: 20 * pace, store: 68 * pace, after: 68 * pace };
      const parent = (s) => (s.kind === "publish" && s.cause >= 0 && steps[s.cause].commit ? steps[s.cause].cause : s.by || s.kind === "message" ? -1 : s.cause), chain = (i) => { const out = []; for (let k = i; k >= 0 && !out.includes(k); k = parent(steps[k])) out.push(k); return out; };
      const alone = (s) => (s.kind === "publish" || s.kind === "message" ? 0 : s.from === s.to ? TAKES.self : s.kind === "store" ? TAKES.store : TAKES.leaf);
      const passes = [0, 1].map((pass) => {
        const extra = new Float64Array(steps.length), wide = new Float64Array(steps.length); let prev = -1, sum = 0;
        for (const s of steps) {
          sum += before[s.i];
          if (apart(s) !== pass) continue;
          wide[s.i] = sum; sum = 0;
          // A step starts after the routines that end before it have returned to their callers.
          if (prev >= 0) { const live = new Set(chain(parent(s))), closing = chain(prev).filter((k) => !live.has(k)); if (closing.length) extra[s.i] = alone(steps[prev]) + TAKES.after * (closing.length - 1) + Math.max(10, 68 * pace); }
          prev = s.i;
        }
        return { extra, wide };
      });
      const place = (pass) => { const { extra, wide } = passes[pass], own = (s) => apart(s) === pass; return Atlas.loom.columns(w, { gap: (s) => (own(s) ? Math.max(s.entry ? 34 : 12, 68 * pace, extra[s.i], base(s) + (s.entry ? Math.min(0, stretch) : stretch)) : 0), y: (id) => l.rows.get(id), visible: (s) => (own(s) ? visible(s) : 0), room: (s) => (own(s) ? room2(s) : 0), before: (s) => wide[s.i], labels: (s) => (own(s) ? labels[s.i] : []), plan: P.plan }); };
      let hidden = new Set();
      const lasts = (x) => { const memo = new Map(), last = (i) => { if (memo.has(i)) return memo.get(i); memo.set(i, x[i]); const s = steps[i]; let e = x[i] + alone(s); for (const q of steps) if (q.cause === i && q.i !== i && !q.by && q.kind !== "message" && apart(q) === apart(s) && !hidden.has(q.i) && !(q.kind === "publish" && s.commit)) e = Math.max(e, last(q.i) + (q.kind === "publish" ? 8 : TAKES.after)); memo.set(i, e); return e; }; return last; };
      const HOP = 68 * pace, later = (s) => s.by || s.kind === "publish" || s.kind === "message" || s.kind === "changes";
      const branch = (s) => { const r = w.runs.find((r) => r.step.i === s.cause && r.routine); return Atlas.trace.armOf(ix, r ? r.routine : "", s.edges[0]); }, handler = (s) => branch(s).label.endsWith("!");
      // Groups the steps of the branches by branch point and condition. A branch inside another branch stays hidden.
      const forks = () => {
        const found = new Map();
        hidden = new Set();
        for (const s of steps.filter(apart)) {
          let root = s, nested = false;
          for (let n = 0; n < steps.length && steps[root.cause] && root.cause !== root.i && apart(steps[root.cause]); n++) { if (!later(root) && branch(root).depth > 0) nested = true; root = steps[root.cause]; }
          const c = steps[root.cause] || steps[trace.section.first], arm = branch(root), kids = steps.filter((q) => q.cause === c.i && q.i !== c.i && q.i < root.i && !apart(q) && !later(q));
          let prev = kids.filter((q) => !arm.key || branch(q).key !== arm.key).pop(), key = arm.key, pick = arm.arm, text = "";
          // A routine can fail at one of its steps or before all of them.
          const failed = !arm.label && ((prev && (trace.taken.get(prev.i) || {}).failed) || (trace.taken.get(c.i) || {}).failed), said = failed && (typeof failed === "string" ? failed : "error");
          if (arm.label) text = arm.label.endsWith("!") || arm.label === "otherwise" ? arm.label : arm.label === "else" ? "otherwise" : /[=<>!(]|^not /.test(arm.label) ? `if ${arm.label}` : arm.label;
          else {
            // The rest of a routine is a branch where the taken branch fails or leaves the routine.
            const past = trace.choices.filter((q) => (failed ? q.taken > 0 && (q.options.find((o) => o.arm === q.taken) || { label: "" }).label.includes(said) : q.taken >= 0 && steps.some((k) => k.cause === c.i && k.i !== c.i && !k.by && !apart(k) && branch(k).key === q.key))).pop(), other = past && past.options.find((o) => o.arm !== past.taken);
            if (past && !failed) prev = kids.filter((q) => branch(q).key !== past.key).pop();
            key = past ? past.key : ""; pick = failed ? 0 : other ? other.arm : -1; text = failed ? `no ${said}` : other ? other.label : "";
          }
          const id = `${c.i}:${prev ? prev.i : -1}:${key}:${pick}`;
          if (!found.has(id)) found.set(id, { c, prev, arm, key, pick, text, resumed: !arm.label && !!failed, depth: arm.depth, steps: [], more: [] });
          const f = found.get(id);
          if (nested || arm.depth > f.depth) { hidden.add(s.i); f.more.push(s); } else f.steps.push(s);
        }
        return [...found.values()].filter((f) => f.steps.length);
      };
      // Continues a branch through the returns to its callers, as far as the source determines them.
      const climb = (f, c, at) => {
        // The consumer of an event and the receiver of a message do not return to the routine that caused them.
        if (later(c)) return;
        f.crosses.push({ x: at, from: c.to, to: c.from });
        f.end = Math.max(f.end, at);
        if (c.entry) { f.response = { x: at, row: c.from }; return; }
        const up = steps[c.cause];
        if (!up || c.cause === c.i) return;
        const open = steps.some((q) => q.cause === up.i && q.i > c.i && !later(q) && !handler(q)), to = at + (open ? HOP / 2 : HOP);
        f.bars.push({ row: c.from, x0: at, x1: to }); f.end = Math.max(f.end, to);
        if (!open) climb(f, up, to);
      };
      let planes = [];
      // Moves steps to the right until each one starts after the work that it depends on: a call after the arrival of its caller and the return of the call before it, and an event or a change after the commit that causes it.
      const settle = (got, pass) => {
        const { x } = got, mine = steps.filter((s) => apart(s) === pass).sort((a, b) => x[a.i] - x[b.i] || a.i - b.i);
        let last = lasts(x);
        for (const s of mine) {
          const c = s.by ? s.by : steps[s.cause];
          if (!c || c === s || apart(c) !== pass) continue;
          let least = 0;
          if (s.by) least = s.by.kind === "publish" ? x[c.i] + HOP : last(c.i) + HOP;
          else if (s.kind === "publish" && c.commit) least = last(c.i) + HOP;
          else { least = x[c.i] + HOP; for (const q of mine) if (q.cause === s.cause && q.i < s.i && !later(q)) least = Math.max(least, last(q.i) + TAKES.after); }
          const more = least - x[s.i];
          if (more <= 0.01) continue;
          const from = x[s.i];
          for (const q of mine) if (q === s || (q.i > s.i && x[q.i] >= from - 0.01)) x[q.i] += more;
          last = lasts(x);
        }
        got.width = Math.max(...x);
        return got;
      };
      const solve = () => {
        const one = settle(place(0), 0);
        planes = [];
        if (!split) return one;
        const two = settle(place(1), 1), x = Float64Array.from(one.x), last = lasts(one.x), next = steps[trace.section.last + 1];
        planes = forks();
        const queue = steps.filter(apart).sort((a, b) => two.x[a.i] - two.x[b.i] || a.i - b.i), gaps = new Map(queue.map((s, i) => [s.i, i ? two.x[s.i] - two.x[queue[i - 1].i] : 0]));
        for (const f of planes) {
          f.x = f.prev ? last(f.prev.i) : x[f.c.i]; f.begin = f.x; f.commit = f.begin + HOP;
          // The steps of one branch keep the distances that their labels need.
          let at = f.begin + (f.resumed ? 2 : 1) * HOP, first = true;
          for (const s of queue) if (f.steps.includes(s)) { if (!first) at += gaps.get(s.i); first = false; x[s.i] = at; }
        }
        // On one plane, a faint step moves to the right until it does not cover a line, a label, or a bar in front.
        if (!session.deep && most > 0.5) {
          const front = steps.filter((s) => !apart(s) && s.from !== s.to), seen = (s) => labels[s.i].filter((q) => q.text && q.alpha > 0.3), boxAt = (q, at) => [at + 4, q.y0, at + 12 + q.w, q.y1];
          const lines = front.flatMap((s) => (later(s) ? [one.x[s.i]] : [one.x[s.i], last(s.i)])), boxes = front.flatMap((s) => seen(s).map((q) => boxAt(q, one.x[s.i]))), bars = front.filter((s) => s.kind !== "publish" && s.kind !== "message").map((s) => [s.to, one.x[s.i], last(s.i)]);
          const clash = (s, at) => {
            const ya = l.rows.get(s.from), yb = l.rows.get(s.to), mine = [[at - 5, Math.min(ya, yb), at + 5, Math.max(ya, yb)], ...seen(s).map((q) => boxAt(q, at))];
            return lines.some((v) => Math.abs(v - at) < 12 * Math.max(0.5, pace) || (!later(s) && Math.abs(v - at - alone(s)) < 12 * Math.max(0.5, pace))) || mine.some((a) => boxes.some((b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3])) || (s.kind !== "publish" && bars.some(([row, a, b]) => row === s.to && at < b + 12 && a < at + TAKES.leaf + 8));
          };
          for (const f of planes) { let push = 0; for (const s of queue) if (f.steps.includes(s)) { if (s.from !== s.to) for (let n = 0; n < 50 && clash(s, x[s.i] + push); n++) push += 6; x[s.i] += push; } }
        }
        for (const i of hidden) x[i] = steps[steps[i].cause] ? x[steps[i].cause] : 0;
        const ends = lasts(x);
        for (const f of planes) {
          Object.assign(f, { bars: [], crosses: [], threads: [], end: Math.max(...f.steps.map((s) => ends(s.i))) });
          const mine = f.steps.filter((s) => s.cause === f.c.i && !later(s)), at = f.resumed && !mine.length ? f.commit : Math.max(f.begin, ...mine.map((s) => ends(s.i))) + HOP * (f.arm.leaves || f.resumed ? 1 : 0.5);
          let from = f.begin;
          for (const s of mine) { if (s.from !== s.to) { f.bars.push({ row: f.c.to, x0: from, x1: x[s.i] }); f.threads.push({ row: f.c.to, x0: x[s.i], x1: ends(s.i) }); f.crosses.push({ x: ends(s.i), from: s.to, to: s.from }); from = ends(s.i); } }
          f.bars.push({ row: f.c.to, x0: from, x1: at }); f.end = Math.max(f.end, at);
          if (f.arm.leaves || f.resumed) climb(f, f.c, at);
          for (const s of f.steps) if (later(s)) f.threads.push({ row: s.from, x0: f.steps.includes(steps[s.cause]) ? x[s.cause] : f.resumed ? f.commit : f.begin, x1: x[s.i], news: true });
        }
        // A ring at the end of a routine stands for the branches that are not on the page.
        for (const f of planes) f.more = [...new Map(f.more.filter((s) => !hidden.has(s.cause) && s.cause >= 0).map((s) => [s.cause, { row: s.from, x: ends(s.cause) }])).values()];
        // Branches that share a part of the axis are at different depths.
        planes.sort((a, b) => a.x - b.x || a.pick - b.pick).forEach((f, i) => { f.level = 0; while (f.level < DEEP - 1 && planes.slice(0, i).some((g) => g.level === f.level && g.end + 40 > f.x)) f.level++; });
        if (next) { const more = Math.max(0, Math.max(...planes.map((f) => f.end + (session.deep ? 45 * (f.level + 1) : 0))) + 60 - x[next.i]); for (const s of steps) if (s.i >= next.i) x[s.i] += more; }
        // The value of the response has room to the right of the response.
        const said = trace.response && !next ? last(trace.section.first) + Math.min(280, F.measure(`response  ${trace.response}`, labelFont)) + 30 - 96 : 0;
        return { x, width: Math.max(said, ...x, ...planes.map((f) => f.end)) };
      };
      l.wide = lerp(P.head[0], P.head[1], most);
      l.head = LEFT + l.wide + 34;
      // One request fills the width of the page.
      const view = W - right - l.head - RIGHT;
      const got = Atlas.loom.fit((k) => { stretch = k; return solve(); }, view - 96, { least: lerp(-18, 0, most), most: 400 }), x = got.x;
      l.x = x; l.labels = labels; l.visible = visible; l.apart = apart; l.last = lasts(x);
      l.planes = planes; l.hidden = hidden;
      const levels = new Map(planes.flatMap((f) => f.steps.map((s) => [s.i, f.level + 1])));
      l.levelOf = (s) => (hidden.has(s.i) ? -1 : levels.get(s.i) || (apart(s) ? -1 : 0));
      l.width = got.width + 96;
      l.end = (r) => { let e = r.origin ? x[r.step.i] + TAKES.leaf : l.last(r.step.i); if (r.origin) for (const q of steps) if (q.cause === r.origin.i && !q.by && apart(q) === apart(r.origin)) e = Math.max(e, l.last(q.i) + TAKES.after); const b = l.blocks.get(r); return Math.max(e, x[r.step.i] + (b ? b.width - 10 * b.a : 0)); };
      l.commits = () => new Map(steps.filter((s) => s.commit && og(s.to) > 0.5).map((s) => { const r = w.runs.find((r) => r.step === s); return [s.i, (r ? l.end(r) : x[s.i] + 9) + 2]; }));
      l.source = (s) => { const b = s.host && l.blocks.get(s.host); if (!b) return null; const i = s.host.lines.findIndex((q) => q.n === s.via.span.line); if (i < 0) return null; return { y: l.rows.get(s.host.unit) + b.at[i] + LINE * 0.5 + 2, x: x[s.host.step.i] + (12 + s.host.lines[i].length * codeWidth() + 8) * b.a, a: b.a }; };
      return l;
    };

    const measure = () => {
      const before = new Map(open);
      for (const g of P.groups) open.set(`g:${g.id}`, 1);
      roomy = false;
      for (const p of [1, 0.8, 0.6, 0.45]) { pace = p; const l = layout(); if (l.height <= H && l.width <= W - l.head - RIGHT) { roomy = true; break; } }
      if (!roomy) pace = 0.3;
      open.clear(); for (const [k, v] of before) open.set(k, v);
      if (roomy) for (const g of P.groups) if (!target.has(`g:${g.id}`)) { target.set(`g:${g.id}`, 1); open.set(`g:${g.id}`, 1); }
    };

    // ---- Camera ----
    const X = (x) => L.head + cam.x + x, Y = (y) => cam.y + y;
      // A row is away from its place while the page moves it from the preceding view.
      const shift = (id) => (moved.size && moved.get(id)) || { x: 0, y: 0, k: 1 }, rowY = (id) => L.rows.get(id) + shift(id).y;
    // While an element opens, it keeps its place even when the picture then has free room at an edge.
    const limit = (c, free) => ({ x: clamp(c.x, Math.min(0, W - right - L.head - RIGHT - L.width) - (free ? 160 : 0), free ? 160 : 0), y: clamp(c.y, Math.min(0, H - L.height) - (free ? H * 0.35 : 0), free ? H * 0.35 : 0) });
    const nearest = (px) => { let best = 0, low = 1e9; P.w.steps.forEach((s) => { if (L.visible(s) < 0.5) return; const d = Math.abs(X(L.x[s.i]) - px); if (d < low) { low = d; best = s.i; } }); return best; };
    const hold = (px, py, step, unit) => {
      const i = step === undefined ? nearest(px) : step;
      let u = unit;
      if (!u) { let low = 1e9; for (const [id, y] of L.rows) if (Math.abs(Y(y) - py) < low) { low = Math.abs(Y(y) - py); u = id; } }
      anchor = { i, dx: X(L.x[i]), u, dy: Y(rowY(u)), key: "" };
      goal = null;
    };
    const relayout = () => {
      L = layout();
      score();
      if (anchor) cam = { x: anchor.dx - L.head - L.x[anchor.i], y: anchor.dy - rowY(anchor.u) };
      cam = limit(cam, !!anchor);
      if (anchor && ![...target].some(([k, v]) => k[0] !== "p" && (v > resting(k) || Math.abs(of(k) - resting(k)) > 0.01))) { anchor = null; goal = limit(cam); }
    };
    const settle = () => {
      if (!anchor) return;
      const free = limit(cam), i = anchor.i, x = L.x[i], b = [...L.blocks.values()].find((b) => b.r.step.i === i), to = { ...free };
      if (b) { const y = rowY(b.r.unit), low = y + b.height + 34; if (to.y + low > H) to.y = Math.max(H - low, 64 - y); if (to.y + y < 40) to.y = 64 - y; }
      if (to.x + x < 8) to.x = 14 - x;
      anchor = null; goal = limit(to);
      if (b && to.x + x < 8) goal.x = 14 - x;
    };

    // ---- Trace ----
    // Follows the request of the session through the source again. `follow` leaves the layout to the caller.
    const follow = () => {
      const all = P.w.sections, section = all.find((c) => c.id === session.entry) || all[0];
      trace = null; beats = []; clock = 0; spoken = -1; aim = null; manual = session.paused; stood = -1;
      if (!section) return;
      if (session.entry !== section.id) Object.assign(session, { entry: section.id, args: null, choice: null });
      if (!session.args) session.args = ix.routines.get(section.id).params.map((p) => { const input = Atlas.trace.inputOf(ix, p); return Atlas.trace.valueOf(input, input.sample); });
      trace = Atlas.trace.follow(ix, P.w, section, session);
    };
    const retrace = () => { follow(); relayout(); if (session.told) session.told(trace); if (trace) tellStop(); };
    // Arranges the trace as movements along the rows and between them: the request until its response, and then each event, message, and change that it caused.
    const score = () => {
      beats = []; span = 0;
      if (!trace) return;
      const { steps, runs } = P.w, later = [], done = new Set(), runOf = (i) => runs.find((r) => r.step === steps[i] && r.routine), endOf = (i) => { const r = runOf(i); return r ? L.end(r) : L.last(i); };
      const kids = (i) => [...trace.taken.keys()].filter((k) => k !== i && steps[k].cause === i && !trace.causes.has(k)).sort((a, b) => L.x[a] - L.x[b] || a - b);
      let after = false;
      const add = (b) => beats.push({ after, also: [], ...b });
      const along = (row, x0, x1, also, more) => { if (Math.abs(x1 - x0) > 0.5) add({ kind: "along", row, x0, x1, also, ...more }); };
      // The waiting callers advance together with the routine that they wait for.
      const inside = (i, row, also, start = L.x[i], end = endOf(i)) => {
        let at = start;
        for (const k of kids(i)) {
          const s = steps[k], x = L.x[k];
          if (s.kind === "publish" || s.kind === "message") { later.push({ k, x: s.kind === "publish" && steps[i].commit ? endOf(i) : x }); continue; }
          along(row, at, x, also); at = x;
          done.add(k);
          if (s.from === s.to) { add({ kind: "stay", i: k, row, x }); if (runOf(k) || kids(k).length) at = inside(k, row, also); continue; }
          // A query fetches the data that the drawing shows as the changes of an entity.
          const other = s.to === row ? s.from : s.to;
          add({ kind: "cross", i: k, x, from: row, to: other });
          at = inside(k, other, [...also, row]);
          add({ kind: "cross", back: true, step: k, x: at, from: other, to: row });
        }
        along(row, at, Math.max(at, end), also);
        return Math.max(at, end);
      };
      const consume = (k, row, from) => {
        along(row, from, L.x[k], [], { thin: true });
        done.add(k);
        add({ kind: "cross", i: k, x: L.x[k], from: steps[k].from, to: steps[k].to });
        inside(k, steps[k].to, []);
      };
      const first = trace.section.first, entry = steps[first];
      done.add(first);
      add({ kind: "cross", i: first, x: L.x[first], from: entry.from, to: entry.to });
      const answered = inside(first, entry.to, [entry.from]);
      add({ kind: "cross", back: true, step: first, x: answered, from: entry.to, to: entry.from, response: true });
      after = true;
      const followers = (i, from) => { for (const [k, c] of trace.causes) if (c === i && !done.has(k)) later.push({ k, x: from }); };
      for (const k of [...done]) if (steps[k].kind !== "publish") followers(k, endOf(k));
      while (later.length) {
        const { k, x } = later.shift(), s = steps[k];
        if (done.has(k)) continue;
        const known = new Set(done);
        if (trace.causes.has(k)) consume(k, s.from, x);
        else {
          along(s.from, x, L.x[k], [], { thin: true });
          done.add(k);
          add({ kind: "cross", i: k, x: L.x[k], from: s.from, to: s.to });
          if (s.kind === "message") {
            const r = runs.find((r) => r.origin === s);
            if (r) { const begin = Math.max(L.x[k], L.x[r.step.i] || L.x[k]); along(s.to, L.x[k], begin, [], { thin: true }); inside(k, s.to, [], begin, L.end(r)); }
          } else { const next = [...trace.causes].filter(([q, c]) => c === k && !done.has(q)).map(([q]) => q).sort((a, b) => L.x[a] - L.x[b]); if (next.length) consume(next[0], s.to, L.x[k]); for (const q of next.slice(1)) later.push({ k: q, x: L.x[k] }); }
        }
        for (const q of done) if (!known.has(q) && steps[q].kind !== "publish") followers(q, endOf(q));
      }
      // One clock serves every flow. It follows the causal axis at a constant rate, and every line along a row is at least as long as the passage between two rows and the way that the light then has to make up.
      for (const b of beats) { b.begin = b.kind === "along" ? Math.min(b.x0, b.x1) : b.x; b.news = b.kind === "along" ? !!b.thin : ["publish", "message", "consume", "changes"].includes(steps[b.back ? b.step : b.i].kind) && !(steps[b.back ? b.step : b.i].kind === "changes" && b.from === steps[b.back ? b.step : b.i].to); }
      from = Math.min(...beats.map((b) => b.begin)); until = Math.max(...beats.map((b) => (b.kind === "along" ? Math.max(b.x0, b.x1) : b.x))) + pass();
      span = clamp((until - from) / (115 * pace), 3, roomy ? 8.5 : 45);
      for (const b of beats) { b.at = (b.begin - from) / (until - from) * span; b.hop = b.kind === "along" && beats.some((q) => q.kind === "cross" && q.to === b.row && q.news === b.news && Math.abs(q.x - b.x0) < 1); }
      marks = beats.filter((b) => b.i !== undefined || b.back).sort((a, b) => a.at - b.at);
      // A stop is the time at which one call, return, or event has arrived. The stops of parallel flows alternate.
      const hop = pass() / (until - from) * span;
      stops = marks.map((b, i) => ({ b, i, t: Math.min(span, b.at + hop * (b.kind === "stay" ? 0.5 : 1) + 0.002) })).sort((a, b) => (Math.abs(a.t - b.t) < 0.001 ? a.i - b.i : a.t - b.t));
    };
    // States the latest step that has started.
    const told = (b) => {
      if (b.response) return { response: true };
      if (!b.back) {
        // A read has no arguments, so the line states which element reads which data.
        const got = trace.taken.get(b.i), e = got && P.w.steps[b.i].edges[0];
        return got && !got.text && e ? { ...got, text: `${ix.titleOf(e.from)} ${e.kind === "read" ? "reads" : e.kind} ${ix.titleOf(e.to)}` } : got;
      }
      const caller = P.w.steps[P.w.steps[b.step].cause];
      return caller && ix.routines.has(caller.target) ? { text: `returns to ${ix.titleOf(caller.target)}` } : trace.taken.get(b.step);
    };
    // Draws the part of the trace that has happened at one time. `t` counts seconds from the arrival of the request.
    const light = (t) => {
      pen.setTransform(dpr, 0, 0, dpr, 0, 0); pen.clearRect(0, 0, W, H);
      if (!trace || !beats.length) return;
      const k = lerp(from, until, clamp(t / span, 0, 1)), heads = [], swell = new Map();
      let mark = 0;
      marks.forEach((b, i) => { if (b.at <= t + 1e-6) mark = i; });
      if (!manual && mark !== spoken) { spoken = mark; if (session.beat) session.beat(told(marks[mark])); if (session.moved) session.moved(reached(), stops.length); }
      const line = (x0, y0, x1, y1, w, color) => {
        pen.lineCap = "round"; pen.strokeStyle = F.fade(color, 0.2); pen.lineWidth = w + 6; pen.beginPath(); pen.moveTo(x0, y0); pen.lineTo(x1, y1); pen.stroke();
        pen.strokeStyle = color; pen.lineWidth = w; pen.beginPath(); pen.moveTo(x0, y0); pen.lineTo(x1, y1); pen.stroke();
      };
      pen.save(); pen.beginPath(); pen.rect(L.head - 16, 0, W, H); pen.clip(); pen.globalAlpha = clamp((span + 2.4 - t) / 0.5, 0, 1);
      if (t < span) { pen.strokeStyle = F.fade(col.ink, 0.28); pen.lineWidth = 1; pen.beginPath(); pen.moveTo(X(k), 0); pen.lineTo(X(k), Y(L.height) - 14); pen.stroke(); }
      for (const b of beats) {
        if (b.kind === "along" || k < b.begin) continue;
        const failed = (trace.taken.get(b.back ? b.step : b.i) || {}).failed, color = failed ? col.fail : b.news ? col.async : col["index-ink"], p = clamp((k - b.begin) / pass(), 0, 1);
        if (b.kind === "stay") { if (p < 1) swell.set(b.row, Math.sin(p * Math.PI)); continue; }
        const y0 = Y(rowY(b.from)), y = lerp(y0, Y(rowY(b.to)), ease(p));
        line(X(b.x), y0, X(b.x), y, b.back ? 1.4 : 2.6, color);
        if (p < 1 || (manual && b.response && k - b.begin < pass() * 1.1)) heads.push([X(b.x), y, color, 0]);
      }
      for (const b of beats) {
        if (b.kind !== "along" || k < b.begin) continue;
        // After a passage the light starts at the end of the vertical line and then reaches the clock.
        const wait = k - b.x0 - pass();
        if (b.hop && wait < 0) continue;
        const rest = clamp(b.x1 - b.x0 - pass(), 1, pass()), at = b.hop && wait < rest ? lerp(b.x0, k, Math.sin(wait / rest * Math.PI / 2)) : k, color = b.news ? col.async : col["index-ink"], x = b.x1 < b.x0 ? b.x1 : Math.min(b.x1, at), y = Y(rowY(b.row));
        line(X(b.x0), y, X(x), y, b.thin ? 1.6 : 5, color);
        for (const r of b.also) line(X(b.x0), Y(rowY(r)), X(x), Y(rowY(r)), 1.4, color);
        if (k <= b.x1 && t < span) heads.push([X(x), y, color, b.news ? 0 : swell.get(b.row) || 0]);
      }
      // Two events that leave one commit have one light until their paths separate.
      for (const [x, y, color, grow] of heads.filter((a, i) => !heads.slice(0, i).some((b) => b[2] === a[2] && Math.hypot(a[0] - b[0], a[1] - b[1]) < 3))) {
        const r = 15 + grow * 10, g = pen.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, F.fade(color, 0.75)); g.addColorStop(1, F.fade(color, 0));
        pen.fillStyle = g; pen.beginPath(); pen.arc(x, y, r, 0, 7); pen.fill();
        pen.fillStyle = F.dark ? "#fff" : col.ink; pen.beginPath(); pen.arc(x, y, 4 + grow * 1.5, 0, 7); pen.fill();
      }
      // A ring marks the place at which the current step has arrived.
      if (manual && stood >= 0 && stops[stood]) {
        const b = stops[stood].b, y = Y(rowY(b.kind === "stay" ? b.row : b.to));
        pen.globalAlpha = 1; pen.strokeStyle = b.news ? col.async : col["index-ink"]; pen.lineWidth = 2; pen.beginPath(); pen.arc(X(b.x), y, 10, 0, 7); pen.stroke();
      }
      pen.restore();
    };
    // A hidden window delivers no frames, so a timer replaces a frame that does not arrive.
    const soon = (work) => { let done = false; const go = () => { if (!done && !gone) { done = true; work(performance.now()); } }; requestAnimationFrame(go); setTimeout(go, 90); };
    // Returns the index of the stop at which the trace stands, or of the last stop that a playing trace has passed. The start has the index -1.
    const reached = () => { if (manual) return stood; let n = -1; stops.forEach((q, i) => { if (q.t <= clock + 1e-4) n = i; }); return n; };
    const tellStop = () => { const n = reached(); if (session.beat) session.beat(n < 0 ? null : told(stops[n].b)); if (session.moved) session.moved(n, stops.length); };
    // Moves the trace by one stop and holds it there. A step forward shows the movement, and a step back does not.
    const stepBy = (way) => {
      if (!trace || !stops.length) return;
      const n = reached(), to = way > 0 && n >= stops.length - 1 ? 0 : Math.max(-1, n + way);
      session.paused = true; manual = true; stood = to;
      if (way > 0) { clock = to ? (aim === null ? clock : aim) : 0; aim = stops[to].t; if (still || aim <= clock) { clock = aim; aim = null; } }
      else { aim = null; clock = to < 0 ? 0 : stops[to].t; }
      const b = stops[Math.max(0, to)].b, px = X(b.x), py = Y(rowY(b.kind === "stay" ? b.row : b.to)), wide = px < L.head + 20 || px > W - 120, high = py < 40 || py > H - 50;
      if (wide || high) { anchor = null; goal = limit({ x: cam.x + (wide ? W * 0.45 - px : 0), y: cam.y + (high ? H * 0.55 - py : 0) }); wake(); }
      tellStop();
    };
    const play = (now) => {
      if (gone) return;
      const dt = Math.min(0.1, (now - seen) / 1000 || 0);
      seen = now;
      if (aim !== null) { clock = still ? aim : Math.min(aim, clock + dt * Math.max(1, (aim - clock) * 3)); if (clock >= aim) aim = null; }
      else if (trace && !session.paused) { clock += dt; if (clock > span + 2.6) { clock = 0; spoken = -1; } }
      light(clock);
      soon(play);
    };

    // ---- Selection ----
    const seeds = (key) => {
      const kind = key[0], id = key.slice(2), steps = P.w.steps;
      if (kind === "s") return [Number(id)];
      if (kind === "x") return steps.filter((s) => s.target === id || s.edges.some((e) => e.to === id || (e.event && `${e.to}${e.event}` === id))).map((s) => s.i);
      if (kind === "r") { const r = P.w.expanded.get(id); return r ? [r.origin ? r.origin.i : r.step.i] : seeds(`x:${id}`); }
      const mine = kind === "g" ? (u) => P.group.get(u) === id : (u) => u === id;
      return steps.filter((s) => mine(s.from) || (mine(s.to) && !mine(s.from))).map((s) => s.i);
    };
    const lit = () => { const from = state.sel ? seeds(state.sel) : []; return from.length ? P.effects(from) : null; };
    // The element below the pointer lights what it affects while no element is selected.
    const lead = () => (!state.sel && state.hover && "sr".includes(state.hover.kind) ? P.effects(seeds(state.hover.key)) : null);
    const setOpen = (key, value) => { target.set(key, value); if (still) { open.set(key, value); stale = true; } wake(); };
    const groupKey = (unit) => `g:${P.group.get(unit)}`;
    // A press selects an element and goes one level inside.
    const descend = (hit) => {
      if (hit.kind === "g") setOpen(hit.key, target.get(hit.key) ? 0 : 1);
      else if (hit.kind === "u") { const r = P.w.runs.find((r) => r.unit === hit.id && r.lines); if (r) setOpen(r.key, 1); }
      else {
        const r = hit.kind === "r" ? P.w.expanded.get(hit.id) : (() => { const s = P.w.steps[Number(hit.id)]; if (s.host && s.host.lines && (target.get(s.host.key) || 0) === 1) return s.host; return P.w.expanded.get(s.target) || s.host; })();
        if (!r || !r.lines) return;
        const deep = target.get(groupKey(r.unit)) ? target.get(r.key) || 0 : -1;
        setOpen(groupKey(r.unit), 1);
        setOpen(r.key, deep >= 2 ? 0 : Math.max(1, deep + 1));
      }
    };
    // The page selects the element after this function has opened it.
    let pressed = { key: "", at: 0 }, down = null;
    const local = (e) => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const press = (e) => {
      const [px, py] = local(e), { hit, f } = pick(px, py);
      if (down && Math.hypot(px - down[0], py - down[1]) > 4) return;
      if (!hit) { if (f) { e.stopImmediatePropagation(); enter(f); } return; }
      if (pressed.key === hit.key && e.timeStamp - pressed.at < 420) return;
      pressed = { key: hit.key, at: e.timeStamp };
      hold(hit.x, hit.y, hit.step, hit.unit);
      state.picked = hit.key; state.sel = hit.key;
      descend(hit);
      wake();
    };

    // ---- Zoom ----
    // The element nearest to the pointer opens, first the module, then the routine.
    const under = (px, py) => {
      const far = (g) => Math.max(0, Y(g.top) - py, py - Y(g.bottom)), g = L.groups.filter((g) => g.near > 0.5).sort((a, b) => far(a) - far(b))[0];
      if (!g) return null;
      if (g.o < 0.98) return { key: `g:${g.id}`, max: 1, unit: g.g.units[0] };
      const near = P.w.runs.filter((r) => r.lines && P.group.get(r.unit) === g.id).map((r) => { const y = Y(rowY(r.unit)), b = L.blocks.get(r), x0 = X(L.x[r.step.i]), x1 = X(L.end(r)); return { r, d: Math.max(0, x0 - px, px - x1) + 2.5 * Math.max(0, y - 26 - py, py - y - 20 - (b ? b.height : 0)) }; }).sort((a, b) => a.d - b.d)[0];
      return near && near.d < 160 ? { key: near.r.key, max: 2, unit: near.r.unit, step: near.r.step.i, group: `g:${g.id}` } : { key: `g:${g.id}`, max: 1, unit: g.g.units[0] };
    };
    const zoom = (amount, px, py) => {
      let u = under(px, py);
      if (!u) return;
      if (amount < 0 && u.max === 2 && of(u.key) <= 0.001) u = { key: u.group, max: 1, unit: u.unit };
      if (!anchor || anchor.key !== u.key) { goal = null; hold(px, py, u.step, u.unit); anchor.key = u.key; }
      const v = clamp(of(u.key) + amount, 0, u.max);
      open.set(u.key, v); target.set(u.key, v);
      clearTimeout(snapTimer);
      snapTimer = setTimeout(() => { const v = target.get(u.key); if (anchor) anchor.key = ""; setOpen(u.key, amount > 0 ? Math.ceil(v - 0.12) : Math.floor(v + 0.12)); }, 220);
      relayout(); wake();
    };

    // ---- Depth ----
    const zOf = (level) => -(roomy ? 230 : 130) * level * ease(spread), angles = () => { const v = ease(spread) * Math.PI / 180; return [pose.a * v, pose.b * v]; };
    // The projection is parallel, so equal distances on the causal axis have equal lengths at every depth.
    // Returns the place on the screen of a point of the page.
    const project = (x, y, z, k = scale) => {
      const [a, b] = angles(), u = x - W / 2, v = y - H / 2;
      return [W / 2 + k * (u * Math.cos(a) + z * Math.sin(a)), H / 2 + k * (v * Math.cos(b) + u * Math.sin(a) * Math.sin(b) - z * Math.cos(a) * Math.sin(b))];
    };
    // Returns the point at one depth of the page that is at a place on the screen.
    const unproject = (px, py, z) => {
      const [a, b] = angles(), u = ((px - W / 2) / scale - z * Math.sin(a)) / Math.cos(a);
      return [W / 2 + u, H / 2 + ((py - H / 2) / scale - u * Math.sin(a) * Math.sin(b) + z * Math.cos(a) * Math.sin(b)) / Math.cos(b)];
    };
    const depthOf = () => Math.max(0, ...L.planes.map((f) => f.level + 1));
    // Places the canvases in space and draws the line that joins each branch to its branch point.
    const arrange = () => {
      const low = Math.min(H, Y(L.height)), marks = [[0, 0, 0], [W, 0, 0], [0, low, 0], [W, low, 0], ...L.planes.map((f) => [Math.min(W, X(f.end)), Y(TOP) - 16, zOf(f.level + 1)])].map(([x, y, z]) => project(x, y, z, 1));
      scale = !session.deep ? 1 : Math.min(1, ...marks.map(([x, y]) => Math.min(W / 2 / Math.max(1, Math.abs(x - W / 2)), H / 2 / Math.max(1, Math.abs(y - H / 2)))));
      const [a, b] = angles(), put = (el, z, side = 0) => { const [x, y] = project(-side, 0, z); el.style.transform = `matrix(${[scale * Math.cos(a), scale * Math.sin(a) * Math.sin(b), 0, scale * Math.cos(b), x, y].map((v) => v.toFixed(6)).join(",")})`; };
      put(ground, 0, SIDE); put(canvas, 0); put(over, 0);
      const n = depthOf();
      sheets.forEach((el, i) => { el.hidden = i >= n; put(el, zOf(i + 1)); el.style.opacity = peek && peek.level === i ? 0.95 : session.deep ? [0.62, 0.48, 0.38, 0.3][i] : 0.4; });
      const g = air.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      for (const f of L.planes) {
        if (!session.deep || P.group.has(f.c.to) && near(f.c.to) < 0.5 || X(f.x) < L.head - 12) continue;
        const x = X(f.x), y = Y(rowY(f.c.to)), p = project(x, y, 0), q = project(x, y, zOf(f.level + 1)), hot = peek === f;
        g.globalAlpha = hot ? 0.95 : 0.6; g.strokeStyle = col["ink-2"]; g.lineWidth = hot ? 2.2 : 1.4; g.setLineDash([1, 4]); g.lineCap = "round"; g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); g.setLineDash([]);
      }
    };
    // Returns the branch at a place on the screen.
    const branchAt = (px, py) => {
      // The condition of a branch comes before the lines of all the branches.
      for (const f of L.planes) {
        if (!f.at) continue;
        const [x, y] = unproject(px, py, zOf(f.level + 1)), x0 = X(f.x) + f.at[0], y0 = Y(rowY(f.c.to)) + f.at[1];
        if (x > x0 - 6 && x < x0 + Math.min(190, F.measure(f.text, labelFont)) + 6 && y > y0 - 16 && y < y0 + 7) return f;
      }
      for (const f of [...L.planes].sort((a, b) => a.level - b.level)) {
        const [x, y] = unproject(px, py, zOf(f.level + 1)), by = (row) => Math.abs(Y(rowY(row)) - y), across = (at, a, b) => Math.abs(X(at) - x) < 8 && y > Math.min(Y(rowY(a)), Y(rowY(b))) - 6 && y < Math.max(Y(rowY(a)), Y(rowY(b))) + 6;
        if ([...f.bars, ...f.threads].some((b) => by(b.row) < 10 && x > X(b.x0) - 6 && x < X(b.x1) + 6) || f.crosses.some((c) => across(c.x, c.from, c.to)) || f.steps.some((s) => across(L.x[s.i], s.from, s.to) || L.labels[s.i].some((q) => x > X(L.x[s.i]) && x < X(L.x[s.i]) + 12 + q.w && y > Y(q.y0) && y < Y(q.y1)))) return f;
      }
      return null;
    };
    // An element in front comes before a branch, and a branch comes before the area of a closed module.
    const pick = (px, py) => { const hit = find(...unproject(px, py, 0)), f = !hit || (hit.kind === "g" && unproject(px, py, 0)[0] > L.head - 14) ? branchAt(px, py) : null; return f ? { hit: null, f } : { hit, f: null }; };
    // Makes a branch the path of the request. The branches inside it then have planes of their own.
    const enter = (f) => {
      if (!f.key) return;
      const before = session.choice ? [session.choice, ...(session.choice.also || [])].filter((c) => c.key !== f.key).map(({ key, arm }) => ({ key, arm })) : [];
      session.choice = { key: f.key, arm: f.pick, also: before };
      peek = null; if (!still) spread = 0;
      retrace(); wake();
    };

    // ---- Drawing ----
    const paint = (now) => {
      floor();
      front = null; faintAt = [];
      for (let k = depthOf(); k >= 0; k--) { layer = k; ctx = k ? sheets[k - 1].getContext("2d") : face; sheet(now); }
      arrange();
    };
    const floor = () => {
      const g = ground.getContext("2d");
      g.setTransform(1, 0, 0, 1, SIDE, 0); g.clearRect(-SIDE, 0, W + 2 * SIDE, H);
      for (const q of L.groups) {
        if (q.near < 0.02) continue;
        const a = Y(q.top) - 4 + shift(q.id).y, b = Y(q.bottom) + 4 + shift(q.id).y, p = g.createLinearGradient(0, a, 0, b), e = Math.min(0.2, 12 / (b - a)), halo = col["field-high"];
        p.addColorStop(0, F.fade(halo, 0)); p.addColorStop(e, F.fade(halo, 0.93)); p.addColorStop(1 - e, F.fade(halo, 0.93)); p.addColorStop(1, F.fade(halo, 0));
        g.globalAlpha = q.near; g.fillStyle = p; g.fillRect(-SIDE, a, W + 2 * SIDE, b - a);
      }
      // The caller waits in the shaded part, which ends at the response.
      for (const c of P.w.sections) {
        const a = Math.max(L.head - 16, X(L.x[c.first]) - 8), b = Math.min(W, X(L.end(P.w.runs.find((r) => r.step === P.w.steps[c.first] && !r.routine))) + 6);
        if (b <= a) continue;
        const low = Y(L.height) - 14, p = g.createLinearGradient(0, 0, 0, low);
        p.addColorStop(0, F.fade(col.ink, F.dark ? 0.085 : 0.06)); p.addColorStop(1, F.fade(col.ink, F.dark ? 0.03 : 0.015));
        g.globalAlpha = 1; g.fillStyle = p; g.fillRect(a, 0, b - a, low);
      }
    };
    // `front` holds the places of the labels and lines of the traced path, and `faintAt` holds those of the faint labels, both for one frame.
    let front = null, faintAt = [];
    const meets = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const fixed = () => front || (front = P.w.steps.filter((s) => !L.apart(s)).flatMap((s) => L.labels[s.i].filter((q) => q.alpha > 0.3).map((q) => [X(L.x[s.i]) + 4, Y(q.y) - 14, X(L.x[s.i]) + 12 + q.w, Y(q.y) + 5])));
    // Returns the offset from the branch point at which the condition of a branch has free room.
    const placeOf = (x, y, w) => {
      const lines = P.w.steps.filter((s) => !L.apart(s) && s.from !== s.to).map((s) => { const a = Y(rowY(s.from)), b = Y(rowY(s.to)); return [X(L.x[s.i]) - 2, Math.min(a, b), X(L.x[s.i]) + 2, Math.max(a, b)]; });
      const clear = (list) => { for (const dy of [21, -10]) for (let dx = 8; dx <= 80; dx += 8) { const box = [x + dx - 2, y + dy - 13, x + dx + w + 2, y + dy + 4]; if (!list.some((b) => meets(box, b))) return [dx, dy, box]; } return null; };
      const at = clear([...fixed(), ...faintAt, ...lines]) || clear([...fixed(), ...faintAt]);
      if (at) faintAt.push(at[2]);
      return at;
    };
    const sheet = (now) => {
      const { w } = P, steps = w.steps, point = lead(), lights = lit() || point, faint = point ? lerp(1, 0.32, glow) : 0.13, dark = F.dark, halo = col["field-high"];
      const bright = (s) => layer > 0 || !lights || lights.has(s.i), hot = state.hover, group = hot && P.group.get(hot.unit), beside = (s) => hot && !state.sel && (P.group.get(s.from) === group || P.group.get(s.to) === group);
      // A relation within a closed module is thin until the pointer is over the module.
      const calm = (s, v) => lerp((lights && lights.has(s.i)) ? 1 : beside(s) ? lerp(0.42, 0.85, glow) : 0.42, 1, v);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      ctx.save(); ctx.beginPath(); ctx.rect(L.head - 16, 0, W, H); ctx.clip();
      const passing = Atlas.loom.passes(w, { x: L.x, y: rowY, rows: L.groups.filter((g) => g.near > 0.5).flatMap((g) => g.g.units) }).map((q, i) => (L.apart(steps[i]) ? [] : q));
      // A row line has a gap where a connection passes it.
      const gaps = new Map();
      steps.forEach((s, i) => { if (L.visible(s) > 0.4) for (const q of passing[i] || []) if (!q.bar) { if (!gaps.has(q.row)) gaps.set(q.row, []); gaps.get(q.row).push(X(L.x[i])); } });
      const run = (u, x0, x1, ys) => { let x = x0; ctx.beginPath(); for (const g of [...(gaps.get(u) || []).sort((a, b) => a - b), Infinity]) { const e = Math.min(x1, g - 5); if (e > x) for (const y of ys) { ctx.moveTo(x, y); ctx.lineTo(e, y); } if (g + 5 > x) x = g + 5; if (x >= x1) break; } ctx.stroke(); };
      // Lines of the rows. A declared stream is a graduated rail, because it keeps its events.
      const cut = W - RIGHT + 4;
      const concerned = (id) => !lights || [...lights].some((i) => steps[i].from === id || steps[i].to === id);
      if (!layer) for (const g of L.groups) for (const u of g.g.units) {
        const lead = u === g.g.units[0], a = (lead ? 1 : lerp(0.55, 1, g.o)) * g.near, y = Y(rowY(u)), mine = steps.filter((s) => (s.from === u || s.to === u) && !L.apart(s)), first = mine.length ? X(Math.min(...mine.map((s) => L.x[s.i]))) : 1e9, stream = P.unit.get(u).kind === "stream", dim = concerned(u) ? 1 : Math.max(0.35, faint);
        if (a < 0.02) continue;
        ctx.lineWidth = 0.9; ctx.strokeStyle = stream ? col.async : col["ink-3"];
        ctx.globalAlpha = a * dim * 0.4; run(u, L.head - 10, W, [y]);
        if (stream && first < cut) {
          const x0 = Math.max(first, L.head - 16); ctx.globalAlpha = g.near * lerp(0.55, 0.9, g.o) * dim; ctx.lineWidth = 1.1;
          run(u, x0, W, [y - 2.5, y + 2.5]);
          ctx.globalAlpha *= 0.5; ctx.lineWidth = 0.8; ctx.beginPath(); for (let x = x0 + (((first - x0) % 8) + 8) % 8; x < W; x += 8) { ctx.moveTo(x, y + 2.5); ctx.lineTo(x, y + 6); } ctx.stroke();
        }
      }
      if (!layer) ctx.globalAlpha = 0.35; else ctx.globalAlpha = 0;
      ctx.strokeStyle = col["ink-3"]; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(L.head - 10, Y(TOP)); ctx.lineTo(W, Y(TOP)); ctx.stroke();
      // A branch has the parts of the rows that it uses, its bars, and the returns to its callers.
      for (const f of L.planes) {
        if (f.level + 1 !== layer || (P.group.has(f.c.to) && near(f.c.to) < 0.5)) continue;
        const y = (row) => Y(rowY(row)), x0 = X(f.x), x1 = X(f.end) + 40, rows = new Set([...f.bars.map((b) => b.row), ...f.crosses.flatMap((c) => [c.from, c.to]), ...f.steps.flatMap((s) => [s.from, s.to])]);
        const fade = ctx.createLinearGradient(x0, 0, x1, 0); fade.addColorStop(0, F.fade(col["ink-3"], 0.7)); fade.addColorStop(0.8, F.fade(col["ink-3"], 0.5)); fade.addColorStop(1, F.fade(col["ink-3"], 0));
        ctx.globalAlpha = 1; ctx.strokeStyle = fade; ctx.lineWidth = 0.9; for (const row of rows) { ctx.beginPath(); ctx.moveTo(x0, y(row)); ctx.lineTo(x1, y(row)); ctx.stroke(); }
        ctx.fillStyle = col.ink; for (const b of f.bars) if (b.x1 > b.x0) { ctx.beginPath(); ctx.roundRect(X(b.x0), y(b.row) - 3, X(b.x1) - X(b.x0), 6, 3); ctx.fill(); }
        ctx.lineWidth = 1.4; for (const b of f.threads) { ctx.strokeStyle = b.news ? col.async : col.ink; ctx.beginPath(); ctx.moveTo(X(b.x0), y(b.row)); ctx.lineTo(X(b.x1), y(b.row)); ctx.stroke(); }
        ctx.strokeStyle = col.ink; for (const b of f.crosses) if (Math.abs(rowY(b.from) - rowY(b.to)) > 4) { ctx.beginPath(); ctx.moveTo(X(b.x), y(b.from)); ctx.lineTo(X(b.x), y(b.to)); ctx.stroke(); }
        ctx.lineWidth = 1.5; for (const q of f.more) { ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(X(q.x), y(q.row), 4, 0, 7); ctx.fill(); ctx.stroke(); }
      }
      // The time during which a routine runs.
      for (const r of w.runs.filter((r) => on(r.step))) {
        const s = r.step, entry = !r.routine && s.entry, u = P.unit.get(r.unit), v = entry ? 1 : s.cause < 0 || s.entry || P.group.get(s.from) !== P.group.get(s.to) ? 1 : calm(s, L.og(r.unit));
        if (v < 0.03) continue;
        const x0 = X(L.x[s.i]), x1 = X(L.end(r)), y = Y(rowY(r.unit)), b = L.blocks.get(r), h = r.known ? 3 : lerp(3.4, 6, entry || P.group.get(s.from) !== P.group.get(s.to) ? 1 : L.og(r.unit));
        if (x1 < 0 || x0 > W) continue;
        const own = bright(s) || (lights && steps.some((q) => q.host === r && lights.has(q.i)));
        // A message waits in a queue until its routine starts.
        if (r.origin) { ctx.globalAlpha = v * (own ? 0.8 : 0.15); ctx.strokeStyle = col.async; ctx.lineWidth = 1.6; ctx.setLineDash([2, 5]); ctx.beginPath(); ctx.moveTo(X(L.x[r.origin.i]) + 8, y); ctx.lineTo(x0 - 3, y); ctx.stroke(); ctx.setLineDash([]); }
        if (b) {
          ctx.globalAlpha = b.a * (own ? 1 : 0.4); ctx.fillStyle = F.fade(col.ink, dark ? 0.07 : 0.045);
          ctx.beginPath(); ctx.roundRect(x0, y, x1 - x0, b.height, [0, 0, 5, 5]); ctx.fill();
        }
        ctx.globalAlpha = idle(s) * v * (own ? (r.known ? 0.7 : 0.94) : Math.max(0.2, faint));
        ctx.fillStyle = entry ? col["ink-3"] : u && (u.kind === "entity" || u.kind === "queries") ? col.data : col.ink;
        // A bar is thick while its routine works and thin while the routine waits for another element.
        const waits = entry ? [[x0, x1]] : steps.filter((q) => q.cause === s.i && q.i !== s.i && !q.by && ["call", "query", "store", "read"].includes(q.kind) && q.from !== q.to && L.apart(q) === L.apart(s)).map((q) => [X(L.x[q.i]), X(L.last(q.i))]).sort((a, b) => a[0] - b[0]);
        const slim = Math.max(1.4, h * 0.26);
        ctx.fillRect(x0, y - slim / 2, Math.max(6, x1 - x0), slim);
        let bar = x0;
        for (const [a, b] of [...waits, [Math.max(x0 + 6, x1), 0]]) { if (a > bar + 0.5) { ctx.beginPath(); ctx.roundRect(bar, y - h / 2, a - bar, h, Math.min(h / 2, (a - bar) / 2)); ctx.fill(); } bar = Math.max(bar, b); }
        if (b) {
          ctx.save(); ctx.beginPath(); ctx.rect(x0, y, Math.max(0, b.width - 6), b.height); ctx.clip(); ctx.font = F.font.mono(CODE); ctx.textBaseline = "middle";
          const chosen = state.sel[0] === "s" ? steps[Number(state.sel.slice(2))] : null;
          r.lines.forEach((q, i) => {
            const hh = b.heights[i] / LINE; if (hh < 0.45) return;
            const yy = y + b.at[i] + LINE * 0.5 + 2, mark = chosen && chosen.host === r && chosen.via.span.line === q.n;
            if (yy < -20 || yy > H + 20) return;
            ctx.globalAlpha = clamp(hh * 2 - 1, 0, 1) * b.a * (own ? (q.step || b.b < 0.5 ? 1 : 0.72) : 0.3);
            if (mark) { ctx.fillStyle = F.fade(col.index, 0.2); ctx.fillRect(x0, yy - LINE / 2, b.width, LINE); }
            let xx = x0 + 12;
            for (const [text, cls] of q.tokens) { ctx.fillStyle = TOKEN[cls] ? col[TOKEN[cls]] : col.ink; ctx.fillText(text, xx, yy); xx += text.length * codeWidth(); }
          });
          ctx.restore(); ctx.textBaseline = "alphabetic";
        }
      }
      // The time during which an entity finds or creates an instance.
      for (const s of steps.filter(on)) if (s.kind === "store" && s.from !== s.to) { const v = calm(s, L.visible(s)), y = Y(rowY(s.to)), h = lerp(3.4, 6, L.visible(s)); if (v < 0.03) continue; ctx.globalAlpha = idle(s) * v * (bright(s) ? 0.94 : faint); ctx.fillStyle = col.data; ctx.beginPath(); ctx.roundRect(X(L.x[s.i]), y - h / 2, L.last(s.i) - L.x[s.i], h, h / 2); ctx.fill(); }
      // Connections.
      const firm = (unit, x) => w.runs.some((q) => q.unit === unit && L.x[q.step.i] < x && L.end(q) > x - 1 && L.visible(q.step) > 0.5 && !L.apart(q.step));
      for (const s of steps.filter(on).sort((a, b) => bright(a) - bright(b) || a.i - b.i)) {
        const open = L.visible(s), v = calm(s, open), x = X(L.x[s.i]);
        if (near(s.to) < 0.03 && P.group.has(s.to) || x < L.head - 12 || x > W + 20) continue;
        const src = L.source(s), ya = Y(rowY(s.from)), yb = Y(rowY(s.to)), y0 = src ? lerp(ya, Y(src.y), src.a) : ya, dir = Math.sign(yb - y0) || 1, line = F.line(s.kind, F.targetKind(ix, s.to)), strong = lights && lights.has(s.i), dim = (bright(s) ? 1 : faint) * idle(s), color = s.entry ? col["ink-3"] : strong && line.color === "ink-2" ? col.ink : col[line.color];
        ctx.globalAlpha = v * dim;
        if (s.from === s.to) continue;
        if (src && src.a > 0.3) { ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.globalAlpha *= src.a * 0.8; ctx.setLineDash(line.dash ? [4, 3] : []); ctx.beginPath(); ctx.moveTo(X(src.x), y0); ctx.lineTo(x, y0); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = v * dim; }
        if (Math.abs(yb - y0) < 4) continue;
        let mid = null;
        const passed = (passing[s.i] || []).map((q) => Y(q.y)).sort((a, b) => a - b);
        // A row line is interrupted by the connection. A bar interrupts the connection, because it states a duration.
        const bars = open < 0.5 ? [] : (passing[s.i] || []).filter((q) => q.bar && firm(q.row, L.x[s.i])).map((q) => q.y);
        // A request that causes no later work has a thinner line than the main flow.
        const wide = (line.w + 2) * lerp(0.45, 1, open) * (s.entry && s.section.waves && !s.section.waves.length ? 0.55 : 1) + Math.min(3, ((s.count || 1) - 1) * 0.6) + (strong || (hot && hot.key === `s:${s.i}`) ? 1 : 0);
        F.thread(ctx, [[x, y0 + dir * (src && src.a > 0.5 ? 0 : 2)], [x, yb - dir * 4]], { w0: wide, w1: Math.max(1.2, line.w * 0.5) * lerp(0.75, 1, open) + (strong ? 0.7 : 0), color, dash: line.dash, phase: strong && !still ? now * 0.024 : 0 });
        for (const q of bars) { const y = Y(q); ctx.fillStyle = halo; ctx.fillRect(x - 5, y - 6.5, 10, 13); ctx.fillStyle = col.ink; ctx.fillRect(x - 6, y - 3, 12, 6); }
        ctx.fillStyle = s.cond ? halo : color; ctx.strokeStyle = color; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(x, yb, (s.kind === "store" ? 3 : 4.2) * lerp(0.55, 1, open), 0, 7); ctx.fill(); ctx.stroke();
        if (state.sel === `s:${s.i}`) { ctx.strokeStyle = col.index; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(x, yb, 8.5, 0, 7); ctx.stroke(); }
        if (open > 0.5 && crosses(ix, s.from, s.to, state.profile)) {
          const stops = [Math.min(y0, yb), ...passed, Math.max(y0, yb)]; let best = 0; for (let i = 1; i < stops.length; i++) if (!best || stops[i] - stops[i - 1] > stops[best] - stops[best - 1] + 1) best = i;
          mid = (stops[best] + stops[best - 1]) / 2; F.crossMark(ctx, x, mid, Math.PI / 2, color);
        }
        if (s.commit && !(trace && trace.taken.get(s.i) || {}).failed) { const r = w.runs.find((r) => r.step === s), a = L.og(s.to), long = F.measure("commit", F.font.text(13)), e = r ? X(L.end(r)) : x + 9, cx = r && e - x > long + 12 ? e - long - 5 : e + 2; ctx.globalAlpha = a * v * dim; ctx.fillStyle = col.data; ctx.font = F.font.text(13); ctx.fillText("commit", cx, yb + 16); }
      }
      // A ring marks a branch point, and the condition of the branch stands at the start of its plane.
      ctx.font = labelFont; ctx.lineJoin = "round";
      for (const f of L.planes) {
        if ((layer && f.level + 1 !== layer) || (P.group.has(f.c.to) && near(f.c.to) < 0.5)) continue;
        const x = X(f.x), y = Y(rowY(f.c.to)), say = (text, x, y, color) => { ctx.strokeStyle = halo; ctx.lineWidth = 4; ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y); };
        ctx.globalAlpha = 1;
        if (!layer) { ctx.fillStyle = halo; ctx.strokeStyle = col.ink; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill(); ctx.stroke(); continue; }
        if (f.text) { let text = f.text; while (text.length > 6 && F.measure(text, labelFont) > 190) text = `${text.slice(0, -4)}...`; const at = session.deep ? [2, -10] : placeOf(x, y, F.measure(text, labelFont)); f.at = at; if (at) say(text, x + at[0], y + at[1], f.text.endsWith("!") && !f.resumed ? col.fail : col.ink); }
        if (f.response) {
          // The faint label stands below the row where the response in front has its value above the row.
          const at = X(f.response.x), row = Y(rowY(f.response.row)), begin = X(L.end(w.runs.find((r) => r.step === steps[trace.section.first] && !r.routine))), wide = F.measure(`response  ${trace.response}`, labelFont) + 24;
          say("response", at + 8, !session.deep && at + 8 < begin + wide && at + 80 > begin ? row + 21 : row - 9, col["ink-2"]);
        }
      }
      // Labels. The columns leave room for each of them.
      ctx.font = labelFont; ctx.lineJoin = "round";
      for (const s of steps.filter(on)) for (const q of L.labels[s.i]) {
        const x = X(L.x[s.i]); if (x > W || x < L.head - 12) continue;
        // On one plane, a faint label is left out where a label in front has the same place.
        if (layer && !session.deep) { const box = [x + 6, Y(q.y) - 13, x + 10 + q.w, Y(q.y) + 4]; if (fixed().some((b) => meets(box, b)) || faintAt.some((b) => meets(box, b))) continue; faintAt.push(box); }
        ctx.globalAlpha = Math.max(0.55, idle(s)) * q.alpha * (bright(s) || (s.by && steps.some((o) => o.by === s.by && lights.has(o.i))) ? 1 : Math.max(0.16, faint)); ctx.strokeStyle = halo; ctx.lineWidth = 4; ctx.strokeText(q.text, x + 8, Y(q.y)); ctx.fillStyle = col[q.tone]; ctx.fillText(q.text, x + 8, Y(q.y));
      }
      // The steps that the pointer lights have their labels where these have free room.
      if (layer) { ctx.restore(); return; }
      if (hot && !state.sel) {
        const list = point ? [...point].sort((a, b) => a - b).map((i) => steps[i]) : steps.filter(beside), boxes = steps.flatMap((s) => L.labels[s.i].filter((q) => q.alpha > 0.3).map((q) => [X(L.x[s.i]) + 4, Y(q.y) - 14, X(L.x[s.i]) + 12 + q.w, Y(q.y) + 5])), small = F.font.text(14);
        ctx.font = small;
        for (const s of list) {
          const text = (s.op === "create" ? "create" : s.op === "lookup" ? "find" : s.label || "").replace(/^%/, ""), x = X(L.x[s.i]), y = Y(rowY(s.to)) - 7;
          if (!text || s.from === s.to || x < L.head - 12 || L.labels[s.i].some((q) => q.row === s.to && q.alpha > 0.3)) continue;
          const box = [x + 4, y - 12, x + 10 + F.measure(text, small), y + 4];
          if (boxes.some((b) => box[0] < b[2] && b[0] < box[2] && box[1] < b[3] && b[1] < box[3])) continue;
          boxes.push(box); ctx.globalAlpha = glow; ctx.strokeStyle = halo; ctx.lineWidth = 4; ctx.strokeText(text, x + 7, y); ctx.fillStyle = col[{ store: "data", query: "data", read: "data", changes: "data", call: "ink-2" }[s.kind] || "async"]; ctx.fillText(text, x + 7, y);
        }
        ctx.font = labelFont;
      }
      for (const c of w.sections) if (c.kind !== "main" && c.waves.length) { const r = w.runs.find((r) => r.step === steps[c.first] && !r.routine), x = X(L.end(r)) + 10; if (x < L.head - 12) continue; ctx.globalAlpha = (lights ? 0.4 : 1); ctx.fillStyle = col["ink-2"]; const said = trace && c === trace.section && trace.response ? trace.response : "", after = w.sections[w.sections.indexOf(c) + 1], most = (after ? X(L.x[after.first]) : W) - x - 16;
        ctx.fillText("response", x, Y(TOP) - 9);
        if (said) { const failed = !!trace.raised, x1 = x + F.measure("response", labelFont) + 9; let text = said; while (text.length > 4 && F.measure(text, labelFont) > most - (x1 - x)) text = text.slice(0, -4) + "..."; ctx.fillStyle = failed ? col.fail : col["index-ink"]; if (F.measure(text, labelFont) <= most - (x1 - x)) ctx.fillText(text, x1, Y(TOP) - 9); } }
      ctx.restore();
      // Titles of the rows.
      const put = (g) => F.drawGlyph(ctx, g), main = w.sections.length && w.sections[0].kind === "main";
      put({ sigil: "->", label: main ? "Operator" : "HTTP", x: LEFT, y: Y(TOP) + 7, size: 22, a: lights ? 0.5 : 1, color: "ink-2" });
      for (const g of L.groups) {
        if (g.near < 0.05) continue;
        const busy = !lights || g.g.units.some(concerned), low = Math.max(0.3, faint), a = (busy ? 1 : low) * g.near;
        if (!ix.single) put({ sigil: "", label: g.id, x: LEFT + shift(g.id).x, y: Y(g.line) + 8 + shift(g.id).y, size: lerp(28, 22, g.o) * shift(g.id).k, a, color: g.o > 0.5 ? "ink-3" : "ink", sel: state.sel === `g:${g.id}` });
        for (const u of g.g.units) {
          const lead = ix.single && u === g.g.units[0], alpha = lead ? 1 : lerp(clamp((L.pitch - 17) / 5, 0, 1) * (hot && group === g.id ? lerp(0.72, 1, glow) : 0.72), 1, g.o), size = (lead ? lerp(25, 22, g.o) : lerp(REST, 22, g.o)) * shift(u).k, q = F.glyphOf(ix, u), b = bracketOf(ix, u, state.profile);
          if (alpha > 0.02) put({ ...q, x: LEFT + (ix.single ? (u === g.g.units[0] ? 0 : lerp(20, 0, g.o)) : lerp(P.titles + 34, P.titles + 26, g.o)) + shift(u).x, y: Y(rowY(u)) + size * 0.33, size, a: g.near * alpha * (concerned(u) ? 1 : low), sel: state.sel === `u:${u}` || (lead && state.sel === `g:${g.id}`), bracket: g.o > 0.9 ? b : "", planned: true });
        }
      }
    };

    // ---- Pointer ----
    const find = (px, py) => {
      const at = (kind, id, more) => ({ kind, id: String(id), key: `${kind}:${id}`, x: px, y: py, ...more }), { w } = P;
      if (px < L.head - 14) {
        const g = L.groups.find((g) => g.near > 0.5 && Y(g.top) <= py && py <= Y(g.bottom));
        if (!g) return null;
        if (g.o < 0.5 || (!ix.single && px < LEFT + P.titles + 10)) return at("g", g.id, { unit: g.g.units[0] });
        const u = g.g.units.reduce((a, b) => (Math.abs(Y(rowY(b)) - py) < Math.abs(Y(rowY(a)) - py) ? b : a));
        return at("u", u, { unit: u });
      }
      // Connections that share a position differ in the row at which they end.
      let best = null, low = 9;
      for (const s of w.steps) {
        if (L.levelOf(s) || s.from === s.to || (P.group.has(s.to) && near(s.to) < 0.5)) continue;
        const x = X(L.x[s.i]), src = L.source(s), ya = src ? Y(src.y) : Y(rowY(s.from)), yb = Y(rowY(s.to));
        let d = py > Math.min(ya, yb) - 6 && py < Math.max(ya, yb) + 7 ? Math.abs(x - px) : 99;
        for (const q of L.labels[s.i]) if (q.alpha > 0.5 && py > Y(q.y0) && py < Y(q.y1) && px > x && px < x + q.w + 12) d = Math.min(d, 2);
        if (src && Math.abs(py - Y(src.y)) < LINE / 2 && px > X(L.x[s.host.step.i]) && px < x) d = Math.min(d, 3);
        d += Math.min(0.9, Math.abs(yb - py) / 1000);
        if (d < low) { low = d; best = s; }
      }
      if (best) return at("s", best.i, { step: best.i, unit: best.host && L.source(best) ? best.host.unit : best.to });
      const run = w.runs.filter((r) => r.lines && !L.levelOf(r.step)).find((r) => { const y = Y(rowY(r.unit)), b = L.blocks.get(r); return py > y - 8 && py < y + 8 + (b ? b.height : 0) && px >= X(L.x[r.step.i]) && px <= X(L.end(r)); });
      if (run) return at("r", run.routine, { step: run.step.i, unit: run.unit });
      const g = L.groups.find((g) => g.near > 0.5 && g.o < 0.5 && Y(g.top) <= py && py <= Y(g.bottom));
      return g ? at("g", g.id, { unit: g.g.units[0] }) : null;
    };
    const subject = (hit) => {
      if (hit.kind !== "s") return hit.id;
      const s = P.w.steps[Number(hit.id)], e = s.edges[0], event = e && e.event ? `${e.to}${e.event}` : "";
      return s.kind === "publish" && ix.events.has(event) ? event : ix.kindOf(s.target) ? s.target : s.to;
    };
    const describe = (hit) => {
      if (hit.kind !== "s" && hit.kind !== "r") return null;
      if (hit.kind === "r") return [[ix.titleOf(hit.id)], [F.place(ix, ix.routines.get(hit.id).span), "quiet"]];
      const s = P.w.steps[Number(hit.id)], e = s.edges[0];
      if (!e) return [[s.from === "~http" ? `An HTTP client calls ${ix.titleOf(s.target)}` : "The operator runs main()"]];
      return [[F.sentence(ix, e) + (s.count > 1 ? `, ${s.count} times` : "")], ...(L.source(s) ? [] : [[F.sourceLine(ix, e.span), "code"]]), [`${F.place(ix, e.span)}${s.cond ? ", depends on a branch" : ""}`, "quiet"]];
    };
    // ---- The page ----
    const tick = () => {
      const now = performance.now(), dt = Math.min(250, now - last); last = now;
      let moving = stale, lighting = false, turning = false;
      stale = false;
      for (const [k, v] of target) { const c = of(k); if (Math.abs(v - c) > 0.002) { open.set(k, c + (v - c) * (1 - Math.exp(-dt / 105))); moving = true; } else if (c !== v) { open.set(k, v); moving = true; } }
      if (right !== room) { right = Math.abs(room - right) < 1 || still ? room : right + (room - right) * (1 - Math.exp(-dt / 105)); moving = true; }
      if (moving) relayout(); else if (anchor && !anchor.key && !goal) { settle(); moving = !!goal; }
      if (goal) { const e = still ? 1 : 1 - Math.exp(-dt / 120); cam = { x: lerp(cam.x, goal.x, e), y: lerp(cam.y, goal.y, e) }; if (Math.abs(cam.x - goal.x) + Math.abs(cam.y - goal.y) < 0.6) { cam = goal; goal = null; } moving = true; }
      if (state.hover && glow < 1) { glow = Math.min(1, glow + dt / 180); lighting = true; }
      const deep = session.deep && L.planes.length ? 1 : 0;
      if (spread !== deep) { spread = still || Math.abs(deep - spread) < 0.004 ? deep : clamp(spread + Math.sign(deep - spread) * dt / 750, 0, 1); if (!moving && !dirty) arrange(); lighting = lighting || spread !== deep; turning = true; }
      const lights = !still && lit(), flow = lights && [...lights].some((i) => F.line(P.w.steps[i].kind, "").dash);
      if (moving || dirty || flow || (lighting && !turning)) { dirty = false; paint(now); }
      kept = { ix, open, target, cam, request };
      if (moving || flow || lighting) next(); else awake = false;
    };
    const wake = () => { dirty = true; if (!awake && !gone) { awake = true; last = performance.now(); next(); } };
    const next = () => soon(tick);

    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    over.width = W * dpr; over.height = H * dpr;
    canvas.style.cssText += ";transform-origin:0 0;pointer-events:none";
    over.style.cssText = canvas.style.cssText;
    for (const el of [...sheets, air]) { el.width = W * dpr; el.height = H * dpr; el.style.cssText = canvas.style.cssText; }
    ground.width = W + 2 * SIDE; ground.height = H; ground.style.cssText = `position:absolute;left:0;top:0;width:${W + 2 * SIDE}px;height:${H}px;transform-origin:0 0;pointer-events:none`;
    const box = document.createElement("div");
    box.style.cssText = "position:absolute;inset:0;overflow:clip";
    box.append(ground, ...[...sheets].reverse(), air, canvas, over);
    host.append(box);
    host.addEventListener("pointerdown", (e) => { down = local(e); });
    host.addEventListener("click", press);
    F.readTokens();
    if (request && request !== session.entry) Object.assign(session, { entry: request, args: null, choice: null });
    follow(); measure(); retrace(); paint(performance.now()); wake(); seen = performance.now(); soon(play);
    const row = (id) => (P.group.has(id) ? id : ix.unitOf(id));
    const view = {
      update({ selection, hit, covered }) {
        room = covered || 0;
        const sel = selection && !selection.startsWith("link:") ? selection : "", picked = state.picked && subject({ kind: state.picked[0], id: state.picked.slice(2) }) === sel;
        if (!sel || !picked) state.picked = "";
        state.sel = !sel ? "" : picked ? state.picked : `${P.groups.some((g) => g.id === sel) ? "g" : P.group.has(sel) ? "u" : ix.routines.has(sel) ? "r" : "x"}:${sel}`;
        if ((hit && hit.key) !== (state.hover && state.hover.key)) { if (!hit || !state.hover) glow = still ? 1 : 0; state.hover = hit; }
        wake();
      },
      positions() {
        const r = host.getBoundingClientRect(), found = new Map(), put = (id, x, y, sigil, label, size) => { const [px, py] = project(x, y, 0); found.set(id, { x: r.left + px, y: r.top + py - size * 0.6, w: F.glyphParts(sigil, label, size).w, h: size * 1.2, size }); };
        for (const run of P.w.runs) if (run.routine && !run.known && near(run.unit) > 0.5) found.set(run.routine, { x: r.left + X(L.x[run.step.i]), y: r.top + Y(L.rows.get(run.unit)) - 8, w: Math.max(8, L.end(run) - L.x[run.step.i]), h: 16 });
        for (const g of L.groups) {
          if (!ix.single) put(g.id, LEFT, Y(g.line), "", g.id, lerp(28, 22, g.o));
          for (const u of g.g.units) { const q = F.glyphOf(ix, u), lead = ix.single && u === g.g.units[0]; put(u, LEFT + (ix.single ? (lead ? 0 : lerp(20, 0, g.o)) : lerp(P.titles + 34, P.titles + 26, g.o)), Y(L.rows.get(u)), q.sigil, q.label, lerp(lead ? 25 : REST, 22, g.o)); }
        }
        return found;
      },
      place(id, at) {
        if (!at) moved.delete(id);
        else if (!ix.routines.has(id) || P.group.has(id)) { const b = view.positions().get(id), r = host.getBoundingClientRect(); if (b) moved.set(id, { x: at.x - b.x + r.left, y: at.y - b.y - b.h / 2 + r.top, k: at.k }); }
        wake();
      },
      // The vertical keys go along the rows, and the horizontal ones along the causal order.
      step(from, way) {
        const rows = P.order.filter((u) => near(u) > 0.5), at = rows.indexOf(row(from));
        if (way === "up" || way === "down") return rows[at + (way === "down" ? 1 : -1)] || "";
        const runs = P.w.runs.filter((r) => r.lines).sort((a, b) => L.x[a.step.i] - L.x[b.step.i]), own = runs.findIndex((r) => r.routine === from);
        const found = own >= 0 ? runs[own + (way === "right" ? 1 : -1)] : runs.find((r) => r.unit === row(from));
        return found ? found.routine : "";
      },
      hit(x, y) { const { hit, f } = pick(x, y); if (f !== peek) { peek = f; arrange(); } return hit && { ...hit, id: subject(hit), at: hit.id, lines: describe(hit) }; },
      pan(dx, dy) { goal = null; anchor = null; cam = limit({ x: cam.x + dx, y: cam.y + dy }); wake(); },
      zoom(factor, x, y) { zoom(clamp(Math.log(factor) * 1.1, -0.45, 0.45), ...unproject(x, y, 0)); return true; },
      // Turns the page. A page without branches has no depth and does not turn.
      turn(dx, dy) { if (!session.deep || !L.planes.length) return false; pose.a = clamp(pose.a + dx * 0.18, -55, 55); pose.b = clamp(pose.b - dy * 0.18, -40, 40); arrange(); return true; },
      planes: () => L.planes, project, unproject, branchAt, enter,
      fit() { Object.assign(pose, REST_POSE); for (const k of target.keys()) if (k[0] !== "p") setOpen(k, resting(k)); anchor = null; goal = { x: 0, y: 0 }; wake(); },
      restyle() { F.readTokens(); paint(performance.now()); },
      camera: () => ({ ...cam }),
      retrace() { retrace(); wake(); },
      restart() { clock = 0; spoken = -1; aim = null; stood = -1; },
      stepBy, pick, stops: () => stops, at: () => reached(),
      play() { session.paused = false; manual = false; aim = null; spoken = -1; if (clock >= span) clock = 0; },
      hold() { stood = reached(); session.paused = true; manual = true; tellStop(); },
      // Moves the trace to one time, in seconds, and returns the length of the trace.
      seek(t) { clock = Math.min(t, span); spoken = -1; aim = null; light(clock); return span; },
      trace: () => trace,
      beats: () => beats,
      pass,
      release() { gone = true; clearTimeout(snapTimer); if (shown === view) shown = null; },
      // The kinds of line and mark that are on the page.
      signs() {
        const seen = new Set();
        for (const s of P.w.steps) { const x = X(L.x[s.i]); if (x < L.head || x > W) continue; seen.add(KIND[s.kind]); if (s.commit && L.og(s.to) > 0.5) seen.add("commit"); if (L.visible(s) > 0.5 && crosses(ix, s.from, s.to, state.profile)) seen.add("network"); }
        return Object.keys(WORD).filter((k) => seen.has(k));
      },
      // Lists the overlaps of labels, lines, and marks.
      check: () => Atlas.loom.check(P.w, { x: L.x, y: (id) => L.rows.get(id), visible: L.visible, labels: (s) => L.labels[s.i].filter((q) => q.text), commits: L.commits() }),
      spot: (i) => [X(L.x[i]), Y(L.rows.get(P.w.steps[i].to))],
      program: P, open: setOpen, extent: () => ({ width: L.width, height: L.height, head: L.head }),
    };
    shown = view;
    return view;
  };

  const sign = (el, kind) => {
    if (kind === "network") return el("i", { class: "sample", "data-crosses": true });
    if (kind !== "commit") return el("i", { class: "sample", "data-kind": kind });
    return el("i", { style: "color:var(--data);font:400 13px/1 var(--text);width:auto" }, "commit");
  };
  Atlas.loom.view = () => shown;
  Atlas.loom.session = session;
  // The loom is off. A page offers it when this constant is true.
  const OFFERED = false;
  if (OFFERED) Atlas.forms.unshift({
    id: "loom", label: "Loom", levels: ["units"], whole: true, html: true,
    requests: (ix) => program(ix, FULL).entries.map((e) => ({ id: e.id, label: e.kind === "main" ? "main()" : ix.titleOf(e.id) })),
    legend: (ix, el) => (shown ? shown.signs() : []).map((kind) => el("span", {}, sign(el, kind), WORD[kind])),
    render: (host, scene, { ix, state, size }) => create(host, ix, { W: size.w, H: size.h, profile: state.profile, request: state.request || "" }),
  });
})();
