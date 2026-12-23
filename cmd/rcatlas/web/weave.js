// Derives the causal order of a program: the steps of each request, its commits, its events, and their consumers.
(() => {
  "use strict";
  const A = Atlas.analysis, list = (x) => x || [];
  // Returns the steps in causal order. `only` selects the entries. Every relation of the program that an entry reaches has one step.
  Atlas.weave = (ix, only) => {
    const steps = [], runs = [], sections = [], expanded = new Map(), drawn = new Set();
    const row = (id) => { const o = A.ownerOf(ix, id) || ix.unitOf(id); return o; };
    const entries = A.entries(ix).filter((e) => e.kind === "route" || e.kind === "main");
    const weight = (e) => (e.kind === "main" ? -1 : A.consequences(ix, e.id).length * 100 + ix.reach(e.id).length);
    entries.sort((a, b) => weight(b) - weight(a));
    const chosen = only ? entries.filter(only) : entries;
    let section = null, wave = 0;
    const step = (s) => { s.i = steps.length; s.section = section; s.wave = wave; steps.push(s); for (const e of s.edges) drawn.add(e.id); return s; };
    const open = (at, unit, s, cond) => { const r = { routine: at, unit, first: s.i, last: s.i, step: s, cond, section, wave }; runs.push(r); return r; };
    const event = (e) => (e.event || "").replace(/^~>/, "") || ix.labelOf(e.to);

    const readQuery = (id, unit) => {
      for (const e of A.out(ix, id)) {
        if (e.kind !== "read") { if (e.kind === "query") { if (!drawn.has(e.id)) { step({ kind: "query", from: unit, to: unit, edges: [e], label: ix.labelOf(e.to), target: e.to }); readQuery(e.to, unit); } } continue; }
        if (drawn.has(e.id)) continue;
        const f = ix.flow(e);
        if (!f) continue;
        if (f.kind === "changes") step({ kind: "changes", from: f.from, to: ix.unitOf(f.to), edges: [e], label: "", source: e.to, target: id });
        else { step({ kind: "read", from: unit, to: ix.unitOf(e.to), edges: [e], label: ix.labelOf(e.to), target: e.to }); readQuery(e.to, ix.unitOf(e.to)); }
      }
    };
    // The consumers and the queries that follow the changes of an entity after a commit. Each unit has one step for its queries.
    const follow = (entity, by, queue) => {
      const readers = new Map();
      if (ix.changesOf(entity)) for (const c of list(A.consumersOf(ix, ix.changesOf(entity), ""))) queue.push({ e: c, by, changes: true });
      for (const e of A.into(ix, entity)) if (e.kind === "read" && (ix.flow(e) || {}).kind === "changes") { const u = ix.unitOf(e.from); if (!readers.has(u)) readers.set(u, []); readers.get(u).push(e); }
      for (const edges of readers.values()) queue.push({ e: edges[0], edges, by });
    };
    // Runs one routine on the line of its unit and returns the events that take effect after its commit.
    const run = (id, unit, trail, queue, cond, via) => {
      // A step keeps the statement of the running routine from which it starts.
      const mark = (e) => { const s = steps[steps.length - 1]; if (s && !s.via) s.via = via || e; };
      const inside = A.inTransaction(ix, id), later = [];
      let last = null;
      for (const e of A.operations(ix, id)) {
        if (["consume", "rewind", "read"].includes(e.kind)) continue;
        const maybe = !!e.branch;
        if (e.kind === "call" && A.isLocal(ix, e.to)) {
          if (trail.includes(e.to)) continue;
          last = null;
          later.push(...run(e.to, unit, [...trail, e.to], queue, cond || maybe, via || e));
          continue;
        }
        if (e.kind === "publish" || e.kind === "cancel") {
          if (inside) later.push(e); else publish(e, unit, queue, via);
          last = null;
          continue;
        }
        const to = row(e.to);
        if (last && last.kind === (e.kind === "lookup" || e.kind === "create" ? "store" : e.kind) && last.target === e.to && last.op === e.kind) { last.edges.push(e); last.count++; drawn.add(e.id); continue; }
        if (e.kind === "lag") { last = step({ kind: "read", from: unit, to, edges: [e], label: "lag", target: e.to, op: "lag", count: 1, cond: maybe }); mark(e); continue; }
        if (e.kind === "query") {
          last = step({ kind: "query", from: unit, to, edges: [e], label: ix.labelOf(e.to), target: e.to, op: "query", count: 1, cond: maybe }); mark(e);
          const r = open(e.to, to, last); readQuery(e.to, to); r.last = steps.length - 1;
          continue;
        }
        if (e.kind === "create" || e.kind === "lookup") {
          last = step({ kind: "store", from: unit, to, edges: [e], label: e.kind === "create" ? "create" : "find", target: e.to, op: e.kind, count: 1, cond: maybe && !A.getsOrCreates(ix, e) }); mark(e);
          if (e.kind === "create") { last.commit = !inside; if (!inside) follow(to, last, queue); }
          continue;
        }
        const known = expanded.has(e.to);
        last = step({ kind: e.kind, from: unit, to, edges: [e], label: ix.labelOf(e.to), target: e.to, op: e.kind, count: 1, cond: maybe, known }); mark(e);
        if (e.kind === "message") { queue.push({ e, by: last }); continue; }
        const r = open(e.to, to, last, maybe);
        r.known = known;
        if (known || trail.includes(e.to) || !ix.routines.has(e.to)) continue;
        expanded.set(e.to, r);
        const mine = last;
        const events = run(e.to, to, [...trail, e.to], queue, false);
        r.last = steps.length - 1;
        const entity = (ix.routines.get(e.to) || {}).kind === "entity";
        if (entity && !inside && A.writes(ix, e.to)) {
          mine.commit = true;
          for (const v of events) publish(v, row(v.from), queue);
          follow(to, mine, queue);
        } else later.push(...events);
      }
      return later;
    };
    const publish = (e, unit, queue, via) => {
      if (drawn.has(e.id)) return;
      const s = step({ kind: "publish", from: unit, to: e.to, edges: [e], label: e.kind === "cancel" ? `cancel ${event(e)}` : event(e), target: e.to, op: e.kind, count: 1, cond: !!e.branch });
      s.via = via || e; s.recurs = e.recurs; s.delay = e.delay;
      if (e.kind === "publish") for (const c of A.consumersOf(ix, e.to, e.event)) queue.push({ e: c, by: s });
    };
    for (const entry of chosen) {
      const id = entry.routine, unit = ix.unitOf(id), queue = [], first = steps.length;
      section = { id, kind: entry.kind, first, label: entry.kind === "main" ? "main()" : ix.titleOf(id), wave: 0 };
      sections.push(section);
      wave = 0;
      const outside = entry.kind === "main" ? "~operator" : "~http";
      const s = step({ kind: "call", from: outside, to: unit, edges: [], label: entry.kind === "main" ? "" : ix.labelOf(id), target: id, op: "call", count: 1, entry: true, routine: id });
      const client = open("", outside, s), r = open(id, unit, s);
      if (!expanded.has(id)) { expanded.set(id, r); run(id, unit, [id], queue, false); }
      client.last = r.last = steps.length - 1;
      section.sync = steps.length - 1;
      section.waves = [];
      let batch = queue.splice(0);
      while (batch.length) {
        wave++;
        const start = steps.length;
        for (const { e, edges, by, changes } of batch) {
          if (edges) {
            const left = edges.filter((x) => !drawn.has(x.id));
            if (!left.length) continue;
            const to = ix.unitOf(e.from), ids = [...new Set(left.map((x) => x.from))], s = step({ kind: "changes", from: e.to, to, edges: left, label: ids.length > 2 ? `${ids.length} queries` : ids.map((id) => ix.labelOf(id).replace(/^%/, "")).join(", "), source: e.to, target: ids[0], op: "follow", count: 1, by }), r = open(ids[0], to, s);
            for (const id of ids) if (!expanded.has(id)) expanded.set(id, r);
            continue;
          }
          if (e.kind !== "message" && drawn.has(e.id)) continue;
          if (e.kind === "message" && expanded.has(e.to)) continue;
          const to = row(e.to);
          const s = e.kind === "message" ? by : step({ kind: changes ? "changes" : "consume", from: changes ? ix.units.get(e.from).entity : e.from, to, edges: [e], label: ix.labelOf(e.to), target: e.to, op: "consume", count: 1, by });
          const r = open(e.to, to, e.kind === "message" ? { ...s, i: steps.length } : s);
          r.message = e.kind === "message"; if (r.message) r.origin = by;
          if (expanded.has(e.to)) continue;
          expanded.set(e.to, r);
          run(e.to, to, [e.to], queue, false);
          r.last = Math.max(r.first, steps.length - 1);
        }
        if (steps.length > start) section.waves.push({ first: start, last: steps.length - 1 });
        batch = queue.splice(0);
      }
      section.last = steps.length - 1;
    }
    return { steps, runs, sections, entries, expanded };
  };
})();
