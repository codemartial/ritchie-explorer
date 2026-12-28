# Ritchie Explorer

Ritchie Explorer shows how [Ritchie](https://github.com/codemartial/ritchie)
programs work. It runs on your own machine, and it needs neither Go nor an
installation of the Ritchie compiler.

| Path | Content |
|---|---|
| `bin/rcatlas` | the web server that shows the programs |
| `bin/rcmodel` | the command that writes the model for a map in another page |
| `embed/` | the style sheets and scripts of that map |
| `LICENSE` | the license of Ritchie Explorer, FSL-1.1-ALv2 |
| `THIRD-PARTY-NOTICES`, `third-party/` | the licenses of the fonts and of the compiled modules |

On Windows the names of the commands end in `.exe`.

## Start

Start the server with a directory that contains Ritchie programs:

```sh
bin/rcatlas --open /path/to/programs
```

The server finds every `*.ritchie.toml` project and every other `*.ri` file
below the directory, and `--open` opens the website in the browser. The address
is http://127.0.0.1:7826/, which only your own machine can reach. A page shows
the current source each time it is loaded. Ctrl+C stops the server.

The public Ritchie repository has example programs in `docs/examples/`.

On macOS, Gatekeeper blocks these commands when a browser downloaded the
archive, because they are not notarized. An archive that `curl` downloaded is not
affected. For a blocked command, System Settings has the button `Open Anyway`
under Privacy & Security.

## Other uses

```sh
bin/rcatlas --html=orderflow.html orderflow.ritchie.toml   # write one self-contained page
bin/rcatlas --json orderflow.ritchie.toml                  # write the model of a program
bin/rcatlas --listen=:7826 /path/to/programs               # serve every network interface
bin/rcatlas --help                                         # list the options
```

The website has no login. With `--listen=:7826`, every machine on the network
can read the source of the listed programs.

## Problems

Reports of problems are welcome as
[issues](https://github.com/codemartial/ritchie/issues) of the Ritchie
repository. A report should contain the output of `bin/rcatlas --version`.

## Compiler version

The explorer contains the Ritchie compiler and accepts the language of that
version. `bin/rcatlas --version` prints it. A program that needs a newer compiler
can be rejected, and the page then shows the diagnostics.

## Map in another page

`rcmodel` writes a model, and `Atlas.embed` draws it inside an element of any
page. The page needs the five files of `embed/` in this order, after its own
style sheets:

```sh
bin/rcmodel < hello.ri > hello.json
```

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

The element needs a width and a height.
