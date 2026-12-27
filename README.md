# Ritchie Explorer

Ritchie Explorer is a website that shows how [Ritchie](https://github.com/codemartial/ritchie)
programs work. Its command `rcatlas` is the web server. The home page lists the
programs of the directories that the server receives, and each program has its
own address, such as `/programs/orderflow`. The server derives every fact from
the checked program and compiles the current source for each request.

The page of a program shows the map of its modules. Each card is a diagram of
one module: its services, types, entities, and events, with lines from each
element to the elements that it uses. A click on a service shows its endpoints.
A solid line is a use, and a dashed line is an event on its way from the element
that publishes it to the service that consumes it. An arrow between two cards
leads from the element that contains the use to the element that it uses, and
its label states the routine. The pointer on an arrow shows the elements that
take part in its operation, and the pointer on an element shows its own lines
and each place where it appears. A click selects an element, and a second click
on a routine opens its source.

The horizontal axis states the order of the work and not its duration, because
the page has no measurements.

## Build

The explorer uses internal packages of the Ritchie compiler, so its build needs
the compiler source. `RITCHIE_ROOT` states the root of a checkout, which must
contain `driver.Load`. The built command does not need the checkout.

```sh
export RITCHIE_ROOT=/path/to/Ritchie
make build      # write bin/rcatlas and bin/rcmodel
make test       # run vet and the tests
make install    # install both commands with go install
```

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
read the source of the listed programs. The server answers requests for its IP
addresses, for `localhost`, and for the host name of the machine, and it refuses
any other host.

`rcatlas` also writes one program to a file:

```sh
rcatlas --html=orderflow.html orderflow.ritchie.toml    # one self-contained page
rcatlas --json orderflow.ritchie.toml                   # the model
```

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
| `internal/atlas/` | the model of a program and its extraction from the compiler |
| `docs/DESIGN.md` | the levels, the profiles, the model, and the scripts of the page |
| `docs/LAYOUT.md` | the order of the rows and the positions of the steps |
| `docs/VISUAL.md`, `docs/LENSES.md` | the drawing of the map and the persona lenses |
| `docs/OPEN-POINTS.md` | the open work and the known faults |

## License

Ritchie Explorer is licensed under [FSL-1.1-ALv2](LICENSE). The embedded fonts
have their own license, which [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES) states.
