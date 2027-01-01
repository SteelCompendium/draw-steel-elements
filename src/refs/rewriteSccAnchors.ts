import { MarkdownRenderChild } from "obsidian";
import type { MarkdownPostProcessorContext } from "obsidian";
import { normalizeSccTarget, SccResolution } from "./SccResolver";

/** Structural seam so F1's pipeline and tests can pass any resolver (F2 §4.4). */
export interface SccAnchorResolver {
    resolve(rawTarget: string): SccResolution;
}

const SCC_PREFIX = /^scc(\.v\d+)?:/;

/**
 * GH #242 — holds the note's own `scc` href on a link drawn as `web` or `unresolved`. Which of the two it is depends on the
 * "Fall back to steelcompendium.io links" setting, so `refreshDrawnSccLinks` resolves the link again from this.
 */
const HREF_ATTR = "data-dse-scc-href";

/**
 * GH #242 — a rendered piece of a note (`containerEl`) that holds such links, in `drawn` for as long as Obsidian keeps it loaded.
 * They are remembered, not looked up in the document: Reading view takes a section that is scrolled out of sight out of the
 * document and puts the same element back later.
 */
class DrawnSccLinks extends MarkdownRenderChild {
    onload(): void {
        drawn.add(this);
    }

    onunload(): void {
        drawn.delete(this);
    }
}
const drawn = new Set<DrawnSccLinks>();

/** GH #242 — the anchor an unresolved link's span stands in for: it has the link's title and classes, and goes back when the link resolves. */
const replacedAnchors = new WeakMap<HTMLElement, HTMLElement>();

/**
 * F2 §4.3(a) — post-render DOM pass. Obsidian's MarkdownRenderer emits `scc.v1:` hrefs
 * as inert external anchors; rewrite each according to its resolution:
 *  - vault      → native internal link (Obsidian click handling + hover preview)
 *  - web        → https://steelcompendium.io/scc/{code}/ external anchor (.ds-scc-web)
 *  - unresolved → plain-text span (.ds-scc-unresolved, tooltip)
 *
 * `owner` is what `root`'s render belongs to: with it, links drawn as `web` or `unresolved` follow the fallback setting
 * until it unloads (GH #242).
 */
export function rewriteSccAnchors(
    root: HTMLElement,
    resolver: SccAnchorResolver,
    owner?: Pick<MarkdownPostProcessorContext, "addChild">,
): void {
    const anchors = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href^="scc"]'));
    let followsSetting = false;
    for (const anchor of anchors) {
        const href = anchor.getAttribute("href");
        if (href === null || !SCC_PREFIX.test(href)) continue; // e.g. href="sccschemes.md"
        const resolution = resolver.resolve(href);
        drawLink(anchor, href, resolution);
        if (resolution.kind !== "vault") followsSetting = true;
    }
    if (followsSetting) owner?.addChild(new DrawnSccLinks(root));
}

/** Draws `link` (an anchor, or the span of an unresolved link) as `resolution` says. `href` is the note's own `scc` href. */
function drawLink(link: HTMLElement, href: string, resolution: SccResolution): void {
    if (resolution.kind === "unresolved") {
        if (replacedAnchors.has(link)) return; // drawn as plain text already
        const span = createSpan({
            cls: "ds-scc-unresolved",
            attr: { title: "Unknown SCC code", [HREF_ATTR]: href },
        });
        span.append(...Array.from(link.childNodes));
        replacedAnchors.set(span, link);
        link.replaceWith(span);
        return;
    }
    const anchor = replacedAnchors.get(link) ?? link;
    if (anchor !== link) {
        anchor.append(...Array.from(link.childNodes));
        link.replaceWith(anchor);
    }
    const bareCode = normalizeSccTarget(href);
    if (bareCode) anchor.setAttribute("data-scc", bareCode);
    anchor.setAttribute("rel", "noopener");
    if (resolution.kind === "vault") {
        anchor.classList.remove("external-link", "ds-scc-web");
        anchor.classList.add("internal-link");
        anchor.setAttribute("href", resolution.linkpath);
        anchor.setAttribute("data-href", resolution.linkpath);
        anchor.removeAttribute("target");
        anchor.removeAttribute(HREF_ATTR);
    } else {
        anchor.classList.add("ds-scc-web");
        anchor.setAttribute("href", resolution.url);
        anchor.setAttribute("target", "_blank");
        anchor.setAttribute(HREF_ATTR, href);
    }
}

/**
 * GH #242 — call when the "Fall back to steelcompendium.io links" setting changed: every link on screen (or scrolled out
 * of sight in an open note) that was drawn as `web` or `unresolved` is resolved and drawn again.
 */
export function refreshDrawnSccLinks(resolver: SccAnchorResolver): void {
    const roots = new Set(Array.from(drawn, (piece) => piece.containerEl)); // (one element can be drawn into twice)
    for (const root of roots) {
        for (const link of Array.from(root.querySelectorAll<HTMLElement>(`[${HREF_ATTR}]`))) {
            const href = link.getAttribute(HREF_ATTR)!;
            drawLink(link, href, resolver.resolve(href));
        }
    }
}

/**
 * F2 §4.3(b) — vault-wide reading-mode post-processor body. First line is the
 * cost-control early exit: near-zero for the overwhelming majority of renders.
 * Registered in main.ts (Task 12); F1's pipeline may lift this without change.
 */
export function sccPostProcessor(
    resolver: SccAnchorResolver,
): (el: HTMLElement, ctx: Pick<MarkdownPostProcessorContext, "addChild">) => void {
    return (el, ctx) => {
        if (!el.querySelector('a[href^="scc"]')) return;
        rewriteSccAnchors(el, resolver, ctx);
    };
}
