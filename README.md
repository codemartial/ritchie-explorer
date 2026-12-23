# Ritchie Explorer

Ritchie Explorer shows how a [Ritchie](https://github.com/codemartial/ritchie)
program works. Its command is `rcatlas`. It derives every fact from the checked
program and writes one self-contained HTML page.

The page opens with the loom, which is a sequence diagram that runs from left to
right. Each row is an element of the program, such as a service, an entity, an
event stream, or the queries of a module. Each vertical line is a call, an
event, or a change. Each entry of the program has its own diagram.

- The form below the diagram calls an entry with inputs. The page evaluates the
  source with these inputs and draws the path that the request takes.
- `Step` advances the request by one call, return, or event, and the button to
  its left goes back by one. The keys `.` and `,` do the same. The play button
  runs the request without stops.
- A faint path is a branch that the request does not take. A click on it makes
  it the path of the request.
- Red marks calls and purple marks events and changes.

The horizontal axis states the order of the work and not its duration, because
the page has no measurements.

## Build

The explorer uses internal packages of the Ritchie compiler. It builds against a
checkout of the compiler repository in `../Ritchie`, and that checkout must
contain `driver.Load`, which returns the checked source program together with
its kernel program.

```sh
go install ./cmd/rcatlas
```

## Use

```sh
rcatlas                              # serve the enclosing project and open it
rcatlas orderflow.ritchie.toml       # serve one project
rcatlas --html=orderflow.html ...    # write one self-contained page
rcatlas --json ...                   # write the model
```

## Contents

| Path | Content |
|---|---|
| `cmd/rcatlas/` | the command, the server, and the page in `web/` |
| `internal/atlas/` | the model of a program and its extraction from the compiler |
| `docs/DESIGN.md` | the levels, the profiles, the model, and the scripts of the page |
| `docs/LAYOUT.md` | the order of the rows and the positions of the steps |
| `docs/VISUAL.md`, `docs/LENSES.md` | the drawing of the map and the persona lenses |
| `docs/OPEN-POINTS.md` | the open work and the known faults |

## License

Ritchie Explorer is licensed under [FSL-1.1-ALv2](LICENSE). The embedded fonts
have their own license, which [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES) states.
