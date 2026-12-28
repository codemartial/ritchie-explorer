# Visual specification of the program navigator

This document fixes the drawing, the page frame, and the tokens of `rcatlas`.
`cmd/rcatlas/web/theme.css` implements it.

## Principles

1. The program is drawn directly on the lit field with type and line. An
   element is its sigil and its label standing on a hairline, which is called
   the datum. Links run into the left end of a datum and leave from its right
   end, so an element and its links form one continuous line.
2. Every choice is an index position on an etched rail. The level, the lens,
   the workspace, the division, and the assignment of a module to a process
   use the same rail and the same triangular pointer. The deployment profile is
   a setting of the whole instrument and uses keys.
3. Light comes from the upper right. Edges that face it are bright, and
   shadows fall to the lower left.
4. Texture means "outside". The pyramid field covers the space between
   groups, and the region of a group is a clearing in it.
5. Hue encodes the domain of a fact, line quality encodes the kind of a link,
   and text or form repeats each meaning that a hue carries.
6. Motion marks asynchronous delivery on a highlighted path and the change of
   focus. Nothing else moves.
7. A boundary of deployment is drawn at its edges, and a boundary of ownership
   is not drawn. A container therefore has brackets, and a module is a clearing
   in the texture.
8. A solid mark exists in the program that the compiler builds. A hollow mark is
   planned for a container and unused for a terminal.

## Measurements

All lengths are in map units, which equal CSS pixels at camera scale 1. The
origin of `g.node` is the left end of its datum, and y grows downwards.

### Element

```html
<g class="node" data-kind="service" data-role="part" data-tone="plain"
   data-size="units" transform="translate(x y)" style="--weight:.4">
  <rect class="node-hit" x="-30" y="-top-14" width="W+60" height="top+bottom+28"/>
  <line class="datum" x1="0" y1="0" x2="W" y2="0"/>
  <text class="sigil" x="0"  y="-base">@</text>
  <text class="label" x="Lx" y="-base">Billing</text>
  <text class="meta"  x="0"  y="metaY">6 methods</text>
  <g class="marks" transform="translate(Mx metaY)">
    <text class="mark" data-tone="fail" x="0">2 errors</text>
  </g>
</g>
```

| `data-size` | sigil | label | meta | base | metaY | top | bottom | gap | row pitch | column gap |
|---|---|---|---|---|---|---|---|---|---|---|
| `context` | 84 | 46 | 16 | 16 | 24 | 86 | 34 | 14 | 190 | 240 |
| `modules` | 54 | 34 | 15 | 12 | 21 | 58 | 30 | 9 | 132 | 170 |
| `containers` | 38 | 32 | 15 | 12 | 22 | 56 | 40 | 7 | 132 | 170 |
| `units` | 38 | 25 | 14 | 9 | 18 | 41 | 26 | 6 | 92 | 120 |
| `routines` | 27 | 19 | 13 | 8 | 17 | 31 | 24 | 5 | 72 | 110 |
| `outside` | 24 | 17 | 13 | 7 | 16 | 28 | 22 | 5 | 64 | 100 |

- The size of a part follows the level. Every element with the role `caller`,
  `callee`, or `platform` has the size `outside` at every level except
  `context`, where it has the size `modules`.
- The sigil stands where the language writes it: before the label for
  `@Inventory`, `$Stock`, and `%revenue`, and after it for `Orders~>`,
  `main()`, and `orders::`. The first position is called leading and the
  second is called trailing.
- The sigil is set in Iosevka Term, whose advance is exactly 0.5 em, so its
  width is `Sw = 0.5 * sigil * factor * characters`. The factor is 0.72 for
  `()` and `::`, and it is 1 for every other sigil.
- With a leading sigil, the sigil starts at 0 and the label at
  `Lx = Sw + gap`. With a trailing sigil, the label starts at 0 and the sigil
  at `label width + lead`, where the lead is `0.7 * gap` for `~>` and 1 for
  `()` and `::`.
- `W = max(end of the sigil and the label, meta end, marks end)`, where the marks start at
  `Mx = meta end + 12` and follow each other at intervals of 12. The page
  measures the label and the meta with `getComputedTextLength`, or with a
  canvas context that uses the same font.
- "Row pitch" is the least distance between the datums of two rows of one
  column. "Column gap" is the least distance from the longest datum of a
  column to the next column.
- `--weight` lies in 0 to 1 and thickens the datum from 1 to 5 units.

| Element | `data-kind` | Sigil | Position |
|---|---|---|---|
| program | `program` | the letter R of the logotype | leading |
| module | `module` | `::` | trailing |
| service and its methods | `service` | `@` | leading |
| entity and its methods | `entity` | `$` | leading |
| event stream, consumer | `stream` | `~>` | trailing |
| query | `query` | `%` | leading |
| error | `error` | `!` | trailing |
| `main` and local functions | `function` | `()` | trailing |
| platform | `platform` | `r::` | leading |
| callers over HTTP | `client` | `->` | leading |
| container | `container-process`, `-gateway`, `-run`, `-store`, `-log` | the sigil of the one unit that it holds, or none | as for the unit |

The R of the program is not text. It is the first subpath of the logotype in
`<svg class="sigil-mark" x="0" y="-base - 0.9*sigil" width="1.05*sigil"
height="0.95*sigil" viewBox="0 0 692 510">`, and its `Sw` is `1.02 * sigil`.

### Attach points and links

- The layout runs from left to right. A link leaves at `(W, 0)`.
- A link arrives at `(-7, slot)`. When links of one family arrive, the slot
  is 0. When several families arrive, the synchronous family (`call`)
  has slot 0, the asynchronous family (`message`, `publish`, `consume`,
  `changes`) has slot +11, and the data family (`store`, `query`, `read`)
  has slot -11.
- The path is one cubic curve with horizontal tangents. Its handles have the
  length `max(44, 0.5 * dx)`, and it ends with a straight run of 14 units, so
  the end mark needs no rotation:
  `M sx sy C sx+h sy, ex-14-h ey, ex-14 ey H ex-E`, where `E` is the length of
  the end mark below.
- A link against the direction of the layout leaves at `(W, 0)`, turns with a
  radius of 16, runs 34 units below the lower of the two datums, and arrives
  from the left in the same way.
- A link that crosses the rows of a column between its ends passes at the
  middle of the row pitch, at least 12 units from a meta line and from the top
  of a sigil.
- A forward link that passes other columns takes a straight run between two
  rows: `M sx sy C ... x1 y H x2 C ... ex-14 ey H ex-E`, with horizontal
  tangents at `x1` and `x2`.
- The order of drawing is group fields, links, link notes, elements. Text
  carries a halo in the colour of the field, so a crossing link is
  interrupted beside the letters.
- `path.link-hit` repeats the path with a transparent stroke of 14 units.

```html
<g class="edge" data-kind="call" data-target="service" data-tone="plain" style="--weight:0">
  <path class="link-hit" d="..."/>
  <path class="link" d="..."/>
  <path class="link-end" transform="translate(ex ey)" d="..."/>
  <text class="link-note" x y>3 calls</text>
</g>
```

WebKit does not implement `context-stroke`, so a marker cannot take the colour
of its link. The end of a link is therefore a sibling path. `g.edge`,
`path.link`, `path.link-end`, and `text.link-note` accept `data-kind`, `data-tone`, and the
states, and the attributes on `g.edge` suffice.

| Kind | Line | End mark `d`, tip at 0,0 | E |
|---|---|---|---|
| `call` | solid, 2.2 | `M-12 -5L0 0L-12 5Z` filled | 10 |
| `call` with a light target | solid, 1.3 | `M-12 -5L0 0L-12 5Z` filled | 10 |
| `message` | long dashes 16 5, 2 | `M-12 -5L0 0L-12 5Z` filled | 10 |
| `publish` | dashes 9 5, 1.8 | `M-9 -5L0 0L-9 5` open | 1 |
| `consume` | dashes 9 5, 1.8 | `M-15 -5L-6 0L-15 5M-9 -5L0 0L-9 5` open, double | 1 |
| `changes` | dash and dot, 9 3 1.2 3, 1.2 | `M-11 -3.5L-4.5 0L-11 3.5M-6.5 -3.5L0 0L-6.5 3.5` open, double, small | 1 |
| `store` | solid, 1.5 | `M-13 -4.5L-4 0L-13 4.5ZM-1 -6V6` filled, with a bar | 11 |
| `query` | dots 0.1 5, 2.2, round caps | `M-8 -4L0 0L-8 4` open | 6 |
| `read` | dots 0.1 5, 2.2, round caps | `M-8 -4L0 0L-8 4` open | 6 |

Two properties of a link carry its meaning without colour. The line states
whether the source waits, and the end mark states what receives the link:

- `call` is the `.` form, `@Inventory.release(id)`. The caller waits for the
  result and receives the errors, so the line is continuous.
- `message` is the `->` form, `@Mail->tell(owner, text)`. The sender continues
  and receives neither the result nor the errors, so the line has long dashes in
  the asynchronous colour.
- Both address one method, and a filled arrow states that. An event has no
  addressee, so `publish` and `consume` end in open chevrons.
- `data-target` on `g.edge` holds the kind of the element that a call reaches.
  The values `entity`, `function`, and `platform` give the light line, because
  a call to a service crosses the interface of another unit and carries the
  structure of the program. A link without the attribute has the strong line.

`--weight` in 0 to 1 adds up to 3 units to the width of a link. A
`text.link-note` stands on the midpoint of its curve with a halo.

### Group

```html
<g class="group" data-tone="plain">
  <path class="group-field" d="..."/>
  <text class="group-label" x y>inventory</text>
</g>
```

- The field is the rectangle around the members, extended by 44 on the left,
  30 on the right and below, and 64 above, with corners of radius 26. The
  filter `clearing` dissolves its edge, and it has no outline.
- The label is set at 30 units with its baseline 22 below the top of the
  field and its start at the left edge of the members. Fields of two groups
  stay 24 units apart.
- An element that belongs to a group carries the class `is-inside`, which
  gives its text a halo in the colour of the clearing.
- `data-group` distinguishes the two divisions. A cluster by module is an
  annotation on the field and has the clearing and the label only. A cluster
  by container is a boundary of deployment, so it also has a
  `path.group-bracket` and a line of meta text.

`svg.map` contains two definitions that the stylesheet refers to:

```html
<defs>
  <radialGradient id="pool">
    <stop class="pool-in" offset="0"/><stop class="pool-out" offset="1"/>
  </radialGradient>
  <filter id="clearing" x="-20%" y="-20%" width="140%" height="140%">
    <feGaussianBlur stdDeviation="10"/>
  </filter>
</defs>
```

### Stream and event log

A stream is independent of the elements that publish to it and consume from
it, so its datum is a line that continues past the label, and several links
join it and leave it. It is graduated, because a log is a sequence of events.

- `W` of a stream is the end of its text plus 24. `line.datum` runs from 0 to
  `W - 20`, and `<path class="log-tail" d="M{W-16} 0h8M{W-4} 0h4"/>` continues
  it to the point where consumers leave.
- `<path class="log-ticks">` has one division `M{x} 0v5` for each
  x = 4, 12, 20, ... up to `W - 20`.
- A consumer method carries the sigil `~>` at the level `routines` and is no
  stream. It has an ordinary datum without a tail and without divisions.

### Change stream

A change stream belongs to its entity and is no element. It is a link of the
kind `changes` that leaves the entity at its sigil and not at the end of its
datum, so it reads as derived from the entity. It leads to each consumer and
to each query or view that reads the entity, so one entity often has several.

- The origin is `(ox, oy)` with `ox = 0.25 * sigil` and
  `oy = -(base + 0.94 * sigil)`, which is just above the sigil. It carries
  `<path class="link-start" d="M-6 0H6"/>`, a short bar like the tap of a pipe.
- The run is at `ry = oy - 8`. The path rises from the origin to the run,
  follows it above the label, and then takes the common curve from `(W', ry)`
  in place of `(W, 0)`: `M ox oy v-2 a6 6 0 0 1 6 -6 H W' C ...`. `W'` is the
  greater of `W` and the end of the note plus 8.
- Every `changes` link of an entity uses the same origin and the same run, and
  the links separate after `W'`. Their dashes coincide on the run because the
  paths begin with the same commands, so the run looks like one line. The
  origin and the note are drawn once, with the first link.
- The one note is `<text class="link-note" data-kind="changes" x="ox + 12"
  y="ry + 4">$T~&gt;</text>`. It stands in the line, which its halo interrupts,
  so it needs no height of its own. It is set in Iosevka Term at 13 units, which
  is 6.5 units for each character.
- At the level `containers` the origin stands on the upper edge of the mark:
  `ox = 20 + 0.25 * sigil` and `oy = -T - 2`.
- The thin line and the small end mark keep five or more links light. The dash
  and dot separates them from the even dashes of `message`, `publish`, and
  `consume` and from the dots of `query`. The highlighted flow takes 810 ms for one period of
  16.2 units, which is the speed of the other flow.

### Container

A container is a boundary that a link crosses, so it has a mark of its own at
its edges. A module has no such mark at any level. The first child of the node
is `<path class="bracket" d="...">`, which is a closed outline 4 units thick.
`T` is 50 and `B` is 34.

| Kind | Mark | `d` |
|---|---|---|
| `container-process` | a pair of brackets | `L + R` |
| `container-gateway` | the left bracket is open at the datum, where requests pass through it | `U + R` |
| `container-run` | a heavy bar closes the right side, because the process ends | `L + E` |
| `container-store` | a line above and a line below, as in a data flow diagram | `S` |
| `container-log` | a graduated line that continues past the label, with no edge | `G` |

```text
L = M0 -T H10 V-T+4 H4 V B-4 H10 V B H0Z
R = M W -T H W-10 V-T+4 H W-4 V B-4 H W-10 V B H W Z
U = M0 -T H10 V-T+4 H4 V-9 H0Z M0 9 H4 V B-4 H10 V B H0Z
E = M W-6 -T H W V B H W-6Z
S = M0 -T H W V-T+4 H0Z M0 B-4 H W V B H0Z
G = M0 -2 H W-26 V2 H0Z M W-20 -2 h9 v4 h-9Z M W-5 -2 h5 v4 h-5Z
```

- The text starts at x = 20, and `W` is the end of the text plus 20. For the
  log, the text starts at 0, `W` is its end plus 34, and `metaY` is 28. Its
  `path.log-ticks` has one division `M{x} 2v8` for each x = 6, 16, 26, ... up
  to `W - 28`.
- The datum runs from 0 to `W`. A store and a log have no `line.datum`. Links
  attach at `(-7, slot)` and `(W, 0)` as for every element.
- The bracket of a cluster is `L + R` around the field of the group with
  lips of 18 in place of 10, and its corners are inset 12 from the edge of the
  field. The cluster of a store uses `S`. The cluster of the log uses `G` on
  the lower edge of the field, across its whole width.
- The field of a container cluster extends 52 to the left of its members, 46
  to the right, 92 above, and 42 below. Its label has its baseline 38 below the
  top, and the meta text 19 below that.
- `body[data-planned]` states that the profile is planned. Every mark of a
  container is then hollow: the same outline without a fill. The contrast stays
  the same.

```html
<g class="group" data-group="container" data-kind="container-process">
  <path class="group-field" d="..."/>
  <path class="group-bracket" d="..."/>
  <text class="group-label" x y>orderflow</text>
  <text class="group-meta" x y="label y + 19">one process</text>
</g>
<g class="group" data-group="module">
  <path class="group-field" d="..."/>
  <text class="group-label" x y>inventory</text>
</g>
```

### Reach

- A published element has a terminal: `<circle class="terminal" r="4"/>` at
  the left end of its datum, where links arrive. A private element has no
  terminal, a hairline datum, and a softer label. The sign comes from circuit
  drawing, where a terminal is a point to which an outside wire connects.
- `g.node[data-reach="any"]` shows the terminal, and every other value of
  `data-reach` hides it. `data-used="false"` leaves the terminal hollow,
  because no other module uses the element, and otherwise it is filled.
- `data-crosses="module"` or `data-crosses="container"` on `g.edge` or
  `path.link` marks a link that leaves its group. A map that has at least one
  such link carries `svg.map[data-crossings]`, and its other links are then
  drawn at 0.6 of their width.
- A link that crosses containers also has
  `<path class="link-cross" d="M-5 6L-1 -6M1 6L5 -6"/>`, which draws a break in
  the line. Every link in a planned profile that has it uses the network. It
  is translated to the midpoint of the path and rotated by the direction of the
  path there, so the breaks of links that share an end stay apart. In a cluster
  by container it stands where the link meets the bracket.
- A map in which every link crosses does not carry `data-crossings`, because
  the comparison of widths then has no subject.
- The legend explains the break with `<i class="sample" data-crosses></i>` and
  the text "crosses the network".
- A module at the level `modules` states both parts below its datum. The
  first line lists what it publishes and the second what it keeps private. The
  size `modules` then has the `bottom` 50.

```html
<text class="offer" y="21"><tspan class="word">publishes</tspan> @4 ~>2</text>
<text class="keep"  y="41"><tspan class="word">private</tspan> $2</text>
```

### Camera

- Fitting a scene leaves 60 pixels at the top of the stage for the dials, and
  44 at the foot while `.profile-note` is present.
- The camera shows a scene at a scale from 0.45 to 1.6, and fitting a scene
  stops at 1.25.
- Below 0.8 the page sets `svg.map[data-zoom="far"]`, which removes the meta
  line, the marks, and the link notes. No text is then set below 11 CSS
  pixels.

### Motion

| Change | Duration | Easing |
|---|---|---|
| Hover, selection, dimming | 140 ms | `ease-out` |
| Pointer of a rail, index of the scale | 420 ms | `cubic-bezier(0.3, 0.9, 0.2, 1)` |
| Descent and ascent between levels | 560 ms | `cubic-bezier(0.55, 0, 0.1, 1)` |
| Flow of an event, one dash period of 14 units | 700 ms | linear, repeated |
| Flow of a message, one dash period of 21 units | 1050 ms | linear, repeated |
| Flow of a change, one dash period of 16.2 units | 810 ms | linear, repeated |

With `prefers-reduced-motion: reduce` every change is immediate and the flow
stands still.

## Workspaces of the Architect lens

### Boundary

The view reads from left to right as the map does: the modules that use the
module, the line of its interface, what it publishes, and what it keeps
private. The texture of the field stops at the line. Rows have a fixed height
of 34, so the page computes the links without measuring the text.

```html
<div class="boundary" style="--rows:8">
  <h2>inventory<span class="sigil">::</span></h2>
  <p class="boundary-head">
    <span>used by</span><span>published</span><span>private</span></p>
  <svg class="boundary-links">
    <g class="edge" data-kind="call">
      <path class="link" d="..."/>
      <path class="link-end" d="..." transform="translate(193 17)"/></g>
  </svg>
  <ol class="boundary-users">
    <li style="--row:1.5"><a href="#">app</a><small>main</small></li></ol>
  <ol class="boundary-published">
    <li data-kind="service" data-used="true">
      <a href="#">@Inventory.stock</a><small>2 uses</small></li>
    <li data-kind="stream" data-used="false">
      <a href="#">Inventory~>Restocked</a><small>no use</small></li></ol>
  <ol class="boundary-private">
    <li data-kind="entity"><a href="#">$Stock</a><small>3 methods</small></li></ol>
</div>
```

- `svg.boundary-links` is 200 wide. Its left edge is the right end of the
  users and its right edge is the line of the interface. The centre of row `r`,
  counted from 0, is `y = 34 * r + 17`.
- `--row` places a user at the mean row of the items that it uses, and two
  users stay at least 1.4 rows apart.
- A link from a user to an item runs from `(0, user y)` to `(193, item y)`:
  `M0 uy H14 C100 uy 93 iy 179 iy H 193-E`. The link of a consumer runs in the
  other direction and has its end mark at the user, at `x = 7`, rotated by 180
  degrees.
- When a user both calls and consumes, its calls leave at the row centre and
  its events arrive 11 units below it.
- The terminal of an item is filled when another module uses it and hollow
  otherwise. Private items have no terminal.
- `li.is-group` in a list is a row of its own that carries a heading.

### Access

```html
<table class="access">
  <thead><tr><th>Declaration</th><th>Reach</th><th>orders</th><th>inventory</th>
    <th>fulfilment</th><th class="is-outside">outside</th></tr></thead>
  <tbody>
    <tr><th scope="rowgroup" colspan="6">inventory</th></tr>
    <tr data-reach="any"><th scope="row"><a href="#">@Inventory.release</a></th>
      <td class="reach">every module</td>
      <td data-access="allowed"></td>
      <td data-access="own"></td>
      <td data-access="used">1</td>
      <td class="is-outside" data-access="none"></td></tr>
  </tbody>
</table>
```

| `data-access` | Mark |
|---|---|
| `used` | a filled terminal with the number of uses beside it |
| `allowed` | a hollow terminal |
| `none` | a short dash |
| `own` | an empty cell, because the module declares the item |
| `open` | an arrow, for a route that every client can reach |

A row is 24 high, so 60 rows need 1440 pixels, and the head stays in view.
Each cell carries a `title` or visually hidden text that states its state in
words.

## Controls of the frame

```html
<div class="profiles" role="radiogroup" aria-label="Deployment profile">
  <button role="radio" aria-checked="true">Monolith</button>
  <button role="radio" aria-checked="false" data-planned>Multi-process
    <small>planned</small></button>
  <button role="radio" aria-checked="false" data-planned>Cluster
    <small>planned</small></button>
</div>
<div class="grouping dial" role="radiogroup" aria-label="Division">
  <button role="radio" aria-checked="true">Containers</button>
  <button role="radio" aria-checked="false">Modules</button>
</div>
<p class="profile-note">The compiler does not build this target yet. ...</p>
```

- `.profiles` is a block of three interlocked keys above the scale. One key is
  pressed at a time. Keys set what the instrument measures, and the dial of the
  lenses sets who reads it. A planned key is an outline without a body, which
  is the same sign as the hollow mark of a planned container.
- `.grouping` stands at the right end of the row of the workspaces.
- `.profile-note` is one line at the foot of the stage. It is present only
  while `body[data-planned]` is set.

## Page frame

The grid of `.frame` has the columns 172, the stage, and 392 for the pane, and
the rows 64, the keys of the profile, the stage, and 40. `.frame.is-paneless`
removes the pane.

```html
<nav class="scale" style="--at:2"><ol>
  <li><button>System<span class="scale-count">1</span></button></li> ...
  <i style="--at:1;--n:6"></i></ol>
  <div class="scale-index"></div></nav>
```

- `.scale` is the vertical rail of the five levels. `--at` on it is the current
  level from 0 to 4 and moves `.scale-index`. Between two levels, the rail has
  one division for each element of the lower level, and `--n` states their
  number. The graduation therefore shows the size of the program.
- `.dial` is a horizontal rail, used by `.lenses`, `.workspaces`, and
  `.grouping`. The pointer stands under the child with `aria-checked="true"` or
  `aria-selected="true"`.
- `.readout` is a slot with the path of the selection and an optional
  `.readout-note`. `.legend` holds `span` elements with an `i.sample`. It lists
  only the kinds that the current map contains, each with one word and with the
  full explanation in `title`. A legend that is wider than the footer hides its
  last items.
- `.key` is a pressable key and `.finder` is the key that opens `.palette`.

## Inspector

`.pane h2` states the element, `.where` its kind and place, `.sig` its
signature, and `.doc` its comment. Each `h3` starts a section, carries its
count in `output`, and is followed by an etched rule.

- `ul.refs > li` holds `i.sample[data-kind]`, `a.ref[data-kind]`, and `small`.
  The sample draws the line of the relation, so a list repeats the vocabulary of
  the map.
- `dl.facts` pairs a term with a value, and `table.grid` has `.num` for columns
  of numbers and `.is-gap` for an absent value.
- `.err` sets an error. `.note[data-tone]` starts with a sign in Iosevka Term:
  `!` for `fail`, `?` for `warn`, `+` for `good`, `~>` for `async`, `$` for
  `store`, and `>` for `accent`.

## Workspaces of every lens

A workspace that is not a map is `div.workspace` with an `h2` and `p.lede`.

| Class | Structure |
|---|---|
| `.body-view` | `div.flow > svg` and `ol.source`, whose `--first` is the number of the line before the first one. Every line is `--row`, 24 pixels, high. |
| `.source > li` | the line in a `span` with tokens, and an optional `span.line-note[data-tone]`. `is-lit` marks the current line. |
| `.trace` | `--steps`, `.trace-axis > span[--at]`, and `ol > li` with `.trace-label[--depth]` and `.trace-lane > .span[data-kind][--from][--to]`. `li.is-detached` starts work that an event activates, and `.span.is-late` puts the note of a span on its left. |
| `.matrix` | a table whose `td[data-n][data-kind]` has `--weight`. `is-self`, `is-cross`, `is-selected`, and `is-cycle` are states. |
| `.ledger` | `table.grid` with a `th[scope=rowgroup]` for each module |
| `.placement` | `header` and `ol > li` with the label, `.rail` with one radio button for each process, and the consequence |
| `.palette` | `input` and `ol > li[aria-selected]` with `.sigil`, `.label` with `mark`, and `.where` |
| `.diagnostics` | `ol > li` with `.where`, `.message`, and `pre` with `.caret` |

### Flow of a body

The flow is a track beside the source. The centre of line `i`, counted from 0,
is `24 * i + 12`. `path.track` is the main path at x = 20, and
`path.track[data-kind=handle]`, `[data-kind=arm]`, and `[data-kind=loop]` are the
branches, which stand 20 units to the right for each depth. `path.stop` marks
an operation with its origin on the track:

| `data-kind` | `d` |
|---|---|
| `entry` | `M-6 0H6` |
| `return`, `error` | `M-7 0H7` |
| `call` | `M0 0H8M8 -5L18 0L8 5Z` |
| `message` | `M0 0H4M7 0H11M11 -5L21 0L11 5Z` |
| `store` | `M0 0H8M8 -4H16V4H8Z` |
| `publish` | `M0 0H5M8 0H16M10 -5L16 0L10 5` |
| `query` | `M0 0H2M5 0H7M10 0H16M12 -4L16 0L12 4` |

Source tokens are `.t-kw` keyword, `.t-ty` type and entity, `.t-sv` service,
`.t-en` enumeration, `.t-er` error, `.t-st` string, `.t-nu` number, `.t-co`
comment, and `.t-fn` function.

## States

| State | Element | Link |
|---|---|---|
| hover | full ink and a datum of 2 | thicker |
| selected | datum in the index colour, 3 thick, on a pool of light | the index colour |
| dimmed | opacity 0.26 | opacity 0.26 |
| up, it depends on the selection | datum in the index colour, dashes 11 4 | thicker |
| down, the selection depends on it | datum in the index colour, solid | thicker |
| `fail` | datum in dash and dot, a mark in words | the colour of failure and a mark in words |
| `warn` | a mark in words | the colour of a warning |

## Colour and type

`theme.css` defines each token once with `light-dark()`.
`body[data-theme=light]` and `[data-theme=dark]` select a side, and a page
without the attribute follows the system.

| Token | Light | Dark | Least contrast, light and dark | Encodes |
|---|---|---|---|---|
| `--field` | `#f3edf5` | `#1f2430` | ground | the outside |
| `--field-high` | `#f8f3f9` | `#232937` | ground | the inside of a group |
| `--ink` | `#22233b` | `#dcdcd6` | 11.5 and 8.8 | labels |
| `--ink-2` | `#41435f` | `#b9bdb8` | 7.2 and 6.3 | running text and calls |
| `--ink-3` | `#5b5c78` | `#9ba4b0` | 4.9 and 4.8 | secondary text |
| `--logo` | `#726599` | `#9d8fc9` | 3.9 and 4.1 | the logotype |
| `--index` | `#b2606d` | `#ffa759` | 3.3 and 6.3 | the current position |
| `--index-ink` | `#8d4050` | `#ffa759` | 5.3 and 6.3 | text in the role of the index |
| `--async` | `#66519c` | `#d4bfff` | 4.9 and 7.3 | messages, events, and changes |
| `--data` | `#34609d` | `#73d0ff` | 4.8 and 7.0 | entities and queries |
| `--fail` | `#ab1f3d` | `#ff8b85` | 5.3 and 5.3 | failure |
| `--warn` | `#835500` | `#ffcc66` | 4.8 and 8.1 | warning |
| `--good` | `#2e6e37` | `#bae67e` | 4.6 and 8.4 | handled or safe |

The contrast ratios are the least of the values on the plain field, the
clearing, the darkest facet of the texture, and the pane. Text needs 4.5 and
graphics need 3. `--index` colours pointers and rules only, and text in that
role uses `--index-ink`.

- Barlow Condensed sets labels and headings: 46 for the program, 34 for a
  module, 32 for a container, 25 for a unit, 19 for a routine, 36 for the title
  of the inspector, and 20 for its sections.
- Barlow Semi Condensed sets running text at 16 and secondary text at 14 to 15.
  No text is set below 12 pixels at scale 1.
- Iosevka Term sets sigils, source, and identifiers, and its ligatures draw
  `~>`, `->`, and `<~`.
- Corners have a radius of 2 or 3 pixels on physical parts, 26 units on a
  clearing, and none on tables and brackets.

## Fonts

The page includes five subsets from the website: Barlow Condensed Regular,
Barlow Semi Condensed Regular, Bold, and Italic, and Iosevka Term. Each is
licensed under the SIL Open Font License 1.1, which requires that the licence
text and these copyright lines accompany every distribution of the fonts:

- Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow)
- Copyright 2015-2025, Renzhi Li (aka. Belleve Invis, belleve@typeof.net)

`web/fonts/OFL.txt` carries the licence text and both lines, and so does the file
`THIRD-PARTY-NOTICES` in the root of the repository.
