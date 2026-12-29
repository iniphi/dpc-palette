// DPC Palette: a section in the reader's item pane, one row per meaning in
// Bradley's colour code (palette-data.js, generated from dpc/colours.py).
// Left button: the highlighter in that colour. Middle: a note in it. Right: a box to draw
// round a figure.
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
	priorityColumnKey: null, // the dataKey registerColumn returned
	priorityMenuID: null, // the id registerMenu returned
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
		this.registerPriorityColumn();
		this.registerPriorityMenu();
	},

	// Reading priority (0.4.0): a sortable Priority column in the item list, read from one
	// `priority: N` line in the item's Extra (dpc-logic.js holds the rules).
	registerPriorityColumn() {
		const key = Zotero.ItemTreeManager.registerColumn({
			dataKey: "dpc-priority",
			label: "Priority",
			pluginID: this.id,
			dataProvider: (item) => DPCLogic.prioritySortKey(item.isRegularItem() ? item.getField("extra") : ""),
			renderCell: (index, data, column, isFirstColumn, doc) => {
				const span = doc.createElement("span");
				span.className = `cell ${column.className}`;
				span.textContent = DPCLogic.priorityLabel(data === "9" ? null : Number(data));
				return span;
			},
			zoteroPersist: ["width", "hidden", "sortDirection"],
		});
		this.priorityColumnKey = key || null;
		if (!key) Zotero.debug("DPC Palette: registerColumn refused the Priority column");
	},

	// The items' right-click menu: Priority > 1-5 or Clear. MenuManager arrived with Zotero 8.
	registerPriorityMenu() {
		if (!Zotero.MenuManager || typeof Zotero.MenuManager.registerMenu !== "function") {
			Zotero.debug("DPC Palette: no MenuManager (Zotero 7), so no Priority menu; the column still shows");
			return;
		}
		const id = Zotero.MenuManager.registerMenu({
			menuID: "dpc-priority-menu",
			pluginID: this.id,
			target: "main/library/item",
			menus: [{
				menuType: "submenu",
				l10nID: "dpc-priority-menu",
				menus: [
					{ menuType: "menuitem", l10nID: "dpc-priority-1", onCommand: (event, context) => this.applyPriority(context, 1) },
					{ menuType: "menuitem", l10nID: "dpc-priority-2", onCommand: (event, context) => this.applyPriority(context, 2) },
					{ menuType: "menuitem", l10nID: "dpc-priority-3", onCommand: (event, context) => this.applyPriority(context, 3) },
					{ menuType: "menuitem", l10nID: "dpc-priority-4", onCommand: (event, context) => this.applyPriority(context, 4) },
					{ menuType: "menuitem", l10nID: "dpc-priority-5", onCommand: (event, context) => this.applyPriority(context, 5) },
					{ menuType: "separator" },
					{ menuType: "menuitem", l10nID: "dpc-priority-clear", onCommand: (event, context) => this.applyPriority(context, null) },
				],
			}],
		});
		this.priorityMenuID = id || null;
		if (!id) Zotero.debug("DPC Palette: registerMenu refused the Priority menu");
	},

	// Set (n 1-5) or clear (n null) the priority on each selected regular item, one at a
	// time; notes and attachments are skipped, and an item whose Extra would not change is not saved.
	async applyPriority(context, n) {
		const items = (context && context.items) || [];
		for (const item of items) {
			if (!item || typeof item.isRegularItem !== "function" || !item.isRegularItem()) continue;
			const before = item.getField("extra") || "";
			const after = n === null ? DPCLogic.clearPriority(before) : DPCLogic.setPriority(before, n);
			if (after === before) continue;
			try {
				item.setField("extra", after);
				await item.saveTx();
			} catch (e) {
				Zotero.logError(e);
			}
		}
	},

	unregister() {
		if (this.priorityMenuID) Zotero.MenuManager.unregisterMenu(this.priorityMenuID);
		this.priorityMenuID = null;
		if (this.priorityColumnKey && Zotero.ItemTreeManager.unregisterColumn(this.priorityColumnKey) === false) {
			Zotero.debug("DPC Palette: unregisterColumn did not find the Priority column");
		}
		this.priorityColumnKey = null;
		if (this.paneID) Zotero.ItemPaneManager.unregisterSection(this.paneID);
		this.paneID = null;
	},

	addToWindow(window) {
		const doc = window.document;
		// Zotero keeps a stylesheet by its address, so an update at the same address went on
		// showing the last version's rules (0.5.0). The version in the address makes it new.
		doc.getElementById("dpc-palette-stylesheet")?.remove();
		const link = doc.createElementNS(this.HTML_NS, "link");
		link.id = "dpc-palette-stylesheet";
		link.rel = "stylesheet";
		link.href = `${this.rootURI}style.css?v=${this.version}`;
		doc.documentElement.appendChild(link);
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
			line.append(label, this.button(doc, row, "highlight"), this.button(doc, row, "note"),
				this.button(doc, row, "image"));
			list.append(line);
		}
		body.replaceChildren(list);
		DPCPane.render(doc, body);
	},

	button(doc, row, type) {
		const button = doc.createElementNS(this.HTML_NS, "button");
		const key = `${type}|${row.hex}`;
		button.className = `dpc-palette-btn dpc-palette-${type}`;
		button.dataset.key = key;
		button.style.setProperty("--dpc-colour", row.hex);
		const what = { highlight: "Highlight", note: "Note", image: "Box a figure" }[type];
		button.title = `${what}: ${row.label} (${row.meaning})`;
		button.setAttribute("aria-label", `${what} in ${row.name}, ${row.label}`);
		button.setAttribute("aria-pressed", String(this.active === key));
		if (type === "note") button.append(this.glyph(doc, "M2 2h12v8l-4 4H2z M10 14v-4h4"));
		if (type === "image") button.append(this.glyph(doc, "M2 3h12v10H2z M2 11l4-4 3 3 2-2 3 3"));
		button.addEventListener("click", () => this.choose(doc, type, row.hex));
		return button;
	},

	glyph(doc, d) {
		const svg = doc.createElementNS(this.SVG_NS, "svg");
		svg.setAttribute("viewBox", "0 0 16 16");
		svg.setAttribute("width", "14");
		svg.setAttribute("height", "14");
		svg.setAttribute("fill", "none"); // small and unfilled even with no stylesheet
		svg.setAttribute("aria-hidden", "true");
		const path = doc.createElementNS(this.SVG_NS, "path");
		path.setAttribute("d", d);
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
