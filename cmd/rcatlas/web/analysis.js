// Derives the facts of the lenses from the program index with pure functions.
(function (root) {
  "use strict";
  const Atlas = (root.Atlas = root.Atlas || {});

  const UNALTERED = new Set(["Unavailable!", "Conflict!", "Unmodified!", "Cancelled!"]);
  const RUNTIME = new Set([...UNALTERED, "Unverified!", "Rejected!"]);
  const STATUS = {
    "Unavailable!": 503, "Cancelled!": 504, "Unmodified!": 504, "Unverified!": 500, "Rejected!": 500,
    "Conflict!": 409, "Duplicate!": 409, "Frozen!": 409, "NotFound!": 404, "Malformed!": 400,
  };
  const USES = new Set(["call", "create", "lookup", "query", "read", "publish", "cancel", "lag", "rewind"]);
  const list = (x) => x || [];
  const push = (map, key, value) => (map.has(key) ? map.get(key).push(value) : map.set(key, [value]));
  const bare = (error) => String(error).split("::").pop();
  const distinct = (xs) => [...new Set(xs)];
  const once = new WeakMap();

  // Memoizes one derivation for each index.
  const cached = (key, build) => (ix) => {
    let facts = once.get(ix);
    if (!facts) once.set(ix, (facts = {}));
    return key in facts ? facts[key] : (facts[key] = build(ix));
  };

  // ---- Basic facts ----

  const facts = cached("facts", (ix) => {
    const m = ix.model, out = new Map(), into = new Map(), consumers = new Map(), changes = new Map();
    // The end of a call follows the ends of its receiver and arguments, so this order is the order of evaluation.
    const order = (a, b) => a.span.file - b.span.file || a.span.end - b.span.end || a.id - b.id;
    for (const e of m.edges) {
      push(out, e.from, e);
      push(into, e.to, e);
      if (e.kind === "consume") push(consumers, e.from, e);
    }
    for (const edges of out.values()) edges.sort(order);
    const statements = new Map(), merged = new Map();
    for (const r of m.routines) for (const s of steps(r.steps)) for (const n of list(s.edges)) statements.set(n, s);
    // A get-or-create is one operation with a lookup edge and a create edge.
    for (const edges of out.values()) for (const [i, e] of edges.entries()) {
      const next = edges[i + 1];
      if (e.kind !== "lookup" || !next || next.kind !== "create" || next.to !== e.to || next.span.file !== e.span.file) continue;
      const before = ix.text({ file: e.span.file, start: Math.min(e.span.start, e.span.end), end: next.span.start });
      if (/(?:^|\s)else\s*$/.test(before) && !/\n\s*\n/.test(before)) merged.set(e.id, next);
    }
    for (const u of m.units) if (u.kind === "changes") changes.set(u.entity, u.id);
    return { out, into, consumers, changes, changed: new Set(changes.values()), statements, merged, paired: new Map([...merged].map(([id, e]) => [e.id, m.edges.find((x) => x.id === id)])), loops: loopSpans(m), handlers: handlerArms(m) };
  });

  const steps = function* (body) {
    for (const s of list(body)) {
      yield s;
      for (const arm of list(s.arms)) yield* steps(arm.steps);
    }
  };

  // The span of each loop step of a routine.
  const loopSpans = (m) => {
    const loops = new Map();
    for (const r of m.routines) for (const s of steps(r.steps)) if (/loop|for/i.test(s.kind)) push(loops, r.id, s.span);
    return loops;
  };

  // The handler arms of a routine with their labels and spans.
  const handlerArms = (m) => {
    const arms = new Map();
    for (const r of m.routines) for (const s of steps(r.steps)) for (const arm of list(s.arms)) {
      if (/!|^any\b/.test(arm.label)) push(arms, r.id, arm);
    }
    return arms;
  };

  const out = (ix, id) => facts(ix).out.get(id) || [];
  // The operations of a routine in the order of evaluation, where a get-or-create is its create edge.
  const operations = (ix, id) => out(ix, id).filter((e) => !facts(ix).merged.has(e.id));
  const getsOrCreates = (ix, e) => facts(ix).paired.has(e.id);
  // Reports whether an operation is inside a branch. The creation of a get-or-create depends on its lookup and not on a branch.
  const inBranch = (ix, e) => (facts(ix).paired.get(e.id) || e).branch;
  const lineOf = (ix, file, offset) => ((ix.model.files[file] || {}).text || "").slice(0, ix.offset(file, offset)).split("\n").length;
  // The line at which a concurrent call is waited for, or 0 when that is its own statement or the end of the routine.
  const waitLine = (ix, e) => {
    if (!e.waitedAt) return 0;
    const line = lineOf(ix, e.span.file, e.waitedAt);
    return line > e.span.line ? line : 0;
  };
  const into = (ix, id) => facts(ix).into.get(id) || [];
  const routine = (ix, id) => ix.routines.get(id);
  const unitOf = (ix, id) => (ix.routines.has(id) ? ix.routines.get(id).unit : ix.unitOf(id));
  const kindOfUnit = (ix, id) => (ix.units.get(unitOf(ix, id)) || {}).kind || "";
  // A change stream is a part of its entity, so every relation of it belongs to the entity.
  const ownerOf = (ix, id) => {
    const unit = ix.units.get(unitOf(ix, id));
    return unit && unit.kind === "changes" && unit.entity ? unit.entity : unit ? unit.id : "";
  };
  const isLocal = (ix, id) => {
    const r = routine(ix, id);
    return !!r && (r.kind === "function" || r.kind === "struct");
  };
  const inTransaction = (ix, id) => {
    const r = routine(ix, id);
    return !!r && (r.kind === "entity" || r.kind === "invariant");
  };
  const eventLabel = (event) => bare(event || "").split("~>").pop();
  const eventId = (stream, event) => `${stream}${eventLabel(event)}`;
  const has = (errors, error) => list(errors).some((x) => bare(x) === bare(error));
  const handled = (e, error) => e.handlesAny || has(e.handles, error);
  const statusOf = (ix, error) => {
    const e = ix.errors.get(error) || ix.model.errors.find((x) => bare(x.id) === bare(error));
    return (e && e.status) || STATUS[bare(error)] || (e && e.declared ? 422 : 500);
  };
  const isRuntime = (error) => RUNTIME.has(bare(error));

  // The consumers that one published event activates.
  const consumersOf = (ix, stream, event) => {
    const name = eventLabel(event);
    return (facts(ix).consumers.get(stream) || []).filter((e) => !e.event || !name || eventLabel(e.event) === name);
  };

  // Reports whether a routine can change stored state, publish, or send.
  const writers = cached("writers", (ix) => {
    const set = new Set();
    for (const r of ix.model.routines) {
      if (r.mutates || out(ix, r.id).some((e) => ["create", "publish", "cancel", "rewind", "message"].includes(e.kind))) set.add(r.id);
    }
    for (let grew = true; grew;) {
      grew = false;
      for (const r of ix.model.routines) {
        if (!set.has(r.id) && out(ix, r.id).some((e) => e.kind === "call" && set.has(e.to))) {
          set.add(r.id);
          grew = true;
        }
      }
    }
    return set;
  });
  const writes = (ix, id) => writers(ix).has(id);
  const alters = (ix, e) => ["create", "publish", "cancel", "rewind", "message"].includes(e.kind) || (e.kind === "call" && writes(ix, e.to));

  // The places at which work starts without a call from inside the program.
  const entries = cached("entries", (ix) => {
    const m = ix.model, result = [], messaged = new Map();
    for (const route of m.routes) {
      if (ix.routines.has(route.routine)) result.push({ kind: "route", id: route.routine, routine: route.routine, route });
    }
    result.sort((a, b) => Number(b.route.external) - Number(a.route.external));
    if (m.program.entry && ix.routines.has(m.program.entry)) result.push({ kind: "main", id: m.program.entry, routine: m.program.entry });
    for (const r of m.routines) if (r.kind === "consumer") result.push({ kind: "consumer", id: r.id, routine: r.id });
    for (const e of m.edges) if (e.kind === "message" && ix.routines.has(e.to)) push(messaged, e.to, e);
    for (const [id, edges] of messaged) result.push({ kind: "message", id, routine: id, edges });
    const seen = new Set();
    return result.filter((x) => {
      const key = `${x.kind} ${x.id}`;
      return !seen.has(key) && seen.add(key);
    });
  });

  // The routines that execute while the caller of a routine waits for it.
  const waitsFor = (ix, id) => {
    const seen = new Set([id]), queue = [id];
    while (queue.length) {
      for (const e of out(ix, queue.pop())) {
        if (e.kind === "message" || e.kind === "publish" || !USES.has(e.kind) || seen.has(e.to)) continue;
        seen.add(e.to);
        if (ix.routines.has(e.to)) queue.push(e.to);
      }
    }
    return seen;
  };

  // The entries that wait for each unit.
  const waiting = cached("waiting", (ix) => {
    const result = new Map();
    for (const entry of entries(ix)) {
      const units = new Set([...waitsFor(ix, entry.routine)].map((id) => unitOf(ix, id)).filter(Boolean));
      for (const unit of units) push(result, unit, entry);
    }
    return result;
  });

  // ---- Structure ----

  const partOf = (ix, level, id) => (level === "modules" ? ix.moduleOf(id) : ownerOf(ix, id));

  // The dependencies between modules or units, where a consumer depends on its stream.
  const dependencies = (ix, level) => {
    const cells = new Map();
    const add = (from, to, kind, edge) => {
      if (!from || !to || from === to) return;
      const key = `${from} ${to}`;
      const cell = cells.get(key) || { from, to, count: 0, kinds: {}, edges: [] };
      cells.set(key, cell);
      if (edge != null) {
        if (cell.edges.includes(edge)) return;
        cell.edges.push(edge);
        cell.count++;
      }
      cell.kinds[kind] = (cell.kinds[kind] || 0) + 1;
    };
    for (const r of ix.model.routines) {
      if (isLocal(ix, r.id)) continue;
      for (const e of ix.reach(r.id)) {
        if (level === "modules") add(ix.moduleOf(e.from), ix.moduleOf(e.to), e.kind, e.id);
        else if (!isLocal(ix, e.to)) add(r.unit, ownerOf(ix, e.to), e.kind, e.id);
      }
    }
    if (level === "units") for (const c of cells.values()) if (c.kinds.read && ix.units.get(c.from).kind === "queries" && ix.units.get(c.to)?.kind === "entity") {
      c.kinds.changes = c.kinds.read;
      delete c.kinds.read;
    }
    for (const e of ix.model.edges) if (e.kind === "consume") add(partOf(ix, level, e.to), partOf(ix, level, e.from), facts(ix).changed.has(e.from) ? "changes" : "consume", e.id);
    if (level === "modules") {
      for (const m of ix.model.modules) for (const to of list(m.dependsOn)) if (!cells.has(`${m.id} ${to}`)) add(m.id, to, "type", null);
    }
    return [...cells.values()];
  };

  // The strongly connected components of a graph, each one after the components that it depends on.
  const components = (ids, targets) => {
    const index = new Map(), low = new Map(), stack = [], on = new Set(), result = [];
    const visit = (id) => {
      index.set(id, index.size);
      low.set(id, index.get(id));
      stack.push(id);
      on.add(id);
      for (const to of targets(id)) {
        if (!index.has(to)) {
          visit(to);
          low.set(id, Math.min(low.get(id), low.get(to)));
        } else if (on.has(to)) low.set(id, Math.min(low.get(id), index.get(to)));
      }
      if (low.get(id) !== index.get(id)) return;
      const component = [];
      for (let top; top !== id;) {
        top = stack.pop();
        on.delete(top);
        component.push(top);
      }
      result.push(component.reverse());
    };
    for (const id of ids) if (!index.has(id)) visit(id);
    return result;
  };

  // The dependency matrix in partitioned order.
  const matrix = (ix, level) => {
    const cells = dependencies(ix, level), at = new Map(cells.map((c) => [`${c.from} ${c.to}`, c]));
    const ids = level === "modules" ? ix.model.modules.map((m) => m.id) : ix.model.units.filter((u) => u.kind !== "functions" && u.kind !== "changes").map((u) => u.id);
    const uses = new Map(ids.map((id) => [id, []])), usedBy = new Map(ids.map((id) => [id, []]));
    for (const c of cells) {
      if (!uses.has(c.from) || !uses.has(c.to)) continue;
      uses.get(c.from).push(c.to);
      usedBy.get(c.to).push(c.from);
    }
    const groups = components(ids, (id) => uses.get(id));
    const cycles = groups.filter((g) => g.length > 1);
    return { level, order: groups.flat(), cycles, cells, cell: (from, to) => at.get(`${from} ${to}`), uses, usedBy };
  };
  const matrices = { modules: cached("matrixModules", (ix) => matrix(ix, "modules")), units: cached("matrixUnits", (ix) => matrix(ix, "units")) };

  // The non-local routines whose execution contains an edge of a routine.
  const users = (ix, e) => {
    const result = new Set(), seen = new Set(), queue = [e.from];
    while (queue.length) {
      const id = queue.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      if (!isLocal(ix, id)) result.add(id);
      else for (const c of into(ix, id)) queue.push(c.from);
    }
    return [...result];
  };

  // ---- Ownership and access ----

  // The declarations by identifier with their uses, and the declarations of each module.
  const declarations = cached("declarations", (ix) => {
    const all = new Map(), byModule = new Map(), byOwner = new Map(), byUser = new Map();
    for (const d of list(ix.model.declarations)) {
      const entry = { ...d, uses: [], inside: [], outside: [] };
      all.set(d.id, entry);
      push(byModule, d.module, entry);
      if (d.owner) push(byOwner, d.owner, entry);
    }
    for (const r of list(ix.model.references)) {
      const d = all.get(r.to);
      if (!d) continue;
      d.uses.push(r);
      if (r.module === d.module) d.inside.push(r);
      else {
        d.outside.push(r);
        push(byUser, r.module, r);
      }
    }
    return { all, of: (module) => byModule.get(module) || [], members: (owner) => byOwner.get(owner) || [], foreign: (module) => byUser.get(module) || [] };
  });

  // The modules that a module uses, directly and through others.
  const beneath = cached("beneath", (ix) => {
    const direct = new Map(ix.model.modules.map((m) => [m.id, list(m.dependsOn)])), all = new Map();
    const visit = (id) => {
      if (all.has(id)) return all.get(id);
      const found = new Set();
      all.set(id, found);
      for (const to of list(direct.get(id))) {
        found.add(to);
        for (const x of visit(to)) found.add(x);
      }
      return found;
    };
    for (const m of ix.model.modules) visit(m.id);
    return all;
  });

  // The modules in dependency order, where a module stands one layer above the highest module that it uses.
  const layers = cached("layers", (ix) => {
    const known = new Map(), uses = new Map(ix.model.modules.map((m) => [m.id, list(m.dependsOn)])), usedBy = new Map(ix.model.modules.map((m) => [m.id, []]));
    const layer = (id) => {
      if (!known.has(id)) {
        known.set(id, 1);
        known.set(id, 1 + Math.max(0, ...list(uses.get(id)).map(layer)));
      }
      return known.get(id);
    };
    const rows = [];
    for (const m of ix.model.modules) (rows[layer(m.id) - 1] ||= []).push(m.id);
    for (const m of ix.model.modules) for (const to of list(m.dependsOn)) usedBy.get(to)?.push(m.id);
    return { rows, order: rows.flat(), layer: (id) => known.get(id), uses: (id) => list(uses.get(id)), usedBy: (id) => list(usedBy.get(id)) };
  });

  // The kind of a declaration in the terms of a contract.
  const facet = (d) => {
    const kind = String(d.kind).toLowerCase();
    if (/consumer/.test(kind)) return "consumer";
    if (/identity/.test(kind)) return "identity";
    if (/event/.test(kind)) return "event";
    if (/stream|changes/.test(kind)) return "stream";
    if (/field|column/.test(kind)) return "field";
    if (/view/.test(kind)) return "view";
    if (/quer/.test(kind)) return "query";
    if (/error/.test(kind)) return "error";
    if (/service/.test(kind)) return d.owner ? "method" : "service";
    if (/entity/.test(kind)) return d.owner ? "method" : "entity";
    if (/method/.test(kind)) return "method";
    if (/function|main/.test(kind)) return "function";
    if (/const/.test(kind)) return "constant";
    return "type";
  };

  // The declarations that a module uses in another module.
  const reasons = (ix, from, to) => {
    const found = new Map();
    for (const r of declarations(ix).foreign(from)) {
      const d = declarations(ix).all.get(r.to);
      if (d.module !== to) continue;
      if (!found.has(d.id)) found.set(d.id, { declaration: d, facet: facet(d), references: [] });
      found.get(d.id).references.push(r);
    }
    // A use of a member replaces the use of its owner that comes with it.
    const owners = new Set([...found.values()].map((x) => x.declaration.owner).filter(Boolean));
    return [...found.values()].filter((x) => !owners.has(x.declaration.id));
  };

  // The private parts of a module that stand behind one of its published declarations.
  const behind = (ix, d) => {
    const found = new Map(), own = (id) => ix.moduleOf(id) === d.module;
    const kind = facet(d);
    if (kind === "method" && ix.routines.has(d.id)) {
      for (const at of waitsFor(ix, d.id)) {
        if (!own(at)) continue;
        for (const e of ix.routines.has(at) && !inTransaction(ix, at) ? operations(ix, at) : []) {
          if (kindOfUnit(ix, e.to) === "entity" && own(e.to)) {
            const unit = unitOf(ix, e.to), way = isCommit(ix, e) ? "change" : "read";
            if (found.get(unit) !== "change") found.set(unit, way);
          } else if (e.kind === "query" && own(e.to)) found.set(e.to, "query");
          else if (e.kind === "read" && !isLocal(ix, e.to)) for (const x of sources(ix, e.to)) if (own(x) && !found.has(x)) found.set(x, "read");
        }
      }
    } else if (kind === "event") {
      for (const e of into(ix, d.owner)) if (e.kind === "publish" && eventLabel(e.event) === d.label) found.set(e.from, "publish");
    } else if (kind === "identity") found.set(d.owner, "identity");
    else if (kind === "view") {
      for (const r of ix.model.routines) if (r.kind === "query" && own(r.id) && list(r.results).some((x) => bare(x).startsWith(d.label))) found.set(r.id, "query");
    } else if (kind === "error") {
      for (const r of ix.model.routines) if (own(r.id) && has(r.raises, d.label) && raisedAt(ix, r.id, d.label)) found.set(r.id, "raise");
    }
    return [...found].map(([id, way]) => ({ id, way }));
  };

  // Selects the declarations that a module publishes. A service and a stream publish their members, and a type includes its methods.
  const offered = (ix) => (d) => {
    const kind = facet(d), owner = d.owner && declarations(ix).all.get(d.owner);
    return d.reach === "any" && !["field", "service", "stream"].includes(kind) && !(owner && facet(owner) === "type");
  };

  // A module as an interface: what stays inside, what it publishes with its users, and what it uses of others.
  const boundary = (ix, module) => {
    const known = declarations(ix), all = known.of(module), routes = new Map(ix.model.routes.map((r) => [r.routine, r]));
    // The uses of the methods of a type count as uses of the type.
    const item = (d) => {
      const users = new Map(), parts = facet(d) === "type" ? known.members(d.id) : [];
      for (const r of [d, ...parts].flatMap((x) => x.outside)) if (r.role !== "route") push(users, r.module, r);
      return { declaration: d, id: d.id, facet: facet(d), parts, users, route: routes.get(d.id) || null };
    };
    const published = all.filter(offered(ix)).map(item);
    const inside = all.filter((d) => d.reach !== "any" && facet(d) !== "field" && !(d.owner && facet(known.all.get(d.owner) || {}) === "entity")).map(item);
    const relies = layers(ix).uses(module).map((to) => ({ module: to, items: reasons(ix, module, to), of: known.of(to).filter(offered(ix)).length }));
    return { module, published, inside, relies };
  };

  // Whether a module can use a declaration: "used", "open", "closed" by the reach of its kind, or "cycle".
  const access = (ix, d, module) => {
    if (module === d.module) return { state: d.inside.length ? "used" : d.reach === "runtime" ? "closed" : "open", own: true, count: d.inside.length };
    const count = d.outside.filter((r) => r.module === module).length;
    if (count) return { state: "used", count };
    if (d.reach !== "any") return { state: "closed", count: 0 };
    return { state: beneath(ix).get(d.module)?.has(module) ? "cycle" : "open", count: 0 };
  };

  // The stored state that a client outside the program can read or change through each route.
  const exposure = cached("exposure", (ix) => {
    const rows = ix.model.routes.filter((r) => ix.routines.has(r.routine)).map((route) => {
      const state = new Map(), seen = new Set();
      const note = (entity, way, path, later) => {
        if (!state.has(entity)) state.set(entity, {});
        const known = state.get(entity), key = later ? `later ${way}` : way;
        if (!known[key]) known[key] = path;
      };
      const visit = (id, path, later, admits = () => true, event = "") => {
        const key = `${id} ${later} ${event}`;
        if (seen.has(key)) return;
        seen.add(key);
        for (const e of operations(ix, id)) {
          if (!admits(e)) continue;
          const next = [...path, e.id], unit = unitOf(ix, e.to);
          if (kindOfUnit(ix, e.to) === "entity") note(unit, e.kind === "create" || (e.kind === "call" && routine(ix, e.to)?.mutates) ? "change" : "read", next, later);
          if (e.kind === "query" || e.kind === "read") for (const x of sources(ix, e.to)) note(x, "read", next, later);
          const stream = isCommit(ix, e) && facts(ix).changes.get(unit);
          if (stream) for (const c of consumersOf(ix, stream, "")) visit(c.to, [...next, c.id], true);
          if (e.kind === "publish") for (const c of consumersOf(ix, e.to, e.event)) visit(c.to, [...next, c.id], true, activated(ix, c.to, e.to, e.event), eventLabel(e.event));
          if (ix.routines.has(e.to) && e.kind !== "query") visit(e.to, next, later || e.kind === "message");
        }
      };
      visit(route.routine, [], false);
      return { route, state };
    });
    const stored = ix.model.units.filter((u) => u.kind === "entity").map((u) => u.id), entities = stored.filter((id) => rows.some((r) => r.state.has(id)));
    return { rows, entities, unreached: stored.filter((id) => !entities.includes(id)), explicit: rows.some((r) => r.route.explicit) };
  });

  // The groups of routines and events that can cause each other again.
  const loopsOfEvents = cached("loopsOfEvents", (ix) => {
    const next = new Map(), add = (from, to) => push(next, from, to);
    for (const e of ix.model.edges) {
      if (e.kind === "publish") add(e.from, eventId(e.to, e.event));
      else if (e.kind === "consume") {
        if (facts(ix).changed.has(e.from)) add(e.from, e.to);
        else if (e.event) add(eventId(e.from, e.event), e.to);
        else for (const v of list(ix.units.get(e.from)?.events)) add(eventId(e.from, v.label), e.to);
      } else if (e.kind === "call" || e.kind === "message") add(e.from, e.to);
      const stream = isCommit(ix, e) && facts(ix).changes.get(unitOf(ix, e.to));
      if (stream) add(e.from, stream);
    }
    const ids = distinct([...next].flatMap(([from, to]) => [from, ...to]));
    return components(ids, (id) => next.get(id) || []).filter((g) => g.length > 1 && g.some((id) => ix.kindOf(id) === "event" || facts(ix).changed.has(id)));
  });

  // ---- Commits and their consequences ----

  // The events and creations of one transaction that starts with a call of an entity method.
  const transaction = (ix, id) => {
    const seen = new Set(), events = [], calls = [];
    const visit = (at, conditional) => {
      if (seen.has(at)) return;
      seen.add(at);
      for (const e of out(ix, at)) {
        const under = conditional || e.branch;
        if (e.kind === "publish" || e.kind === "cancel") events.push({ edge: e, stream: e.to, event: e.event, conditional: under, cancel: e.kind === "cancel" });
        else if (e.kind === "create" || e.kind === "lookup") calls.push(e);
        else if (e.kind === "call" && ix.routines.has(e.to)) {
          if (!isLocal(ix, e.to)) calls.push(e);
          visit(e.to, under);
        }
      }
    };
    visit(id, false);
    return { events, calls };
  };

  // Reports whether an instance method changes instances other than its own.
  const spansInstances = (ix, id) => {
    const r = routine(ix, id);
    if (!r || r.kind !== "entity") return false;
    const label = `$${bare(unitOf(ix, id)).replace("$", "")}`;
    const participant = (p) => {
      const type = bare(p.type).replace(/[\[\]?]/g, "");
      return type === label;
    };
    return r.mutates && (list(r.params).some(participant) || transaction(ix, id).calls.some((e) => e.kind === "lookup" || (e.kind === "create" && out(ix, id).some((x) => x.kind === "call"))));
  };

  const isCommit = (ix, e) => {
    if (inTransaction(ix, e.from)) return false;
    if (["create", "publish", "cancel", "rewind"].includes(e.kind)) return true;
    return e.kind === "call" && routine(ix, e.to)?.kind === "entity" && writes(ix, e.to);
  };

  // Selects the edges of a consumer that one event can reach. A consumer of every event selects with the arms of a match.
  const activated = (ix, id, stream, event) => {
    const mine = eventLabel(event), labels = new Set(list(ix.units.get(stream)?.events).map((v) => v.label)), closed = [];
    if (!mine || labels.size < 2 || (facts(ix).consumers.get(stream) || []).some((e) => e.to === id && e.event)) return () => true;
    for (const s of steps(routine(ix, id).steps)) {
      const arms = list(s.arms).map((arm) => ({ arm, label: (/^(?:[\w:]*~>)?(\w+)(?:\s+\w+)?$/.exec(arm.label.trim()) || [])[1] }));
      if (s.kind !== "match" || !arms.some((a) => labels.has(a.label))) continue;
      const own = arms.some((a) => a.label === mine);
      for (const a of arms) if (labels.has(a.label) ? a.label !== mine : own) closed.push(a.arm.span);
    }
    return (e) => !closed.some((x) => x.file === e.span.file && x.start <= e.span.start && e.span.end <= x.end);
  };

  // The handler arm that holds an edge.
  const inHandler = (ix, e) => {
    const arm = (facts(ix).handlers.get(e.from) || []).find((a) => a.span.file === e.span.file && a.span.start <= e.span.start && e.span.end <= a.span.end);
    return arm ? arm.label : "";
  };

  // The commits of an operation in source order with the reactions to their events.
  const chain = (ix, id) => {
    const shown = new Set();
    const react = (event, trail) => consumersOf(ix, event.stream, event.event).map((c) => {
      const key = c.event ? c.to : `${c.to} ${eventLabel(event.event)}`, repeated = shown.has(key) || trail.includes(c.to);
      shown.add(key);
      return { consumer: c.to, repeated, items: repeated ? [] : visit(c.to, [...trail, c.to], false, [], false, activated(ix, c.to, event.stream, event.event)) };
    });
    const changed = (entity, trail) => {
      const stream = facts(ix).changes.get(entity);
      return stream ? [{ stream, event: "", implicit: true, conditional: false, reactions: react({ stream, event: "" }, trail) }] : [];
    };
    const visit = (at, trail, conditional, via, loop, admits = () => true) => {
      const items = [];
      for (const e of operations(ix, at)) {
        if (!admits(e)) continue;
        const under = conditional || inBranch(ix, e), repeats = loop || e.loop;
        const item = { edge: e, conditional: under, loop: repeats, via, absent: getsOrCreates(ix, e), handler: inHandler(ix, e) };
        if (isCommit(ix, e)) {
          const target = unitOf(ix, e.to);
          let events = [];
          if (e.kind === "call") events = transaction(ix, e.to).events.map((v) => ({ ...v, reactions: v.cancel ? [] : react(v, trail) }));
          else if (e.kind === "publish") events = [{ edge: e, stream: e.to, event: e.event, conditional: false, reactions: react({ stream: e.to, event: e.event }, trail) }];
          if (e.kind === "create" || (e.kind === "call" && routine(ix, e.to).mutates)) events.push(...changed(target, trail));
          items.push({ ...item, type: e.kind === "call" ? "commit" : e.kind, target: e.kind === "call" ? e.to : target, unit: target, several: e.kind === "call" && spansInstances(ix, e.to), events });
        } else if (e.kind === "message") {
          const repeated = shown.has(e.to) || trail.includes(e.to);
          shown.add(e.to);
          items.push({ ...item, type: "message", target: e.to, unit: unitOf(ix, e.to), items: repeated ? [] : visit(e.to, [...trail, e.to], false, [], false), repeated });
        } else if (e.kind === "call" && ix.routines.has(e.to) && !inTransaction(ix, e.to) && !via.includes(e.to) && e.to !== at) {
          items.push(...visit(e.to, trail, under, isLocal(ix, e.to) ? via : [...via, e.to], repeats));
        }
      }
      return items;
    };
    return { routine: id, items: visit(id, [id], false, [], false) };
  };

  // The consumers and message destinations that an operation activates, directly or through others.
  const consequences = (ix, id) => {
    const seen = new Set();
    const visit = (items) => {
      for (const item of items) {
        for (const v of list(item.events)) for (const r of v.reactions) {
          seen.add(r.consumer);
          visit(r.items);
        }
        if (item.type === "message") {
          seen.add(item.target);
          visit(item.items);
        }
      }
    };
    visit(chain(ix, id).items);
    return [...seen];
  };

  // ---- Containers ----

  const profileOf = (ix, profile) => list(ix.model.profiles).find((p) => p.id === (profile?.id || profile)) || list(ix.model.profiles)[0] || { id: "", label: "", available: true, containers: [] };
  const STORES = new Set(["store", "log"]);
  const containerOf = (ix, id) => {
    for (const profile of list(ix.model.profiles)) for (const container of list(profile.containers)) if (container.id === id) return { profile, container };
    return null;
  };

  // The process of each unit, where local functions run in the process of their caller and stored units have none.
  const processes = (ix, profile) => {
    const home = new Map();
    for (const c of list(profileOf(ix, profile).containers)) if (!STORES.has(c.kind)) for (const u of list(c.units)) home.set(u, c.id);
    return (unit) => home.get(unit) || "";
  };
  const gatewayOf = (ix, profile) => list(profileOf(ix, profile).containers).find((c) => c.kind === "gateway") || null;

  // Reports whether a call from one unit to another leaves a process under an assignment of units to processes.
  const crosses = (home, from, to) => {
    const a = home(from), b = home(to);
    return !!a && !!b && a !== b;
  };

  // The work that follows an entry through its events and messages. Each activation starts after the operation that causes
  // it, and an activation that was already followed is not followed again.
  const journey = (ix, id, home) => {
    const groups = [], seen = new Set([`${id} `]), queue = [{ routine: id, start: 0, cause: null, admits: undefined }];
    while (queue.length) {
      queue.sort((a, b) => a.start - b.start);
      const g = queue.shift(), t = trace(ix, g.routine, home, g.admits);
      const end = g.start + Math.max(1, t.length);
      groups.push({ routine: g.routine, start: g.start, end, cause: g.cause, rows: t.rows.map((r) => ({ ...r, start: r.start + g.start, end: r.end + g.start })) });
      for (const a of t.after) {
        const key = `${a.routine} ${a.kind === "message" || a.implicit ? a.kind : eventLabel(a.event)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push({ routine: a.routine, start: g.start + Math.min(...a.rows.map((r) => r.end)), cause: { ...a, conditional: a.rows.every((r) => r.branch) }, admits: a.kind === "message" || a.implicit ? undefined : activated(ix, a.routine, a.stream, a.event) });
      }
    }
    return { groups, waited: groups[0].end, length: Math.max(...groups.map((g) => g.end)) };
  };

  // The publications to declared streams and the deliveries from them that use the network. A profile without an event log
  // keeps the events in the process and its database file.
  const eventsCrossing = (ix, profile) => {
    if (!list(profileOf(ix, profile)?.containers).some((c) => c.kind === "log")) return 0;
    return ix.model.edges.filter((e) => (e.kind === "publish" && !facts(ix).changed.has(e.to)) || (e.kind === "consume" && !facts(ix).changed.has(e.from))).length;
  };

  // The calls of an entry that cross processes, and the containers that it needs before it returns.
  const crossings = (ix, entry, home, profile) => {
    const t = trace(ix, entry.routine, home), rows = t.rows.filter((r) => r.crosses);
    const units = distinct([...waitsFor(ix, entry.routine)].map((id) => unitOf(ix, id)).filter(Boolean));
    const needed = new Set(units.map(home).filter(Boolean));
    const door = profile && entry.kind === "route" ? gatewayOf(ix, profile) : null;
    if (door) needed.add(door.id);
    if (profile) for (const c of list(profileOf(ix, profile).containers)) {
      if (c.kind === "store" && units.some((u) => ix.units.get(u)?.kind === "entity")) needed.add(c.id);
      if (c.kind === "log" && t.rows.some((r) => ["publish", "cancel", "lag", "rewind"].includes(r.kind))) needed.add(c.id);
    }
    return { rows, count: rows.length + (door ? 1 : 0), repeated: rows.some((r) => r.loop), needed: [...needed] };
  };

  // ---- Request trace ----

  // The operations of a routine on an axis of order, where one slot is one remote operation.
  // A function from units to processes marks the calls that leave a process.
  const trace = (ix, id, home, admits = () => true) => {
    const rows = [], after = [];
    const run = (at, start, depth, trail, context) => {
      let now = start, pending = [];
      const settle = (offset) => {
        for (const p of pending) if (p.until <= offset) now = Math.max(now, p.end);
        pending = pending.filter((p) => p.until > offset);
      };
      const waits = list(routine(ix, at)?.effects).filter((f) => f.kind === "sleep").map((f) => ({ sleep: f, span: f.span }));
      const sites = [...operations(ix, at), ...waits].sort((a, b) => a.span.end - b.span.end);
      for (const e of sites) {
        if (!depth && at === id && !e.sleep && !admits(e)) continue;
        const loop = context.loop || (e.sleep ? inLoop(ix, at, e.span) : e.loop), branch = context.branch || (e.sleep ? false : inBranch(ix, e));
        if (e.sleep) {
          settle(Infinity);
          rows.push({ kind: "wait", label: e.sleep.label, from: at, span: e.span, depth, start: now, end: ++now, loop, branch, events: [] });
          continue;
        }
        const callee = routine(ix, e.to);
        if (e.kind === "call" && isLocal(ix, e.to)) {
          if (trail.includes(e.to)) continue;
          settle(e.span.start);
          now = run(e.to, now, depth, [...trail, e.to], { ...context, loop, branch });
          continue;
        }
        if (inTransaction(ix, at) || e.kind === "consume" || e.kind === "read") continue;
        settle(e.concurrent ? e.span.start : Infinity);
        const row = {
          kind: e.kind, edge: e, target: e.to, from: at, span: e.span, depth, loop, branch, concurrent: e.concurrent, commit: isCommit(ix, e),
          absent: getsOrCreates(ix, e), start: now, end: now + 1, events: [], crosses: !!home && crosses(home, context.unit, unitOf(ix, e.to)),
        };
        rows.push(row);
        if (e.kind === "message") after.push({ kind: "message", edge: e, routine: e.to, row });
        else if (e.kind === "publish") row.events.push({ edge: e, stream: e.to, event: e.event, conditional: false });
        else if (callee?.kind === "entity") {
          row.events.push(...transaction(ix, e.to).events);
          row.reads = !writes(ix, e.to);
        } else if (callee?.kind === "service") {
          if (trail.includes(e.to)) row.recursive = true;
          else row.end = Math.max(now + 1, run(e.to, now, depth + 1, [...trail, e.to], { loop, branch, unit: callee.unit }));
        }
        if (row.commit && (e.kind === "create" || callee?.mutates)) {
          const stream = facts(ix).changes.get(unitOf(ix, e.to));
          if (stream) row.events.push({ stream, event: "", implicit: true, conditional: false });
        }
        for (const v of row.events) {
          if (v.cancel) continue;
          for (const c of consumersOf(ix, v.stream, v.event)) after.push({ kind: "event", stream: v.stream, event: v.event, implicit: v.implicit, edge: v.edge, routine: c.to, delay: v.edge?.delay || "", recurs: !!v.edge?.recurs, row });
        }
        // A concurrent call without a place of waiting overlaps an earlier call and is waited for at once.
        if (e.concurrent && e.waitedAt) {
          const own = facts(ix).statements.get(e.id);
          pending.push({ end: row.end, until: e.waitedAt > e.span.start ? e.waitedAt : own ? own.span.end : e.span.end });
        } else now = row.end;
      }
      settle(Infinity);
      return now;
    };
    const length = run(id, 0, 0, [id], { loop: false, branch: false, unit: unitOf(ix, id) });
    const seen = new Map();
    for (const a of after) {
      const key = `${a.kind} ${a.stream || ""} ${a.event || ""} ${a.routine}`;
      if (!seen.has(key)) seen.set(key, { ...a, rows: [a.row] });
      else if (!seen.get(key).rows.includes(a.row)) seen.get(key).rows.push(a.row);
    }
    return { routine: id, rows, length, after: [...seen.values()], commits: rows.filter((r) => r.commit), crossings: rows.filter((r) => r.crosses) };
  };

  const inLoop = (ix, id, span) => (facts(ix).loops.get(id) || []).some((l) => l.start <= span.start && span.end <= l.end);

  // ---- Errors ----

  // The errors that an edge passes to its routine.
  const passes = (e, error) => has(e.raises, error) && !handled(e, error);

  // What the methods of an entity type can do to its instances, and what one method can do to a unique key.
  const powers = cached("powers", (ix) => {
    const result = new Map();
    for (const u of ix.model.units) {
      if (u.kind !== "entity") continue;
      const text = ix.routinesOf(u.id).map((r) => ix.text(r.span)).join("\n"), unique = list(u.fields).filter((f) => f.unique).map((f) => f.label);
      const rekeys = (id) => transaction(ix, id).calls.some((e) => e.kind === "create") || unique.some((f) => new RegExp(`\\.${f}\\s*[-+*/%]?=(?!=)`).test(ix.text(routine(ix, id).span)));
      result.set(u.id, { freezes: /\.freeze\(\)/.test(text), archives: /\.archive\(\)/.test(text), rekeys });
    }
    return result;
  });

  // Reports whether code of the program can cause a catalog error of an entity call. The raise set of a call lists the error in any case.
  const caused = (ix, e, error) => {
    const power = e.kind === "call" && routine(ix, e.to)?.kind === "entity" && !inTransaction(ix, e.from) ? powers(ix).get(unitOf(ix, e.to)) : null;
    if (!power) return true;
    switch (bare(error)) {
      case "Frozen!": return power.freezes;
      case "NotFound!": return power.archives || out(ix, e.to).some((x) => passes(x, error));
      case "Duplicate!": return power.rekeys(e.to);
      default: return true;
    }
  };

  // The paths by which an error reaches the caller of a routine, each one a list of edges from the routine inward.
  const errorPaths = (ix, id, error, limit = 12) => {
    const paths = [];
    const visit = (at, path, trail) => {
      if (paths.length >= limit) return;
      let inner = 0;
      for (const e of out(ix, at)) {
        if (e.kind === "consume" || e.kind === "message" || !passes(e, error) || inHandler(ix, e)) continue;
        inner++;
        if (!caused(ix, e, error)) continue;
        const next = routine(ix, e.to);
        if (next && has(next.raises, error) && !trail.includes(e.to)) visit(e.to, [...path, e.id], [...trail, e.to]);
        else paths.push({ edges: [...path, e.id], origin: e.to, at: e.from, span: e.span, operation: facts(ix).merged.has(e.id) ? "create" : e.kind });
      }
      const span = raisedAt(ix, at, error);
      if (span || !inner) paths.push({ edges: path, origin: at, at, span: span || null, operation: "raise" });
    };
    visit(id, [], [id]);
    return paths;
  };

  // The span of the return statement that raises an error in a routine.
  const raisedAt = (ix, id, error) => {
    const r = routine(ix, id), text = r ? ix.text(r.span) : "";
    const label = bare(error).replace(/!$/, ""), at = text.search(new RegExp(`\\breturn\\s+(?:\\w+::)?${label}!`));
    if (at < 0) return null;
    const line = r.span.line + text.slice(0, at).split("\n").length - 1;
    return { file: r.span.file, start: r.span.start, end: r.span.start, line, endLine: line };
  };

  const COMPUTED = new Set(["OutOfRange!", "DivisionByZero!", "MissingKey!", "Malformed!", "InvalidStringBoundary!", "LengthMismatch!"]);
  // The class of an error that leaves a routine: "runtime", "computed" for a failed local operation, "absent" when no code of
  // the program causes it, or "program".
  const classOf = (ix, id, error) => {
    if (isRuntime(error)) return "runtime";
    if (COMPUTED.has(bare(error)) && !raisedAt(ix, id, error)) return "computed";
    return errorPaths(ix, id, error, 1).length ? "program" : "absent";
  };

  // The errors that leave a routine with their statuses and classes.
  const leaving = (() => {
    const known = new WeakMap();
    return (ix, id) => {
      if (!known.has(ix)) known.set(ix, new Map());
      const seen = known.get(ix);
      if (!seen.has(id)) {
        seen.set(id, list(routine(ix, id)?.raises).map((error) => ({ error, status: statusOf(ix, error), class: classOf(ix, id, error) }))
          .sort((a, b) => a.status - b.status || a.error.localeCompare(b.error)));
      }
      return seen.get(id);
    };
  })();

  // The errors that leave a routine, and those that its execution handles.
  const errors = (ix, id) => {
    const inside = [], seen = new Set(), queue = [id];
    while (queue.length) {
      const at = queue.pop();
      if (seen.has(at)) continue;
      seen.add(at);
      for (const e of out(ix, at)) {
        for (const error of list(e.raises)) if (handled(e, error) && !isRuntime(error) && caused(ix, e, error)) inside.push({ error, edge: e, at });
        if (e.kind === "call" && ix.routines.has(e.to)) queue.push(e.to);
      }
    }
    return { leaves: leaving(ix, id), handled: inside };
  };

  // ---- Failure spread ----

  // Reports whether an execution of a routine may have changed something before an edge.
  const alteredBefore = (ix, e) => {
    const loops = (facts(ix).loops.get(e.from) || []).filter((l) => l.start <= e.span.start && e.span.end <= l.end);
    return operations(ix, e.from).some((x) => {
      if (x === e || !alters(ix, x)) return false;
      if (x.span.end <= e.span.start || (x.span.end < e.span.end && x.span.start >= e.span.start)) return true;
      return loops.some((l) => l.start <= x.span.start && x.span.end <= l.end);
    });
  };

  // Reports whether the commit of an entity operation emits an event.
  const emits = (ix, e) => {
    if (inTransaction(ix, e.from)) return false;
    return e.kind === "call" && routine(ix, e.to)?.kind === "entity" && transaction(ix, e.to).events.length > 0;
  };

  // What fails under a premise about one unit, the entity store, the event log, or one container.
  const premiseOf = (ix, subject, profile) => {
    const held = containerOf(ix, subject);
    if (!held) return { subject, units: new Set([subject]), store: false, queries: false, log: false, container: null };
    const c = held.container, stores = c.kind === "store", log = c.kind === "log", all = list(held.profile.containers);
    // A store without an event log beside it holds the events and serves the queries too.
    const shared = stores && !all.some((x) => x.kind === "log");
    return { subject, units: new Set(stores || log ? [] : list(c.units)), store: stores, queries: shared, log: log || shared, container: c, profile: held.profile, only: !stores && !log && all.filter((x) => !STORES.has(x.kind)).length === 1 };
  };

  // The routines, entries, and events that a failure can affect. The mode is "unavailable" or "slow".
  const failure = (ix, subject, mode = "unavailable") => {
    const m = ix.model, premise = premiseOf(ix, subject), failing = new Map(), stops = new Map(), direct = [], queue = [];
    const held = (id) => premise.units.has(unitOf(ix, id));
    const hit = (e) => {
      if (e.kind === "consume" || e.kind === "message" || !USES.has(e.kind)) return false;
      if (held(e.to) && !held(e.from)) return true;
      const target = kindOfUnit(ix, e.to);
      if (inTransaction(ix, e.from)) return false;
      if ((premise.store && target === "entity") || (premise.queries && e.kind === "query")) return true;
      // The commit of an entity method does not depend on the log, because the runtime publishes its events afterwards.
      return premise.log && ["publish", "cancel", "lag", "rewind"].includes(e.kind);
    };
    const raised = (e) => {
      if (mode !== "slow") return ["Unavailable!"];
      return alters(ix, e) ? ["Unmodified!", "Unverified!"] : ["Cancelled!"];
    };
    const boundary = (id) => ["service", "consumer"].includes(routine(ix, id)?.kind);
    const arrive = (e, error, altered) => {
      // An error inside a handler does not leave the routine, because the error under treatment continues in its place.
      const handler = inHandler(ix, e);
      if (handled(e, error) || handler) {
        const key = `${e.id} ${error}`;
        if (!stops.has(key)) stops.set(key, { edge: e, error, at: e.from, handler: handled(e, error) ? "" : handler });
        return;
      }
      const at = e.from;
      altered = !inTransaction(ix, at) && (altered || alteredBefore(ix, e));
      if (boundary(at)) {
        if (altered && UNALTERED.has(error)) error = "Unverified!";
        altered = false;
      }
      if (!failing.has(at)) failing.set(at, new Map());
      const key = `${error} ${altered}`, mine = failing.get(at);
      if (mine.has(key)) {
        if (!mine.get(key).edges.includes(e.id)) mine.get(key).edges.push(e.id);
        return;
      }
      mine.set(key, { error, altered, edges: [e.id] });
      queue.push({ at, error, altered });
    };
    for (const e of m.edges) {
      if (facts(ix).merged.has(e.id) || !hit(e)) continue;
      direct.push(e.id);
      for (const error of raised(e)) arrive(e, error, false);
    }
    while (queue.length) {
      const { at, error, altered } = queue.shift();
      for (const e of into(ix, at)) if (["call", "query", "read"].includes(e.kind)) arrive(e, error, altered);
    }
    const own = new Set(m.routines.filter((r) => r.kind === "consumer" && held(r.id)).map((r) => r.id));
    const changed = facts(ix).changed, follows = (id) => into(ix, id).filter((e) => e.kind === "consume");
    // A lost event log stops the consumers of declared streams. The consumers of a change stream and the queries depend on the
    // changes of the entity, which end with its process or with the entity store.
    const silent = (entity) => premise.store || (!!premise.container && premise.units.has(entity));
    const withoutChanges = m.routines.filter((r) => r.kind === "consumer" && !held(r.id) && follows(r.id).some((e) => changed.has(e.from) && silent(ix.units.get(e.from).entity))).map((r) => r.id);
    const logged = premise.log ? m.routines.filter((r) => r.kind === "consumer" && follows(r.id).some((e) => !changed.has(e.from))).map((r) => r.id) : [];
    const stopped = new Set([...own, ...withoutChanges, ...logged]);
    const door = premise.container?.kind === "gateway";
    const affected = entries(ix).map((entry) => {
      const inside = held(entry.routine) || (door && entry.kind === "route"), idle = entry.kind === "consumer" && !inside && stopped.has(entry.routine);
      const errors = inside || idle ? [] : distinct([...(failing.get(entry.routine)?.values() || [])].map((f) => f.error));
      return { ...entry, inside, idle, errors, statuses: distinct(errors.map((x) => statusOf(ix, x))).sort() };
    });
    return {
      ...premise, mode, direct, failing, stops: [...stops.values()].filter((s) => !stopped.has(s.at)), own: [...own], stopped: [...stopped], entries: affected,
      messages: m.edges.filter((e) => e.kind === "message" && held(e.to)).map((e) => e.id),
      delayed: premise.log && !premise.store ? eventful(ix).map((e) => e.id) : [],
      stale: premise.container && !premise.queries && mode !== "slow" && !(premise.only) ? m.routines.filter((r) => r.kind === "query" && !held(r.id) && [...sources(ix, r.id)].some(silent)).map((r) => r.id) : [],
      missing: premise.log ? [] : missing(ix, premise.units, failing, own),
    };
  };

  // The entity operations whose commit emits an event to a declared stream, as calls outside a transaction.
  const eventful = cached("eventful", (ix) => ix.model.edges.filter((e) => !facts(ix).merged.has(e.id) && emits(ix, e)));

  // The events that are not published when routines end early, and the consumers that then do not run.
  const missing = (ix, units, failing, own) => {
    const events = new Map(), idle = new Set(), queue = [];
    const add = (stream, event, by) => {
      const key = `${stream}${event}`;
      if (!events.has(key)) events.set(key, { stream, event, by: new Set(), consumers: consumersOf(ix, stream, event).map((c) => c.to) });
      const known = events.get(key).by.has(by);
      events.get(key).by.add(by);
      if (known) return;
      for (const c of events.get(key).consumers) if (!idle.has(c)) {
        idle.add(c);
        queue.push(c);
      }
    };
    const published = (e, seen = new Set()) => {
      if (e.kind === "publish") return [{ stream: e.to, event: e.event }];
      const result = [];
      if (e.kind === "create" || (e.kind === "call" && routine(ix, e.to)?.kind === "entity" && routine(ix, e.to).mutates)) {
        const stream = facts(ix).changes.get(unitOf(ix, e.to));
        if (stream) result.push({ stream, event: "" });
      }
      if (e.kind === "call" && ix.routines.has(e.to) && !seen.has(e.to)) {
        seen.add(e.to);
        for (const x of out(ix, e.to)) result.push(...published(x, seen));
      }
      return result;
    };
    for (const [id, errors] of failing) {
      const from = Math.min(...[...errors.values()].flatMap((f) => f.edges).map((n) => ix.edges[n].span.end));
      const loops = facts(ix).loops.get(id) || [];
      for (const e of operations(ix, id)) {
        const again = loops.some((l) => l.start <= e.span.start && e.span.end <= l.end);
        if (e.span.end < from && !again) continue;
        for (const v of published(e)) add(v.stream, v.event, id);
      }
    }
    queue.push(...own);
    for (const unit of units) for (const r of ix.routinesOf(unit)) for (const e of out(ix, r.id)) for (const v of published(e)) add(v.stream, v.event, r.id);
    for (const seen = new Set(); queue.length;) {
      const id = queue.shift();
      if (seen.has(id)) continue;
      seen.add(id);
      for (const e of out(ix, id)) for (const v of published(e)) add(v.stream, v.event, id);
    }
    return [...events.values()].map((v) => ({ ...v, by: [...v.by] }));
  };

  // ---- Change impact ----

  // The elements that can observe a change of an element, and those that it relies on, with their distances.
  const impact = (ix, id) => {
    const kind = ix.kindOf(id), m = ix.model;
    const start = new Set();
    if (kind === "routine" || kind === "event") start.add(id);
    else if (kind === "unit") {
      start.add(id);
      for (const r of ix.routinesOf(id)) start.add(r.id);
    } else if (kind === "module") {
      for (const u of ix.unitsOf(id)) {
        start.add(u.id);
        for (const r of ix.routinesOf(u.id)) start.add(r.id);
      }
    }
    const isStream = (unit) => ["stream", "changes"].includes(ix.units.get(unit)?.kind);
    const up = (at) => {
      const next = [];
      if (ix.kindOf(at) === "event") {
        const event = ix.events.get(at);
        for (const c of consumersOf(ix, event.unit, event.label)) next.push([c.to, c.id]);
        return next;
      }
      for (const e of into(ix, at)) if (!["publish", "cancel", "consume"].includes(e.kind)) next.push([e.from, e.id]);
      if (isStream(at)) for (const e of consumersOf(ix, at, "")) next.push([e.to, e.id]);
      if (ix.routines.has(at)) {
        for (const e of out(ix, at)) if (e.kind === "publish") {
          const event = eventId(e.to, e.event);
          next.push([ix.kindOf(event) === "event" ? event : e.to, e.id]);
        }
        const r = routine(ix, at);
        if (r.kind === "entity" && r.mutates) next.push([r.unit, null]);
        // Stored state that an operation creates is read by the queries of the entity.
        for (const e of out(ix, at)) if (e.kind === "create") next.push([unitOf(ix, e.to), e.id]);
      }
      if (ix.units.get(at)?.kind === "entity") {
        const stream = facts(ix).changes.get(at);
        if (stream) next.push([stream, null]);
        for (const r of ix.routinesOf(at)) if (!r.mutates && r.kind === "entity") next.push([r.id, null]);
      }
      return next;
    };
    const down = (at) => {
      const next = [];
      if (ix.kindOf(at) === "event") {
        const event = ix.events.get(at);
        return into(ix, event.unit).filter((e) => e.kind === "publish" && eventLabel(e.event) === event.label).map((e) => [e.from, e.id]);
      }
      for (const e of out(ix, at)) if (e.kind !== "consume") next.push([e.to, e.id]);
      for (const e of into(ix, at)) if (e.kind === "consume" && ix.routines.has(at)) {
        const event = eventId(e.from, e.event);
        next.push([e.event && ix.kindOf(event) === "event" ? event : e.from, e.id]);
      }
      if (isStream(at)) {
        for (const e of into(ix, at)) if (e.kind === "publish") next.push([e.from, e.id]);
        if (ix.units.get(at).entity) next.push([ix.units.get(at).entity, null]);
      }
      return next;
    };
    const walk = (step) => {
      const found = new Map(), queue = [...start].map((x) => [x, 0]), seen = new Set(start);
      while (queue.length) {
        const [at, distance] = queue.shift();
        for (const [to, edge] of step(at)) {
          if (seen.has(to)) continue;
          seen.add(to);
          found.set(to, { distance: distance + 1, edge, from: at });
          queue.push([to, distance + 1]);
        }
      }
      return found;
    };
    const result = { id, start, up: walk(up), down: walk(down) };
    // The same sets lifted to the elements of each level, for the map.
    const lift = (found) => {
      const all = new Set();
      for (const x of found.keys()) {
        all.add(x);
        if (ix.unitOf(x)) all.add(ix.unitOf(x));
        if (ix.moduleOf(x)) all.add(ix.moduleOf(x));
      }
      return all;
    };
    result.upstream = lift(result.up);
    result.downstream = lift(result.down);
    result.entries = entries(ix).filter((x) => start.has(x.routine) || result.up.has(x.routine));
    return result;
  };

  // ---- Footprint and placement ----

  const footprint = cached("footprint", (ix) => {
    const m = ix.model, effects = new Map(), messages = new Map();
    for (const r of m.routines) for (const f of list(r.effects)) {
      if (!effects.has(f.kind)) effects.set(f.kind, { kind: f.kind, uses: [] });
      effects.get(f.kind).uses.push({ routine: r.id, label: f.label, span: f.span });
    }
    for (const e of m.edges) if (e.kind === "message") push(messages, e.to, e);
    return {
      routes: m.routes,
      stores: m.units.filter((u) => u.kind === "entity").map((u) => ({
        unit: u.id, fields: list(u.fields), unique: list(u.fields).filter((f) => f.unique).map((f) => f.label),
        writers: distinct(m.edges.filter((e) => unitOf(ix, e.to) === u.id && isCommit(ix, e)).map((e) => e.from)),
        readers: distinct(into(ix, u.id).filter((e) => e.kind === "read").map((e) => e.from)),
        followers: distinct((facts(ix).consumers.get(facts(ix).changes.get(u.id)) || []).map((e) => e.to)),
      })),
      streams: m.units.filter((u) => u.kind === "stream").map((u) => ({
        unit: u.id, events: list(u.events), consumers: distinct((facts(ix).consumers.get(u.id) || []).map((e) => e.to)),
        publishers: distinct(into(ix, u.id).filter((e) => e.kind === "publish").map((e) => e.from)),
      })),
      schedules: m.edges.filter((e) => e.kind === "publish" && e.delay),
      messages: [...messages].map(([to, edges]) => ({ to, edges })),
      effects: [...effects.values()],
      settings: m.settings,
    };
  });

  // The entities whose stored state a query reads, through views.
  const sources = (ix, id, seen = new Set()) => {
    const result = new Set();
    if (seen.has(id)) return result;
    seen.add(id);
    for (const e of out(ix, id)) {
      if (e.kind !== "read" && e.kind !== "query") continue;
      if (ix.units.get(e.to)?.kind === "entity") result.add(e.to);
      else for (const x of sources(ix, e.to, seen)) result.add(x);
    }
    return result;
  };

  // The units that a reader can assign to a process. Streams stay in the event log.
  const placeable = cached("placeable", (ix) => ix.model.units.filter((u) => ["service", "entity", "queries", "entry"].includes(u.kind)).map((u) => u.id));

  // The call sites between units, before any assignment to a process.
  const relations = cached("relations", (ix) => {
    const result = [], seen = new Set();
    for (const r of ix.model.routines) {
      if (isLocal(ix, r.id)) continue;
      for (const e of ix.reach(r.id)) {
        if (facts(ix).merged.has(e.id) || isLocal(ix, e.to) || !["call", "message", "create", "lookup", "query"].includes(e.kind) || inTransaction(ix, r.id)) continue;
        const from = r.unit, to = unitOf(ix, e.to), key = `${from} ${to} ${e.id}`;
        if (from === to || seen.has(key)) continue;
        seen.add(key);
        result.push({ type: e.kind === "message" ? "message" : "call", from, to, edge: e.id, loop: e.loop, concurrent: e.concurrent });
      }
    }
    // The changes of an entity lead to the queries that read it and to the consumers of its change stream.
    for (const f of followers(ix)) if (f.from !== f.to) result.push({ type: "change", ...f, loop: false, concurrent: false });
    return result;
  });

  // The units that receive the changes of each entity, with the query or the consumer that receives them.
  const followers = cached("followers", (ix) => {
    const result = [], seen = new Set();
    for (const e of ix.model.edges) {
      const consumes = e.kind === "consume" && facts(ix).changed.has(e.from), entity = consumes ? ix.units.get(e.from).entity : e.kind === "read" && ix.units.get(e.to)?.kind === "entity" ? e.to : "";
      const at = consumes ? e.to : e.from;
      if (!entity || (!consumes && kindOfUnit(ix, at) !== "queries") || seen.has(`${entity} ${at}`)) continue;
      seen.add(`${entity} ${at}`);
      result.push({ from: entity, to: unitOf(ix, at), edge: e.id, routine: at });
    }
    return result;
  });

  // What crosses processes under an assignment of units.
  const placement = (ix, home) => {
    const crossing = relations(ix).filter((r) => crosses(home, r.from, r.to)), pairs = new Map();
    for (const r of crossing) {
      const key = `${r.type} ${r.from} ${r.to}`;
      if (!pairs.has(key)) pairs.set(key, { type: r.type, from: r.from, to: r.to, edges: [], loop: false });
      const pair = pairs.get(key);
      pair.edges.push(r.edge);
      pair.loop = pair.loop || r.loop;
    }
    return { crossing, pairs: [...pairs.values()].sort((a, b) => a.type.localeCompare(b.type) || b.edges.length - a.edges.length), calls: crossing.filter((r) => r.type === "call").length, messages: crossing.filter((r) => r.type === "message").length, changes: crossing.filter((r) => r.type === "change").length };
  };

  // The calls that cross when one unit alone has its own process.
  const separations = cached("separations", (ix) => new Map(placeable(ix).map((unit) => [unit, placement(ix, (id) => (id === unit ? "own" : "rest"))])));

  // The measurements that another tool supplied for an element.
  const measurements = (ix, id) => list(ix.model.measurements).filter((x) => String(x.subject) === String(id));

  Atlas.analysis = {
    UNALTERED, bare, out, into, operations, isLocal, inTransaction, kindOfUnit, unitOf, ownerOf, eventId, eventLabel, statusOf, isRuntime, handled, writes, alters, isCommit, waitLine, getsOrCreates,
    entries, waitsFor, waiting, consumersOf, dependencies, components, matrix: (ix, level) => matrices[level](ix), layers, reasons, facet, access, beneath, users, declarations, behind, boundary, exposure, loopsOfEvents,
    transaction, spansInstances, chain, consequences, inHandler, trace, journey, eventsCrossing, errors, leaving, errorPaths, raisedAt, caused, powers, failure, eventful, emits, impact,
    footprint, sources, placeable, followers, placement, separations, measurements, steps, alteredBefore,
    profileOf, containerOf, processes, gatewayOf, crosses, crossings,
  };
})(typeof window === "undefined" ? globalThis : window);
