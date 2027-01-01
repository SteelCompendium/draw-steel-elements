/** @jest-environment jsdom */
import { Component } from "obsidian";
import { refreshDrawnSccLinks, rewriteSccAnchors, sccPostProcessor, SccAnchorResolver } from "@/refs/rewriteSccAnchors";
import { SccResolution } from "@/refs/SccResolver";
import { fakeTFile } from "../fakes/fakeObsidian";

function stubResolver(map: Record<string, SccResolution>): SccAnchorResolver {
    return { resolve: jest.fn((raw: string) =>
        map[raw] ?? { kind: "unresolved", code: raw }) };
}

/** Stands in for the post-processor context of one rendered piece: `unload()` is Obsidian dropping that piece. */
function loadedOwner(): Component {
    const owner = new Component();
    owner.load();
    return owner;
}

const VAULT_HREF = "scc.v1:mcdm.heroes.v1/rule.combat/turn";
const WEB_HREF = "scc.v1:mcdm.heroes.v1/class/shadow";
const V2_HREF = "scc.v2:mcdm.heroes.v1/rule.combat/turn";

function container(html: string): HTMLElement {
    const el = document.createElement("div");
    el.innerHTML = html;
    return el;
}

describe("rewriteSccAnchors (F2 §4.3a)", () => {
    const resolver = stubResolver({
        [VAULT_HREF]: {
            kind: "vault",
            file: fakeTFile("DS Compendium/rule/combat/turn.md"),
            linkpath: "DS Compendium/rule/combat/turn.md",
        },
        [WEB_HREF]: { kind: "web", url: "https://steelcompendium.io/scc/mcdm.heroes.v1/class/shadow/" },
    });

    // The `resolver` mock above is shared across every test in this block; clear its
    // call history between tests so "non-scc anchors are untouched" (below) only sees
    // calls made during its own run, not leftover history from earlier tests.
    beforeEach(() => {
        (resolver.resolve as jest.Mock).mockClear();
    });

    test("vault resolution becomes a native internal link", () => {
        const el = container(`<p><a href="${VAULT_HREF}">turn</a></p>`);
        rewriteSccAnchors(el, resolver);
        const anchor = el.querySelector("a")!;
        expect(anchor.classList.contains("internal-link")).toBe(true);
        expect(anchor.getAttribute("data-href")).toBe("DS Compendium/rule/combat/turn.md");
        expect(anchor.getAttribute("href")).toBe("DS Compendium/rule/combat/turn.md");
        expect(anchor.textContent).toBe("turn");
    });

    test("web resolution becomes an external steelcompendium.io anchor", () => {
        const el = container(`<p><a href="${WEB_HREF}">Shadow</a></p>`);
        rewriteSccAnchors(el, resolver);
        const anchor = el.querySelector("a")!;
        expect(anchor.classList.contains("ds-scc-web")).toBe(true);
        expect(anchor.getAttribute("href"))
            .toBe("https://steelcompendium.io/scc/mcdm.heroes.v1/class/shadow/");
        expect(anchor.getAttribute("rel")).toBe("noopener");
    });

    test("unresolved (incl. scc.v2:) unwraps to a styled span with tooltip", () => {
        const el = container(`<p><a href="${V2_HREF}">turn</a></p>`);
        rewriteSccAnchors(el, resolver);
        expect(el.querySelector("a")).toBeNull();
        const span = el.querySelector("span.ds-scc-unresolved")!;
        expect(span.textContent).toBe("turn");
        expect(span.getAttribute("title")).toBe("Unknown SCC code");
    });

    test("non-scc anchors are untouched", () => {
        const el = container(`<p><a href="https://example.com">x</a><a href="sccschemes.md">y</a></p>`);
        rewriteSccAnchors(el, resolver);
        expect(el.querySelectorAll("a")).toHaveLength(2);
        expect((resolver.resolve as jest.Mock)).not.toHaveBeenCalled();
    });

    test("rewrites multiple anchors in one pass", () => {
        const el = container(
            `<p><a href="${VAULT_HREF}">a</a> and <a href="${WEB_HREF}">b</a></p>`);
        rewriteSccAnchors(el, resolver);
        expect(el.querySelectorAll("a.internal-link")).toHaveLength(1);
        expect(el.querySelectorAll("a.ds-scc-web")).toHaveLength(1);
    });
});

describe("sccPostProcessor early exit (F2 §4.3b cost control)", () => {
    test("elements without scc anchors never touch the resolver", () => {
        const resolver = stubResolver({});
        const process = sccPostProcessor(resolver);
        process(container(`<p><a href="https://example.com">x</a> plain text</p>`), loadedOwner());
        expect(resolver.resolve as jest.Mock).not.toHaveBeenCalled();
    });

    test("elements with scc anchors are rewritten", () => {
        const resolver = stubResolver({});
        const process = sccPostProcessor(resolver);
        const el = container(`<p><a href="scc:x.v1/rule/y">y</a></p>`);
        const owner = loadedOwner();
        process(el, owner);
        owner.unload();
        expect(el.querySelector("span.ds-scc-unresolved")).not.toBeNull();
    });
});

describe("post-processor as registered by main.ts", () => {
    test("the factory-produced processor is a plain (el, ctx) => void suitable for registerMarkdownPostProcessor", () => {
        const resolver = stubResolver({});
        const process = sccPostProcessor(resolver);
        expect(typeof process).toBe("function");
        expect(process.length).toBe(2);
        // And it is safe on a totally empty element:
        expect(() => process(document.createElement("div"), loadedOwner())).not.toThrow();
    });
});

describe("refreshDrawnSccLinks: the fallback setting changed (GH #242)", () => {
    const WEB_URL = "https://steelcompendium.io/scc/mcdm.heroes.v1/class/shadow/";
    let fallback = true;
    const resolver: SccAnchorResolver = {
        resolve: (raw) => fallback && raw === WEB_HREF ? { kind: "web", url: WEB_URL } : { kind: "unresolved", code: raw },
    };
    let owner: Component;
    const draw = (html: string): HTMLElement => {
        const el = container(html);
        sccPostProcessor(resolver)(el, owner);
        return el;
    };

    beforeEach(() => {
        fallback = true;
        owner = loadedOwner();
    });
    afterEach(() => owner.unload());

    test("turned on: plain text becomes the same link a fresh render draws", () => {
        const html = `<p>See <a href="${WEB_HREF}" class="external-link" target="_blank" rel="noopener nofollow" title="A class">the <em>Shadow</em></a>.</p>`;
        fallback = false;
        const el = draw(html);
        expect(el.querySelector("a")).toBeNull();
        fallback = true;
        refreshDrawnSccLinks(resolver);
        const fresh = draw(html).querySelector("a")!;
        const link = el.querySelector("a")!;
        const attributes = (a: Element): Record<string, string> => Object.fromEntries(Array.from(a.attributes, (x) => [x.name, x.value]));
        expect(attributes(link)).toEqual(attributes(fresh));
        expect(el.textContent).toBe("See the Shadow.");
        expect(link.innerHTML).toBe("the <em>Shadow</em>");
    });

    test("turned off: a web link becomes plain text, and on again brings it back", () => {
        const el = draw(`<p><a href="${WEB_HREF}" class="external-link" title="A class">Shadow</a></p>`);
        const before = el.innerHTML;
        fallback = false;
        refreshDrawnSccLinks(resolver);
        expect(el.querySelector("a")).toBeNull();
        expect(el.querySelector("span.ds-scc-unresolved")!.textContent).toBe("Shadow");
        fallback = true;
        refreshDrawnSccLinks(resolver);
        expect(el.querySelector("a.ds-scc-web")!.getAttribute("href")).toBe(WEB_URL);
        expect(el.innerHTML).toBe(before);
    });

    test("a code the plugin doesn't know stays plain text", () => {
        const el = draw(`<p><a href="${V2_HREF}">turn</a></p>`);
        const span = el.querySelector("span");
        refreshDrawnSccLinks(resolver);
        expect(el.querySelector("span")).toBe(span); // not drawn again
        expect(el.querySelector("a")).toBeNull();
        expect(el.querySelector("span.ds-scc-unresolved")!.textContent).toBe("turn");
    });

    test.each(["web link", "plain text"])("an entry that is in the vault by now: a %s becomes a clean internal link", (drawnAs) => {
        fallback = drawnAs === "web link";
        const el = draw(`<p><a href="${WEB_HREF}" class="external-link">Shadow</a></p>`);
        refreshDrawnSccLinks({
            resolve: () => ({ kind: "vault", file: fakeTFile("DS/shadow.md"), linkpath: "DS/shadow.md" }),
        });
        const link = el.querySelector("a")!;
        expect(link.className).toBe("internal-link");
        expect(link.getAttribute("href")).toBe("DS/shadow.md");
        expect(link.hasAttribute("target")).toBe(false);
        expect(link.hasAttribute("data-dse-scc-href")).toBe(false);
    });

    test("an element that is filled again still follows the setting once its first render is dropped", () => {
        const el = draw(`<p><a href="${WEB_HREF}">Shadow</a></p>`);
        const second = loadedOwner();
        el.innerHTML = `<p><a href="${WEB_HREF}">Shadow</a></p>`;
        rewriteSccAnchors(el, resolver, second);
        owner.unload();
        fallback = false;
        refreshDrawnSccLinks(resolver);
        second.unload();
        expect(el.querySelector("a")).toBeNull();
    });

    test("a piece Obsidian has dropped is left alone", () => {
        const el = draw(`<p><a href="${WEB_HREF}">Shadow</a></p>`);
        owner.unload();
        fallback = false;
        refreshDrawnSccLinks(resolver);
        expect(el.querySelector("a.ds-scc-web")).not.toBeNull();
    });
});
