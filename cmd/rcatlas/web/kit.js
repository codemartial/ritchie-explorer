// Draws the lines, labels, and marks of the loom on a canvas, in the colors of the theme.
(() => {
  "use strict";
  const K = (Atlas.kit = {});
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  K.lerp = lerp; K.clamp = clamp; K.ease = ease;
  const TOKENS = ["field", "field-high", "ink", "ink-2", "ink-3", "logo", "index", "index-ink", "async", "data", "fail", "warn", "good", "etch", "etch-soft", "etch-lit", "rule", "hold", "cast", "t-kw", "t-ty", "t-er", "t-st", "t-nu", "t-co", "t-fn"];
  const col = (K.col = {});
  K.readTokens = () => {
    const probe = document.createElement("i");
    document.body.append(probe);
    for (const t of TOKENS) { probe.style.color = `var(--${t})`; col[t] = getComputedStyle(probe).color; }
    probe.remove();
    const theme = document.body.dataset.theme;
    K.dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  };
  K.fade = (color, alpha) => {
    const n = color.match(/[\d.]+/g).map(Number);
    if (color.startsWith("color(")) return `rgba(${n.slice(-3).map((x) => Math.round(x * 255))},${alpha})`;
    return `rgba(${n[0]},${n[1]},${n[2]},${alpha * (n.length > 3 ? n[3] : 1)})`;
  };
  K.font = { display: (s) => `400 ${s}px "Barlow Condensed"`, text: (s) => `400 ${s}px "Barlow Semi Condensed"`, mono: (s) => `400 ${s}px "Iosevka Term"` };
  const widths = new Map(), ruler = document.createElement("canvas").getContext("2d");
  K.measure = (text, font) => {
    const key = font + text;
    if (!widths.has(key)) { ruler.font = font; widths.set(key, ruler.measureText(text).width); }
    return widths.get(key);
  };

  // The quality of a line states the relation: continuous when the caller waits, dashed when it does not.
  K.line = (kind, target) => {
    const light = kind === "call" && target && target !== "service" && target !== "entry";
    return {
      call: light ? { w: 1.5, color: "ink-2" } : { w: 2.8, color: "ink-2" },
      message: { w: 2.4, color: "async", dash: [16, 5] },
      publish: { w: 2.2, color: "async", dash: [8, 4] },
      consume: { w: 2.2, color: "async", dash: [8, 4] },
      changes: { w: 1.6, color: "async", dash: [9, 3, 1.4, 3] },
      store: { w: 1.7, color: "data" },
      query: { w: 2.2, color: "data", dash: [2.2, 3.6] },
      read: { w: 2.2, color: "data", dash: [2.2, 3.6] },
    }[kind] || { w: 1.4, color: "ink-2" };
  };
  K.kindWord = { call: "call", message: "message", publish: "event", consume: "event", changes: "changes", store: "entity", query: "query", read: "query" };
  // Draws a line that narrows from its source to its target. `dash` keeps its rhythm along the whole line.
  K.thread = (ctx, pts, o) => {
    const n = pts.length;
    if (n < 2) return;
    const at = [0];
    for (let i = 1; i < n; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = at[n - 1];
    if (total < 0.5) return;
    const w0 = o.w0, w1 = o.w1, half = (s) => lerp(w0, w1, s / total) / 2;
    const nor = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
    const point = (s, i) => { const span = at[i + 1] - at[i] || 1, t = clamp((s - at[i]) / span, 0, 1); return [lerp(pts[i][0], pts[i + 1][0], t), lerp(pts[i][1], pts[i + 1][1], t), lerp(nor[i][0], nor[i + 1][0], t), lerp(nor[i][1], nor[i + 1][1], t)]; };
    ctx.fillStyle = o.color;
    ctx.beginPath();
    const piece = (a, b, from) => {
      let i = from;
      while (i < n - 2 && at[i + 1] <= a) i++;
      const left = [], right = [], put = (s, k) => { const [x, y, nx, ny] = point(s, k), h = half(s); left.push([x + nx * h, y + ny * h]); right.push([x - nx * h, y - ny * h]); };
      put(a, i);
      let k = i;
      while (k < n - 2 && at[k + 1] < b) { k++; put(at[k], k); }
      put(b, k);
      ctx.moveTo(left[0][0], left[0][1]);
      for (const p of left) ctx.lineTo(p[0], p[1]);
      for (let j = right.length - 1; j >= 0; j--) ctx.lineTo(right[j][0], right[j][1]);
      ctx.closePath();
      return i;
    };
    if (!o.dash) piece(0, total, 0);
    else {
      const period = o.dash.reduce((a, b) => a + b, 0);
      let s = -(((-(o.phase || 0) % period) + period) % period), i = 0, k = 0;
      while (s < total) {
        const e = s + o.dash[k % o.dash.length];
        if (k % 2 === 0 && e > 0) i = piece(Math.max(0, s), Math.min(total, e), i);
        s = e; k++;
      }
    }
    ctx.fill();
  };
  // Marks the point where a relation leaves its container and uses the network.
  K.crossMark = (ctx, x, y, angle, color) => {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(angle);
    ctx.strokeStyle = col.field; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-1, 6); ctx.lineTo(1, -6); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-5, 6); ctx.lineTo(-1, -6); ctx.moveTo(1, 6); ctx.lineTo(5, -6); ctx.stroke();
    ctx.restore();
  };

  const SIGIL_COLOR = { "$": "data", "%": "data", "~>": "async", "@": "ink", "()": "ink", "->": "ink-2", "::": "ink-3", "": "ink" };
  K.sigilColor = (s) => SIGIL_COLOR[s] || "ink";
  K.glyphOf = (ix, id) => K.outside[id] || { sigil: ix.sigilOf(id), label: Atlas.stripSigil(ix.labelOf(id)) };
  const trailing = (s) => s === "~>" || s === "()" || s === "::" || s === "!";
  const SIGIL_SIZE = { "()": 0.95, "::": 0.95, "~>": 1.2, "->": 1.2 };
  K.glyphParts = (sigil, label, size) => {
    const f = size * (SIGIL_SIZE[sigil] || 1.28), sw = sigil ? K.measure(sigil, K.font.mono(f)) : 0, lw = K.measure(label, K.font.display(size)), gap = sigil ? size * (trailing(sigil) ? (sigil === "~>" ? 0.14 : 0.02) : 0.2) : 0;
    return trailing(sigil) ? { lx: 0, sx: lw + gap, f, w: lw + gap + sw } : { lx: sw + gap, sx: 0, f, w: sw + gap + lw };
  };
  K.drawGlyph = (ctx, g) => {
    if (g.a <= 0.01 || g.size < 3) return;
    const p = K.glyphParts(g.sigil, g.label, g.size), x = g.x;
    ctx.globalAlpha = g.a;
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = g.color ? (col[g.color] || g.color) : col.ink;
    ctx.font = K.font.display(g.size);
    ctx.fillText(g.label, x + p.lx, g.y);
    ctx.fillStyle = g.sel ? col["index-ink"] : col[K.sigilColor(g.sigil)];
    ctx.font = K.font.mono(p.f);
    ctx.fillText(g.sigil, x + p.sx, g.y);
    if (g.bracket) K.bracket(ctx, x - g.size * 0.42, g.y - g.size * 1.02, p.w + g.size * 0.84, g.size * 1.42, g.planned, g.bracket);
    if (g.sel) { ctx.strokeStyle = col.index; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(x, g.y + g.size * 0.3); ctx.lineTo(x + p.w, g.y + g.size * 0.3); ctx.stroke(); }
    ctx.globalAlpha = 1;
  };
  // A container has a mark at its edges: brackets for a process, two lines for a store.
  K.bracket = (ctx, x, y, w, h, planned, kind) => {
    ctx.strokeStyle = col["ink-3"]; ctx.fillStyle = col["ink-3"];
    const lip = Math.min(8, w / 5), th = 2.6;
    const path = new Path2D();
    if (kind === "store") { path.rect(x, y, w, th); path.rect(x, y + h - th, w, th); }
    else {
      path.moveTo(x, y); path.lineTo(x + lip, y); path.lineTo(x + lip, y + th); path.lineTo(x + th, y + th); path.lineTo(x + th, y + h - th); path.lineTo(x + lip, y + h - th); path.lineTo(x + lip, y + h); path.lineTo(x, y + h); path.closePath();
      path.moveTo(x + w, y); path.lineTo(x + w - lip, y); path.lineTo(x + w - lip, y + th); path.lineTo(x + w - th, y + th); path.lineTo(x + w - th, y + h - th); path.lineTo(x + w - lip, y + h - th); path.lineTo(x + w - lip, y + h); path.lineTo(x + w, y + h); path.closePath();
    }
    if (planned) { ctx.lineWidth = 0.9; ctx.stroke(path); } else ctx.fill(path);
  };
  // The callers outside the program are elements of their own.
  K.outside = { "~http": { sigil: "->", label: "HTTP" }, "~operator": { sigil: "->", label: "Operator" } };
  K.targetKind = (ix, id) => { const u = ix.units.get(ix.unitOf(id)); return u ? u.kind : "platform"; };
  K.sourceLine = (ix, span) => { const f = span && ix.model.files[span.file]; return f ? f.text.split("\n")[span.line - 1].trim() : ""; };
  K.place = (ix, span) => ix.placeOf(span).split("/").slice(-1)[0];
  const VERB = { call: "calls", message: "sends to", create: "creates", lookup: "finds", query: "queries", read: "reads", publish: "publishes to", cancel: "cancels in", consume: "delivers to", lag: "measures the lag of", rewind: "rewinds" };
  K.sentence = (ix, e) => {
    if (e.kind === "publish" && e.event) return `${ix.titleOf(e.from)} publishes ${ix.titleOf(e.to)}${e.event}`;
    if (e.kind === "consume") return `${ix.titleOf(e.from)}${e.event || ""} is delivered to ${ix.titleOf(e.to)}`;
    return `${ix.titleOf(e.from)} ${VERB[e.kind] || "uses"} ${ix.titleOf(e.to)}`;
  };

})();
