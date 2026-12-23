// Shows the body of a routine: its source with a link at every call, a drawing
// of its control flow beside the lines, and its callers and callees.
window.Atlas = window.Atlas || {};
(() => {
  "use strict";

  const ROW = 24, LANE = 20, LEFT = 20, CALLEE = 46;
  const STOPS = {
    entry: "M-6 0H6", call: "M0 0H8M8 -5L18 0L8 5Z", message: "M0 0H4M7 0H11M11 -5L21 0L11 5Z", publish: "M0 0H5M8 0H16M10 -5L16 0L10 5", store: "M0 0H8M8 -4H16V4H8Z", query: "M0 0H2M5 0H7M10 0H16M12 -4L16 0L12 4",
    read: "M0 0H2M5 0H7M10 0H16M12 -4L16 0L12 4", consume: "M-9 -5L0 0L-9 5", return: "M-7 0H7", error: "M-7 0H7", jump: "M-5 -3L0 3L5 -3",
  };
  const ENDS = new Set(["return", "break", "continue"]);
  const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const list = (x) => x || [];

  // Finds the text in the span of a relation that denotes its target, as a
  // start and an end in UTF-16 units of the file.
  const locate = (ix, e, routine) => {
    const file = e.span && ix.model.files[e.span.file];
    if (!file || !e.span.line || e.span.file !== routine.span.file) return null;
    const base = ix.offset(e.span.file, e.span.start), text = file.text.slice(base, ix.offset(e.span.file, e.span.end));
    const bare = Atlas.stripSigil(ix.titleOf(e.to)).split(/[.%]/).pop();
    const from = (m, skip) => m && [base + m.index + (skip || 0), base + m.index + m[0].trimEnd().length];
    if (e.kind === "publish" || e.kind === "cancel" || e.kind === "lag" || e.kind === "rewind") return from(/[\w:$]+~>\w*/.exec(text)) || from(/\w+/.exec(text));
    if (e.kind === "create" || e.kind === "lookup" || (e.kind === "read" && ix.kindOf(e.to) === "unit")) {
      return from(new RegExp(`(?:\\w+::)?\\$${escaped(bare)}\\b`).exec(text)) || from(/(?:\w+::)?\$\w+/.exec(text)) || from(/\w+/.exec(text));
    }
    // The call of the relation is the one whose parentheses end the span.
    const find = new RegExp(`(?:\\w+::)?(?:[@$]\\w+(?:~>)?\\.)?[@%]?\\b${escaped(bare)}(?=\\s*\\()`, "g");
    let best = null, distance = Infinity;
    for (let m; (m = find.exec(text));) {
      let depth = 0, at = m.index + m[0].length;
      for (; at < text.length; at++) {
        if (text[at] === "(") depth++;
        else if (text[at] === ")" && --depth === 0) break;
      }
      if (Math.abs(text.length - 1 - at) < distance) { distance = Math.abs(text.length - 1 - at); best = m; }
    }
    return from(best) || from(new RegExp(`(?:\\w+::)?[@%$]?\\b${escaped(bare)}\\b`).exec(text)) || from(/[@$%\w]+/.exec(text));
  };

  // Source lines as list items, with links over the given ranges.
  const lines = (ix, span, ranges, el, link) => {
    const file = ix.model.files[span.file], start = ix.offset(span.file, span.start), end = ix.offset(span.file, span.end);
    const from = file.text.lastIndexOf("\n", start - 1) + 1, to = file.text.indexOf("\n", end) < 0 ? file.text.length : file.text.indexOf("\n", end);
    const items = [];
    let at = from;
    // The tokens depend on the text before the span, such as an open comment.
    const rows = Atlas.highlight(file.text.slice(from, to));
    const indent = Math.min(...file.text.slice(from, to).split("\n").filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)[0].length));
    for (const row of rows) {
      const code = el("span", { class: "code" });
      let skip = Number.isFinite(indent) ? indent : 0;
      for (let [text, cls] of row) {
        const cut = Math.min(skip, text.length);
        skip -= cut;
        let here = at + cut;
        at += text.length;
        text = text.slice(cut);
        while (text) {
          const range = ranges.find((r) => r.from < here + text.length && r.to > here);
          let part = text, holder = code;
          if (range && range.from > here) part = text.slice(0, range.from - here);
          else if (range) {
            part = text.slice(0, range.to - here);
            if (!range.a || range.a.parentNode !== code) range.a = code.appendChild(link(range));
            holder = range.a;
          }
          holder.append(cls ? el("span", { class: cls }, part) : part);
          text = text.slice(part.length);
          here += part.length;
        }
      }
      at++;
      items.push(el("li", {}, code));
    }
    return items;
  };

  // The source of a declaration, for the pane.
  Atlas.sourceOf = (ix, span, el) => {
    if (!ix.text(span)) return null;
    return el("ol", { class: "source is-quoted", style: `--first:${span.line - 1}` }, ...lines(ix, span, [], el));
  };

  // Draws the control flow. Each step occupies the row of its first line.
  const flow = (ix, routine, items, svg) => {
    const first = routine.span.line, rows = routine.span.endLine - first + 1;
    const y = (line) => (line - first + 0.5) * ROW, root = svg("svg", { "aria-hidden": "true" });
    const tracks = svg("g"), stops = svg("g");
    let widest = LEFT;
    const path = (kind, d, span, title) => {
      const p = svg("path", { class: "track", "data-kind": kind, d });
      if (title) p.append(svg("title", {}, title));
      tracks.append(p);
      if (span) items.push({ el: p, from: span.line, to: span.endLine });
      return p;
    };
    const stop = (kind, x, at, step) => {
      const p = svg("path", { class: "stop", "data-kind": kind, transform: `translate(${x} ${at})`, d: STOPS[kind] || STOPS.call });
      stops.append(p);
      if (step) {
        p.append(svg("title", {}, step.label));
        const hit = svg("rect", { class: "stop-hit", x: x - 10, y: at - ROW / 2, width: 34, height: ROW });
        stops.append(hit);
        items.push({ el: p, hit, from: step.span.line, to: step.span.endLine });
      }
    };
    const down = (x, from, to) => { if (to > from + 0.5) path("main", `M${x} ${from}V${to}`); };
    // Draws steps from `top` on the track at `x` and returns the position
    // where the track continues, or null when the control leaves.
    const block = (steps, x, top, span) => {
      widest = Math.max(widest, x);
      let at = top, line = 0, same = 0;
      for (const s of steps) {
        same = s.span.line === line ? same + 1 : 0;
        line = s.span.line;
        const here = Math.max(at, y(s.span.line) + Math.min(9, same * 4));
        if (ENDS.has(s.kind)) {
          for (const inner of list(s.arms)) block(list(inner.steps), x, here, s.span);
          down(x, at, here);
          stop(s.kind === "return" ? "return" : "jump", x, here, s);
          return null;
        }
        if (!list(s.arms).length) {
          const kind = list(s.edges).length ? Atlas.linkKind(ix.edges[s.edges[0]].kind) : "";
          down(x, at, here);
          at = here;
          if (kind) stop(kind, x, here, s);
          continue;
        }
        const end = Math.max(here, y(s.span.endLine));
        let arms = list(s.arms), through = true, reach = here;
        if (s.kind === "handle") {
          const after = block(list(arms[0].steps), x, here, arms[0].span);
          arms = arms.slice(1);
          through = after != null;
          reach = after == null ? here : after;
          down(x, at, here);
          at = here;
          if (!through) at = null;
        } else {
          down(x, at, here);
          at = here;
          through = !arms.some((a) => a.label === "else" || a.label === "any") || s.kind === "loop";
        }
        let joined = false;
        for (const a of arms) {
          const start = Math.max(here + 8, y(a.span.line)), side = x + LANE, handler = s.kind === "handle";
          path(handler ? "handle" : "arm", `M${x} ${here}C${x} ${here + 9} ${side} ${here + 3} ${side} ${here + 14}V${Math.max(start, here + 14)}`, a.span, a.label);
          const last = block(list(a.steps), side, Math.max(start, here + 14), a.span);
          if (last == null) continue;
          const close = Math.max(last, Math.min(end, y(a.span.endLine)));
          down(side, last, close);
          if (s.kind === "loop") {
            path("loop", `M${side} ${close}c0 8 12 8 12 0V${here + 12}c0 -8 -8 -10 -${LANE + 4} -11m5 -4l-5 4l5 4`, a.span, "The next round starts here.");
            widest = Math.max(widest, side + 12);
          } else {
            path("arm", `M${side} ${close}C${side} ${close + 9} ${x} ${close + 3} ${x} ${close + 13}`);
            joined = true;
          }
        }
        if (through) {
          if (at == null) at = reach;
          down(x, Math.max(at, here), end);
          at = end;
        } else if (joined) at = end;
        else return null;
      }
      return at;
    };
    stop("entry", LEFT, 5);
    const last = block(list(routine.steps), LEFT, 5, routine.span), end = rows * ROW - 7;
    if (last != null) {
      down(LEFT, last, end);
      stop("return", LEFT, end);
    }
    const width = widest + 26;
    root.setAttribute("width", width);
    root.setAttribute("height", rows * ROW);
    root.append(tracks, stops);
    return { root, width };
  };

  // Returns the page of a routine. `ctx` is the context of the lenses.
  Atlas.body = (routine, ctx, notes) => {
    const { ix, el } = ctx, svg = Atlas.svg, page = el("div", { class: "workspace body-page" });
    if (!ix.text(routine.span)) {
      page.append(el("div", { class: "empty" }, el("h2", {}, ix.titleOf(routine.id)), el("p", {}, "The model holds no source text for this routine.")));
      return { page, arrange() {}, stop() {} };
    }
    const ranges = [], callees = new Map(), callers = new Map();
    const target = (map, id, kind, edge) => {
      const key = id;
      if (!map.has(key)) map.set(key, { id, kind, edges: [] });
      if (edge) map.get(key).edges.push(edge);
      return map.get(key);
    };
    for (const e of ix.out(routine.id)) {
      const at = locate(ix, e, routine);
      target(callees, e.to, Atlas.linkKind(e.kind), e);
      if (at && !ranges.some((r) => r.from < at[1] && r.to > at[0])) ranges.push({ from: at[0], to: at[1], id: e.to });
    }
    for (const e of ix.in(routine.id)) {
      const f = ix.flow(e);
      target(callers, e.from, f ? f.kind : "call", e);
      if (e.kind === "consume") {
        const text = ix.text(routine.span), m = /<~\s*((?:\w+::)?[$\w]+(?:~>\w*)?)/.exec(text.split("{")[0]);
        const base = ix.offset(routine.span.file, routine.span.start);
        if (m) ranges.push({ from: base + m.index + m[0].length - m[1].length, to: base + m.index + m[0].length, id: e.from });
      }
    }
    for (const r of list(ix.routes.get(routine.id))) callers.set(`route ${r.path}`, { id: r.external ? "~external" : "~internal", kind: "call", route: r, edges: [] });
    if (ix.model.program.entry === routine.id) target(callers, "~operator", "call");
    ranges.sort((a, b) => a.from - b.from);

    const link = (r) => {
      const a = ctx.ref(r.id);
      a.className = "call-link";
      a.dataset.to = r.id;
      a.textContent = "";
      a.title = `Open ${ix.titleOf(r.id)}`;
      a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); ctx.open(r.id); };
      return a;
    };
    const items = [], drawing = flow(ix, routine, items, svg), first = routine.span.line;
    const rows = lines(ix, routine.span, ranges, el, link), count = routine.span.endLine - first + 1;
    rows.length = Math.min(rows.length, count);
    const noted = notes && notes.lines instanceof Map ? notes.lines : new Map();
    for (const [line, texts] of noted) {
      const li = rows[line - first];
      if (li) for (const n of texts) {
        const note = el("span", { class: "line-note", "data-tone": n.tone || "plain", title: n.text }, el("span", { class: "line-note-text" }, n.text));
        if (n.target) note.append(ctx.ref(n.target));
        li.append(note);
      }
    }
    const source = el("ol", { class: "source", style: `--first:${first - 1}` }, ...rows);
    const view = el("div", { class: "body-view", style: `--flow:${drawing.width}px` }, el("div", { class: "flow" }), source);
    view.firstChild.append(drawing.root);

    const inbound = [...callers.values()], outbound = [...callees.values()];
    // A caller reaches this routine, and a callee is reached by it.
    const targetOf = (t) => t.kind === "call" ? Atlas.targetOf(ix, inbound.includes(t) ? routine.id : t.id) : null;
    const line = (t) => el("i", { class: "sample", "data-kind": t.kind, "data-target": targetOf(t) });
    const end = (t, side) => {
      const place = t.id.startsWith("~"), sigil = ix.sigilOf(t.id), label = t.route ? t.route.path : Atlas.stripSigil(ix.titleOf(t.id));
      const trailing = ["()", "~>", "::"].includes(sigil), mark = el("span", { class: "sigil" }, sigil);
      const where = t.route ? (t.route.external ? "external callers" : "internal callers") : place || ix.single || ix.moduleOf(t.id) === ix.moduleOf(routine.id) ? "" : ix.moduleOf(t.id);
      const a = el(place ? "span" : "a", { class: "body-end", "data-kind": ix.nameOf(t.id), "data-link": t.kind, href: place ? null : "#" }, trailing ? null : mark, el("span", { class: "label" }, label), trailing ? mark : null, where ? el("small", {}, where) : null);
      if (!place) {
        a.dataset.to = t.id;
        a.onclick = (e) => { e.preventDefault(); ctx.open(t.id); };
      }
      return el("li", {}, side === "callers" ? [a, line(t)] : [line(t), a]);
    };
    for (const t of outbound) t.line = Math.min(...t.edges.map((e) => e.span && e.span.line ? e.span.line : routine.span.endLine));
    outbound.sort((a, b) => a.line - b.line);
    const from = el("ul", { class: "body-callers", "aria-label": "Callers" }, ...inbound.map((t) => (t.li = end(t, "callers"))));
    const to = el("ul", { class: "body-callees", "aria-label": "Callees" }, ...outbound.map((t) => (t.li = end(t, "callees"))));
    const wires = svg("svg", { class: "body-wires", "aria-hidden": "true" });
    const frame = el("div", { class: "body-frame" }, inbound.length ? from : null, view, outbound.length ? to : null);
    frame.append(wires);
    page.append(frame);

    // A step and its lines are highlighted together.
    const light = (from, to, own) => {
      rows.forEach((li, i) => li.classList.toggle("is-lit", i + first >= from && i + first <= to));
      for (const it of items) it.el.classList.toggle("is-lit", own ? it === own : it.from >= from && it.to <= to && it.from === from);
    };
    const clear = () => light(0, -1);
    for (const it of items) for (const e of [it.hit, it.el]) if (e) {
      e.addEventListener("pointerenter", () => light(it.from, it.to, it));
      e.addEventListener("pointerleave", clear);
    }
    rows.forEach((li, i) => {
      const line = i + first;
      li.addEventListener("pointerenter", () => {
        const inner = items.filter((it) => it.from <= line && it.to >= line).sort((a, b) => a.to - a.from - (b.to - b.from))[0];
        for (const it of items) it.el.classList.toggle("is-lit", !!inner && it.from === inner.from && it.to === inner.to);
        for (const t of outbound) t.li.classList.toggle("is-lit", t.edges.some((e) => e.span && e.span.line === line));
        for (const w of wires.children) w.classList.toggle("is-dim", !w.dataset.lines.split(" ").includes(String(line)) && [...wires.children].some((x) => x.dataset.lines.split(" ").includes(String(line))));
      });
      li.addEventListener("pointerleave", () => {
        clear();
        for (const t of outbound) t.li.classList.remove("is-lit");
        for (const w of wires.children) w.classList.remove("is-dim");
      });
    });
    for (const t of outbound) {
      t.li.addEventListener("pointerenter", () => {
        const used = new Set(t.edges.map((e) => e.span && e.span.line));
        rows.forEach((li, i) => li.classList.toggle("is-lit", used.has(i + first)));
        for (const it of items) it.el.classList.toggle("is-lit", !!it.hit && used.has(it.from));
      });
      t.li.addEventListener("pointerleave", clear);
    }

    // Places callers and callees beside the lines when the page is wide enough.
    const arrange = () => {
      const width = page.clientWidth - 54;
      if (width <= 0) return;
      frame.className = "body-frame";
      const right = (li) => { let e = li.lastElementChild, x = e.offsetWidth; for (; e && e !== frame; e = e.offsetParent) x += e.offsetLeft; return x; };
      const wide = Math.max(...[...source.children].map((li) => { const s = li.style.width; li.style.width = "max-content"; const w = li.offsetWidth; li.style.width = s; return w; }));
      const need = drawing.width + wide, callers = inbound.length ? 200 : 0, room = outbound.length ? 250 : 0;
      const beside = need + room <= width, both = beside && need + room + callers <= width;
      frame.classList.toggle("has-callees", beside && !!outbound.length);
      frame.classList.toggle("has-callers", both && !!inbound.length);
      wires.replaceChildren();
      for (const t of [...inbound, ...outbound]) t.li.style.top = "";
      if (beside && outbound.length) {
        let y = -Infinity;
        const top = view.offsetTop, tops = [];
        for (const t of outbound) tops.push(y = Math.max(y + CALLEE, (t.line - first) * ROW));
        // The last ones move up when the list is longer than the source.
        let floor = Math.max(count * ROW, CALLEE * outbound.length);
        for (let i = tops.length - 1; i >= 0; i--) { tops[i] = Math.min(tops[i], floor - ROW); floor = tops[i] - CALLEE + ROW; }
        const x2 = to.offsetLeft;
        outbound.forEach((t, i) => {
          t.li.style.top = `${tops[i]}px`;
          for (const line of new Set(t.edges.map((e) => e.span && e.span.line).filter(Boolean))) {
            const li = rows[line - first];
            if (!li) continue;
            const x1 = Math.min(right(li) + 10, x2 - 50), y1 = top + (line - first + 0.5) * ROW, y2 = top + tops[i] + ROW / 2, h = Math.max(30, (x2 - x1) * 0.45);
            wires.append(svg("path", { class: "link", "data-kind": t.kind, "data-target": targetOf(t), "data-lines": String(line), d: `M${x1} ${y1}C${x1 + h} ${y1} ${x2 - h} ${y2} ${x2 - 4} ${y2}` }));
          }
        });
      }
      if (both && inbound.length) {
        const top = view.offsetTop, x1 = from.offsetLeft + from.offsetWidth, x2 = view.offsetLeft + LEFT - 8;
        inbound.forEach((t, i) => {
          t.li.style.top = `${i * CALLEE}px`;
          const y1 = top + i * CALLEE + ROW / 2;
          wires.append(svg("path", { class: "link", "data-kind": t.kind, "data-target": targetOf(t), "data-lines": "", d: `M${x1 + 2} ${y1}C${x1 + 22} ${y1} ${x2 - 20} ${top + 5} ${x2} ${top + 5}` }));
        });
      }
      frame.style.minHeight = `${Math.max(count * ROW, (both ? inbound.length : 0) * CALLEE, (beside ? outbound.length : 0) * CALLEE) + 20}px`;
    };
    const watch = typeof ResizeObserver === "function" ? new ResizeObserver(() => arrange()) : null;
    if (watch) watch.observe(page);
    return { page, arrange, stop: () => watch && watch.disconnect() };
  };
})();
