// Shows a scene in one of the registered forms, moves the camera, and animates
// the way from one view to the next. The first form is the map of type and lines.
window.Atlas = window.Atlas || {};
(() => {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";
  const DESCENT = 520;
  const LEAST = 0.45, MOST = 1.6;
  const n1 = (v) => Math.round(v * 10) / 10;
  const mix = (a, b, t) => a + (b - a) * t;
  const make = (tag, attrs, ...children) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) e.setAttribute(k, v);
    for (const c of children) if (c != null) e.append(c);
    return e;
  };
  Atlas.svg = make;

  const pen = document.createElement("canvas").getContext("2d");
  const DISPLAY = '"Barlow Condensed", "Arial Narrow", sans-serif', TEXT = '"Barlow Semi Condensed", "Arial Narrow", sans-serif', MONO = '"Iosevka Term", ui-monospace, monospace';
  const width = (text, size, font) => {
    pen.font = `400 ${size}px ${font}`;
    return pen.measureText(text).width;
  };
  Atlas.fonts = { DISPLAY, TEXT, MONO, width };
  Atlas.fontsReady = () => document.fonts ? Promise.all([DISPLAY, TEXT, MONO].map((f) => document.fonts.load(`400 20px ${f}`))).catch(() => {}) : Promise.resolve();
  // The kind of unit that a call reaches, which decides the weight of its line.
  Atlas.targetOf = (ix, id) => {
    const unit = ix.units.get(ix.unitOf(id)) || ix.units.get(ix.soleUnit(id));
    return ix.kindOf(id) === "platform" ? "platform" : unit ? { functions: "function", queries: "query" }[unit.kind] || unit.kind : null;
  };
  Atlas.linkId = (l) => `link:${l.from}|${l.kind}|${l.to}`;

  // A form is {id, label, levels, html, space, render(host, scene, ctx),
  // update(state), positions()}. `render` draws into an empty host, which is a
  // g element, or a div when `html` is set. It returns a view, or nothing when
  // the form itself supplies `update` and `positions`. A view has these parts:
  //   update({chosen, selection, hover, impact})   marks the elements
  //   positions()   Map(id -> {x, y, w, h, anchor, size, el}), in the units of
  //                 the host when `space` is "host", and on the screen otherwise
  //   width, height   the extent of the drawing for the camera, or none
  //   least           the least scale at which its text is readable
  //   place(id, at)   moves one element for a transition, or back without `at`
  //   step(id, way), clusters(), plan, release()   optional
  // A form that draws on a canvas has no elements for the pointer, so its view
  // finds them itself, and it can keep a camera of its own:
  //   hit(x, y)       {key, id, lines: [[text, class]]} at a point of the stage, or
  //                   null. `update` receives it as `hit`, and `lines` is the tip.
  //   pan(dx, dy), fit(animate)
  //   zoom(factor, x, y)   returns false when the camera cannot go further
  //   restyle()       draws again after a change of the theme
  // `covered` in `update` is the width at the right side that the pane covers.
  // `whole` states that the form shows the whole program at every level except
  // the body. `requests(ix)` returns [{id, label}], from which `state.request`
  // selects one. `legend(ix, el)` returns the lines of the legend.
  // Elements carry data-id, links carry data-link, and groups data-group-id.
  Atlas.forms = Atlas.forms || [];

  // ----------------------------------------------- the map of type and lines --

  const KINDS = {
    program: "program", module: "module", service: "service", entity: "entity", stream: "stream", query: "query", error: "error", function: "function",
    platform: "platform", client: "caller", "container-process": "process", "container-gateway": "gateway", "container-run": "run", "container-store": "store", "container-log": "log",
  };
  const clip = (text, most) => text.length > most ? `${text.slice(0, most - 1)}\u2026` : text;
  const isLog = (n) => n.kind === "container-log";
  const isStream = (n) => n.kind === "stream" && !n.consumer;

  // The positions of the parts of an element, from its left end and its datum.
  const measure = (n) => {
    const z = Atlas.sizes[n.size], boxed = n.kind.startsWith("container-") && n.size === "containers";
    const left = boxed && !isLog(n) ? 20 : 0;
    const labelFont = n.size === "routines" || n.size === "outside" ? TEXT : DISPLAY;
    const small = n.sigil === "()" || n.sigil === "::" ? 0.72 : 1;
    const m = { z, left, label: clip(n.label, 34), metaY: isLog(n) && boxed ? 28 : z.metaY, marks: [], boxed };
    const labelWidth = width(m.label, z.label, labelFont);
    const sigilWidth = n.sigil === "R" ? 1.02 * z.sigil : 0.5 * z.sigil * small * n.sigil.length;
    if (["()", "::", "~>", "!"].includes(n.sigil)) {
      m.lx = left;
      m.sx = left + labelWidth + (n.sigil === "~>" ? 0.7 * z.gap : 1);
      m.end = m.sx + sigilWidth;
    } else {
      m.sx = left;
      m.lx = left + sigilWidth + (n.sigil ? z.gap : 0);
      m.end = m.lx + labelWidth;
    }
    let meta = 0;
    if (n.offer != null) {
      const line = (word, items) => width(`${word} `, 15, TEXT) + width(items || "nothing", 15, MONO);
      meta = line("publishes", n.offer);
      m.end = Math.max(m.end, left + line("private", n.keep));
    } else if (n.meta) meta = width(n.meta, z.meta, TEXT);
    let x = left + meta + (meta ? 12 : 0);
    for (const mark of n.marks || []) {
      m.marks.push(x);
      x += width(mark.text, z.meta, TEXT) + 12;
    }
    m.end = Math.max(m.end, left + meta, m.marks.length ? x - 12 : 0);
    m.w = m.end + (boxed ? isLog(n) ? 34 : 20 : isStream(n) ? 24 : 0);
    m.top = z.top;
    m.bottom = n.offer != null ? 50 : z.bottom;
    return m;
  };

  const T = 50, B = 34;
  const leftMark = (t, b, lip) => `M0 ${-t}H${lip}V${4 - t}H4V${n1(b - 4)}H${lip}V${n1(b)}H0Z`;
  const rightMark = (w, t, b, lip) => `M${n1(w)} ${-t}H${n1(w - lip)}V${4 - t}H${n1(w - 4)}V${n1(b - 4)}H${n1(w - lip)}V${n1(b)}H${n1(w)}Z`;
  const rails = (w, t, b) => `M0 ${-t}H${n1(w)}V${4 - t}H0ZM0 ${n1(b - 4)}H${n1(w)}V${n1(b)}H0Z`;
  const tail = (w, y) => `M0 ${n1(y - 2)}H${n1(w - 26)}V${n1(y + 2)}H0ZM${n1(w - 20)} ${n1(y - 2)}h9v4h-9ZM${n1(w - 5)} ${n1(y - 2)}h5v4h-5Z`;
  const brackets = {
    process: (w) => leftMark(T, B, 10) + rightMark(w, T, B, 10),
    gateway: (w) => `M0 ${-T}H10V${4 - T}H4V-9H0ZM0 9H4V${B - 4}H10V${B}H0Z${rightMark(w, T, B, 10)}`,
    run: (w) => `${leftMark(T, B, 10)}M${n1(w - 6)} ${-T}H${n1(w)}V${B}H${n1(w - 6)}Z`,
    store: (w) => rails(w, T, B),
    log: (w) => tail(w, 0),
  };
  const ticks = (from, step, to, y, length) => {
    let d = "";
    for (let x = from; x <= to; x += step) d += `M${x} ${y}v${length}`;
    return d;
  };

  const drawNode = (n, m, described) => {
    const { z } = m, W = n1(m.w), text = (cls, x, y, s) => make("text", { class: cls, x: n1(x), y: n1(y) }, s);
    const g = make("g", {
      class: n.group ? "node is-inside" : "node", "data-id": n.id, "data-kind": n.consumer ? "service" : n.kind, "data-role": n.role, "data-tone": n.tone || "plain", "data-size": n.size,
      "data-reach": n.reach, "data-used": n.used == null ? null : String(!!n.used), role: "button", tabindex: -1, "aria-label": described, style: `--weight:${n.weight || 0}`,
    });
    g.append(make("rect", { class: "node-hit", x: -30, y: -m.top - 14, width: n1(m.w + 60), height: m.top + m.bottom + 28 }));
    if (m.boxed) g.append(make("path", { class: "bracket", d: brackets[n.kind.slice(10)](m.w) }));
    if (m.boxed && isLog(n)) g.append(make("path", { class: "log-ticks", d: ticks(6, 10, m.w - 28, 2, 8) }));
    g.append(make("line", { class: "datum", x1: 0, y1: 0, x2: isStream(n) ? n1(m.w - 20) : W, y2: 0 }));
    if (isStream(n)) g.append(make("path", { class: "log-tail", d: `M${n1(m.w - 16)} 0h8M${n1(m.w - 4)} 0h4` }), make("path", { class: "log-ticks", d: ticks(4, 8, m.w - 20, 0, 5) }));
    g.append(make("circle", { class: "terminal", r: 4 }));
    if (n.sigil === "R") g.append(make("use", { class: "sigil-mark", href: "#ritchie-r", x: 0, y: n1(-z.base - 0.9 * z.sigil), width: n1(1.05 * z.sigil), height: n1(0.95 * z.sigil) }));
    else if (n.sigil) g.append(text("sigil", m.sx, -z.base, n.sigil));
    g.append(text("label", m.lx, -z.base, m.label));
    if (n.offer != null) {
      const line = (cls, y, word, items) => make("text", { class: cls, x: m.left, y }, make("tspan", { class: "word" }, `${word} `), items || "nothing");
      g.append(line("offer", 21, "publishes", n.offer), line("keep", 41, "private", n.keep));
    } else if (n.meta) g.append(text("meta", m.left, m.metaY, n.meta));
    if (m.marks.length) {
      const marks = make("g", { class: "marks", transform: `translate(0 ${m.metaY})` });
      n.marks.forEach((mark, i) => marks.append(make("text", { class: "mark", "data-tone": mark.tone || "plain", x: n1(m.marks[i]) }, mark.text, mark.title ? make("title", {}, mark.title) : null)));
      g.append(marks);
    }
    return g;
  };

  const rounded = (x, y, w, h, r) => `M${n1(x + r)} ${n1(y)}h${n1(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${n1(h - 2 * r)}a${r} ${r} 0 0 1 -${r} ${r}h${n1(2 * r - w)}a${r} ${r} 0 0 1 -${r} -${r}v${n1(2 * r - h)}a${r} ${r} 0 0 1 ${r} -${r}z`;

  const drawGroup = (c, ix) => {
    const module = ix.modules.has(c.id), kind = module ? null : ix.nameOf(c.id), extent = Atlas.fields[module ? "module" : "container"];
    const g = make("g", { class: "group", "data-group-id": c.id, "data-group": module ? "module" : "container", "data-kind": kind, "data-tone": "plain" });
    g.append(make("path", { class: "group-field", d: rounded(c.x, c.y, c.w, c.h, 26) }));
    if (!module) {
      const w = c.w - 24, h = c.h - 24;
      const d = kind === "container-store" ? rails(w, 0, h) : kind === "container-log" ? tail(w, h) : leftMark(0, h, 18) + rightMark(w, 0, h, 18);
      g.append(make("path", { class: "group-bracket", transform: `translate(${n1(c.x + 12)} ${n1(c.y + 12)})`, d }));
    }
    const x = n1(c.x + extent.left), y = n1(c.y + (module ? 36 : 44));
    g.append(make("text", { class: "group-label", x, y }, ix.labelOf(c.id)));
    const form = module ? "" : ix.containers.get(c.id).form;
    if (form) g.append(make("text", { class: "group-meta", x, y: y + 19 }, form));
    return g;
  };

  // The points of a link with the direction at each of them.
  const along = (segments) => {
    const points = [];
    for (const s of segments) for (let i = 0; i <= 12; i++) {
      const t = i / 12, u = 1 - t;
      const at = (k) => u * u * u * s[k] + 3 * u * u * t * s[k + 2] + 3 * u * t * t * s[k + 4] + t * t * t * s[k + 6];
      const p = { x: at(0), y: at(1) }, q = points[points.length - 1];
      if (q && Math.hypot(p.x - q.x, p.y - q.y) < 0.01) continue;
      p.angle = q ? Math.atan2(p.y - q.y, p.x - q.x) * 180 / Math.PI : 0;
      p.length = q ? q.length + Math.hypot(p.x - q.x, p.y - q.y) : 0;
      points.push(p);
    }
    return points;
  };
  // A link has a break where it meets the bracket of a cluster, and otherwise
  // at its middle.
  const breaksOf = (p, clusters) => {
    if (p.breaks) return p.breaks;
    const points = along(p.segments || []), inside = (c, q) => q.x > c.x + 12 && q.x < c.x + c.w - 12 && q.y > c.y + 12 && q.y < c.y + c.h - 12;
    const found = [];
    for (const c of clusters) {
      const own = points.length && inside(c, points[0]) !== inside(c, points[points.length - 1]);
      const i = own ? points.findIndex((q, k) => k && inside(c, points[k - 1]) !== inside(c, q)) : -1;
      if (i > 0) found.push(points[i]);
    }
    if (!found.length && points.length) found.push(points.find((q) => q.length >= points[points.length - 1].length / 2));
    return found;
  };

  const drawEdge = (p, scene, clusters, noted, ix) => {
    const l = p.link, crosses = l.crosses ? (scene.grouping === "module" && scene.level !== "containers" ? "module" : "container") : null;
    const g = make("g", {
      class: "edge", "data-link": Atlas.linkId(l), "data-kind": l.kind, "data-tone": l.tone || "plain", "data-crosses": crosses, "data-target": l.kind === "call" ? Atlas.targetOf(ix, l.to) : null,
      "aria-hidden": "true", style: `--weight:${l.weight || 0}`,
    });
    if (p.gaps) g.append(make("path", { class: "link-gap", d: p.gaps }));
    g.append(make("path", { class: "link-hit", d: p.hit || p.d }));
    if (p.trunk) g.append(make("path", { class: "link", d: p.trunk }));
    g.append(make("path", { class: p.ribbon ? "link is-ribbon" : "link", d: p.ribbon || p.d }));
    if (p.start) g.append(make("path", { class: "link-start", transform: `translate(${n1(p.start.x)} ${n1(p.start.y)}) scale(${p.start.scale || 1})`, d: "M-6 0H6" }));
    if (p.end || p.tip) {
      const at = p.end ? `translate(${n1(p.end.x)} ${n1(p.end.y)}) rotate(${n1(p.end.angle || 0)})` : `translate(${n1(p.tip[0])} ${n1(p.tip[1])})${p.against ? " scale(-1 1)" : ""}`;
      const mark = (Atlas.ends[l.kind] || Atlas.ends.call)[0];
      if (mark) g.append(make("path", { class: "link-end", transform: at, d: mark }));
    }
    if (crosses === "container") for (const b of breaksOf(p, clusters)) if (b) g.append(make("path", { class: "link-cross", transform: `translate(${n1(b.x)} ${n1(b.y)}) rotate(${n1(b.angle)})`, d: "M-5 6L-1 -6M1 6L5 -6" }));
    const key = `${l.from} ${l.note}`;
    if (l.note && !(l.kind === "changes" && noted.has(key))) {
      noted.add(key);
      const k = p.start && (p.start.scale || 1), at = p.note || (p.start ? { x: p.start.x + 12 * k, y: p.start.run + 4 * k } : { x: p.mid[0], y: p.mid[1] });
      g.append(make("text", { class: "link-note", "data-kind": p.start ? "changes" : null, x: n1(at.x), y: n1(at.y), "text-anchor": at.anchor, style: at.anchor ? `text-anchor:${at.anchor}` : null }, l.note));
    }
    return g;
  };

  const map = {
    id: "map", label: "Map", levels: ["context", "containers", "modules", "units", "routines"], space: "host",
    render(host, scene, { ix, stage, plan, previous }) {
      const measures = new Map(scene.nodes.map((n) => [n.id, measure(n)]));
      const layout = Atlas.layout(scene, { stage, measure: (n) => measures.get(n.id), headWidth: (g) => width(ix.labelOf(g), 30, DISPLAY), plan, previous });
      const nodes = new Map(), edges = [], noted = new Set(), groups = [];
      for (const c of layout.clusters) host.append((groups[groups.length] = drawGroup(c, ix)));
      for (const p of layout.links) {
        const el = drawEdge(p, scene, layout.clusters, noted, ix);
        edges.push({ el, link: p.link, id: Atlas.linkId(p.link) });
        host.append(el);
      }
      const count = (id, end) => scene.links.filter((l) => l[end] === id).length;
      for (const n of scene.nodes) {
        const m = measures.get(n.id), box = layout.boxes.get(n.id), k = n.scale || 1;
        const facts = [`${n.sigil === "R" ? "" : KINDS[n.kind] || ""} ${n.label}`.trim(), n.meta, n.offer && `publishes ${n.offer}`, n.keep && `private ${n.keep}`, ...(n.marks || []).map((x) => x.title || x.text),
          Atlas.plural(count(n.id, "to"), "incoming link"), Atlas.plural(count(n.id, "from"), "outgoing link")];
        const node = { n, m, k, box, x: box.x, y: box.y + layout.datums.get(n.id), el: drawNode(n, m, facts.filter(Boolean).join(", ")) };
        nodes.set(n.id, node);
        host.append(node.el);
      }
      const place = (id, at) => {
        const node = nodes.get(id), { x, y, k } = at || { ...node, k: 1 };
        node.el.setAttribute("transform", `translate(${n1(x)} ${n1(y)})${k * node.k === 1 ? "" : ` scale(${Math.round(k * node.k * 1000) / 1000})`}`);
      };
      for (const id of nodes.keys()) place(id);
      const crossing = scene.links.filter((l) => l.crosses).length;
      return {
        width: layout.width, height: layout.height, plan: layout.plan, place,
        least: 12 / Math.min(...scene.nodes.map((n) => Atlas.sizes[n.size].label * (n.scale || 1))),
        flags: { crossings: crossing > 0 && crossing < scene.links.length },
        clusters: () => layout.clusters,
        positions: () => new Map([...nodes].map(([id, node]) => [id, { ...node.box, anchor: [node.x, node.y], size: node.m.z.label * node.k, el: node.el }])),
        // Moves along the links, and otherwise to the nearest element.
        step: (from, way) => {
          if (way === "up" || way === "down") return "";
          const [here, there] = way === "right" ? ["from", "to"] : ["to", "from"], y = nodes.get(from).y;
          return edges.map((e) => e.link).filter((l) => l[here] === from).map((l) => l[there]).sort((a, b) => Math.abs(nodes.get(a).y - y) - Math.abs(nodes.get(b).y - y))[0] || "";
        },
        update({ chosen, selection, hover, impact }) {
          const near = new Set([hover]), hovered = nodes.has(hover);
          if (hovered) for (const { link } of edges) {
            if (link.from === hover) near.add(link.to);
            if (link.to === hover) near.add(link.from);
          }
          for (const [id, { el, n, m }] of nodes) {
            const reached = impact && impact.get(id), c = el.classList;
            c.toggle("is-hover", id === hover);
            c.toggle("is-selected", id === chosen);
            c.toggle("is-up", !!reached && reached.side === "up");
            c.toggle("is-down", !!reached && reached.side === "down");
            c.toggle("is-dim", impact ? !reached : hovered ? !near.has(id) : !!n.dim);
            el.setAttribute("aria-pressed", id === chosen);
            const old = el.querySelector(".hop");
            if (old) old.remove();
            if (reached && reached.distance) el.append(make("text", { class: "hop", x: -9, y: n1(-m.z.base - 12) }, String(reached.distance)));
          }
          for (const { el, link, id } of edges) {
            const c = el.classList, own = link.from === hover || link.to === hover, ends = impact ? [impact.get(link.from), impact.get(link.to)] : [];
            const side = ends[0] && ends[1] ? ["up", "down"].find((s) => ends.every((x) => x.side === s || x.side === "start")) : "";
            c.toggle("is-hover", id === hover || (hovered && own));
            c.toggle("is-selected", id === selection || (link.kind === "changes" && !!link.subject && link.subject === selection && !nodes.has(selection)));
            c.toggle("is-traced", !!chosen && (link.from === chosen || link.to === chosen));
            c.toggle("is-up", side === "up");
            c.toggle("is-down", side === "down");
            const dim = impact ? !side : hovered ? !own : !!link.dim;
            c.toggle("is-dim", dim);
            for (const t of el.querySelectorAll(".link-note")) t.classList.toggle("is-dim", dim);
          }
          for (const g of groups) g.classList.toggle("is-hover", g.dataset.groupId === hover);
        },
      };
    },
  };
  Atlas.forms.unshift(map);

  // --------------------------------------------------------------- the stage --

  // `on` receives select, open, up, hover, and moved. `on.sync` returns the
  // element that holds the selection in a scene.
  Atlas.canvas = (host, ix, on) => {
    const margin = { left: 34, right: 30, top: 60, bottom: 24 };
    const svg = make("svg", { class: "map", role: "group", "aria-label": "Map" });
    const pool = make("radialGradient", { id: "pool" }, make("stop", { class: "pool-in", offset: 0 }), make("stop", { class: "pool-out", offset: 1 }));
    const filter = make("filter", { id: "clearing", x: "-20%", y: "-20%", width: "140%", height: "140%" }, make("feGaussianBlur", { stdDeviation: 10 }));
    svg.append(make("defs", {}, pool, filter));
    const sheets = document.createElement("div"), pages = document.createElement("div");
    sheets.className = "sheets";
    pages.className = "pages";
    host.append(svg, sheets, pages);
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let view = null, flight = null, size = { w: 0, h: 0 }, center = "";
    const last = { selection: "", chosen: "", impact: null, hover: "", key: "", hit: null, covered: 0 };

    const stage = () => {
      const r = host.getBoundingClientRect();
      size = { w: r.width || 900, h: r.height || 700 };
      return { w: Math.max(240, size.w - margin.left - margin.right), h: Math.max(200, size.h - margin.top - margin.bottom) };
    };

    // The camera that shows a whole view. When that would make the text too
    // small to read, the camera starts at a readable scale around one element.
    const fitted = (v, whole) => {
      if (v.page || !v.w) return { x: 0, y: 0, k: 1 };
      const s = stage(), all = Math.min(1.25, s.w / v.w, s.h / v.h), k = whole ? Math.max(0.3, all) : Math.max(all, Math.min(v.least || 0, 0.75));
      const axis = (room, start, length, at) => length * k <= room + 1 ? start + (room - length * k) / 2 : Math.min(start, Math.max(start + room - length * k, start + room / 2 - at * k));
      const box = k > all && center && v.boxes().get(center), at = box ? [box.x + box.w / 2, box.y + box.h / 2] : [v.w / 2, v.h / 2];
      return { k, x: axis(s.w, margin.left, v.w, at[0]), y: axis(s.h, margin.top, v.h, at[1]) };
    };
    const apply = (v, cam) => {
      v.cam = cam;
      if (v.root instanceof SVGElement) v.root.setAttribute("transform", `translate(${n1(cam.x * 10) / 10} ${n1(cam.y * 10) / 10}) scale(${cam.k})`);
      else v.root.style.transform = cam.k === 1 && !cam.x && !cam.y ? "" : `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})`;
      if (v === view && !v.page) {
        const zoom = cam.k < 0.8 ? "far" : "near";
        if (svg.dataset.zoom !== zoom) { svg.dataset.zoom = zoom; sheets.dataset.zoom = zoom; }
      }
    };

    const build = (scene, form, options) => {
      const s = stage(), root = form.html ? document.createElement("div") : make("g");
      root.setAttribute("class", "camera");
      const v = { scene, form, root, cam: { x: 0, y: 0, k: 1 }, moved: false };
      // A form measures text while it draws, so its host is in the page.
      (form.html ? sheets : svg).append(root);
      const drawn = form.render(root, scene, { ...on.context(), stage: s, size: { ...size }, plan: options.plan, previous: view && view.drawn ? view.drawn.plan : null }) || form;
      Object.assign(v, { drawn, w: drawn.width || 0, h: drawn.height || 0, least: drawn.least || 0 });
      v.boxes = () => {
        const found = drawn.positions();
        if (form.space === "host") return found;
        const r = host.getBoundingClientRect();
        return new Map([...found].map(([id, p]) => [id, { ...p, x: (p.x - r.left - v.cam.x) / v.cam.k, y: (p.y - r.top - v.cam.y) / v.cam.k, w: p.w / v.cam.k, h: p.h / v.cam.k, anchor: null }]));
      };
      if (drawn.hit) {
        root.tabIndex = 0;
        root.setAttribute("role", "group");
        root.setAttribute("aria-label", form.label);
      }
      v.clusters = () => (drawn.clusters ? drawn.clusters() : []);
      v.stop = () => { if (drawn.release) drawn.release(); root.remove(); };
      return v;
    };

    const onScreen = (v, b) => ({ x: v.cam.x + b.x * v.cam.k, y: v.cam.y + b.y * v.cam.k, w: b.w * v.cam.k, h: b.h * v.cam.k });
    // `id` is an element or a list of elements, of which the first known one counts.
    const rectOf = (v, id) => {
      const boxes = v.page ? null : v.boxes(), b = boxes && [id].flat().map((x) => boxes.get(x) || v.clusters().find((c) => c.id === x)).find(Boolean);
      return b ? onScreen(v, b) : null;
    };
    const anchorOf = (b) => b.anchor || [b.x, b.y + b.h / 2];

    // Ends the running transition and leaves every element where it is seen.
    const land = (finish) => {
      if (!flight) return;
      cancelAnimationFrame(flight.frame);
      clearTimeout(flight.timer);
      const f = flight;
      flight = null;
      if (finish) f.draw(1);
      f.old.stop();
      f.next.seen = new Map();
      for (const s of f.shared) {
        if (!finish) f.next.seen.set(s.id, s.now);
        else f.next.drawn.place(s.id);
        if (s.el) s.el.removeAttribute("data-shared");
      }
      // The final style applies before the transitions of the theme return.
      f.next.root.getBoundingClientRect();
      f.next.root.classList.remove("is-flying");
      f.next.root.style.removeProperty("--show");
    };

    const ease = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(2 - 2 * t, 3) / 2;

    // Replaces the view. `way` is "in" when `pivot` is the element that opens,
    // "out" when `pivot` is the element that was left, and "same" otherwise.
    // `alias` returns the element of the old view for one of the new view.
    const fly = (next, way, pivot, alias) => {
      land(false);
      const old = view, end = fitted(next);
      view = next;
      const svgForm = !next.page && !next.form.html;
      svg.classList.toggle("is-away", !svgForm);
      svg.toggleAttribute("inert", !svgForm);
      svg.toggleAttribute("data-crossings", !!(next.drawn && next.drawn.flags && next.drawn.flags.crossings));
      apply(next, end);
      mark();
      if (!old) return;
      if (still.matches || way === "none") return old.stop();
      const start = { ...old.cam }, extent = (v, cam) => v.page || !v.w ? { x: 0, y: 0, w: size.w, h: size.h } : { x: cam.x, y: cam.y, w: v.w * cam.k, h: v.h * cam.k };
      const middle = { x: size.w * 0.3, y: size.h * 0.3, w: size.w * 0.4, h: size.h * 0.4 };
      // The camera of the new view follows a zoom about one fixed point, and
      // the old view keeps its position relative to the new one.
      let begin = end;
      const inside = (outer, inner) => {
        const f = Math.min(1, Math.max(outer.w / inner.w, outer.h / inner.h, 0.04));
        return { f, x: outer.x + outer.w / 2 - (inner.x + inner.w / 2) * f, y: outer.y + outer.h / 2 - (inner.y + inner.h / 2) * f };
      };
      if (way === "in") {
        const c = inside(rectOf(old, pivot) || middle, extent(next, end));
        begin = { k: end.k * c.f, x: end.x * c.f + c.x, y: end.y * c.f + c.y };
      } else if (way === "out") {
        // The old view shrinks into its element, so the new view starts enlarged.
        const c = inside(rectOf(next, pivot) || middle, extent(old, start));
        begin = { k: end.k / c.f, x: (end.x - c.x) / c.f, y: (end.y - c.y) / c.f };
      }
      const shared = [];
      if (!old.page && !next.page && next.drawn.place) {
        const was = old.boxes();
        for (const [id, b] of next.boxes()) {
          const from = (alias && alias(id)) || id, a = was.get(from) || was.get(id);
          if (!a) continue;
          const seen = (old.seen && old.seen.get(from)) || null, [ax, ay] = anchorOf(a), [bx, by] = anchorOf(b), sizes = [a.size || 20, b.size || 20];
          const s = { id, el: b.el, from: seen || { x: start.x + ax * start.k, y: start.y + ay * start.k, size: sizes[0] * start.k }, to: { x: end.x + bx * end.k, y: end.y + by * end.k, size: sizes[1] * end.k }, own: sizes[1] };
          shared.push(s);
          if (a.el) a.el.style.visibility = "hidden";
          if (b.el) b.el.setAttribute("data-shared", "");
        }
      }
      next.root.classList.add("is-flying");
      old.root.classList.add("is-leaving");
      const f = {
        old, next, shared,
        draw: (t) => {
          const k = begin.k * Math.pow(end.k / begin.k, t), part = Math.abs(end.k - begin.k) < 1e-6 ? t : (k - begin.k) / (end.k - begin.k);
          const cam = t === 1 ? end : { k, x: mix(begin.x, end.x, part), y: mix(begin.y, end.y, part) };
          apply(next, cam);
          if (way !== "same") {
            const s = cam.k / begin.k;
            apply(old, { k: start.k * s, x: cam.x + (start.x - begin.x) * s, y: cam.y + (start.y - begin.y) * s });
          }
          old.root.style.opacity = Math.max(0, 1 - t / 0.55);
          next.root.style.setProperty("--show", Math.min(1, Math.max(0, (t - 0.25) / 0.6)));
          for (const s of shared) {
            s.now = { x: mix(s.from.x, s.to.x, t), y: mix(s.from.y, s.to.y, t), size: mix(s.from.size, s.to.size, t) };
            next.drawn.place(s.id, { x: (s.now.x - cam.x) / cam.k, y: (s.now.y - cam.y) / cam.k, k: s.now.size / s.own / cam.k });
          }
        },
      };
      flight = f;
      const began = performance.now();
      f.draw(0);
      const step = () => {
        if (flight !== f) return;
        const t = Math.min(1, (performance.now() - began) / DESCENT);
        if (t >= 1) return land(true);
        f.draw(ease(t));
        f.frame = requestAnimationFrame(step);
      };
      f.frame = requestAnimationFrame(step);
      // A hidden window delivers no frames, so a timer ends the transition.
      f.timer = setTimeout(() => { if (flight === f) land(true); }, DESCENT + 120);
    };

    const elementOf = (id) => view && !view.page ? (view.boxes().get(id) || {}).el || view.root.querySelector(`[data-id="${CSS.escape(id)}"]`) : null;
    const mark = () => {
      if (!view || view.page) return;
      last.chosen = last.selection ? on.sync(view.scene, last.selection) : "";
      view.drawn.update({ ...last });
      const stops = [...view.root.querySelectorAll("[data-id]")], first = view.scene.nodes.find((n) => n.role === "part");
      const stop = stops.find((e) => e.dataset.id === (last.chosen || view.at)) || stops.find((e) => first && e.dataset.id === first.id) || stops[0];
      for (const e of stops) e.setAttribute("tabindex", e === stop ? 0 : -1);
    };

    const limits = () => {
      const k = fitted(view, true).k;
      return { up: Math.min(k * 0.7, k - 0.08, LEAST), high: Math.max(MOST, k * 1.5) };
    };
    // The element or the cluster at a point of the stage.
    const under = (x, y) => {
      const mx = (x - view.cam.x) / view.cam.k, my = (y - view.cam.y) / view.cam.k, roles = new Map(view.scene.nodes.map((n) => [n.id, n.role]));
      let best = "", least = 60;
      for (const [id, b] of view.boxes()) {
        const d = Math.hypot(Math.max(b.x - mx, 0, mx - b.x - b.w), Math.max(b.y - my, 0, my - b.y - b.h));
        if (d < least && roles.get(id) === "part") { least = d; best = id; }
      }
      if (best) return best;
      const c = view.clusters().find((q) => mx > q.x && mx < q.x + q.w && my > q.y && my < q.y + q.h);
      return c && c.id !== view.scene.focus ? c.id : "";
    };
    let quiet = 0;
    const zoomAt = (x, y, factor, gesture) => {
      if (!view || view.page) return;
      const now = performance.now();
      // A gesture that has changed the level must pause before it acts again.
      if (gesture && now < quiet) { quiet = now + 180; return; }
      if (flight) land(true);
      if (view.drawn.zoom) {
        if (view.drawn.zoom(factor, x, y) || !gesture) return;
        const hit = factor > 1 && view.drawn.hit ? view.drawn.hit(x, y) : null;
        if (factor < 1 ? on.zoomOut() : hit && hit.id && on.zoomIn(hit.id)) quiet = now + 420;
        return;
      }
      const { up, high } = limits(), wanted = view.cam.k * factor;
      if (factor > 1 && wanted > high) {
        const id = under(x, y);
        if (id && on.zoomIn(id)) { quiet = now + 420; return; }
      }
      if (factor < 1 && wanted < up && on.zoomOut()) { quiet = now + 420; return; }
      const k = Math.max(up, Math.min(high, wanted)), s = k / view.cam.k;
      view.moved = true;
      apply(view, { k, x: x - (x - view.cam.x) * s, y: y - (y - view.cam.y) * s });
    };
    const pan = (dx, dy) => {
      if (!view || view.page || (!view.w && !view.drawn.pan)) return;
      if (flight) land(true);
      if (view.drawn.pan) return view.drawn.pan(dx, dy);
      const { cam } = view, keep = 90;
      view.moved = true;
      apply(view, {
        k: cam.k,
        x: Math.min(size.w - keep, Math.max(keep - view.w * cam.k, cam.x + dx)),
        y: Math.min(size.h - keep, Math.max(keep - view.h * cam.k, cam.y + dy)),
      });
    };
    const fit = (animate) => {
      if (!view || view.page) return;
      if (flight) land(true);
      if (view.drawn.fit) return view.drawn.fit(animate);
      const v = view, a = { ...v.cam }, b = fitted(v, animate), began = performance.now();
      v.moved = false;
      if (!animate || still.matches) return apply(v, b);
      const step = () => {
        if (view !== v || flight || v.moved) return;
        const t = Math.min(1, (performance.now() - began) / 280), e = 1 - Math.pow(1 - t, 3);
        apply(v, { k: mix(a.k, b.k, e), x: mix(a.x, b.x, e), y: mix(a.y, b.y, e) });
        if (t < 1) requestAnimationFrame(step);
      };
      step();
    };
    // Moves the camera when an element is outside the stage.
    const reveal = (id) => {
      const r = view && !flight && rectOf(view, id);
      if (!r) return;
      const dx = r.x < 20 ? 20 - r.x : r.x + r.w > size.w - 20 ? size.w - 20 - r.x - r.w : 0;
      const dy = r.y < 60 ? 60 - r.y : r.y + r.h > size.h - 20 ? size.h - 20 - r.y - r.h : 0;
      if (dx || dy) pan(dx, dy);
    };

    const idAt = (event) => {
      const e = event.target.closest && event.target.closest("[data-id], [data-link], [data-group-id]");
      if (e) return { id: e.dataset.id || e.dataset.link || "", group: e.dataset.groupId || "" };
      const hit = event.clientX != null && view && !view.page && view.drawn.hit ? view.drawn.hit(...local(event)) : null;
      return { id: (hit && hit.id) || "", group: "", hit };
    };
    const tip = document.createElement("div");
    tip.className = "tip";
    tip.hidden = true;
    host.append(tip);
    const showTip = (hit, x, y) => {
      tip.hidden = !hit || !hit.lines;
      if (tip.hidden) return;
      tip.replaceChildren(...hit.lines.map(([text, kind]) => { const p = document.createElement("p"); p.className = kind || ""; p.textContent = text; return p; }));
      const w = tip.offsetWidth, h = tip.offsetHeight;
      tip.style.left = `${Math.max(8, Math.min(size.w - w - 12, x + 18))}px`;
      tip.style.top = `${y + 20 + h > size.h ? Math.max(8, y - h - 14) : y + 20}px`;
    };
    // Finds the element under the pointer in a form that has a hit test.
    const point = (e) => {
      const { id, hit } = idAt(e), key = hit ? hit.key || id : "";
      view.root.style.cursor = hit ? "pointer" : "";
      showTip(hit, ...local(e));
      if (key === last.key) return;
      Object.assign(last, { key, hit, hover: id });
      mark();
      on.hover(id, null);
    };
    const linkAt = (id) => view && !view.page && id.startsWith("link:") ? view.scene.links.find((l) => Atlas.linkId(l) === id) : null;
    const subjectOf = (id) => { const l = linkAt(id); return l && l.kind === "changes" && l.subject ? l.subject : id; };

    const pointers = new Map();
    let drag = null, pinch = null, clicked = { id: "", at: 0 };
    const local = (e) => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const listen = (area) => {
      area.addEventListener("pointerdown", (e) => {
        if (e.button) return;
        pointers.set(e.pointerId, local(e));
        if (pointers.size === 1) drag = { at: local(e), far: false };
        else if (pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
          if (drag) drag.far = true;
        }
      });
      area.addEventListener("pointermove", (e) => {
        if (!pointers.has(e.pointerId)) {
          if (view && !view.page && view.drawn.hit) point(e);
          return;
        }
        showTip(null);
        const p = local(e), before = pointers.get(e.pointerId);
        pointers.set(e.pointerId, p);
        if (pinch && pointers.size === 2) {
          const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
          pan(x - pinch.x, y - pinch.y);
          zoomAt(x, y, d / pinch.d, true);
          pinch = { d, x, y };
        } else if (drag) {
          if (!drag.far && Math.hypot(p[0] - drag.at[0], p[1] - drag.at[1]) > 4) {
            drag.far = true;
            try { area.setPointerCapture(e.pointerId); } catch { /* the pointer has left */ }
          }
          if (drag.far && !(view && !view.page && view.drawn.turn && view.drawn.turn(p[0] - before[0], p[1] - before[1]))) pan(p[0] - before[0], p[1] - before[1]);
        }
      });
      const release = (e) => {
        pointers.delete(e.pointerId);
        if (pointers.size < 2) pinch = null;
        if (!pointers.size) setTimeout(() => { drag = null; }, 0);
      };
      area.addEventListener("pointerup", release);
      area.addEventListener("pointercancel", release);
      area.addEventListener("click", (e) => {
        if ((drag && drag.far) || !view || view.page) return;
        const { id, group } = idAt(e), now = e.timeStamp, at = id || group;
        if (at && at === clicked.id && now - clicked.at < 420) {
          clicked = { id: "", at: 0 };
          if (!at.startsWith("link:")) on.open(at);
          return;
        }
        clicked = { id: at, at: now };
        if (id && !id.startsWith("link:")) focus(id);
        on.select(subjectOf(id));
      });
      area.addEventListener("pointerover", (e) => {
        if (e.pointerType === "touch" || (drag && drag.far) || !view || view.page || view.drawn.hit) return;
        const { id, group } = idAt(e);
        hover(id || group);
      });
      area.addEventListener("pointerleave", () => {
        showTip(null);
        if (last.key) { Object.assign(last, { key: "", hit: null, hover: "" }); mark(); on.hover("", null); }
        hover("");
      });
      area.addEventListener("focusin", (e) => { if (e.target.matches(":focus-visible")) on.hover(idAt(e).id); });
      area.addEventListener("wheel", (e) => {
        if (!view || view.page || (!e.ctrlKey && !view.w && !view.drawn.pan)) return;
        e.preventDefault();
        const unit = e.deltaMode ? 18 : 1, [x, y] = local(e);
        if (e.ctrlKey || e.metaKey) zoomAt(x, y, Math.exp(-Math.max(-60, Math.min(60, e.deltaY * unit)) * 0.01), true);
        else pan(-e.deltaX * unit, -e.deltaY * unit);
      }, { passive: false });
      // Safari reports a pinch on a trackpad as gesture events.
      let pinched = 1;
      area.addEventListener("gesturestart", (e) => { e.preventDefault(); pinched = 1; });
      area.addEventListener("gesturechange", (e) => {
        e.preventDefault();
        const [x, y] = local(e);
        zoomAt(x, y, e.scale / pinched, true);
        pinched = e.scale;
      });
    };
    const hover = (id) => {
      if (id === last.hover) return;
      last.hover = id;
      mark();
      on.hover(id, linkAt(id));
    };
    const focus = (id) => {
      const e = elementOf(id);
      if (!e && view && !view.page && view.drawn.hit) view.root.focus({ preventScroll: true });
      if (!e) return false;
      view.at = id;
      for (const x of view.root.querySelectorAll('[data-id][tabindex="0"]')) x.setAttribute("tabindex", -1);
      e.setAttribute("tabindex", 0);
      e.focus({ preventScroll: true });
      return true;
    };
    listen(svg);
    listen(sheets);
    // A page has no camera, so a pinch towards the outside leaves it.
    let pull = 0;
    pages.addEventListener("wheel", (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const now = performance.now();
      if (now < quiet) { quiet = now + 180; return; }
      pull = Math.max(0, pull + e.deltaY);
      if (pull > 60) { pull = 0; quiet = now + 420; on.zoomOut(); }
    }, { passive: false });

    const step = (from, way) => {
      const boxes = view.boxes(), a = boxes.get(from), sideways = way === "left" || way === "right", sign = way === "right" || way === "down" ? 1 : -1;
      if (!a) return "";
      const linked = view.drawn.step ? view.drawn.step(from, way) : "";
      if (linked) return linked;
      let best = "", least = Infinity;
      for (const [id, b] of boxes) {
        const x = b.x + b.w / 2 - a.x - a.w / 2, y = b.y + b.h / 2 - a.y - a.h / 2, d = (sideways ? x : y) * sign, cost = d + Math.abs(sideways ? y : x) * 2.5;
        if (id !== from && d > 4 && cost < least) { least = cost; best = id; }
      }
      return best;
    };

    return {
      svg,
      show: (scene, form, options = {}) => {
        center = options.center || "";
        Object.assign(last, { hover: "", key: "", hit: null });
        showTip(null);
        fly(build(scene, form, options), options.way || "same", options.pivot, options.alias);
      },
      page: (element, options = {}) => {
        Object.assign(last, { hover: "", key: "", hit: null });
        showTip(null);
        pages.append(element);
        fly({ page: element, root: element, cam: { x: 0, y: 0, k: 1 }, stop: () => element.remove() }, options.way || "same", options.pivot);
      },
      get view() { return view; },
      get scene() { return view && !view.page ? view.scene : null; },
      get plan() { return view && view.drawn ? view.drawn.plan : null; },
      holds: (id) => !!view && !view.page && (view.boxes().has(id) || view.clusters().some((c) => c.id === id)),
      clusters: () => (view && !view.page ? view.clusters() : []),
      state: (selection, impact, covered) => {
        last.covered = covered || 0;
        last.selection = selection || "";
        last.impact = impact;
        mark();
      },
      inset: (bottom) => { margin.bottom = bottom; },
      step, reveal, fit, hover, focus,
      zoom: (factor) => zoomAt(size.w / 2, size.h / 2, factor),
      restyle: () => { if (view && !view.page && view.drawn.restyle) view.drawn.restyle(); },
      settled: () => !flight,
      changed: () => { const s = size; stage(); return Math.abs(s.w - size.w) > 1 || Math.abs(s.h - size.h) > 1; },
    };
  };
})();
