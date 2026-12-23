// Places the elements of a scene in layers from left to right and routes the
// links through reserved rows, so that no link crosses an unrelated label.
window.Atlas = window.Atlas || {};
(() => {
  "use strict";

  const ROW = 8;          // the height that a passing link reserves in a layer
  const EPS = 1e-6;
  const TIP = 7;          // the distance from the end of a link to its element
  const RUN = 14;         // the straight run before the end mark

  // The measurements of an element for each size, in map units.
  const size = (sigil, label, meta, base, metaY, top, bottom, gap, pitch, column) => ({ sigil, label, meta, base, metaY, top, bottom, gap, pitch, column });
  Atlas.sizes = {
    context: size(84, 46, 16, 16, 24, 86, 34, 14, 190, 240),
    modules: size(54, 34, 15, 12, 21, 58, 30, 9, 132, 170),
    containers: size(38, 32, 15, 12, 22, 56, 40, 7, 132, 170),
    units: size(38, 25, 14, 9, 18, 41, 26, 6, 92, 120),
    routines: size(27, 19, 13, 8, 17, 31, 24, 5, 72, 110),
    outside: size(24, 17, 13, 7, 16, 28, 22, 5, 64, 100),
  };
  // The end mark of each kind of link with its tip at 0,0, and its length.
  Atlas.ends = {
    call: ["M-12 -5L0 0L-12 5Z", 10], message: ["M-12 -5L0 0L-12 5Z", 10], publish: ["M-9 -5L0 0L-9 5", 1],
    consume: ["M-15 -5L-6 0L-15 5M-9 -5L0 0L-9 5", 1], store: ["M-13 -4.5L-4 0L-13 4.5ZM-1 -6V6", 11],
    changes: ["M-11 -3.5L-4.5 0L-11 3.5M-6.5 -3.5L0 0L-6.5 3.5", 1],
    query: ["M-8 -4L0 0L-8 4", 6], read: ["M-8 -4L0 0L-8 4", 6],
  };

  // Orders the elements so that few links lead backwards.
  const sequence = (ids, links) => {
    const rest = new Set(ids), left = [], right = [];
    const weight = (id, end, other) => links.reduce((n, l) => n + (l[end] === id && rest.has(l[other]) ? l.weight : 0), 0);
    while (rest.size) {
      let moved = false;
      for (const id of [...rest]) if (!weight(id, "from", "to")) { right.unshift(id); rest.delete(id); moved = true; }
      for (const id of [...rest]) if (!weight(id, "to", "from")) { left.push(id); rest.delete(id); moved = true; }
      if (moved || !rest.size) continue;
      let best = null, most = -Infinity;
      for (const id of rest) {
        const d = weight(id, "from", "to") - weight(id, "to", "from");
        if (d > most) { most = d; best = id; }
      }
      left.push(best);
      rest.delete(best);
    }
    const order = [...left, ...right];
    // Each element moves to the place with the least weight of backward links.
    for (let round = 0, better = true; better && round < 6; round++) {
      better = false;
      for (const id of ids) {
        const at = order.indexOf(id);
        order.splice(at, 1);
        const own = links.filter((l) => (l.from === id) !== (l.to === id));
        let cost = own.reduce((n, l) => n + (l.to === id ? l.weight : 0), 0), best = cost, place = 0, here = Infinity;
        if (at === 0) here = cost;
        for (let i = 0; i < order.length; i++) {
          for (const l of own) {
            if (l.from === id && l.to === order[i]) cost += l.weight;
            if (l.to === id && l.from === order[i]) cost -= l.weight;
          }
          if (i + 1 === at) here = cost;
          if (cost < best) { best = cost; place = i + 1; }
        }
        if (best < here) { order.splice(place, 0, id); better = true; } else order.splice(at, 0, id);
      }
    }
    return order;
  };

  // Assigns layers by the longest path, then shortens the links.
  const natural = (items, links, sides) => {
    const ids = items.map((i) => i.id), pairs = new Map();
    for (const l of links) {
      if (l.from === l.to) continue;
      const key = `${l.from} ${l.to}`;
      if (!pairs.has(key)) pairs.set(key, { from: l.from, to: l.to, weight: 1 });
    }
    let order = sequence(ids, [...pairs.values()]);
    const side = (id) => sides.get(id) || 0;
    order = [...order.filter((i) => side(i) < 0), ...order.filter((i) => !side(i)), ...order.filter((i) => side(i) > 0)];
    const at = new Map(order.map((id, i) => [id, i]));
    const forward = [...pairs.values()].filter((l) => at.get(l.from) < at.get(l.to));
    const rank = new Map(ids.map((id) => [id, 0]));
    const middle = order.filter((i) => !side(i));
    for (const id of order) {
      for (const l of forward) if (l.to === id) rank.set(id, Math.max(rank.get(id), rank.get(l.from) + 1));
      if (!side(id)) for (const i of ids) if (side(i) < 0) rank.set(id, Math.max(rank.get(id), rank.get(i) + 1));
      if (side(id) > 0) for (const i of middle) rank.set(id, Math.max(rank.get(id), rank.get(i) + 1));
    }
    const height = new Map(items.map((i) => [i.id, i.h]));
    for (let round = 0; round < 12; round++) {
      let changed = false;
      for (const id of round % 2 ? order : [...order].reverse()) {
        let low = 0, high = Math.max(...rank.values());
        for (const i of ids) {
          if (i === id) continue;
          if (side(i) < side(id)) low = Math.max(low, rank.get(i) + 1);
          if (side(i) > side(id)) high = Math.min(high, rank.get(i) - 1);
        }
        const near = [];
        for (const l of forward) {
          if (l.to === id) { low = Math.max(low, rank.get(l.from) + 1); near.push(l.from); }
          if (l.from === id) { high = Math.min(high, rank.get(l.to) - 1); near.push(l.to); }
        }
        if (low >= high && low === rank.get(id)) continue;
        const cost = (r) => near.reduce((n, i) => n + Math.abs(rank.get(i) - r), 0) +
          0.001 * ids.reduce((n, i) => n + (i !== id && rank.get(i) === r ? height.get(i) : 0), 0);
        let best = rank.get(id);
        for (let r = low; r <= high; r++) if (cost(r) + EPS < cost(best)) best = r;
        if (best !== rank.get(id)) { rank.set(id, best); changed = true; }
      }
      if (!changed) break;
    }
    return compact(rank);
  };
  const compact = (rank) => {
    const used = [...new Set(rank.values())].sort((a, b) => a - b);
    for (const [id, r] of rank) rank.set(id, used.indexOf(r));
    return rank;
  };

  // Moves elements to `columns` layers whose heights stay near `limit`.
  const squeeze = (items, links, sides, start, columns, limit) => {
    const ids = items.map((i) => i.id), height = new Map(items.map((i) => [i.id, i.h + i.gap]));
    const depth = Math.max(...start.values()) + 1, rank = new Map(), load = Array(columns).fill(0);
    for (const id of ids) {
      const r = depth <= columns ? start.get(id) : Math.round(start.get(id) * (columns - 1) / (depth - 1));
      rank.set(id, r);
      load[r] += height.get(id);
    }
    const side = (id) => sides.get(id) || 0, near = new Map(ids.map((id) => [id, []]));
    for (const l of links) if (l.from !== l.to) { near.get(l.from).push([l.to, 1]); near.get(l.to).push([l.from, -1]); }
    const span = (d) => d === 1 ? 0 : d > 1 ? (d - 1) * 1.2 : 3.2 - d * 1.5;
    const over = (h) => { const x = Math.max(0, h - limit) / limit; return 30 * x * x + 6 * x + (h ? 0 : 4); };
    const sided = (id, r) => {
      const s = side(id);
      return s ? ids.reduce((n, i) => n + (side(i) === s ? 0 : s < 0 ? (rank.get(i) <= r ? 14 : 0) : (rank.get(i) >= r ? 14 : 0)), 0)
        : ids.reduce((n, i) => n + (side(i) < 0 && rank.get(i) >= r ? 14 : side(i) > 0 && rank.get(i) <= r ? 14 : 0), 0);
    };
    const local = (id, r) => near.get(id).reduce((n, [i, way]) => n + span(way * (rank.get(i) - r)), 0) + sided(id, r);
    const move = (id, r) => {
      load[rank.get(id)] -= height.get(id);
      load[r] += height.get(id);
      rank.set(id, r);
    };
    const total = (r) => over(load[r]);
    for (let round = 0, better = true; better && round < 30; round++) {
      better = false;
      for (const id of ids) {
        const from = rank.get(id), h = height.get(id), base = local(id, from) + total(from);
        let best = from, gain = EPS;
        for (let r = 0; r < columns; r++) {
          if (r === from) continue;
          const g = base + total(r) - local(id, r) - over(load[from] - h) - over(load[r] + h);
          if (g > gain) { gain = g; best = r; }
        }
        if (best !== from) { move(id, best); better = true; }
      }
      if (better) continue;
      for (let i = 0; i < ids.length && !better; i++) for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i], b = ids[j], ra = rank.get(a), rb = rank.get(b);
        if (ra === rb) continue;
        const cost = () => local(a, rank.get(a)) + local(b, rank.get(b)) + total(ra) + total(rb);
        const before = cost();
        move(a, rb); move(b, ra);
        if (cost() + EPS < before) { better = true; break; }
        move(a, ra); move(b, rb);
      }
    }
    return compact(rank);
  };

  // Splits links into pieces between adjacent layers, with a reserved row in
  // each layer that a link passes. A backward link turns around at both ends.
  // Links of one kind from one element share their rows until they separate.
  const build = (items, links, rank) => {
    const layers = [], byId = new Map();
    const put = (v, r) => { (layers[r] = layers[r] || []).push(v); v.rank = r; v.L = []; v.R = []; return v; };
    for (let r = 0; r <= Math.max(...rank.values()); r++) layers[r] = [];
    for (const i of items) byId.set(i.id, put({ id: i.id, item: i, w: i.w, h: i.h, order: i.order }, rank.get(i.id)));
    const rows = new Map();
    const wires = links.map((l) => {
      const a = byId.get(l.from), b = byId.get(l.to), chain = [a];
      const step = b.rank > a.rank ? 1 : -1;
      const trunk = `${l.link.against ? l.link.to : l.link.from} ${l.link.kind} ${l.from} ${step}`;
      const row = (r) => {
        const key = `${trunk} ${r}`;
        if (!rows.has(key)) rows.set(key, put({ row: true, w: 0, h: ROW, back: step < 0 }, r));
        chain.push(rows.get(key));
      };
      if (step > 0) for (let r = a.rank + 1; r < b.rank; r++) row(r);
      else for (let r = a.rank; r >= b.rank; r--) row(r);
      chain.push(b);
      const wire = { link: l, chain, back: step < 0, from: null, to: null };
      for (let i = 0; i + 1 < chain.length; i++) {
        const p = chain[i], q = chain[i + 1], own = p.R.concat(p.L).find((x) => x.p === p && x.q === q);
        if (own && (p.row || q.row)) continue;
        const piece = { p, q, wire, first: i === 0, last: i + 2 === chain.length };
        // A turn stays at one side of its layer.
        piece.pSide = wire.back && i > 0 ? "L" : "R";
        piece.qSide = wire.back && i + 2 < chain.length ? "R" : "L";
        p[piece.pSide].push(piece);
        q[piece.qSide].push(piece);
      }
      return wire;
    });
    return { layers, wires, byId };
  };

  const other = (piece, v) => piece.p === v ? piece.q : piece.p;

  // Counts crossings in the space between layer g and layer g + 1.
  const crossings = (g, layers) => {
    const chords = [], n = 10000;
    const place = (v) => v.rank === g ? v.at : n - v.at;
    const seen = new Set();
    for (const [r, side] of [[g, "R"], [g + 1, "L"]]) for (const v of layers[r] || []) for (const piece of v[side]) {
      if (seen.has(piece)) continue;
      seen.add(piece);
      const a = place(piece.p), b = place(piece.q);
      chords.push(a < b ? [a, b] : [b, a]);
    }
    let count = 0;
    for (let i = 0; i < chords.length; i++) for (let j = i + 1; j < chords.length; j++) {
      const [a, b] = chords[i], [c, d] = chords[j];
      if ((a < c && c < b && b < d) || (c < a && a < d && d < b)) count++;
    }
    return count;
  };
  const reach = (layer) => {
    let sum = 0;
    for (const v of layer) for (const side of ["L", "R"]) for (const piece of v[side]) {
      const u = other(piece, v);
      sum += Math.abs(u.at / (u.size || 1) - v.at / (v.size || 1));
    }
    return sum * 0.05;
  };

  const number = (layer) => layer.forEach((v, i) => { v.at = i; v.size = layer.length; });
  const arrange = (layers, tries) => {
    const cost = () => layers.reduce((n, l, g) => n + crossings(g, layers) + reach(l), crossings(-1, layers));
    let best = Infinity, kept = layers.map((l) => [...l]), seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const fixed = (layer) => layer.length && layer.every((v) => v.order != null || v.row);
    for (let t = 0; t < tries; t++) {
      for (const layer of layers) {
        if (t % 3 === 1) layer.reverse();
        if (t % 3 === 2) { for (const v of layer) v.key = random(); layer.sort((a, b) => a.key - b.key); }
        number(layer);
      }
      for (let round = 0; round < 10; round++) {
        const down = round % 2 === 0;
        for (let i = 0; i < layers.length; i++) {
          const layer = layers[down ? i : layers.length - 1 - i];
          for (const v of layer) {
            const near = [];
            for (const side of round < 6 ? [down ? "L" : "R"] : ["L", "R"]) for (const piece of v[side]) {
              const u = other(piece, v);
              near.push((u.at + 0.5) / u.size);
            }
            for (const piece of [...v.L, ...v.R]) if (other(piece, v).rank === v.rank) near.push((other(piece, v).at + 0.5) / v.size);
            v.key = near.length ? near.reduce((a, b) => a + b, 0) / near.length : (v.at + 0.5) / v.size;
          }
          layer.sort((a, b) => a.key - b.key || a.at - b.at);
          number(layer);
        }
      }
      for (let round = 0, better = true; better && round < 8; round++) {
        better = false;
        layers.forEach((layer, g) => {
          const here = () => crossings(g - 1, layers) + crossings(g, layers) + reach(layer);
          let now = here();
          for (let gap = 1; gap <= Math.min(3, layer.length - 1); gap++) for (let i = 0; i + gap < layer.length; i++) {
            const swap = () => {
              const j = i + gap, v = layer[i];
              layer[i] = layer[j]; layer[j] = v;
              layer[i].at = i; layer[j].at = j;
            };
            swap();
            const then = here();
            if (then + EPS < now) { now = then; better = true; } else swap();
          }
        });
      }
      const c = cost();
      if (c + EPS < best) { best = c; kept = layers.map((l) => [...l]); }
    }
    layers.forEach((layer, i) => {
      layer.splice(0, layer.length, ...kept[i]);
      if (fixed(layer) && layer.some((v) => v.order != null)) {
        const placed = layer.filter((v) => v.order != null).sort((a, b) => a.order - b.order);
        layer.forEach((v, k) => { if (v.order != null) layer[k] = placed.shift(); });
      }
      number(layer);
    });
    return layers.reduce((n, _, g) => n + crossings(g, layers), crossings(-1, layers));
  };

  // Finds the positions of one layer that are nearest to the wanted ones and
  // keep the distances between neighbours.
  const settle = (layer, spread, wants, median) => {
    const blocks = [];
    let shift = 0;
    layer.forEach((v, i) => {
      if (i) shift += layer[i - 1].h + space(layer[i - 1], v, spread);
      const points = wants(v).map(([y, w]) => [y - shift, w]);
      let block = { from: i, points };
      const value = (b) => {
        const sum = b.points.reduce((n, p) => n + p[1], 0);
        if (!median) return b.points.reduce((n, p) => n + p[0] * p[1], 0) / sum;
        b.points.sort((p, q) => p[0] - q[0]);
        let part = 0;
        for (const p of b.points) { part += p[1]; if (part >= sum / 2) return p[0]; }
        return b.points[0][0];
      };
      block.y = value(block);
      while (blocks.length && blocks[blocks.length - 1].y > block.y) {
        const last = blocks.pop();
        block = { from: last.from, points: [...last.points, ...block.points] };
        block.y = value(block);
      }
      blocks.push(block);
    });
    shift = 0;
    let b = 0;
    layer.forEach((v, i) => {
      if (i) shift += layer[i - 1].h + space(layer[i - 1], v, spread);
      while (b + 1 < blocks.length && blocks[b + 1].from <= i) b++;
      v.y = blocks[b].y + shift;
    });
  };
  const space = (a, b, spread) => a.row && b.row ? 5 * spread : a.row || b.row ? 9 * spread : Math.max(a.item.gap, b.item.gap) * spread;

  // A change stream leaves its entity above the sigil.
  const taps = (link) => link.kind === "changes" && !link.against;
  const anchor = (piece, v) => {
    if (v.row) return ROW / 2;
    const l = piece.wire.link;
    const leaves = piece.p === v && piece.first, at = leaves ? l.fy : l.ty;
    return at != null ? at : leaves && taps(l.link) && v.item.tap ? v.item.tap : v.item.cy;
  };
  const levelRows = (layers, spread) => {
    for (const layer of layers) {
      let y = 0;
      layer.forEach((v, i) => { if (i) y += layer[i - 1].h + space(layer[i - 1], v, spread); v.y = y; });
      const last = layer[layer.length - 1];
      if (last) for (const v of layer) v.y -= (last.y + last.h) / 2;
    }
    const wants = (v, sides) => {
      const points = [];
      for (const side of sides) for (const piece of v[side]) {
        const u = other(piece, v), turn = u.rank === v.rank;
        const w = turn ? 0.6 : u.row && v.row ? 8 : u.row || v.row ? 2.5 : 1;
        points.push([u.y + anchor(piece, u) - anchor(piece, v), w]);
      }
      points.push([v.y, points.length ? 0.02 : 1]);
      return points;
    };
    for (let round = 0; round < 36; round++) {
      const order = round % 2 ? layers : [...layers].reverse();
      const sides = round < 12 ? (round % 2 ? ["L"] : ["R"]) : ["L", "R"];
      for (const layer of order) settle(layer, spread, (v) => wants(v, sides), round >= 24);
    }
  };

  // Runs the whole layered placement for one assignment of layers.
  const layered = (items, links, rank, { spread = 1, gutter = 60, tries = 6, order = null } = {}) => {
    const { layers, wires, byId } = build(items, links, rank);
    let cross = 0;
    if (order) layers.forEach((layer, i) => { const old = order[i]; const copy = old.map((k) => layer[k]); layer.splice(0, layer.length, ...copy); number(layer); });
    else {
      layers.forEach((layer) => layer.forEach((v, i) => { v.first = i; }));
      layers.forEach(number);
      cross = arrange(layers, tries);
    }
    const chosen = order || layers.map((layer) => layer.map((v) => v.first));
    levelRows(layers, spread);
    const widths = layers.map((layer) => Math.max(0, ...layer.map((v) => (v.item && v.item.room) || v.w)));
    const xs = [];
    let x = 0;
    const turns = (g) => wires.some((w) => w.back && (w.chain[0].rank === g || w.chain[w.chain.length - 1].rank === g + 1));
    if (turns(-1)) x += 50;
    layers.forEach((layer, r) => {
      xs[r] = x;
      x += widths[r];
      let rise = 0;
      for (const v of layer) for (const piece of v.R) {
        const u = other(piece, v);
        if (u.rank !== v.rank) rise = Math.max(rise, Math.abs(u.y + anchor(piece, u) - v.y - anchor(piece, v)));
      }
      if (r + 1 < layers.length) x += Math.max(gutter + (turns(r) ? 24 : 0), Math.min(gutter * 1.7, 0.3 * rise + RUN + TIP));
      else if (turns(r)) x += 34;
    });
    let top = Infinity, bottom = -Infinity;
    for (const layer of layers) for (const v of layer) { top = Math.min(top, v.y); bottom = Math.max(bottom, v.y + v.h); }
    if (top === Infinity) top = bottom = 0;
    const boxes = new Map();
    for (const [id, v] of byId) {
      v.y -= top;
      boxes.set(id, { x: v.item.right ? xs[v.rank] + widths[v.rank] - v.w : xs[v.rank], y: v.y, w: v.w, h: v.h, rank: v.rank });
    }
    for (const layer of layers) for (const v of layer) if (v.row) v.y -= top;
    slots(wires);
    const routes = new Map();
    for (const wire of wires) {
      const knots = [];
      const { chain, back } = wire;
      const start = chain[0], end = chain[chain.length - 1];
      const from = boxes.get(start.id), to = boxes.get(end.id);
      const y1 = from.y + wire.from, y2 = to.y + wire.to;
      const L = (r) => xs[r], R = (r) => xs[r] + widths[r];
      knots.push([from.x + from.w, y1], [R(start.rank), y1]);
      const edge = end.item.port ? 0 : TIP + RUN;
      for (const v of chain.slice(1, -1)) {
        const y = v.y + ROW / 2;
        if (back) knots.push([R(v.rank), y], [L(v.rank) - (v.rank === end.rank ? edge : 0), y]);
        else knots.push([L(v.rank), y], [R(v.rank), y]);
      }
      if (end.item.port) knots.push([L(end.rank), y2]);
      else knots.push([L(end.rank) - TIP - RUN, y2], [to.x - TIP, y2]);
      routes.set(wire.link, { knots, back });
    }
    return { boxes, routes, width: x, height: bottom - top, cross, back: new Set(wires.filter((w) => w.back).map((w) => `${w.link.from} ${w.link.to}`)).size, order: chosen, layers: layers.length };
  };

  // Links leave at one point and arrive in one slot for each family.
  const FAMILY = { call: 0, message: 11, publish: 11, consume: 11, changes: 11, store: -11, query: -11, read: -11 };
  const slots = (wires) => {
    const arriving = new Map();
    for (const w of wires) {
      const end = w.chain[w.chain.length - 1];
      if (!arriving.has(end)) arriving.set(end, new Set());
      arriving.get(end).add(FAMILY[w.link.link.kind] || 0);
    }
    for (const w of wires) {
      const { link } = w, start = w.chain[0].item, last = w.chain[w.chain.length - 1], end = last.item;
      w.to = link.ty != null ? link.ty : end.cy + (arriving.get(last).size > 1 && !end.port ? FAMILY[link.link.kind] || 0 : 0);
      w.from = link.fy != null ? link.fy : taps(link.link) && start.tap ? start.tap : start.cy;
    }
  };

  const curve = (knots) => {
    const n = (v) => Math.round(v * 10) / 10;
    let d = `M${n(knots[0][0])} ${n(knots[0][1])}`;
    const segments = [];
    for (let i = 1; i < knots.length; i++) {
      const [x1, y1] = knots[i - 1], [x2, y2] = knots[i];
      if (Math.abs(x1 - x2) < 0.05 && Math.abs(y1 - y2) < 0.05) continue;
      if (Math.abs(y1 - y2) < 0.05) {
        d += `H${n(x2)}`;
        segments.push([x1, y1, x1, y1, x2, y2, x2, y2]);
        continue;
      }
      const way = i > 1 && knots[i - 1][0] < knots[i - 2][0] - 0.05 ? -1 : 1;
      let k1, k2;
      if (Math.abs(x1 - x2) < 0.05) {
        const k = Math.min(34, 14 + Math.abs(y2 - y1) * 0.3), turn = knots.turn ? knots.turn(i) : way;
        k1 = x1 + turn * k; k2 = k1;
      } else {
        k1 = x1 + (x2 - x1) * 0.5; k2 = k1;
      }
      d += `C${n(k1)} ${n(y1)} ${n(k2)} ${n(y2)} ${n(x2)} ${n(y2)}`;
      segments.push([x1, y1, k1, y1, k2, y2, x2, y2]);
    }
    return { d, segments };
  };
  const at = (s, t) => {
    const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
    return [a * s[0] + b * s[2] + c * s[4] + e * s[6], a * s[1] + b * s[3] + c * s[5] + e * s[7]];
  };

  const fit = (l, stage) => Math.min(stage.w / Math.max(1, l.width), stage.h / Math.max(1, l.height), 1.25);
  const score = (l, stage) => 6 * Math.log(fit(l, stage)) - 10 * Math.max(0, 0.82 - fit(l, stage)) - 0.06 * l.cross - (stage.back || 0.6) * l.back;

  // Tries several numbers of layers and keeps the placement that is largest
  // on the stage with few crossings, then opens the gaps to fill the stage.
  const search = (items, links, sides, stage, options = {}) => {
    const start = natural(items, links, sides), depth = Math.max(...start.values()) + 1;
    const tries = items.length > 60 ? 2 : items.length > 30 ? 3 : 6;
    const total = items.reduce((n, i) => n + i.h + i.gap, 0);
    const ranks = [start], seen = new Set([[...start.values()].join()]);
    const least = Math.max(1, Math.min(depth, 3) - 1, new Set(items.map((i) => sides.get(i.id) || 0)).size);
    for (let columns = least; columns <= Math.min(depth + 3, items.length, 12); columns++) {
      for (const limit of [stage.h * 0.75, stage.h, stage.h * 1.35, Math.max(stage.h * 0.5, total / columns * 1.15)]) {
        const rank = squeeze(items, links, sides, start, columns, limit), key = [...rank.values()].join();
        if (!seen.has(key)) { seen.add(key); ranks.push(rank); }
      }
    }
    let best = null;
    for (const rank of ranks) {
      const l = layered(items, links, rank, { ...options, tries: ranks.length > 12 ? Math.min(tries, 3) : tries });
      const value = score(l, stage);
      if (!best || value > best.value) best = { value, rank, l };
    }
    return best;
  };
  const open = (items, links, best, stage, options = {}) => {
    let { spread = 1, gutter = 60 } = options, l = best.l;
    const scale = fit(l, stage), least = scale > 1 ? Math.max(1, scale * 0.86) : scale * 0.97, widest = options.maxGutter || gutter * 2.4;
    const attempt = (g, r) => {
      const next = layered(items, links, best.rank, { ...options, spread: r, gutter: g, order: best.l.order });
      if (fit(next, stage) < least) return false;
      l = Object.assign(next, { cross: l.cross });
      gutter = g;
      spread = r;
      return true;
    };
    for (let i = 0, wide = true, tall = true; i < 9 && (wide || tall); i++) {
      if (tall) tall = spread < 6 && attempt(gutter, spread * 1.25);
      if (wide) wide = gutter < widest && attempt(gutter * 1.14, spread);
    }
    return l;
  };

  // The extent of the field of a group around its members.
  Atlas.fields = {
    module: { left: 44, right: 30, head: 64, foot: 30 },
    container: { left: 52, right: 46, head: 92, foot: 42 },
  };
  const APART = 24;

  // Places each module by itself with ports for the links that leave it, and
  // then places the modules as elements of an outer placement.
  const clustered = (scene, sizes, stage, headWidth, plan) => {
    const { left: LEFT, right: RIGHT, head: HEAD, foot: FOOT } = Atlas.fields[scene.grouping === "module" ? "module" : "container"];
    const groups = [...new Set(scene.nodes.map((n) => n.group))];
    const groupOf = new Map(scene.nodes.map((n) => [n.id, n.group]));
    const between = scene.links.filter((l) => groupOf.get(l.from) !== groupOf.get(l.to));
    const bare = (group) => scene.grouping !== "module" && scene.nodes.filter((n) => n.group === group).length === 1;
    const inner = (group, squeezed, outer) => {
      if (bare(group)) {
        const item = sizes.get(scene.nodes.find((n) => n.group === group).id);
        return { group, bare: true, items: [item], ports: [], l: { width: item.w, height: item.h, order: null, boxes: new Map([[item.id, { x: 0, y: 0, w: item.w, h: item.h }]]), routes: new Map() } };
      }
      const items = scene.nodes.filter((n) => n.group === group).map((n) => sizes.get(n.id));
      const links = scene.links.filter((l) => groupOf.get(l.from) === group && groupOf.get(l.to) === group && l.from !== l.to).map((l) => ({ from: l.from, to: l.to, link: l }));
      const old = plan && plan.inner.get(group);
      let rank = old ? new Map(items.map((i) => [i.id, old.rank.get(i.id) - 1])) : natural(items, links, new Map());
      const depth = Math.max(...rank.values()) + 1;
      if (old) { /* the layers are given */ }
      else if (items.length > 8) rank = search(items, links, new Map(), { w: stage.w * (0.9 - squeezed * 0.15), h: stage.h * (0.7 + squeezed * 0.15) }, { gutter: 70 }).rank;
      else if (squeezed && depth > 2) rank = squeeze(items, links, new Map(), rank, depth - squeezed > 1 ? depth - squeezed : 2, stage.h * 0.6);
      else if (items.length > 6) rank = squeeze(items, links, new Map(), rank, Math.max(depth, Math.ceil(items.length / 5)), stage.h * 0.5);
      const last = Math.max(...rank.values());
      const ports = [], wires = [...links];
      for (const l of between) for (const [end, r] of [["from", last + 2], ["to", 0]]) {
        if (groupOf.get(l[end]) !== group) continue;
        const key = `${end} ${l[end]} ${l.kind}`, shared = ports.find((p) => p.key === key);
        if (shared) {
          shared.links.add(l);
          wires.push(end === "from" ? { from: l.from, to: shared.id, link: l } : { from: shared.id, to: l.to, link: l });
          continue;
        }
        const id = `${end} ${ports.length}`;
        ports.push({ id, key, links: new Set([l]), port: true, w: 0, h: ROW, cy: ROW / 2, gap: 6, order: outer ? outer(l, end) : null, link: l, end, right: end === "from" });
        rank.set(id, r - 1);
        wires.push(end === "from" ? { from: l.from, to: id, link: l } : { from: id, to: l.to, link: l });
      }
      for (const [id, r] of rank) rank.set(id, r + 1);
      const l = layered([...items, ...ports], wires, rank, { gutter: 70, tries: 5, order: old && old.order });
      return { group, l, ports, wires, items, rank };
    };
    const assemble = (inners, options) => {
      const items = inners.map((g) => g.bare ? { ...g.items[0], id: g.group, inner: g } : ({ id: g.group, w: Math.max(g.l.width, headWidth(g.group)) + LEFT + RIGHT, h: g.l.height + HEAD + FOOT, cy: HEAD, gap: APART, port: true, inner: g }));
      const port = (l, end) => {
        const g = inners.find((i) => i.group === groupOf.get(l[end]));
        if (g.bare) return null;
        const p = g.ports.find((i) => i.links.has(l) && i.end === end);
        return HEAD + g.l.boxes.get(p.id).y + ROW / 2;
      };
      const links = between.map((l) => ({ from: groupOf.get(l.from), to: groupOf.get(l.to), fy: port(l, "from"), ty: port(l, "to"), link: l }));
      const sides = new Map();
      if (!plan) return { items, links, best: search(items, links, sides, stage, options) };
      return { items, links, best: { rank: plan.rank, l: layered(items, links, plan.rank, { ...options, order: plan.order }) } };
    };
    const options = { gutter: 56, maxGutter: 150 };
    let chosen = null;
    if (plan) chosen = assemble(groups.map((g) => inner(g, 0)), options);
    else for (const squeezed of groups.filter((g) => !bare(g)).length > 1 ? [0, 1, 2] : [0]) {
      let inners = groups.map((g) => inner(g, squeezed));
      let outer = assemble(inners, options);
      for (let round = 0; round < 2; round++) {
        const l = outer.best.l;
        // Ports take the order of the places to which their links lead.
        const far = (link, end) => {
          const route = [...l.routes].find(([w]) => w.link === link)[1].knots;
          return end === "from" ? route[Math.min(route.length - 1, 2)][1] : route[Math.max(0, route.length - 3)][1];
        };
        inners = groups.map((g) => inner(g, squeezed, far));
        const again = assemble(inners, options);
        if (again.best.value > outer.best.value) outer = again;
      }
      if (!chosen || outer.best.value > chosen.best.value) chosen = outer;
    }
    const l = open(chosen.items, chosen.links, chosen.best, stage, options);
    const boxes = new Map(), clusters = [], routes = new Map(), offset = new Map();
    for (const item of chosen.items) {
      const box = l.boxes.get(item.id), g = item.inner;
      const dx = box.x + (g.bare ? 0 : LEFT), dy = box.y + (g.bare ? 0 : HEAD);
      offset.set(item.id, { g, dx, dy, right: box.x + box.w });
      if (!g.bare) clusters.push({ id: item.id, x: box.x, y: box.y, w: box.w, h: box.h });
      for (const n of g.items) { const b = g.l.boxes.get(n.id); boxes.set(n.id, { ...b, x: b.x + dx, y: b.y + dy }); }
      for (const [w, r] of g.l.routes) if (!between.includes(w.link)) routes.set(w.link, { back: r.back, knots: r.knots.map(([x, y]) => [x + dx, y + dy]) });
    }
    for (const [w, r] of l.routes) {
      const piece = (end) => {
        const o = offset.get(groupOf.get(w.link[end]));
        if (o.g.bare) return [];
        const part = [...o.g.l.routes].find(([x]) => x.link === w.link && between.includes(x.link))[1];
        return part.knots.map(([x, y]) => [x + o.dx, y + o.dy]);
      };
      routes.set(w.link, { back: r.back, knots: [...piece("from"), ...r.knots, ...piece("to")] });
    }
    const made = plan || { rank: chosen.best.rank, order: l.order, inner: new Map(chosen.items.map((i) => [i.id, { rank: i.inner.rank, order: i.inner.l.order }])) };
    return { boxes, routes, clusters, width: l.width, height: l.height, cross: l.cross, plan: made };
  };

  // Draws the field of a focus around its units when nothing else is inside it.
  const surround = (scene, placed) => {
    if (scene.level !== "units" || scene.focus === "program" || placed.clusters.length) return;
    const z = Atlas.fields[scene.focus.includes("/") ? "container" : "module"], parts = new Set(scene.nodes.filter((n) => n.role === "part").map((n) => n.id));
    const inner = [...placed.boxes].filter(([id]) => parts.has(id)).map(([, b]) => b), outer = [...placed.boxes].filter(([id]) => !parts.has(id)).map(([, b]) => b);
    if (!inner.length) return;
    const left = Math.min(...inner.map((b) => b.x)), top = Math.min(...inner.map((b) => b.y));
    const c = { id: scene.focus, x: left - z.left, y: top - z.head };
    c.w = Math.max(...inner.map((b) => b.x + b.w)) + z.right - c.x;
    c.h = Math.max(...inner.map((b) => b.y + b.h)) + z.foot - c.y;
    if (outer.some((b) => b.x < c.x + c.w - 14 && b.x + b.w > c.x + 14 && b.y < c.y + c.h && b.y + b.h > c.y)) return;
    const dx = Math.max(0, -c.x), dy = Math.max(0, -c.y);
    placed.width = Math.max(placed.width, c.x + c.w) + dx;
    placed.height = Math.max(placed.height, c.y + c.h) + dy;
    placed.boxes = new Map([...placed.boxes].map(([id, b]) => [id, { ...b, x: b.x + dx, y: b.y + dy }]));
    for (const r of placed.routes.values()) for (const k of r.knots) { k[0] += dx; k[1] += dy; }
    placed.clusters = [{ ...c, x: c.x + dx, y: c.y + dy }];
  };

  // `options` holds the stage, the function that measures the width of an
  // element, and optionally the plan of an earlier layout of the same scene,
  // which keeps every element in its layer and in its row.
  Atlas.layout = (scene, options = {}) => {
    // The layers of the modules follow their dependencies.
    const stage = { ...(options.stage || { w: 1040, h: 740 }), back: scene.level === "modules" ? 1.5 : 0.6 };
    const measure = options.measure || ((n, z) => ({ w: z.sigil * n.sigil.length * 0.5 + z.gap + z.label * n.label.length * 0.42 + (n.size === "containers" ? 40 : 0), top: z.top, bottom: n.offer != null ? 50 : z.bottom }));
    const origins = new Map();
    const sizes = new Map(scene.nodes.map((n) => {
      const z = Atlas.sizes[n.size], m = measure(n, z), k = n.scale || 1;
      const tapped = n.sigil === "$" && scene.links.some((l) => l.from === n.id && taps(l));
      const rise = n.size === "containers" ? 52 : z.base + 0.94 * z.sigil, top = tapped ? rise + 17 : m.top;
      const ox = 0.25 * z.sigil + (m.left || 0), room = Math.max(m.w, ox + 20 + 6.5 * (n.label.length + 3));
      if (tapped) origins.set(n.id, { x: ox * k, y: 17 * k, room: room * k, scale: k });
      return [n.id, { id: n.id, w: m.w * k, room: tapped ? room * k : 0, h: (top + m.bottom) * k, cy: top * k, tap: tapped ? 9 * k : 0, gap: Math.max(16, (z.pitch - z.top - z.bottom) * k) }];
    }));
    const result = { width: 0, height: 0, boxes: new Map(), links: [], clusters: [] };
    if (!scene.nodes.length) return result;
    const groups = new Set(scene.nodes.map((n) => n.group));
    let placed;
    if (scene.level === "units" && scene.focus === "program" && groups.size > 1 && scene.nodes.every((n) => n.group)) {
      placed = clustered(scene, sizes, stage, options.headWidth || ((g) => g.length * 11), options.plan);
    } else {
      const sides = new Map(scene.nodes.map((n) => [n.id, n.role === "caller" ? -1 : n.role === "callee" || (n.role === "platform" && scene.level === "context") ? 1 : 0]));
      const items = [...sizes.values()], links = scene.links.map((l) => l.against ? { from: l.to, to: l.from, link: l } : { from: l.from, to: l.to, link: l });
      const column = Math.max(...scene.nodes.map((n) => Atlas.sizes[n.size].column)), gaps = { gutter: column * (scene.level === "modules" ? 0.5 : 0.66), maxGutter: column * 1.7 };
      const plan = options.plan;
      const best = plan ? { rank: plan.rank, l: layered(items, links, plan.rank, { ...gaps, order: plan.order }) } : search(items, links, sides, stage, gaps);
      const l = open(items, links, best, stage, gaps);
      placed = { ...l, plan: { rank: best.rank, order: l.order }, clusters: [], routes: new Map([...l.routes].map(([w, r]) => [w.link, r])) };
    }
    surround(scene, placed);
    result.width = placed.width;
    result.height = placed.height;
    result.boxes = placed.boxes;
    result.datums = new Map([...sizes].map(([id, item]) => [id, item.cy]));
    result.clusters = placed.clusters;
    result.plan = placed.plan;
    for (const [link, r] of placed.routes) {
      const knots = r.knots;
      // The first vertical run of a backward link turns right, the last turns left.
      const vertical = knots.map((k, i) => i && Math.abs(k[0] - knots[i - 1][0]) < 0.05 && Math.abs(k[1] - knots[i - 1][1]) >= 0.05 ? i : 0).filter(Boolean);
      knots.turn = (i) => vertical.indexOf(i) === 0 ? 1 : -1;
      const last = knots[knots.length - 1], first = knots[0], length = (Atlas.ends[link.kind] || [0, 0])[1];
      const tip = link.against ? [first[0] + TIP, first[1]] : [...last];
      if (link.against) {
        first[0] += TIP + length;
        last[0] += TIP;
      } else last[0] -= length;
      const origin = taps(link) && origins.get(link.from), box = placed.boxes.get(link.from);
      if (origin) first[0] = Math.min(box.x + origin.room, knots[1][0]);
      let { d, segments } = curve(knots), start = null;
      if (origin) {
        const k = origin.scale, n = (v) => Math.round(v * 10) / 10;
        start = { x: box.x + origin.x, y: box.y + origin.y, run: first[1], scale: k };
        d = `M${n(start.x)} ${n(start.y)}V${n(first[1] + 6 * k)}a${6 * k} ${6 * k} 0 0 1 ${6 * k} ${-6 * k}H${n(first[0])}${d.replace(/^M\S+ [^A-Z]+/, "")}`;
      }
      result.links.push({ link, start, d, segments, back: r.back, tip, against: !!link.against, mid: segments.length ? at(segments[segments.length >> 1], 0.5) : knots[0] });
    }
    return result;
  };

  // Reports overlaps of boxes, links that pass through unrelated boxes, and crossings.
  Atlas.layout.check = (layout) => {
    const boxes = [...layout.boxes], overlaps = [], hits = [];
    boxes.forEach(([a, p], i) => boxes.slice(i + 1).forEach(([b, q]) => {
      if (p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h) overlaps.push([a, b]);
    }));
    const lines = layout.links.map((l) => {
      const points = [];
      for (const s of l.segments) for (let i = 0; i <= 16; i++) points.push(at(s, i / 16));
      return points;
    });
    layout.links.forEach((l, i) => {
      for (const [id, b] of boxes) {
        const own = id === l.link.from || id === l.link.to;
        const inset = own ? 1.5 : 0;
        if (lines[i].some(([x, y]) => x > b.x + inset && x < b.x + b.w - inset && y > b.y + inset && y < b.y + b.h - inset)) hits.push([l.link.from, l.link.to, id]);
      }
    });
    let cross = 0;
    const meets = (p, q, r, s) => {
      const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      return side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0;
    };
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      for (let a = 1; a < lines[i].length; a++) for (let b = 1; b < lines[j].length; b++) {
        if (meets(lines[i][a - 1], lines[i][a], lines[j][b - 1], lines[j][b])) cross++;
      }
    }
    return { overlaps, hits, cross };
  };
})();
