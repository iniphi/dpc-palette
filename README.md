# DPC Palette

A Zotero 7+ plugin that puts a seven-colour reading code into the PDF reader. It adds a side-pane palette with one row per meaning (Important, Don't buy it, Quote, Unclear, Link, Context, Reference), each with a highlighter, a note and a box-a-figure button in that colour; a row of named buttons in the selection popup; and an optional tap to a small local watcher when a "waking" colour is used. Grey is never offered.

**Unofficial.** This plugin is not made, endorsed or supported by Zotero or the Corporation for Digital Scholarship, nor by Anthropic. Zotero is a trademark of its owner.

## How this was built

Vibe-coded. The code was written by Claude in Claude Code, and directed, reviewed and tested by Bradley Higginson. Read it before you trust it; it is small.

## Install

1. Download the `.xpi` for the latest version from the Releases page of this repository.
2. In Zotero: Tools > Plugins > the gear icon > Install Add-on From File, and choose the `.xpi`.
3. Updates arrive automatically through Zotero's normal add-on update check.

## Use

Open a PDF in the reader and look in the right-hand pane for the palette. Click a highlighter button to make that the active tool; click it again to go back to the pointer. Select text and the popup shows a "DPC" row of seven named buttons; while the popup is open, the keys 1-7 do the same (bare digits only, never inside a text field).

The colour code:

| Key | Colour | Meaning |
|---|---|---|
| 1 | yellow | Important |
| 2 | orange | Don't buy it (an objection) |
| 3 | blue | Quote |
| 4 | red | Unclear |
| 5 | purple | Link |
| 6 | magenta | Context |
| 7 | green | Reference |

**For.** Under the colours, add the things you read for: a chapter, a talk, a colleague. With a mark selected, a click files it there (a tag, `for:<name>`). With none selected, the button stays lit and files each new mark until you click it again. Right-click removes a button; filed marks keep their tag.

**Where you are.** Minutes left before the references, and the sections behind and ahead. The plugin draws a map; it does not make one. It reads `dpc-maps/<attachment key>.json` in the Zotero data directory: `{"version": 1, "pages": [words per page], "body_end": words before the references, "end_title": "References", "sections": [{"title", "page" (from 0), "gist", "at" (word offset)}]}`. The reading speed starts at 200 words a minute; set your own with the two buttons.

Optional watcher: when a mark in a waking colour is added or recoloured, the plugin sends a small JSON message (annotation key, attachment key, colour, event, time) to `http://127.0.0.1:23131/dpc/event`. The port can be changed with the preference `extensions.dpc-palette.port`. It only talks to localhost, and does nothing if nothing is listening: the request has a short timeout and errors are ignored.

## Thanks

Built on Zotero's plugin API. It copies no Zotero code.

## Licence

MIT. See `LICENSE`.
