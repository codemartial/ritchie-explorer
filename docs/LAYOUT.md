# Layout of the loom

The loom draws each element as a horizontal row and each relation as one
vertical line at its own position. The horizontal axis is causal order. This
document states how the rows are ordered and how the positions are computed.
The functions are pure, use no random input, and return the same result for the
same program.

## Order of the rows

`order` runs once for each program. The view of one request keeps this order and
leaves out the rows that it does not use, so a row has the same neighbours in
every view.

A module is a contiguous group. The first row of a group is a service or an
entry. If requests enter a service of the group from outside, such a service is
the first row.

The cost of an order is the sum of these terms over all steps:

| Term | Value |
|---|---|
| Length of a line that points downwards | 1 for each row |
| Length of a line that points upwards and is the first to reach its row in the request | 1.8 for each row, and 2.5 once |
| Length of a line that points upwards and returns to a row in use | 1.15 for each row, and 0.1 once |
| The same three terms with each group as one row | factor 2 |
| Deviation from the sequence entry, service, entity, stream, queries within a group | 0.05 for each rank |

A step of the first request has weight 2, a step of another request 0.6, a step
of `main` 0.1, and an entry from outside 0.2, or 1 in the first request. The
folded view has factor 2 because it is the opening view.

The sum of the lengths equals the sum of the weights of the lines that cross
each boundary between two adjacent rows. The weight at a boundary depends only
on the set of rows above it, and not on their sequence. The search therefore
extends sets of rows one row at a time and keeps the cheapest sequence for each
set, as the dynamic program for the minimum linear arrangement does. The result
is exact while no layer exceeds 700 sets. Larger programs keep the 700 cheapest
sets of each layer, and then single groups and single rows move while the cost
decreases.

## Simultaneous routines

`plan` decides by the program and the order of the groups which routines run at
the same time. It does not use the state of the view, so opening an element
does not change the decision.

- Consumers of one event share the position of their first step if the groups
  that they use do not overlap. The page draws one line with a knot for each
  consumer.
- Consumers of different events of one commit start at most 34 px apart and then
  overlap. The consumer whose line passes the groups of another one starts
  first, so its line does not pass a running routine.
- All other steps follow each other. A routine that needs a group of a
  simultaneous routine starts after that routine.

A shared or overlapping position states that the program does not define an
order. The steps of one routine keep separate positions.

## Positions

`columns` runs on every frame of an opening. It visits the steps in the sequence
of the plan and gives each one the smallest position that satisfies its
requirements, which makes the total width minimal for that sequence:

- It has the distance `gap` to the steps that it follows, plus the width of open
  source text between them.
- Its line does not cross the band of an earlier label.
- Its labels do not overlap an earlier label.

Every label stands to the right of its line and is shown. The page keeps rows at
least 50 px apart while an event has its label at the source, because the two
labels of one step cannot be separated horizontally.

A requirement grows from zero to its full extent while a line approaches the
band of a label within 3 px, and while a label grows to a width of 30 px. The
positions are therefore continuous functions of the rows and the widths, and
an opening has no jumps. A label narrower than 30 px can overlap a line or
another label during an opening, and the page draws it transparent at that
time.

`fit` finds the largest common addition to the gaps with which the picture is
not wider than the page. The width grows with that addition, so bisection finds
it. A picture that is wider than the page at the smallest gaps is moved
horizontally.

## Lines that pass rows

`passes` lists the rows between the two ends of a line. The row line is
interrupted where the row is idle. The vertical line is interrupted where a
routine runs, because the bar of a routine states a duration.

`check` lists every overlap between labels, lines, and commit marks. The list
has to be empty for every combination of open and folded modules, and for all
labels of at least 30 px in partly open modules. No automated test runs `check`.

## Literature

- J. Petit, "Experiments on the Minimum Linear Arrangement Problem", ACM Journal
  of Experimental Algorithmics 8, 2003: the arrangement problem and its cuts.
- S. Pupyrev, L. Nachmanson, S. Bereg, A. Holroyd, "Edge Routing with Ordered
  Bundles", arXiv 1209.4227: shared line segments that keep each relation
  identifiable.
- D. Holten, J. J. van Wijk, "A User Study on Visualizing Directed Edges in
  Graphs", CHI 2009: tapered lines that state a direction.
