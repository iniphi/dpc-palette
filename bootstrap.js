// DPC Palette: bootstrap, after zotero/make-it-red src-2.0 (the Zotero 7+ sample plugin).
var DPCPalette;
var DPCReader;
var DPCLogic;
var DPCPane;

function startup({ id, version, rootURI }) {
	Zotero.debug(`DPC Palette: starting ${version}`);
	Services.scriptloader.loadSubScript(rootURI + "palette-data.js");
	Services.scriptloader.loadSubScript(rootURI + "dpc-logic.js");
	Services.scriptloader.loadSubScript(rootURI + "palette.js");
	Services.scriptloader.loadSubScript(rootURI + "reader-hooks.js");
	Services.scriptloader.loadSubScript(rootURI + "reading-pane.js");
	DPCPalette.init({ id, version, rootURI });
	DPCPalette.addToAllWindows();
	DPCPalette.register();
	DPCReader.init({ id });
	DPCReader.register();
}

function onMainWindowLoad({ window }) {
	DPCPalette.addToWindow(window);
}

function onMainWindowUnload({ window }) {
	DPCPalette.removeFromWindow(window);
}

function shutdown() {
	Zotero.debug("DPC Palette: shutting down");
	DPCReader.unregister();
	DPCPane.stopAll();
	DPCPalette.unregister();
	DPCPalette.removeFromAllWindows();
	DPCReader = undefined;
	DPCPalette = undefined;
	DPCLogic = undefined;
	DPCPane = undefined;
}

function install() {}

function uninstall() {}
