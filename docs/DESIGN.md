# Program navigator

`rcatlas` shows the design and topology of a Ritchie program and lets a
reader descend from the whole system to one method body. It derives every
fact from the checked program. It displays no estimate, and it reserves a
place for runtime measurements that another tool supplies.

```sh
rcatlas examples                        # serve every program below a directory
rcatlas --listen=:7826 examples         # serve them on every network interface
rcatlas orderflow.ritchie.toml          # serve one project
rcatlas --html=orderflow.html ...       # write one self-contained page
rcatlas --json ...                      # write the model
```

## Website

| Address | Content |
|---|---|
| `/` | the programs by directory, or a redirect to the program when there is only one |
| `/programs/<path>` | the page of one program |
| `/assets/<file>` | the style sheets, scripts, and fonts |

A directory contributes each `*.ritchie.toml` file below it, and each source
file outside the directories of these projects as a program of its own. The
server scans its directories for each request, and it serves only programs that
the scan finds. The address is the path of the file without its suffix. A
project in a directory of the same name has the address of the directory.

The server accepts `GET` and `HEAD`. It admits one compilation at a time. A page
of another website can direct a domain of its own to the server, so the server
refuses requests for a host that is not an IP address, `localhost`, or the host
name of the machine. When it listens on a loopback address, it admits only
loopback addresses. A response does not contain the directories of the machine.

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
declare containers, because the target of a build decides placement. The model
of a program has three profiles. The page shows the monolith and does not offer
a choice between them.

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
- The model marks a profile that the compiler does not build yet as not
  available, and its layout follows the current direction of the platform. The
  technology of the entity store and of the event log is undecided, and the
  model does not state one.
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

## Views

The page of a program with several modules shows the map of its modules, and a
click on a module opens the view of that module. The page of a program with one
module shows the view of that module. The address of the page contains the
module, as in `#/units/billing`, and the header of that view has the button
`Whole application`, which returns to the map. The path in the header, Escape
without a selection, and Back in the browser lead there as well. The loom is
off. The constant `OFFERED` in `cmd/rcatlas/web/loom.js` enables it, and the
header then switches between the views of the whole program.

### Map of the modules

The map has one card for each module. A card is a diagram of the services, the
types, the views, the entities, and the events of the module. The map leaves out
`main`, the uses that only `main` leads to, and a module that holds nothing
else. The details of a module leave out `main` as well. A service is a part of
its module, and a module can have several. The card states each service with the
number of its endpoints, and a click on the service shows or hides them, as in
`@Lab.callList`. The endpoints are the service methods that have a route or are
published. An endpoint with an external route is marked `external`. The card
also shows the types and the views of the module that another module uses, such
as `histology::Work`, so that the card of the target contains the owner of each
routine on an arrow. It shows a type that only its own module uses when a method
of the type leads to an entity, a service, or an event, as the methods of
`lab::Lab` do. An event that the program publishes with a delay has a timer
icon, and the title of its row states the delay, as in `after untilDue` for
`Lab~>CallDue`. An event that recurs states its interval, as in `Notices~>Daily
every 1d`.

The diagram in a card runs from left to right. `relationsOf` derives its lines.
A line leads from an element to an element that it uses, and it passes through
what the card leaves out, such as local functions and queries. `arrange` assigns
the elements to columns and orders each column so that few lines cross. A solid
line is a use. A dashed line is an event: it leads from the element that
publishes the event to the event, and from the event below the diagram back to
the service that consumes it. The changes of an entity lead to their consumer in
the same way.

A direct use is implied when a longer way in the card has the same ends. An
example is the use of `$Request` by `@Lab`, because `@Lab` also leads to
`$Request` through `Lab`. The card draws an implied line only while the pointer
or the selection emphasizes it.

An arrow between two cards leads from the element that contains a use to the
element that owns the used routine. It ends at the edge of a card when several
elements of that card take part. `Atlas.flows` finds the service methods and the
consumers from which each use is reached, and it groups the uses as follows:

| Uses | Arrow |
|---|---|
| consumers of an event of another module | one for each event, dashed, from the event to the service that consumes it |
| service methods that a consumer leads to | one for each event, with the line `on Lab~>Final` |
| service methods that other service methods lead to | one for each pair of modules, with the line `in @Lab.startResearch` |
| methods of value types, queries, and views | one for each pair of modules |

A service method that has an arrow for an event is not repeated in the arrow of
the direct calls. A label lists three routines and states the number of the
others.

The page assigns the cards to a grid. The search prefers short arrows, a card
between its neighbours, and a size that fits the window. The search also prefers
arrows to the right, because the services are on the left of a card. A router
then leads each arrow at right angles around the elements and around the other
cards, and it keeps parallel arrows apart by the height of a label. Arrows with
the same element at one end can join inside the card of that element. The cards
keep their cells when the reader shows more arrows or a longer label.

A lower limit of the cost of each arrangement follows from the gaps between the
cards and from the size of the cards. The page tries the arrangement with the
lowest limit first and leaves out each arrangement whose limit is above the cost
of the best map so far. Some browsers run scripts more slowly on a page that
comes over plain HTTP from another address than the local host, so the first map
can take some seconds there.

The header has two actions for the map. `Redraw` assigns the cards to new cells
that suit the current size of the window. A change of the window size alone
keeps the cells. `Export to SVG` saves the whole map as an SVG file.
`Atlas.picture` derives the file from the elements on the page. The file has
lines, boxes, and text in the colours of the current theme, it has no
background, and it contains the fonts that it uses. It leaves out the selection,
the shadows, and the control that shows the endpoints of a service. The
endpoints and the uses that the reader has opened are in the file.

The page scales the map so that all of it is visible beside the details pane, at
110 percent at most. The search for an arrangement gives a high cost to a map
that needs a small scale.

The colour of an arrow is the colour of the module that it leads to.

The pointer selects what the map emphasizes:

| Pointer on | Emphasis |
|---|---|
| an arrow or its label | the arrow, with moving dots, and the services, methods, entities, and events of its operation |
| the line of an event in a card | what publishes the event, the services that consume it, and what they do, with moving dots on the way of the event |
| another line in a card | the line, with moving dots, and its two ends |
| one routine in a label | the same, limited to the operation of that routine |
| an endpoint in a card | the elements that a call of the endpoint leads to, and the arrows that state the endpoint or whose operation includes it |
| an entity, a view, a type, an event, or a service | each place that states the element, its lines in the card, and the arrows whose operation includes it |

Lines in a card can lie on each other, for example where several events return
to one service. The pointer then emphasizes all lines at that place, with the
publishers and the consumers of these events.

`Atlas.partsOf` derives the operation of an arrow. It starts at the consumers or
the methods that lead to the use, and it includes what they use in their own
module and all that the used routine leads to before it returns. A published
event is a part of the operation, and the consumers of that event are not. The
selection has the same emphasis as the pointer, without the dots. The pointer on
the title or the empty area of a card has no effect, and a click there opens the
view of the module.

### View of one module

The view has the diagram of one module with more detail than its card on the
map. Each element has a second line with facts: the number of endpoints and
consumers of a service, the fields and methods of an entity, the methods of a
type, the entities that a query reads, and the number of consumers of a stream.
The view also shows each query and each view of the module, and it draws a
direct use of an entity beside a use through a query. It leaves out `main` as
the map does.

A service lists its endpoints and, below a separating line, its consumers. A
line into a service ends at the row of the method that it leads to, so each
event has its own line to its consumer, and a call from inside the module has
its own line to its endpoint. The consumers have the order of the events that
they consume, which keeps the lines from crossing when each event has one
consumer. A line out of a service starts at its head. When single rows of a
service or a stream take part in what is selected or under the pointer, the
other rows recede.

A colour stands for a kind of element: a service, a type, a query or a view, an
entity, or a stream. A line has the colour of the kind that it leads to, and the
line of an event is dashed. The frame of the module and the other modules have
no colour of their own.

The other modules are satellites around the frame. They are beside it, or above
and below it when the picture is larger that way. A module without an
interaction has no line. A line to a satellite is plain and has no direction.
When an element of the module is selected or under the pointer, and it takes
part in an interaction with another module, the kind and the direction of that
interaction replace the plain line. An element takes part when it contains the
use, starts it, or is what the other module uses. Interactions of several kinds
become parallel lines. The pointer on a satellite or on its line shows all
interactions with that module and the elements that take part. A click on a
satellite opens the view of its module.

The way between the map and the view of a module is a zoom of 560 ms. The card
of the module becomes the frame of the view, the other cards move away with it
and fade, and the detailed diagram replaces the contents of the card inside the
frame. The way back is the same zoom in reverse. A satellite opens in the same
way as a card. A new step ends a zoom that is still running, and a reader who
prefers reduced motion gets the new view at once.

The view of a program with one module has no frame and no satellites. `Redraw`
applies to the map only.

## Page

The page of a program is one HTML document that contains the model. On the
website it refers to its styles, scripts, and fonts under `/assets/`, and in an
exported page they are inline. Scripts are
classic scripts in this order, and each one adds to the global `Atlas`:

| File | Content |
|---|---|
| `theme.js` | `Atlas.theme`, `Atlas.store`, the theme and the storage of settings, which the home page also uses |
| `help.js` | the dialog of the `Help` button, with the text of `HELP.md`, which the home page also uses |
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
| `loom.js` | the loom, and the trace that repeats on it |
| `picture.js` | `Atlas.picture`, the map of the modules as an SVG document |
| `modules.js`, `modules.css` | `Atlas.flows`, the uses between modules, and `Atlas.modules`, the map of the modules and the view of one module |
| `call.js` | `Atlas.call`, the line that calls one entry with inputs and selects the outcome of a branch |
| `app.js` | state, history, search, keyboard, and the frame of the page |

The website does not load `embed.js` and `embed.css`, which serve other pages.

### Embedded map

`Atlas.embed(host, model, options)` draws the map of the modules inside an
element of another page. It needs `embed.css`, `modules.css`, `index.js`,
`modules.js`, and `embed.js`, in this order. The host needs a width and a
height. The model is the output of `rcmodel` or of `rcatlas --json`.

| Option | Default | Effect |
|---|---|---|
| `entry` | `false` | shows `main` in the view of its module, with a line to each element that it uses directly or through local functions |
| `least` | `0.7` | the smallest scale, below which the map scrolls inside the host |

`main` has a line even to an element that a longer way reaches as well. A module
that holds nothing but `main` and local functions stays empty. The map of
several modules has no `main`.

The result has `element`, `empty`, `fit()`, and `remove()`. `fit()` applies a new
size of the host. A host without a size, such as one in a hidden tab, gets its
map at the first call of `fit()` that finds a size.

The map adds no listener outside the host and does not use the address or the
storage of the page. `embed.css` sets the custom properties of `theme.css` that
`modules.css` reads on `.atlas-embed`, and a test compares their values. These
properties are `--text`, `--mono`, `--ink`, `--ink-2`, `--ink-3`, `--index`,
`--index-ink`, `--async`, `--rule`, `--cast`, `--quick`, and `--slide`. The
colours follow the `color-scheme` that the page sets. The page supplies the fonts
that `--text` and `--mono` name.

`Outline` in `internal/atlas/outline.go` defines the output of `rcmodel`. It has
the names of the model and leaves out each empty value, and `Atlas.index`
restores these values. A field that `modules.js` starts to read must be in
`Outline` as well.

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
