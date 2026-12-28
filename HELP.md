# Ritchie Explorer

Ritchie Explorer draws a map of a [Ritchie](https://github.com/codemartial/ritchie)
program. The map shows the program's modules, what each module contains, and how
the modules work together. It is drawn from the source code, so when you change
the code, reload the page to see the new map.

## Reading the map

Each card is a module. Inside the card you see its services, entities, types, and
events, with lines that connect them.

- A solid line means that one element uses another.
- A dashed line is an event. It runs from the element that publishes the event to
  the service that receives it.
- An arrow between two cards means that one module uses another. The label tells
  you which method is called or which event is sent, and the arrow has the color
  of the module it points to.

## Getting around

- **Hover over an arrow** to highlight everything that takes part in that call or
  event.
- **Hover over an element** to highlight its connections and every other place
  where it appears.
- **Click a service** to show or hide its endpoints. The number next to its name
  tells you how many it has.
- **Click any other element** to see its details in a side panel.
- **Double-click an endpoint or a method** to open its source code.
- **Click a module's name** to zoom in and see the module in more detail.

| Button | What it does |
|---|---|
| Whole application | Takes you from a module back to the full map |
| Redraw | Rearranges the map to fit the window |
| Export to SVG | Saves the map as an SVG file |
| Find | Searches for an element by name. You can also press `/`. |

Press `Esc` to clear the selection, and press it again to go back to the full map.
Press `?` to see all the shortcuts.

## Starting the server

Give `rcatlas` a folder, and it shows every Ritchie program inside it:

```sh
rcatlas --open /path/to/programs
```

`--open` opens the page in your browser. Without a folder, `rcatlas` uses the
current one. The address is `http://127.0.0.1:7826/`, which only works on your own
computer.

To let other people on your network open it, start it like this:

```sh
rcatlas --listen=:7826 /path/to/programs
```

They can then use your computer's name or IP address. There is no login, so anyone
on the network can read the source code of these programs.

Run `rcatlas --help` to see all the options.

## Saving a program to a file

You can save a program as a single HTML file, which works without the server and
is easy to share. The file includes the program's source code.

```sh
rcatlas --html=orderflow.html orderflow.ritchie.toml
```

You can also save the data behind the map as JSON:

```sh
rcatlas --json orderflow.ritchie.toml > orderflow.json
```

## Adding a map to your own web page

First, use `rcmodel` to create the data for the map:

```sh
rcmodel hello.ri > hello.json
```

Then copy the five files from the `embed` folder of the download to your site, and
load them in this order, after your own style sheets:

```html
<link rel="stylesheet" href="embed.css">
<link rel="stylesheet" href="modules.css">

<div id="map" style="width: 100%; height: 600px"></div>

<script src="index.js"></script>
<script src="modules.js"></script>
<script src="embed.js"></script>
<script>
  fetch("hello.json").then((response) => response.json()).then((model) => {
    const map = Atlas.embed(document.querySelector("#map"), model);
    addEventListener("resize", map.fit);
  });
</script>
```

The map fills the element you give it, so that element needs a width and a height.
You can pass options as a third argument, for example `{ entry: true }`:

| Option | Default | What it does |
|---|---|---|
| `entry` | `false` | Shows the program's `main` function |
| `least` | `0.7` | Sets how far the map can shrink before it scrolls instead |

## Getting help

If something doesn't work, please [open an
issue](https://github.com/codemartial/ritchie-explorer/issues) and include the output of
`rcatlas --version`.

The explorer has the Ritchie compiler built in. If it rejects a program that your
own compiler accepts, you probably need a newer version of the explorer.

## License

Ritchie Explorer is licensed under FSL-1.1-ALv2. You can find the full text in the
`LICENSE` file of the download, next to the licenses of the fonts and libraries it
uses.
