// Follows one request through the source with the inputs of the caller and reports the steps that it reaches.
// A value that the source does not determine is unknown, and an unknown condition takes the longest branch that does not leave the routine.
(() => {
  "use strict";
  const A = Atlas.analysis, list = (x) => x || [];
  class Raised extends Error { constructor(label) { super(label); this.label = label; } }
  class Unsupported extends Error {}
  class Decimal { constructor(text) { this.text = text; this.n = Number(text); } }
  const LEAVE = { ret: true }, bare = (name) => name.replace(/^.*::/, "");
  const errorOf = (label) => (/([A-Za-z]\w*!)/.exec(label) || [""])[0], number = (v) => (v instanceof Decimal ? v.n : typeof v === "number" ? v : undefined);
  const isObject = (v) => !!v && typeof v === "object" && !(v instanceof Decimal) && !!v.fields;

  const show = (v, deep = 0) => {
    if (v === undefined) return "?";
    if (typeof v === "string") return JSON.stringify(v);
    if (v instanceof Decimal) return v.text;
    if (isObject(v)) return deep ? v.type : `${v.type} { ${Object.entries(v.fields).filter(([, x]) => x !== undefined).map(([k, x]) => `${k}: ${show(x, 1)}`).join(", ")} }`;
    return String(v);
  };
  const plain = (v) => (typeof v === "string" ? v : show(v, 1));

  // ---- Expressions ----
  const TOKEN = /\s+|\/\/[^\n]*|\\\n|(f?"(?:[^"\\]|\\.)*")|(\d+(?:\.\d+)?)|((?:[A-Za-z_]\w*::)?[$@%]?[A-Za-z_]\w*(?:~>[A-Za-z_]\w*)?[!#]?(?![=]))|(==|!=|<=|>=|=>|[-+*/<>()[\]{},:.])/y;
  const scan = (text) => {
    const out = [];
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < text.length) {
      const m = TOKEN.exec(text);
      if (!m) throw new Unsupported();
      const [, string, digits, word, sign] = m;
      if (string !== undefined) out.push({ k: "s", v: string });
      else if (digits !== undefined) out.push({ k: "n", v: digits });
      else if (word !== undefined) out.push({ k: "w", v: word });
      else if (sign !== undefined) out.push({ k: sign, v: sign });
    }
    return out;
  };
  // `act` performs the calls, the creations, and the lookups of an expression.
  const evaluate = (text, env, act) => {
    const tokens = scan(text);
    let at = 0;
    const is = (k) => at < tokens.length && (tokens[at].k === k || (tokens[at].k === "w" && tokens[at].v === k)), take = (k) => { if (!is(k)) throw new Unsupported(); return tokens[at++]; }, maybe = (k) => is(k) && !!tokens[at++];
    const fields = (close) => {
      const out = {}, order = [];
      while (!is(close)) {
        const word = tokens[at], labelled = word && word.k === "w" && tokens[at + 1] && tokens[at + 1].k === ":";
        if (labelled) at += 2;
        const v = either();
        out[labelled ? word.v : word && word.k === "w" && /^[a-z]\w*$/.test(word.v) && tokens[at - 1] === word ? word.v : order.length] = v;
        order.push(v);
        if (!maybe(",")) break;
      }
      take(close);
      return { fields: out, order };
    };
    const literal = (raw) => {
      if (raw[0] !== "f") { try { return JSON.parse(raw); } catch { throw new Unsupported(); } }
      const body = raw.slice(2, -1);
      return body.replace(/\{([^{}]*)\}/g, (_, inner) => { let v; try { v = evaluate(inner, env, act); } catch (e) { if (e instanceof Raised) throw e; } return v === undefined ? "?" : plain(v); }).replace(/\\n/g, "\n").replace(/\\"/g, '"');
    };
    const primary = () => {
      const t = tokens[at++];
      if (!t) throw new Unsupported();
      if (t.k === "s") return literal(t.v);
      if (t.k === "n") return t.v.includes(".") ? new Decimal(t.v) : Number(t.v);
      if (t.k === "(") { const v = either(); take(")"); return v; }
      if (t.k !== "w") throw new Unsupported();
      if (t.v === "true" || t.v === "false") return t.v === "true";
      if (t.v === "not") { const v = primary(); return v === undefined ? undefined : !v; }
      if (t.v === "create") { const type = take("w").v; take("{"); const got = fields("}"); return act.create(type, got.fields); }
      if (/!$/.test(t.v)) { if (maybe("{")) fields("}"); throw new Raised(bare(t.v)); }
      const type = bare(t.v);
      if (type[0] === "$" && maybe("[")) { const got = fields("]").fields; if (maybe("else")) return act.ensure(type, got, primary); return act.lookup(type, got); }
      if (/^[$@%]/.test(type)) return { type, still: true };
      if (/^[A-Z]/.test(type)) { if (maybe("{")) return { type, fields: fields("}").fields }; if (maybe("(")) { const got = fields(")").order; return got.length === 1 ? got[0] : undefined; } return { type, still: true }; }
      if (maybe("(")) { const got = fields(")").order; return act.call(type, null, got); }
      if (env.has(t.v)) return env.get(t.v);
      if (env.has("self") && isObject(env.get("self")) && t.v in env.get("self").fields) return env.get("self").fields[t.v];
      return undefined;
    };
    const postfix = () => {
      let v = primary();
      while (is(".")) {
        at++;
        const word = take("w").v;
        if (maybe("(")) v = act.call(word, v, fields(")").order);
        else v = v && v.still ? `${v.type}.${word}` : isObject(v) ? v.fields[word] : undefined;
      }
      return v && v.still ? undefined : v;
    };
    const product = () => { let v = postfix(); while (is("*") || is("/")) { const op = tokens[at++].k, b = postfix(); v = op === "*" && Number.isInteger(v) && Number.isInteger(b) ? v * b : undefined; } return v; };
    const sum = () => { let v = product(); while (is("+") || is("-")) { const op = tokens[at++].k, b = product(); v = Number.isInteger(v) && Number.isInteger(b) ? (op === "+" ? v + b : v - b) : op === "+" && typeof v === "string" && typeof b === "string" ? v + b : undefined; } return v; };
    const relation = () => {
      const a = sum(), op = ["==", "!=", "<=", ">=", "<", ">"].find((k) => is(k));
      if (!op) return a;
      at++;
      const b = sum(), x = number(a), y = number(b);
      if (a === undefined || b === undefined || isObject(a) || isObject(b)) return undefined;
      if (op === "==" || op === "!=") return ((x !== undefined ? x === y : a === b) === (op === "=="));
      if (x === undefined || y === undefined) return undefined;
      return op === "<" ? x < y : op === ">" ? x > y : op === "<=" ? x <= y : x >= y;
    };
    const both = () => { let v = relation(); while (maybe("and")) { const b = relation(); v = v === false || b === false ? false : v === undefined || b === undefined ? undefined : true; } return v; };
    const either = () => { let v = both(); while (maybe("or")) { const b = both(); v = v === true || b === true ? true : v === undefined || b === undefined ? undefined : false; } return v; };
    const v = either();
    if (at < tokens.length) throw new Unsupported();
    return v;
  };

  // ---- Inputs ----
  const SAMPLE = { name: "Ada", email: "ada@example.com", owner: "ada", customer: "ada", member: "ada", from: "ada", to: "bob", item: "widget", seat: "A1" };
  // The input that a parameter accepts: text, a number, a truth value, a member of an enumeration, or nothing that a caller can type here.
  const inputOf = (ix, param) => {
    let type = bare(param.type);
    for (let k = 0; k < 8; k++) {
      const t = ix.model.modules.flatMap((m) => m.types).find((t) => t.label === type);
      if (!t) break;
      if (t.kind === "enum" && list(t.members).length) return { kind: "choice", options: t.members, type, sample: t.members[0] };
      if (t.kind !== "distinct" || !list(t.members).length) break;
      type = bare(t.members[0]);
    }
    if (type === "String") return { kind: "text", sample: SAMPLE[param.label] || param.label };
    if (type === "Int") return { kind: "int", sample: "1" };
    if (type === "Decimal") return { kind: "decimal", sample: "10.00" };
    if (type === "Bool") return { kind: "choice", options: ["true", "false"], sample: "true" };
    return { kind: "none", sample: "" };
  };
  const valueOf = (input, text) => {
    if (input.kind === "text") return text;
    if (input.kind === "int") return /^-?\d+$/.test(text) ? Number(text) : undefined;
    if (input.kind === "decimal") return /^-?\d+(\.\d+)?$/.test(text) ? new Decimal(text) : undefined;
    if (input.kind === "choice") return text === "true" || text === "false" ? text === "true" : `${input.type}.${bare(text).replace(/^.*\./, "")}`;
    return undefined;
  };

  // ---- The run ----
  const bytes = new WeakMap(), decoder = new TextDecoder();
  const sourceOf = (ix, span) => { const f = ix.model.files[span.file]; if (!bytes.has(f)) bytes.set(f, new TextEncoder().encode(f.text)); return decoder.decode(bytes.get(f).slice(span.start, span.end)); };
  const size = (steps) => list(steps).reduce((n, s) => n + s.edges.length + size(list(s.arms).flatMap((a) => a.steps)), 0);

  // `args` are the values of the parameters, `stored` holds the instances that earlier calls created, and `choice` replaces the outcome of one branch.
  const follow = (ix, weave, section, { args = [], stored = new Map(), choice = null } = {}) => {
    const steps = weave.steps.filter((s) => s.section === section), at = new Map(), taken = new Map(), choices = [], active = new Set(), events = [], messages = [], commits = new Map(), chosen = (key) => (choice ? [choice, ...list(choice.also)].find((c) => c.key === key) : undefined);
    let spared = false;
    let store = new Map([...stored].map(([k, v]) => [k, [...v]])), doomed = null, work = 0, here = steps[0].i;
    for (const s of steps) for (const e of s.edges) { if (!at.has(e.id)) at.set(e.id, []); at.get(e.id).push(s); }
    const edgesIn = (list2) => list2.flatMap((s) => [...s.edges, ...edgesIn(list(s.arms).flatMap((a) => a.steps))]);
    const entityOf = (type, edge) => (edge ? ix.unitOf(edge.to) : (ix.model.units.find((u) => u.kind === "entity" && u.label === type) || {}).id);
    // A relation has one step for each caller that reaches it, so the running caller decides which step is taken.
    const stepOf = (e) => (at.get(e.id) || []).find((s) => s.cause === here || s.cause < 0);
    const within = (step, work2) => { const before = here; here = step; try { return work2(); } finally { here = before; } };
    const visit = (e, text) => { const s = stepOf(e); if (s && !taken.has(s.i)) taken.set(s.i, { text, edge: e }); return s; };
    const commit = (entity, s) => { if (s && !commits.has(entity)) commits.set(entity, s.i); };
    const readAll = (id, seen = new Set()) => { if (seen.has(id)) return; seen.add(id); for (const e of A.out(ix, id)) if (["read", "query"].includes(e.kind)) { const s = visit(e, ""); within(s ? s.i : here, () => readAll(e.to, seen)); } };

    const perform = (e, values, self) => {
      const last = doomed && doomed.edge === e.id ? doomed.label : "";
      if (last) doomed = null;
      const given = values ? values.map((v) => show(v, 1)).join(", ") : null, call = (title) => (given === null ? title : `${title}(${given})`);
      if (e.kind === "message") { visit(e, call(ix.titleOf(e.to))); messages.push({ to: e.to, values, by: stepOf(e) }); return undefined; }
      if (e.kind === "query") { const s = visit(e, call(ix.titleOf(e.to))); if (s) within(s.i, () => readAll(e.to)); return undefined; }
      if (e.kind !== "call") { visit(e, ""); return undefined; }
      const s = visit(e, call(ix.titleOf(e.to))), r = ix.routines.get(e.to), entity = r && r.kind === "entity" ? r.unit : "";
      if (last) { if (s) taken.get(s.i).failed = last; throw new Raised(last); }
      if (!r || active.has(e.to)) return undefined;
      const mark = events.length, before = new Map([...store].map(([k, v]) => [k, [...v]]));
      try {
        const v = s ? within(s.known ? -2 - s.i : s.i, () => run(e.to, values, self)) : run(e.to, values, self);
        if (entity && A.writes(ix, e.to)) commit(entity, s);
        return v;
      } catch (x) {
        if (x instanceof Raised) {
          if (s) taken.get(s.i).failed = x.label;
          if (entity) { for (const q of events.splice(mark)) if (q.lit) taken.delete(q.step); store = before; }
        }
        throw x;
      }
    };
    const actions = (edges, used, env) => {
      const next = (test) => { const e = edges.find((e) => !used.has(e.id) && test(e)); if (e) used.add(e.id); return e; };
      const shield = (e, make) => { if (e && doomed && doomed.edge === e.id) { const { label } = doomed; doomed = null; const s = visit(e, ""); if (s) taken.get(s.i).failed = label; throw new Raised(label); } return make(); };
      const find = (type, keys) => (store.get(entityOf(type)) || []).find((o) => Object.entries(keys).every(([k, v]) => v !== undefined && number(v) !== undefined ? number(o.fields[k]) === number(v) : v !== undefined && o.fields[k] === v));
      const create = (type, given) => {
        const e = next((e) => e.kind === "create"), id = entityOf(type, e), unit = ix.units.get(id);
        return shield(e, () => {
          const made = { type, fields: { ...given } };
          const s = e && visit(e, `create ${show(made)}`);
          for (const f of list(unit && unit.fields)) if (!spared && f.unique && made.fields[f.label] !== undefined && find(type, { [f.label]: made.fields[f.label] })) { if (s) taken.get(s.i).failed = "Duplicate!"; throw new Raised("Duplicate!"); }
          if (!store.has(id)) store.set(id, []);
          store.get(id).push(made);
          if (s && s.commit) commit(id, s);
          return made;
        });
      };
      const lookup = (type, keys) => { const e = next((e) => e.kind === "lookup"); return shield(e, () => { if (e) visit(e, `find ${type}[${Object.entries(keys).map(([k, v]) => `${k}: ${show(v, 1)}`).join(", ")}]`); return find(type, keys) || { type, fields: { ...keys } }; }); };
      return {
        create, lookup,
        ensure(type, keys, make) {
          const e = next((e) => e.kind === "lookup"), known = find(type, keys);
          if (e) visit(e, `find ${type}[${Object.entries(keys).map(([k, v]) => `${k}: ${show(v, 1)}`).join(", ")}]`);
          const made = known ? null : make();
          if (made && made.fields) made.fields = { ...keys, ...made.fields };
          // The operation has one step, which belongs to its create edge. The step states what the operation did.
          const c = edges.find((x) => x.kind === "create"), s = c && stepOf(c);
          if (known && c && !used.has(c.id)) { used.add(c.id); visit(c, `find ${type}[${Object.entries(keys).map(([k, v]) => `${k}: ${show(v, 1)}`).join(", ")}]`); }
          else if (made && made.fields && s && taken.has(s.i)) taken.get(s.i).text = `create ${show(made)}`;
          return known || made || undefined;
        },
        call(method, receiver, values) {
          const e = next((e) => ["call", "query", "message"].includes(e.kind) && bare(ix.labelOf(e.to)).replace(/^.*\./, "").replace(/\(\)$/, "") === method);
          return e ? perform(e, values, receiver && !receiver.still ? receiver : null) : undefined;
        },
      };
    };
    // Evaluates one expression and then performs the relations that the evaluation did not reach.
    const value = (text, env, edges, used = new Set()) => {
      let v;
      try { v = evaluate(text, env, actions(edges, used, env)); } catch (x) { if (x instanceof Raised) throw x; if (!(x instanceof Unsupported)) throw x; }
      for (const e of edges) if (!used.has(e.id)) { used.add(e.id); if (doomed && doomed.edge === e.id && e.kind !== "call") { const { label } = doomed; doomed = null; const s = visit(e, ""); if (s) taken.get(s.i).failed = label; throw new Raised(label); } perform(e, null, null); if (e.kind === "create" && stepOf(e) && stepOf(e).commit) commit(ix.unitOf(e.to), stepOf(e)); }
      return v;
    };
    const statement = (st, env) => {
      const text = sourceOf(ix, st.span).trim(), edges = st.edges.map((id) => ix.model.edges[id]);
      if (st.kind === "publish") {
        const e = edges.find((e) => e.kind === "publish"), body = /\{([\s\S]*)\}\s*$/.exec(text);
        const unit = e && ix.units.get(ix.unitOf(e.to)), event = e && list(unit && unit.events).find((v) => v.label === e.event.replace(/^~>/, ""));
        let fields = {};
        if (body && event) { try { const got = evaluate(`Event {${body[1]}}`, env, actions(edges.filter((x) => x !== e), new Set(), env)); list(event.fields).forEach((f, i) => { fields[f.label] = f.label in got.fields ? got.fields[f.label] : got.fields[i]; }); } catch (x) { if (x instanceof Raised) throw x; } }
        for (const x of edges) if (x !== e && !at.has(x.id)) perform(x, null, null);
        if (!e) return undefined;
        const payload = { type: event ? event.label : "", event: event ? event.label : "", fields };
        const s = visit(e, `${ix.titleOf(e.to)}${show(payload)}`);
        events.push({ step: s ? s.i : here < 0 ? -2 - here : here, lit: !!s, stream: e.to, event: e.event, payload });
        return undefined;
      }
      if (st.kind === "return") { const rest = text.replace(/^return\b\s*/, ""); const v = rest ? value(rest, env, edges) : undefined; throw Object.assign(Object.create(LEAVE), { value: v }); }
      if (st.kind === "break" || st.kind === "continue") throw Object.assign(Object.create(LEAVE), { loop: true });
      const field = /^self\.(\w+)\s*([-+]?)=(?!=)\s*([\s\S]+)$/.exec(text);
      if (field) {
        const v = value(field[3], env, edges), self = env.get("self");
        if (isObject(self)) { const old = self.fields[field[1]]; self.fields[field[1]] = !field[2] ? v : Number.isInteger(old) && Number.isInteger(v) ? (field[2] === "+" ? old + v : old - v) : undefined; }
        return undefined;
      }
      const assigned = /^(?:[$@%]?[\w:.$@%[\]?]+#?\s+)?([a-z_]\w*)\s*=(?!=)\s*([\s\S]+)$/.exec(text);
      if (assigned) { env.set(assigned[1], undefined); const v = value(assigned[2], env, edges); env.set(assigned[1], v); return v; }
      const v = value(text, env, edges);
      for (const a of list(st.arms)) exec(a.steps, new Map(env));
      return v;
    };
    // Chooses an arm: the caller, the source, or the longest arm decides. The result -1 states that no arm runs.
    const select = (st, decided, options, longest) => {
      const key = `${st.span.file}:${st.span.start}`;
      const own = chosen(key);
      if (own) { choices.push({ key, title: st.label, options, taken: own.arm, open: true }); return own.arm; }
      choices.push({ key, title: st.label, options, taken: decided === undefined ? longest : decided, open: decided === undefined });
      return decided === undefined ? longest : decided;
    };
    const exec = (steps2, env) => {
      for (const st of list(steps2)) {
        if (++work > 4000) return;
        const arms = list(st.arms);
        if (st.kind === "handle") {
          const key = `${st.span.file}:${st.span.start}`, options = arms.map((a, i) => ({ arm: i, label: i ? a.label : "succeeds" })), own = chosen(key), forced = own ? own.arm : 0, inner = edgesIn(arms[0].steps), entry = { key, title: arms[0].steps.length ? arms[0].steps[0].label : st.label, options, taken: forced, open: true };
          choices.push(entry);
          try {
            if (forced > 0) { const label = errorOf(arms[forced].label) || "any"; if (!inner.length) throw new Raised(label); doomed = { edge: inner[inner.length - 1], label }; }
            const before = spared;
            if (own && !forced) spared = true;
            try { exec(arms[0].steps, env); } finally { spared = before; }
            doomed = null;
          } catch (x) {
            doomed = null;
            if (!(x instanceof Raised)) throw x;
            const i = forced > 0 ? forced : arms.findIndex((a, i) => i > 0 && (errorOf(a.label) === x.label || !errorOf(a.label)));
            if (i < 0) throw x;
            entry.taken = i;
            const inside = new Map(env), word = /!\s+([a-z]\w*)/.exec(arms[i].label);
            if (word) inside.set(word[1], undefined);
            exec(arms[i].steps, inside);
          }
          continue;
        }
        if (st.kind === "if") {
          const edges = st.edges.map((id) => ix.model.edges[id]), used = new Set(), sizes = arms.map((a) => size(a.steps)), closed = arms.some((a) => a.label === "else");
          let decided = closed ? undefined : -1, sure = true;
          for (let i = 0; i < arms.length; i++) {
            if (arms[i].label === "else") { decided = i; break; }
            let v; try { v = evaluate(arms[i].label, env, actions(edges, used, env)); } catch (x) { if (!(x instanceof Unsupported)) throw x; }
            if (v === true) { decided = i; break; }
            if (v !== false) { sure = false; break; }
          }
          for (const e of edges) if (!used.has(e.id)) perform(e, null, null);
          const most = Math.max(0, ...sizes), leaves = (a) => a.steps.some((s) => ["return", "break", "continue"].includes(s.kind)), i = select(st, sure ? decided : undefined, [...arms.map((a, i) => ({ arm: i, label: a.label === "else" ? "otherwise" : a.label })), ...(closed ? [] : [{ arm: -1, label: "otherwise" }])], closed ? sizes.indexOf(most) : arms.findIndex((a, i) => !leaves(a) && sizes[i] === most));
          if (i >= 0) exec(arms[i].steps, new Map(env));
          continue;
        }
        if (st.kind === "match") {
          const subject = env.get(st.label.replace(/^match\s+/, "")), variant = (a) => bare(a.label.split(" ")[0]).replace(/^.*~>/, "");
          for (const id of st.edges) perform(ix.model.edges[id], null, null);
          const known = subject === undefined ? -1 : arms.findIndex((a) => a.label === "any" || variant(a) === (isObject(subject) ? subject.event || subject.type : subject)), sizes = arms.map((a) => size(a.steps));
          const i = select(st, known >= 0 ? known : undefined, arms.map((a, i) => ({ arm: i, label: a.label })), sizes.indexOf(Math.max(...sizes)));
          const inside = new Map(env), word = arms[i] && /\s([a-z]\w*)$/.exec(arms[i].label);
          if (word) inside.set(word[1], subject);
          if (arms[i]) exec(arms[i].steps, inside);
          continue;
        }
        if (st.kind === "loop") {
          for (const id of st.edges) perform(ix.model.edges[id], null, null);
          const inside = new Map(env), word = /^for\s+(\w+)\s+in\b/.exec(st.label);
          if (word) inside.set(word[1], undefined);
          try { for (const a of arms) exec(a.steps, inside); } catch (x) { if (!x || !x.loop) throw x; }
          continue;
        }
        statement(st, env);
      }
    };
    const run = (id, values, self) => {
      const r = ix.routines.get(id), env = new Map();
      if (!r) return undefined;
      list(r.params).forEach((p, i) => env.set(p.label, values ? values[i] : undefined));
      if (self) env.set("self", self);
      active.add(id);
      try { exec(r.steps, env); } catch (x) { if (x && x.ret) return x.value; throw x; } finally { active.delete(id); }
      return undefined;
    };

    const entry = steps[0], out = { section, taken, choices, value: undefined, raised: "", stored: null };
    taken.set(entry.i, { text: `${ix.titleOf(section.id)}(${args.map((v) => show(v, 1)).join(", ")})`, edge: null });
    try { out.value = run(section.id, args, null); } catch (x) { if (!(x instanceof Raised)) throw x; out.raised = x.label; taken.get(entry.i).failed = x.label; }
    // The work after the response: the consumers of the events, the queries that follow a commit, and the messages.
    const causes = new Map(), attempt = (id, values) => { try { run(id, values, null); } catch (x) { if (!(x instanceof Raised)) throw x; } }, followed = new Set();
    for (let round = 0; round < 40; round++) {
      const news = events.splice(0), sent = messages.splice(0), before = taken.size;
      for (const s of steps) {
        if (taken.has(s.i)) continue;
        const e = s.edges[0];
        if (s.kind === "consume") {
          const v = news.find((v) => v.stream === e.from && (!e.event || v.event === e.event));
          if (!v) continue;
          causes.set(s.i, v.step); taken.set(s.i, { text: `${ix.titleOf(e.to)}(${show(v.payload)})`, edge: e }); within(s.i, () => attempt(e.to, [v.payload]));
        } else if (s.kind === "changes" && s.by && commits.has(s.from)) {
          causes.set(s.i, commits.get(s.from)); taken.set(s.i, { text: `${ix.labelOf(s.from)}~> updates ${s.op === "follow" ? s.edges.map((x) => ix.titleOf(x.from)).filter((x, i, a) => a.indexOf(x) === i).join(", ") : ix.titleOf(e.to)}`, edge: e });
          if (s.op !== "follow") within(s.i, () => attempt(e.to, null));
        }
      }
      for (const m of sent) if (!followed.has(m.to)) { followed.add(m.to); within(m.by ? m.by.i : -1, () => attempt(m.to, m.values)); }
      if (taken.size === before && !events.length && !messages.length) break;
    }
    out.causes = causes;
    out.stored = store;
    out.response = out.raised || (out.value === undefined ? "" : show(out.value));
    return out;
  };

  // Returns the innermost branch of a routine that holds a relation: its condition, its place, its depth, and whether it leaves the routine.
  const armOf = (ix, routine, edge) => {
    let found = { label: "", leaves: false, depth: 0, key: "", arm: -1 };
    const search = (steps, arm) => {
      for (const s of list(steps)) {
        if (edge && list(s.edges).includes(edge.id)) found = arm;
        list(s.arms).forEach((a, i) => search(a.steps, a.label === "try" || a.label === "body" || s.kind === "loop" ? arm : { label: a.label, leaves: list(a.steps).some((s) => s.kind === "return"), depth: arm.depth + 1, key: `${s.span.file}:${s.span.start}`, arm: i }));
      }
    };
    const r = ix.routines.get(routine);
    if (r) search(r.steps, found);
    return found;
  };

  Atlas.trace = { armOf, follow, inputOf, valueOf, show };
})();
