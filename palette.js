// DPC Palette: a section in the reader's item pane, one row per meaning in
// Bradley's colour code (palette-data.js, generated from dpc/colours.py).
// Left button: the highlighter in that colour. Right button: a note in it.
// Clicking the lit button again puts the reader back on the pointer.
//
// The tool is set through the reader's own setTool({type, color}), reached as
// reader._internalReader with the argument cloned into the reader's iframe,
// the same way Zotero's reader.js calls navigate().
//
// No top-level const or let: this file is loaded with loadSubScript, and a
// plugin reload must not trip over a redeclaration.

DPCPalette = {
	HTML_NS: "http://www.w3.org/1999/xhtml",
	SVG_NS: "http://www.w3.org/2000/svg",
	id: null,
	version: null,
	rootURI: null,
	paneID: null,
	active: null, // "highlight|#ff6666" for the button last switched on

	init({ id, version, rootURI }) {
		this.id = id;
		this.version = version;
		this.rootURI = rootURI;
	},

	register() {
		this.paneID = Zotero.ItemPaneManager.registerSection({
			paneID: "dpc-palette",
			pluginID: this.id,
			header: { l10nID: "dpc-palette-header", icon: this.rootURI + "icons/palette.svg" },
			sidenav: { l10nID: "dpc-palette-sidenav", icon: this.rootURI + "icons/palette.svg" },
			onItemChange: ({ tabType, setEnabled }) => {
				setEnabled(tabType === "reader");
				return true;
			},
			onRender: ({ doc, body }) => this.render(doc, body),
		});
		if (!this.paneID) Zotero.debug("DPC Palette: registerSection refused the pane");
	},

	unregister() {
		if (this.paneID) Zotero.ItemPaneManager.unregisterSection(this.paneID);
		this.paneID = null;
	},

	addToWindow(window) {
		const doc = window.document;
		if (!doc.getElementById("dpc-palette-stylesheet")) {
			const link = doc.createElementNS(this.HTML_NS, "link");
			link.id = "dpc-palette-stylesheet";
			link.rel = "stylesheet";
			link.href = this.rootURI + "style.css";
			doc.documentElement.appendChild(link);
		}
		window.MozXULElement.insertFTLIfNeeded("dpc-palette.ftl");
	},

	removeFromWindow(window) {
		const doc = window.document;
		doc.getElementById("dpc-palette-stylesheet")?.remove();
		doc.querySelector('[href="dpc-palette.ftl"]')?.remove();
	},

	addToAllWindows() {
		for (const win of Zotero.getMainWindows()) {
			if (win.ZoteroPane) this.addToWindow(win);
		}
	},

	removeFromAllWindows() {
		for (const win of Zotero.getMainWindows()) {
			if (win.ZoteroPane) this.removeFromWindow(win);
		}
	},

	render(doc, body) {
		const list = doc.createElementNS(this.HTML_NS, "div");
		list.className = "dpc-palette";
		for (const row of DPC_PALETTE) {
			const line = doc.createElementNS(this.HTML_NS, "div");
			line.className = "dpc-palette-row";
			const label = doc.createElementNS(this.HTML_NS, "span");
			label.className = "dpc-palette-label";
			label.textContent = row.label;
			label.title = row.meaning;
			line.append(label, this.button(doc, row, "highlight"), this.button(doc, row, "note"));
			list.append(line);
		}
		body.replaceChildren(list);
	},

	button(doc, row, type) {
		const button = doc.createElementNS(this.HTML_NS, "button");
		const key = `${type}|${row.hex}`;
		button.className = `dpc-palette-btn dpc-palette-${type}`;
		button.dataset.key = key;
		button.style.setProperty("--dpc-colour", row.hex);
		const what = type === "highlight" ? "Highlight" : "Note";
		button.title = `${what}: ${row.label} (${row.meaning})`;
		button.setAttribute("aria-label", `${what} in ${row.name}, ${row.label}`);
		button.setAttribute("aria-pressed", String(this.active === key));
		if (type === "note") button.append(this.noteGlyph(doc));
		button.addEventListener("click", () => this.choose(doc, type, row.hex));
		return button;
	},

	noteGlyph(doc) {
		const svg = doc.createElementNS(this.SVG_NS, "svg");
		svg.setAttribute("viewBox", "0 0 16 16");
		svg.setAttribute("aria-hidden", "true");
		const path = doc.createElementNS(this.SVG_NS, "path");
		path.setAttribute("d", "M2 2h12v8l-4 4H2z M10 14v-4h4");
		svg.append(path);
		return svg;
	},

	cloneInto(obj, win) {
		const utils = typeof Cu !== "undefined" ? Cu : Components.utils;
		return utils.cloneInto(obj, win);
	},

	activeReader(win) {
		const tabID = win.Zotero_Tabs?.selectedID;
		return tabID ? Zotero.Reader.getByTabID(tabID) : null;
	},

	choose(doc, type, color) {
		const reader = this.activeReader(doc.defaultView);
		if (!reader || !reader._internalReader) {
			Zotero.debug("DPC Palette: no reader in the selected tab");
			return;
		}
		const key = `${type}|${color}`;
		const off = this.active === key;
		const params = off ? { type: "pointer" } : { type, color };
		try {
			reader._internalReader.setTool(this.cloneInto(params, reader._iframeWindow));
		} catch (e) {
			Zotero.logError(e);
			return;
		}
		this.active = off ? null : key;
		for (const b of doc.querySelectorAll(".dpc-palette-btn")) {
			b.setAttribute("aria-pressed", String(b.dataset.key === this.active));
		}
	},
};
