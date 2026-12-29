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

	// Reading priority (0.4.0): one `priority: N` line (N 1-5) in an item's Extra field.
	// Lines split on "\n" only, so a "\r" stays at the end of its line. Case matters.
	const PRIORITY_LINE = /^priority:\s*([1-5])\s*$/;
	const PRIORITY_LABELS = ["1 Essential", "2 Important", "3 Good context", "4 Not necessary", "5 Background"];

	function extraText(extra) {
		return extra === null || extra === undefined ? "" : String(extra);
	}

	// The priority 1-5 from the first matching line, or null.
	function priorityOf(extra) {
		for (const line of extraText(extra).split("\n")) {
			const m = PRIORITY_LINE.exec(line);
			if (m) return Number(m[1]);
		}
		return null;
	}

	// Extra with its priority line set to n: the first matching line is replaced in place
	// (keeping a trailing "\r"), any later matching line removed, every other line untouched.
	function setPriority(extra, n) {
		if (!Number.isInteger(n) || n < 1 || n > 5) throw new RangeError(`priority must be an integer 1-5, not ${n}`);
		const text = extraText(extra);
		const line = `priority: ${n}`;
		const lines = text.split("\n");
		const first = lines.findIndex((l) => PRIORITY_LINE.test(l));
		if (first === -1) {
			if (text === "") return line;
			return text.endsWith("\n") ? `${text}${line}\n` : `${text}\n${line}`;
		}
		const out = [];
		lines.forEach((l, i) => {
			if (i === first) out.push(l.endsWith("\r") ? `${line}\r` : line);
			else if (!PRIORITY_LINE.test(l)) out.push(l);
		});
		return out.join("\n");
	}

	// Extra without any priority line. A removed line takes its own following "\n", or the
	// one before it when it is the last line, so clearPriority(setPriority(x, n)) === x.
	function clearPriority(extra) {
		return extraText(extra).split("\n").filter((l) => !PRIORITY_LINE.test(l)).join("\n");
	}

	function priorityLabel(n) {
		return Number.isInteger(n) && n >= 1 && n <= 5 ? PRIORITY_LABELS[n - 1] : "";
	}

	// The column's sort key: "1".."5" for a set priority, "9" for none, so an ascending
	// string sort puts 1 first and no priority last.
	function prioritySortKey(extra) {
		const p = priorityOf(extra);
		return p === null ? "9" : String(p);
	}

	// ---- destinations and the reading map (0.5.0) ----------------------------

	const DEST_PREFIX = "for:";
	const DEFAULT_WPM = 200;

	function cleanDestination(name) {
		return typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 40) : "";
	}

	function destinationTag(name) {
		return DEST_PREFIX + cleanDestination(name);
	}

	// The list plus one name; the same name in another case is not added twice.
	function addDestination(list, name) {
		const n = cleanDestination(name);
		if (!n || list.some((d) => d.toLowerCase() === n.toLowerCase())) return list;
		return [...list, n];
	}

	// The stored preference (JSON text) as a clean list; anything unreadable is an empty list.
	function parseDestinations(text) {
		try {
			const raw = JSON.parse(text || "[]");
			return Array.isArray(raw) ? raw.reduce(addDestination, []) : [];
		} catch (e) {
			return [];
		}
	}

	// File a new mark for the lit destination? Never the companion's grey, never a mark in
	// another reader, never one that is not newly made (it came in by sync).
	function shouldFile({ colour, sameReader, ageMs, recentMs }) {
		return norm(colour) !== "#aaaaaa" && sameReader === true && ageMs <= recentMs;
	}

	function clampWpm(n) {
		const v = Number(n);
		return Number.isFinite(v) && v > 0 ? Math.min(600, Math.max(75, Math.round(v))) : DEFAULT_WPM;
	}

	// A map file's text, or null when it is not one we can draw.
	function parseMap(text) {
		let m;
		try {
			m = JSON.parse(text);
		} catch (e) {
			return null;
		}
		const ok = m && m.version === 1 && Array.isArray(m.pages) && m.pages.length
			&& m.pages.every(Number.isFinite) && Number.isFinite(m.body_end) && m.body_end > 0 && Array.isArray(m.sections);
		return ok ? m : null;
	}

	// Where the reader is, in words: halfway down the page on screen. Sections run from their
	// own start to the next one's; words before the first section count as its lead-in.
	function progress(map, pageIndex, wpm) {
		const i = Math.min(Math.max(pageIndex, 0), map.pages.length - 1);
		const before = map.pages.slice(0, i).reduce((a, b) => a + b, 0);
		const pos = before + map.pages[i] / 2;
		const end = map.body_end;
		const here = Math.min(pos, end);
		const starts = map.sections.length ? map.sections : [{ title: "The paper", page: 0, gist: "", at: 0 }];
		const spans = starts.map((s, n) => {
			const from = n === 0 ? 0 : s.at;
			const to = n + 1 < starts.length ? starts[n + 1].at : end;
			const words = Math.max(to - from, 0);
			const done = words ? Math.min(Math.max((here - from) / words, 0), 1) : (here >= to ? 1 : 0);
			const state = pos >= end || here >= to ? "done" : (here >= from ? "now" : "next");
			return { title: s.title, page: s.page, gist: s.gist || "", words, done, state, minutes: words / wpm };
		});
		return { inEnd: pos >= end, percent: Math.round((here / end) * 100), minutesLeft: (end - here) / wpm,
			segments: spans, sections: map.sections.length ? spans : [] };
	}

	function minutesText(minutes) {
		if (minutes < 1) return "under 1 min";
		if (minutes < 60) return `${Math.round(minutes)} min`;
		return `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`;
	}

	return { DEFAULT_PORT, PORT_PREF, norm, wakes, nameFor, rowForKey, eventFor, buildPayload,
		finishPayload, eventURL, highlightFrom, isPlainDigit,
		priorityOf, setPriority, clearPriority, priorityLabel, prioritySortKey,
		destinationTag, addDestination, parseDestinations, shouldFile, clampWpm, parseMap, progress, minutesText };
})();

if (typeof module !== "undefined" && module.exports) module.exports = DPCLogic;
