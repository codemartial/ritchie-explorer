# Lenses

A lens is the view of one persona. This document states the questions that
each persona brings, the model fact that answers each question, the place
where the page shows the answer, and the limit of the answer. `DESIGN.md`
defines the levels, the model, the profiles, and the interface of a lens.
`VISUAL.md` defines how each mark is drawn.

## Rules for every lens

- Every number is a count of facts in the model, and its label states what is
  counted. The page contains no estimate of time, rate, size, or risk.
- A statement about a failure uses "can", because a call inside a branch may
  not execute.
- An axis of a trace is the order of operations and not time.
- When `measurements` has values for a subject, the inspector lists them with
  their source. Otherwise the inspector does not mention measurements.
- A module is a boundary of visibility. A container is a boundary of
  deployment. A profile assigns units to containers and does not follow the
  modules.
- A statement about a planned profile uses only what the RITE design
  guarantees for every realization.
- A view is present only when it answers a question that neither the source
  text nor the unmarked map answers at a glance.

## Semantics that the lenses state

- The writes of one entity method commit together, across every participant of
  its entity type. Its events take effect only after the commit, and the
  runtime then publishes them. A method that does not commit emits no event.
- A service method is not a transaction. Each entity call and each creation
  in it commits separately.
- A publication by a service is an operation on the stream with an outcome of
  its own.
- An activation is separate work. The progress of a consumer and the effects
  of its body do not commit together.
- A service that may have changed something returns `Unverified!` in place of
  an error that states that nothing changed.
- A declared stream is independent of the units that publish to it and consume
  from it, and it is part of the infrastructure. A change stream belongs to its
  entity, only the module of the entity can consume it, and it has no part in
  the infrastructure other than the network that it crosses.
- A query receives the changes of the entities that it reads. In the monolith,
  queries read the database file directly at present.

## Architect

The architect prepares a design review, or checks that a change keeps the
structure of the modules. The first question is what each module publishes, who
relies on it, and what stays private.

| Question | Fact | Place |
|---|---|---|
| What does a module publish, who uses each part, and what stays private? | declarations with their reach, references from other modules, routes | `Boundaries` |
| Which part of a contract does one module rely on? | references of that module to the published declarations | `Boundaries`, inspector |
| Which published declaration has no use in the program? | a declaration with the reach `any`, without a reference from another module and without a route | `Boundaries`, inspector of the program |
| Which private declarations stand behind a published one? | the operations that a published method executes, the publications of an event, and the entity of a view | `Boundaries` |
| Who can use a declaration, who does use it, and which rule decides? | reach, rule, and references | `Access` |
| Which stored state can a client outside the program read or change? | operations and activations that follow a route | `Access` |
| In which order do the modules depend on each other, and for what reason? | references and edges between modules | `Dependencies` |
| Do events form a cycle? | publications and consumers, followed through routines | `Dependencies` |
| What commits together, and what follows later? | entity methods, publications, consumers, and messages | `Consistency` |

`Boundaries` shows one module as an interface. The users stand on the left, the
line of the interface follows, and the published and the private declarations
stand on the right. Every published declaration has a terminal on the line,
which is filled when another module or a route uses it. Pointing at a user
leaves only the part of the contract that it relies on, and pointing at a
published declaration leaves its users and the private declarations behind it.
Three lists below the figure state the used part for each user, the
declarations of other modules that this module uses, and the signature of each
published declaration. A filter leaves the declarations without a use or with
one using module.

`Access` has two tables. The first relates each route to the entity types that
it can read or change, and separates changes before the response from changes
that follow an event. The second relates each declaration to each module and to
the outside. A cell states whether the module uses the declaration, can use it,
or cannot use it. The text of the cell states the rule, or the dependency cycle
that the compiler would reject.

`Dependencies` lists the modules by layer, with the reasons for each
dependency, and shows the same relations as a square matrix. A module stands in
a layer above every module that it uses.

`Consistency` follows one operation and distinguishes three kinds of point: the
commit of an entity method with its events, a publication by a service, and an
activation. The points of an activation are indented below its event. When an
operation has several permanent changes, the view states that a failure between
two of them leaves the earlier one in place.

The map draws an element with more using modules with a thicker line. The
inspector starts with the contract of the selection.

Limits:

- A published declaration without a use in the program may have a user outside
  it. The model contains one program.
- Every branch is included, so the view of consistency contains each permanent
  change that an operation can make.
- The model does not state whether a later call compensates an earlier change.
- The language does not express the identity of a caller, so the access view
  cannot state which client may use a route.
- A declaration of stored fields has no references in the model, so it is
  absent from the lists of declarations without a use.

## SRE

The SRE handles an incident or reviews a program before it goes into
operation. The first question is what fails, how far the failure spreads, and
what a request waits for.

| Question | Fact | Place |
|---|---|---|
| What does a request wait for, and in which order? | remote operations in source order, with concurrent calls and the place where each is waited for | `Request trace` |
| Which work follows after the response? | publications and messages, followed to their activations | `Request trace` |
| Which calls use the network? | operations whose ends are in two containers of the profile | `Request trace` |
| Which errors can a client receive, with which status, and where do they start? | raised and handled errors on every edge | `Errors` |
| What happens to an event or a message whose execution fails? | the kind of the entry | `Errors`, inspector |
| Which entries fail when this unit or container fails, and where does the failure stop? | failure propagated over callers until a handler covers it | `Failure spread` |
| Which work waits when the event log is lost? | consumers of declared streams and methods that emit events | `Failure spread` |
| Which unit do most entries wait for? | the units that each entry waits for | weight on the map, inspector of the program |

`Request trace` draws the operations of an entry on one axis. The first group
is the work that the caller waits for. Each later group is an activation, which
starts after the operation that causes it. A note beside a span states the
errors that it can cause and whether a handler covers them. An activation that
the trace already contains is not repeated.

`Errors` groups the errors by entry, with the status that a route returns, the
operation where each error starts, and the calls that carry it. Errors of
computations, such as a division by zero, have a section of their own.

`Failure spread` supposes the loss of one unit or container. It lists the
entries that can fail with their status, the consumers that receive nothing, the
handlers that stop the failure, and the queries that can still return data that
is out of date. In the monolith, the loss of the process stops every unit.

Delivery in the monolith is stated in full: a consumer executes once for each
event, and an event whose execution fails enters quarantine. For a planned
profile, the lens states only that a retry is possible and that abandonment
advances the position of the consumer.

Limits:

- The trace counts a loop once and includes every branch, so it is the longest
  sequence for one passage through the source.
- The model has no duration, except for time limits and delays in the source.
- The error list of a remote call whose handler covers `any` comes from the
  callee and can omit an error of its commit.
- An error inside a handler does not leave the routine. The error that is under
  treatment continues in its place, and the lens follows this rule.

## Infra/Ops

The operator prepares an environment. The first question is what the program
needs in order to run, and which units exchange calls.

| Question | Fact | Place |
|---|---|---|
| Which containers does the program have, and what does each hold? | containers of the profile | `Footprint` |
| Which endpoints, stored entities, streams, and settings exist? | routes, entity types, declared streams, and effects | `Footprint` |
| Which work is held in memory, and which work is stored until its time? | messages, and publications with a delay or a period | `Footprint` |
| What would use the network if the units were assigned to other processes? | operations and changes between units | `Placement` |
| What differs between the profiles? | containers, crossing operations, and the containers that an entry needs | `Profiles` |

`Footprint` starts with the containers and continues with what an operator
provides for them. It lists a change stream beside its entity and not as an
item to provide.

`Placement` assigns each unit to a process and counts the calls, the messages,
and the changes of entities that then cross processes. A row states the count
for one unit that runs alone. Streams stay outside the assignment. The result
is a comparison and not a configuration.

`Profiles` compares the monolith, the planned profiles, and the assignment from
`Placement`. Calls, messages, events, and changes are separate rows. The events
are the publications and deliveries of a profile that has an event log.

Limits:

- The model does not contain the size of a resource, the number of replicas,
  or the technology of a store.
- The planned profiles follow the current direction of the platform. The page
  marks them as planned wherever it shows them.
- Every count of crossing operations is a count of places in the source and
  not a rate.

## Change impact

While change impact is active, the inspector of every lens lists the elements
that a change to the selection can affect. The relation follows callers,
consumers, and the readers of changed state. The list separates direct
dependents from those that are reached through others, states the distance, and
states the entries among them.

## Notes on source lines

| Lens | Notes |
|---|---|
| Architect | permanent changes with their number, declarations of other modules, and the number of consumers of a publication |
| SRE | errors that leave or are handled, loops, concurrent calls with the line where each is waited for, and the first operation whose failure keeps an earlier change |
| Infra/Ops | operations that leave the process, writes to the store, stored publications, messages in memory, and effects on the environment |

A line has at most two notes.

## Views that are not present

| View | Reason |
|---|---|
| Score of coupling or level of risk | The number would combine unrelated counts and could not be traced to one fact. |
| Diagram of latency | The model has no durations, so a length would suggest a time that nobody measured. |
| Cycles between modules | The compiler rejects them. Cycles of events are possible and are listed. |
| Contended entities | Contention depends on the instances and the traffic, which the model does not contain. |
| Assignment of modules to processes | A module does not limit the assignment of its units. |
| Separate list of consumers | The trace, the errors, and the footprint contain each consumer with the fact that matters there. |
| Change streams as infrastructure | A change stream is a part of its entity. |
