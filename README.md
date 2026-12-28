# Ritchie Explorer

Ritchie Explorer draws a map of a [Ritchie](https://github.com/codemartial/ritchie)
program: its modules, what each one contains, and how they work together. You run
it on your own computer and use it in the browser.

![A map of the orderflow example, with five modules and the calls and events between them](docs/orderflow.png)

You can hover over an arrow to see everything that takes part in a call or an
event, zoom into a module, and open the source code of any method. The map is
drawn from the source code, so it matches the current code each time you load the
page. [HELP.md](HELP.md) explains how to use it, and the **Help** button on every
page shows the same text.

## Download

You can download the explorer for macOS, Linux, and Windows from the [releases of
the Ritchie repository](https://github.com/codemartial/ritchie/releases). Look for
the releases named "Ritchie Explorer". You don't need Go or the Ritchie compiler to
run it:

```sh
bin/rcatlas --open /path/to/programs
```

## Building from source

You need Go 1.27, `make`, and a copy of the Ritchie compiler's source code, because
the explorer uses the compiler's internal packages. These packages can change at
any time, so use the compiler release that the explorer was last tested with:

```sh
git clone --branch 2026-12-28-ef724bdc https://github.com/codemartial/ritchie.git
export RITCHIE_ROOT="$PWD/ritchie"
```

Then run these commands in this repository:

```sh
make build      # build bin/rcatlas and bin/rcmodel
make test       # run go vet and the tests
make install    # install both commands with go install
make serve      # build, then show the compiler's example programs
```

`make serve` prints the address to open. To show your own programs, or to let other
people on your network open the page, set `PROGRAMS` and `LISTEN`:

```sh
make serve PROGRAMS=/path/to/programs LISTEN=:7826
```

There is no login, so with `LISTEN=:7826` anyone on your network can read the source
code of these programs.

Each `make` command also writes a `go.work` file, so that Go and your editor can find
the compiler's packages. Git ignores this file.

## Making a release

```sh
make release
```

This runs the tests and builds the downloads for all platforms in `dist/`. It
doesn't publish anything. Commit your changes first, and make sure that
`RITCHIE_ROOT` is a clean checkout of a compiler release.

## Finding your way around the code

| Path | What it is |
|---|---|
| `cmd/rcatlas/` | The explorer: the command, the web server, and the pages in `web/` |
| `cmd/rcmodel/` | The tool that creates the data for a map on another web page |
| `internal/atlas/` | Reads a program with the compiler and builds the data for the map |
| `internal/version/` | The version that `--version` prints |
| `release/` | The release scripts and the README of the downloads |
| `HELP.md` | The text behind the **Help** button |
| `docs/DESIGN.md` | How the explorer is designed |
| `docs/VISUAL.md` | The visual design |
| `docs/LAYOUT.md`, `docs/LENSES.md` | Two features that are built but switched off: the loom and the lenses |
| `docs/OPEN-POINTS.md` | Known problems and planned work |

## License

Ritchie Explorer is licensed under [FSL-1.1-ALv2](LICENSE). The fonts and libraries
it uses have their own licenses. [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES) has the
details, and each download includes the license texts.
