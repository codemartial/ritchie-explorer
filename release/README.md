# Ritchie Explorer

Ritchie Explorer draws a map of a [Ritchie](https://github.com/codemartial/ritchie)
program: its modules, what each one contains, and how they work together. It runs
on your own computer, and you don't need to install Go or the Ritchie compiler.

## Getting started

Open a terminal in this folder and give `rcatlas` a folder with Ritchie programs:

```sh
bin/rcatlas --open /path/to/programs
```

Your browser opens with a list of the programs. Click one to see its map, and
click **Help** at the top of any page to learn how to use it. Press Ctrl+C in the
terminal to stop.

On Windows, the command is `bin\rcatlas.exe`.

If you don't have a Ritchie program yet, try the
[examples](https://github.com/codemartial/ritchie/tree/main/docs/examples).

## If macOS blocks the app

The app isn't notarized by Apple, so macOS may block it if you downloaded it with
a browser. To allow it, open System Settings, go to Privacy & Security, and click
**Open Anyway**.

## What's in this folder

| Path | What it is |
|---|---|
| `bin/rcatlas` | The explorer |
| `bin/rcmodel` | A tool that creates the data for a map on your own web page |
| `embed/` | The scripts and styles for that map. **Help** explains how to use them. |
| `LICENSE` | The license, FSL-1.1-ALv2 |
| `THIRD-PARTY-NOTICES`, `third-party/` | The licenses of the fonts and libraries |

## Getting help

If something doesn't work, please [open an
issue](https://github.com/codemartial/ritchie-explorer/issues) and include the output of
`bin/rcatlas --version`.
