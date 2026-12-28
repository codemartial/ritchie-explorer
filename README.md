# Ritchie Explorer

Ritchie Explorer is a website that shows how [Ritchie](https://github.com/codemartial/ritchie)
programs work. Its command `rcatlas` is the web server. The home page lists the
programs of the directories that the server receives, and each program has its
own address, such as `/programs/orderflow`. The server derives every fact from
the checked program and compiles the current source for each request.

![The map of the modules of the example program orderflow](docs/orderflow.png)

The page of a program shows the map of its modules. Each card is a diagram of
one module. Clicking on a module zooms into it and reveals more details.
Clicking on a service in either view shows its endpoints. A solid line is a use,
and a dashed line is an event on its way from the element that publishes it to
the service that consumes it. An arrow between two cards leads from the element
that contains the use to the element that it uses, and its label is the method
or endpoint being called. The pointer on an arrow shows the elements that take
part in its operation, and the pointer on an element shows its own lines and
each place where it appears. A click selects an element, and a second click on a
routine opens its source.

The horizontal axis states the order of the work and not its duration, because
the page has no measurements.

## Download

The [releases of the Ritchie
repository](https://github.com/codemartial/ritchie/releases) hold the archives
for macOS, Linux, and Windows, each for amd64 and arm64. The commands in an
archive need neither Go nor the compiler. This command shows the programs below
a directory and opens the website in the browser:

```sh
bin/rcatlas --open /path/to/programs
```

The [README of the archives](release/README.md) describes the first start.

## Build

The build needs Go 1.27, `make`, and the source of the Ritchie compiler, because
the explorer uses internal packages of the compiler. `RITCHIE_ROOT` states the
root of a checkout. These packages can change with each commit of the compiler.
The explorer was last tested with the compiler release `2026-12-28-ef724bdc`.
The built commands do not need the checkout.

```sh
git clone --branch 2026-12-28-ef724bdc https://github.com/codemartial/ritchie.git
export RITCHIE_ROOT="$PWD/ritchie"
```

The other commands run in the root of this repository:

```sh
make build      # write bin/rcatlas and bin/rcmodel
make test       # run vet and the tests
make install    # install both commands with go install
make release    # write the archives of every platform and their checksums to dist/
```

`make release` needs a compiler checkout at a release tag and no uncommitted
changes in either repository. It publishes nothing.

Each of these targets writes `go.work`, which directs the Go command and the
editor to `RITCHIE_ROOT`. Git ignores this file.

## Run

```sh
make serve                                 # the examples of RITCHIE_ROOT on 127.0.0.1:7826
make serve LISTEN=:7826                    # the same on every network interface
make serve LISTEN=:7826 PROGRAMS=/path/to/programs    # every program below another directory
```

`make serve` runs `rcatlas --listen=ADDRESS DIRECTORY`. The server prints each
URL that reaches it.

The website has no login. With `LISTEN=:7826`, every machine on the network can
read the source of the listed programs. The website is accessible on the LAN by
its LAN IP, LAN hostname, `localhost` or `127.0.0.1`.

`rcatlas` can also export a program's atlas to a file:

```sh
rcatlas --html=orderflow.html orderflow.ritchie.toml    # one self-contained page
rcatlas --json orderflow.ritchie.toml                   # the model
```

`rcatlas --version` prints the version of the explorer and of the compiler that it
contains.

## Embed the map in another page

`rcmodel` writes the part of a model that the map of the modules reads. It links
neither the web server nor the pages, and it reads the source on standard input
or from a file:

```sh
rcmodel < hello.ri > hello.json
```

`Atlas.embed` draws that model inside an element of any page. The page needs
five files of `cmd/rcatlas/web/`, in this order and after its own style sheets:

```html
<link rel="stylesheet" href="embed.css">
<link rel="stylesheet" href="modules.css">
<script src="index.js"></script>
<script src="modules.js"></script>
<script src="embed.js"></script>
<script>
  const map = Atlas.embed(document.querySelector("#map"), model, { entry: true });
  addEventListener("resize", map.fit);
</script>
```

[docs/DESIGN.md](docs/DESIGN.md#embedded-map) states the options and the
custom properties.

## Contents

| Path | Content |
|---|---|
| `cmd/rcatlas/` | the command, the web server, and the pages in `web/` |
| `cmd/rcmodel/` | the command that writes the model for an embedded map |
| `HELP.md` | the text of the `Help` button on every page |
| `internal/atlas/` | the model of a program and its extraction from the compiler |
| `internal/version/` | the version that the commands print |
| `release/` | the scripts of `make release` and the README of the archives |
| `docs/DESIGN.md` | the levels, the profiles, the model, and the scripts of the page |
| `docs/LAYOUT.md` | the order of the rows and the positions of the steps |
| `docs/VISUAL.md`, `docs/LENSES.md` | the drawing of the map and the persona lenses |
| `docs/OPEN-POINTS.md` | the open work and the known faults |

The page does not offer the loom and the persona lenses, although the documents
describe them. [docs/OPEN-POINTS.md](docs/OPEN-POINTS.md#decisions) states their
status.

## License

Ritchie Explorer is licensed under [FSL-1.1-ALv2](LICENSE). The embedded fonts
have their own license, which [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES) states.
The release archives also contain the licenses of the compiled modules.
