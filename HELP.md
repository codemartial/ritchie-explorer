# Ritchie Explorer

Ritchie Explorer shows how [Ritchie](https://github.com/codemartial/ritchie)
programs work. The home page lists the programs that the server found, and each
program has its own page. The server derives every fact from the checked program
and compiles the current source each time a page loads.

## The map

The page of a program shows the map of its modules. Each card is a diagram of
one module. Clicking on a module zooms into it and reveals more details.
Clicking on a service in either view shows its endpoints.

- A solid line is a use.
- A dashed line is an event on its way from the element that publishes it to the
  service that consumes it.
- An arrow between two cards leads from the element that contains the use to the
  element that it uses. Its label is the method or endpoint being called.

The pointer on an arrow shows the elements that take part in its operation. The
pointer on an element shows its own lines and each place where it appears. A
click selects an element, and a second click on a routine opens its source.

| Control | Effect |
|---|---|
| `Whole application` | returns from a module to the map |
| `Redraw` | arranges the map again for the size of the window |
| `Export to SVG` | saves the whole map as an SVG file |
| `Find`, or the key `/` | finds an element by its name |
| the key `?` | shows the legend and the other keys |

## Run the server

```sh
rcatlas                                     # every program below the current directory
rcatlas /path/to/programs                   # every program below another directory
rcatlas --open /path/to/programs            # the same, and open the browser
rcatlas --listen=:7826 /path/to/programs    # the same on every network interface
```

The address is `http://127.0.0.1:7826/` unless `--listen` states another one. The
website has no login. With `--listen=:7826`, every machine on the network can
read the source of the listed programs. The website is then accessible on the LAN
by the LAN IP or the LAN hostname of the server.

`rcatlas --help` lists all options, and `rcatlas --version` prints the version of
the explorer and of the compiler that it contains.

## Export a program

`rcatlas` can also export a program's atlas to a file:

```sh
rcatlas --html=orderflow.html orderflow.ritchie.toml    # one self-contained page
rcatlas --json orderflow.ritchie.toml                   # the model
```

## Embed the map in another page

`rcmodel` writes the part of a model that the map of the modules reads. It reads
the source on standard input or from a file:

```sh
rcmodel < hello.ri > hello.json
```

`Atlas.embed` draws that model inside an element of any page. The page needs the
five files of the directory `embed/` in the release archive, in this order and
after its own style sheets:

```html
<link rel="stylesheet" href="embed.css">
<link rel="stylesheet" href="modules.css">
<script src="index.js"></script>
<script src="modules.js"></script>
<script src="embed.js"></script>
<script>
  // model is the parsed content of hello.json.
  const map = Atlas.embed(document.querySelector("#map"), model, { entry: true });
  addEventListener("resize", map.fit);
</script>
```

The element needs a width and a height. The third argument has two options:

| Option | Default | Effect |
|---|---|---|
| `entry` | `false` | shows `main` in the view of its module |
| `least` | `0.7` | the smallest scale, below which the map scrolls inside the element |

## Problems and license

Reports of problems are welcome as
[issues](https://github.com/codemartial/ritchie/issues) of the Ritchie
repository. A report should contain the output of `rcatlas --version`.

Ritchie Explorer is licensed under FSL-1.1-ALv2. The release archive contains the
text in `LICENSE`. `THIRD-PARTY-NOTICES` and the directory `third-party/` contain
the licenses of the fonts and of the compiled modules.
