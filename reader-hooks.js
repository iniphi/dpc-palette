// DPC Palette: the parts that live in the reader itself.
//   1. A "DPC colour code" section in the text-selection popup: seven named buttons;
//      a click makes a highlight in that colour. Keys 1-7 do the same while that
//      popup is open.
//   2. A Zotero.Notifier observer: a new coded annotation, or a recoloured one, in a
//      colour that wakes the companion is POSTed to the desk watcher at once
//      (fire and forget; nothing listening is not an error).
//
// Public Zotero 7 APIs only: Zotero.Reader.registerEventListener, Zotero.Annotations
// .saveFromJSON, Zotero.Notifier.registerObserver, Zotero.HTTP.request, Zotero.Prefs.
// No top-level const or let (loadSubScript, plugin reloads).

DPCReader = {
	id: null,
	observerID: null,
	popupHandler: null,
	seen: new Map(), // annotation key -> last colour seen
	selections: new Map(), // reader iframe window -> { container, annotation, reader }
	keyed: new WeakSet(), // windows that already carry our keydown listener
	keyHandlers: [], // [window, handler] to remove on shutdown

	init({ id }) {
		this.id = id;
	},

	register() {
		this.popupHandler = (event) => this.renderPopup(event);
		Zotero.Reader.registerEventListener("renderTextSelectionPopup", this.popupHandler, this.id);
		this.toolbarHandler = (event) => this.renderToolbar(event);
		Zotero.Reader.registerEventListener("renderToolbar", this.toolbarHandler, this.id);
		// renderToolbar fires only when a reader's toolbar mounts, so a tab restored at
		// startup or open while the add-on updates would never get the button.
		this.addToOpenReaders();
		this.observerID = Zotero.Notifier.registerObserver(
			{ notify: (event, type, ids) => this.notify(event, type, ids) },
			["item"],
			"dpc-palette"
		);
	},

	unregister() {
		if (this.popupHandler) {
			Zotero.Reader.unregisterEventListener("renderTextSelectionPopup", this.popupHandler);
		}
		this.popupHandler = null;
		if (this.toolbarHandler) {
			Zotero.Reader.unregisterEventListener("renderToolbar", this.toolbarHandler);
		}
		this.toolbarHandler = null;
		this.removeFromOpenReaders();
		if (this.observerID) Zotero.Notifier.unregisterObserver(this.observerID);
		this.observerID = null;
		for (const [win, handler] of this.keyHandlers) {
			try {
				win.removeEventListener("keydown", handler, true);
			} catch (e) {
				// the reader window may already be gone
			}
		}
		this.keyHandlers = [];
		this.selections.clear();
	},

	// ---- the selection popup ------------------------------------------------

	renderPopup({ reader, doc, params, append }) {
		const win = reader._iframeWindow;
		const wrap = doc.createElement("div");
		wrap.className = "dpc-popup";
		wrap.setAttribute("style", "display:flex;flex-wrap:wrap;gap:4px;padding:4px 0;");
		for (const [i, row] of DPC_PALETTE.entries()) {
			const b = doc.createElement("button");
			b.textContent = `${i + 1} ${row.label}`;
			b.title = `${row.label}: ${row.meaning} (key ${i + 1})`;
			b.setAttribute(
				"style",
				`border:0;border-radius:3px;padding:2px 6px;font-size:11px;cursor:pointer;` +
					`background:${row.hex};color:#222;`
			);
			b.addEventListener("click", () => this.highlight(reader, params.annotation, row.hex));
			wrap.append(b);
		}
		this.selections.set(win, { container: wrap, annotation: params.annotation, reader });
		this.ensureKeys(win);
		append(wrap);
	},

	// Create the highlight the way the built-in popup does: its own selection
	// annotation, plus our type and colour, saved as an annotation item.
	async highlight(reader, selection, hex) {
		try {
			const attachment = Zotero.Items.get(reader.itemID);
			const json = DPCLogic.highlightFrom(selection, hex, Zotero.DataObjectUtilities.generateKey());
			await Zotero.Annotations.saveFromJSON(attachment, json, {});
		} catch (e) {
			Zotero.logError(e);
		}
	},

	ensureKeys(win) {
		if (this.keyed.has(win)) return;
		this.keyed.add(win);
		const handler = (ev) => {
			const sel = this.selections.get(win);
			// Only while our popup section is still in the DOM, i.e. a selection is active.
			if (!sel || !sel.container.isConnected || !DPCLogic.isPlainDigit(ev)) return;
			const row = DPCLogic.rowForKey(ev.key, DPC_PALETTE);
			if (!row) return;
			ev.preventDefault();
			ev.stopPropagation();
			this.highlight(sel.reader, sel.annotation, row.hex);
			this.selections.delete(win);
		};
		win.addEventListener("keydown", handler, true);
		this.keyHandlers.push([win, handler]);
	},

	// ---- the Finish button ---------------------------------------------------

	// One button in the reader's toolbar: the paper is finished. It POSTs the same local
	// endpoint the wake uses; the desk watcher exits with {"event": "finish"} and the
	// companion runs dpc.finish on the item (DPC v2 slice 8).
	renderToolbar({ reader, doc, append }) {
		const b = doc.createElement("button");
		b.className = "toolbar-button dpc-finish";
		b.textContent = "Finish paper";
		b.title = "Finish paper: tell the reading companion this paper is read";
		this.label("dpc-finish-paper").then((text) => {
			if (text) b.textContent = text;
		});
		b.addEventListener("click", () => this.finish(reader, b));
		append(b);
	},

	// Readers open before register(): their toolbar already rendered its custom sections,
	// so add ours the way Zotero would (a div.section in the toolbar's .custom-sections).
	// When React re-renders the toolbar it rebuilds the sections through renderToolbar,
	// so this never duplicates. Zotero.Reader._readers is not public API: any failure is
	// logged and the reopen-the-tab path still works.
	openReaderDocs() {
		const docs = [];
		for (const reader of Zotero.Reader._readers || []) {
			const win = reader && reader._iframeWindow;
			if (win && win.document) docs.push([reader, win.document]);
		}
		return docs;
	},

	addToOpenReaders() {
		try {
			for (const [reader, doc] of this.openReaderDocs()) {
				const host = doc.querySelector(".toolbar .end > .custom-sections");
				if (!host || doc.querySelector(".dpc-finish")) continue;
				const section = doc.createElement("div");
				section.className = "section";
				this.renderToolbar({ reader, doc, append: (...els) => section.append(...els) });
				host.append(section);
			}
		} catch (e) {
			Zotero.logError(e);
		}
	},

	removeFromOpenReaders() {
		try {
			for (const [, doc] of this.openReaderDocs()) {
				for (const button of doc.querySelectorAll(".dpc-finish")) {
					const section = button.parentNode;
					if (section && section.className === "section") section.remove();
					else button.remove();
				}
			}
		} catch (e) {
			Zotero.logError(e);
		}
	},

	async label(id) {
		try {
			return await Zotero.getMainWindow().document.l10n.formatValue(id);
		} catch (e) {
			return null;
		}
	},

	finish(reader, button) {
		try {
			const att = Zotero.Items.get(reader.itemID);
			const parent = att && att.parentItem ? att.parentItem : att;
			const payload = DPCLogic.finishPayload({
				itemKey: parent ? parent.key : null,
				title: parent ? parent.getField("title") : null,
				now: new Date(),
			});
			if (!payload) return;
			this.post(payload);
			if (button) button.setAttribute("aria-pressed", "true");
		} catch (e) {
			Zotero.logError(e);
		}
	},

	// ---- tell the desk watcher ---------------------------------------------

	notify(event, type, ids) {
		if (type !== "item" || (event !== "add" && event !== "modify")) return;
		for (const id of ids) {
			try {
				const item = Zotero.Items.get(id);
				if (!item || !item.isAnnotation()) continue;
				if (event === "add") DPCPane.fileNew(item).catch((e) => Zotero.logError(e));
				const payload = DPCLogic.eventFor({
					notifierEvent: event,
					annotationKey: item.key,
					attachmentKey: item.parentItem ? item.parentItem.key : null,
					colour: item.annotationColor,
					wakeHex: DPC_WAKE_HEX,
					seen: this.seen,
					now: new Date(),
				});
				if (payload) this.post(payload);
			} catch (e) {
				Zotero.logError(e);
			}
		}
	},

	port() {
		const p = Number(Zotero.Prefs.get(DPCLogic.PORT_PREF, true));
		return Number.isInteger(p) && p > 0 ? p : DPCLogic.DEFAULT_PORT;
	},

	// Fire and forget: short timeout, never awaited by the reader, every failure swallowed.
	post(payload) {
		try {
			Zotero.HTTP.request("POST", DPCLogic.eventURL(this.port()), {
				body: JSON.stringify(payload),
				headers: { "Content-Type": "application/json" },
				timeout: 1500,
				successCodes: false,
				logBodyLength: 0,
			}).catch(() => {});
		} catch (e) {
			// nothing listening is the normal case
		}
	},
};
