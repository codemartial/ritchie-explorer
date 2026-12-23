// The three lenses: what the map emphasizes, what the inspector reports, which notes the source receives, and the workspaces.
window.Atlas = window.Atlas || {};
(() => {
  "use strict";
  const A = Atlas.analysis;
  const list = (x) => x || [];
  const distinct = (xs) => [...new Set(xs)];
  const plural = (n, word, many) => `${n} ${n === 1 ? word : many || `${word}s`}`;
  const lines = (span) => (span && span.line ? `line ${span.line}` : "");
  const filled = (parts) => parts.filter(Boolean).join(", ");

  // ---- Elements ----

  // Creates an element. An attribute with a function as its value is an event listener.
  const h = (ctx, tag, attrs, ...children) => {
    const node = ctx.el(tag, {});
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (typeof value === "function") node.addEventListener(key, value);
      else if (key === "style") for (const [k, v] of Object.entries(value)) node.style.setProperty(k, v);
      else node.setAttribute(key, value === true ? "" : value);
    }
    for (const child of children.flat(Infinity)) if (child != null && child !== false && child !== "") node.append(child);
    return node;
  };
  const unitText = (ctx, id) => (ctx.ix.units.get(id)?.kind === "queries" && ctx.ix.model.modules.length > 1 ? `queries of ${ctx.ix.moduleOf(id)}` : ctx.ix.titleOf(id));
  const ref = (ctx, id, text) => {
    const a = ctx.ref(id);
    a.setAttribute("data-id", id);
    if (text || ctx.ix.units.get(id)?.kind === "queries") a.textContent = text || unitText(ctx, id);
    return a;
  };
  const refs = (ctx, ids, limit = 6) => {
    const shown = ids.slice(0, limit).map((id, i) => [i ? ", " : "", ref(ctx, id)]);
    return ids.length > limit ? [shown, ` and ${ids.length - limit} more`] : shown;
  };
  // The kind of the element that a call reaches, which decides the weight of its line.
  const reached = (ctx, id) => ctx.ix.routines.get(id)?.kind || ctx.ix.units.get(id)?.kind || null;
  const sample = (ctx, kind, target) => h(ctx, "i", { class: "sample", "data-kind": Atlas.linkKind(kind), "data-target": Atlas.linkKind(kind) === "call" && target ? reached(ctx, target) : null, "aria-hidden": "true" });
  const facts = (ctx, ...pairs) => h(ctx, "dl", { class: "facts" }, pairs.filter((p) => p && p[1] != null && p[1] !== "" && p[1] !== false && p[1].length !== 0).map(([k, v]) => [h(ctx, "dt", {}, k), h(ctx, "dd", {}, v)]));
  const items = (ctx, rows, limit = 12) => h(ctx, "ul", { class: "refs" },
    rows.slice(0, limit).map((r) => h(ctx, "li", {}, r.kind && sample(ctx, r.kind, r.to || r.id), r.id ? ref(ctx, r.id, r.text) : h(ctx, "span", {}, r.text), r.aside && h(ctx, "span", { class: "aside" }, r.aside))),
    rows.length > limit && h(ctx, "li", {}, `${rows.length - limit} more`));
  const note = (ctx, tone, ...children) => h(ctx, "p", { class: "note", "data-tone": tone }, children);
  const heading = (ctx, text, count) => h(ctx, "h3", {}, text, count != null && h(ctx, "span", { class: "count" }, count));
  const error = (ctx, label, tone) => h(ctx, "span", { class: "err", "data-tone": tone }, A.bare(label));
  const errorsText = (ctx, errors, tone) => errors.map((e, i) => [i ? " " : "", error(ctx, e, tone)]);
  const jump = (ctx, text, patch) => h(ctx, "button", { class: "jump", type: "button", click: () => ctx.go(patch) }, text);
  const fields = (fs) => list(fs).map((f) => `${f.type} ${f.label}`).join(", ");
  // The place of a span in the source, without the directory that every file has in common.
  const place = (ctx, span) => {
    if (!span || !span.line) return "";
    const [first, ...others] = ctx.ix.model.files.map((f) => f.path.split("/").slice(0, -1));
    let n = 0;
    while (n < first.length && others.every((p) => p[n] === first[n])) n++;
    return h(ctx, "span", { class: "place", title: ctx.ix.placeOf(span) }, ctx.ix.placeOf(span).split("/").slice(n).join("/"));
  };
  const small = (ctx, ...children) => h(ctx, "p", { class: "small" }, children);

  // ---- Choices ----

  // The choices of the reader for the time that the page is open.
  const memories = new WeakMap();
  const memory = (ctx) => {
    if (!memories.has(ctx.ix)) memories.set(ctx.ix, new Map());
    return memories.get(ctx.ix);
  };
  const recall = (ctx, key, fallback) => (memory(ctx).has(key) ? memory(ctx).get(key) : fallback);
  // The chosen subject of a workspace, which follows the selection of the page when the selection is one of the options.
  const chosen = (ctx, key, options) => {
    const m = memory(ctx), selection = ctx.state.selection;
    if (m.get(`${key} seen`) !== selection) {
      m.set(`${key} seen`, selection);
      if (options.includes(selection)) m.set(key, selection);
    }
    return options.includes(m.get(key)) ? m.get(key) : options[0];
  };
  const dial = (ctx, key, options, fallback, redraw, label) => {
    const now = options.some((o) => o.id === recall(ctx, key)) ? recall(ctx, key) : fallback;
    return h(ctx, "div", { class: "dial", role: "radiogroup", "aria-label": label }, options.map((o) => h(ctx, "button", {
      type: "button", role: "radio", "aria-checked": String(o.id === now), title: o.title, click: () => { memory(ctx).set(key, o.id); redraw(); },
    }, o.label)));
  };

  // Marks the elements with the same subject while the pointer is on one of them.
  const crosslight = (host) => {
    const light = (id) => {
      for (const x of host.querySelectorAll("[data-id]")) x.classList.toggle("is-lit", !!id && x.getAttribute("data-id") === id);
    };
    host.addEventListener("pointerover", (e) => light(e.target.closest("[data-id]")?.getAttribute("data-id")));
    host.addEventListener("pointerleave", () => light(""));
  };

  const workspace = (id, label, title, build) => ({
    id, label,
    render(host, ctx) {
      if (!host.dataset.crosslit) {
        host.dataset.crosslit = "yes";
        crosslight(host);
      }
      const draw = () => {
        const top = host.scrollTop;
        host.replaceChildren(...[title && h(ctx, "h2", {}, title)].filter(Boolean), ...build(ctx, draw).flat(Infinity).filter(Boolean));
        host.scrollTop = top;
      };
      draw();
    },
  });
  const lede = (ctx, ...children) => h(ctx, "p", { class: "lede" }, children);

  // A list of subjects beside the content of the chosen one.
  const split = (ctx, key, groups, current, redraw, content) => h(ctx, "div", { class: "split" },
    h(ctx, "nav", { class: "subjects", "aria-label": "Subjects" }, groups.filter((g) => g.rows.length).map((g) => [
      g.label && h(ctx, "p", {}, g.label),
      h(ctx, "ul", {}, g.rows.map((r) => h(ctx, "li", {}, h(ctx, "button", {
        type: "button", "data-id": r.id, "aria-current": r.id === current ? "true" : null,
        click: () => { memory(ctx).set(key, r.id); memory(ctx).set(`${key} seen`, r.id); redraw(); ctx.select(r.id); },
      }, h(ctx, "span", {}, r.text || unitText(ctx, r.id)), r.count != null && h(ctx, "span", { class: "count" }, r.count))))),
    ])),
    h(ctx, "div", { class: "subject" }, content));

  // A table that sorts by a column on request.
  const grid = (ctx, key, columns, rows, redraw) => {
    const sort = recall(ctx, `${key} sort`, null), column = sort && columns.find((c) => c.id === sort.id);
    const ordered = column ? [...rows].sort((a, b) => {
      const x = column.sort(a), y = column.sort(b);
      return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * (sort.down ? -1 : 1);
    }) : rows;
    const turn = (c) => () => {
      memory(ctx).set(`${key} sort`, { id: c.id, down: sort && sort.id === c.id ? !sort.down : !!c.num });
      redraw();
    };
    return h(ctx, "table", { class: "grid" },
      h(ctx, "thead", {}, h(ctx, "tr", {}, columns.map((c) => h(ctx, "th", {
        scope: "col", class: c.num && "num", "aria-sort": column === c ? (sort.down ? "descending" : "ascending") : null,
      }, c.sort ? h(ctx, "button", { class: "sorter", type: "button", click: turn(c) }, c.label) : c.label)))),
      h(ctx, "tbody", {}, ordered.map((row) => h(ctx, "tr", { "data-id": row.id, class: row.id && row.id === ctx.state.selection && "is-selected" },
        columns.map((c) => {
          const cell = c.cell(row), empty = cell == null || cell === "" || cell === false || cell.length === 0;
          return h(ctx, "td", { class: filled([c.num && "num", empty && "is-gap"]).replace(",", "") || null, "data-tone": c.tone && c.tone(row) }, empty ? c.none || "" : cell);
        })))));
  };

  // ---- Phrases ----

  const profile = (ctx) => A.profileOf(ctx.ix, ctx.profile);
  const planned = (ctx) => !profile(ctx).available;
  const homes = (ctx) => A.processes(ctx.ix, profile(ctx).id);
  const setting = (ctx, variable) => ctx.ix.model.settings.find((s) => s.variable === variable);
  const budget = (ctx, entry) => {
    if (entry.kind === "message") return "";
    if (entry.kind === "route" && entry.route.budget) return entry.route.budget;
    const s = setting(ctx, entry.kind === "consumer" ? "RITCHIE_ACTIVATION_DEADLINE_MS" : "RITCHIE_ENTRY_BUDGET_MS");
    return s ? `${s.default} ms by default` : "";
  };
  const ENTRY = { route: "Routes", main: "Main", consumer: "Consumers", message: "Messages" };
  const outcome = (ctx, entry) => {
    if (entry.kind === "main") return "The program ends with exit status 1.";
    if (entry.kind === "message") return "The message ends, and the sender is not informed.";
    if (entry.kind !== "consumer") return "";
    return planned(ctx)
      ? "The consumer can run again for the same event. When the runtime abandons the event, the position of the consumer advances past it."
      : "The event enters the quarantine of the consumer, and the next event follows.";
  };
  const groupsOf = (rows, count) => Object.keys(ENTRY).map((kind) => ({ label: ENTRY[kind], rows: rows.filter((e) => e.kind === kind).map((e) => ({ id: e.id, count: count(e) })) }));
  const eventRef = (ctx, stream, event) => {
    const id = A.eventId(stream, event);
    return event && ctx.ix.kindOf(id) === "event" ? ref(ctx, id) : ref(ctx, stream);
  };
  const isPart = (n) => n.role === "part";
  const drawnUnits = (ix, id) => (ix.kindOf(id) === "unit" ? [ix.units.get(id)] : ix.unitsOf(id)).filter((u) => u && u.kind !== "functions" && u.kind !== "changes");
  const mark = (text, tone, title) => ({ text, tone: tone || "plain", title: title || text });
  const isEntry = (ix, id) => ["service", "consumer", "main"].includes(ix.routines.get(id)?.kind);

  // ---- Inspector sections of every lens ----

  const measured = (ctx, id) => {
    const values = A.measurements(ctx.ix, id);
    return values.length ? [heading(ctx, "Measured"), items(ctx, values.map((m) => ({ text: `${m.label || m.metric || ""}: ${m.value} ${m.unit || ""}`.trim(), aside: m.source })))] : [];
  };
  const impacted = (ctx, id) => {
    if (!ctx.state.impact || !["module", "unit", "routine", "event"].includes(ctx.ix.kindOf(id))) return [];
    const i = A.impact(ctx.ix, id), shown = (x) => ["routine", "event"].includes(ctx.ix.kindOf(x)) || ctx.ix.units.get(x)?.kind === "entry";
    const rows = (near) => [...i.up].filter(([x, f]) => shown(x) && (f.distance === 1) === near).map(([x, f]) => ({ id: x, aside: near ? "" : `distance ${f.distance}` }));
    const direct = rows(true), through = rows(false);
    return [
      heading(ctx, "Change impact", direct.length + through.length),
      facts(ctx, ["directly", `${plural(direct.length, "element")}`], ["through others", `${plural(through.length, "element")}`], ["entries", refs(ctx, i.entries.map((e) => e.id))]),
      direct.length > 0 && items(ctx, direct, 8), through.length > 0 && items(ctx, through, 8),
    ];
  };
  const inspector = (build) => (id, ctx) => {
    const box = document.createDocumentFragment(), target = id && id !== Atlas.PROGRAM ? id : "";
    for (const x of [build(target, target ? ctx.ix.kindOf(target) : "program", ctx), measured(ctx, target || Atlas.PROGRAM), target && impacted(ctx, target)].flat(Infinity)) if (x) box.append(x);
    return box;
  };
  const notes = (build) => (routine, ctx) => {
    const found = new Map(), r = ctx.ix.routines.get(routine.id || routine);
    const add = (line, tone, text, target) => {
      if (!line || !text) return;
      if (!found.has(line)) found.set(line, []);
      const at = found.get(line);
      if (at.length < 2 && !at.some((x) => x.text === text)) at.push({ tone, text, target });
    };
    if (r) build(ctx, r, add);
    return { lines: found };
  };

  // ---- Architect ----

  const SAMPLE = { method: "call", event: "consume", view: "query", query: "query", identity: "call", error: "call", type: "call", entity: "create", stream: "publish", constant: "call", function: "call", consumer: "consume" };
  const FACETS = ["method", "event", "view", "identity", "type", "error"];
  const PLURAL = { identity: "identities", entity: "entities", query: "queries" };
  const many = (kind) => PLURAL[kind] || `${kind}s`;
  const byFacet = (a, b) => FACETS.indexOf(a.facet) - FACETS.indexOf(b.facet);
  const tally = (xs) => {
    const counts = new Map();
    for (const x of xs) counts.set(x, (counts.get(x) || 0) + 1);
    return [...counts];
  };
  const counted = (xs) => tally(xs).map(([k, n]) => `${n} ${n === 1 ? k : many(k)}`).join(", ");
  const titleOf = (d) => (d.id.startsWith(`${d.module}::`) ? d.id.slice(d.module.length + 2) : d.label).replace(/\.publish$/, "").replace("~>.", "~>");

  // The contract of a published declaration after its label.
  const contract = (ctx, item) => {
    const d = item.declaration, ix = ctx.ix, braces = (fs) => (list(fs).length ? `{ ${fields(fs)} }` : "");
    if (item.facet === "method") {
      const text = ix.routines.get(d.id)?.signature || "";
      return text.slice(text.indexOf("(")).replace(/ -> none$/, "");
    }
    if (item.facet === "event") return braces(ix.events.get(`${d.owner}${d.label}`)?.fields);
    if (item.facet === "identity") return braces(list(ix.units.get(d.owner)?.fields).filter((f) => f.unique));
    if (item.facet === "error") {
      const e = ix.errors.get(d.id);
      return e ? `${braces(e.fields)} status ${e.status}` : "";
    }
    const type = list(ix.modules.get(d.module)?.types).find((t) => t.label === d.label);
    if (type && list(type.fields).length) return braces(type.fields);
    if (type && list(type.members).length) return `{ ${type.members.join(", ")} }`;
    return item.parts.map((p) => `.${p.label}`).join(", ");
  };
  // The element of the page for a declaration.
  const elementOf = (ctx, d) => {
    const ix = ctx.ix, event = d.owner && `${d.owner}${d.label}`;
    if (["routine", "unit"].includes(ix.kindOf(d.id))) return d.id;
    if (event && ix.kindOf(event) === "event") return event;
    if (d.id.endsWith(".*")) return d.owner;
    return A.facet(d) === "identity" ? d.owner : A.facet(d) === "stream" ? d.id.replace(/\.publish$/, "") : d.id;
  };
  const declared = (ctx, d) => ref(ctx, elementOf(ctx, d), titleOf(d));
  const usersOf = (item) => [...item.users].map(([module, rs]) => ({ module, count: rs.length }));
  const usersText = (item) => filled([...usersOf(item).map((u) => (u.count > 1 ? `${u.module} ${u.count}` : u.module)), item.route && (item.route.external ? "external route" : "internal route")]);
  const isUsed = (item) => item.users.size > 0 || !!item.route;
  // An identity comes with its entity, so an identity without a use is no finding.
  const isUnused = (item) => !isUsed(item) && item.facet !== "identity";
  const permanent = (ix, id) => A.chain(ix, id).items.filter((i) => i.type !== "message");
  const operations = (ix) => ix.model.routines.filter((r) => isEntry(ix, r.id)).map((r) => ({ id: r.id, kind: r.kind, commits: permanent(ix, r.id).length })).filter((x) => x.commits).sort((a, b) => b.commits - a.commits);
  const outsideUsers = (ix, unit) => {
    const known = A.declarations(ix);
    return distinct([known.all.get(unit), ...known.members(unit)].filter((d) => d && A.facet(d) !== "identity").flatMap((d) => d.outside.filter((r) => r.role !== "route").map((r) => r.module)));
  };

  const LANE = 34;
  const ENDS = { call: ["M-8 -3.5L0 0L-8 3.5", 0], message: ["M-12 -5L0 0L-12 5Z", 10], query: ["M-8 -4L0 0L-8 4", 6], consume: ["M-15 -5L-6 0L-15 5M-9 -5L0 0L-9 5", 1] };
  const svg = (tag, attrs, ...children) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.append(...children);
    return node;
  };
  const HTTP = "~external", INTERNAL = "~internal";
  // The line of a use follows its kind. An asynchronous call is a message, and a consumer receives its event.
  const lineOf = (ctx, item, module) => {
    if (item.facet === "event") return "consume";
    if (item.facet === "view") return "query";
    const edges = item.facet === "method" ? A.into(ctx.ix, item.id).filter((e) => ctx.ix.moduleOf(e.from) === module) : [];
    return edges.length && edges.every((e) => e.kind === "message") ? "message" : "call";
  };

  // One module as an interface: its users, the line with a terminal for each published declaration, and what it keeps private.
  const boundaryFigure = (ctx, b, accept) => {
    const ix = ctx.ix, published = [...b.published].sort(byFacet), INNER = ["entity", "consumer", "query", "function", "constant", "type"], hidden = b.inside.filter((i) => i.facet !== "stream").sort((x, y) => INNER.indexOf(x.facet) - INNER.indexOf(y.facet));
    const rows = new Map();
    published.forEach((item, row) => {
      const by = [...item.users.keys()];
      if (item.route) by.push(item.route.external ? HTTP : INTERNAL);
      for (const user of by) rows.set(user, [...(rows.get(user) || []), { item, row, kind: item.users.has(user) ? lineOf(ctx, item, user) : "call" }]);
    });
    const users = [...rows].map(([id, uses]) => ({ id, uses, row: uses.reduce((n, u) => n + u.row, 0) / uses.length })).sort((x, y) => x.row - y.row);
    users.forEach((u, i) => { if (i) u.row = Math.max(u.row, users[i - 1].row + 1.4); });
    // The users stay beside the rows when their least distance pushes them down.
    const height = Math.max(published.length, hidden.length, 1), over = users.length ? users[users.length - 1].row - (height - 1) : 0;
    if (over > 0) for (let i = users.length - 1, limit = height - 1; i >= 0 && users[i].row > limit; i--, limit -= 1.4) users[i].row = Math.max(limit, i * 1.4);
    const lanes = Math.ceil(Math.max(height, ...users.map((u) => u.row + 1)));
    const uses = (item) => filled([[...item.users.values()].flat().length > 0 && (item.facet === "event" ? plural(item.users.size, "consumer module") : plural([...item.users.values()].flat().length, "use")), item.route && (item.route.external ? "route" : "internal route")]) || (item.facet === "identity" ? "" : "no use outside");
    const edges = users.flatMap((u) => u.uses.map(({ item, row, kind }) => {
      const received = kind === "consume", both = received && u.uses.some((x) => x.kind !== "consume"), uy = LANE * u.row + LANE / 2 + (both ? 11 : 0), iy = LANE * row + LANE / 2, [end, length] = ENDS[kind];
      const n = (x) => Math.round(x * 10) / 10;
      return svg("g", { class: "edge", "data-kind": kind, "data-user": u.id, "data-item": item.id },
        svg("path", { class: "link", d: received ? `M193 ${n(iy)}H179C93 ${n(iy)} 100 ${n(uy)} 21 ${n(uy)}H${7 + length}` : `M0 ${n(uy)}H14C100 ${n(uy)} 93 ${n(iy)} 179 ${n(iy)}H${193 - length}` }),
        svg("path", { class: "link-end", d: end, transform: received ? `translate(7 ${n(uy)}) rotate(180)` : `translate(193 ${n(iy)})` }));
    }));
    const behind = new Map(published.map((item) => [item.id, A.behind(ix, item.declaration).map((x) => x.id)]));
    const members = (d) => { const n = A.declarations(ix).members(d.id).filter((x) => A.facet(x) === "method").length; return n ? plural(n, "method") : ""; };
    const KEEPS = { consumer: "runtime", constant: "constant", function: "function", type: "type" };
    const figure = h(ctx, "div", { class: "boundary", style: { "--rows": lanes } },
      h(ctx, "h2", {}, ref(ctx, b.module, ix.labelOf(b.module)), h(ctx, "span", { class: "sigil" }, "::")),
      h(ctx, "p", { class: "boundary-head" }, h(ctx, "span", {}, users.length ? "used by" : "no user"), h(ctx, "span", {}, published.length ? `published, ${published.filter(isUsed).length} of ${published.length} in use` : "publishes nothing"), h(ctx, "span", {}, hidden.length ? "private" : "nothing private")),
      svg("svg", { class: "boundary-links", "aria-hidden": "true" }, ...edges),
      h(ctx, "ol", { class: "boundary-users" }, users.map((u) => h(ctx, "li", { style: { "--row": u.row }, "data-user": u.id }, u.id === HTTP || u.id === INTERNAL ? [ref(ctx, u.id, "HTTP"), h(ctx, "small", {}, u.id === HTTP ? "external" : "internal")] : [ref(ctx, u.id, ctx.ix.labelOf(u.id)), h(ctx, "small", {}, `${u.uses.length} of ${published.length}`)]))),
      h(ctx, "ol", { class: "boundary-published" }, published.map((item) => h(ctx, "li", { "data-kind": item.facet, "data-used": String(isUsed(item)), "data-item": item.id, class: filled([!accept(item) && "is-dim", elementOf(ctx, item.declaration) === ctx.state.selection && "is-selected"]).replace(",", "") || null, title: `${titleOf(item.declaration)}${contract(ctx, item)}` }, declared(ctx, item.declaration), h(ctx, "small", {}, uses(item))))),
      h(ctx, "ol", { class: "boundary-private" }, hidden.map((i) => h(ctx, "li", { "data-kind": i.facet, "data-private": elementOf(ctx, i.declaration), class: elementOf(ctx, i.declaration) === ctx.state.selection && "is-selected" }, declared(ctx, i.declaration), h(ctx, "small", {}, KEEPS[i.facet] || members(i.declaration))))));
    // A user shows the part of the contract that it relies on, and a published declaration shows its users and what stands behind it.
    const light = (user, item) => {
      const near = item ? new Set(behind.get(item)) : null, used = user && new Set((rows.get(user) || []).map((u) => u.item.id));
      const dim = (selector, test) => { for (const x of figure.querySelectorAll(selector)) x.classList.toggle("is-dim", test(x.dataset)); };
      dim(".edge", (d) => (user ? d.user !== user : item ? d.item !== item : !accept(published.find((i) => i.id === d.item))));
      dim(".boundary-users li", (d) => (user ? d.user !== user : item ? !(rows.get(d.user) || []).some((u) => u.item.id === item) : false));
      dim(".boundary-published li", (d) => (user ? !used.has(d.item) : item ? d.item !== item : !accept(published.find((i) => i.id === d.item))));
      dim(".boundary-private li", (d) => (user ? true : item ? !near.has(d.private) && ![...near].some((x) => x.startsWith(`${d.private}.`)) : false));
    };
    figure.addEventListener("pointerover", (e) => { const li = e.target.closest("li"); light(li?.dataset.user || "", li?.dataset.item || ""); });
    figure.addEventListener("pointerleave", () => light("", ""));
    light("", "");
    return { figure, users };
  };

  const boundaryView = (ctx, redraw) => {
    const ix = ctx.ix, order = A.layers(ix).order, single = order.length < 2, selected = ix.kindOf(ctx.state.selection) === "module" ? ctx.state.selection : ix.moduleOf(ctx.state.selection) || (ix.modules.has(ctx.state.focus) ? ctx.state.focus : "");
    const m = memory(ctx);
    if (selected && m.get("boundary seen") !== selected) m.set("boundary module", selected);
    m.set("boundary seen", selected);
    const only = single ? order[0] : recall(ctx, "boundary module", ""), filter = recall(ctx, "boundary filter", "all");
    const accept = { all: () => true, unused: isUnused, one: (i) => i.users.size === 1 }[filter];
    const chosenOnes = (only ? [only] : [...order].reverse()).map((x) => A.boundary(ix, x)).filter((b) => only || filter === "all" || b.published.some(accept));
    const detail = (b, users) => {
      const modules = users.filter((u) => ix.modules.has(u.id)), kinds = (xs) => xs.map((x, i) => [i ? ", " : "", declared(ctx, x.declaration || x.item.declaration)]);
      return [
        modules.length > 0 && [heading(ctx, "Used part of the contract", modules.length), facts(ctx, ...modules.map((u) => [[ref(ctx, u.id), ` ${u.uses.length} of ${b.published.length}`], kinds(u.uses)]))],
        b.relies.length > 0 && [heading(ctx, `Used by ${ix.labelOf(b.module)}`, b.relies.length), facts(ctx, ...b.relies.map((r) => [[ref(ctx, r.module), ` ${r.items.length} of ${r.of}`], kinds(r.items.sort(byFacet))]))],
        b.published.length > 0 && [heading(ctx, "Contract", b.published.length), h(ctx, "table", { class: "grid contract" }, h(ctx, "thead", {}, h(ctx, "tr", {}, h(ctx, "th", { scope: "col" }, "Published declaration"), h(ctx, "th", { scope: "col" }, "Private declarations behind it"))),
          h(ctx, "tbody", {}, [...b.published].sort(byFacet).map((i) => h(ctx, "tr", { "data-id": elementOf(ctx, i.declaration) }, h(ctx, "td", {}, declared(ctx, i.declaration), " ", h(ctx, "span", { class: "terms" }, contract(ctx, i))), h(ctx, "td", {}, i.facet !== "identity" && refs(ctx, A.behind(ix, i.declaration).map((x) => x.id), 4))))))],
      ];
    };
    return [
      h(ctx, "div", { class: "controls" },
        !single && dial(ctx, "boundary module", [{ id: "", label: "All" }, ...order.map((x) => ({ id: x, label: ix.labelOf(x) }))], only, redraw, "Module"),
        !single && dial(ctx, "boundary filter", [{ id: "all", label: "Everything" }, { id: "unused", label: "No use outside" }, { id: "one", label: "One module" }], filter, redraw, "Published declarations")),
      chosenOnes.length ? chosenOnes.map((b) => { const { figure, users } = boundaryFigure(ctx, b, accept); return [figure, only && detail(b, users)]; }) : h(ctx, "p", {}, "No published declaration matches this selection."),
      small(ctx, "A filled terminal has a use outside the module, and a hollow one has none in the program. A change stream is private, because only the module of its entity can consume it."),
    ];
  };

  const WAYS = [["change", "changes"], ["read", "reads"], ["later change", "changes"], ["later read", "reads"]];
  const wayText = (ways) => {
    const now = ways.change ? "changes" : ways.read ? "reads" : "", later = ways["later change"] ? "changes" : ways["later read"] ? "reads" : "";
    return { now, later: later && later !== now && now !== "changes" ? `${later} later` : "" };
  };
  const waysText = (ways) => filled([wayText(ways).now, wayText(ways).later]);
  const VERB = { call: "calls", create: "creates", lookup: "looks up", query: "runs", read: "reads", publish: "publishes", message: "sends to", cancel: "cancels", consume: "activates", lag: "reads the position of", rewind: "rewinds" };
  const pathOf = (ctx, edges) => h(ctx, "ol", { class: "path" }, edges.map((n) => {
    const e = ctx.ix.edges[n], consume = e.kind === "consume";
    return h(ctx, "li", {}, sample(ctx, e.kind, e.to), h(ctx, "span", {}, consume ? "The event activates " : `${ctx.ix.titleOf(e.from)} ${VERB[e.kind] || e.kind} `, e.event && !consume ? eventRef(ctx, e.to, e.event) : ref(ctx, e.to)), !consume && place(ctx, e.span));
  }));

  const accessView = (ctx, redraw) => {
    const ix = ctx.ix, x = A.exposure(ix), pressed = recall(ctx, "exposure", ""), key = (r, entity) => `${r.route.path} ${entity}`;
    let shown = null;
    const wayCell = (r, e) => {
      const ways = r.state.get(e);
      if (!ways) return h(ctx, "td", { class: "is-gap" });
      const t = wayText(ways), on = key(r, e) === pressed;
      if (on) shown = { r, e, ways };
      return h(ctx, "td", {}, h(ctx, "button", { type: "button", class: "way", "aria-pressed": String(on), click: () => { memory(ctx).set("exposure", on ? "" : key(r, e)); redraw(); } },
        t.now && h(ctx, "span", { "data-way": t.now === "changes" ? "change" : "read" }, t.now), t.later && h(ctx, "span", { "data-way": "later" }, t.later)));
    };
    const served = h(ctx, "table", { class: "grid exposure" },
      h(ctx, "thead", {}, h(ctx, "tr", {}, h(ctx, "th", { scope: "col" }, "Route"), h(ctx, "th", { scope: "col" }, "Access"), x.entities.map((e) => h(ctx, "th", { scope: "col" }, ref(ctx, e))))),
      h(ctx, "tbody", {}, x.rows.map((r) => h(ctx, "tr", { "data-id": r.route.routine }, h(ctx, "td", {}, ref(ctx, r.route.routine)), h(ctx, "td", {}, r.route.external ? "external" : "internal"), x.entities.map((e) => wayCell(r, e))))));

    const detail = recall(ctx, "access detail", "published"), order = A.layers(ix).order, known = A.declarations(ix), routes = new Map(ix.model.routes.map((r) => [r.routine, r]));
    const REACH = { any: "every module", module: "own module", methods: "own methods", runtime: "the runtime" };
    const rule = h(ctx, "p", { class: "rule-line", "aria-live": "polite" }, "Point at a cell to read the rule that applies to it.");
    const rows = (m) => {
      const b = A.boundary(ix, m), all = [...b.published].sort(byFacet).map((i) => ({ ...i.declaration, parts: i.parts }));
      return detail === "published" ? all : [...all, ...known.of(m).filter((d) => d.reach !== "any").map((d) => ({ ...d, parts: [] }))];
    };
    const label = (d) => (d.id.endsWith(".publish") ? `publish ${titleOf(d)}` : d.id.endsWith(".*") ? `${titleOf(d).slice(0, -2)} fields` : titleOf(d));
    const cell = (d, module) => {
      const s = [d, ...d.parts].map((p) => A.access(ix, p, module)), count = s.reduce((n, x2) => n + x2.count, 0), who = ix.labelOf(module);
      if (module === d.module) return ["own", 0, `${label(d)} belongs to ${who}. ${d.rule}`];
      if (count) return ["used", count, `${who} uses ${label(d)} in ${plural(count, "place")}. ${d.rule}`];
      if (s[0].state === "open") return ["allowed", 0, `${who} can use ${label(d)} and does not. ${d.rule}`];
      if (s[0].state === "cycle") return ["none", 0, `${who} cannot use ${label(d)}, because ${d.module} depends on ${who} and the compiler rejects a dependency cycle.`];
      return ["none", 0, `${who} cannot use ${label(d)}. ${d.rule}`];
    };
    const outside = (d) => {
      const route = routes.get(d.id);
      if (route) return ["open", 0, `The ${route.external ? "external" : "internal"} route ${route.path} leads to ${label(d)}. Every client that can reach the route can use it.`];
      return ["none", 0, ix.routines.get(d.id)?.kind === "service" ? `No route leads to ${label(d)}. A registration in the source can add one.` : `No client outside the program can use ${label(d)} directly, because a route leads only to a published method of a service.`];
    };
    const accessCell = ([state, count, text], isOutside) => {
      const say = () => { rule.textContent = text; };
      return h(ctx, "td", { "data-access": state, class: isOutside && "is-outside", tabindex: "0", "aria-label": text, title: text, pointerenter: say, focus: say }, count > 0 && String(count));
    };
    return [
      lede(ctx, "The language fixes the reach of a declaration by its kind. It does not express the identity of a caller, so a served route is open to every client that can reach it."),
      heading(ctx, "Stored state behind each route", x.rows.length || null),
      x.rows.length ? served : h(ctx, "p", {}, "The program serves no route."),
      shown && h(ctx, "div", { class: "detail" }, WAYS.filter(([w]) => shown.ways[w]).map(([w, text]) => [
        h(ctx, "p", {}, ref(ctx, shown.r.route.routine), ` ${text} `, ref(ctx, shown.e), w.startsWith("later") ? " later, through an event or a message." : " before it returns."), pathOf(ctx, shown.ways[w])])),
      x.rows.length > 0 && small(ctx, x.explicit ? "The source registers these routes, so no other method has one." : "The source registers no route, so the program serves every published method of a service.",
        x.unreached.length > 0 && [" No route reads or changes ", refs(ctx, x.unreached), "."], !shown && " Select an entry of the table to see its path."),
      heading(ctx, "Reach of each declaration"),
      h(ctx, "div", { class: "controls" }, dial(ctx, "access detail", [{ id: "published", label: "Published" }, { id: "all", label: "With private" }], detail, redraw, "Declarations"),
        h(ctx, "table", { class: "access states", "aria-hidden": "true" }, h(ctx, "tr", {}, [["used", "used, with places"], ["allowed", "permitted, no use"], ["none", "not permitted"], ["open", "open route"]].map(([s, t]) => h(ctx, "td", { "data-access": s }, t))))),
      rule,
      h(ctx, "table", { class: "access" },
        h(ctx, "thead", {}, h(ctx, "tr", {}, h(ctx, "th", { scope: "col" }, "Declaration"), h(ctx, "th", { scope: "col" }, "Reach"), order.map((m) => h(ctx, "th", { scope: "col" }, ix.labelOf(m))), h(ctx, "th", { scope: "col", class: "is-outside" }, "outside"))),
        order.filter((m) => rows(m).length).map((m) => h(ctx, "tbody", {}, order.length > 1 && h(ctx, "tr", {}, h(ctx, "th", { scope: "rowgroup", colspan: order.length + 3 }, ix.labelOf(m))),
          rows(m).map((d) => h(ctx, "tr", { "data-id": elementOf(ctx, d), "data-reach": d.reach, class: elementOf(ctx, d) === ctx.state.selection && "is-selected" }, h(ctx, "th", { scope: "row" }, ref(ctx, elementOf(ctx, d), label(d))), h(ctx, "td", { class: "reach" }, REACH[d.reach] || d.reach),
            order.map((n) => accessCell(cell(d, n))), accessCell(outside(d), true)))))),
    ];
  };

  const dependencyView = (ctx, redraw) => {
    const ix = ctx.ix, single = ix.model.modules.length < 2, level = single ? "units" : recall(ctx, "dependency level", "modules");
    const m = A.matrix(ix, level), layered = A.layers(ix), modules = level === "modules", order = modules ? layered.order : m.order, loops = A.loopsOfEvents(ix);
    const cells = order.flatMap((from) => order.map((to) => m.cell(from, to)).filter(Boolean));
    const reasons = (c) => (modules ? A.reasons(ix, c.from, c.to).sort(byFacet) : []), size = (c) => (modules ? reasons(c).length || c.count : c.count), top = Math.max(1, ...cells.map(size));
    const wanted = recall(ctx, `dependency ${level}`, ""), current = cells.find((c) => `${c.from} ${c.to}` === wanted) || [...cells].sort((a, b) => size(b) - size(a))[0];
    const inCycle = (c) => m.cycles.some((g) => g.includes(c.from) && g.includes(c.to));
    const lead = (c) => Object.entries(c.kinds).sort((a, b) => b[1] - a[1])[0][0];
    const isNext = (i) => modules && i > 0 && layered.layer(order[i]) !== layered.layer(order[i - 1]);
    const table = h(ctx, "table", { class: `matrix${modules ? "" : " is-dense"}` });
    const cross = (from, to) => { for (const t of table.querySelectorAll("th")) t.classList.toggle("is-cross", !!from && (t.dataset.row === from || t.dataset.col === to)); };
    table.append(
      h(ctx, "thead", {}, h(ctx, "tr", {}, modules && h(ctx, "th", { class: "layer" }, "layer"), h(ctx, "th", {}), order.map((id) => h(ctx, "th", { scope: "col", "data-col": id }, h(ctx, "span", {}, ix.titleOf(id)))))),
      h(ctx, "tbody", {}, order.map((from, i) => h(ctx, "tr", { class: isNext(i) && "is-next" },
        modules && h(ctx, "th", { class: "layer" }, !i || isNext(i) ? String(layered.layer(from)) : ""),
        h(ctx, "th", { scope: "row", "data-row": from }, ref(ctx, from)),
        order.map((to) => {
          const c = m.cell(from, to);
          if (from === to || !c) return h(ctx, "td", { class: from === to && "is-self" });
          const text = modules ? `${from} uses ${plural(size(c), "declaration")} of ${to} in ${plural(c.count, "relation")}` : `${ix.titleOf(from)} uses ${ix.titleOf(to)} in ${plural(c.count, "place")}`;
          return h(ctx, "td", {
            "data-n": size(c), "data-kind": Atlas.linkKind(lead(c)), style: { "--weight": size(c) / top }, title: text, tabindex: "0", "aria-label": text,
            class: filled([!modules && inCycle(c) && "is-cycle", c === current && "is-selected"]).replace(",", "") || null,
            click: () => { memory(ctx).set(`dependency ${level}`, `${from} ${to}`); redraw(); },
            keydown: (e) => { if (e.key === "Enter") e.currentTarget.click(); },
            pointerenter: () => cross(from, to), pointerleave: () => cross(""),
          }, size(c));
        })))));
    const why = current && reasons(current);
    return [
      lede(ctx, modules
        ? "A row uses the modules in its columns, and the number counts the declarations that it uses. Each module stands below every module that it uses. The compiler rejects a dependency cycle, so no mark stands above the diagonal."
        : "A row uses the units in its columns, and the number counts the places in the source. A consumer uses its stream, and a query uses the changes of its entities. A mark above the diagonal is part of a cycle."),
      !single && h(ctx, "div", { class: "controls" }, dial(ctx, "dependency level", [{ id: "modules", label: "Modules" }, { id: "units", label: "Units" }], level, redraw, "Level")),
      h(ctx, "div", { class: "beside" }, h(ctx, "div", { class: "wide" }, table),
        current && h(ctx, "div", { class: "detail" }, h(ctx, "p", { class: "pair" }, ref(ctx, current.from), " uses ", ref(ctx, current.to)),
          why.length ? items(ctx, why.map((r) => ({ kind: SAMPLE[r.facet], id: elementOf(ctx, r.declaration), text: titleOf(r.declaration), aside: r.references.length > 1 ? `${r.facet}, ${r.references.length} places` : r.facet })), 40)
            : items(ctx, current.edges.map((n) => ix.edges[n]).map((e) => ({ kind: current.kinds.changes ? "changes" : e.kind, id: e.kind === "consume" ? e.to : e.from, aside: filled([lines(e.span)]) })), 14))),
      heading(ctx, "Cycles through events", loops.length || null),
      loops.length ? loops.map((g) => note(ctx, "warn", "These operations and events can cause each other again: ", refs(ctx, g, 12), ".")) : h(ctx, "p", {}, "No event can cause itself again through the consumers of the program."),
    ];
  };

  const chainList = (ctx, rows) => h(ctx, "ol", { class: "chain" }, rows.map((i) => {
    const event = ["publish", "cancel"].includes(i.type), verb = i.absent ? "creates when absent" : { create: "creates", publish: "publishes", cancel: "cancels the pending", rewind: "rewinds", message: "sends to" }[i.type];
    return h(ctx, "li", { "data-type": event ? "publish" : i.type, class: i.conditional && "is-conditional" },
      h(ctx, "p", {}, h(ctx, "span", {}, i.type === "commit" ? [ref(ctx, i.target), " commits"] : [`${verb} `, event ? eventRef(ctx, i.edge.to, i.edge.event) : ref(ctx, i.target)], i.several && ` several instances of ${ctx.ix.titleOf(i.unit)} together`),
        h(ctx, "span", { class: "aside" }, filled([lines(i.edge.span), i.handler ? `handles ${i.handler}` : i.conditional && "in a branch", i.loop && "in a loop", i.via.length > 0 && `through ${ctx.ix.titleOf(i.via[i.via.length - 1])}`]))),
      i.type === "message" && !i.repeated && i.items.length > 0 && chainList(ctx, i.items),
      event ? i.events.map((v) => reactions(ctx, v)) : list(i.events).length > 0 && h(ctx, "ol", { class: "chain" }, i.events.map((v) => h(ctx, "li", { "data-type": v.implicit ? "changes" : "event", class: v.conditional && "is-conditional" },
        h(ctx, "p", {}, h(ctx, "span", {}, v.cancel ? "cancels the pending " : v.implicit ? "changes " : "emits ", v.implicit ? ref(ctx, A.ownerOf(ctx.ix, v.stream)) : eventRef(ctx, v.stream, v.event)), h(ctx, "span", { class: "aside" }, filled([v.conditional && "in a branch", v.edge?.delay && `after ${v.edge.delay}`, v.edge?.recurs && "recurs"]))),
        reactions(ctx, v)))));
  }));
  const reactions = (ctx, v) => v.reactions.length > 0 && h(ctx, "ol", { class: "chain" }, v.reactions.map((r) => h(ctx, "li", { "data-type": "activation" },
    h(ctx, "p", {}, h(ctx, "span", {}, "activates ", ref(ctx, r.consumer)), r.repeated && h(ctx, "span", { class: "aside" }, "shown above")), r.items.length > 0 && chainList(ctx, r.items))));
  const consistencyView = (ctx, redraw) => {
    const ix = ctx.ix, all = operations(ix);
    if (!all.length) return [lede(ctx, "No operation of the program changes stored state or publishes an event.")];
    const id = chosen(ctx, "consistency", all.map((x) => x.id)), x = A.chain(ix, id).items, points = x.filter((i) => i.type !== "message"), handlers = points.filter((i) => i.handler).length;
    return [
      lede(ctx, "The writes of one entity method commit together, and the events that it emits follow the commit. A publication by a service has its own outcome. An activation is separate work that starts after the event is stored."),
      split(ctx, "consistency", [["service", "Service methods"], ["consumer", "Consumers"], ["main", "Main"]].map(([k, label]) => ({ label, rows: all.filter((o) => o.kind === k).map((o) => ({ id: o.id, count: o.commits })) })), id, redraw, [
        h(ctx, "h3", {}, ref(ctx, id), h(ctx, "span", { class: "count" }, plural(points.length, "permanent change"))),
        points.length > 1
          ? note(ctx, "accent", "An error between two of these changes leaves the earlier ones in place. ", handlers > 0 && `${handlers === 1 ? "One change is" : `${handlers} changes are`} inside an error handler.`)
          : note(ctx, "plain", "The operation has one permanent change, so it takes effect completely or not at all."),
        chainList(ctx, x),
      ]),
    ];
  };

  const contractRows = (ctx, xs) => items(ctx, xs.map((i) => ({ kind: SAMPLE[i.facet], id: elementOf(ctx, i.declaration), text: titleOf(i.declaration), aside: usersText(i) || (i.facet === "identity" ? "identity" : "no use outside") })), 16);
  const commitSummary = (ctx, id) => {
    const x = permanent(ctx.ix, id), after = A.consequences(ctx.ix, id);
    if (!x.length) return [];
    return [heading(ctx, "Permanent changes", x.length), items(ctx, x.map((i) => ({ kind: i.type === "publish" ? "publish" : "create", id: i.target, aside: filled([i.absent && "when absent", i.handler ? "in a handler" : i.conditional && "in a branch", lines(i.edge.span)]) })), 8),
      after.length > 0 && facts(ctx, ["activates", refs(ctx, after)]), h(ctx, "p", { class: "jumps" }, jump(ctx, "Consistency", { workspace: "consistency", selection: id }))];
  };
  const stateRows = (ctx, x) => items(ctx, [...x.state].map(([e, ways]) => ({ kind: "create", id: e, aside: waysText(ways) })));

  const architect = {
    id: "architect", label: "Architect", question: "What does each module own, what does it publish, and who uses it?",
    legend: [{ sample: "call", text: "call" }, { sample: "message", text: "message" }, { sample: "publish", text: "event" }, { sample: "changes", text: "changes" }, { sample: "store", text: "entity" }, { sample: "query", text: "query" }],
    node(n, ctx) {
      const ix = ctx.ix, modules = ix.model.modules.length, kind = ix.kindOf(n.id), share = (users) => (modules > 1 ? users.length / (modules - 1) : 0);
      if (kind === "module") {
        n.weight = share(A.layers(ix).usedBy(n.id));
      } else if (kind === "unit" && isPart(n) && modules > 1) {
        const u = ix.units.get(n.id), users = outsideUsers(ix, n.id), open = u.kind === "stream" || (u.kind === "service" && ix.routinesOf(n.id).some((r) => r.kind === "service"));
        n.weight = share(users);
        n.meta = users.length ? `used by ${users.length === 1 ? users[0] : `${users.length} modules`}` : u.kind === "entry" ? "entry" : open ? "no use outside" : u.kind === "service" ? "consumers only" : "private";
        // A terminal shows that other modules can use the element, and its fill shows that one does.
        n.reach = open ? "any" : "module";
        n.used = users.length > 0;
      } else if (kind === "routine" && isPart(n)) {
        const r = ix.routines.get(n.id), d = A.declarations(ix).all.get(n.id), route = ix.model.routes.find((x) => x.routine === n.id);
        const users = d ? distinct(d.outside.filter((x) => x.role !== "route").map((x) => x.module)) : [];
        n.weight = share(users);
        if (d && modules > 1) {
          n.reach = d.reach;
          n.used = users.length > 0 || !!route;
        }
        if (r.kind === "service") n.meta = users.length ? `used by ${users.length === 1 ? users[0] : `${users.length} modules`}` : route ? `${route.external ? "external" : "internal"} route` : modules > 1 ? "no use outside" : n.meta;
        else if (d && d.reach === "module") n.meta = "private";
        const commits = isEntry(ix, n.id) ? permanent(ix, n.id).length : 0;
        if (commits > 1) n.marks.push(mark(`${commits} permanent changes`, "store", "An error between two of these changes leaves the earlier ones in place."));
      } else if (kind === "event" && isPart(n)) {
        const users = distinct(A.consumersOf(ix, ix.unitOf(n.id), ix.labelOf(n.id)).map((e) => ix.moduleOf(e.to)));
        n.meta = users.length ? `consumed by ${users.length === 1 ? users[0] : `${users.length} modules`}` : "no consumer";
        n.weight = share(users.filter((m) => m !== ix.moduleOf(n.id)));
        n.reach = "any";
        n.used = n.weight > 0;
      } else if (kind === "container") {
        const owners = distinct(drawnUnits(ix, n.id).map((u) => u.module));
        if (owners.length > 1) n.marks.push(mark(`units of ${owners.length} modules`));
      }
    },
    link() {},
    inspect: inspector((id, kind, ctx) => {
      const ix = ctx.ix, layered = A.layers(ix), modules = ix.model.modules.length;
      if (kind === "program") {
        const published = ix.model.modules.flatMap((m) => A.boundary(ix, m.id).published), free = published.filter(isUnused), x = A.exposure(ix), several = operations(ix).filter((o) => o.commits > 1 && o.kind !== "main");
        return [
          modules > 1 && [heading(ctx, "Layers", layered.rows.length), h(ctx, "ol", { class: "layers" }, [...layered.rows].reverse().map((row) => h(ctx, "li", {}, refs(ctx, row, 12))))],
          facts(ctx, ["published", `${plural(published.length, "declaration")}, ${published.filter(isUsed).length} in use`], ["routes", x.rows.length > 0 && `${x.rows.length}, ${x.rows.filter((r) => [...r.state.values()].some((w) => w.change)).length} can change stored state`]),
          several.length > 0 && [heading(ctx, "Several permanent changes", several.length), items(ctx, several.map((o) => ({ id: o.id, aside: String(o.commits) })), 6)],
          free.length > 0 && modules > 1 && [heading(ctx, "Published without a use", free.length), items(ctx, free.map((i) => ({ kind: SAMPLE[i.facet], id: elementOf(ctx, i.declaration), text: titleOf(i.declaration), aside: i.declaration.module })), 8)],
          h(ctx, "p", { class: "jumps" }, jump(ctx, "Boundaries", { workspace: "boundaries" }), jump(ctx, "Access", { workspace: "access" })),
        ];
      }
      if (kind === "module") {
        const b = A.boundary(ix, id), users = layered.usedBy(id), inside = b.inside.filter((i) => i.facet !== "stream");
        return [
          heading(ctx, "Publishes", b.published.length), b.published.length ? contractRows(ctx, [...b.published].sort(byFacet)) : h(ctx, "p", {}, "This module publishes nothing."),
          facts(ctx, ["used by", refs(ctx, users)], ["layer", modules > 1 && `${layered.layer(id)} of ${layered.rows.length}`], ["private", counted(inside.map((i) => i.facet))]),
          b.relies.length > 0 && [heading(ctx, "Uses", b.relies.length), facts(ctx, ...b.relies.map((r) => [ref(ctx, r.module), [`${r.items.length} of ${r.of}: `, r.items.map((x, i) => [i ? ", " : "", declared(ctx, x.declaration)])]]))],
        ];
      }
      if (kind === "unit") {
        const u = ix.units.get(id), own = A.boundary(ix, u.module).published.filter((i) => i.declaration.owner === id && i.facet !== "identity");
        if (u.kind === "service") return own.length ? [heading(ctx, "Contract", own.length), contractRows(ctx, own)] : [h(ctx, "p", {}, "This service publishes no method. The runtime activates its consumers.")];
        if (u.kind === "stream") return [heading(ctx, "Events", own.length), contractRows(ctx, own), facts(ctx, ["published by", refs(ctx, distinct(A.into(ix, id).filter((e) => e.kind === "publish").map((e) => e.from)))]), h(ctx, "p", {}, `Only ${u.module} can publish to this stream, and every module can consume it.`)];
        if (u.kind === "entity" || u.kind === "changes") {
          const entity = A.ownerOf(ix, id), x = A.exposure(ix).rows.filter((r) => r.state.has(entity)), store = A.footprint(ix).stores.find((s) => s.unit === entity), queries = distinct(A.followers(ix).filter((f) => f.from === entity).map((f) => f.routine));
          return [
            h(ctx, "p", {}, `Only ${u.module} can call the methods of this type and consume its changes. Other modules can hold its identity.`),
            facts(ctx, ["changed by", refs(ctx, store.writers)], ["changes to", refs(ctx, queries)]),
            x.length > 0 && [heading(ctx, "Reached by routes", x.length), items(ctx, x.map((r) => ({ id: r.route.routine, aside: waysText(r.state.get(entity)) })))],
          ];
        }
        if (u.kind === "queries") {
          const rows = ix.routinesOf(id).filter((r) => r.kind !== "view");
          return [heading(ctx, "Queries", rows.length), items(ctx, rows.map((r) => ({ kind: "query", id: r.id, aside: plural(distinct(A.into(ix, r.id).map((e) => e.from)).length, "caller") }))), facts(ctx, ["receives", refs(ctx, distinct(A.followers(ix).filter((f) => f.to === id).map((f) => f.from)))]), h(ctx, "p", {}, `Only ${u.module} can run a free query. An explicit view is visible in every module.`)];
        }
        return commitSummary(ctx, id);
      }
      if (kind === "routine") {
        const r = ix.routines.get(id), d = A.declarations(ix).all.get(id), route = ix.model.routes.find((x) => x.routine === id), events = A.inTransaction(ix, id) ? A.transaction(ix, id).events : [];
        const outside = d ? distinct(d.outside.filter((x) => x.role !== "route").map((x) => x.module)) : [], x = A.exposure(ix).rows.find((y) => y.route.routine === id);
        return [
          facts(ctx, ["used by", outside.length ? refs(ctx, outside) : d && d.reach === "any" && modules > 1 && "no other module"], ["callers", refs(ctx, distinct(A.into(ix, id).filter((e) => e.kind !== "consume").map((e) => e.from)))], ["route", route && `${route.path}, ${route.external ? "external" : "internal"}`], ["reach", d && d.rule], ["receives", r.kind === "query" && refs(ctx, [...A.sources(ix, id)])]),
          A.inTransaction(ix, id) && r.mutates && h(ctx, "p", {}, A.spansInstances(ix, id) ? "The changes of every instance that this method uses commit together." : "The changes of this method commit together."),
          events.length > 0 && [heading(ctx, "Emits after the commit", events.length), items(ctx, events.map((v) => ({ kind: "publish", id: A.eventId(v.stream, v.event), aside: v.cancel ? "cancelled" : v.conditional ? "in a branch" : "" })))],
          isEntry(ix, id) && commitSummary(ctx, id),
          x && x.state.size > 0 && [heading(ctx, "Stored state behind the route", x.state.size), stateRows(ctx, x)],
        ];
      }
      if (kind === "event") {
        const stream = ix.unitOf(id), label = ix.labelOf(id), consumers = A.consumersOf(ix, stream, label).map((e) => e.to);
        return [heading(ctx, "Consumers", consumers.length), consumers.length ? items(ctx, consumers.map((c) => ({ kind: "consume", id: c, aside: ix.moduleOf(c) }))) : h(ctx, "p", {}, "No consumer of the program receives this event."),
          facts(ctx, ["carries", fields(ix.events.get(id).fields)], ["published by", refs(ctx, distinct(A.into(ix, stream).filter((e) => e.kind === "publish" && A.eventLabel(e.event) === label).map((e) => e.from)))])];
      }
      if (kind === "container") {
        const by = new Map();
        for (const u of drawnUnits(ix, id)) by.set(u.module, [...(by.get(u.module) || []), u.id]);
        return [by.size > 0 && [heading(ctx, "Units by module", by.size), facts(ctx, ...[...by].map(([m, us]) => [ref(ctx, m), refs(ctx, us, 12)]))], h(ctx, "p", {}, "A container decides where a unit runs. It does not change who can use the unit.")];
      }
      return [];
    }),
    body: notes((ctx, r, add) => {
      const ix = ctx.ix, own = ix.moduleOf(r.id), points = isEntry(ix, r.id) ? permanent(ix, r.id).filter((i) => i.edge.from === r.id) : [];
      points.forEach((i, n) => add(i.edge.span.line, "store", points.length > 1 ? `permanent change ${n + 1} of ${points.length}` : "permanent change"));
      for (const x of ix.usesFrom(r.id)) {
        const d = A.declarations(ix).all.get(x.to);
        if (d && d.module !== own && !["service", "stream"].includes(A.facet(d))) add(x.span.line, "accent", `${A.facet(d)} of ${d.module}`);
      }
      for (const e of A.out(ix, r.id)) if (e.kind === "publish") {
        const n = A.consumersOf(ix, e.to, e.event).length;
        add(e.span.line, "async", n ? `activates ${plural(n, "consumer")}` : "no consumer");
      }
    }),
    workspaces: [
      workspace("boundaries", "Boundaries", "", boundaryView),
      workspace("access", "Access", "", accessView),
      workspace("dependencies", "Dependencies", "Dependencies", dependencyView),
      workspace("consistency", "Consistency", "Consistency", consistencyView),
    ],
  };

  // ---- SRE ----

  const waitersOf = (ix, id) => {
    const units = ix.kindOf(id) === "container" ? new Set(ix.containers.get(id).units) : new Set([id]);
    return A.entries(ix).filter((e) => [...A.waitsFor(ix, e.routine)].some((x) => units.has(A.unitOf(ix, x))));
  };
  const own = (ix, id) => A.leaving(ix, id).filter((e) => e.class === "program");
  // The errors that one operation can cause. The errors of a service call are those that its body can cause.
  const possible = (ix, e) => list(e.raises).filter((x) => !A.isRuntime(x) && A.caused(ix, e, x) && (ix.routines.get(e.to)?.kind !== "service" || A.errorPaths(ix, e.to, x, 1).length > 0));
  const statusText = (e) => `${e.status} ${A.bare(e.error)}`;

  const traceView = (ctx, redraw) => {
    const ix = ctx.ix, all = A.entries(ix);
    if (!all.length) return [lede(ctx, "The program has no entry.")];
    const home = homes(ctx), p = profile(ctx), id = chosen(ctx, "trace", all.map((e) => e.id)), entry = all.find((e) => e.id === id);
    const j = A.journey(ix, id, home), [first, ...later] = j.groups, c = A.crossings(ix, entry, home, p.id), loops = first.rows.filter((r) => r.loop).length, overlaps = first.rows.filter((r) => r.concurrent).length, waited = first.rows.length ? first.end : 0;
    const every = Math.max(1, Math.ceil(j.length / 12)), ticks = Array.from({ length: j.length }, (_, i) => i + 1).filter((n) => (n - 1) % every === 0);
    const failing = (r) => {
      const open = r.edge ? possible(ix, r.edge) : [];
      const words = (xs, one, many) => xs.length > 0 && `${xs.map(A.bare).join(" and ")} ${xs.length > 1 ? many : one}`;
      return [words(open.filter((x) => !A.handled(r.edge, x)), "leaves", "leave"), words(open.filter((x) => A.handled(r.edge, x)), "handled", "handled")];
    };
    const remarks = (r) => filled([...failing(r), r.loop && "in a loop", r.branch && "in a branch", r.concurrent && (A.waitLine(ix, r.edge) ? `concurrent, waited for at line ${A.waitLine(ix, r.edge)}` : "concurrent"), r.recursive && "calls itself"]);
    const span = (start, end, kind, note, tone, crossing, target) => h(ctx, "div", { class: "trace-lane" }, h(ctx, "span", { class: `span${start > j.length - end ? " is-late" : ""}`, "data-kind": kind, "data-target": kind === "call" && target ? reached(ctx, target) : null, "data-tone": tone, "data-crosses": crossing, style: { "--from": start + 1, "--to": Math.max(start + 1, end) } }, h(ctx, "span", {}, note)));
    const verb = (r) => (r.absent ? "get or create " : r.kind === "create" ? "create " : r.kind === "lookup" ? "look up " : "");
    const row = (r) => h(ctx, "li", { "data-id": r.target, title: filled([`${r.target ? ix.titleOf(r.target) : r.label}, ${lines(r.span)}`, remarks(r)]) },
      h(ctx, "span", { class: "trace-label", style: { "--depth": r.depth + 1 } }, verb(r), r.kind === "publish" && r.edge.event ? eventRef(ctx, r.target, r.edge.event) : r.target ? ref(ctx, r.target) : r.label),
      span(r.start, r.end, r.edge ? Atlas.linkKind(r.kind) : "call", remarks(r), r.loop ? "warn" : null, r.crosses, r.target));
    const causeOf = (a) => a && filled([a.kind === "message" ? "message" : a.implicit ? "change" : `on ${A.eventLabel(a.event) || ix.titleOf(a.stream)}`, a.conditional && "in a branch", a.delay && `after ${a.delay}`, a.recurs && "recurs"]);
    const group = (g, i) => [h(ctx, "li", { "data-id": g.routine, class: i > 0 && "is-detached", title: ix.titleOf(g.routine) }, h(ctx, "span", { class: "trace-label" }, ref(ctx, g.routine)), span(g.start, g.end, !g.cause ? "call" : g.cause.kind === "message" ? "message" : g.cause.implicit ? "changes" : "consume", causeOf(g.cause))), g.rows.map(row)];
    return [
      lede(ctx, "Each row is one operation that can leave the calling routine. The axis is the order of the operations and not time. A loop is counted once, and every branch is included."),
      split(ctx, "trace", groupsOf(all, (e) => A.trace(ix, e.routine).length || null), id, redraw, [
        h(ctx, "h3", {}, ref(ctx, id), h(ctx, "span", { class: "count" }, waited ? plural(waited, "step in sequence", "steps in sequence") : "no remote operation")),
        entry.kind === "route" && waited > 0 && h(ctx, "p", {}, `The caller waits for ${waited === 1 ? "the first step" : `the first ${waited} steps`}.${later.length ? " Every later step follows an event or a message, so its failure does not reach the caller." : ""}`),
        facts(ctx, ["time limit", budget(ctx, entry)], ["leave the process", [c.rows.length > 0 && h(ctx, "i", { class: "sample", "data-crosses": true }), c.rows.length > 0 && " ", `${c.count}${c.repeated ? ", some in a loop" : ""} in the ${p.label.toLowerCase()} profile`, entry.kind === "route" && A.gatewayOf(ix, p.id) ? ", with the call from the gateway" : ""]], ["in a loop", loops > 0 && String(loops)], ["concurrent", overlaps > 0 && String(overlaps)]),
        (first.rows.length > 0 || later.length > 0) && h(ctx, "div", { class: "trace", style: { "--steps": j.length } }, h(ctx, "div", { class: "trace-axis" }, ticks.map((n) => h(ctx, "span", { style: { "--at": n } }, String(n)))), h(ctx, "ol", {}, j.groups.map(group))),
      ]),
    ];
  };

  const errorView = (ctx, redraw) => {
    const ix = ctx.ix, all = A.entries(ix), open = recall(ctx, "error path", "");
    const rows = all.flatMap((entry) => A.leaving(ix, entry.routine).filter((e) => e.class === "program").map((e) => ({ entry, ...e, key: `${entry.id} ${e.error}`, paths: A.errorPaths(ix, entry.routine, e.error) })));
    const origin = (p) => (p.operation === "raise" ? [ref(ctx, p.origin), " raises it"] : p.operation === "lookup" ? ["lookup of ", ref(ctx, A.unitOf(ix, p.origin))] : p.operation === "create" ? ["creation of ", ref(ctx, A.unitOf(ix, p.origin))] : ref(ctx, p.origin));
    const kinds = Object.keys(ENTRY).filter((k) => rows.some((r) => r.entry.kind === k)), handled = distinct(all.map((e) => e.routine)).flatMap((id) => A.errors(ix, id).handled).filter((x, i, xs) => xs.findIndex((y) => y.edge.id === x.edge.id && y.error === x.error) === i);
    const leaves = all.flatMap((e) => A.leaving(ix, e.routine).filter((x) => x.class === "computed").map((x) => [x.error, e.id])), computed = distinct(leaves.map((x) => x[0])).map((e) => [e, distinct(leaves.filter((x) => x[0] === e).map((x) => x[1]))]);
    const runtime = ["Unavailable!", "Cancelled!", "Unmodified!", "Unverified!", "Rejected!", "Conflict!"];
    return [
      lede(ctx, "The table lists the errors that the code of the program can cause, with the status that a route returns for each one. Select an error to see the calls that carry it."),
      h(ctx, "table", { class: "grid errors" },
        h(ctx, "thead", {}, h(ctx, "tr", {}, ["Status", "Error", "Origin", "Place"].map((x, i) => h(ctx, "th", { scope: "col", class: !i && "num" }, x)))),
        kinds.map((k) => h(ctx, "tbody", {}, h(ctx, "tr", {}, h(ctx, "th", { scope: "rowgroup", colspan: 4 }, ENTRY[k], outcome(ctx, { kind: k }) && h(ctx, "span", { class: "small" }, outcome(ctx, { kind: k })))),
          all.filter((e) => e.kind === k).map((e) => {
            const mine = rows.filter((r) => r.entry === e);
            return mine.length > 0 && [h(ctx, "tr", { class: "is-entry", "data-id": e.id }, h(ctx, "td", { colspan: 4 }, ref(ctx, e.id))), mine.map((r) => [
              h(ctx, "tr", {}, h(ctx, "td", { class: "num" }, k === "route" ? r.status : ""), h(ctx, "td", {}, h(ctx, "button", { type: "button", class: "way", "aria-pressed": String(open === r.key), click: () => { memory(ctx).set("error path", open === r.key ? "" : r.key); redraw(); } }, error(ctx, r.error, "fail"))),
                h(ctx, "td", {}, r.paths.length ? [origin(r.paths[0]), r.paths.length > 1 && ` and ${r.paths.length - 1} more`] : ""), h(ctx, "td", {}, r.paths[0] && place(ctx, r.paths[0].span))),
              open === r.key && h(ctx, "tr", { class: "is-open" }, h(ctx, "td", {}), h(ctx, "td", { colspan: 3 }, r.paths.map((p) => [p.edges.length > 0 && pathOf(ctx, p.edges), h(ctx, "p", {}, origin(p), " ", place(ctx, p.span))]))),
            ])];
          })))),
      heading(ctx, "Handled inside", handled.length || null),
      handled.length ? items(ctx, handled.map((x) => ({ id: x.at, aside: `handles ${A.bare(x.error)} of ${ix.titleOf(x.edge.to)}, ${lines(x.edge.span)}` })), 20) : h(ctx, "p", {}, "The program handles no error of its own code."),
      computed.length > 0 && [heading(ctx, "Errors of a computation", computed.length), facts(ctx, ...computed.map(([e, ids]) => [[error(ctx, e, "plain"), ` ${A.statusOf(ix, e)}`], refs(ctx, ids, 8)]))],
      heading(ctx, "Errors of the runtime"),
      h(ctx, "p", {}, "Every remote operation can also end with one of these errors: ", runtime.map((e, i) => [i ? ", " : "", error(ctx, e, "plain"), ` ${A.statusOf(ix, e)}`]), "."),
      small(ctx, "A service that may have changed something returns Unverified! in place of an error that states that nothing changed."),
    ];
  };

  const spreadView = (ctx, redraw) => {
    const ix = ctx.ix, p = profile(ctx), units = ix.model.units.filter((u) => ["service", "entity", "queries"].includes(u.kind)).map((u) => u.id), containers = list(p.containers).map((c) => c.id);
    const id = chosen(ctx, "spread", [...units, ...containers]), held = ix.kindOf(id) === "container" ? ix.containers.get(id) : null, mode = held ? "unavailable" : recall(ctx, "spread mode", "unavailable");
    const f = A.failure(ix, id, mode), failing = f.entries.filter((e) => e.errors.length), stops = f.stops, whole = f.only;
    const idle = f.entries.filter((e) => e.idle), inside = f.entries.filter((e) => e.inside);
    const premise = held
      ? { store: planned(ctx) ? "The entity store is lost. Every lookup, creation, and entity method fails." : "The database file is lost. It holds the entities and the events of the whole program, so every operation on them fails.", log: "The event log is lost. An entity method still commits, because its commit uses only the entity store.", gateway: "The gateway is lost. No client can reach a route.", run: "The process of main ends.", process: whole ? "The process ends, and every unit of the program stops with it." : `The process of ${ix.titleOf(ix.soleUnit(id) || id)} ends.` }[held.kind]
      : mode === "slow" ? `Every use of ${unitText(ctx, id)} exceeds its time limit.` : `The error Unavailable! ends every use of ${unitText(ctx, id)}.`;
    const lost = held && ["process", "run"].includes(held.kind) && [
      "The process loses the messages in its memory and the work of the calls that it executes. ",
      planned(ctx) ? "Committed changes and stored events remain. The runtime can activate a consumer again for an event that it was executing." : "Committed changes, stored events, and scheduled events remain. An event that a consumer was executing enters the quarantine of that consumer."];
    const rows = (es) => grid(ctx, "spread", [
      { id: "entry", label: "Entry", cell: (e) => ref(ctx, e.id), sort: (e) => ix.titleOf(e.id) },
      { id: "kind", label: "Start", cell: (e) => ({ route: "route", main: "main", consumer: "event", message: "message" })[e.kind], sort: (e) => e.kind },
      { id: "error", label: "Error", cell: (e) => errorsText(ctx, e.errors, "fail") },
      { id: "result", label: "Result", cell: (e) => ({ route: `status ${e.statuses.join(" or ")}`, main: "exit status 1", consumer: planned(ctx) ? "event attempted again or abandoned" : "event in quarantine", message: "message ends" })[e.kind] },
    ], es, redraw);
    const count = (x) => A.failure(ix, x).entries.filter((e) => e.errors.length || e.inside || e.idle).length || null;
    return [
      lede(ctx, "Choose a unit or a container and suppose that it fails. A call inside a branch may not execute, so an entry in the result can fail and does not have to."),
      split(ctx, "spread", [{ label: "Units", rows: units.map((u) => ({ id: u, count: count(u) })) }, ...[["Processes", true], ["Stores and gateway", false]].map(([label, process]) => ({ label, rows: containers.filter((c) => ["process", "run"].includes(ix.containers.get(c).kind) === process).map((c) => ({ id: c, text: ix.soleUnit(c) ? unitText(ctx, ix.soleUnit(c)) : ix.labelOf(c), count: count(c) })) }))], id, redraw, [
        h(ctx, "h3", {}, ref(ctx, id)),
        !held && dial(ctx, "spread mode", [{ id: "unavailable", label: "Unavailable" }, { id: "slow", label: "Over its time limit" }], mode, redraw, "Premise"),
        h(ctx, "p", {}, premise), lost && h(ctx, "p", {}, lost),
        inside.length > 0 && !whole && facts(ctx, ["stops with it", refs(ctx, inside.map((e) => e.id), 10)]),
        whole ? h(ctx, "p", {}, `All ${plural(f.entries.length, "entry", "entries")} stop: `, refs(ctx, distinct(f.entries.map((e) => e.id)), 30), ".") : [heading(ctx, "Entries that can fail", failing.length), failing.length ? [rows(failing), failing.some((e) => e.kind === "consumer") && small(ctx, outcome(ctx, { kind: "consumer" }))] : h(ctx, "p", {}, inside.length || idle.length ? "No other entry receives an error." : "No entry receives an error.")],
        stops.length > 0 && [heading(ctx, "Where the error stops", stops.length), items(ctx, stops.map((s) => ({ id: s.at, aside: s.handler ? `inside the handler of ${s.handler}, ${lines(s.edge.span)}` : `handles ${s.error}, ${lines(s.edge.span)}` })))],
        idle.length > 0 && [heading(ctx, "Consumers that receive nothing", idle.length), items(ctx, idle.map((e) => ({ kind: "consume", id: e.id }))), h(ctx, "p", {}, "Each consumer resumes at its stored position when the events are available again.")],
        f.delayed.length > 0 && [heading(ctx, "Events that wait for the log", f.delayed.length), items(ctx, f.delayed.map((n) => ({ kind: "publish", id: ix.edges[n].to, aside: lines(ix.edges[n].span) }))), h(ctx, "p", {}, "These methods commit. Their events reach the consumers after the runtime can publish them.")],
        f.stale.length > 0 && [heading(ctx, "Queries without new changes", f.stale.length), items(ctx, f.stale.map((q) => ({ kind: "changes", id: q }))), h(ctx, "p", {}, "These queries can still return the data that they hold, which can be out of date.")],
        !whole && f.missing.length > 0 && [heading(ctx, "Events that can be absent", f.missing.length), items(ctx, f.missing.map((v) => ({ kind: v.event ? "publish" : "changes", id: v.event ? A.eventId(v.stream, v.event) : A.ownerOf(ix, v.stream), aside: v.consumers.length ? `for ${v.consumers.map((c) => ix.titleOf(c)).slice(0, 2).join(", ")}${v.consumers.length > 2 ? ` and ${v.consumers.length - 2} more` : ""}` : "" })), 14)],
        f.messages.length > 0 && !whole && [heading(ctx, "Messages that are lost", f.messages.length), items(ctx, f.messages.map((n) => ({ kind: "message", id: ix.edges[n].from, aside: lines(ix.edges[n].span) })))],
      ]),
    ];
  };

  const sre = {
    id: "sre", label: "SRE", question: "What fails, how far does it spread, and what does a request wait for?",
    legend: [{ sample: "call", text: "call", title: "The caller waits for the result." }, { sample: "message", text: "message", title: "The sender does not wait and receives no result." }, { sample: "publish", text: "event", title: "The publisher does not wait for a consumer." }, { sample: "changes", text: "changes", title: "The changes of an entity reach queries and consumers later." }, { sample: "store", text: "entity" }, { sample: "query", text: "query" }],
    node(n, ctx) {
      const ix = ctx.ix, kind = ix.kindOf(n.id), entries = A.entries(ix);
      if (["container", "unit"].includes(kind) && isPart(n)) {
        const c = ix.containers.get(n.id), stored = c && ["store", "log"].includes(c.kind), f = stored || c ? A.failure(ix, n.id) : null, u = ix.units.get(n.id);
        if (u && ["stream", "changes"].includes(u.kind)) return;
        const hit = f ? f.entries.filter((e) => e.errors.length || e.inside || e.idle).length : waitersOf(ix, n.id).length;
        n.weight = entries.length ? hit / entries.length : 0;
        n.meta = c ? `${hit} of ${plural(entries.length, "entry", "entries")} depend on it` : `${hit} of ${plural(entries.length, "entry", "entries")} wait for it`;
        n.tone = "plain";
        const consumers = u ? ix.routinesOf(n.id).filter((r) => r.kind === "consumer" && own(ix, r.id).length) : [];
        if (consumers.length) n.marks.push(mark(`${plural(consumers.length, "consumer")} can fail`, "warn", "An event whose consumer fails is not processed."));
      } else if (kind === "module") {
        const hit = entries.filter((e) => [...A.waitsFor(ix, e.routine)].some((x) => ix.moduleOf(x) === n.id)).length;
        n.weight = entries.length ? hit / entries.length : 0;
        n.offer = n.keep = "";
        n.meta = `${hit} of ${plural(entries.length, "entry", "entries")} use it`;
      } else if (kind === "routine" && isPart(n)) {
        const errors = own(ix, n.id), t = isEntry(ix, n.id) ? A.trace(ix, n.id) : null;
        if (t) {
          n.meta = plural(t.length, "step in sequence", "steps in sequence");
          n.weight = Math.min(1, t.length / 12);
        }
        for (const e of errors.slice(0, 2)) n.marks.push(mark(statusText(e), ix.routines.get(n.id).kind === "service" ? "warn" : "fail"));
        if (errors.length > 2) n.marks.push(mark(`${errors.length - 2} more`, "warn"));
      }
    },
    link(l, ctx) {
      const edges = list(l.edges).map((n) => ctx.ix.edges[n]).filter(Boolean), loop = edges.some((e) => e.loop);
      if (loop && ["call", "message", "store", "query"].includes(l.kind)) {
        l.tone = "warn";
        l.note = l.note || "in a loop";
      } else if (edges.some((e) => list(e.handles).length || e.handlesAny)) l.note = l.note || "handled";
      if (edges.some((e) => e.concurrent) && !l.note) l.note = "concurrent";
    },
    inspect: inspector((id, kind, ctx) => {
      const ix = ctx.ix, all = A.entries(ix);
      const failures = (subject) => {
        const f = A.failure(ix, subject), hit = f.entries.filter((e) => e.errors.length), idle = f.entries.filter((e) => e.idle);
        return [heading(ctx, kind === "container" ? "If it is lost" : "If it is unavailable", hit.length + idle.length),
          f.only ? h(ctx, "p", {}, "Every unit of the program stops, because they share this process.") : hit.length + idle.length ? items(ctx, [...hit.map((e) => ({ id: e.id, aside: e.kind === "route" ? `status ${e.statuses.join(" or ")}` : e.kind === "consumer" ? "event not processed" : e.kind })), ...idle.map((e) => ({ kind: "consume", id: e.id, aside: "receives nothing" }))]) : h(ctx, "p", {}, "No other entry receives an error."),
          f.stops.length > 0 && facts(ctx, ["stopped by", refs(ctx, distinct(f.stops.map((s) => s.at)))]), h(ctx, "p", { class: "jumps" }, jump(ctx, "Failure spread", { workspace: "spread", selection: subject }))];
      };
      const leaves = (routine) => {
        const xs = own(ix, routine), k = ix.routines.get(routine).kind;
        return [heading(ctx, "Errors that leave", xs.length), xs.length ? items(ctx, xs.map((e) => { const p = A.errorPaths(ix, routine, e.error, 1)[0]; return { id: p ? p.origin : routine, aside: k === "service" ? statusText(e) : A.bare(e.error) }; })) : h(ctx, "p", {}, "Only an error of the runtime or of a computation can leave.")];
      };
      if (kind === "program") {
        const ranked = ix.model.units.filter((u) => ["service", "entity", "queries"].includes(u.kind)).map((u) => ({ id: u.id, n: waitersOf(ix, u.id).length })).sort((a, b) => b.n - a.n).slice(0, 6);
        return [heading(ctx, "Longest sequences"), items(ctx, all.filter((e) => e.kind !== "main").map((e) => ({ id: e.id, n: A.trace(ix, e.routine).length })).sort((a, b) => b.n - a.n).slice(0, 6).map((x) => ({ id: x.id, aside: plural(x.n, "step") }))),
          heading(ctx, "Most entries wait for"), items(ctx, ranked.map((x) => ({ id: x.id, aside: `${x.n} of ${all.length}` }))),
          h(ctx, "p", { class: "jumps" }, jump(ctx, "Errors", { workspace: "errors" }), jump(ctx, "Failure spread", { workspace: "spread" }))];
      }
      if (kind === "container") return failures(id);
      if (kind === "unit") {
        const u = ix.units.get(id);
        if (u.kind === "stream") return [facts(ctx, ["order", "events with an equal key in order, for each consumer"], ["consumers", refs(ctx, distinct(A.consumersOf(ix, id, "").map((e) => e.to)))]), h(ctx, "p", {}, "Each consumer has its own position, so a consumer that fails does not delay another one.")];
        if (u.kind === "entry") return [leaves(id), h(ctx, "p", { class: "jumps" }, jump(ctx, "Request trace", { workspace: "trace", selection: id }))];
        return [failures(id), u.kind === "queries" && h(ctx, "p", {}, planned(ctx) ? "The queries hold data that they derive from the changes of the entities, so they do not use the entity store." : "The queries read the database file directly at present."), facts(ctx, ["waited for by", refs(ctx, distinct(waitersOf(ix, id).map((e) => e.id)), 8)])];
      }
      if (kind === "routine") {
        const entry = all.find((e) => e.routine === id), r = ix.routines.get(id);
        if (!entry && !isEntry(ix, id)) return [leaves(id), facts(ctx, ["waited for by", refs(ctx, distinct(all.filter((e) => A.waitsFor(ix, e.routine).has(id)).map((e) => e.id)), 8)])];
        const t = A.trace(ix, id, homes(ctx)), crossed = entry ? A.crossings(ix, entry, homes(ctx), profile(ctx).id).count : t.crossings.length;
        return [leaves(id), entry && outcome(ctx, entry) && h(ctx, "p", {}, outcome(ctx, entry)),
          facts(ctx, ["sequence", plural(t.length, "step")], ["time limit", entry && budget(ctx, entry)], ["in a loop", refs(ctx, distinct(t.rows.filter((x) => x.loop && x.target).map((x) => x.target)))], ["leave the process", crossed > 0 && String(crossed)]),
          r.mutates && r.kind !== "entity" && h(ctx, "p", {}, "After its first change, this routine returns Unverified! in place of an error that states that nothing changed."),
          entry && h(ctx, "p", { class: "jumps" }, jump(ctx, "Request trace", { workspace: "trace", selection: id }))];
      }
      if (kind === "event") {
        const consumers = distinct(A.consumersOf(ix, ix.unitOf(id), ix.labelOf(id)).map((e) => e.to));
        return [heading(ctx, "Consumers", consumers.length), items(ctx, consumers.map((c) => ({ kind: "consume", id: c, aside: own(ix, c).map((e) => A.bare(e.error)).join(" ") }))), consumers.length > 0 && h(ctx, "p", {}, outcome(ctx, { kind: "consumer" }))];
      }
      return [];
    }),
    body: notes((ctx, r, add) => {
      const ix = ctx.ix;
      let after = false;
      for (const e of A.operations(ix, r.id)) {
        const line = e.span.line, all = possible(ix, e), handled = all.filter((x) => A.handled(e, x)), open = all.filter((x) => !A.handled(e, x) && !["OutOfRange!", "DivisionByZero!", "MissingKey!"].includes(A.bare(x)));
        if (e.loop) add(line, "warn", "in a loop");
        if (e.concurrent) add(line, "accent", A.waitLine(ix, e) ? `concurrent, waited for at line ${A.waitLine(ix, e)}` : "concurrent");
        if (open.length) add(line, "fail", `${open.map(A.bare).join(" and ")} ${open.length > 1 ? "leave" : "leaves"}`);
        if (handled.length) add(line, "good", `${handled.map(A.bare).join(" and ")} handled`);
        if (!after && isEntry(ix, r.id) && r.kind !== "main" && e.remote && A.alteredBefore(ix, e)) {
          after = true;
          add(line, "warn", "a failure keeps the earlier change");
        }
      }
    }),
    workspaces: [workspace("trace", "Request trace", "Request trace", traceView), workspace("errors", "Errors", "Errors", errorView), workspace("spread", "Failure spread", "Failure spread", spreadView)],
  };

  // ---- Infra/Ops ----

  const EFFECT = { output: "writes to standard output", sleep: "waits for a duration", clock: "reads the clock", random: "uses random values" };
  const FORM = { process: "process", gateway: "gateway", run: "single run", store: "entity store", log: "event log" };
  const plannedNote = (ctx) => planned(ctx) && note(ctx, "warn", `The ${profile(ctx).label.toLowerCase()} profile is planned. The compiler does not build this target yet, and the layout follows the current direction of the platform.`);
  const contents = (ctx, c) => {
    const ix = ctx.ix, units = drawnUnits(ix, c.id).map((u) => u.id), f = A.footprint(ix);
    if (c.kind === "store") return [`the state of ${plural(f.stores.length, "entity type")}`, units.length > 0 && [" and the streams ", refs(ctx, units)]];
    return c.kind === "gateway" ? plural(ix.model.routes.length, "route") : refs(ctx, units, 4);
  };

  const footprintView = (ctx, redraw) => {
    const ix = ctx.ix, f = A.footprint(ix), p = profile(ctx), kinds = distinct(ix.model.units.map((u) => u.kind));
    const table = (key, title, columns, rows, empty) => [heading(ctx, title, rows.length || null), rows.length ? grid(ctx, key, columns, rows, redraw) : h(ctx, "p", {}, empty)];
    return [
      lede(ctx, "The program needs these containers, endpoints, stores, and settings in order to run."), plannedNote(ctx),
      table("containers", "Containers", [
        { id: "label", label: "Container", cell: (c) => ref(ctx, c.id), sort: (c) => ix.labelOf(c.id) }, { id: "form", label: "Form", cell: (c) => c.form || FORM[c.kind], sort: (c) => c.form },
        { id: "holds", label: "Holds", cell: (c) => contents(ctx, c) }, { id: "uses", label: "Stores that it uses", cell: (c) => refs(ctx, list(c.uses)) }, { id: "scaling", label: "Scaling", cell: (c) => c.scaling, sort: (c) => c.scaling },
      ], list(p.containers)),
      table("endpoints", "Endpoints", [
        { id: "path", label: "Path", cell: (r) => h(ctx, "code", {}, r.path), sort: (r) => r.path }, { id: "routine", label: "Method", cell: (r) => ref(ctx, r.routine), sort: (r) => r.routine },
        { id: "access", label: "Access", cell: (r) => (r.external ? "external" : "internal"), sort: (r) => String(r.external) }, { id: "budget", label: "Time limit", cell: (r) => budget(ctx, { kind: "route", route: r }) },
      ], f.routes.map((r) => ({ ...r, id: r.routine })), "The program serves no route."),
      table("entities", "Entity state", [
        { id: "unit", label: "Entity", cell: (s) => ref(ctx, s.unit), sort: (s) => s.unit }, { id: "fields", label: "Fields", num: true, cell: (s) => String(s.fields.length), sort: (s) => s.fields.length }, { id: "unique", label: "Unique by", cell: (s) => s.unique.join(", "), none: "no field" },
        { id: "changes", label: "Changes go to", cell: (s) => refs(ctx, distinct(A.followers(ix).filter((x) => x.from === s.unit).map((x) => x.to))) },
      ], f.stores.map((s) => ({ ...s, id: s.unit })), "The program stores no entity."),
      table("streams", "Event streams", [
        { id: "unit", label: "Stream", cell: (s) => ref(ctx, s.unit), sort: (s) => s.unit }, { id: "events", label: "Events and keys", cell: (s) => s.events.map((v, i) => { const keys = list(v.fields).filter((x) => x.key).map((x) => x.label); return [i ? ", " : "", ref(ctx, `${s.unit}${v.label}`, v.label), keys.length > 0 && ` by ${keys.join(", ")}`]; }) },
        { id: "publishers", label: "Publishers", num: true, cell: (s) => String(s.publishers.length), sort: (s) => s.publishers.length }, { id: "consumers", label: "Consumers with their own position", cell: (s) => refs(ctx, s.consumers, 4), none: "none" },
      ], f.streams.map((s) => ({ ...s, id: s.unit })), "The program declares no stream, so it needs no event log."),
      f.schedules.length > 0 && [heading(ctx, "Scheduled events", f.schedules.length), items(ctx, f.schedules.map((e) => ({ kind: "publish", id: A.eventId(e.to, e.event), aside: filled([`after ${e.delay}`, e.recurs && "recurs"]) }))), h(ctx, "p", {}, "The runtime stores a scheduled event until its time.")],
      f.messages.length > 0 && [heading(ctx, "Messages in memory", f.messages.length), items(ctx, f.messages.map((x) => ({ kind: "message", id: x.to, aside: plural(x.edges.length, "sender") }))), h(ctx, "p", {}, "A process that ends loses its messages.")],
      f.effects.length > 0 && [heading(ctx, "Platform", f.effects.length), facts(ctx, ...f.effects.map((x) => [EFFECT[x.kind] || x.kind, refs(ctx, distinct(x.uses.map((u) => u.routine)))]))],
      table("settings", "Settings", [
        { id: "variable", label: "Variable", cell: (s) => h(ctx, "code", {}, s.variable), sort: (s) => s.variable }, { id: "default", label: "Default", num: true, cell: (s) => s.default }, { id: "meaning", label: "Meaning", cell: (s) => s.meaning },
      ], f.settings.filter((s) => !list(s.applies).length || s.applies.some((k) => kinds.includes(k)))),
    ];
  };

  // The assignment of units to processes that the reader edits, which starts from the containers of the profile.
  const assignment = (ctx) => {
    const ix = ctx.ix, key = `assignment ${profile(ctx).id}`;
    if (!memory(ctx).has(key)) {
      const home = homes(ctx), names = distinct(A.placeable(ix).map(home));
      memory(ctx).set(key, { of: new Map(A.placeable(ix).map((u) => [u, names.indexOf(home(u))])), count: names.length });
    }
    return memory(ctx).get(key);
  };
  const tidy = (a) => {
    const used = distinct([...a.of.values()]);
    for (const [u, n] of a.of) a.of.set(u, used.indexOf(n));
    a.count = used.length;
  };

  const placementView = (ctx, redraw) => {
    const ix = ctx.ix, units = A.placeable(ix), a = assignment(ctx), home = (u) => (a.of.has(u) ? String(a.of.get(u)) : ""), result = A.placement(ix, home), alone = A.separations(ix), columns = Array.from({ length: a.count }, (_, i) => i);
    const crossing = (u) => result.crossing.filter((r) => r.from === u || r.to === u), set = (f) => () => { f(); redraw(); };
    const label = { call: "call", message: "message", change: "change" };
    const text = (u) => {
      const xs = crossing(u), n = (t) => xs.filter((r) => r.type === t).length;
      if (xs.length) return filled([n("call") && plural(n("call"), "call"), n("message") && plural(n("message"), "message"), n("change") && plural(n("change"), "flow of changes", "flows of changes")]) + " cross";
      return a.count < 2 ? `${plural(alone.get(u).calls, "call")} would cross if it ran alone` : "nothing crosses";
    };
    const entries = A.entries(ix).map((e) => ({ ...e, ...A.crossings(ix, e, home) })).filter((e) => e.count);
    return [
      lede(ctx, "Assign each unit to a process. The page counts the calls, messages, and changes of entities that then cross processes. A module does not limit the assignment, and an assignment does not configure a deployment."), plannedNote(ctx),
      h(ctx, "div", { class: "controls" },
        h(ctx, "p", { class: "total" }, `${plural(result.calls, "call")}, ${plural(result.messages, "message")}, and ${plural(result.changes, "flow of changes", "flows of changes")} cross ${plural(a.count, "process", "processes")}.`),
        h(ctx, "button", { class: "key", type: "button", click: set(() => { a.count++; }), disabled: a.count > new Set(a.of.values()).size }, "Add a process"),
        h(ctx, "button", { class: "key", type: "button", click: set(() => { for (const u of units) a.of.set(u, 0); a.count = 1; }) }, "One process"),
        h(ctx, "button", { class: "key", type: "button", click: set(() => memory(ctx).delete(`assignment ${profile(ctx).id}`)) }, `Reset to ${profile(ctx).label.toLowerCase()}`)),
      h(ctx, "div", { class: "placement", style: { "--cell": `${Math.max(26, Math.min(70, Math.floor(400 / a.count)))}px` } },
        h(ctx, "header", {}, h(ctx, "span", {}), h(ctx, "div", {}, columns.map((n) => h(ctx, "span", {}, String(n + 1)))), h(ctx, "span", {})),
        h(ctx, "ul", {}, units.map((u) => h(ctx, "li", { "data-id": u }, h(ctx, "span", {}, ref(ctx, u)),
          h(ctx, "div", { class: "rail", role: "radiogroup", "aria-label": ix.titleOf(u) }, columns.map((n) => h(ctx, "button", { type: "button", role: "radio", "aria-checked": String(a.of.get(u) === n), "aria-label": `Process ${n + 1}`, click: set(() => a.of.set(u, n)) }))),
          h(ctx, "span", {}, text(u)))))),
      small(ctx, "A stream stays outside the assignment, because it is independent of the processes that publish to it and consume from it. Each entity instance has one writer in every assignment."),
      result.pairs.length > 0 && [heading(ctx, "What crosses", result.pairs.length), grid(ctx, "crossing", [
        { id: "from", label: "From", cell: (r) => ref(ctx, r.from), sort: (r) => r.from }, { id: "to", label: "To", cell: (r) => ref(ctx, r.to), sort: (r) => r.to },
        { id: "type", label: "Kind", cell: (r) => label[r.type], sort: (r) => r.type }, { id: "count", label: "Places", num: true, cell: (r) => String(r.edges.length), sort: (r) => r.edges.length }, { id: "loop", label: "Repeats", cell: (r) => r.loop && "in a loop" },
        { id: "merge", label: "", cell: (r) => h(ctx, "button", { class: "jump", type: "button", click: set(() => { const to = a.of.get(r.from), from = a.of.get(r.to); for (const [u, n] of a.of) if (n === from) a.of.set(u, to); tidy(a); }) }, "Join the processes") },
      ], result.pairs, redraw)],
      entries.length > 0 && [heading(ctx, "Entries with calls that cross", entries.length), grid(ctx, "crossing entries", [
        { id: "entry", label: "Entry", cell: (e) => ref(ctx, e.id), sort: (e) => e.id }, { id: "count", label: "Calls that cross", num: true, cell: (e) => String(e.count), sort: (e) => e.count }, { id: "needed", label: "Processes that it needs", num: true, cell: (e) => String(e.needed.length), sort: (e) => e.needed.length }, { id: "loop", label: "Repeats", cell: (e) => e.repeated && "some in a loop" },
      ], entries, redraw)],
    ];
  };

  const profileView = (ctx) => {
    const ix = ctx.ix, profiles = ix.model.profiles.map((p) => ({ label: p.label, planned: !p.available, home: A.processes(ix, p.id), id: p.id, containers: list(p.containers) })), a = memory(ctx).get(`assignment ${profile(ctx).id}`);
    if (a) profiles.push({ label: "your placement", home: (u) => (a.of.has(u) ? String(a.of.get(u)) : ""), own: a.count });
    const count = (p, ...kinds) => (p.containers ? p.containers.filter((c) => kinds.includes(c.kind)).length : null), what = profiles.map((p) => A.placement(ix, p.home));
    const cross = profiles.map((p) => new Map(A.entries(ix).map((e) => [`${e.kind} ${e.id}`, A.crossings(ix, e, p.home, p.id)])));
    const row = (label, value) => h(ctx, "tr", {}, h(ctx, "td", {}, label), profiles.map((p, i) => { const v = value(p, i); return h(ctx, "td", { class: `num${v == null || v === 0 ? " is-gap" : ""}` }, v == null ? "" : String(v)); }));
    const group = (label) => h(ctx, "tr", {}, h(ctx, "th", { scope: "rowgroup", colspan: profiles.length + 1 }, label));
    return [
      lede(ctx, "A profile does not change the results of the program. It changes which calls cross a process, which containers an entry needs, and what an operator runs. The compiler builds the monolith, and the other profiles are planned."),
      h(ctx, "table", { class: "grid compare" },
        h(ctx, "thead", {}, h(ctx, "tr", {}, h(ctx, "th", {}), profiles.map((p) => h(ctx, "th", { scope: "col", class: "num" }, p.label, p.planned && h(ctx, "span", { class: "small" }, " planned"))))),
        h(ctx, "tbody", {}, group("Containers"), row("processes", (p) => p.own || count(p, "process", "run")), row("gateway", (p) => count(p, "gateway")), row("entity store", (p) => count(p, "store")), row("event log", (p) => count(p, "log")), row("containers with scaling", (p) => (p.containers ? p.containers.filter((c) => c.scaling && !/one writer/.test(c.scaling)).length : null))),
        h(ctx, "tbody", {}, group("What crosses, by place in the source"), row("calls", (p, i) => what[i].calls), row("messages", (p, i) => what[i].messages), row("events, published and delivered", (p) => (p.containers ? A.eventsCrossing(ix, p.id) : null)), row("changes of entities", (p, i) => what[i].changes)),
        h(ctx, "tbody", {}, group("Calls that cross for one execution of an entry"), A.entries(ix).map((e) => row(ref(ctx, e.id), (p, i) => cross[i].get(`${e.kind} ${e.id}`).count))),
        h(ctx, "tbody", {}, group("Containers that an entry needs before it ends"), A.entries(ix).map((e) => row(ref(ctx, e.id), (p, i) => cross[i].get(`${e.kind} ${e.id}`).needed.length)))),
      small(ctx, "The monolith keeps its entities and its events in one database file. A call from a route counts the call from the gateway when the profile has one. A loop and a branch are counted once."),
    ];
  };

  const ops = {
    id: "ops", label: "Infra/Ops", question: "What does the program need in order to run, and where can it be divided?",
    legend: [{ sample: "call", text: "call" }, { sample: "message", text: "message", title: "A message is held in the memory of its process." }, { sample: "publish", text: "event" }, { sample: "changes", text: "changes" }, { sample: "store", text: "entity" }, { sample: "query", text: "query" }],
    node(n, ctx) {
      const ix = ctx.ix, kind = ix.kindOf(n.id), f = A.footprint(ix);
      if (!isPart(n)) return;
      if (kind === "container") {
        const c = ix.containers.get(n.id), units = drawnUnits(ix, n.id);
        n.meta = c.form || FORM[c.kind];
        if (c.scaling) n.marks.push(mark(c.scaling, "plain"));
        if (c.kind === "store") n.marks.push(mark(plural(f.stores.length, "entity type"), "store"));
        if (c.kind === "log" || (c.kind === "store" && units.length)) n.marks.push(mark(plural(units.length, "event stream"), "async"));
        if (c.kind === "gateway" || (c.kind === "process" && !ix.containersOf(ctx.profile).some((x) => x.kind === "gateway") && f.routes.length)) n.marks.push(mark(plural(f.routes.length, "route"), "accent"));
        n.weight = ix.model.units.length ? units.length / ix.model.units.length : 0;
      } else if (kind === "unit") {
        const u = ix.units.get(n.id), most = Math.max(1, ...[...A.separations(ix).values()].map((x) => x.calls)), store = f.stores.find((s) => s.unit === n.id), stream = f.streams.find((s) => s.unit === n.id), served = f.routes.filter((r) => A.unitOf(ix, r.routine) === n.id);
        n.weight = (A.separations(ix).get(n.id)?.calls || 0) / most;
        if (store) n.meta = store.unique.length ? `unique by ${store.unique.join(", ")}` : `${plural(store.fields.length, "field")}`;
        if (stream) n.meta = `${plural(stream.events.length, "event")}, ${plural(stream.consumers.length, "position")}`;
        if (u.kind === "service" && served.length) n.marks.push(mark(plural(served.length, "route"), "accent"));
        const timed = f.schedules.filter((e) => e.to === n.id);
        if (timed.length) n.marks.push(mark(`${plural(timed.length, "scheduled event")}`, "async"));
      } else if (kind === "module") {
        const units = drawnUnits(ix, n.id), has = (k) => units.filter((u) => u.kind === k).length;
        n.offer = n.keep = "";
        n.meta = filled([has("entity") && plural(has("entity"), "entity type"), has("stream") && plural(has("stream"), "stream"), has("service") && plural(has("service"), "service")]) || n.meta;
      } else if (kind === "routine") {
        const r = ix.routines.get(n.id), effects = distinct(list(r.effects).map((x) => x.kind)), route = f.routes.find((x) => x.routine === n.id);
        if (route) n.marks.push(mark(route.external ? "external route" : "internal route", "accent", route.path));
        for (const x of effects) n.marks.push(mark({ output: "output", sleep: "waits", clock: "clock", random: "random values" }[x] || x));
      }
    },
    link(l, ctx) {
      const ix = ctx.ix, home = homes(ctx);
      if (ix.kindOf(l.from) !== "unit" || ix.kindOf(l.to) !== "unit" || !["call", "message", "store", "query", "changes"].includes(l.kind)) return;
      if (A.crosses(home, l.from, l.to)) l.weight = Math.min(1, l.count / 12);
    },
    inspect: inspector((id, kind, ctx) => {
      const ix = ctx.ix, f = A.footprint(ix), p = profile(ctx);
      const divided = (unit) => {
        const s = A.separations(ix).get(unit);
        return s && [heading(ctx, "If it ran alone"), facts(ctx, ["calls", String(s.calls)], ["messages", s.messages > 0 && String(s.messages)], ["changes", s.changes > 0 && plural(s.changes, "flow")]), items(ctx, s.pairs.slice(0, 6).map((x) => ({ kind: x.type === "change" ? "changes" : x.type, id: x.from === unit ? x.to : x.from, aside: `${x.edges.length}${x.loop ? ", in a loop" : ""}` })))];
      };
      if (kind === "program") {
        return [plannedNote(ctx), heading(ctx, `${p.label} containers`, list(p.containers).length), items(ctx, list(p.containers).map((c) => ({ id: c.id, aside: c.form || FORM[c.kind] })), 16),
          facts(ctx, ["routes", String(f.routes.length)], ["entity types", String(f.stores.length)], ["event streams", String(f.streams.length)], ["scheduled events", f.schedules.length > 0 && String(f.schedules.length)]),
          h(ctx, "p", { class: "jumps" }, jump(ctx, "Footprint", { workspace: "footprint" }), jump(ctx, "Profiles", { workspace: "profiles" }))];
      }
      if (kind === "container") {
        const held = A.containerOf(ix, id), c = held.container;
        const links = ix.links("containers", "", held.profile.id).filter((l) => l.from === id || l.to === id);
        return [facts(ctx, ["form", c.form || FORM[c.kind]], ["scaling", c.scaling], ["holds", contents(ctx, c)], ["uses", refs(ctx, list(c.uses))]),
          links.length > 0 && [heading(ctx, "Connections", links.length), items(ctx, links.map((l) => ({ kind: l.kind, id: l.from === id ? l.to : l.from, aside: l.from === id ? "to" : "from" })))],
          !held.profile.available && note(ctx, "warn", "This container is planned. The compiler does not build this target yet.")];
      }
      if (kind === "unit") {
        const u = ix.units.get(id), store = f.stores.find((s) => s.unit === A.ownerOf(ix, id)), stream = f.streams.find((s) => s.unit === id), at = ix.containerOf(id, p.id), served = f.routes.filter((r) => A.unitOf(ix, r.routine) === id);
        const settings = f.settings.filter((s) => list(s.applies).includes(u.kind));
        return [facts(ctx, ["runs in", at && ref(ctx, at)]),
          store && [facts(ctx, ["unique by", store.unique.join(", ") || "no field"], ["stores", fields(store.fields)], ["changes go to", refs(ctx, distinct(A.followers(ix).filter((x) => x.from === store.unit).map((x) => x.routine)))]), h(ctx, "p", {}, "Each instance has one writer in every profile. Its change stream is a part of the entity and needs no provision.")],
          stream && [heading(ctx, "Consumers", stream.consumers.length), items(ctx, stream.consumers.map((c) => ({ kind: "consume", id: c, aside: "own position" }))), facts(ctx, ["keys", distinct(stream.events.flatMap((v) => list(v.fields).filter((x) => x.key).map((x) => x.label))).join(", ")], ["scheduled", refs(ctx, f.schedules.filter((e) => e.to === id).map((e) => A.eventId(e.to, e.event)))]), h(ctx, "p", {}, planned(ctx) ? "The event log holds this stream, independent of the other streams." : "The database file holds this stream.")],
          u.kind === "queries" && [facts(ctx, ["changes from", refs(ctx, distinct(A.followers(ix).filter((x) => x.to === id).map((x) => x.from)))]), h(ctx, "p", {}, planned(ctx) ? "The queries hold data that they derive from the changes of these entities." : "The queries read the database file directly at present.")],
          served.length > 0 && [heading(ctx, "Routes", served.length), items(ctx, served.map((r) => ({ id: r.routine, aside: r.external ? "external" : "internal" })))],
          divided(id), settings.length > 0 && [heading(ctx, "Settings", settings.length), items(ctx, settings.map((s) => ({ text: h(ctx, "code", { title: s.meaning }, s.variable), aside: s.default })))]];
      }
      if (kind === "routine") {
        const r = ix.routines.get(id), entry = A.entries(ix).find((e) => e.routine === id), route = f.routes.find((x) => x.routine === id), c = entry && A.crossings(ix, entry, homes(ctx), p.id);
        return [facts(ctx, ["path", route && h(ctx, "code", {}, route.path)], ["access", route && (route.external ? "external" : "internal")], ["time limit", entry && budget(ctx, entry)], ["calls that cross", c && String(c.count)], ["needs", c && refs(ctx, c.needed)], ["platform", distinct(list(r.effects).map((x) => EFFECT[x.kind] || x.kind)).join(", ")], ["changes from", r.kind === "query" && refs(ctx, [...A.sources(ix, id)])]),
          r.kind === "query" && !planned(ctx) && h(ctx, "p", {}, "The query reads the database file directly at present.")];
      }
      if (kind === "event") {
        const v = ix.events.get(id), timed = f.schedules.filter((e) => A.eventId(e.to, e.event) === id);
        return [facts(ctx, ["key", list(v.fields).filter((x) => x.key).map((x) => x.label).join(", ") || "none"], ["carries", fields(v.fields)], ["scheduled", timed.map((e) => filled([`after ${e.delay}`, e.recurs && "recurs", lines(e.span)])).join("; ")])];
      }
      return [];
    }),
    body: notes((ctx, r, add) => {
      const ix = ctx.ix, home = homes(ctx);
      for (const e of A.operations(ix, r.id)) {
        if (A.crosses(home, r.unit, A.unitOf(ix, e.to))) add(e.span.line, "accent", `leaves the process for ${ix.labelOf(ix.containerOf(A.unitOf(ix, e.to), profile(ctx).id))}`);
        if (e.delay) add(e.span.line, "async", `stored until its time, after ${e.delay}`);
        if (e.kind === "message") add(e.span.line, "warn", "held in memory until it executes");
        if (A.isCommit(ix, e) && e.kind !== "publish") add(e.span.line, "store", "writes to the store");
      }
      for (const x of list(r.effects)) add(x.span.line, "plain", EFFECT[x.kind] || x.kind);
    }),
    workspaces: [workspace("footprint", "Footprint", "Footprint", footprintView), workspace("placement", "Placement", "Placement", placementView), workspace("profiles", "Profiles", "Profiles", profileView)],
  };

  Atlas.lenses = [architect, sre, ops];
})();
