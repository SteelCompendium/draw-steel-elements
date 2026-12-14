// Unit (plain Node) jest project only. Plugin code calls `window.setTimeout` / `window.clearTimeout`
// (never the bare globals: Obsidian's popout-window rule, `obsidianmd/prefer-window-timers`), and in
// Obsidian `window` always exists; Node has none. This gives the unit project the timer slice of it.
// The stubs read `globalThis.setTimeout` at CALL time, so `jest.useFakeTimers()` and
// `jest.spyOn(global, 'setTimeout')` still see every call.
if (typeof (globalThis as { window?: unknown }).window === 'undefined') {
	Object.defineProperty(globalThis, 'window', {
		value: {
			setTimeout: (...args: Parameters<typeof setTimeout>) => globalThis.setTimeout(...args),
			clearTimeout: (...args: Parameters<typeof clearTimeout>) => globalThis.clearTimeout(...args),
		},
		configurable: true,
		writable: true,
	});
}

export {};
