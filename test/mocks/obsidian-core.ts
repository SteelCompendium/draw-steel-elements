// test/mocks/obsidian-core.ts — the jest-FREE core of the obsidian mock. Everything the
// runtime mock provides except the jest.fn-wrapped network functions, so it is importable
// outside jest (the F4 visual harness's browser shim re-exports it).
// test/mocks/obsidian.ts re-exports this and adds the jest wrappers — tests are unchanged.
import { parse, stringify } from 'yaml';
import { matchFenceMarker, stripBlockPrefix } from '../../src/framework/host/blockPrefix';

// ---------------------------------------------------------------- yaml
// Obsidian's REAL parseYaml/stringifyYaml are the `yaml` npm package (eemeli/yaml v2),
// NOT js-yaml — D1 Task 3 byte-fidelity finding, correcting F3 §4.2's assumption: the
// shipped app bundle (obsidian.asar's app.js: `parseYaml:()=>_B` / `stringifyYaml:()=>jB`)
// contains thin wrappers matching `yaml`'s exact `parse(src, null, {})` /
// `stringify(value, null, {})` implementations byte-for-byte, including its default-options
// object literal `{..., lineWidth:80, indentSeq:true, singleQuote:false, ...}` verbatim.
// Plan 05 T-2 (DECIDED 2026-07-02, superseding OD-8's "no new deps" for this test-only
// case): the mock now delegates to the real `yaml` package at its DEFAULTS — an empty
// options object, exactly like the bundle — instead of the old js-yaml stand-in with
// pinned options. No options are passed on purpose: pinning would mask a `yaml` default
// drifting away from what Obsidian ships; the free-text golden
// (test/unit/model/yaml-roundtrip.test.ts) locks the observable behavior instead.
// Why the swap matters: js-yaml matched `yaml` byte-for-byte on scalar-only DTOs
// (stamina-bar — its byte-compat suite is the regression guard for this change) but
// block-folds long free-text scalars (`>-`) where `yaml` emits plain multi-line flow
// scalars, so persisted free-text byte-compat (Negotiation motivations/pitfalls and
// i5..i0 sentences; later Counter labels, Initiative notes) was untestable before.
export function parseYaml(yaml: string): any {
	// Equivalent to the bundle's `parse(src, null, {})` — null reviver, default options.
	return parse(yaml);
}
export function stringifyYaml(obj: any): string {
	// Equivalent to the bundle's `stringify(value, null, {})` — null replacer, default
	// options (lineWidth: 80, indentSeq: true, singleQuote: false, ...).
	return stringify(obj);
}

// ---------------------------------------------------------------- files
export class TAbstractFile {
	path = '';
	name = '';
	parent: TFolder | null = null;
}

export class TFile extends TAbstractFile {
	basename = '';
	extension = '';
	stat = { ctime: 0, mtime: 0, size: 0 };

	constructor(path = '') {
		super();
		this.setPath(path);
	}

	setPath(path: string): void {
		this.path = path;
		this.name = path.split('/').pop() ?? path;
		const dot = this.name.lastIndexOf('.');
		this.basename = dot === -1 ? this.name : this.name.slice(0, dot);
		this.extension = dot === -1 ? '' : this.name.slice(dot + 1);
	}
}

export class TFolder extends TAbstractFile {
	children: TAbstractFile[] = [];

	constructor(path = '') {
		super();
		this.path = path;
		this.name = path.split('/').pop() ?? path;
	}
}

// ---------------------------------------------------------------- paths
// F2 Task 4: SccResolver joins the managed-root directory + a derived relative path
// via normalizePath (as real element/settings code does before any vault lookup). The
// mock previously had no normalizePath at all — nothing needed it before now. This
// mirrors the real implementation's observable behavior (unify separators, collapse
// duplicate slashes, drop a leading "./", trim leading/trailing slashes) without
// pulling in Obsidian's actual (Electron-only) implementation.
/**
 * SC-556: Obsidian's `resolveSubpath(cache, '#Heading' | '#^id')` over a metadata cache's `headings` / `blocks` (the first heading of that
 * name, case-insensitive; the block with that id). `start` is the heading line / the block's first line. The mock vault's `getFileCache`
 * does not build these; a test that wants them gives the cache (`jest.spyOn(app.metadataCache, 'getFileCache')`).
 */
export function resolveSubpath(
	cache: { headings?: Array<{ heading: string; position: any }>; blocks?: Record<string, { position: any }> } | null,
	subpath: string,
): any {
	if (!cache) return null;
	const path = subpath.replace(/^#/, '');
	if (path.startsWith('^')) {
		const block = cache.blocks?.[path.slice(1).toLowerCase()] ?? cache.blocks?.[path.slice(1)];
		return block ? { type: 'block', block, list: undefined, start: block.position.start, end: block.position.end } : null;
	}
	const name = path.split('#').pop() ?? '';
	const headings = cache.headings ?? [];
	const index = headings.findIndex((h) => h.heading.toLowerCase() === name.toLowerCase());
	if (index < 0) return null;
	const current = headings[index];
	return { type: 'heading', current, next: headings[index + 1] ?? null, start: current.position.start, end: headings[index + 1]?.position.start ?? null };
}

export function normalizePath(path: string): string {
	let p = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
	if (p.startsWith('./')) p = p.slice(2);
	p = p.replace(/^\/+/, '').replace(/\/+$/, '');
	return p === '' ? '/' : p;
}

// ---------------------------------------------------------------- vault fake
const macrotask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * F2 Task 11: a minimal in-memory `DataAdapter` — enough for `ManifestStore`
 * (exists/read/write/remove/rename over plugin-config-dir paths). Before this, the
 * real `onload()` path in DOM tests (`makeLoadedPlugin()`) had NO adapter at all, so
 * any settings-tab render that called `manifestStore.load()` (F2 Task 11's status
 * line is the first) hit `undefined.exists` and fell into ManifestStore's fail-safe
 * catch — harmless (resolves to `null`), but it logged a scary console.warn on every
 * `display()` call. A real backing store avoids the warning and lets DOM tests seed
 * a manifest via `vault.adapter.write(...)` if a future test needs to.
 */
export class FakeAdapter {
	private store = new Map<string, string>();
	async exists(path: string): Promise<boolean> {
		return this.store.has(path);
	}
	async read(path: string): Promise<string> {
		const value = this.store.get(path);
		if (value === undefined) throw new Error(`ENOENT: ${path}`);
		return value;
	}
	async write(path: string, data: string): Promise<void> {
		this.store.set(path, data);
	}
	async remove(path: string): Promise<void> {
		this.store.delete(path);
	}
	async rename(from: string, to: string): Promise<void> {
		const value = this.store.get(from);
		if (value === undefined) throw new Error(`ENOENT: ${from}`);
		this.store.set(to, value);
		this.store.delete(from);
	}
}

export class FakeVault {
	private contents = new Map<string, string>();
	private tfiles = new Map<string, TFile>();
	private folders = new Map<string, TFolder>();
	readonly modifyCalls: { path: string; content: string }[] = [];
	/** F2 Task 11: ManifestStore.manifestPath() joins this in. Real Obsidian's is
	 *  `.obsidian` by default. */
	configDir = '.obsidian';
	/** F2 Task 11: backs ManifestStore's load/save. */
	readonly adapter = new FakeAdapter();

	/** Test seeding helper (not part of the Obsidian API). */
	setFile(path: string, content: string): TFile {
		let file = this.tfiles.get(path);
		if (!file) {
			file = new TFile(path);
			this.tfiles.set(path, file);
		}
		this.contents.set(path, content);
		return file;
	}

	/** Test read helper (not part of the Obsidian API). */
	getContent(path: string): string | undefined {
		return this.contents.get(path);
	}

	/** SC-282 test seeding helper (not part of the Obsidian API, mirroring FakeAdapter's
	 *  own `rename` above): moves a tracked file's content to `newPath` and mutates the
	 *  SAME `TFile` object in place (`setPath`) rather than replacing it — matching real
	 *  Obsidian's identity-preserving rename, and letting a test's `getAbstractFileByPath
	 *  (newPath)` resolve correctly right after, the same way SidebarPanel.handleFileRenamed
	 *  re-resolves it in production. */
	rename(oldPath: string, newPath: string): TFile {
		const file = this.tfiles.get(oldPath);
		if (!file) throw new Error(`rename: no such file ${oldPath}`);
		const content = this.contents.get(oldPath) ?? '';
		this.tfiles.delete(oldPath);
		this.contents.delete(oldPath);
		file.setPath(newPath);
		this.tfiles.set(newPath, file);
		this.contents.set(newPath, content);
		return file;
	}

	getAbstractFileByPath(path: string): TAbstractFile | null {
		return this.tfiles.get(path) ?? this.folders.get(path) ?? null;
	}

	allFiles(): TFile[] {
		return [...this.tfiles.values()];
	}

	// D6 Task 4 — SccResolver.seedIndex() (and CompendiumIndex.query/resolveSlug,
	// which walk resolver.entries()) call the real Obsidian Vault.getMarkdownFiles();
	// this mock only tracked files via allFiles() until now, which no production code
	// happened to call. Purely additive (no existing caller relies on its absence).
	getMarkdownFiles(): TFile[] {
		return this.allFiles().filter((f) => f.path.endsWith('.md'));
	}

	// Snapshot-then-yield: content is captured at call time, then one macrotask
	// elapses before it is returned. This deterministically reproduces the
	// CB-3 read-modify-write race (a second write can land inside the window).
	async read(file: TFile): Promise<string> {
		const content = this.contents.get(file.path);
		await macrotask();
		if (content == null) throw new Error(`File not found: ${file.path}`);
		return content;
	}

	async cachedRead(file: TFile): Promise<string> {
		return this.read(file);
	}

	async modify(file: TFile, content: string): Promise<void> {
		if (!this.tfiles.has(file.path)) throw new Error(`File not found: ${file.path}`);
		this.contents.set(file.path, content);
		this.modifyCalls.push({ path: file.path, content });
	}

	// Atomic by construction: no yield between read and write (obsidianmd rule 19).
	async process(file: TFile, fn: (data: string) => string): Promise<string> {
		const current = this.contents.get(file.path);
		if (current == null) throw new Error(`File not found: ${file.path}`);
		const next = fn(current);
		this.contents.set(file.path, next);
		this.modifyCalls.push({ path: file.path, content: next });
		return next;
	}

	async create(path: string, content: string): Promise<TFile> {
		if (this.tfiles.has(path)) throw new Error(`File already exists: ${path}`);
		return this.setFile(path, content);
	}

	async createFolder(path: string): Promise<TFolder> {
		const folder = new TFolder(path);
		this.folders.set(path, folder);
		return folder;
	}

	async delete(file: TAbstractFile, _force = false): Promise<void> {
		this.tfiles.delete(file.path);
		this.contents.delete(file.path);
		this.folders.delete(file.path);
	}

	/** SC-653: every `vault.trash(file, system)` call (the folder trash of "Existing compendium folder found"); the file or folder and its files are removed
	 *  from the mock, as a move into `.trash` would take them out of their folder (the move itself is modeled by test/fakes/syncHarness.ts). */
	readonly trashCalls: { path: string; system: boolean }[] = [];
	async trash(file: TAbstractFile, system: boolean): Promise<void> {
		this.trashCalls.push({ path: file.path, system });
		for (const path of [...this.tfiles.keys()]) {
			if (path === file.path || path.startsWith(`${file.path}/`)) {
				this.tfiles.delete(path);
				this.contents.delete(path);
			}
		}
		this.folders.delete(file.path);
	}

	getResourcePath(file: TFile): string {
		return `app://vault/${file.path}`;
	}

	// F2 Task 7: SccResolver.registerWatchers is the first production code to call
	// `Component.registerEvent(vault.on(...))` through the REAL onload() path (dom
	// tests construct the plugin against this mock, not test/fakes/fakeObsidian.ts's
	// FakeVault, which already stubs `.on()`). Component.registerEvent(_ref: any)
	// ignores the returned EventRef, so a bare stub is enough — no event actually
	// fires from this mock; SccResolver's incremental index maintenance is exercised
	// against fakeObsidian.ts's FakeVault instead (test/unit/refs/sccResolver.test.ts).
	on(_name: string, _callback: (...args: any[]) => any): any {
		return { unsubscribe: () => {} };
	}
}

export class FakeMetadataCache {
	constructor(private vault: FakeVault) {}

	// See FakeVault.on above — same rationale.
	on(_name: string, _callback: (...args: any[]) => any): any {
		return { unsubscribe: () => {} };
	}

	// Resolves "Thorn Dragon" → any vault file whose basename matches
	// (step 5 of the reference file fallback, framework/seams/refs.ts).
	getFirstLinkpathDest(linkpath: string, _sourcePath: string): TFile | null {
		const wanted = linkpath.replace(/\.md$/, '');
		for (const file of this.vault.allFiles()) {
			if (file.basename === wanted) return file;
		}
		return null;
	}

	// T-6: parses the file's YAML frontmatter block on demand (real Obsidian caches
	// this; re-parsing per call is fine at test scale). Used by
	// extractFirstDsBlock's miss-error path (names frontmatter `type`).
	getFileCache(file: TFile): { frontmatter?: Record<string, any> } | null {
		const content = this.vault.getContent(file.path);
		if (content == null) return null;
		const match = /^---\n([\s\S]*?)\n---/.exec(content);
		if (!match) return null;
		try {
			return { frontmatter: parseYaml(match[1]) };
		} catch {
			return null;
		}
	}
}

// D8 Task 1: `FakeWorkspace` widens the old plain-object `App.workspace` (previously just
// `getActiveViewOfType`, kept identical below) with the sidebar view APIs. `_viewFactories`/
// `_leaves`/`_activeLeaf`/`_track`/`_untrack` are internal bookkeeping (not part of the real
// Obsidian API) — `WorkspaceLeaf` reaches into them, and `Plugin.registerView` populates
// `_viewFactories`.
export class FakeWorkspace {
	_viewFactories = new Map<string, (leaf: WorkspaceLeaf) => ItemView>();
	_leaves: WorkspaceLeaf[] = [];
	_activeLeaf: WorkspaceLeaf | null = null;

	// SC-135 phase 1: src/refs/sccLinkClickHandler.ts's registerSccLinkClickHandling reaches
	// `workspace.containerEl` (main-window attach point) through the REAL onload() path.
	// NULL in the `unit` jest project (node env, no `document`) — same defensive pattern as
	// Notice.noticeEl above; no unit-project test drives onload() far enough to dereference
	// this, since that requires the jsdom-only WorkspaceLeaf/ItemView machinery anyway.
	containerEl: HTMLElement = (typeof document === 'undefined' ? null : document.createElement('div')) as HTMLElement;

	// SC-135 phase 1: reached only lazily, inside a click's openVault() — never at onload —
	// but stubbed here so any test that DOES simulate a click through the full mock has a
	// working (if inert) target. Real semantics are exercised by
	// test/dom/sccLinkClickHandler.test.ts's own lightweight fakes, not this mock.
	getActiveFile(): TFile | null {
		return null;
	}
	readonly openLinkTextCalls: Array<{ linktext: string; sourcePath: string; newLeaf?: unknown }> = [];
	async openLinkText(linktext: string, sourcePath: string, newLeaf?: unknown): Promise<void> {
		this.openLinkTextCalls.push({ linktext, sourcePath, newLeaf });
	}

	/** GH #78: `getLeaf(newLeaf).openFile(file)` (the initiative tracker's statblock link) — recorded, not opened: the leaf the real
	 *  workspace would pick (`newLeaf`: false = this tab, 'tab' / 'split' / 'window') and the file's path. */
	readonly openFileCalls: Array<{ path: string; newLeaf?: unknown }> = [];
	getLeaf(newLeaf?: unknown): { openFile(file: TFile, state?: unknown): Promise<void> } {
		return {
			openFile: async (file: TFile, _state?: unknown) => {
				this.openFileCalls.push({ path: file.path, newLeaf });
			},
		};
	}

	// SC-135 phase 1: registerSccLinkClickHandling's "already-open popout" sweep at
	// registration time. Every _leaves entry the mock tracks lives in the one jsdom
	// `document` (WorkspaceLeaf/ItemView both require it) — the mock does not model real
	// popout windows, so this is a plain sweep, not a popout enumeration.
	iterateAllLeaves(callback: (leaf: WorkspaceLeaf) => unknown): void {
		for (const leaf of this._leaves) callback(leaf);
	}

	// See FakeVault.on above (T-6/F2 Task 7) — same rationale: no event actually fires from
	// this mock; registerEvent(vault.on(...)) style calls just need a non-throwing stub so
	// production onload() code can register through the REAL path. SC-135 phase 1's
	// `workspace.on('window-open', ...)` is exercised for real against
	// test/dom/sccLinkClickHandler.test.ts's own lightweight fake workspace, not this one.
	on(_name: string, _callback: (...args: any[]) => any): any {
		return { unsubscribe: () => {} };
	}

	getActiveViewOfType(_type: any): any {
		return null;
	}

	/** SC-545: real `Workspace.onLayoutReady` runs the callback at once when the layout is ready (a plugin enabled while the app runs), else at `layout-ready`. */
	layoutReady = true;
	private readonly layoutReadyCallbacks: Array<() => void> = [];
	onLayoutReady(callback: () => void): void {
		if (this.layoutReady) callback();
		else this.layoutReadyCallbacks.push(callback);
	}
	/** Test hook: the app finished laying out. */
	__fireLayoutReady(): void {
		this.layoutReady = true;
		for (const cb of this.layoutReadyCallbacks.splice(0)) cb();
	}

	/** D8 Task 1: test hook to force null (simulating no right sidebar available). */
	__rightLeafUnavailable = false;

	getRightLeaf(_split: boolean): WorkspaceLeaf | null {
		if (this.__rightLeafUnavailable) return null;
		const leaf = new WorkspaceLeaf(this);
		this._track(leaf);
		return leaf;
	}

	getLeavesOfType(type: string): WorkspaceLeaf[] {
		return this._leaves.filter((leaf) => leaf.getViewState().type === type);
	}

	revealLeaf(leaf: WorkspaceLeaf): Promise<void> {
		this._activeLeaf = leaf;
		return Promise.resolve();
	}

	detachLeavesOfType(type: string): void {
		for (const leaf of this.getLeavesOfType(type)) {
			leaf.detach();
		}
	}

	/** SC-184 — public Obsidian API (`Workspace.requestSaveLayout`, obsidian.d.ts) that
	 *  DseSidebarView now calls on addPanel/removePanel so every pin (not just the first)
	 *  survives a restart. Real semantics are debounced I/O this mock never performs;
	 *  tracked as a call count so tests can assert it fired without a real layout round
	 *  trip. */
	requestSaveLayoutCalls = 0;
	requestSaveLayout(): void {
		this.requestSaveLayoutCalls++;
	}

	/** Internal: idempotent add — also re-tracks a leaf whose view was re-opened after detach. */
	_track(leaf: WorkspaceLeaf): void {
		if (!this._leaves.includes(leaf)) this._leaves.push(leaf);
	}
	/** Internal: drop a detached leaf from the tracked list. */
	_untrack(leaf: WorkspaceLeaf): void {
		const index = this._leaves.indexOf(leaf);
		if (index >= 0) this._leaves.splice(index, 1);
	}
}

/** SC-595: the real `app.keymap`'s scope stack (obsidian.d.ts `Keymap.pushScope` / `popScope`): the top scope gets the keys.
 *  `Modal.open` pushes the modal's scope and `Modal.close` pops it, so a test can model a hover popover pushing its own scope
 *  later (`app.keymap.pushScope(popoverScope)`) and assert which scope is on top. */
export class FakeKeymap {
	scopes: Scope[] = [];
	pushScope(scope: Scope): void {
		this.scopes.push(scope);
	}
	popScope(scope: Scope): void {
		const i = this.scopes.lastIndexOf(scope);
		if (i >= 0) this.scopes.splice(i, 1);
	}
	get top(): Scope | undefined {
		return this.scopes[this.scopes.length - 1];
	}
}

export class App {
	vault = new FakeVault();
	metadataCache = new FakeMetadataCache(this.vault);
	workspace = new FakeWorkspace();
	keymap = new FakeKeymap();
}

// ---------------------------------------------------------------- components
export class Component {
	_loaded = false;
	_children: Component[] = [];
	private _registeredCallbacks: (() => any)[] = [];

	// SC-337: identical to Obsidian 1.14.2 app.js (Component.prototype.load / unload).
	load(): void {
		if (this._loaded) return;
		this._loaded = true;
		this.onload();
		for (const child of this._children.slice()) child.load();
	}
	unload(): void {
		if (!this._loaded) return;
		this._loaded = false;
		while (this._children.length > 0) this._children.pop()!.unload();
		while (this._registeredCallbacks.length > 0) this._registeredCallbacks.pop()!();
		this.onunload();
	}
	onload(): void {}
	onunload(): void {}
	addChild<T extends Component>(child: T): T {
		this._children.push(child);
		if (this._loaded) child.load();
		return child;
	}
	removeChild<T extends Component>(child: T): T {
		const index = this._children.indexOf(child);
		if (index >= 0) {
			this._children.splice(index, 1);
			child.unload();
		}
		return child;
	}
	register(cb: () => any): void {
		this._registeredCallbacks.push(cb);
	}
	registerEvent(_ref: any): void {}
	registerDomEvent(el: any, type: string, callback: any, options?: any): void {
		el.addEventListener(type, callback, options);
		// Real Component.registerDomEvent semantics: detached on unload (via register()).
		this.register(() => el.removeEventListener(type, callback, options));
	}
	registerInterval(id: number): number {
		return id;
	}
}

export class MarkdownRenderChild extends Component {
	containerEl: HTMLElement;
	constructor(containerEl: HTMLElement) {
		super();
		this.containerEl = containerEl;
	}
}

export class Events {}

// ---------------------------------------------------------------- editor surface (D9 Task 3)
// Minimal jest-free Editor/EditorSuggest mocks — Plan 15 Task 3. The real obsidian-mock has
// no editor surface yet (F3/F4 predate D9's authoring work); this is the smallest shape the
// insert command + /ds suggester need, matching the pattern of the rest of this file (records
// what it's asked to do, never simulates real CodeMirror behavior).
export interface EditorPosition {
	line: number;
	ch: number;
}
export interface EditorSuggestTriggerInfo {
	start: EditorPosition;
	end: EditorPosition;
	query: string;
}
export interface EditorSuggestContext {
	editor: Editor;
	file: TFile | null;
	start: EditorPosition;
	end: EditorPosition;
	query: string;
}

/** Minimal line-buffer editor for authoring tests: records every write it is asked to make. */
export class Editor {
	private lines: string[];
	cursor: EditorPosition = { line: 0, ch: 0 };
	readonly writes: Array<{ text: string; from: EditorPosition; to: EditorPosition }> = [];
	/** Every setCursor() call, in order — lets tests assert placement was actually invoked
	 * (not just that final `.cursor` happens to match by coincidence). */
	readonly setCursorCalls: EditorPosition[] = [];
	constructor(text = '') {
		this.lines = text.split('\n');
	}
	getLine(n: number): string {
		return this.lines[n] ?? '';
	}
	lineCount(): number {
		return this.lines.length;
	}
	getCursor(_side?: 'from' | 'to' | 'head' | 'anchor'): EditorPosition {
		return this.cursor;
	}
	/** SC-687: the real Editor's `listSelections()`; the mock holds one cursor, so one empty range. */
	listSelections(): Array<{ anchor: EditorPosition; head: EditorPosition }> {
		return [{ anchor: this.cursor, head: this.cursor }];
	}
	setCursor(pos: EditorPosition): void {
		this.setCursorCalls.push(pos);
		this.cursor = pos;
	}
	getValue(): string {
		return this.lines.join('\n');
	}
	replaceSelection(text: string): void {
		this.writes.push({ text, from: this.cursor, to: this.cursor });
	}
	replaceRange(text: string, from: EditorPosition, to: EditorPosition): void {
		this.writes.push({ text, from, to });
	}
}

export abstract class EditorSuggest<T> {
	app: App;
	context: EditorSuggestContext | null = null;
	constructor(app: App) {
		this.app = app;
	}
	abstract onTrigger(cursor: EditorPosition, editor: Editor, file: TFile | null): EditorSuggestTriggerInfo | null;
	abstract getSuggestions(context: EditorSuggestContext): T[] | Promise<T[]>;
	abstract renderSuggestion(value: T, el: HTMLElement): void;
	abstract selectSuggestion(value: T, evt: unknown): void;
	/** Obsidian's popup close; the mock has no popup, so this only exists to be called (and spied on). */
	close(): void {}
}

export class Plugin extends Component {
	app: App;
	manifest: any;
	readonly registeredProcessors = new Map<
		string,
		(source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => any
	>();
	/** Vault-wide reading-mode post-processors (registerMarkdownPostProcessor), in
	 *  registration order — e.g. F2 §4.3(b)'s sccPostProcessor. */
	readonly registeredPostProcessors: Array<(el: HTMLElement, ctx: MarkdownPostProcessorContext) => any> = [];

	constructor(app?: App, manifest?: any) {
		super();
		this.app = app ?? new App();
		this.manifest = manifest ?? { id: 'draw-steel-elements', version: 'test' };
	}
	registerMarkdownCodeBlockProcessor(
		language: string,
		handler: (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => any,
	): void {
		this.registeredProcessors.set(language, handler);
	}
	registerMarkdownPostProcessor(
		handler: (el: HTMLElement, ctx: MarkdownPostProcessorContext) => any,
	): (el: HTMLElement, ctx: MarkdownPostProcessorContext) => any {
		this.registeredPostProcessors.push(handler);
		return handler;
	}
	/** Registered settings tabs, in registration order (tests read this to assert the
	 *  registration-time definition build). */
	settingTabs: any[] = [];

	/** SC-131: obsidian builds a tab's search index the moment it is registered, by
	 *  calling `update()` — which is what makes registration ORDER matter. Anything the
	 *  definitions depend on must already exist, or those rows are silently absent from
	 *  both the tab and the settings search until something calls update() again. */
	addSettingTab(tab: any): void {
		this.settingTabs.push(tab);
		tab?.update?.();
	}
	/** D8 Task 2: registerDseSidebar's ribbon icon — minimal jsdom-backed stub (real
	 *  Obsidian adds the element to the left ribbon bar and wires the click callback;
	 *  the mock just returns a detached element with the callback attached, matching the
	 *  rest of this file's "record what it's asked to do" style). */
	addRibbonIcon(_icon: string, title: string, callback: (evt: MouseEvent) => any): HTMLElement {
		const el: HTMLElement = typeof document !== 'undefined' ? document.createElement('div') : ({} as HTMLElement);
		if (typeof document !== 'undefined') {
			el.setAttribute('aria-label', title);
			el.addEventListener('click', callback as EventListener);
		}
		return el;
	}
	/** SC-406: the mock vault's data.json carries `experimental: true` — the 7.0.0 release gate
	 *  (src/framework/experimental.ts) defaults OFF, and a test of the REAL `onload()` expects
	 *  the full plugin (sidebar, deferred elements, authoring/print prefs). A test of the OFF
	 *  state overrides this: `plugin.loadData = async () => ({})`. */
	async loadData(): Promise<any> {
		return { experimental: true };
	}
	async saveData(_data: any): Promise<void> {}
	readonly commands: any[] = [];
	readonly editorSuggests: any[] = [];
	addCommand(command: any): any {
		this.commands.push(command);
		return command;
	}
	registerEditorSuggest(suggest: any): void {
		this.editorSuggests.push(suggest);
	}
	registerEditorExtension(_ext: any): void {}
	// D8 Task 1: real Obsidian registers the factory on the workspace and auto-detaches
	// registered views when the plugin unloads — the mock records the factory on
	// `app.workspace._viewFactories` and reuses `Component.register` for the auto-detach
	// (so `plugin.unload()` in a test closes any leaves left open by that plugin's views).
	registerView(type: string, factory: (leaf: WorkspaceLeaf) => ItemView): void {
		this.app.workspace._viewFactories.set(type, factory);
		this.register(() => void this.app.workspace.detachLeavesOfType(type));
	}
}

// ---------------------------------------------------------------- UI classes
/**
 * SC-431 -- Obsidian's keymap Scope, modelled on the real `handleKey` (app.js 1.14.4): handlers
 * run in REGISTRATION order; the first whose modifiers/key match and that returns non-undefined
 * ends the walk (a keyed handler ends it even on `undefined`); an unmatched event goes to the
 * parent. Returning `false` means "handled" -- the caller (the Keymap) then preventDefault +
 * stopPropagation. Only what tests drive: no tabFocusContainerEl, no windows.
 */
export interface MockKeymapHandler {
	modifiers: string | null;
	key: string | null;
	func: (evt: KeyboardEvent, ctx: { modifiers: string; key: string | null; vkey: string | null }) => any;
}
export class Scope {
	keys: MockKeymapHandler[] = [];
	constructor(private parent?: Scope) {}
	register(modifiers: string[] | null, key: string | null, func: MockKeymapHandler['func']): MockKeymapHandler {
		const handler = { modifiers: modifiers ? modifiers.join(',') : null, key, func };
		this.keys.push(handler);
		return handler;
	}
	unregister(handler: MockKeymapHandler): void {
		this.keys = this.keys.filter((k) => k !== handler);
	}
	handleKey(evt: KeyboardEvent, ctx: { modifiers: string; key: string | null; vkey: string | null }): any {
		for (const h of this.keys) {
			const matches =
				(h.modifiers === null || h.modifiers === ctx.modifiers) &&
				(!h.key || (!!ctx.key && h.key.toLowerCase() === ctx.key.toLowerCase()));
			if (!matches) continue;
			const result = h.func(evt, ctx);
			if (result !== undefined) return result;
			if (h.key !== null || h.modifiers !== null) return result;
		}
		return this.parent?.handleKey(evt, ctx);
	}
}

export class Modal {
	app: App;
	/** Real Obsidian registers its Escape handler here in the constructor, as `this.onEscapeKey`. */
	scope: Scope = new Scope();
	containerEl: HTMLElement;
	titleEl: HTMLElement;
	contentEl: HTMLElement;

	constructor(app: App) {
		this.app = app;
		if (typeof document === 'undefined') {
			throw new Error('Modal requires the jsdom test environment (put the test under test/dom/)');
		}
		this.containerEl = document.createElement('div');
		this.containerEl.className = 'modal-container';
		this.titleEl = (this.containerEl as any).createEl('div', { cls: 'modal-title' });
		this.contentEl = (this.containerEl as any).createEl('div', { cls: 'modal-content' });
		this.scope.register([], 'Escape', this.onEscapeKey.bind(this));
	}
	/** Not in obsidian.d.ts; the real default: ignore a handled event, else swallow it and close. */
	onEscapeKey(evt: KeyboardEvent): void {
		if (evt.defaultPrevented) return;
		evt.preventDefault();
		this.close();
	}
	open(): void {
		// Real Modal.open pushes the modal's scope on the app's keymap (SC-595); a bare fake `app` has none.
		(this.app as { keymap?: FakeKeymap } | undefined)?.keymap?.pushScope(this.scope);
		document.body.appendChild(this.containerEl);
		this.onOpen();
	}
	close(): void {
		(this.app as { keymap?: FakeKeymap } | undefined)?.keymap?.popScope(this.scope);
		this.containerEl.remove();
		this.onClose();
	}
	onOpen(): void {}
	onClose(): void {}
	setTitle(title: string): this {
		this.titleEl.textContent = title;
		return this;
	}
}

/** D6 Task 10 (spec §4.2) -- `CompendiumSearchModal` is the first `SuggestModal` user in
 *  this repo; no prior mock existed. Minimal, mirroring `Modal`'s own mock style: real
 *  jsdom `containerEl`/`contentEl` (inherited from `Modal`) plus an `inputEl`/
 *  `resultContainerEl` pair a subclass's `renderSuggestion` can write into, `setPlaceholder`,
 *  a no-op `setInstructions` (the real hint-row footer -- irrelevant to test assertions),
 *  and `getSuggestions`/`renderSuggestion`/`onChooseSuggestion` left abstract exactly like
 *  real Obsidian. `open`/`close` are inherited as-is from `Modal` (already track "is this
 *  in the DOM" via containerEl attach/detach -- no separate no-op tracking needed). Real
 *  Obsidian's `selectSuggestion` calls `onChooseSuggestion` then closes the modal; the mock
 *  does the same so a test can drive selection through either the abstract method directly
 *  or `selectSuggestion` (matching a real click/Enter). */
export abstract class SuggestModal<T> extends Modal {
	limit = 100;
	emptyStateText = 'No results found.';
	/** SC-422: real Obsidian's SuggestModal draws its dialog box (`.modal.prompt`) inside the container and
	 *  puts the input and the result list in it; code that stamps or styles the dialog box (e.g. the text-size
	 *  stamp in CompendiumSearchModal) must take the same branch here as in production. */
	modalEl: HTMLElement;
	inputEl: HTMLInputElement;
	resultContainerEl: HTMLElement;

	constructor(app: App) {
		super(app);
		this.modalEl = document.createElement('div');
		this.modalEl.className = 'modal prompt';
		this.containerEl.appendChild(this.modalEl);
		this.inputEl = document.createElement('input');
		this.inputEl.type = 'text';
		this.resultContainerEl = document.createElement('div');
		this.modalEl.appendChild(this.inputEl);
		this.modalEl.appendChild(this.resultContainerEl);
	}

	setPlaceholder(placeholder: string): void {
		this.inputEl.placeholder = placeholder;
	}

	setInstructions(_instructions: Array<{ command: string; purpose: string }>): void {}

	onNoSuggestion(): void {}

	abstract getSuggestions(query: string): T[] | Promise<T[]>;
	abstract renderSuggestion(value: T, el: HTMLElement): void;
	abstract onChooseSuggestion(item: T, evt: MouseEvent | KeyboardEvent): void;

	selectSuggestion(value: T, evt: MouseEvent | KeyboardEvent): void {
		this.onChooseSuggestion(value, evt);
		this.close();
	}

	selectActiveSuggestion(_evt: MouseEvent | KeyboardEvent): void {}
}

export class Notice {
	static readonly notices: string[] = [];
	/** SC-132: the most recently constructed Notice, so a test can reach the ACTION node
	 *  inside a rich (DocumentFragment) notice — the undo toast is the plugin's first
	 *  notice that carries a control rather than only text. */
	static last: Notice | null = null;
	/** The real Notice's own element. Here: a detached div holding whatever was passed,
	 *  which is enough for `noticeEl.querySelector(...)` + `.click()`.
	 *
	 *  NULL in the `unit` jest project, which runs in the NODE environment and has no
	 *  `document` — several node-side services post notices (CompendiumSyncService), and
	 *  a mock that needs a DOM to be constructed would break them. */
	readonly noticeEl: HTMLElement | null =
		typeof document === 'undefined' ? null : document.createElement('div');
	private hidden = false;
	constructor(message: string | DocumentFragment, _duration?: number) {
		if (typeof message === 'string') {
			Notice.notices.push(message);
			if (this.noticeEl) this.noticeEl.textContent = message;
		} else {
			this.noticeEl?.appendChild(message);
			Notice.notices.push(this.noticeEl?.textContent ?? '');
		}
		Notice.last = this;
	}
	setMessage(_message: string): this {
		return this;
	}
	get isHidden(): boolean {
		return this.hidden;
	}
	hide(): void {
		this.hidden = true;
		this.noticeEl?.remove();
	}
}

// SC-135 phase 1: the click-resolution seam (src/refs/sccLinkClickHandler.ts) calls the
// REAL obsidian `Keymap.isModEvent` (imported from 'obsidian', resolving to this mock under
// jest via moduleNameMapper) — a faithful-enough reimplementation of the documented
// semantics (real obsidian.d.ts): Cmd/Ctrl+Alt+Shift -> 'window', Cmd/Ctrl+Alt -> 'split',
// Cmd/Ctrl (or a middle-click MouseEvent, button 1) -> 'tab', otherwise false.
export type PaneType = 'tab' | 'split' | 'window';

export class Keymap {
	static isModEvent(evt?: MouseEvent | KeyboardEvent | null): PaneType | boolean {
		if (!evt) return false;
		const mod = evt.ctrlKey || evt.metaKey;
		if (mod && evt.altKey && evt.shiftKey) return 'window';
		if (mod && evt.altKey) return 'split';
		if (mod) return 'tab';
		if ('button' in evt && (evt as MouseEvent).button === 1) return 'tab';
		return false;
	}
}

// SC-135 phase 1b: src/refs/sccLinkCm6.ts imports this (real obsidian.d.ts:
// `export const editorLivePreviewField: StateField<boolean>`) purely as a CM6 state-field
// KEY to pass to `view.state.field(...)` — never constructed or read by this mock's own
// code (no test drives a real EditorView through it). An inert placeholder is enough so
// the import resolves; the field's actual read behavior is real-Obsidian-verified only
// (see the SC-135 phase 1 report), matching this module's treatment of `Keymap` above.
export const editorLivePreviewField = {} as unknown;

/** SC-537: `editorInfoField` (obsidian.d.ts) is likewise only a CM6 state-field KEY (`state.field(editorInfoField, false)?.file`). */
export const editorInfoField = {} as unknown;

export class MenuItem {
	/** SC-439: the real MenuItem's runtime `dom` (the `.menu-item` node; absent from the typings). */
	dom = typeof document === 'undefined' ? undefined : document.createElement('div');
	title = '';
	icon = '';
	onClickCallback: ((evt?: any) => any) | null = null;
	setTitle(title: string): this {
		this.title = title;
		return this;
	}
	setIcon(icon: string): this {
		this.icon = icon;
		return this;
	}
	onClick(callback: (evt?: any) => any): this {
		this.onClickCallback = callback;
		return this;
	}
}

export class Menu {
	static lastMenu: Menu | null = null;
	readonly items: MenuItem[] = [];
	constructor() {
		Menu.lastMenu = this;
	}
	addItem(callback: (item: MenuItem) => any): this {
		const item = new MenuItem();
		callback(item);
		this.items.push(item);
		return this;
	}
	addSeparator(): this {
		return this;
	}
	showAtMouseEvent(_evt: any): this {
		return this;
	}
	showAtPosition(_pos: any): this {
		return this;
	}
	/** GH #249: closed by `hide()`; like the real Menu, `onHide` holds ONE callback and `hide()` calls it once. */
	hidden = false;
	private hideCallback: (() => any) | null = null;
	onHide(callback: () => any): void {
		this.hideCallback = callback;
	}
	hide(): this {
		this.hidden = true;
		const callback = this.hideCallback;
		this.hideCallback = null;
		callback?.();
		return this;
	}
}

// Recording Setting fakes (Plan 13 Task 4): the settings tab is driven by REAL
// jsdom tests, so the fakes record names/options/values and expose trigger() to
// simulate user input. Only src/views/SettingsTab.ts constructs Setting.
class FakeSettingComponent {
	disabled = false;
	protected changeCb: ((value: any) => any) | null = null;
	/** SC-440: the node a component renders, when it has been given a row to render into (the real DOM shape of
	 *  obsidian 1.14.4's components, so the jsdom census can look at what a user would see). */
	protected disableEl: HTMLElement | null = null;
	onChange(cb: (value: any) => any): this {
		this.changeCb = cb;
		return this;
	}
	setDisabled(disabled: boolean): this {
		this.disabled = disabled;
		if (this.disableEl) {
			this.disableEl.classList.toggle('is-disabled', disabled);
			if ('disabled' in this.disableEl) (this.disableEl as HTMLInputElement).disabled = disabled;
		}
		return this;
	}
	setTooltip(_tooltip: string): this {
		return this;
	}
}
export class FakeToggle extends FakeSettingComponent {
	value = false;
	/** Real ToggleComponent: `label.checkbox-container > input[type=checkbox]` (focusable label, the input is taken out of the tab order). */
	toggleEl: HTMLElement | null = null;
	constructor(parent?: HTMLElement | null) {
		super();
		if (parent) {
			const label = document.createElement('label');
			label.className = 'checkbox-container';
			label.setAttribute('tabindex', '0');
			const input = document.createElement('input');
			input.type = 'checkbox';
			input.setAttribute('tabindex', '-1');
			label.appendChild(input);
			parent.appendChild(label);
			this.toggleEl = label;
			this.disableEl = label;
		}
	}
	setValue(value: boolean): this {
		this.value = value;
		this.toggleEl?.classList.toggle('is-enabled', value);
		return this;
	}
	/** Test helper: simulate a user flip (setValue + fire onChange). */
	trigger(value: boolean): void {
		this.setValue(value);
		this.changeCb?.(value);
	}
}
export class FakeDropdown extends FakeSettingComponent {
	value = '';
	readonly options: { value: string; label: string }[] = [];
	/** Real DropdownComponent exposes its <select>; SC-488's form relabels its "Default (…)"
	 *  option in place through it, so the fake carries a real jsdom node whose <option>s
	 *  mirror addOption (tests read the live option text from here). */
	selectEl: HTMLSelectElement = (
		typeof document !== 'undefined' ? document.createElement('select') : null
	) as HTMLSelectElement;
	constructor(parent?: HTMLElement | null) {
		super();
		if (this.selectEl) {
			this.selectEl.className = 'dropdown';
			this.disableEl = this.selectEl;
			parent?.appendChild(this.selectEl);
		}
	}
	addOption(value: string, label: string): this {
		this.options.push({ value, label });
		if (this.selectEl) {
			const opt = document.createElement('option');
			opt.value = value;
			opt.textContent = label;
			this.selectEl.appendChild(opt);
		}
		return this;
	}
	addOptions(options: Record<string, string>): this {
		for (const [value, label] of Object.entries(options)) this.addOption(value, label);
		return this;
	}
	setValue(value: string): this {
		this.value = value;
		if (this.selectEl) this.selectEl.value = value;
		return this;
	}
	trigger(value: string): void {
		this.value = value;
		if (this.selectEl) this.selectEl.value = value;
		this.changeCb?.(value);
	}
}
export class FakeText extends FakeSettingComponent {
	value = '';
	placeholder = '';
	/** Real TextComponent exposes its <input> — SC-112 Task 8's font renderer toggles
	 *  a visibility class on it (Custom… reveal), so the fake carries a real jsdom node. */
	inputEl: HTMLInputElement = (
		typeof document !== 'undefined' ? document.createElement('input') : null
	) as HTMLInputElement;
	constructor(parent?: HTMLElement | null) {
		super();
		if (this.inputEl) {
			this.inputEl.type = 'text';
			this.disableEl = this.inputEl;
			parent?.appendChild(this.inputEl);
		}
	}
	setPlaceholder(placeholder: string): this {
		this.placeholder = placeholder;
		this.inputEl?.setAttribute('placeholder', placeholder);
		return this;
	}
	setValue(value: string): this {
		this.value = value;
		if (this.inputEl) this.inputEl.value = value;
		return this;
	}
	trigger(value: string): void {
		this.value = value;
		if (this.inputEl) this.inputEl.value = value;
		this.changeCb?.(value);
	}
}
export class FakeSlider extends FakeSettingComponent {
	value = 0;
	limits: { min: number; max: number; step: number } | null = null;
	dynamicTooltip = false;
	/** Real SliderComponent: `input.slider[type=range]`. */
	sliderEl: HTMLInputElement | null = null;
	constructor(parent?: HTMLElement | null) {
		super();
		if (parent) {
			const input = document.createElement('input');
			input.type = 'range';
			input.className = 'slider';
			parent.appendChild(input);
			this.sliderEl = input;
			this.disableEl = input;
		}
	}
	setLimits(min: number, max: number, step: number): this {
		this.limits = { min, max, step };
		if (this.sliderEl) {
			this.sliderEl.min = String(min);
			this.sliderEl.max = String(max);
			this.sliderEl.step = String(step);
		}
		return this;
	}
	setValue(value: number): this {
		this.value = value;
		if (this.sliderEl) this.sliderEl.value = String(value);
		return this;
	}
	setDynamicTooltip(): this {
		this.dynamicTooltip = true;
		return this;
	}
	trigger(value: number): void {
		this.value = value;
		this.changeCb?.(value);
	}
}
export class FakeButton {
	text = '';
	icon = '';
	cta = false;
	/** SC-440: real ButtonComponent.buttonEl (a `<button>`) / ExtraButtonComponent.extraSettingsEl (a focusable
	 *  `div.clickable-icon.extra-setting-button`), present when the button was given a row to render into. */
	buttonEl: HTMLElement | null = null;
	extraSettingsEl: HTMLElement | null = null;
	constructor(parent?: HTMLElement | null, kind: 'button' | 'extra' = 'button') {
		if (!parent) return;
		if (kind === 'button') {
			this.buttonEl = document.createElement('button');
			parent.appendChild(this.buttonEl);
		} else {
			this.extraSettingsEl = document.createElement('div');
			this.extraSettingsEl.className = 'clickable-icon extra-setting-button';
			this.extraSettingsEl.setAttribute('tabindex', '0');
			parent.appendChild(this.extraSettingsEl);
		}
	}
	/** SC-243: mirrors real ButtonComponent.setDisabled/disabled — the settings tab's
	 *  compendium busy-state row (mountCompendiumBusyButtons) drives this. */
	disabled = false;
	private clickCb: (() => any) | null = null;
	setButtonText(text: string): this {
		this.text = text;
		if (this.buttonEl) this.buttonEl.textContent = text;
		return this;
	}
	setIcon(icon: string): this {
		this.icon = icon;
		return this;
	}
	setCta(): this {
		this.cta = true;
		this.buttonEl?.classList.add('mod-cta');
		return this;
	}
	setDisabled(disabled: boolean): this {
		this.disabled = disabled;
		if (this.buttonEl) (this.buttonEl as HTMLButtonElement).disabled = disabled;
		return this;
	}
	setTooltip(tooltip: string): this {
		this.extraSettingsEl?.setAttribute('aria-label', tooltip);
		return this;
	}
	onClick(cb: () => any): this {
		this.clickCb = cb;
		// A real element's click reaches the same callback (a disabled <button> never dispatches one).
		const el = this.buttonEl ?? this.extraSettingsEl;
		el?.addEventListener('click', () => this.click());
		return this;
	}
	/** SC-243: a real disabled `<button>` element never dispatches a click at all — the
	 *  browser suppresses it. Mirrored here so a test can drive `.click()` the same way a
	 *  user's mouse would and see the disabled button do nothing, not just assert the
	 *  flag was set. */
	click(): void {
		if (this.disabled) return;
		this.clickCb?.();
	}
}
export class Setting {
	/** All Settings constructed since the last reset — tests read rows from here
	 *  (reset with Setting.created.length = 0 in beforeEach). */
	static created: Setting[] = [];
	settingEl: HTMLElement | null;
	/** Real Setting exposes the right-hand control container — SC-112 Task 8's slider
	 *  renderer createSpans its percent readout into it. */
	controlEl: HTMLElement | null;
	/** Real Setting exposes the left-hand name/description container. SC-131's chrome
	 *  rows (the compendium safety sentence, the sync status line) render into it. */
	infoEl: HTMLElement | null;
	name = '';
	desc = '';
	heading = false;
	readonly toggles: FakeToggle[] = [];
	readonly dropdowns: FakeDropdown[] = [];
	readonly texts: FakeText[] = [];
	readonly buttons: FakeButton[] = [];
	readonly extraButtons: FakeButton[] = [];
	readonly sliders: FakeSlider[] = [];
	constructor(containerEl: any) {
		this.settingEl =
			typeof document !== 'undefined' && containerEl?.createDiv
				? containerEl.createDiv({ cls: 'setting-item' })
				: null;
		this.infoEl = this.settingEl
			? (this.settingEl as any).createDiv({ cls: 'setting-item-info' })
			: null;
		this.controlEl = this.settingEl
			? (this.settingEl as any).createDiv({ cls: 'setting-item-control' })
			: null;
		Setting.created.push(this);
	}
	setName(name: string): this {
		this.name = name;
		this.settingEl?.setAttribute('data-setting-name', name);
		return this;
	}
	setDesc(desc: string): this {
		this.desc = desc;
		return this;
	}
	setHeading(): this {
		this.heading = true;
		return this;
	}
	addText(cb?: (text: FakeText) => any): this {
		const c = new FakeText(this.controlEl);
		this.texts.push(c);
		cb?.(c);
		return this;
	}
	addToggle(cb?: (toggle: FakeToggle) => any): this {
		const c = new FakeToggle(this.controlEl);
		this.toggles.push(c);
		cb?.(c);
		return this;
	}
	addButton(cb?: (button: FakeButton) => any): this {
		const c = new FakeButton(this.controlEl, 'button');
		this.buttons.push(c);
		cb?.(c);
		return this;
	}
	addExtraButton(cb?: (button: FakeButton) => any): this {
		const c = new FakeButton(this.controlEl, 'extra');
		this.extraButtons.push(c);
		cb?.(c);
		return this;
	}
	addDropdown(cb?: (dropdown: FakeDropdown) => any): this {
		const c = new FakeDropdown(this.controlEl);
		this.dropdowns.push(c);
		cb?.(c);
		return this;
	}
	addSlider(cb?: (slider: FakeSlider) => any): this {
		const c = new FakeSlider(this.controlEl);
		this.sliders.push(c);
		cb?.(c);
		return this;
	}
}

/**
 * SC-131: a faithful stand-in for obsidian 1.13's declarative settings host.
 *
 * The shape here is taken from the SHIPPED 1.13.4 bundle, not the .d.ts, because the two
 * disagree on the one thing that matters:
 *
 *   update()    { this.settingItems = this.getSettingDefinitions(); …refresh… }
 *   renderTab() { this.settingItems.length > 0 ? renderFromCache(this) : this.display() }
 *
 * `getSettingDefinitions()` is called ONLY from `update()` — at tab registration and
 * whenever the plugin asks. Re-rendering (opening the settings window again, navigating
 * between pages) replays the CACHED `settingItems`. The .d.ts comment "Called on every
 * display()" is simply false for 1.13.4.
 *
 * That distinction is load-bearing: a settings tab that tears resources down inside
 * getSettingDefinitions() looks fine on first render and silently breaks on every one
 * after. An earlier mock re-derived the definitions on each render and therefore asserted
 * the OPPOSITE of the real contract, which is exactly how that bug shipped green. Tests
 * must go through update() + renderTab().
 */
export class PluginSettingTab {
	app: App;
	plugin: any;
	containerEl: any = typeof document !== 'undefined' ? document.createElement('div') : null;
	/** The cache. Populated by update(), replayed by renderTab(). */
	settingItems: any[] = [];
	/** SC-160: every control this render bound, paired with the definition it came from —
	 *  what `refreshDomState()` re-evaluates `disabled` against. Obsidian keeps the same
	 *  association internally; without it a `disabled` PREDICATE would be read once at
	 *  bind time and never again, which is precisely the bug a dependent row can have. */
	private boundControls: { control: any; component: { setDisabled(v: boolean): unknown } }[] = [];
	/** Cleanups returned by rendered `render` callbacks, invoked on teardown. */
	private renderedCleanups: (() => void)[] = [];
	/** Whether the tab is currently on screen — update() repaints only if it is. */
	private rendered = false;
	/** SC-440: definition -> the row element rendered for it, as obsidian's `getElementForDefinition` answers. Rebuilt on every
	 *  render (a page navigation replaces the rows, so the old ones must not answer). */
	private renderedDefs = new Map<object, HTMLElement>();

	constructor(app: App, plugin: any) {
		this.app = app;
		this.plugin = plugin;
	}

	/** Default is an empty tree; DseSettingTab overrides it. */
	getSettingDefinitions(): any[] {
		return [];
	}

	/** Base behaviour: control keys name fields on `plugin.settings`. DseSettingTab
	 *  overrides this for PreferenceStore-backed keys and calls super for the rest. */
	getControlValue(key: string): unknown {
		return this.plugin?.settings?.[key];
	}

	setControlValue(key: string, value: unknown): void | Promise<void> {
		if (this.plugin?.settings) this.plugin.settings[key] = value;
		return this.plugin?.saveSettings?.();
	}

	/** Re-reads the definitions into the cache and repaints the current page — the
	 *  ONLY caller of getSettingDefinitions(), matching 1.13.4's
	 *  `settingItems = getSettingDefinitions(); … refreshCurrentPage(this)`. When the
	 *  settings window is closed there is nothing on screen to repaint, so the cache
	 *  refresh happens alone. */
	update(): void {
		this.settingItems = this.getSettingDefinitions();
		if (this.rendered) this.renderTab();
	}

	/** Renders the CACHED definitions. Deliberately does NOT call
	 *  getSettingDefinitions() — that is the whole point of this mock. */
	renderTab(): void {
		this.closeTab();
		const container = this.containerEl as HTMLElement;
		if (container) container.innerHTML = '';
		this.rendered = true;
		this.boundControls = [];
		this.renderedDefs = new Map();
		this.renderDefs(container, this.settingItems);
		this.evaluateVisibility();
	}

	/**
	 * SC-440 — ONE page the way obsidian shows it: `path` names the page ([] = the index, ['Statblock display'] = that page,
	 * ['Typography', 'Advanced'] = its nested page). Page definitions render as navigable link rows (clicking one shows that
	 * page), groups as `.setting-group` wrappers, everything else as in renderTab. renderTab() flattens every page so the
	 * row-level suites stay direct; the census needs the real one-page-at-a-time shape, link rows included.
	 */
	renderPage(path: string[] = []): void {
		this.closeTab();
		const container = this.containerEl as HTMLElement;
		if (container) container.innerHTML = '';
		this.rendered = true;
		this.boundControls = [];
		this.renderedDefs = new Map();
		let items: any[] = this.settingItems;
		// A page's rows sit in a group, and its nested Advanced page is one of that group's items: look through groups.
		const findPage = (list: any[], name: string): any => {
			for (const d of list) {
				if (d?.type === 'page' && d.name === name) return d;
				if (d?.type === 'group' || d?.type === 'list') {
					const hit = findPage(d.items ?? [], name);
					if (hit) return hit;
				}
			}
			return undefined;
		};
		for (const name of path) {
			const page = findPage(items, name);
			if (!page) throw new Error(`no page "${name}" at ${JSON.stringify(path)}`);
			items = page.items ?? [];
		}
		this.renderPageItems(container, items, path);
		this.evaluateVisibility();
	}

	private renderPageItems(container: HTMLElement, items: any[], path: string[]): void {
		for (const def of items) {
			if (!def) continue;
			if (def.type === 'group' || def.type === 'list') {
				const group = (container as any).createDiv({ cls: `setting-group ${def.cls ?? ''}`.trim() });
				this.renderPageItems(group.createDiv({ cls: 'setting-items' }), def.items ?? [], path);
			} else if (def.type === 'page') {
				const row = new Setting(container);
				row.setName(def.name);
				row.settingEl?.classList.add('mod-navigable');
				row.settingEl?.addEventListener('click', () => this.renderPage([...path, def.name]));
				this.renderedDefs.set(def, row.settingEl as HTMLElement);
			} else {
				this.renderDef(container, def);
			}
		}
	}

	/** Obsidian's own accessor (1.14.4; not in the typings): the element rendered for a definition on the page on screen. */
	getElementForDefinition(def: object): HTMLElement | undefined {
		return this.renderedDefs.get(def);
	}

	/** Evaluate every rendered definition's `visible` predicate right after a render, as obsidian does (the row is on screen by
	 *  then); a predicate answering false hides the row. */
	private evaluateVisibility(): void {
		for (const [def, el] of this.renderedDefs) {
			const visible = (def as any).visible;
			const show = typeof visible === 'function' ? visible() !== false : visible !== false;
			el.style.display = show ? '' : 'none';
		}
	}

	/**
	 * SC-160 — obsidian 1.13's cheap re-evaluation pass: "Re-evaluate every `visible` and
	 * `disabled` predicate against the current state and apply the result to the rendered
	 * DOM… toggles CSS state in place, no re-render." Modelled here as "re-run each bound
	 * control's `disabled` predicate", which is the half the plugin uses (a dependent row
	 * greys out when its parent toggles off). Deliberately does NOT touch `settingItems`
	 * or re-render — a mock that quietly rebuilt would hide the difference between this
	 * and `update()`, and the difference is the whole reason to call this one.
	 */
	refreshDomState(): void {
		for (const { control, component } of this.boundControls) {
			const disabled = typeof control.disabled === 'function' ? control.disabled() : control.disabled;
			component.setDisabled(disabled === true);
		}
		this.evaluateVisibility();
	}

	/** Obsidian tears rendered rows down on page navigation and on settings close.
	 *  Order matters and matches 1.13.4's `closeActiveTab`: run every rendered row's
	 *  stored cleanup FIRST (`j2(n.renderedItems)`), then call the tab's `hide()`. */
	closeTab(): void {
		this.rendered = false;
		const cleanups = this.renderedCleanups;
		this.renderedCleanups = [];
		for (const cleanup of cleanups) cleanup();
		this.hide();
	}

	private renderDefs(container: HTMLElement, items: any[]): void {
		for (const def of items ?? []) {
			if (!def) continue;
			if (def.type === 'group' || def.type === 'page') {
				this.renderDefs(container, def.items ?? []);
				continue;
			}
			this.renderDef(container, def);
		}
	}

	private renderDef(container: HTMLElement, def: any): void {
		const setting = new Setting(container);
		if (def.name) setting.setName(def.name);
		if (typeof def.desc === 'string') setting.setDesc(def.desc);
		if (setting.settingEl) this.renderedDefs.set(def, setting.settingEl);
		if (def.control) this.bindControl(setting, def.control);
		else if (def.render) this.storeCleanup(def.render(setting));
		else if (def.action) {
			// Obsidian's action row is the clickable row itself (`.setting-item.mod-action`, no inner control). The recording
			// FakeButton stays so the existing row-level suites can still click it by name; it is not a node of the row.
			setting.settingEl?.classList.add('mod-action');
			setting.settingEl?.addEventListener('click', () => def.action(setting.settingEl, 0));
			const recorded = new FakeButton();
			recorded.setButtonText(def.name).onClick(() => def.action(setting.settingEl, 0));
			setting.buttons.push(recorded);
		}
	}

	/**
	 * Mirrors obsidian's `v && (e.cleanup = v)` … `t()`: any TRUTHY return is kept and
	 * later invoked. Obsidian swallows the resulting TypeError into console.error; this
	 * throws instead, deliberately — a chainable builder accidentally returned from a
	 * render callback (`(s) => s.addButton(...)` returns the Setting) is a real defect,
	 * and a test harness should make it a failure rather than console noise.
	 */
	private storeCleanup(value: unknown): void {
		if (!value) return;
		if (typeof value !== 'function') {
			throw new TypeError(
				`render callback returned a non-function (${(value as object)?.constructor?.name ?? typeof value}); ` +
					'obsidian stores it as the row cleanup and calls it on teardown. Use a block body.',
			);
		}
		this.renderedCleanups.push(value as () => void);
	}

	private bindControl(setting: Setting, control: any): void {
		const read = (): any => this.getControlValue(control.key);
		const write = (value: unknown): void => void this.setControlValue(control.key, value);
		// SC-160: obsidian evaluates `disabled` (boolean or predicate) on every render and
		// applies it to the control it renders. Registered here so refreshDomState() can
		// re-apply it without a re-render.
		const track = (component: { setDisabled(v: boolean): unknown }): void => {
			this.boundControls.push({ control, component });
			const disabled = typeof control.disabled === 'function' ? control.disabled() : control.disabled;
			component.setDisabled(disabled === true);
		};
		switch (control.type) {
			case 'toggle':
				setting.addToggle((t) => track(t.setValue(read() === true).onChange(write)));
				break;
			case 'dropdown':
				setting.addDropdown((d) => {
					for (const [value, label] of Object.entries(control.options ?? {})) {
						d.addOption(value, label as string);
					}
					track(d.setValue(String(read() ?? '')).onChange(write));
				});
				break;
			case 'text':
			case 'file':
			case 'folder':
				setting.addText((t) => {
					if (control.placeholder) t.setPlaceholder(control.placeholder);
					track(t.setValue(String(read() ?? '')).onChange(write));
				});
				if (control.type === 'file') {
					// obsidian 1.14.4 renders a `file` control as a combobox button (+ a clear X while a path is set), not a text input.
					const field = setting.texts[setting.texts.length - 1].inputEl;
					const box = document.createElement('div');
					box.className = 'combobox-button mod-file mod-clearable';
					box.setAttribute('tabindex', '0');
					const clear = document.createElement('div');
					clear.className = 'combobox-clear-button';
					box.appendChild(clear);
					field.replaceWith(box);
				}
				break;
			case 'slider':
				setting.addSlider((sl) =>
					track(
						sl
							.setLimits(control.min, control.max, control.step)
							.setValue(Number(read() ?? control.min))
							.setDynamicTooltip()
							.onChange(write),
					),
				);
				break;
			default:
				throw new Error(`unhandled control type "${control.type}"`);
		}
	}

	display(): void {}
	hide(): void {}
}

/** D8 Task 1: minimal sidebar leaf — constructs the registered view via the plugin's
 *  factory (`Plugin.registerView`) and drives its `onOpen`/`onClose` lifecycle, matching
 *  real Obsidian's `WorkspaceLeaf.setViewState`/`detach` observable behavior closely enough
 *  for sidebar tests (never simulates real Electron pane layout). */
export class WorkspaceLeaf {
	view: ItemView | null = null;
	containerEl: HTMLElement;
	private state: { type: string; active?: boolean } = { type: 'empty' };

	constructor(private workspace: FakeWorkspace) {
		if (typeof document === 'undefined') {
			throw new Error('WorkspaceLeaf requires the jsdom test environment (put the test under test/dom/)');
		}
		this.containerEl = document.createElement('div');
	}

	async setViewState(state: { type: string; active?: boolean }): Promise<void> {
		if (this.view) {
			await (this.view as any).onClose();
			this.view.unload();
		}
		this.state = state;
		const factory = this.workspace._viewFactories.get(state.type);
		this.view = factory ? factory(this) : null;
		if (this.view) {
			this.view.load();
			await (this.view as any).onOpen();
			this.workspace._track(this);
		}
	}

	getViewState(): { type: string; active?: boolean } {
		return this.state;
	}

	// SC-135 phase 1: registerSccLinkClickHandling's already-open-popout sweep calls
	// `leaf.getContainer().doc`. The mock never models a real popout WorkspaceWindow (every
	// leaf lives in the one jsdom `document`), so this always returns that leaf's own
	// document — correct for "main window", which is all this mock can represent.
	getContainer(): { doc?: Document } {
		return { doc: this.containerEl.ownerDocument ?? undefined };
	}

	detach(): void {
		if (this.view) {
			// Fire onClose asynchronously but don't block on it (matching real Obsidian).
			(this.view as any).onClose().catch(() => {});
			this.view.unload();
		}
		this.workspace._untrack(this);
		this.view = null;
	}
}

/** D8 Task 1: was a bare `getViewType`-only stub — sidebar work (Task 2) needs the real
 *  `Component`-derived lifecycle (`load`/`unload`, `addChild` cascading) plus a real jsdom
 *  `containerEl` with the `.view-content` child real Obsidian always provides. */
export class ItemView extends Component {
	containerEl: HTMLElement;
	contentEl: HTMLElement;

	constructor(public leaf: WorkspaceLeaf) {
		super();
		if (typeof document === 'undefined') {
			throw new Error('ItemView requires the jsdom test environment (put the test under test/dom/)');
		}
		this.containerEl = document.createElement('div');
		this.contentEl = (this.containerEl as any).createDiv({ cls: 'view-content' });
	}

	getViewType(): string {
		return 'fake-item-view';
	}
	getDisplayText(): string {
		return '';
	}
	getIcon(): string {
		return 'document';
	}
	protected async onOpen(): Promise<void> {}
	protected async onClose(): Promise<void> {}
}

export class MarkdownRenderer {
	static readonly calls: { markdown: string; sourcePath: string }[] = [];
	// Appends the raw markdown as a text node — tests assert on text content,
	// never on rendered markdown HTML (F3 §4.2).
	static async render(
		_app: any,
		markdown: string,
		el: HTMLElement,
		sourcePath: string,
		_component: Component,
	): Promise<void> {
		MarkdownRenderer.calls.push({ markdown, sourcePath });
		el.appendChild(el.ownerDocument.createTextNode(markdown));
	}
}

export function setIcon(el: HTMLElement, iconId: string): void {
	el.setAttribute('data-icon', iconId);
}
// FOLLOWUPS #27-fix-round finding 1: real Obsidian's setTooltip stamps `aria-label`
// (verified production behavior — `el.setAttribute("aria-label", text)`), NOT a
// `data-tooltip` attribute. The mock previously diverged (wrote `data-tooltip`), which
// hid a real accessible-name-clobbering bug (StaminaEditModal's Spend Recovery button
// kept a stale "No Recoveries remaining" aria-label after re-enabling, because the code
// cleared `data-tooltip` — an attribute production never set — instead of re-asserting
// the button's own label). Mirroring the real side effect here means any future
// call site that lets a tooltip clobber a control's accessible name fails its tests too.
export function setTooltip(el: HTMLElement, tooltip: string, _options?: any): void {
	el.setAttribute('aria-label', tooltip);
}

// ---------------------------------------------------------------- Platform (SC-169)
/**
 * Obsidian's `Platform` capability object. The element chrome reads `Platform.isMobile`
 * to decide between the desktop hover-reveal panel and the mobile always-visible one
 * (src/framework/chrome/platform.ts). Fixed to DESKTOP here — tests and the visual
 * harness force the mobile branch through `setChromeMobileOverride()`, the deliberate
 * seam, rather than by mutating this object.
 */
export const Platform = {
	isMobile: false,
	isDesktop: true,
	isMobileApp: false,
	isDesktopApp: true,
};

// ---------------------------------------------------------------- ctx fake
export interface MarkdownSectionInformation {
	text: string;
	lineStart: number;
	lineEnd: number;
}

export interface MarkdownPostProcessorContext {
	docId: string;
	sourcePath: string;
	frontmatter: any | undefined;
	addChild(child: MarkdownRenderChild): void;
	getSectionInfo(el: HTMLElement): MarkdownSectionInformation | null;
}

export interface FakeContext extends MarkdownPostProcessorContext {
	el: HTMLElement;
	addedChildren: MarkdownRenderChild[];
}

/**
 * Fake MarkdownPostProcessorContext bound to a note in the vault fake.
 * getSectionInfo RE-SCANS the file's CURRENT content on every call for the
 * blockIndex-th ds-* fenced block (``` or ~~~, optionally inside a quote/callout, with any info
 * string after the type - the product's fence grammar, SC-456) — modeling Obsidian re-rendering
 * after each write. Returns { text: <whole file>, lineStart, lineEnd } with the
 * fence lines inclusive, matching what the former CodeBlocks.updateMarkdownCodeBlock (deleted in SC-454) spliced.
 */
export function makeFakeContext(app: App, sourcePath: string, blockIndex = 0): FakeContext {
	const el: HTMLElement =
		typeof document !== 'undefined' ? document.createElement('div') : ({} as HTMLElement);
	const addedChildren: MarkdownRenderChild[] = [];
	return {
		docId: `fake-doc-${sourcePath}`,
		sourcePath,
		frontmatter: undefined,
		el,
		addedChildren,
		addChild(child: MarkdownRenderChild): void {
			addedChildren.push(child);
		},
		getSectionInfo(_el: HTMLElement): MarkdownSectionInformation | null {
			const content = app.vault.getContent(sourcePath);
			if (content == null) return null;
			const lines = content.split('\n');
			let matchIndex = -1;
			let openLine = -1;
			let open: { prefix: string; char: string; len: number; ds: boolean } | null = null;
			for (let i = 0; i < lines.length; i++) {
				if (open !== null) {
					const inner = stripBlockPrefix(lines[i], open.prefix);
					const close = inner === null ? null : matchFenceMarker(inner);
					if (close && close.prefix === '' && close.rest.trim() === '' && close.marker[0] === open.char && close.marker.length >= open.len) {
						// Every fence's body is skipped (a ds-x line inside a ```md fence is not a block); only ds-* fences count.
						if (open.ds && ++matchIndex === blockIndex) return { text: content, lineStart: openLine, lineEnd: i };
						open = null;
						continue;
					}
					if (inner !== null) continue; // still body
					open = null; // SC-456: the quote ended - the fence never closed; this line may open a new one
				}
				// SC-456: the product's fence grammar - ``` / ~~~, a quote prefix, and a type that is the
				// first token of the TRIMMED info string (so ```` ``` ds-x ```` and ```` ```ds-x extra ````
				// are blocks; the rest of the info string stays in the note text this returns).
				const m = matchFenceMarker(lines[i]);
				if (m) {
					openLine = i;
					open = { prefix: m.prefix, char: m.marker[0], len: m.marker.length, ds: /^ds-[\w-]+$/.test(m.rest.trim().split(/\s+/)[0]) };
				}
			}
			return null;
		},
	};
}

/** Drains the macrotask yields of un-awaited click → vault-write pipelines. */
export async function flushAsync(rounds = 3): Promise<void> {
	for (let i = 0; i < rounds; i++) {
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
}

export function getIconIds(): string[] {
	return ["circle-dashed", "droplet", "ghost", "shield", "skull", "sparkles"].map((id) => `lucide-${id}`);
}
