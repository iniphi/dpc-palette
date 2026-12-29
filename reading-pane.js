// DPC Palette: what sits under the colours in the side pane (0.5.0).
//   1. "For": destinations, what a passage is for. With a mark selected, a chip files that
//      mark (tag "for:<name>"); with none selected, the chip stays lit and files each new
//      mark made in this reader until it is switched off.
//   2. The reading map: minutes left before the references, what is behind and what is to
//      come. The companion writes the map (dpc/reading_map.py) into the Zotero data
//      directory; this file only reads it.
//
// No top-level const or let (loadSubScript, plugin reloads).

DPCPane = {
	HTML_NS: "http://www.w3.org/1999/xhtml",
	DEST_PREF: "extensions.dpc-palette.destinations",
	WPM_PREF: "extensions.dpc-palette.wpm",
	TICK_MS: 1000,
	RELOAD_TICKS: 15,
	RECENT_MS: 30000,
	lit: null, // the destination filing each new mark, or null
	timers: new Map(), // pane body -> [window, interval id]

	el(doc, tag, className, text) {
		const e = doc.createElementNS(this.HTML_NS, tag);
		if (className) e.className = className;
		if (text !== undefined) e.textContent = text;
		return e;
	},

	destinations() {
		return DPCLogic.parseDestinations(Zotero.Prefs.get(this.DEST_PREF, true));
	},

	saveDestinations(list) {
		Zotero.Prefs.set(this.DEST_PREF, JSON.stringify(list), true);
	},

	wpm() {
		return DPCLogic.clampWpm(Zotero.Prefs.get(this.WPM_PREF, true));
	},

	// ---- rendering ----------------------------------------------------------

	render(doc, body) {
		this.stop(body);
		const dest = this.el(doc, "div", "dpc-dest");
		const map = this.el(doc, "div", "dpc-map");
		body.append(dest, map);
		this.renderDestinations(doc, dest);
		this.start(doc, body, map);
	},

	renderDestinations(doc, box) {
		box.replaceChildren(this.el(doc, "div", "dpc-pane-title", "For"));
		const chips = this.el(doc, "div", "dpc-chips");
		for (const name of this.destinations()) {
			const chip = this.el(doc, "button", "dpc-chip", name);
			chip.title = `File the selected mark for ${name}. With no mark selected, every new mark goes to ${name} until you click again. Right-click removes the button; filed marks keep their tag.`;
			chip.setAttribute("aria-pressed", String(this.lit === name));
			chip.addEventListener("click", () => this.press(doc, name).catch((e) => Zotero.logError(e)));
			chip.addEventListener("contextmenu", (ev) => {
				ev.preventDefault();
				this.saveDestinations(this.destinations().filter((d) => d !== name));
				if (this.lit === name) this.lit = null;
				this.refreshDestinations(doc);
			});
			chips.append(chip);
		}
		const input = this.el(doc, "input", "dpc-chip-new");
		input.type = "text";
		input.placeholder = "add";
		input.title = "A new destination: type a name and press Enter";
		input.setAttribute("aria-label", "Add a destination");
		input.addEventListener("keydown", (ev) => {
			ev.stopPropagation();
			if (ev.key !== "Enter") return;
			this.saveDestinations(DPCLogic.addDestination(this.destinations(), input.value));
			this.refreshDestinations(doc);
		});
		chips.append(input);
		box.append(chips, this.el(doc, "div", "dpc-dest-said"));
	},

	refreshDestinations(doc) {
		for (const box of doc.querySelectorAll(".dpc-dest")) this.renderDestinations(doc, box);
	},

	say(doc, text) {
		for (const line of doc.querySelectorAll(".dpc-dest-said")) line.textContent = text;
	},

	// ---- filing marks -------------------------------------------------------

	selectedMarks(reader) {
		const ids = Array.from(reader?._internalReader?._state?.selectedAnnotationIDs || []);
		const attachment = reader ? Zotero.Items.get(reader.itemID) : null;
		if (!attachment) return [];
		return ids.map((key) => Zotero.Items.getByLibraryAndKey(attachment.libraryID, key)).filter(Boolean);
	},

	async press(doc, name) {
		const marks = this.selectedMarks(DPCPalette.activeReader(doc.defaultView));
		if (!marks.length) {
			this.lit = this.lit === name ? null : name;
			this.refreshDestinations(doc);
			this.say(doc, this.lit ? `New marks go to ${name}.` : "");
			return;
		}
		const tag = DPCLogic.destinationTag(name);
		const filed = marks.every((m) => m.hasTag(tag));
		for (const mark of marks) {
			if (filed) mark.removeTag(tag);
			else mark.addTag(tag);
			await mark.saveTx();
		}
		this.say(doc, `${filed ? "Taken out of" : "Filed for"} ${name}.`);
	},

	// Called by the notifier for each added annotation. Only a mark he has just made in the
	// open reader is filed: not the companion's grey notes, not marks arriving by sync.
	async fileNew(item) {
		if (!this.lit || !item.parentItem) return;
		const win = Zotero.getMainWindow();
		const reader = win ? DPCPalette.activeReader(win) : null;
		const made = Zotero.Date.sqlToDate(item.dateAdded, true);
		if (!DPCLogic.shouldFile({ colour: item.annotationColor, sameReader: !!reader && reader.itemID === item.parentItem.id,
			ageMs: made ? Date.now() - made.getTime() : Infinity, recentMs: this.RECENT_MS })) return;
		item.addTag(DPCLogic.destinationTag(this.lit));
		await item.saveTx();
	},

	// ---- the reading map ----------------------------------------------------

	start(doc, body, box) {
		const win = doc.defaultView;
		const state = { key: null, map: null, page: null, ticks: 0, wpm: null };
		const tick = () => {
			if (!body.isConnected || !box.isConnected) {
				this.stop(body);
				return;
			}
			if (!box.getClientRects().length) return; // another tab's pane
			this.update(doc, box, state).catch((e) => Zotero.logError(e));
		};
		this.timers.set(body, [win, win.setInterval(tick, this.TICK_MS)]);
		tick();
	},

	stop(body) {
		const timer = this.timers.get(body);
		if (timer) timer[0].clearInterval(timer[1]);
		this.timers.delete(body);
	},

	stopAll() {
		for (const body of [...this.timers.keys()]) this.stop(body);
		this.lit = null;
	},

	async readMap(key) {
		const dir = Zotero.DataDirectory.dir;
		const sep = dir.includes("\\") ? "\\" : "/";
		try {
			return DPCLogic.parseMap(await Zotero.File.getContentsAsync([dir, "dpc-maps", `${key}.json`].join(sep)));
		} catch (e) {
			return null; // no map yet is the normal case
		}
	},

	async update(doc, box, state) {
		const reader = DPCPalette.activeReader(doc.defaultView);
		const attachment = reader ? Zotero.Items.get(reader.itemID) : null;
		if (!attachment) return;
		const page = reader._internalReader?._state?.primaryViewStats?.pageIndex;
		const wpm = this.wpm();
		state.ticks += 1;
		let fresh = false;
		if (state.key !== attachment.key || state.ticks % this.RELOAD_TICKS === 0) {
			const map = await this.readMap(attachment.key);
			fresh = state.key !== attachment.key || JSON.stringify(map) !== JSON.stringify(state.map);
			state.key = attachment.key;
			state.map = map;
		}
		if (!fresh && state.page === page && state.wpm === wpm && box.firstChild) return;
		state.page = page;
		state.wpm = wpm;
		this.renderMap(doc, box, reader, state.map, Number.isInteger(page) ? page : 0, wpm);
	},

	renderMap(doc, box, reader, map, page, wpm) {
		const title = this.el(doc, "div", "dpc-pane-title", "Where you are");
		if (!map) {
			box.replaceChildren(title, this.el(doc, "div", "dpc-map-none", "No map yet. The companion makes one when it reads the paper."));
			return;
		}
		const p = DPCLogic.progress(map, page, wpm);
		const head = this.el(doc, "div", "dpc-map-head", p.inEnd ? "Reading done" : `${DPCLogic.minutesText(p.minutesLeft)} left`);
		const sub = this.el(doc, "div", "dpc-map-sub",
			p.inEnd ? `You are in: ${map.end_title || "the end matter"}` : `${p.percent}% read${map.end_title ? `, up to ${map.end_title}` : ""}`);
		const bar = this.el(doc, "div", "dpc-map-bar");
		for (const s of p.segments) {
			const seg = this.el(doc, "span", "dpc-map-seg");
			seg.style.flexGrow = String(Math.max(s.words, 1));
			seg.title = s.title;
			const fill = this.el(doc, "span", "dpc-map-fill");
			fill.style.width = `${Math.round(s.done * 100)}%`;
			seg.append(fill);
			bar.append(seg);
		}
		box.replaceChildren(title, head, sub, bar);
		if (map.sections.length) {
			const list = this.el(doc, "div", "dpc-map-list");
			for (const s of p.sections) {
				const row = this.el(doc, "button", `dpc-map-row dpc-map-${s.state}`);
				row.title = `Go to page ${s.page + 1} of the PDF`;
				const line = this.el(doc, "span", "dpc-map-line");
				line.append(this.el(doc, "span", "dpc-map-name", s.title), this.el(doc, "span", "dpc-map-min", DPCLogic.minutesText(s.minutes)));
				row.append(line);
				if (s.gist) row.append(this.el(doc, "span", "dpc-map-gist", s.gist));
				row.addEventListener("click", () => reader.navigate({ pageIndex: s.page }));
				list.append(row);
			}
			box.append(list);
		}
		box.append(this.speed(doc, wpm));
	},

	speed(doc, wpm) {
		const line = this.el(doc, "div", "dpc-map-speed");
		const step = (by, label, name) => {
			const b = this.el(doc, "button", "dpc-map-step", label);
			b.setAttribute("aria-label", name);
			b.addEventListener("click", () => Zotero.Prefs.set(this.WPM_PREF, DPCLogic.clampWpm(wpm + by), true));
			return b;
		};
		line.append(step(-25, "\u2212", "Slower"), this.el(doc, "span", "", `${wpm} words a minute`), step(25, "+", "Faster"));
		return line;
	},
};
