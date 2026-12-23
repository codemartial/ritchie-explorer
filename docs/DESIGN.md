# Program navigator

`rcatlas` shows the design and topology of a Ritchie program and lets a
reader descend from the whole system to one method body. It derives every
fact from the checked program. It displays no estimate, and it reserves a
place for runtime measurements that another tool supplies.

```sh
rcatlas                              # serve the enclosing project and open it
rcatlas orderflow.ritchie.toml       # serve one project
rcatlas --html=orderflow.html ...    # write one self-contained page
rcatlas --json ...                   # write the model
```

## Levels

The levels follow the C4 model. A level shows the parts of the element in
focus together with the neighbours that they use, as a C4 diagram does.

| Level | C4 level | Elements | Focus |
|---|---|---|---|
| `context` | System context | the program, its callers, and the platform that it uses | the program |
| `containers` | Container | the processes and stores of the current profile | the program |
| `units` | Component | services, entities, streams, queries, `main` | the program, one container, or one module |
| `routines` | Code | methods, consumers, queries, and the local functions that they reach | one unit |
| `body` | Code | statements and source text | one routine |

### Modules

A module is a boundary of ownership and published contract in the source. It
is not a boundary of infrastructure: it decides no process, no placement, and
no failure domain, and the units of one module can run in different
containers. A module is therefore a grouping and not a level.

`state.grouping` is `container` or `module`. It selects how the page divides
the units:

| Level | `container` | `module` |
|---|---|---|
| second level | the containers of the profile | the modules and their dependencies, with the level `modules` in place of `containers` |
| `units` | units clustered by container, when the profile has a container that holds several units | units clustered by module |

The Architect lens starts with `module`, and the SRE and Infra/Ops lenses
start with `container`. A change by the reader applies to the lens in use. The
level scale has five positions, and its second position shows the division
that the grouping selects. The breadcrumb leads through the division that the
reader used, and a unit states its module and its container in the inspector.

## Profiles

A profile arranges the units of a program in containers. The source does not
declare containers, because the target of a build decides placement. The
reader selects one of three profiles, and the monolith is the default.

| Profile | Target | Available | Containers |
|---|---|---|---|
| Monolith | `monolith` | yes | one process that holds every service, entity, query, `main`, and the HTTP routes, and one database file |
| Multi-process | `systemd` | no | one process for each service, each entity type, and the queries of each module, a gateway process when the program registers or serves routes, a process for one run of `main`, an entity store, and an event log |
| Cluster | `kubernetes` | no | the containers of the multi-process profile as workloads, and a job for `main` |

- An event stream is a stream that the source declares. It is independent of
  entities, services, and modules. In the two planned profiles the event log
  is a container of its own, in the manner of Kafka, and it holds every event
  stream. Each stream in it is independent of the others.
- A change stream `$T~>` exists for each entity without a declaration. It is a
  logical part of its entity and does not have to exist as a part of the
  infrastructure. No profile shows it as a container or as content of the
  event log. It belongs to the container of its entity.
- The monolith keeps entities and events in one database file, which is what
  the present target does. The page shows the streams as units of that file.
- Atomicity follows RITE sections 5.3 and 6.2. The writes of one entity method
  are atomic across its participants, which are instances of one entity type.
  The events that the method emits take effect only after that commit, and the
  runtime then publishes each one, which is the guarantee of a transactional
  outbox. A method that does not commit emits nothing. The commit does not
  span the entity store and the event log, and the mechanism of the runtime
  is an implementation choice outside the contract.
- An event that a service publishes is an invocation of the stream, and the
  service receives its outcome.
- A view owns read-only data that it derives from the changes of entities, by
  RITE sections 2.3 and 3.4. In the two planned profiles the container of a
  module's queries therefore receives the changes of those entities and does
  not read the entity store. On the monolith, queries read the database file.
- A program without entities has no entity store, and a program that
  declares no stream has no event log.
- Every entity instance has one writer in every profile. The default scaling
  of the cluster applies only to services and queries, because an entity owns
  state.
- The page marks a profile that is not available as planned. It states that
  the compiler does not build the target yet and that the layout follows the
  current direction of the platform. The technology of the entity store and of
  the event log is undecided, and the page does not state one.
- A profile does not change the results of a program. It changes which calls
  cross a process, which containers fail together, and what an operator runs.

The placement workspace starts from the containers of the profile and lets
the reader merge or divide them. The reader assigns units, and a module does
not constrain the assignment. A profile that is not available is a
starting point for that evaluation.

## Lenses

A lens is the view of one persona. It keeps the levels, the focus, and the
selection, and it changes what the canvas emphasizes, what the inspector
reports, and which workspaces are available.

| Lens | First question | Workspaces |
|---|---|---|
| Architect | What does each module own, what does it publish, and who uses it? | Map, Boundaries, Access, Dependencies, Consistency |
| SRE | What fails, how far does it spread, and what does a request wait for? | Map, Request trace, Failure table |
| Infra/Ops | What does the program need in order to run, and where can it be divided? | Map, Footprint, Placement |

The Architect lens is the most developed one, because ownership, access, and
contracts are facts of the source and hold on every target.

### Access

The language fixes the reach of each declaration by its kind, and a program
has no access modifiers. `model.declarations` lists every declaration with
its reach, and `model.references` lists every use, so that the page can
compare what a module makes available with what other modules use.

| Reach | Meaning | Examples |
|---|---|---|
| `any` | every module | a service and its methods, an explicit view, an error type, an entity identity `$T#`, a type with a published method |
| `module` | the declaring module | an entity and its methods, a free function, a free query, a constant, a private method |
| `methods` | the methods of the type | the fields of an entity |
| `runtime` | the runtime alone | a consumer |

Reach from outside the program is a separate fact, because a route decides
it. The language does not express the identity of a caller, so the page
states that a route is open to every client that can reach it, and it does
not present reach as authorization.

Module dependencies have no cycle, because the compiler rejects one. The page
can order modules by dependency and does not search for cycles between them.

Every lens offers change impact: the elements that a change to the selection
can affect, upstream and downstream.

## Model

`internal/atlas/model.go` defines the model. The page receives it as
JSON. Identifiers have these forms:

| Part | Form | Example |
|---|---|---|
| module | its name, or `main` for an anonymous module | `billing` |
| unit | module, `::`, and the declared name with its sigil | `billing::@Billing`, `billing::$Account`, `billing::Billing~>`, `wallet::$Wallet~>` |
| queries of a module | module and `::%` | `fulfilment::%` |
| local functions of a module | module and `::()` | `fulfilment::()` |
| entry | module and `::main` | `app::main` |
| container | profile, `/`, and the kind or the unit that it holds | `monolith/process`, `cluster/billing::@Billing`, `cluster/store`, `cluster/log`, `cluster/gateway` |
| routine | the identifier of its declared receiver, `.`, and the method, or module, `::`, and the function | `billing::@Billing.charge`, `app::settle`, `fulfilment::State.rank`, `fulfilment::%byState`, `fulfilment::%Progress.inState` |

The gateway container holds no unit, and the relations from it to services come
from the routes. The relations of a container to the entity store come from `uses`,
and those to the event log come from publications and consumers.

The model holds direct relations only. The page derives the relations
between units, modules, and containers by following calls through local functions and
struct methods, which run inside their caller.

## Page

The page is one HTML document with inline styles, scripts, fonts, and model,
so that the served page and the exported page are the same. Scripts are
classic scripts in this order, and each one adds to the global `Atlas`:

| File | Content |
|---|---|
| `index.js` | `Atlas.index(model)`, the lookups and the lifted relations |
| `analysis.js` | `Atlas.analysis`, pure functions over the index |
| `layout.js` | `Atlas.layout(scene)`, the layered layout |
| `highlight.js` | `Atlas.highlight(text)`, the source tokens |
| `canvas.js` | `Atlas.canvas(host, options)`, drawing, camera, and transitions |
| `body.js` | `Atlas.body(host, routine, ctx)`, the method body view |
| `lenses.js`, `lenses.css` | `Atlas.lenses`, the array of lenses |
| `kit.js` | `Atlas.kit`, the lines, labels, and marks that the loom draws on a canvas |
| `weave.js` | `Atlas.weave(ix, only)`, the steps of each request in causal order |
| `trace.js` | `Atlas.trace`, the steps that one request reaches with the inputs of the caller, evaluated from the source |
| `loom-layout.js` | `Atlas.loom`, the order of the rows and the positions of the steps, by `LAYOUT.md` |
| `loom.js` | the loom, which is the first form of the page, and the trace that repeats on it |
| `call.js` | `Atlas.call`, the line that calls one entry with inputs and selects the outcome of a branch |
| `app.js` | state, history, search, keyboard, and the frame of the page |

### Index

```js
ix.model  ix.modules  ix.units  ix.routines  ix.errors   // Maps by identifier
ix.edges                                  // array by edge identifier
ix.unitsOf(module)  ix.routinesOf(unit)   // arrays
ix.containersOf(profile)  ix.containerOf(unit, profile)
ix.unitOf(id)  ix.moduleOf(id)            // of a routine, a unit, or a module
ix.kindOf(id)                             // "container" | "module" | "unit" | "routine"
ix.labelOf(id)  ix.sigilOf(id)
ix.out(routine)  ix.in(id)                // direct edges
ix.reach(routine)                         // edges of a routine, its local callees followed
ix.links(level, scope, profile)           // lifted relations, below
```

A link is `{from, to, kind, edges: [edge id], count}` between two elements of
one level. Its `kind` is `call`, `message`, `publish`, `consume`, `store`
(create and lookup), `query`, `read`, or `changes`. A pair of elements has one link for
each kind.

An event stream is an element, and a change stream is a link. A `changes` link
leads from an entity to each consumer of its change stream and to each query
or view that reads the entity, with the label `$T~>`. This holds at every
level and in every profile. The kind `read` remains for a query that reads a
view of another query unit. The unit of kind `changes` stays in the model, so
that the page can select the change stream and list its consumers and its lag
operations.

A `changes` link has no representation in the infrastructure other than the
network that it crosses, when its two ends are in different containers.

### Scene

```js
scene = {
  level, focus,
  nodes: [{id, role: "part"|"caller"|"callee"|"platform", group, sigil, label, meta, marks, tone, weight, dim}],
  links: [{from, to, kind, edges, count, tone, weight, dim, note}],
}
```

### Lens

```js
lens = {
  id, label, question,
  legend: [{sample, text}],
  node(n, ctx), link(l, ctx),      // set meta, marks, tone, weight, dim
  inspect(id, ctx),                // a DOM fragment for the selection, or for the program when id is null
  body(routine, ctx),              // {lines: Map(line -> [{tone, text, target}])}, the notes on source lines
  workspaces: [{id, label, render(host, ctx)}],   // the map is implicit and first
}
```

`tone` is one of `plain`, `accent`, `warn`, `fail`, `good`, `async`, and
`store`. A mark is `{text, tone, title}`.

```js
ctx = {ix, state, profile, analysis, select(id), open(id), go(patch), el(tag, attrs, ...children), ref(id)}
```

`ref(id)` returns a link that selects an element and opens it on a second
activation. `state` is `{lens, profile, level, focus, grouping, selection, workspace, impact}`,
and the page keeps it in the URL fragment.
