# Open points

## Next steps

1. A code window beside the loom shows the source of the current step,
   highlights its line, and changes the file when the flow enters another
   module. When parallel paths are active, it has to show more than one place.
2. The stepper stops at a branch point and lets the reader choose the branch.
   The `Outcome` list then has no purpose, because it repeats that choice in
   the form of source text.

## Known faults

- When parallel paths are active, the ring and the status line show only one of
  them. They should show all of them. An example is step 11 of `@Orders.place`
  in orderflow, where `find $Stock` and `create $Progress` arrive at the same
  time.
- A small hollow circle has two meanings: a branch point, and a step that
  depends on a condition. It should mark branch points only.
- Labels of faint branches can lie across a line where several branches start
  close to each other.
- After the reader forces `Duplicate!` in greetings without an earlier call, the
  response has a `?` in place of the user, because no instance is stored.

## Decisions

- The loom is off, by the constant `OFFERED` in `cmd/rcatlas/web/loom.js`. The
  next steps and the known faults above apply to the loom.
- The loom can place branches on planes in depth. The field `session.deep` in
  `cmd/rcatlas/web/loom.js` enables this, and it is off. The two-dimensional
  drawing is the current direction.
- The map and the persona lenses are in the code, but the page has no control
  that opens the lenses. It is undecided whether they stay.

## Checks

- `Atlas.embed` was checked in Chrome with the style sheet of ritchie.dev. These
  checks are not part of the tests, except for the custom properties.
- The Go tests cover the model, the assembly of the pages, and the server. The
  scripts of the page have no automated tests.
- The stepper was run through every entry of greetings and orderflow. Other
  programs and the planned profiles have not been checked with it.
- The uses in the map of the modules were compared with a second derivation for
  laboratory and orderflow. The comparison is not part of the tests.
- The citations in `LAYOUT.md` have not been verified.
