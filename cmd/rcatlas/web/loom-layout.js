// Computes the order of the rows of the loom, the positions of its steps, and the places where a connection passes another row. All functions are pure.
(() => {
  "use strict";
  const Atlas = (window.Atlas = window.Atlas || {});
  // `up` and `against` are the extra cost of an effect above its cause, for each row and once. The pair `fresh` applies to a relation that is the first to reach a row in its request, and `back` to one that returns to a row in use.
  // `folded` weights the view in which each group is one row.
  const W = { fresh: { up: 0.8, against: 2.5 }, back: { up: 0.15, against: 0.1 }, folded: 2, kind: 0.05 };
  const LEAD = (k) => k === "entry" || k === "service";
  const START = 7, END = 10, NEAR = 3, STAGGER = 34;

  // The weight of a step for the order. The requests have equal weight except the first one, which the page shows first.
  const weigh = (s, first) => (s.entry ? (s.section === first ? 1 : 0.2) : s.section && s.section.kind === "main" ? 0.1 : s.section === first ? 2 : 0.6);

  // Finds the order of the rows with contiguous groups. The cost of a sequence is a sum over its prefixes, so a search over sets of placed rows is exact while no layer exceeds `most`.
  const order = ({ units, steps, groupOf, rank, weight }, { most = 700 } = {}) => {
    const n = units.length, at = new Map(units.map((u, i) => [u.id, i])), names = [], groups = new Map(), group = new Int32Array(n);
    units.forEach((u, i) => { const g = groupOf(u); if (!groups.has(g)) { groups.set(g, []); names.push(g); } groups.get(g).push(i); group[i] = names.indexOf(g); });
    const members = names.map((g) => groups.get(g)), G = names.length, first = steps.length ? steps[0].section : null;
    const top = new Float64Array(n), topGroup = new Float64Array(G);
    // For each row, a relation stores its weight per row when it points downwards, its weight per row when it points upwards, and the single cost of pointing upwards.
    const near = units.map(() => new Map()), nearGroup = names.map(() => new Map());
    const add = (list, a, b, w, fresh) => {
      const c = fresh ? W.fresh : W.back;
      for (const [m, j, k] of [[list[a], b, 0], [list[b], a, 3]]) { const v = m.get(j) || [0, 0, 0, 0, 0, 0]; v[k] += w; v[k + 1] += w * (1 + c.up); v[k + 2] += w * c.against; m.set(j, v); }
    };
    let section = null, seen = null, seenGroup = null;
    for (const s of steps) {
      if (s.section !== section || !seen) { section = s.section; seen = new Set(); seenGroup = new Set(); }
      const a = at.get(s.from), b = at.get(s.to), w = (weight || weigh)(s, first);
      if (b === undefined) continue;
      if (a === undefined) { top[b] += w; topGroup[group[b]] += w; } else {
        seen.add(a); seenGroup.add(group[a]);
        if (a !== b) add(near, a, b, w, !seen.has(b));
        if (group[a] !== group[b]) add(nearGroup, group[a], group[b], w, !seenGroup.has(group[b]));
      }
      seen.add(b); seenGroup.add(group[b]);
    }
    const links = near.map((m) => [...m].map(([j, v]) => [j, ...v])), linksGroup = nearGroup.map((m) => [...m].map(([j, v]) => [j, ...v]));
    // The change of the cut when an item follows the placed items, and the single costs of the relations that then point upwards.
    const extend = (list, above, has) => {
      let cut = -above, up = 0;
      for (const [j, outDown, outUp, outOnce, inDown, inUp] of list) if (has(j)) { cut -= inDown + outUp; up += outOnce; } else cut += outDown + inUp;
      return [cut, up];
    };
    const ranks = units.map((u) => rank(u)), entered = members.map((m) => m.some((i) => LEAD(units[i].kind) && top[i] > 0)), lead = units.map((u, i) => LEAD(u.kind) && (!entered[group[i]] || top[i] > 0)), leads = members.map((m) => m.some((i) => lead[i]));
    let seed = 11;
    const draw = () => (seed = (seed * 48271) % 2147483647), key = units.map(() => [draw() % 67108864, draw() % 67108864]);
    const total = top.reduce((s, x) => s + x, 0), start = { set: new Uint8Array(n), done: new Uint8Array(G), open: -1, left: 0, cut: total, cutGroup: total, cost: 0, h: 0, k: 0, last: -1, item: -1, prev: null };
    let layer = [start], exact = true;
    for (let d = 0; d < n; d++) {
      const next = new Map();
      for (const s of layer) {
        for (const g of s.open >= 0 ? [s.open] : names.keys()) {
          if (s.open < 0 && s.done[g]) continue;
          const fresh = s.open < 0;
          for (const i of members[g]) {
            if (s.set[i] || (fresh && leads[g] && !lead[i])) continue;
            const [c, u] = extend(links[i], top[i], (j) => s.set[j]);
            let cut = s.cut + c, cost = s.cost + u + cut, cutGroup = s.cutGroup;
            if (!fresh && ranks[i] < ranks[s.last]) cost += W.kind * (ranks[s.last] - ranks[i]);
            const left = (fresh ? members[g].length : s.left) - 1;
            if (!left) { const [cg, ug] = extend(linksGroup[g], topGroup[g], (j) => s.done[j]); cutGroup += cg; cost += W.folded * (cutGroup + ug); }
            const h = (s.h ^ key[i][0]) >>> 0, k = (s.k ^ key[i][1]) >>> 0, id = h * 67108864 + k, old = next.get(id);
            if (old && old.cost <= cost + 1e-9) continue;
            next.set(id, { from: s, item: i, group: g, left, cut, cutGroup, cost, h, k });
          }
        }
      }
      let list = [...next.values()];
      if (list.length > most) { exact = false; list.sort((a, b) => a.cost - b.cost); list = list.slice(0, most); }
      layer = list.map((s) => {
        const set = s.from.set.slice(), done = s.left ? s.from.done : s.from.done.slice();
        set[s.item] = 1;
        if (!s.left) done[s.group] = 1;
        return { set, done, open: s.left ? s.group : -1, left: s.left, cut: s.cut, cutGroup: s.cutGroup, cost: s.cost, h: s.h, k: s.k, last: s.item, item: s.item, prev: s.from };
      });
    }
    let best = layer.reduce((a, b) => (b.cost < a.cost ? b : a)), cost = best.cost;
    const rows = [];
    for (let s = best; s.prev; s = s.prev) rows.unshift(s.item);
    let blocks = [];
    for (const i of rows) if (blocks.length && group[blocks[blocks.length - 1][0]] === group[i]) blocks[blocks.length - 1].push(i); else blocks.push([i]);
    const price = (list) => {
      const set = new Uint8Array(n), done = new Uint8Array(G);
      let cut = total, cutGroup = total, sum = 0;
      for (const b of list) {
        let last = -1;
        for (const i of b) { const [c, u] = extend(links[i], top[i], (j) => set[j]); cut += c; sum += u + cut + (last >= 0 && ranks[i] < ranks[last] ? W.kind * (ranks[last] - ranks[i]) : 0); set[i] = 1; last = i; }
        const g = group[b[0]], [c, u] = extend(linksGroup[g], topGroup[g], (j) => done[j]);
        cutGroup += c; sum += W.folded * (cutGroup + u); done[g] = 1;
      }
      return sum;
    };
    // An incomplete search ends with moves of single groups and single rows.
    if (!exact) for (let round = 0, better = true; better && round < 4; round++) {
      better = false;
      const attempt = (list) => { const c = price(list); if (c < cost - 1e-9) { cost = c; blocks = list; better = true; } };
      for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) if (i !== j) { const list = blocks.slice(), [b] = list.splice(i, 1); list.splice(j, 0, b); attempt(list); }
      for (let g = 0; g < G; g++) for (let i = 0; i < blocks[g].length; i++) for (let j = 0; j < blocks[g].length; j++) if (i !== j) {
        const b = blocks[g].slice(), [r] = b.splice(i, 1);
        b.splice(j, 0, r);
        if (leads[group[r]] && !lead[b[0]]) continue;
        const list = blocks.slice(); list[g] = b; attempt(list);
      }
    }
    return { groups: blocks.map((b) => names[group[b[0]]]), units: blocks.flat().map((i) => units[i].id), cost, exact };
  };

  // Decides which steps share a position and which routines run at the same time. The decision uses the program and the order of the groups, and it does not use the state of the view.
  // Consumers of one event share the position of their first step. Consumers of different events of one commit start one gap apart, and the one whose line passes the other starts first.
  // The result holds the sequence in which the positions are computed, and for each step either the step whose position it shares, or the steps that it follows. `start` marks a step that follows only the start of another routine.
  // `units` is the order of the rows and `groupOf` maps the identifier of a row to its group. Without them every step has its own position.
  const plan = ({ steps, runs = [] }, { units, groupOf } = {}) => {
    const n = steps.length, share = new Int32Array(n).fill(-1), start = new Uint8Array(n), after = steps.map(() => null), blocks = [], place = new Map();
    if (units) { let last, k = -1; for (const u of units) { const g = groupOf ? groupOf(u) : u; if (g !== last) { k++; last = g; } place.set(u, k); } }
    const row = (id) => (place.has(id) ? place.get(id) : -1), starts = new Set(runs.filter((r) => r.message).map((r) => r.first));
    let b = null;
    steps.forEach((s, i) => {
      const before = steps[i - 1], consumer = !!s.by && (s.kind === "consume" || s.kind === "changes");
      if (!b || consumer || starts.has(i) || s.section !== before.section || s.wave !== before.wave) blocks.push(b = { first: i, last: i, consumer, lo: Infinity, hi: -Infinity, s });
      b.last = i;
      const a = row(s.from), z = row(s.to);
      if (consumer && b.first === i) { b.lo = b.hi = z; b.top = Math.min(a, z); b.end = Math.max(a, z); } else { b.lo = Math.min(b.lo, a, z); b.hi = Math.max(b.hi, a, z); }
    });
    // Events that an entity publishes after a commit stand directly behind the routine that commits.
    const commit = (s) => {
      if (s.commit) return s.i;
      let k = s.i;
      while (k > 0 && steps[k].kind === "publish" && ["publish", "cancel"].includes(steps[k - 1].op) && steps[k - 1].from === s.from) k--;
      const r = runs.find((q) => q.step && q.step.commit && q.unit === s.from && ((q.first <= s.i && q.last >= s.i) || q.last === k - 1));
      return r ? r.step.i : s.i;
    };
    const apart = (p, q) => p.hi < q.lo || q.hi < p.lo, crosses = (p, q) => p.top <= q.hi && p.end >= q.lo;
    const sequence = [];
    let set = [], front = [];
    const flush = () => {
      front.forEach((c, k) => { c.forEach((q, j) => { if (j) share[q.first] = c[0].first; }); if (k) { after[c[0].first] = [front[k - 1][0].first]; start[c[0].first] = 1; } sequence.push(c[0].first); });
      for (const q of set) for (let i = q.first; i <= q.last; i++) if (i !== q.first || !q.front) sequence.push(i);
    };
    // Tries to start `q` together with the first routines of the set.
    const joins = (q) => {
      if (!front.flat().every((p) => apart(p, q)) || !set.every((p) => p.front || (apart(p, q) && !crosses(p, q)))) return false;
      const same = front.findIndex((c) => c[0].s.by === q.s.by), group = same >= 0 ? front[same] : [];
      let low = 0, high = front.length;
      front.forEach((c, k) => {
        if (k === same) return;
        const over = [...group, q].some((a) => c.some((b) => crosses(a, b))), under = c.some((a) => [...group, q].some((b) => crosses(a, b)));
        if (over) high = Math.min(high, k);
        if (under || !over) low = Math.max(low, k + 1);
      });
      if (same >= 0) { if (low > same || high < same) return false; group.push(q); } else { if (low > high) return false; front.splice(high < front.length ? high : low, 0, [q]); }
      return true;
    };
    for (const q of blocks) {
      const head = set[0];
      q.top = Math.min(q.top === undefined ? q.lo : q.top, q.lo); q.end = Math.max(q.end === undefined ? q.hi : q.end, q.hi);
      if (!units || !q.consumer || !head || !head.consumer || head.s.section !== q.s.section || head.s.wave !== q.s.wave || (head.s.by !== q.s.by && commit(head.s.by) !== commit(q.s.by))) {
        const ends = set.map((p) => p.last);
        flush();
        set = [q]; front = [[q]]; q.front = true; q.ends = ends;
        continue;
      }
      q.front = joins(q);
      if (!q.front) after[q.first] = [...set[0].ends, ...set.filter((p) => !apart(p, q) || crosses(q, p)).map((p) => p.last)];
      q.ends = set[0].ends;
      set.push(q);
      if (q.front) after[front[0][0].first] = q.ends;
    }
    flush();
    for (const q of blocks) if (q.front && share[q.first] < 0 && !start[q.first]) after[q.first] = q.ends;
    return { share, after, start, sequence };
  };

  const extent = (s, y) => { const a = y(s.from), b = y(s.to); return s.from === s.to ? [a - 13, a, 6] : a < b ? [a, b, 0] : [b, a, 0]; };
  const part = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  // Returns the position of each step. Every label stands to the right of its line and has that room for itself.
  // A requirement grows from zero to its full extent while a line approaches the band of a label, so that the positions change continuously.
  // `room` scales the gap of a step, and `before` is the width that open source text occupies between the preceding step and this one.
  const columns = (weave, { gap, y, visible = () => 1, room = visible, before = () => 0, labels, plan: p = plan(weave) }) => {
    const { steps } = weave, n = steps.length, x = new Float64Array(n), placed = [];
    const joined = new Map();
    p.share.forEach((h, i) => { if (h >= 0) { if (!joined.has(h)) joined.set(h, []); joined.get(h).push(i); } });
    const own = steps.map((s) => labels(s).filter((l) => l.w > 0));
    // A label reserves its room gradually while it appears. A mark states how far it has appeared.
    const grown = (l) => (l.grown === undefined ? part(l.w / 30) : l.grown);
    const locate = (i, base) => {
      const s = steps[i], [lo, hi, side] = extent(s, y), seen = part(visible(s) * 4);
      let at = base;
      for (const q of placed) {
        const cover = (a, b) => part(1 + (Math.min(b, q.y1) - Math.max(a, q.y0)) / NEAR);
        let need = base;
        if (seen > 0) { const r = cover(lo, hi) * seen; if (r > 0) need = base + r * (q.right + side - base); }
        for (const l of own[i]) { const r = cover(l.y0, l.y1) * grown(l); if (r > 0) need = Math.max(need, base + r * (q.right - START - base)); }
        if (need > at) at = need;
      }
      return at;
    };
    const put = (i) => { for (const l of own[i]) placed.push({ y0: l.y0, y1: l.y1, right: x[i] + l.w + (START + END) * grown(l) }); };
    for (const i of p.sequence) {
      if (p.share[i] >= 0) continue;
      const s = steps[i], wait = p.after[i];
      const all = [i, ...(joined.get(i) || [])];
      let base = i ? 0 : before(s);
      for (const j of wait || [i - 1]) base = Math.max(base, x[j] + (j + 1 < n && !p.start[i] ? before(steps[j + 1]) : 0));
      if (i) base += (p.start[i] ? Math.min(STAGGER, gap(s)) : gap(s)) * room(s);
      let at = base;
      for (const j of all) at = Math.max(at, locate(j, base));
      for (const j of all) { x[j] = at; put(j); }
    }
    return { x, width: n ? Math.max(...x) : 0 };
  };

  // Finds the largest addition to the gaps, between `least` and `most`, with which the result of `solve` is not wider than `room`.
  // The width grows with the addition, so bisection finds it, and the result changes continuously.
  const fit = (solve, room, { least = 0, most = 150 } = {}) => {
    let low = least, high = most, got = solve(least);
    if (got.width >= room) return got;
    const wide = solve(most);
    if (wide.width <= room) return wide;
    for (let k = 0; k < 14; k++) { const mid = (low + high) / 2, next = solve(mid); if (next.width <= room) { low = mid; got = next; } else high = mid; }
    return got;
  };

  // Lists the overlaps between labels, connections, and commit marks. `commits` maps the index of a step to the position of its mark.
  const check = ({ steps }, { x, y, visible = () => 1, labels, commits = new Map() }) => {
    const out = [], seen = steps.filter((s) => visible(s) > 0.25), boxes = [], hit = (a, b) => a.x0 < b.x1 - 0.01 && b.x0 < a.x1 - 0.01 && a.y0 < b.y1 - 0.01 && b.y0 < a.y1 - 0.01;
    for (const s of steps) for (const l of labels(s)) if (l.w > 0) boxes.push({ step: s.i, x0: x[s.i] + START, x1: x[s.i] + START + l.w, y0: l.y0, y1: l.y1 });
    const marks = [...commits].filter(([i]) => visible(steps[i]) > 0.25).map(([i, at]) => { const b = y(steps[i].to); return { step: i, x0: at, x1: at + 34, y0: b + 5, y1: b + 18 }; });
    boxes.forEach((a, i) => {
      for (let j = i + 1; j < boxes.length; j++) if (hit(a, boxes[j])) out.push({ kind: "label", step: a.step, other: boxes[j].step });
      for (const s of seen) { const [lo, hi, side] = extent(s, y); if (hit(a, { x0: x[s.i] - side - 0.8, x1: x[s.i] + side + 0.8, y0: lo, y1: hi })) out.push({ kind: "line", step: a.step, other: s.i }); }
      for (const m of marks) if (hit(a, m)) out.push({ kind: "commit", step: a.step, other: m.step });
    });
    return out;
  };

  // Lists the rows that each connection passes. `bar` states that a routine runs there at that position, so the connection is interrupted instead of the bar.
  const passes = ({ steps, runs }, { x, y, rows, end = 11 }) => steps.map((s) => {
    const [lo, hi] = extent(s, y), at = x[s.i];
    if (s.from === s.to) return [];
    return rows.filter((r) => y(r) > lo + 1 && y(r) < hi - 1).map((r) => ({ row: r, y: y(r), bar: runs.some((q) => q.unit === r && x[q.first] < at - 1 && Math.max(x[q.first], x[q.last]) + end > at - 1) }));
  });

  Atlas.loom = { order, plan, columns, fit, check, passes, continuous: true };
})();
