// DPC Palette: the pure logic, with no Zotero or DOM in it, so `node --test` can run it.
// Loaded in Zotero by loadSubScript (the var is the global); in node by require().
// Colour tables come in as arguments (DPC_PALETTE and DPC_WAKE_HEX, generated from
// dpc/colours.py by dpc/palette_build.py), never hand-copied here.

var DPCLogic = (function () {
	const DEFAULT_PORT = 23131;
	const PORT_PREF = "extensions.dpc-palette.port";

	function norm(hex) {
		return typeof hex === "string" ? hex.trim().toLowerCase() : "";
	}

	// Does this colour wake the companion? wakeHex is the generated list of hexes.
	function wakes(hex, wakeHex) {
		return wakeHex.map(norm).includes(norm(hex));
	}

	// Name of a colour from the palette rows (their canonical hex only), or null.
	function nameFor(hex, rows) {
		const row = rows.find((r) => norm(r.hex) === norm(hex));
		return row ? row.name : null;
	}

	// Key "1".."7" -> the palette row at that position, or null. Rows are in
	// PALETTE_ORDER, so key 1 is the first row.
	function rowForKey(key, rows) {
		if (typeof key !== "string" || !/^[1-9]$/.test(key)) return null;
		return rows[Number(key) - 1] || null;
	}

	// Decide what, if anything, the desk watcher should be told about one annotation
	// that Zotero's notifier reported as added or modified. `seen` is a Map of
	// annotation key -> last colour we saw; it is read and updated (the caller owns it).
	// Returns the event payload, or null.
	//   add                         -> "add"      if the colour wakes
	//   modify, colour changed      -> "recolour" if the new colour wakes
	//   modify, never seen before   -> "recolour" if the colour wakes (the watcher
	//                                  de-duplicates marks it already handled)
	//   modify, same colour         -> null (a comment edit, a move)
	function eventFor({ notifierEvent, annotationKey, attachmentKey, colour, wakeHex, seen, now }) {
		if (!annotationKey || !colour) return null;
		const c = norm(colour);
		const previous = seen.get(annotationKey);
		seen.set(annotationKey, c);
		if (!wakes(c, wakeHex)) return null;
		let kind;
		if (notifierEvent === "add") kind = "add";
		else if (notifierEvent === "modify" && previous !== c) kind = "recolour";
		else return null;
		return buildPayload({ annotationKey, attachmentKey, colour: c, event: kind, now });
	}

	function buildPayload({ annotationKey, attachmentKey, colour, event, now }) {
		return {
			annotation_key: annotationKey,
			attachment_key: attachmentKey || null,
			colour: norm(colour),
			event,
			at: (now instanceof Date ? now : new Date()).toISOString(),
		};
	}

	// The Finish button (DPC v2 slice 8): the desk watcher exits on it with
	// {"event": "finish", "item_key", "title"}, as it does on a wake. Null without an item key.
	function finishPayload({ itemKey, title, now }) {
		if (typeof itemKey !== "string" || !itemKey) return null;
		const out = { event: "finish", item_key: itemKey,
			at: (now instanceof Date ? now : new Date()).toISOString() };
		if (typeof title === "string" && title.trim()) out.title = title.trim();
		return out;
	}

	function eventURL(port) {
		const p = Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT;
		return `http://127.0.0.1:${p}/dpc/event`;
	}

	// The highlight the selection popup / keys 1-7 create: the reader's own selection
	// annotation (params.annotation) with our type and colour, as Zotero's built-in
	// popup does (onAddAnnotation({...params.annotation, type, color})).
	function highlightFrom(selection, hex, key) {
		return { ...selection, key, type: "highlight", color: norm(hex), comment: selection.comment || "", tags: selection.tags || [] };
	}

	// A keydown that should be read as "make highlight N": a bare digit, no modifier,
	// not typed into a text field.
	function isPlainDigit(ev) {
		if (!ev || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return false;
		const t = ev.target;
		const tag = t && t.tagName ? String(t.tagName).toLowerCase() : "";
		if (tag === "input" || tag === "textarea" || tag === "select") return false;
		if (t && t.isContentEditable) return false;
		return /^[1-9]$/.test(ev.key || "");
	}

	return { DEFAULT_PORT, PORT_PREF, norm, wakes, nameFor, rowForKey, eventFor, buildPayload,
		finishPayload, eventURL, highlightFrom, isPlainDigit };
})();

if (typeof module !== "undefined" && module.exports) module.exports = DPCLogic;
