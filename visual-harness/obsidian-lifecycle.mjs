#!/usr/bin/env node
// visual-harness/obsidian-lifecycle.mjs — SC-343 (spec SC-340 §10.2, Scott's ruling 4):
// the headless real-Obsidian gate for the block WRITE LIFECYCLE — what jest cannot see,
// because only real Obsidian re-draws a section after a write and unloads the old one.
//
// Launches an isolated Obsidian (own Xvfb display :160–:199, own CDP port, own
// --user-data-dir, SCRATCH copy of demo-vault with the FIXTURES below), attaches over raw
// CDP (Node >= 22 built-in WebSocket, falling back to the 'ws' package — see
// obsidian-camera.mjs for why not Playwright), runs SCENARIOS in order, prints one ok/FAIL
// line per scenario and a final done line.
// Exit 0 = every scenario ok; 1 = a scenario failed; 2 = the environment is unusable.
//
// FAIL pictures (GitHub #324, lifecycle-fail-shots.mjs): <id>-FAIL.png is taken the moment the first check failed, before any
// cleanup (-FAIL-2.png ... for further failing cells); <id>-FAIL-end.png is the page after the scenario. A scenario gets this by
// failing through t.expect / t.waitFor / `throw t.fail(message)` and by collecting its cells' failures in t.problems() (a list
// that is one cell: t.cellProblems()). A plain `throw new Error` or `[]` gets no picture at the failing moment. A trial that
// records state and then cleans up takes the code judging its record as a callback and runs it before the cleanup (judgeNow).
//
// SC-343 scenarios (6): identical twin blocks (section path and durable path), the flush
// after navigate-away (SC-336) and after leaf close, an unterminated fence at EOF located
// again by body (G-S6u), and the Notice on a dropped write.
// SC-340 (Task 8) appends 13 view-adoption scenarios to FIXTURES/SCENARIOS — 19 total:
// G-S1 (ConditionsModal open across 5 writes + pool modal), G-S2 (stamina modal survives
// a write that lands as it opens), G-S3 (fast typing + a half-typed editable-stepper draft survive the
// adoption blur), G-S4 (pane+embed / two panes — writer-only adoption, leaked copy refused),
// G-S5 (external edit / revert rebuilds fresh), G-S6c (Reading<->Live Preview/Source with a
// pending write), G-S6d (previewMode.rerender), G-S6e (plugin disable/enable), G-S6f (embed
// leaf detach), G-S6g (hover popovers ARE writable in Obsidian 1.14.2), G-S6h (nested
// read-only ds-counter survives its parent's adoption), G-S6i (fast navigation, no leaks),
// G-S8 (scrollTop pin across a tracker's own write: view adoption on, and, SC-459, adoption off).
// SC-377 appends 3 click-shield scenarios + a title scenario + two click-away scenarios — 25 total: G-S9a (initiative
// Amount/Label), G-S9b (ds-counter's editable stepper input), G-S9c (ds-party's award input),
// G-S9d (the inline encounter title), G-S9e (click away from an in-card input saves), G-S9f (click away onto another element / pane saves). Each drives a REAL
// mouse press (CDP Input.dispatchMouseEvent, never .focus()) in BOTH Reading view and Live
// Preview and asserts the click focuses the field, typed text lands, and the block is NOT
// opened for source editing (editor cursor never jumps into the fence).
// SC-453 appends G-S10 (26 total): an all-CRLF note on disk, a Reading view write and a sidebar
// pin + sidebar write, each asserted at the BYTE level (all-CRLF, edit landed, text outside the
// block identical), plus a pin that an editor insert never leaves the note mixed-ending.
// SC-455 appends G-S11 (27 total): a counter inside a `> [!note]` callout and inside a nested `> > ` callout,
// pinned to the sidebar from the editor (the anchor is stamped INSIDE the quote with its prefix) and then
// clicked in the sidebar panel — bytes on disk: edit landed, `> ` on every block line, everything else identical.
// (Reading view and Live Preview writes through a callout are in the e2e suite: e2e/specs/callout/.)
// SC-460 appends G-S12 (28 total): a LONE CARRIAGE RETURN above a block (LF note, CRLF note, two blocks with one between
// them). Obsidian counts it as a line break, so section line numbers are off against split('\n'); a Reading view click
// and a Live Preview click, and a sidebar pin from the close fence of the second block, must still land in the right
// block and leave every other byte (the lone CRs included) untouched. A CR-only note (only lone CRs as breaks) stays CR-only.
// SC-326 appends G-S13: two 20-round montage blocks in one note, one scrolled MID-way and one to its far
// end, keep their horizontal scroll across quick-trio taps and End round — the rebuild every write triggers AND the
// later adoption move both reset a scroll container's offset (measured before the fix: 884 -> 0).
// SC-470 appends G-S15 (G-S13 is SC-326's; G-S14 is SC-457's): the scroll pin for EVERY Reading view of the note — a second pane during a DSE write
// from the first, and a write that is not ours (in-app vault.process, and a write on disk picked up by the file watcher).
// SC-457 appends G-S14: a fence with whitespace between the backticks and the language (```` ``` ds-counter ````,
// several spaces, a tab) is a DSE block in Obsidian; after the note changed around it (Reading view, the section snapshot is
// gone when the write flushes) the write must be found again by body and land, with the info string (leading space included)
// and every other byte untouched - LF, CRLF and lone-CR notes, and a spaced block next to an unspaced twin.
// SC-477 appends G-S28 and widens G-S6u: an unterminated fence at EOF keeps the note's trailing newline(s) whether the write lands
// in place (G-S28, stay on the note) or by body after navigate-away (G-S6u) - LF, two blank lines and CRLF notes.
// SC-478 appends G-S18 (G-S16 is reserved for SC-471): a LIVE PREVIEW pane keeps its reading position when the
// DSE block it is reading is redrawn — another pane's DSE write, an external write (in-app and on disk), and the pane's own write.
// SC-487 appends G-S33: a fence whose name is followed by a zero-width space (```` ```ds-counter<U+200B> ````) is the block in Live
// Preview only (Reading view shows plain code); "Pin to sidebar" there must stamp the anchor, mount the panel (not the
// "unavailable" card) and land a panel write, with the opening line (U+200B included) and every other byte outside the body kept.
//
// SC-492 appends G-S32 (34 scenarios in all): with the experimental authoring controls on, the Edit pencil in a
// ds-stamina-bar's chrome panel opens only the edit form - not the Stamina modal on top of it - by real mouse click, Enter and
// Space, and the panel's collapse button opens no modal; a real click on the bar itself still opens the Stamina modal.
// SC-498 appends G-S36 (36 scenarios in all with SC-487's G-S33; the id was assigned by the ticket-owner): the stamina bar is one tab stop
// (a real Tab reaches it and it shows the focus ring), and a real Enter or Space on it opens the Stamina modal;
// focus is back on the bar when the modal closes.
// SC-509 appends G-S40 (37 scenarios in all; the id was assigned by the dispatcher): the block edit form's Save (experimental authoring
// controls) redraws the card with the saved content - Reading view for a montage and a counter (raw box) and a stamina bar (typed field),
// then the sidebar panel - by a real hover and click on the pencil and on Save. Before the fix the form's write was adopted as the
// view's own, so the card kept its old content: the claim count must not move, the old root must be gone, no Notice. A control: an
// in-card click on a counter is still the view's own write and still adopts the same root.
// SC-519 appends G-S45 (38 scenarios in all; the id was assigned by the dispatcher): the block edit form opened inside the ~400 ms write
// debounce of an in-card click starts from what the card shows - Reading view, then the sidebar panel. The plugin's own debounce timer
// is held at a hook (not a timed race) so the note file is provably still old when the pencil is clicked; Save unchanged must keep the click.
// SC-502 appends G-S44 (39 scenarios in all with SC-509's G-S40 and SC-519's G-S45): in LIVE PREVIEW the chrome panel's buttons are reached by a REAL mouse - the Edit pencil
// opens only the edit form, Collapse collapses, the editor cursor never jumps to the line above, and a click where the HIDDEN panel
// would be still lands on that editor line. Stamina bar (pencil, Collapse), counter and statblock (every button's centre hit-tests to it).
// SC-502 r2 adds to it: the panel stays revealed while the pointer crosses Obsidian's own `</>` edit-block button on the way up to Collapse,
// a real click on the collapsed one-liner's Expand expands the block, and a real click on `</>` still enters the block's source.
// (r3) CodeMirror's height for the widget equals its on-screen height for a counter, a feature (margins 24px) and a statblock (8px).
// SC-479 appends G-S42 (40 scenarios in all with SC-502's G-S44 and SC-519's G-S45; the id was assigned by the dispatcher): a tracker in note B embedded in a Reading view of note A parked at its end keeps A's scroll position
// when B is written (in-app, on disk, from another pane, and the embed's own write with adoption off), and the text on screen of a host parked
// BELOW the embed does not move when the write changes the embed's height (phase (e): adding a hero), nor does the text of a reader parked
// INSIDE a tall embed below its tracker (phase (f): adding a hero).
// SC-520 appends G-S49 (52 scenarios in all with the others listed above): the same real-mouse clicks on the chrome panel when the block is the FIRST thing inside a
// `> [!note]` callout (the panel then hangs over the callout's title row, where Obsidian's `.callout-content` clip cut it off and the
// click landed on `div.callout-title`), in Live Preview and Reading view. Stamina bar, foldable stamina bar, counter, feature, statblock,
// and a block with text above it in the callout (control). The pencil opens only the edit form, Collapse collapses, the callout neither
// opens as source nor folds, the cursor never moves; Obsidian's own title, fold chevron and `</>` stay clickable.
// G-S49 sits after G-S59 and BEFORE G-S56 in SCENARIOS order: G-S56 detaches and replaces every other leaf, so it stays last.
// (r2) Collapse hit-tests across its whole face and a real press on its right edge collapses (Obsidian's `</>` used to cover it in Live
// Preview); a callout that also holds a table far wider than itself still scrolls sideways by a real wheel and the last column is reachable.
//
// SC-518 appends G-S50 (41 scenarios in all; the id was assigned by the dispatcher): after the block edit form's Save redraws the card, keyboard focus
// is on the redrawn card's Edit pencil (it fell to <body> once SC-509 made Save redraw). Real keys (CDP Tab / Enter): Tab to the pencil, Enter,
// change a field, Enter on Save. Reading view (montage raw box, stamina bar typed field), the sidebar panel and Live Preview each assert the
// pencil holds focus with the keyboard ring and the old root/pencil is gone; a real-mouse Save leaves focus where it was (a pointer press never
// focuses the pencil) and the hover panel hides again; identical twins, upper one edited (Obsidian moves its old section to the twin's place): focus
// is in the edited card, not the twin (r3); a tall note with the card at ~60% of the pane keeps scrollTop and the card's top edge (SC-479 touched the
// scroll pin); Cancel leaves focus on the same pencil. Every phase's whole note is the fixture with only the edited value changed; no Notice, no page error.
// SC-481 appends G-S53 (42 scenarios in all): identical blocks. After a write to one of several blocks with the same text Obsidian hands the written
// block's old rendered element to the next identical block below it (no processor call), so the twin showed the writer's value, a click on it wrote
// the writer's block, and its card was empty after the writer was adopted. Reading view (2 twins, 3 twins, montage twins, view adoption off, the block
// edit form's Save on the upper twin) and Live Preview: one card per block, each showing its own block's value, a click changes only its own block.
// SC-533 appends G-S54 (43 scenarios in all; the id was reserved by the ticket-owner): the chrome panel keeps its placement against the card (right edge
// 10 px inside it, bottom edge exactly on its top, the same measure as the shots "chrome placement" check) for framed blocks (statblocks, stamina bars,
// trackers) that start below the first screen, in Live Preview AND Reading view, scrolled to one after the other. The panel's frame-border vars are
// measured a frame after the mount; Live Preview detaches a widget shortly after mounting it and puts the same DOM back on scroll, and Reading view
// renders below-the-fold blocks off-document, so a measurement that skipped a panel which was out of the document at that frame left it 1 px into the
// card's top border. Anti-vacuity per phase: panels that were out of the document at the first animation frame after their creation exist, and every
// anchor has a non-zero border. Controls (temporary bundles via DSE_LIFECYCLE_BUNDLE): the frame-batched build that drops such panels (this fix's first version)
// FAILs Live Preview; the stock build that reads the border at mount FAILs Reading view; the shipped build passes both.
// SC-537 appends G-S57 (46 scenarios in all; it sits before G-S56, which runs last and detaches the other leaves): the same, for identical CALLOUTS in Live Preview
// (also twins far apart, where the lower callout is off screen at the write, and a click on the lower callout's title right after it).
// Obsidian draws a callout as one editor widget and, after a write to the upper one, hands its OLD widget (with the writer's live view) to the lower
// slot without calling a processor, so the lower callout showed the writer's value, a click on it wrote the UPPER block and a form Save was erased. Real
// mouse clicks; the cards are read after the cursor is parked (written before SC-540, when a click in a callout still opened it as source; the park stays). Per phase the picture is the note: one
// card per block, each showing its block, disk changed only by the clicked block; the upper widget's DOM, tagged before the click, sits in the lower
// slot afterwards and a `reused-by-twin` release is recorded (so the scenario cannot pass without the editor-driven redraw).
//
// SC-522 appends G-S52 (46 scenarios in all; the id was assigned by the dispatcher): a tracker in note B embedded in a LIVE PREVIEW host note A keeps
// A's scroll position and its on-screen text when B is written (in-app and on disk with A parked at its end, from another pane, and a hero added
// with A parked below the embed), a real click on the embedded card does not scroll A to the embed's top, and a block deleted from B (a
// redraw that brings no fresh tracker of ours) does not keep the hold up until its timer (phase (f)).
//
// SC-540 appends G-S62 (47 scenarios in all; it sits before G-S56, which runs last and detaches the other leaves): in LIVE PREVIEW a click on a control of a
// DSE card inside a `> [!note]` callout (+ on a counter), the Enter that opens the edit form from the pencil, and a click on the card's own text no longer
// select the whole callout (Obsidian's callout widget does that unless the target is under `.interactive-child`), so the callout stays drawn as a card, the
// editor selection and scroll position stay put and the click still writes. Obsidian's own callout controls still enter the source (the callout's text, its
// title, its `</>` button), the fold chevron still folds, an internal link in a card in a callout still opens (plain and Ctrl-click) and a plain fence is as before.
// SC-540 r3 adds (g) Advance round on an initiative tracker in a callout and (h) the same in a tracker inside a Live Preview EMBED (a control whose click rebuilds the
// card detaches its own button, and Obsidian's deferred selection walks up from that detached target, so the root's mark was not enough), and (i) Reading view: the
// same + writes and no card carries `interactive-child`.
// SC-472 appends G-S59 (49 scenarios in all; the id was assigned by the dispatcher): a scroll pin / hold is released by the redraw it protects, not by a 2.5 s
// timer a busy main thread can outrun. The main thread is kept busy for 4 s right after each write (a slow `modify` handler of some other plugin), so the
// redraw starts later than PIN_TTL_MS (no CPU throttle: SC-561 took out the 8x CDP throttle, it stretched a write's ~2 s of real style and layout work to
// 14-20 s at idle and past the 30 s cap under load; do not add one back): (a) a Reading pane and a Live Preview
// pane of tall.md, the Reading pane observed (SC-470); (b) a Live Preview host embedding a tracker note, with a Reading pane of that note (SC-522); 3 writes
// each, event-based wait (cap 30 s), scrollTop identical every frame, the pin / hold on at the redraw and released, the tracker redrawn. A phase FAILs as
// vacuous unless one of its writes was redrawn later than PIN_TTL_MS (by construction: the 4 s spin is longer than PIN_TTL_MS; the spin is what
// makes stock fail, and the backstop's busy rules are covered by jest, not here). (c) (no spin) a reader who SCROLLS while the redraw is late (the
// pane's `setViewData` is held, as in G-S18 (d)) must not release the pin: Obsidian's virtualisation takes the tracker's section out of the document, which is not
// a redraw (to the end of the note, and down then up; fixture pin-virt.md). Controls (temporary bundles via DSE_LIFECYCLE_BUNDLE, built from `git archive` exports):
// the develop build before SC-472 FAILs (a) and (b); release-on-redraw with a plain 2.5 s timer instead of the load-aware backstop FAILs (a) and (b); the SC-472
// first version (any removal of an arm-time root counts as "redraw started", b8f7fcb2) FAILs (c) only. It runs as its own `--only=G-S59` part (about 2 min, 2.7 min at load 20-50, SC-561) and
// sits before G-S56, which stays last.
//
// SC-544 appends G-S61 (48 scenarios in all; it sits before G-S56 too, after SC-540's G-S62): two quick clicks on identical blocks (the second inside the first block's 400 ms debounce)
// each land in the block clicked and each card shows its own block - Live Preview callouts and plain fences, Reading view callouts and plain fences, two panes, a form
// Save. Before the fix the write of the first block made Obsidian hand the waiting block's element to its twin and the waiting edit was written into the twin.
//
// SC-545 appends G-S63 (50 scenarios in all with SC-472's G-S59; it sits after G-S52 and before G-S57, so it is the last scenario of the third `--only` part): turn the plugin off and on without closing the
// note. Live Preview redraws its code-block widgets but reuses a callout or embed widget with the OLD instance's card (no processor call, its view unloaded, no live registry owns
// it), so a click on it did nothing. Now the unloading instance leaves the card's context on its element and the new instance draws a fresh card there at layout-ready; the note is rebuilt
// (setViewData) only if a block is still undrawn. Phases: (a) a counter in a callout, (b) in an LP embed, (c) twin callouts (clicks 1, 0, 1), (d) a stamina bar in a callout (the real
// click opens the Stamina modal), (e) a callout mid-pane in a tall note (scrollTop and card top +-1 px), (f) a + pending at disable, (g) controls (a plain fence, Reading view),
// (h) a callout CodeMirror had taken out of the page at the toggle (scrolled about a screen or more away): its widget keeps its DOM, detached, and is put back by the scroll after the
// off/on - the card must be drawn again then (owned, + writes, no rebuild).
//
// SC-552 appends G-S64 (51 scenarios in all with SC-472's G-S59 and SC-545's G-S63; it sits after G-S63, so it ends part 3 of the five `--only` parts): the block edit form opened on one of several identical blocks saves into the
// block it was opened on. A write above the form's block (a click inside its 400 ms debounce, an outside edit, Sync) makes Obsidian hand the form's element to the block below or throw
// it away, and Save followed the element (the edit landed one block down; with two twins the form closed by itself with nothing saved). The form pins its block when it opens and Save
// maps that line through whatever was written since; a form whose view Obsidian threw away stays open (and then saves strictly); SC-549 (wide): a card's own + is pinned at its first click. SC-556 makes every form's Save strict (its pin or no write): phases (v) and (w) edit / delete the form's own block from outside while the form is open and expect no write, the Notice and an open form.
// The plugin's 400 ms debounce timer is held and fired by hand (G-S45's hook), so the ordering is forced and no step waits on a timer.
//
// SC-584 r5 appends G-S77 (54 scenarios in all; it sits after G-S73 and before G-S56, and runs in the fifth `--only` part): a callout that holds TWO counters, embedded as a BLOCK
// (`![[note#^id]]`) or by its HEADING (`![[note#Heading]]`), Reading view and Live Preview: + on the LOWER counter and at once its pencil. The + makes the lower counter read like the upper one while
// the callout Obsidian reports for the card is still the one from before the +, so the form's own block must come from the card's own + write: Save lands in the LOWER counter, never the upper
// one (the 3e81f9a5 bundle wrote the upper counter for the block embed, the b4e7b4f4 base for the heading embed, both with no Notice).
//
// SC-595 appends G-S83 (55 scenarios in all; it sits after G-S77 and before G-S56, and runs in the fifth `--only` part): a hover preview of a note, the REAL mouse (`Input.dispatchMouseEvent`,
// never a scripted `.click()`): a block edit form opened from the preview by + and the pencil survives a press and release inside it (Obsidian's page-preview popover used to hide itself, and the
// form with it, on the click that ends the press), typed text and a real click on Save land in the note with no Notice and the preview still shown, a real click outside closes the preview,
// Escape on a new form closes the form and Cancel on another one closes only the form (the preview stays both times); the stamina modal and the initiative tracker's Conditions modal opened from a preview stay open under a real click on their title, the Conditions modal also under "Add condition" (a control it redraws in its own click), and the Stamina modal under free-heal Confirm (the click that closes a second modal over it).
//
// SC-597 appends G-S87 (56 scenarios in all; it sits after G-S83 and before G-S56, and runs in the fifth `--only` part): the same hover preview, but the modal is opened by the KEYBOARD. A real Ctrl-hover shows the preview, the pointer rests on
// the card, the opener is focused with a script `.focus()` and a real CDP key is sent: Enter on the stamina bar (Reading view and Live Preview), Space on it (Reading view), Enter on a montage board cell (Reading view). The key used to call the
// opener directly, so no click went through the preview, Obsidian's hover timer found the pointer outside the preview about 300 ms later and hid it, and the modal closed with it. Now the key clicks the element the mouse clicks. Each trial: at 1.5 s the
// preview AND the modal are open; a real click on the modal's title keeps both; stamina: Healing 3 and a real click on Apply put `current_stamina: 18` in the note with no Notice (modal closed, preview shown), a reopen by the same key and Escape 450 ms
// later close only the modal; montage: Escape closes the sheet (preview shown); with the pointer away for 1.2 s the preview is still shown; a real click outside closes it.
//
// SC-598 appends G-S91 (57 scenarios in all; it sits after G-S87 and before G-S56, and runs in the fifth `--only` part): the stamina modal opened from a hover preview by a REAL press on the bar's "15" (the helper's 150 ms path), then a second real
// press inside the modal within the helper's 150 ms: on the modal title, on the Apply input, or a double-click whose second press is queued while the modal is still opening (it lands on the backdrop). Obsidian's window-capture click listener used to
// hide the preview 5 ms after that second press, and the modal with it. Now the preview stays in every trial (Reading view and Live Preview), never turns into a source editor, a title or input press keeps the modal as well, Escape closes only the
// modal, Healing 3 + Apply writes `current_stamina: 18` with no Notice, with the pointer away for 1.2 s the preview is still shown and a real click outside closes it. The double-click's backdrop press closes the modal (as in a pane) and leaves the preview. A sixth trial opens the modal a SECOND time from the same, now focused, preview (open, Escape, open again) and presses the title within 150 ms: no source editor, the keyboard focus stays out of the preview, Escape closes only the modal (r3 measured the base switching the preview to source here).
// SC-616 changes how the title / apply / reopen trials press and gate (the trial had raced SC-598's documented residual: a press handled before Obsidian's 10 ms helper timer, which hides the preview 5 ms later): the second press is released after an in-page 11 ms timer
// (the helper's timer, armed first, has run by then; on the base the 150 ms helper is still pending), the validity gate is measured from the END of the opening click's dispatch (`gapEnd < 140`), and a trial whose only problem is that gate (a slow host) is re-run, up to twice, named in the outcome line.
//
// SC-594 appends G-S92 (58 scenarios in all; it sits after G-S91 and before G-S56, and runs alone in the sixth `--only` part, about 100 s with the build and the start-up): a card's + / - in a hover preview of a HEADING or a BLOCK link (`[[note#Tracker]]`,
// `[[note#^id]]`) of a note that holds an identical counter elsewhere. Obsidian gives that card the heading's BODY (no heading line) or the block's own lines, which the identical counter repeats, so the
// click used to be refused ("changed on disk first") although nothing had changed. A real Ctrl-hover and a real click on + now save into the hovered counter and leave the identical one alone: a long note
// in Reading view and Live Preview, a short note, a block link, a second + 450 ms after the first (the part is still the old one), a callout. Two trials with teeth: the hovered counter is edited from outside
// and the + clicked by a script in the SAME page task (inside the 17-44 ms before the preview redraws; a real mouse click cannot land in it): nothing is written, one Notice, never the identical counter (the
// pre-fix bundle wrote it); and a whole-note hover where an identical block was added above before the click writes the hovered block, not the added one.
//
// SC-596 appends G-S96 (59 scenarios in all; it sits after G-S92 and before G-S56, and runs with G-S92 in the sixth `--only` part): the Edit FORM of a counter drawn in an embed (`![[note#^id]]`, `![[note#Heading]]`) or a hover preview of a block /
// heading link, opened in the 36-114 ms between an outside write landing (Sync, another app, the other pane) and the redraw the write causes (the pencil is pressed by a script in the SAME page task as the write; a real press lands there only by chance), with the
// source note ALSO open in a second pane: the form is then kept open past its card (SC-552 `keepFormOpenOn`, which only needs the note shown in some markdown leaf). Its part is still the one drawn before the edit, the counter is edited (9), an identical counter (the
// twin) sits elsewhere. Save used to write the twin with no Notice (the text search found the part's lines in the twin; a form with no pin saved without `pinOnly`). Now nothing is written, exactly one Notice, the form stays open, the outside edit is kept.
// Seven pane cells (block embed RV and LP, heading embed RV with two `## Tracker` sections, block hover RV and LP, heading hover RV and LP) and a control without the second pane (the form closes with its card, nothing written).
//
// SC-601 appends G-S97 (60 scenarios in all with SC-596's G-S96; it sits after G-S96 and before G-S56, which stays last, and runs in the sixth `--only` part with G-S92 and G-S96): the compendium search opened while a hover preview is a
// source editor. Nine real-input trials: a press in its input, box or backdrop no longer closes the editing preview, the pick lands in the hovered note (reference and snapshot commands, command palette
// opener), a suggestion press and a note in a pane (controls), and a pick after the preview was hidden behind the open search shows a Notice and writes nothing, also when the preview closes inside the block command's `getEntity` (after the choose-time check).
//
// SC-607 appends G-S99 (61 scenarios in all; it sits after G-S97 and before G-S56, and runs with G-S92, G-S96 and G-S97 in the sixth `--only` part): a preview of PART of a note that stays open while the note is changed from outside in a way that leaves the
// part's own text unchanged (Obsidian then does NOT redraw it), so the link now names another, identical counter: two adjacent identical `## Tracker` sections with the first deleted, two heading names or two `^id` markers swapped. A + (or an Edit form's Save)
// used to be written into that other counter with no Notice. Now nothing is written, exactly one "changed on disk first" Notice, and the outside edit is kept. Cells: (a) heading hover, Reading view and Live Preview; (b) heading hover, names swapped; (c) heading
// embed; (d) block hover, `^id` markers swapped; (e2) a block hover's Edit form kept open by a second pane, the upper of two adjacent identical blocks deleted, Save; (e3) a heading hover's form opened AFTER the swap (the metadata cache caught up), Save; and a
// control without an outside edit whose real + is saved. A scripted click is used where the card must be the OLD one (the cache has caught up, the preview is still the old part), as in G-S92 / G-S96. One note per cell (a card Notice is rate limited per note).
//
// SC-612 appends G-S108 (62 scenarios in all; it sits after G-S99 and before G-S56, and runs ALONE in a seventh `--only` part, about 75 s with the build and the start-up): a note open in its OWN pane (a whole-note pin, no embed, no hover)
// with two identical counters separated only by a blank line. One of them is deleted from outside (Sync, another app) while the Edit form is open / inside the + click's 400 ms round: the note that is left reads the same whichever one was
// deleted, so the line map's guess must not place the write. It used to be written into the surviving counter with no Notice (the upper deleted; the lower deleted together with TOP edited). Now nothing is written, exactly one "changed on disk first"
// Notice, the outside edit is kept, and the form stays open. Cells (one note each): (a) form on the upper twin, the upper deleted, Reading view; (b) the same in Live Preview; (c) card + on the upper twin, the upper deleted inside the round, RV; (d) LP;
// (e) form on the lower twin, the lower deleted and TOP edited in the same write, RV; (f) card, the same, LP; (g) the cost: an identical counter added right below the form's block: refused, then Cancel, reopen, Save lands (RV); (l)-(o) as (e) / (f) with a counter of ANOTHER value below the twins (three cards): form RV / LP, + RV / LP (the review's H1). Controls: (h) a form with
// no outside edit (RV); (i) a card + with none (LP); (j) + twice on one card, the second after the first write (RV); (k) a sibling twin's + and then this card's + inside the sibling's round (LP). Red at the c0995beb bundle: (a)-(g) and (l)-(o); (h)-(k) are green there too.
//
// SC-619 appends G-S112 (63 scenarios in all; it sits after G-S108 and before G-S56, which stays last, and runs with G-S108 in the seventh `--only` part, about 65 s with the build and the start-up): a hover preview of a HEADING
// (`[[note#Tracker]]`) of a note saved with Windows line endings (CRLF). Where Obsidian cuts such a preview's part depends on the version (measured): 1.15.1 cuts ONE character after the heading line's content (the line break of an LF note,
// but only the CR of a CRLF note, so the part starts with a stray LF and the card's write was refused ("changed on disk first", nothing written) although nothing had changed: SC-619, `cardLinkLine`); 1.16.1 cuts after the heading line's
// whole line break (SC-719 r1: no stray LF in a CRLF note, and in a note whose heading line is CRLF over an LF-only line that LF is a REAL blank line). One CRLF note per phase, two identical counters under `## Tracker` / `## Other`:
// (a) Reading view, a real + in the hover of #Tracker; (b) Live Preview, the same; (c) a real + in the hover of #Other (the lower one); (d) Reading view, the Edit form opened in the hover, renamed, a real Save: each lands in the hovered
// counter, no Notice, the note stays all-CRLF, the text outside the fences and the twin are untouched. (e) the two heading names swapped from outside while the preview is open, a real +; (f) two ADJACENT identical `## Tracker` sections,
// the upper (hovered) one deleted from outside, a real +: each is refused as in an LF note (nothing written, exactly one Notice). (g) the fence right under the heading (no blank line), a real +: saved. Red at the 1f1ae442 bundle: (a)-(d)
// and (g); (e) and (f) pass there too (everything is refused) and hold the fix. A phase's note is rewritten by `t.reset` (CRLF bytes), and the checks compare values and names, not fixture text.
// SC-719 (the same scenario, one more cell): (h) the MIXED note, a CRLF note whose heading line is CRLF over an LF-only blank line, a real + in the hover of #Tracker (Reading view): saved on EVERY Obsidian, no Notice, and the note
// is byte-identical to the fixture outside the written block, which stays CRLF (the twin, every line outside the block and each line's own ending untouched; the note is NOT all-CRLF, so (h) compares bytes instead). Red at the 6f067850
// bundle on 1.16.1 (the SC-619 branch dropped a real blank line and refused). Each phase's anti-vacuity check reads the hover's first three characters and is exact for the running Obsidian (`t.obsidianVersion`, a semver compare):
// below 1.16.0 the part must be exactly the stray-LF form ((a)-(f) `"\n\r\n"`, (g) `"\n``"`, (h) `"\n\n`"`); from 1.16.0 it must be exactly the line-break form ((a)-(f) `"\r\n`"`, (g) the fence, (h) `"\n``"`) and, for (a)-(g), must NOT start with an LF; anything else fails naming the
// version and the head. Measured on 1.15.1 and 1.16.1 only: the 1.16.0 boundary is assumed, not measured (if 1.16.0 sliced like 1.15.1 this check would fail loudly there, not pass). The harness runs the pinned Obsidian (the 1.15 slice); `--obsidian=installed` runs the newest installed one, and `DSE_LIFECYCLE_ASAR=<x.y.z>` picks an installed version (see `visual-harness/README.md`).
//
// SC-621 appends G-S115 (64 scenarios in all; it sits after G-S112 and before G-S56, which stays last, and runs with G-S108 and G-S112 in the seventh `--only` part): a counter in a hover preview / an embed of PART of a note (`#Tracker`,
// `#^p`) while ONE outside write deletes the counter the card was drawn from AND edits a line on one side of the pair (the part's own text is unchanged, so Obsidian does not redraw the preview). A scripted + (or the pencil, then Save) on the OLD
// card must write nothing and show exactly one "changed on disk first" Notice, never the other, identical counter (a bundle without SC-621's rule at the rebase wrote the OTHER counter in (a)-(f)). (a)-(d): two sections `## Tracker` / `## Other`
// with identical counters, the Tracker section deleted, `## Other` renamed `## Tracker`, END edited (hover Reading view card, hover Live Preview form, embed Reading view card, embed Live Preview form); (e), (f): two identical counters separated
// by a blank line, `^p` under the lower one, the lower one deleted with its `^p` line left under the upper one, TOP edited (hover card, embed Reading view form); (g) control: TOP edited only, a real + saved into the hovered counter;
// (h) control: no edit, a real + saved into the lower counter; (i) the deletion with TOP edited instead of END: refused on both bundles. One note per cell (a card Notice is rate limited per note).
//
// GitHub #340 appends G-S340 (65 scenarios in all; it sits after G-S115 and before G-S56, which stays last, and runs in the seventh `--only` part): two counters in one embed / hover preview of `#Tracker`. A + on one is saved; Obsidian
// keeps the other's card and only gives it the new part text, and two real-mouse + on it must be saved too (before the fix both were refused until the note was reopened: the drawn-from check laid the part of NOW over the note as it
// was at mount). (a)-(d): embed / hover, Reading view / Live Preview; (e) the order reversed; (f) the sibling counter edited from outside instead, then one +. Each cell: the note's values, each card shows the note's value, no Notice,
// and the other card's element is the same one before and after the first write. One note per cell (a card Notice is rate limited per note).
//
// GitHub #342 appends G-S342 (66 scenarios in all; it sits after G-S340 and before G-S56, which stays last, and runs in the seventh `--only` part): a REAL mouse press on a card's + while the card is redrawn
// by a save. The save's `fsPromises.writeFile` promise is held and released 15 ms after `pointerdown`; the button comes up only once the pressed node has been taken out of the page (each press proves that,
// or the scenario fails). Reading view and Live Preview, a plain counter and two identical counters in callouts, the press on the saved card and on its twin: each press counted once, in its own block,
// by exactly one click. One negative per mode: released on the - button after the redraw, nothing changes. Without pressCarry.ts every positive press is lost.
// Also per mode: an initiative tracker in two panes, "Remove condition" pressed on Ogre #1 while the other pane's selection redraws it to Ogre #2: no click.
// GitHub #368 (the same scenario): per mode, a REAL Space on the focused + with the same forced redraw, on the saved card (the focus comes back) and on its twin (nothing
// has the focus): counted once, by one click. One negative per mode: the focus moved to the - button before the key comes up, nothing changes. Without the Space
// half of pressCarry.ts both positives per mode are lost.
//
// GitHub #367 appends G-S367 (67 scenarios in all; it sits after G-S342 and before G-S56, which stays last, and runs in the seventh `--only` part): the first + write of a note is held (its `fsPromises.writeFile`
// promise), a second counter is clicked three times, the write is let go, and once Obsidian has drawn the cards again that counter is clicked twice more while its own write is held. Every click is in the note.
// Gates only, no timing: a cell fails if the write was not held or no redraw came between the clicks. Two identical counters, three, and two different counters in one callout, in Reading view and Live
// Preview, and one counter alone in Live Preview. Before the fix the redrawn card starts from the note without the unsaved clicks, and they are lost. Two more cells keep a third save waiting behind
// two slow ones: clicks on the first of two identical counters stay in it while the second one's save of the same number runs (Reading view), and a card replaced twice keeps every click (Live Preview).
// The `inline` cells (both modes) put a line of inline code that starts with three backticks above each of three counters: before its fix the card was moved to and fro for ever and the page froze,
// which the cell reports after the 30 s time limit of a command; the window is then loaded again so that the run goes on.
//
// GitHub #370 appends G-S370 (68 scenarios in all; it sits after G-S367 and before G-S56, which stays last, and runs in the first `--only` part): what is typed or ticked in a `ds-project` / `ds-party` card, with a REAL mouse and real
// keys, is still there when the card is drawn again (draftBoxes.ts): (1) a counter's save in the same callout, then Add logs the typed row, (2) a save from another pane, then Award gives the typed number, (3) Add held over the redraw
// (G-S342's held write), (4) identical plain project blocks, the upper one saved in another pane, (5) Live Preview, typed while the card's own save is on its way. 1-4 in Reading view and Live Preview. Without draftBoxes.ts 1-5 are red.
// (6), (7) guard the other side (green without it): away and back, deleted and put back, and an identical card added elsewhere before the typed one is deleted all give fresh boxes.
//
// GitHub #378 appends G-S378 (69 scenarios in all; it sits after G-S370 and before G-S56, which stays last, and runs in the first `--only` part, the shortest): two identical counters in two identical callouts of an
// embedded or hover-previewed note. Once both read the same, Obsidian hands the lower card's element to the upper block, and a click on it was written into the lower block. (a)-(c): the issue's
// order (lower, upper, upper, lower) in a Reading view embed, a Live Preview embed and a hover preview; (d) the block edit form of the handed card. Each cell proves the element moved and reads the
// note after each step. (e), (f) an embed of one heading, where the handed card was refused every click (GitHub #376): callouts in Reading view, and #376's plain counters in Live Preview.
//
// SC-480 appends G-S73 (53 scenarios before G-S77; it sits after G-S49 and before G-S56, which stays last, and runs in the fifth `--only` part with G-S59 and G-S49): a card write whose pin
// cannot be placed because its block was DELETED from outside is never written into an identical twin. Click + on one of two identical counters (Reading view and Live Preview),
// delete that block from outside at once, then leave the note (the unload flush) or wait out the 400 ms debounce: nothing is written, the note stays as the outside edit left it, and
// exactly one "changed on disk first" Notice shows (a note of its own per trial: card Notices are shown once per note per 5 s). Base: the + lands in the twin and no Notice shows.
// SC-480 r4: a deletion that also makes the neighbour read the same (one outside edit: sync-del-bump), and a block cut and pasted twice (dup-move): nothing written, one Notice too.
// SC-480 r6: swap-solo (a twin-free block swapped with a different block by the outside edit): the click lands in it, no Notice.
// Controls: the same deletion with no twin (one Notice, as before), and the race (the outside edit only MOVES the clicked block, the twin above or below it): the + lands in the clicked block.
//
// Usage: npm run obsidian-lifecycle   (builds the plugin first; all 69 scenarios, about 35 min)
//        npm run obsidian-lifecycle -- --part=3/7        (one of the seven parts in visual-harness/lifecycle-parts.mjs; CI runs one per job)
//        npm run obsidian-lifecycle -- --only=G-S7a,G-S6a   (named scenarios; every argument needs its `=`, a bare `--only` is a usage error)
//        npm run obsidian-lifecycle -- --check-parts     (prints the part table and checks it against SCENARIOS; launches nothing)
//        npm run obsidian-lifecycle -- --obsidian=installed   (the machine's own Obsidian, see below)
// Obsidian: by default the version pinned in visual-harness/obsidian-lifecycle.pin.mjs, fetched through obsidian-launcher into
//        $OBSIDIAN_CACHE (default ${XDG_CACHE_HOME:-~/.cache}/dse-e2e-obsidian, e2e's cache dir) and run with a private HOME, so nothing
//        is read from /usr/bin/obsidian or ~/.config/obsidian and nothing is written to them. `--obsidian=installed` (also selected by
//        setting DSE_LIFECYCLE_BIN or DSE_LIFECYCLE_ASAR) runs /usr/bin/obsidian and the newest ~/.config/obsidian/obsidian-<x.y.z>.asar as before.
//        A bad part table (a scenario in no part, in two, an unknown id, an empty part) or a bad argument is exit 2, before anything starts.
// Env:   XVFB_BIN, DSE_LIFECYCLE_BIN (installed mode; default /usr/bin/obsidian), DSE_LIFECYCLE_ASAR (installed mode), OBSIDIAN_CACHE (pinned mode),
//        DSE_LIFECYCLE_PORT (default: unset = an OS-assigned free CDP port, read back from OUR Obsidian, so two runs never
//        share one - SC-551; a pinned port n still works: it must be free, and our Obsidian must report it, else exit 2),
//        DSE_LIFECYCLE_BUNDLE (dir holding main.js/styles.css/manifest.json; default: this repo)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CdpOwnershipError, clearStaleReport, portInUse, proveCdpOwned, servesBrowser } from '../scripts/cdp-owned.mjs';
import { displayRange, startOwnedXvfb, XvfbSpawnError } from '../scripts/xvfb-owned.mjs';
import { CAPTURE_TIMEOUT_MS, createCommandGate, createFailList, createFailShots, judgeNow, writeFailShots } from './lifecycle-fail-shots.mjs';
import { checkParts, formatPartTable, LIFECYCLE_PARTS, parseLifecycleArgs } from './lifecycle-parts.mjs';
import { obsidianCacheDir } from './obsidian-host-pin.mjs';
import { LIFECYCLE_OBSIDIAN } from './obsidian-lifecycle.pin.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const repo = path.dirname(dir);
// Arguments first: a usage error must exit before the scratch dir below exists.
const CLI = parseLifecycleArgs(process.argv.slice(2), LIFECYCLE_PARTS.length);
if (CLI.errors.length) {
	for (const e of CLI.errors) console.log(`OBSIDIAN-LIFECYCLE environment: usage: ${e}`);
	process.exit(2);
}
// SC-551: unset = port 0 (Chromium picks a free port; we read it back from our own Obsidian). Set = pinned.
const REQUESTED_PORT = process.env.DSE_LIFECYCLE_PORT === undefined ? 0 : Number(process.env.DSE_LIFECYCLE_PORT);
const ONLY = CLI.only ?? (CLI.part ? LIFECYCLE_PARTS[CLI.part.n - 1] : []);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-obsidian-lifecycle-'));
const vault = path.join(work, 'vault');
const udd = path.join(work, 'udd');
const shotsDir = path.join(work, 'shots');
const VAULT_ID = 'dselifecycle0001';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// SC-343 fix round 1 (Important-2/Minor-6): whichever of Xvfb/Obsidian has been spawned SO
// FAR, tracked here the moment spawn() returns — not only once start-up is confirmed — so
// cleanup() can always reach them, from an envFail thrown mid-startup, an unexpected crash,
// or a SIGINT/SIGTERM. `EnvFailure` carries an environment problem through the single
// try/finally in main() (which runs cleanup() unconditionally) instead of calling
// process.exit() directly, which would skip that finally and orphan whatever was running.
let liveXvfb = null;
let liveObsidian = null;
class EnvFailure extends Error {}
const envFail = (msg) => {
	console.log(`OBSIDIAN-LIFECYCLE environment: ${msg}`);
	throw new EnvFailure(msg);
};

/** Best-effort SIGTERM, then SIGKILL if still alive after `killWaitMs`. Safe to call on an
 *  already-exited child (Node reports that via exitCode/signalCode, not a throw). */
async function killProc(child, killWaitMs = 1500) {
	if (!child) return;
	const dead = () => child.exitCode !== null || child.signalCode !== null;
	if (dead()) return;
	try {
		child.kill('SIGTERM');
	} catch {
		/* already gone */
	}
	await sleep(killWaitMs);
	if (!dead()) {
		try {
			child.kill('SIGKILL');
		} catch {
			/* already gone */
		}
	}
}

/** The one cleanup path every exit route funnels through: envFail (via the finally in
 *  main()), an unexpected exception, and SIGINT/SIGTERM all call this, so Xvfb/Obsidian
 *  never outlive a run regardless of where it stopped. */
async function cleanup() {
	await killProc(liveObsidian);
	await killProc(liveXvfb, 500);
}

let shuttingDownOnSignal = false;
async function onSignal(sig) {
	if (shuttingDownOnSignal) return;
	shuttingDownOnSignal = true;
	console.log(`OBSIDIAN-LIFECYCLE environment: received ${sig}, cleaning up`);
	await cleanup();
	process.exit(2);
}
process.once('SIGINT', () => {
	onSignal('SIGINT');
});
process.once('SIGTERM', () => {
	onSignal('SIGTERM');
});

// ------------------------------------------------------------------------- fixtures
const fence = (lang, lines) => ['```' + lang, ...lines, '```'].join('\n');
const COUNTER = (value = 10, name = 'Health') =>
	fence('ds-counter', [`name: ${name}`, `current_value: ${value}`, 'max_value: 20', 'min_value: 0']);

// SC-343 final review (Important-1, gate scenario G-S6u): an unterminated fence — no
// closing ``` at all — whose last block runs to EOF, followed by a trailing newline.
const UNTERMINATED_COUNTER = (value = 10, name = 'Health') =>
	['```ds-counter', `name: ${name}`, `current_value: ${value}`, 'max_value: 20', 'min_value: 0'].join('\n');

const counterLines = (value = 10, name = 'Health') => [`name: ${name}`, `current_value: ${value}`, 'max_value: 20', 'min_value: 0'];

/** SC-481 r4: a counter block inside a blockquote (`head` = the lines above the fence, e.g. a callout header), every line prefixed `> `. */
const QUOTED = (head, value = 5, name = 'Twin') => [...head, '```ds-counter', ...counterLines(value, name), '```'].map((l) => `> ${l}`).join('\n');

/** SC-537: a callout holding two counters, `Twin` 5 then `Other` 3. */
const QUOTED_XY = (head) => [...head, '```ds-counter', ...counterLines(5, 'Twin'), '```', '', '```ds-counter', ...counterLines(3, 'Other'), '```'].map((l) => `> ${l}`).join('\n');
/** SC-537: a callout inside a callout, the counter in the inner one. */
const QUOTED_NESTED = () => ['[!note] Outer', ...['[!tip] Inner', '```ds-counter', ...counterLines(5, 'Twin'), '```'].map((l) => `> ${l}`)].map((l) => `> ${l}`).join('\n');

const FIXTURES = {
	'Lifecycle/twins.md': `# twins\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\nMID\n\n${COUNTER(5, 'Twin')}\n\nBOTTOM\n`,
	// SC-481 (G-S53): identical blocks - a pair, a triplet and a pair of montages. Each scenario resets its own note.
	'Lifecycle/twin-pair.md': `# twin pair\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\nMID\n\n${COUNTER(5, 'Twin')}\n\nBOTTOM\n`,
	'Lifecycle/twin-triplets.md': `# twin triplets\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\nM1\n\n${COUNTER(5, 'Twin')}\n\nM2\n\n${COUNTER(5, 'Twin')}\n\nBOTTOM\n`,
	// SC-481 r4: the same twins inside a callout and inside a plain blockquote (Reading view hands such a block the whole quote as its section).
	'Lifecycle/twin-callouts.md': `# twin callouts\n\nTOP\n\n${QUOTED(['[!note] Camp'])}\n\nMID\n\n${QUOTED(['[!note] Camp'])}\n\nBOTTOM\n`,
	// SC-537 (G-S57): the same callout twins in Live Preview - three of them, two blocks per callout (Twin 5 + Other 3), and a callout nested in a callout.
	'Lifecycle/twin-callouts-3.md': `# twin callouts 3\n\nTOP\n\n${QUOTED(['[!note] Camp'])}\n\nM1\n\n${QUOTED(['[!note] Camp'])}\n\nM2\n\n${QUOTED(['[!note] Camp'])}\n\nBOTTOM\n`,
	'Lifecycle/twin-callouts-xy.md': `# twin callouts xy\n\nTOP\n\n${QUOTED_XY(['[!note] Camp'])}\n\nMID\n\n${QUOTED_XY(['[!note] Camp'])}\n\nBOTTOM\n`,
	'Lifecycle/twin-callouts-nested.md': `# twin callouts nested\n\nTOP\n\n${QUOTED_NESTED()}\n\nMID\n\n${QUOTED_NESTED()}\n\nBOTTOM\n`,
	// SC-537 r4: the twin callouts far apart (the lower one is off screen when the upper one is written).
	'Lifecycle/twin-callouts-far.md': `# twin callouts far\n\nTOP\n\n${QUOTED(['[!note] Camp'])}\n\n${Array.from({ length: 150 }, (_, i) => `Paragraph between ${i}.`).join('\n\n')}\n\n${QUOTED(['[!note] Camp'])}\n\nBOTTOM\n`,
	// SC-544 (G-S61): four callout twins, and three callouts of two counters each (blocks X0 Y0 X1 Y1 X2 Y2 = 5 3 5 3 5 3).
	'Lifecycle/twin-callouts-4.md': `# twin callouts 4\n\nTOP\n\n${QUOTED(['[!note] Camp'])}\n\nM1\n\n${QUOTED(['[!note] Camp'])}\n\nM2\n\n${QUOTED(['[!note] Camp'])}\n\nM3\n\n${QUOTED(['[!note] Camp'])}\n\nBOTTOM\n`,
	'Lifecycle/twin-callouts-xy3.md': `# twin callouts xy3\n\nTOP\n\n${QUOTED_XY(['[!note] Camp'])}\n\nM1\n\n${QUOTED_XY(['[!note] Camp'])}\n\nM2\n\n${QUOTED_XY(['[!note] Camp'])}\n\nBOTTOM\n`,
	'Lifecycle/twin-quotes.md': `# twin quotes\n\nTOP\n\n${QUOTED([])}\n\nMID\n\n${QUOTED([])}\n\nBOTTOM\n`,
	'Lifecycle/twin-montage.md': `# twin montage\n\nTOP\n\n${fence('ds-montage', ['title: Twin', 'rounds: 3', 'participants:', '  - name: Kira', 'current_round: 1'])}\n\nMID\n\n${fence('ds-montage', ['title: Twin', 'rounds: 3', 'participants:', '  - name: Kira', 'current_round: 1'])}\n\nBOTTOM\n`,
	'Lifecycle/counter.md': `# counter\n\nABOVE\n\n${COUNTER(10)}\n\nBELOW\n`,
	'Lifecycle/other.md': '# other\n\nJust another note.\n',
	'Lifecycle/stamina.md': `# stamina\n\nABOVE\n\n${fence('ds-stamina-bar', ['max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5'])}\n\nBELOW\n`,
	// SC-498's own note: G-S32 (which runs before it) leaves its block collapsed for the session, and a collapsed bar is not a tab stop.
	'Lifecycle/stamina-keyboard.md': `# stamina keyboard\n\nABOVE\n\n${fence('ds-stamina-bar', ['max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5'])}\n\nBELOW\n`,
	'Lifecycle/unterminated.md': `# unterminated\n\nABOVE\n\n${UNTERMINATED_COUNTER(10)}\n`,
	// SC-477: the same note with a longer tail (two blank lines) and as a CRLF note - G-S6u (navigate away) and
	// G-S28 (stay on the note) both prove the tail survives the write byte for byte.
	'Lifecycle/unterminated-lf3.md': `# unterminated\n\nABOVE\n\n${UNTERMINATED_COUNTER(10)}\n\n\n`,
	'Lifecycle/unterminated-crlf.md': `# unterminated\n\nABOVE\n\n${UNTERMINATED_COUNTER(10)}\n`.replace(/\n/g, '\r\n'),
};
const UNTERMINATED_NOTES = ['Lifecycle/unterminated.md', 'Lifecycle/unterminated-lf3.md', 'Lifecycle/unterminated-crlf.md'];

/**
 * SC-477: click + on an unterminated-fence note and check the write kept the note's tail. `leave` = navigate away
 * before the flush (the durable path, G-S6u); otherwise stay on the note (the in-place path, G-S28). The note must end
 * with the close fence followed by exactly the bytes that ended the fixture (its trailing newline(s), CRLF included).
 */
async function unterminatedTailCase(t, rel, leave) {
	await t.open(rel);
	await t.reset(rel);
	const m = await t.mark();
	await t.clickIncrease(0);
	if (leave) {
		await t.sleep(30);
		await t.open('Lifecycle/other.md');
	}
	await t.sleep(1500);
	const text = t.read(rel);
	const tail = FIXTURES[rel].match(/\s*$/)[0];
	t.expect(t.counterValues(rel)[0] === 11, `${rel}: expected 11, got ${t.counterValues(rel)[0]}`);
	t.expect(t.integrity(rel).ok, `${rel}: note integrity: ${JSON.stringify(t.integrity(rel))}`);
	t.expect(text.trimEnd().endsWith('```'), `${rel}: fence was not closed`);
	t.expect(text.endsWith('```' + tail), `${rel}: trailing newline(s) not kept: want the note to end ${JSON.stringify('```' + tail)}, got ${JSON.stringify(text.slice(-24))}`);
	t.expect((await t.noticesSince(m)).length === 0, `${rel}: unexpected Notice`);
	t.expect((await t.errorsSince(m)).length === 0, `${rel}: errors: ${JSON.stringify(await t.errorsSince(m))}`);
}

// SC-540 (G-S62): a callout holding body text + a counter (Twin 5), and a plain counter (Plain 5) below it; a foldable callout; a callout holding a feature
// whose effect links to another note.
const GS62_FILL = (n, tag) => Array.from({ length: n }, (_, i) => `${tag} filler ${i}.`).join('\n\n');
const GS62_INIT = ['```ds-initiative', 'heroes:', '  - name: "Alice Alpha"', '    max_stamina: 30', 'enemy_groups: []', 'malice:', '  value: 1', '```'];
const GS62_LINK_FEATURE = ['```ds-feature', 'type: feature', 'feature_type: ability', 'name: Link Strike', 'effects:', '  - name: Effect', '    effect: |-', '      See [[Lifecycle/other]] for more.', '```'];
Object.assign(FIXTURES, {
	'Lifecycle/callout-click.md': `# callout click\n\nTOP\n\n${GS62_FILL(14, 'A')}\n\n${QUOTED(['[!note] Camp', 'Callout body text'])}\n\n${GS62_FILL(14, 'B')}\n\n${COUNTER(5, 'Plain')}\n\n${GS62_FILL(14, 'C')}\n`,
	'Lifecycle/callout-fold.md': `# callout fold\n\nTOP\n\n${GS62_FILL(14, 'A')}\n\n${QUOTED(['[!note]- Folded', 'Folded body text'])}\n\n${GS62_FILL(14, 'B')}\n`,
	'Lifecycle/callout-link.md': `# callout link\n\nTOP\n\n${GS62_FILL(14, 'A')}\n\n${['[!note] Linked', 'Linked body text', ...GS62_LINK_FEATURE].map((l) => `> ${l}`).join('\n')}\n\n${GS62_FILL(14, 'B')}\n`,
	// SC-540 r3: an initiative tracker (its Advance round button rebuilds the whole card inside the click) in a callout, and in a note that an LP host embeds.
	'Lifecycle/callout-init.md': `# callout init\n\nTOP\n\n${GS62_FILL(10, 'A')}\n\n${['[!note] Init', 'Init body text', ...GS62_INIT].map((l) => `> ${l}`).join('\n')}\n\n${GS62_FILL(14, 'B')}\n`,
	'Lifecycle/callout-init-src.md': `# callout init src\n\nSRC-TOP\n\n${GS62_INIT.join('\n')}\n\nSRC-BOTTOM\n`,
	'Lifecycle/callout-init-host.md': `# callout init host\n\nTOP\n\n${GS62_FILL(14, 'A')}\n\n![[Lifecycle/callout-init-src]]\n\n${GS62_FILL(14, 'B')}\n`,
});

// SC-545 (G-S63): a counter in a callout; a counter in a note that an LP host embeds; a stamina bar in a callout; a callout in the middle of a tall note; a callout
// counter next to a plain counter. (The twin callouts of G-S53/G-S57, `twin-callouts.md`, are reused.)
const GS63_STAMINA = ['```ds-stamina-bar', 'max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5', '```'];
Object.assign(FIXTURES, {
	'Lifecycle/replug-callout.md': `# replug callout\n\nTOP\n\n${QUOTED(['[!note] Camp'], 5, 'Solo')}\n\nBOTTOM\n`,
	'Lifecycle/replug-embed-src.md': `# replug embed src\n\n${COUNTER(5, 'Solo')}\n`,
	'Lifecycle/replug-embed-host.md': `# replug embed host\n\nTOP\n\n![[Lifecycle/replug-embed-src]]\n\nBOTTOM\n`,
	'Lifecycle/replug-stamina.md': `# replug stamina\n\nTOP\n\n${['[!note] Bar', ...GS63_STAMINA].map((l) => `> ${l}`).join('\n')}\n\nBOTTOM\n`,
	'Lifecycle/replug-mid.md': `# replug mid\n\nTOP\n\n${GS62_FILL(60, 'Above')}\n\n${QUOTED(['[!note] Camp'], 5, 'Solo')}\n\n${GS62_FILL(100, 'Below')}\n\nBOTTOM\n`,
	// (h): a callout at the top of a note with 200 paragraphs below it: scrolled to the end, CodeMirror takes its widget out of the document.
	'Lifecycle/replug-far.md': `# replug far\n\nTOP\n\n${QUOTED(['[!note] Camp'], 5, 'Solo')}\n\n${GS62_FILL(200, 'Below')}\n\nBOTTOM\n`,
	'Lifecycle/replug-mixed.md': `# replug mixed\n\nTOP\n\n${QUOTED(['[!note] Camp'], 5, 'Solo')}\n\nMID\n\n${COUNTER(3, 'Plain')}\n\nBOTTOM\n`,
});

// SC-340 (Task 8) fixtures: the adoption scenarios (G-S1..G-S8) below.
const HERO = (name) => [`  - name: "${name}"`, '    max_stamina: 30'];
const INIT = (name) => fence('ds-initiative', ['heroes:', ...HERO(name), 'enemy_groups: []', 'malice:', '  value: 1']);
Object.assign(FIXTURES, {
	'Lifecycle/tracker.md': `# tracker\n\nABOVE\n\n${fence('ds-initiative', [
		'heroes:', ...HERO('Alice Alpha'), ...HERO('Bob Beta'),
		'enemy_groups:', '  - name: "Goblin Squad"', '    is_squad: true', '    creatures:',
		'      - name: "Goblin"', '        max_stamina: 4', '        amount: 3', '        squad_role: minion',
		'        instances:', '          - id: 1', '            conditions: [bleeding, dazed, slowed]',
		'          - id: 2', '            conditions: [frightened, grabbed]', '          - id: 3', '            conditions: []',
		'      - name: "Goblin Captain"', '        max_stamina: 40', '        amount: 1', '        squad_role: captain',
		'malice:', '  value: 3',
	])}\n\nBELOW\n`,
	'Lifecycle/ogres.md': `# ogres\n\nABOVE\n\n${fence('ds-initiative', [
		'heroes:', ...HERO('Alice Alpha'), 'enemy_groups:', '  - name: "Ogres"', '    creatures:',
		'      - name: "Ogre"', '        max_stamina: 60', '        amount: 3', 'malice:', '  value: 3',
	])}\n\nBELOW\n`,
	// SC-377 R1F2: a tracker AND another element in one note (click-away across elements).
	'Lifecycle/multi.md': `# multi\n\nABOVE\n\n${fence('ds-initiative', [
		'heroes:', ...HERO('Alice Alpha'), 'enemy_groups: []', 'malice:', '  value: 1',
	])}\n\nMIDDLE\n\n${COUNTER(10, 'Health')}\n\nBELOW\n`,
	'Lifecycle/B.md': `# B\n\nB-TOP\n\n${INIT('Embed Eve')}\n\nB-BOTTOM\n`,
	'Lifecycle/A.md': '# A\n\nA-TOP\n\n![[B]]\n\nA-BOTTOM\n',
	'Lifecycle/tall.md': `# tall\n\n${Array.from({ length: 30 }, (_, i) => `PRE filler ${i}.`).join('\n\n')}\n\n${fence('ds-initiative', ['heroes:', ...Array.from({ length: 25 }, (_, i) => HERO(`Hero ${String(i + 1).padStart(2, '0')}`)).flat(), 'enemy_groups: []', 'malice:', '  value: 1'])}\n\n${Array.from({ length: 30 }, (_, i) => `POST filler ${i}.`).join('\n\n')}\n`,
	'Lifecycle/party.md': `# party\n\n${fence('ds-party', ['members:', '  - name: Kira', '    level: 3', '    hero_ref: "```ds-counter\\nname: Nested\\ncurrent_value: 1\\nmax_value: 5\\nmin_value: 0\\n```"', 'party:', '  hero_tokens: 2'])}\n`,
	'Lifecycle/hoverhost.md': '# hover host\n\nSee [[counter]] here.\n',
	// SC-453: an all-CRLF note (written to disk as CRLF bytes) with one counter between ABOVE and BELOW.
	'Lifecycle/crlf.md': `# crlf\n\nABOVE\n\n${COUNTER(10)}\n\nBELOW\n`.replace(/\n/g, '\r\n'),
	// SC-460: a lone CR above (and below) the block - the note is LF, CRLF, or has two blocks with one between them.
	'Lifecycle/straycr-lf.md': `# stray\n\nA\rB\n\n${COUNTER(10)}\n\nBELOW\rX\n`,
	'Lifecycle/straycr-crlf.md': `# stray\n\nA\rB\n\n${COUNTER(10)}\n\nBELOW\rX\n`.replace(/\n/g, '\r\n'),
	'Lifecycle/straycr-cronly.md': `# stray\n\nA\n\n${COUNTER(10)}\n\nBELOW\n`.replace(/\n/g, '\r'), // SC-460 review MEDIUM-1: ONLY lone CRs
	'Lifecycle/straycr-twins.md': `# stray\n\nA\rB\n\n${COUNTER(10, 'One')}\n\nMID\rDLE\n\n${COUNTER(10, 'Two')}\n\nEND\n`,
	// SC-455: a counter inside a callout (text above and below it) and inside a callout nested in a callout.
	'Lifecycle/callout.md': `# callout\n\nABOVE\n\n${['[!note] Camp', 'text above', ...COUNTER(10).split('\n'), 'text below'].map((l) => `> ${l}`).join('\n')}\n\nBELOW\n`,
	'Lifecycle/nested.md': `# nested\n\nABOVE\n\n> [!note] Outer\n> outer text\n${['[!tip] Inner', ...COUNTER(10).split('\n'), 'inner below'].map((l) => `> > ${l}`).join('\n')}\n> outer below\n\nBELOW\n`,
	// SC-326: TWO 20-round montage blocks in one note (wider than any pane, even at fine pointer). A: three
	// heroes, current round 10 (live sockets in the MIDDLE of the board). B: two heroes, current round 20 (live
	// sockets at the far right). Distinct titles, so the blocks are not identical twins.
	'Lifecycle/montage.md': `# montage\n\nABOVE\n\n${fence('ds-montage', ['title: March A', 'rounds: 20', 'success_limit: 40', 'failure_limit: 30', 'participants:', '  - name: Kira', '  - name: Bram', '  - name: Osric', 'current_round: 10'])}\n\nMIDDLE\n\n${fence('ds-montage', ['title: March B', 'rounds: 20', 'success_limit: 12', 'failure_limit: 6', 'participants:', '  - name: Yenna', '  - name: Talin', 'current_round: 20'])}\n\nBELOW\n`,
	// SC-457: whitespace between the backticks and the language. Obsidian renders every one of these as the block.
	'Lifecycle/spaced-one.md': `# spaced\n\nTOP\n\n${fence(' ds-counter', counterLines(10))}\n\nBELOW\n`,
	'Lifecycle/spaced-three.md': `# spaced\n\nTOP\n\n${fence('   ds-counter', counterLines(10))}\n\nBELOW\n`,
	'Lifecycle/spaced-tab.md': `# spaced\n\nTOP\n\n${fence('\tds-counter', counterLines(10))}\n\nBELOW\n`,
	'Lifecycle/spaced-extra.md': `# spaced\n\nTOP\n\n${fence(' ds-counter  extra', counterLines(10))}\n\nBELOW\n`,
	'Lifecycle/spaced-crlf.md': `# spaced\n\nTOP\n\n${fence(' ds-counter', counterLines(10))}\n\nBELOW\n`.replace(/\n/g, '\r\n'),
	'Lifecycle/spaced-straycr.md': `# spaced\n\nA\rB\n\nTOP\n\n${fence(' ds-counter', counterLines(10))}\n\nBELOW\rX\n`,
	// a spaced block and an unspaced one with the SAME body: a write for one must never land in the other.
	'Lifecycle/spaced-twins.md': `# twins\n\nTOP\n\n${fence(' ds-counter', counterLines(5, 'Twin'))}\n\nMID\n\n${fence('ds-counter', counterLines(5, 'Twin'))}\n\nBOTTOM\n`,
});
// SC-479: a 25-hero tracker note embedded in a host note that is (almost) only that embed. Parked at its end, the host
// lost its position on every write that redrew the embed (measured, 1.15.0: scrollTop 2887 -> 0).
Object.assign(FIXTURES, {
	'Lifecycle/embtracker.md': `# embtracker\n\nS-TOP\n\n${fence('ds-initiative', ['heroes:', ...Array.from({ length: 25 }, (_, i) => HERO(`Hero ${String(i + 1).padStart(2, '0')}`)).flat(), 'enemy_groups: []', 'malice:', '  value: 1'])}\n\nS-BOTTOM\n`,
	'Lifecycle/embhost.md': '# embhost\n\nC-TOP\n\n![[embtracker]]\n\nC-BOTTOM\n',
	// A tall host: 30 paragraphs above and 150 below the embed (the reader parked just below the embed has the embed and text above the viewport that can change height).
	// (f): B = a 20-hero tracker followed by 25 paragraphs (the embed is 3602 px, under the 4000 px cap), embedded in a tall host: a reader can be parked INSIDE the embed, below its tracker.
	'Lifecycle/embtrackerlong.md': `# embtrackerlong\n\nI-TOP\n\n${fence('ds-initiative', ['heroes:', ...Array.from({ length: 20 }, (_, i) => HERO(`Hero ${String(i + 1).padStart(2, '0')}`)).flat(), 'enemy_groups: []', 'malice:', '  value: 1'])}\n\n${Array.from({ length: 25 }, (_, i) => `I-POST filler ${i}.`).join('\n\n')}\n`,
	'Lifecycle/embhostinside.md': `# embhostinside\n\n${Array.from({ length: 30 }, (_, i) => `H-PRE filler ${i}.`).join('\n\n')}\n\n![[embtrackerlong]]\n\n${Array.from({ length: 80 }, (_, i) => `H-POST filler ${i}.`).join('\n\n')}\n`,
	'Lifecycle/embhosttall.md': `# embhosttall\n\n${Array.from({ length: 30 }, (_, i) => `T-PRE filler ${i}.`).join('\n\n')}\n\n![[embtracker]]\n\n${Array.from({ length: 150 }, (_, i) => `T-POST filler ${i}.`).join('\n\n')}\n`,
});
// SC-522: a Live Preview host whose embed of a 25-hero tracker note sits near the host's end (parked at the end the host lost its position
// on every write that redrew the embed: 6800 -> 3745), and a tall host with the embed in the middle (parked below it, the text moved 69 px).
Object.assign(FIXTURES, {
	'Lifecycle/lpembtracker.md': `# lpembtracker\n\nS-TOP\n\n${fence('ds-initiative', ['heroes:', ...Array.from({ length: 25 }, (_, i) => HERO(`Hero ${String(i + 1).padStart(2, '0')}`)).flat(), 'enemy_groups: []', 'malice:', '  value: 1'])}\n\nS-BOTTOM\n`,
	'Lifecycle/lpembhostend.md': `# lpembhostend\n\n${Array.from({ length: 80 }, (_, i) => `E-PRE filler ${i}.`).join('\n\n')}\n\n![[lpembtracker]]\n\nE-END 1.\n\nE-END 2.\n\nE-END 3.\n`,
	'Lifecycle/lpembtwo.md': `# lpembtwo\n\nW-TOP\n\n${fence('ds-initiative', ['heroes:', ...Array.from({ length: 12 }, (_, i) => HERO(`First ${String(i + 1).padStart(2, '0')}`)).flat(), 'enemy_groups: []', 'malice:', '  value: 1'])}\n\nW-MID\n\n${fence('ds-initiative', ['heroes:', ...Array.from({ length: 12 }, (_, i) => HERO(`Second ${String(i + 1).padStart(2, '0')}`)).flat(), 'enemy_groups: []', 'malice:', '  value: 1'])}\n\nW-BOTTOM\n`,
	'Lifecycle/lpembhosttwo.md': `# lpembhosttwo\n\n${Array.from({ length: 80 }, (_, i) => `E-PRE filler ${i}.`).join('\n\n')}\n\n![[lpembtwo]]\n\nE-END 1.\n\nE-END 2.\n\nE-END 3.\n`,
	// SC-472 (G-S59 (c)): a short lead, one 25-hero tracker, a long tail - the reader scrolls far enough that Obsidian takes the tracker's section out of the document.
	'Lifecycle/pin-virt.md': `# pin virt\n\n${Array.from({ length: 10 }, (_, i) => `VPRE filler ${i}.`).join('\n\n')}\n\n${fence('ds-initiative', ['heroes:', ...Array.from({ length: 25 }, (_, i) => HERO(`Hero ${String(i + 1).padStart(2, '0')}`)).flat(), 'enemy_groups: []', 'malice:', '  value: 1'])}\n\n${Array.from({ length: 110 }, (_, i) => `VPOST filler ${i}.`).join('\n\n')}\n`,
	// SC-472 r6 (G-S59 (c), two trackers): the reader scrolls from the first tracker to the second during the late redraw of the first.
	'Lifecycle/pin-virt2.md': `# pin virt two\n\n${Array.from({ length: 10 }, (_, i) => `TPRE filler ${i}.`).join('\n\n')}\n\n${fence('ds-initiative', ['heroes:', ...Array.from({ length: 25 }, (_, i) => HERO(`Hero ${String(i + 1).padStart(2, '0')}`)).flat(), 'enemy_groups: []', 'malice:', '  value: 1'])}\n\n${Array.from({ length: 80 }, (_, i) => `TMID filler ${i}.`).join('\n\n')}\n\n${fence('ds-initiative', ['heroes:', ...Array.from({ length: 25 }, (_, i) => HERO(`Second ${String(i + 1).padStart(2, '0')}`)).flat(), 'enemy_groups: []', 'malice:', '  value: 5'])}\n\n${Array.from({ length: 20 }, (_, i) => `TEND filler ${i}.`).join('\n\n')}\n`,
	'Lifecycle/lpembhosttall.md': `# lpembhosttall\n\n${Array.from({ length: 80 }, (_, i) => `L-PRE filler ${i}.`).join('\n\n')}\n\n![[lpembtracker]]\n\n${Array.from({ length: 80 }, (_, i) => `L-POST filler ${i}.`).join('\n\n')}\n`,
});
// SC-487: a zero-width space right after the name. Live Preview ends the name there and renders the block; Reading view shows plain code.
const ZWSP = String.fromCharCode(0x200b);
// SC-502: a note per element for the Live Preview chrome-panel click scenario (G-S44). The line directly above each fence is text,
// so the panel's overhang sits over a real editor line; the last line is where the cursor is parked.
Object.assign(FIXTURES, {
	'Lifecycle/stamina-lp.md': `# stamina lp\n\nABOVE TEXT LINE\n${fence('ds-stamina-bar', ['max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5'])}\n\nBELOW\n`,
	'Lifecycle/counter-lp.md': `# counter lp\n\nABOVE TEXT LINE\n${COUNTER(10)}\n\nBELOW\n`,
	'Lifecycle/feature-lp.md': `# feature lp\n\nABOVE TEXT LINE\n${fence('ds-feature', ['type: feature', 'feature_type: ability', 'name: Coverage Strike', 'cost: 5 Malice', 'usage: Main action', 'distance: Melee 1', 'target: One creature'])}\n\nBELOW\n`,
	'Lifecycle/statblock-lp.md': `# statblock lp\n\nABOVE TEXT LINE\n${fence('ds-statblock', ['type: statblock', 'name: Bare Creature', 'stamina: "10"'])}\n\nBELOW\n`,
});
// SC-533 (G-S54): framed blocks below the first screen. The three kinds that sit on a visible frame (statblock, stamina bar, tracker), a few
// paragraphs apart near the top and again after a long stretch of text.
const GS54_SB = (name) => fence('ds-statblock', ['type: statblock', `name: ${name}`, 'stamina: "10"']);
const GS54_FILL = (word, n) => Array.from({ length: n }, (_, i) => `${word} filler ${i}.`).join('\n\n');
const GS54_BARS = [
	fence('ds-stamina-bar', ['max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5']),
	fence('ds-stamina-bar', ['max_stamina: 24', 'current_stamina: 7', 'temp_stamina: 0']),
];
Object.assign(FIXTURES, {
	'Lifecycle/chrome-frame.md':
		[
			'# chrome frame', 'TOP', GS54_SB('SB One'), 'P1', GS54_SB('SB Two'), 'P2', GS54_SB('SB Three'), GS54_BARS[0], INIT('Init Ida'),
			GS54_SB('SB Four'), GS54_FILL('MID', 120), GS54_SB('SB Five'), INIT('Init Two'), GS54_SB('SB Six'), GS54_BARS[1], GS54_FILL('END', 40),
		].join('\n\n') + '\n',
});
// SC-520: the same blocks as the FIRST thing inside a `> [!note]` callout (G-S49), a foldable one (`+` = open), and a control with
// text above the block inside the callout. ABOVE TEXT LINE above the callout keeps the callout's own top edge away from the title bar.
const WIDE_COLS = Array.from({ length: 14 }, (_, i) => `HeadingColumn${String(i + 1).padStart(2, '0')}xxxxxxxxxx`);
const WIDE_TABLE = [`| ${WIDE_COLS.join(' | ')} |`, `|${WIDE_COLS.map(() => '---').join('|')}|`, `| ${WIDE_COLS.map((c) => c.replace('HeadingColumn', 'CellContent')).join(' | ')} |`].join('\n');
const quoted = (text) => text.split('\n').map((l) => '> ' + l).join('\n');
const calloutNote = (name, head, body) => `# ${name}\n\nABOVE TEXT LINE\n\n${quoted(head + '\n' + body)}\n\nBELOW\n`;
Object.assign(FIXTURES, {
	'Lifecycle/callout-stamina-lp.md': calloutNote('callout stamina', '[!note] Callout title', fence('ds-stamina-bar', ['max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5'])),
	'Lifecycle/callout-fold-lp.md': calloutNote('callout fold', '[!note]+ Foldable callout', fence('ds-stamina-bar', ['max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5'])),
	'Lifecycle/callout-counter-lp.md': calloutNote('callout counter', '[!note]', COUNTER(10)),
	'Lifecycle/callout-feature-lp.md': calloutNote('callout feature', '[!note]', fence('ds-feature', ['type: feature', 'feature_type: ability', 'name: Coverage Strike', 'cost: 5 Malice', 'usage: Main action', 'distance: Melee 1', 'target: One creature'])),
	'Lifecycle/callout-statblock-lp.md': calloutNote('callout statblock', '[!note]', fence('ds-statblock', ['type: statblock', 'name: Bare Creature', 'stamina: "10"'])),
	// SC-520 r2: a stamina bar first in the callout, then a table far wider than the callout (14 columns of one unbreakable word each). Obsidian scrolls such a
	// callout sideways; a chrome block must not take that away from the table (the second note: the block is second, nothing changes there).
	'Lifecycle/callout-wide-lp.md': calloutNote('callout wide', '[!note] Wide callout', fence('ds-stamina-bar', ['max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5']) + '\n\n' + WIDE_TABLE),
	'Lifecycle/callout-wide-second-lp.md': calloutNote('callout wide second', '[!note] Wide callout\ntext above the block', fence('ds-stamina-bar', ['max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5']) + '\n\n' + WIDE_TABLE),
	'Lifecycle/callout-second-lp.md': calloutNote('callout second', '[!note] Callout title\ntext above the block', fence('ds-stamina-bar', ['max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5'])),
});
Object.assign(FIXTURES, {
	'Lifecycle/zwsp.md': `# zwsp\n\nTOP\n\n${fence('ds-counter' + ZWSP, counterLines(10))}\n\nBELOW\n`,
});
// SC-509 (G-S40): the block edit form's Save. One note per element kind (raw box and typed fields) plus the sidebar's.
Object.assign(FIXTURES, {
	'Lifecycle/form-save-montage.md': `# form save montage\n\nABOVE\n\n${fence('ds-montage', ['title: The Heist'])}\n\nBELOW\n`,
	'Lifecycle/form-save-counter.md': `# form save counter\n\nABOVE\n\n${COUNTER(3, 'Health')}\n\nBELOW\n`,
	'Lifecycle/form-save-stamina.md': `# form save stamina\n\nABOVE\n\n${fence('ds-stamina-bar', ['max_stamina: 20', 'current_stamina: 15'])}\n\nBELOW\n`,
	// SC-518 r3: a tall note with the card well below the top, so a keyboard Save can be checked not to move the reading position.
	'Lifecycle/form-save-tall.md': `# form save tall\n\n${Array.from({ length: 70 }, (_, i) => `Filler above ${i + 1}.`).join('\n\n')}\n\n${fence('ds-montage', ['title: The Heist'])}\n\n${Array.from({ length: 70 }, (_, i) => `Filler below ${i + 1}.`).join('\n\n')}\n`,
	'Lifecycle/form-save-sidebar.md': `# form save sidebar\n\nABOVE\n\n${fence('ds-montage', ['title: The Heist'])}\n\nBELOW\n`,
});

// SC-519 (G-S45): a counter whose in-card write is held while the block edit form is opened; the sidebar's pinned copy.
Object.assign(FIXTURES, {
	'Lifecycle/form-stale-counter.md': `# form stale counter\n\nABOVE\n\n${COUNTER(3, 'Health')}\n\nBELOW\n`,
	'Lifecycle/form-stale-sidebar.md': `# form stale sidebar\n\nABOVE\n\n${COUNTER(3, 'Health')}\n\nBELOW\n`,
});

// SC-552 (G-S64): a closed counter and, below it, a counter whose fence never closes (identical bodies).
Object.assign(FIXTURES, {
	'Lifecycle/form-pin-unterminated.md': `# form pin unterminated\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\nMID\n\n${UNTERMINATED_COUNTER(5, 'Twin')}\n`,
	// SC-556 (G-S64 (w)): three plain twins with prose between them, a note of its own (a dropped write's Notice is shown once per note per 5 s, so (v) and (w) need two notes).
	'Lifecycle/form-strict-triplets.md': `# form strict triplets\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\nM1\n\n${COUNTER(5, 'Twin')}\n\nM2\n\n${COUNTER(5, 'Twin')}\n\nBOTTOM\n`,
});

// SC-556 (G-S64 (x)-(z)): a long source note (300 paragraphs on each side of the embedded section, and an identical counter above the section
// that is NOT embedded) and a note that embeds only its `## Tracker` section.
{
	const fill = (n, p) => Array.from({ length: n }, (_, i) => `${p} ${i}`).join('\n\n');
	Object.assign(FIXTURES, {
		'Lifecycle/gs64-emb-src.md': `# gs64 emb src\n\n${COUNTER(5, 'Twin')}\n\n${fill(300, 'above')}\n\n## Tracker\n\n${COUNTER(5, 'Twin')}\n\n## After\n\n${fill(300, 'below')}\n`,
		'Lifecycle/gs64-emb-host.md': `# gs64 emb host\n\n![[gs64-emb-src#Tracker]]\n\nafter\n`,
		// a block embed (`![[note#^id]]`) of the LOWER of two identical counters in a short note
		'Lifecycle/gs64-embb-src.md': `# gs64 embb src\n\n${COUNTER(5, 'Twin')}\n\nmid\n\n${COUNTER(5, 'Twin')}\n^gs64blk\n\nend\n`,
		'Lifecycle/gs64-embb-host.md': `# gs64 embb host\n\n![[gs64-embb-src#^gs64blk]]\n\nafter\n`,
		// a note with a LINK to that block (not an embed): Ctrl-hover opens a preview of the block, whose card is drawn under `.popover.hover-popover > .markdown-embed` (no `src`)
		'Lifecycle/gs64-hov-host.md': `# gs64 hov host\n\nsee [[gs64-embb-src#^gs64blk]]\n`,
	});
}

// SC-584 (G-S64 (zk)-(zn), (xc)-(zc)): hover previews opened right after a + on their card (a short note with ONE counter; a long note with a different counter above its `## Tracker`;
// a short note whose upper counter already holds, in the order the plugin writes its keys (a + re-serializes the block that way), the body the lower one gets from the +), and a block
// embed of a CALLOUT that has text after its counter and an identical callout above it (its `^id` stands after a blank line, under the callout's last line, not under the counter's fence).
{
	const fillN = (n, p) => Array.from({ length: n }, (_, i) => `${p} ${i}`).join('\n\n');
	const CAL_AFTER = (value, name) => `${QUOTED(['[!note] Camp'], value, name)}\n> after text`;
	Object.assign(FIXTURES, {
		'Lifecycle/gs584-hov-short.md': `# gs584 hov short\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\nEND\n`,
		'Lifecycle/gs584-hov-short-host.md': `# gs584 hov short host\n\nsee [[gs584-hov-short]]\n`,
		// a long note whose `## Tracker` is hovered; the counter above it holds another value, so it is no twin of the Tracker's before or after the +
		'Lifecycle/gs584-hov-head-src.md': `# gs584 hov head src\n\n${COUNTER(3, 'Twin')}\n\n${fillN(120, 'above')}\n\n## Tracker\n\n${COUNTER(5, 'Twin')}\n\n## After\n\n${fillN(120, 'below')}\n`,
		'Lifecycle/gs584-hov-head-host.md': `# gs584 hov head host\n\nsee [[gs584-hov-head-src#Tracker]]\n`,
		// the upper counter already holds 6, its keys in the plugin's own order: after the + on the lower one (re-serialized in that order) both blocks read the same
		'Lifecycle/gs584-hov-twin.md': `# gs584 hov twin\n\nTOP\n\n${fence('ds-counter', ['max_value: 20', 'current_value: 6', 'min_value: 0', 'name: Twin'])}\n\nGAP\n\n${COUNTER(5, 'Twin')}\n\nBOTTOM\n`,
		'Lifecycle/gs584-hov-twin-host.md': `# gs584 hov twin host\n\nsee [[gs584-hov-twin]]\n`,
		'Lifecycle/gs584-cal-src.md': `# gs584 cal src\n\nTOP\n\n${CAL_AFTER(5, 'Twin')}\n\nmid\n\n${CAL_AFTER(5, 'Twin')}\n\n^gs584cal\n\nend\n`,
		'Lifecycle/gs584-cal-host.md': `# gs584 cal host\n\n![[gs584-cal-src#^gs584cal]]\n\nafter\n`,
	});
}

// SC-584 r5 (G-S77): a callout holding two counters, the upper already in the order the plugin writes its keys (a + re-serializes the block that way) with the value the + gives the lower one; the
// lower one is the fixture's own order, value 5. Embedded as a block (the `^id` stands under the callout after a blank line) and by its `## Tracker` heading.
{
	const CAL2 = () => [
		'> [!note] Camp',
		...['```ds-counter', 'max_value: 20', 'current_value: 6', 'min_value: 0', 'name: Twin', '```'].map((l) => `> ${l}`),
		'> mid',
		...['```ds-counter', 'name: Twin', 'current_value: 5', 'max_value: 20', 'min_value: 0', '```'].map((l) => `> ${l}`),
	].join('\n');
	// SC-595 (G-S83): a note with one counter (the form's block), its host that links to it, a stamina bar note and its host, the tracker's host.
	Object.assign(FIXTURES, {
		'Lifecycle/gs83-src.md': `# gs83 src\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\nBOTTOM\n`,
		'Lifecycle/gs83-host.md': `# gs83 host\n\nsee [[gs83-src]] here\n\nfiller one\n\nfiller two\n`,
		'Lifecycle/gs83-stam.md': `# gs83 stam\n\nABOVE\n\n${fence('ds-stamina-bar', ['max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5'])}\n\nBELOW\n`,
		'Lifecycle/gs83-stam-host.md': `# gs83 stam host\n\nsee [[gs83-stam]] here\n\nfiller\n`,
		'Lifecycle/gs83-trk-host.md': `# gs83 trk host\n\nsee [[tracker]] here\n\nfiller\n`,
	});
	// SC-597 (G-S87): a montage note (one hero, round 2 of 3, nothing logged: its round-1 cell is a past empty cell, which has role=button and opens the sheet) and its host.
	Object.assign(FIXTURES, {
		'Lifecycle/gs87-mont.md': `# gs87 mont\n\nABOVE\n\n${fence('ds-montage', ['title: Probe', 'rounds: 3', 'participants:', '  - name: Kira', 'current_round: 2'])}\n\nBELOW\n`,
		'Lifecycle/gs87-mont-host.md': `# gs87 mont host\n\nsee [[gs87-mont]] here\n\nfiller\n`,
	});
	// SC-594 (G-S92): one note per trial (a card Notice is rate limited per note): the source (a counter under `## Tracker` and an identical one elsewhere, or a block pair, a callout pair, a single counter) and its host.
	{
		const fl = (n, p) => Array.from({ length: n }, (_, i) => `${p} ${i}`).join('\n\n');
		const LONG = `# gs92 long\n\nTOP\n\n${fl(120, 'above')}\n\n## Tracker\n\n${COUNTER(5, 'Twin')}\n\n## After\n\n${fl(40, 'mid')}\n\n## Other\n\n${COUNTER(5, 'Twin')}\n\n${fl(80, 'below')}\n`;
		const SHORT = `# gs92 short\n\nTOP\n\n## Tracker\n\n${COUNTER(5, 'Twin')}\n\n## Other\n\nmid prose\n\n${COUNTER(5, 'Twin')}\n\nEND\n`;
		const BLK = `# gs92 blk\n\nTOP\n\n${COUNTER(5, 'Twin')}\n^gs92a\n\nmid prose\n\n${COUNTER(5, 'Twin')}\n^gs92b\n\nEND\n`;
		const CAL = `# gs92 cal\n\nTOP\n\n${QUOTED(['[!note] Camp'], 5, 'Twin')}\n\nmid prose\n\n## Tracker\n\n${QUOTED(['[!note] Camp'], 5, 'Twin')}\n\n## After\n\nEND\n`;
		const WSH = `# gs92 wsh\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\nEND\n`;
		const TWO = `# gs92 two\n\nTOP\n\n## Tracker\n\n${COUNTER(5, 'Twin')}\n\n## Other\n\n${COUNTER(5, 'Twin')}\n\nEND\n`;
		for (const [id, name, text, link] of [
			['a', 'long', LONG, 'gs92-a-src#Tracker'],
			['b', 'long', LONG, 'gs92-b-src#Tracker'],
			['c', 'short', SHORT, 'gs92-c-src#Tracker'],
			['d', 'blk', BLK, 'gs92-d-src#^gs92a'],
			['e', 'long', LONG, 'gs92-e-src#Tracker'],
			['f', 'cal', CAL, 'gs92-f-src#Tracker'],
			['g', 'blk', BLK, 'gs92-g-src#^gs92a'],
			['h', 'long', LONG, 'gs92-h-src#Tracker'],
			['i', 'wsh', WSH, 'gs92-i-src'],
			['j', 'two', TWO, 'gs92-j-src#Tracker'],
			// the host of (k) links both headings: `[[...#Tracker]] and [[...#Other]]`
			['k', 'two', TWO, 'gs92-k-src#Tracker]] and [[gs92-k-src#Other'],
		]) {
			FIXTURES[`Lifecycle/gs92-${id}-src.md`] = text.replace(`# gs92 ${name}`, `# gs92 ${id}`);
			FIXTURES[`Lifecycle/gs92-${id}-host.md`] = `# gs92 ${id} host\n\nsee [[${link}]] here\n\nfiller\n`;
		}
	}
	// SC-596 (G-S96): one note per cell. The counter A is the form's; the twin B is identical. A block pair (B above under ^b<id>, A below under ^a<id>), a heading hover (B under `## Other`, A under `## Tracker`, followed by `## After` so that the part
	// reads exactly like B's body: a last section carries trailing text B's does not), and a heading embed of two `## Tracker` sections (A under the FIRST, the one the embed shows).
	{
		const ID = (id) => id.replace(/\W/g, '');
		const blk = (id) => `# gs96 ${id}\n\nTOP\n\n${COUNTER(5, 'Twin')}\n^b${ID(id)}\n\nmid\n\n${COUNTER(5, 'Twin')}\n^a${ID(id)}\n\nEND\n`;
		const hd = (id) => `# gs96 ${id}\n\nTOP\n\n## Other\n\n${COUNTER(5, 'Twin')}\n\n## Tracker\n\n${COUNTER(5, 'Twin')}\n\n## After\n\nEND\n`;
		const hd2 = (id) => `# gs96 ${id}\n\nTOP\n\n## Tracker\n\n${COUNTER(5, 'Twin')}\n\n## Mid\n\nmid\n\n## Tracker\n\n${COUNTER(5, 'Twin')}\n\nEND\n`;
		for (const [id, text, link, embed] of [
			['be-rv', blk, (i) => `#^a${ID(i)}`, true],
			['be-rv-pane', blk, (i) => `#^a${ID(i)}`, true],
			['be-lp-pane', blk, (i) => `#^a${ID(i)}`, true],
			['he-rv-pane', hd2, () => '#Tracker', true],
			['bh-rv-pane', blk, (i) => `#^a${ID(i)}`, false],
			['bh-lp-pane', blk, (i) => `#^a${ID(i)}`, false],
			['hh-rv-pane', hd, () => '#Tracker', false],
			['hh-lp-pane', hd, () => '#Tracker', false],
		]) {
			FIXTURES[`Lifecycle/gs96-${id}-src.md`] = text(id);
			FIXTURES[`Lifecycle/gs96-${id}-host.md`] = embed ? `# gs96 ${id} host\n\n![[gs96-${id}-src${link(id)}]]\n\nafter\n` : `# gs96 ${id} host\n\nsee [[gs96-${id}-src${link(id)}]] here\n\nfiller\n`;
		}
	}
	// SC-607 (G-S99): one note per cell. ADJ: two ADJACENT identical `## Tracker` sections; SWAP: `## Tracker` above an identical `## Other`; BLK: identical blocks `^pa` / `^pb` with a paragraph between; BADJ: the same two blocks ADJACENT.
	{
		const C = COUNTER(5, 'Twin');
		const note = {
			adj: (id) => `# gs99 ${id}\n\nTOP\n\n## Tracker\n\n${C}\n\n## Tracker\n\n${C}\n\n## After\n\nEND\n`,
			swap: (id) => `# gs99 ${id}\n\nTOP\n\n## Tracker\n\n${C}\n\n## Other\n\n${C}\n\n## After\n\nEND\n`,
			blk: (id) => `# gs99 ${id}\n\nTOP\n\n${C}\n^pa\n\nmid\n\n${C}\n^pb\n\nEND\n`,
			badj: (id) => `# gs99 ${id}\n\nTOP\n\n${C}\n^pa\n\n${C}\n^pb\n\nEND\n`,
		};
		for (const [id, shape, link, embed] of [
			// [cell id, note shape, link, is an embed]; the cells are run by `gs99Cell`
			['a-rv', 'adj', '#Tracker', false],
			['a-lp', 'adj', '#Tracker', false],
			['b-rv', 'swap', '#Tracker', false],
			['c-rv', 'adj', '#Tracker', true],
			['d-rv', 'blk', '#^pa', false],
			['e2-rv', 'badj', '#^pa', false],
			['e3-rv', 'swap', '#Tracker', false],
			['ctl-rv', 'swap', '#Tracker', false],
		]) {
			FIXTURES[`Lifecycle/gs99-${id}-src.md`] = note[shape](id);
			FIXTURES[`Lifecycle/gs99-${id}-host.md`] = embed ? `# gs99 ${id} host\n\n![[gs99-${id}-src${link}]]\n\nafter\n` : `# gs99 ${id} host\n\nsee [[gs99-${id}-src${link}]] here\n\nfiller\n`;
		}
	}
	// SC-612 (G-S108): one note per cell, a note open in its OWN pane (no embed, no hover): two identical counters separated only by a blank line, TOP / BOTTOM prose around them.
	for (const id of ['a-rv', 'b-lp', 'c-rv', 'd-lp', 'e-rv', 'f-lp', 'g-rv', 'h-rv', 'i-lp', 'j-rv', 'k-lp']) {
		FIXTURES[`Lifecycle/gs108-${id}.md`] = `# gs108 ${id}\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\n${COUNTER(5, 'Twin')}\n\nBOTTOM\n`;
	}
	// the same with a counter of ANOTHER value below the twins (three cards): a line-level fence pairing read it as the pinned block (SC-612 review, H1)
	for (const id of ['l-rv', 'm-lp', 'n-rv', 'o-lp']) {
		FIXTURES[`Lifecycle/gs108-${id}.md`] = `# gs108 ${id}\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\n${COUNTER(5, 'Twin')}\n\n${COUNTER(9, 'Other')}\n\nBOTTOM\n`;
	}
	// SC-619 (G-S112): one CRLF note per phase (every line break CRLF), a LF host note that links to it. TWIN: two identical counters under `## Tracker` / `## Other`; ADJ: two ADJACENT identical `## Tracker` sections;
	// NOGAP: the fence right under the heading; MIXA (SC-719): TWIN with the blank line under `## Tracker` ending in LF only (a CRLF note, heading line CRLF over an LF-only line: the NOT all-CRLF phase (h)).
	{
		const sec = (name, value) => `## ${name}\n\n${COUNTER(value, 'Twin')}\n\n`;
		const crlf = (text) => text.replace(/\n/g, '\r\n');
		const note = {
			twin: (id) => crlf(`# gs112 ${id}\n\nTOP\n\n${sec('Tracker', 5)}${sec('Other', 5)}## After\n\nEND\n`),
			adj: (id) => crlf(`# gs112 ${id}\n\nTOP\n\n${sec('Tracker', 5)}${sec('Tracker', 5)}## After\n\nEND\n`),
			nogap: (id) => crlf(`# gs112 ${id}\n\nTOP\n\n## Tracker\n${COUNTER(5, 'Twin')}\n\n## Other\n${COUNTER(5, 'Twin')}\n\n## After\n\nEND\n`),
			mixa: (id) => note.twin(id).replace('## Tracker\r\n\r\n', '## Tracker\r\n\n'),
		};
		for (const [id, shape, link] of [
			['a-rv', 'twin', '#Tracker'],
			['b-lp', 'twin', '#Tracker'],
			['c-rv', 'twin', '#Other'],
			['d-rv', 'twin', '#Tracker'],
			['e-rv', 'twin', '#Tracker'],
			['f-rv', 'adj', '#Tracker'],
			['g-rv', 'nogap', '#Tracker'],
			['h-rv', 'mixa', '#Tracker'],
		]) {
			FIXTURES[`Lifecycle/gs112-${id}-src.md`] = note[shape](id);
			FIXTURES[`Lifecycle/gs112-${id}-host.md`] = `# gs112 ${id} host\n\nsee [[gs112-${id}-src${link}]] here\n\nfiller\n`;
		}
	}
	Object.assign(FIXTURES, {
		'Lifecycle/gs77-cal-src.md': `# gs77 cal src\n\n${CAL2()}\n\n^gs77cal\n\nend\n`,
		'Lifecycle/gs77-cal-host.md': `# gs77 cal host\n\n![[gs77-cal-src#^gs77cal]]\n\nafter\n`,
		'Lifecycle/gs77-calh-src.md': `# gs77 calh src\n\n## Tracker\n\n${CAL2()}\n\n## After\n\nend\n`,
		'Lifecycle/gs77-calh-host.md': `# gs77 calh host\n\n![[gs77-calh-src#Tracker]]\n\nafter\n`,
	});
	// SC-584 r7: the same two counters in the other containers a section can hold (a header-less quote whose FIRST line is the upper counter's fence, a list item).
	const UP = (indent) => ['```ds-counter', 'max_value: 20', 'current_value: 6', 'min_value: 0', 'name: Twin', '```'].map((l) => `${indent}${l}`);
	const LO = (indent) => ['```ds-counter', 'name: Twin', 'current_value: 5', 'max_value: 20', 'min_value: 0', '```'].map((l) => `${indent}${l}`);
	const HQ = () => [...UP('> '), '> mid', ...LO('> ')].join('\n');
	const LI = (id) => ['- item' + id, ...UP('  '), '  mid', ...LO('  ')].join('\n');
	Object.assign(FIXTURES, {
		'Lifecycle/gs77-hq-src.md': `# gs77 hq src\n\n${HQ()}\n\n^gs77hq\n\nend\n`,
		'Lifecycle/gs77-hq-host.md': `# gs77 hq host\n\n![[gs77-hq-src#^gs77hq]]\n\nafter\n`,
		'Lifecycle/gs77-hqh-src.md': `# gs77 hqh src\n\n## Tracker\n\n${HQ()}\n\n## After\n\nend\n`,
		'Lifecycle/gs77-hqh-host.md': `# gs77 hqh host\n\n![[gs77-hqh-src#Tracker]]\n\nafter\n`,
		'Lifecycle/gs77-li-src.md': `# gs77 li src\n\n${LI(' ^gs77li')}\n\nend\n`,
		'Lifecycle/gs77-li-host.md': `# gs77 li host\n\n![[gs77-li-src#^gs77li]]\n\nafter\n`,
		'Lifecycle/gs77-lih-src.md': `# gs77 lih src\n\n## Tracker\n\n${LI('')}\n\n## After\n\nend\n`,
		'Lifecycle/gs77-lih-host.md': `# gs77 lih host\n\n![[gs77-lih-src#Tracker]]\n\nafter\n`,
	});
}

// SC-480 (G-S73): two identical counters (or, for the no-twin control, a counter and a different one) with prose between them (never only blank lines: the line diff cannot tell which of
// two twins separated by blank lines was deleted, SC-556). One note per trial. `x` is the clicked counter's value, `ed` the note after the outside edit.
const GS73_PAR = (tag, n) => Array.from({ length: n }, (_, i) => `${tag} ${i}`).join('\n\n');
const GS73_BUILD = {
	// the clicked block (the lower) is deleted, its twin is above it
	'del-above': (x, ed) => `# gs73 del above\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\nGAP\n\n${ed ? '' : COUNTER(x, 'Twin') + '\n\n'}BOTTOM\n`,
	// the clicked block (the upper) is deleted, its twin is below it
	'del-below': (x, ed) => `# gs73 del below\n\nTOP\n\n${ed ? '' : COUNTER(x, 'Twin') + '\n\n'}GAP\n\n${COUNTER(5, 'Twin')}\n\nBOTTOM\n`,
	// control: the neighbour is another block, the clicked block (the lower) is deleted
	'del-solo': (x, ed) => `# gs73 del solo\n\nTOP\n\n${COUNTER(3, 'Other')}\n\nGAP\n\n${ed ? '' : COUNTER(x, 'Twin') + '\n\n'}BOTTOM\n`,
	// ONE outside edit deletes the clicked block (the lower) AND makes the other block read the same (4 -> 5): the block is unique before and after, so only the line diff can tell the fallback is a different block
	'sync-del-bump': (x, ed) => `# gs73 sync del bump\n\nTOP\n\n${COUNTER(ed ? 5 : 4, 'Twin')}\n\nGAP\n\n${ed ? '' : COUNTER(x, 'Twin') + '\n\n'}BOTTOM\n`,
	// the clicked block is cut and pasted TWICE (further down) by one outside edit: unique before, two copies now (the `now` count)
	'dup-move': (x, ed) => `# gs73 dup move\n\nTOP\n\n${COUNTER(3, 'Other')}\n\nGAP\n\n${ed ? '' : COUNTER(x, 'Solo') + '\n\n'}${GS73_PAR('p', 8)}\n\n${ed ? COUNTER(x, 'Solo') + '\n\nMID\n\n' + COUNTER(x, 'Solo') + '\n\n' : ''}BOTTOM\n`,
	// SC-480 r6, no twin anywhere: the outside edit swaps the clicked block (the upper, `Solo`) with a different block (`Zed`): the click still lands in `Solo`
	'swap-solo': (x, ed) => (ed ? `# gs73 swap solo\n\nTOP\n\n${COUNTER(3, 'Zed')}\n\nMID\n\n${COUNTER(x, 'Solo')}\n\nBOTTOM\n` : `# gs73 swap solo\n\nTOP\n\n${COUNTER(x, 'Solo')}\n\nMID\n\n${COUNTER(3, 'Zed')}\n\nBOTTOM\n`),
	// race: the outside edit moves the clicked block (the lower) down by 20 lines, its twin stays above
	'race-above': (x, ed) => `# gs73 race above\n\nTOP\n\n${COUNTER(5, 'Twin')}\n\nGAP\n\n${ed ? GS73_PAR('ins', 10) + '\n\n' : ''}${COUNTER(x, 'Twin')}\n\nBOTTOM\n`,
	// race: the outside edit moves the clicked block (the upper) up by 20 lines, its twin stays below
	'race-below': (x, ed) => `# gs73 race below\n\nTOP\n\n${ed ? '' : GS73_PAR('fill', 10) + '\n\n'}${COUNTER(x, 'Twin')}\n\nGAP\n\n${COUNTER(5, 'Twin')}\n\nBOTTOM\n`,
};
// the trials: [id, build, mode, variant, the clicked block's index, outcome]
const GS73_TRIALS = [];
for (const mode of ['rv', 'lp']) {
	GS73_TRIALS.push(['del-above', 'del-above', mode, 'leave', 1, 'refused'], ['del-below', 'del-below', mode, 'leave', 0, 'refused'], ['del-below-stay', 'del-below', mode, 'stay', 0, 'refused']);
	GS73_TRIALS.push(['del-solo', 'del-solo', mode, 'leave', 1, 'refused'], ['race-above', 'race-above', mode, 'leave', 1, 'lands'], ['race-below', 'race-below', mode, 'leave', 0, 'lands']);
	GS73_TRIALS.push(['sync-del-bump', 'sync-del-bump', mode, 'leave', 1, 'refused'], ['dup-move', 'dup-move', mode, 'leave', 1, 'refused']);
	GS73_TRIALS.push(['swap-solo', 'swap-solo', mode, 'leave', 0, 'lands']);
}
for (const [id, build, mode] of GS73_TRIALS.map((x) => [x[0], x[1], x[2]])) FIXTURES[`Lifecycle/gs73-${id}-${mode}.md`] = GS73_BUILD[build](5, false);

// SC-536 (G-S56): a reference that points back to itself, a chain of seven distinct references, and a card shown twice.
// A feature whose one effect is markdown holding a `~~~ds-feature` fence: that fence is a nested block, drawn inside the card.
const GS56_FEATURE = (name, extra = []) =>
	fence('ds-feature', ['type: feature', 'feature_type: ability', `name: ${name}`, 'effects:', '  - name: Effect', '    effect: |-', `      ${name} text.`, ...extra.map((l) => (l ? `      ${l}` : ''))]);
const GS56_NEST = (name, inner) => GS56_FEATURE(name, ['', '~~~ds-feature', inner, '~~~']);
const GS56_CHAIN = {};
for (let i = 1; i <= 7; i++) GS56_CHAIN[`Gs56Chain${i}.md`] = `# Chain${i}\n\n${i < 7 ? GS56_NEST(`Chain${i} Strike`, `@Gs56Chain${i + 1}.md`) : GS56_FEATURE('Chain7 Strike')}\n`;
Object.assign(FIXTURES, {
	'Gs56Ref.md': `# Ref\n\n${GS56_FEATURE('Ref Strike')}\n`,
	'Gs56Cyc.md': `# Cyc\n\n${GS56_NEST('Cycle Strike', '@Gs56Cyc.md')}\n`,
	...GS56_CHAIN,
	'Lifecycle/gs56-refcard.md': `# gs56 refcard\n\nAbove.\n\n${fence('ds-feature', ['@Gs56Ref.md'])}\n\nAfter.\n`,
	'Lifecycle/gs56-cycle.md': `# gs56 cycle\n\nAbove.\n\n${fence('ds-feature', ['@Gs56Cyc.md'])}\n\nAfter.\n`,
	'Lifecycle/gs56-cycle-lp.md': `# gs56 cycle lp\n\nAbove.\n\n${fence('ds-feature', ['@Gs56Cyc.md'])}\n\nAfter.\n`,
	'Lifecycle/gs56-chain.md': `# gs56 chain\n\nAbove.\n\n${fence('ds-feature', ['@Gs56Chain1.md'])}\n\nAfter.\n`,
});

// ------------------------------------------------------------------ note integrity
/** Every fence closed, the block count unchanged, no stray text outside fences. */
function scanOutside(text) {
	let inFence = false;
	let opens = 0;
	const outside = [];
	for (const line of text.split('\n')) {
		if (/^```/.test(line)) {
			if (!inFence) {
				inFence = true;
				opens++;
			} else if (line.trim() === '```') inFence = false;
			continue;
		}
		if (!inFence && line.trim()) outside.push(line);
	}
	return { inFence, opens, outside };
}

// --------------------------------------------------------------------- Xvfb / CDP
/** Xvfb, in preference order: explicit env, PATH, this repo's devbox profile (as docs-shots.mjs). */
function resolveXvfb() {
	if (process.env.XVFB_BIN && fs.existsSync(process.env.XVFB_BIN)) return process.env.XVFB_BIN;
	const onPath = spawnSync('which', ['Xvfb'], { encoding: 'utf8' });
	if (onPath.status === 0 && onPath.stdout.trim()) return onPath.stdout.trim();
	const devboxBin = path.join(repo, '.devbox', 'nix', 'profile', 'default', 'bin', 'Xvfb');
	if (fs.existsSync(devboxBin)) return devboxBin;
	const install = spawnSync('devbox', ['install'], { cwd: repo, stdio: 'inherit' });
	if (install.status === 0 && fs.existsSync(devboxBin)) return devboxBin;
	return null;
}
async function startXvfb() {
	const bin = resolveXvfb();
	if (!bin) envFail('Xvfb not found (set XVFB_BIN or run `devbox install` in draw-steel-elements)');
	// SC-546: the display is ours only when OUR Xvfb reports it is listening (-displayfd), tried over the
	// whole range; a lost race for a number moves on to the next one. Why: scripts/xvfb-owned.mjs.
	let got;
	try {
		got = await startOwnedXvfb({
			bin,
			candidates: displayRange(160, 199),
			args: ['-screen', '0', '1600x1200x24', '-nolisten', 'tcp'],
			onSpawn: (child) => {
				liveXvfb = child; // tracked now, not only once the display is confirmed (Important-2)
			},
			shouldStop: () => shuttingDownOnSignal, // set before cleanup() runs: do not spawn after that
		});
	} catch (e) {
		if (e instanceof XvfbSpawnError) envFail(e.message);
		throw e;
	}
	if (!got) envFail('no Xvfb of our own could be started on a free display in :160–:199');
	liveXvfb = got.child;
	return { child: got.child, display: got.display };
}
class Cdp {
	constructor(ws) {
		this.ws = ws;
		this.id = 0;
		this.pending = new Map();
		this.closed = false;
		this.gate = createCommandGate(); // #324: holds commands while a FAIL picture is taken
		// SC-343 fix round 1 (Important-1): if the socket goes down (Obsidian crashes,
		// the CDP connection drops), every pending call must settle instead of hanging
		// forever — t.waitFor() retries on falsy results, not on a promise that never
		// resolves, so a silently-stuck cdp.call() wedges the whole scenario loop and the
		// finally that tears down Xvfb/Obsidian never runs.
		const onDown = () => {
			if (this.closed) return;
			this.closed = true;
			for (const p of this.pending.values()) {
				clearTimeout(p.timer);
				p.reject(new Error('CDP socket closed'));
			}
			this.pending.clear();
			this.gate.abort(new Error('CDP socket closed'));
		};
		ws.onmessage = (e) => {
			const m = JSON.parse(e.data);
			if (m.id === undefined) return;
			const p = this.pending.get(m.id);
			if (!p) return;
			this.pending.delete(m.id);
			clearTimeout(p.timer);
			if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}`));
			else p.resolve(m.result);
		};
		ws.onclose = onDown;
		ws.onerror = onDown;
	}
	static async connect(url) {
		// Node >= 22 has a native WebSocket client; fall back to the 'ws' package (as
		// obsidian-camera.mjs does) on earlier runtimes.
		const WS = globalThis.WebSocket ?? (await import('ws')).default;
		const ws = new WS(url);
		await new Promise((res, rej) => {
			ws.onopen = res;
			ws.onerror = () => rej(new Error('CDP websocket failed'));
		});
		return new Cdp(ws);
	}
	/** `send`, but behind the gate: after a failed check nothing reaches the page until its picture is taken (#324). */
	call(method, params = {}, timeoutMs = 30000) {
		if (this.closed) return Promise.reject(new Error('CDP socket closed'));
		return this.gate.pass(() => this.send(method, params, timeoutMs));
	}
	/** Sends now, gate or no gate (the FAIL picture itself). The timeout starts here, when the command is sent. */
	send(method, params = {}, timeoutMs = 30000) {
		if (this.closed) return Promise.reject(new Error('CDP socket closed'));
		const id = ++this.id;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(`${method}: timed out after ${timeoutMs} ms`));
			}, timeoutMs);
			this.pending.set(id, { resolve, reject, method, timer });
			this.ws.send(JSON.stringify({ id, method, params }));
		});
	}
}

// ----------------------------------------------------------------- page helpers
const PAGE_HELPERS = `(() => {
  if (window.__lc) return true;
  const lc = window.__lc = { mods: [], notices: [], errs: [], n: 0 };
  app.vault.on('modify', (f) => lc.mods.push({ n: ++lc.n, path: f.path }));
  const seenNotices = new WeakSet();
  // Known Obsidian HOST CHROME, excluded rather than allowlisting DSE's own prefix — a
  // prefix allowlist would also hide every other plugin-authored Notice (undoNotice's
  // "Recoveries: …" / "Caught breath: …", "Copied …", "Montage progress …", …), which a
  // future scenario asserting noticesSince(m).length === 0 needs to see.
  const hostChromeDenylist = [/^Update Available/];
  new MutationObserver((records) => {
    for (const r of records) for (const node of r.addedNodes) {
      if (node.nodeType !== 1) continue;
      const els = node.classList.contains('notice') ? [node] : Array.from(node.querySelectorAll('.notice'));
      for (const el of els) {
        if (seenNotices.has(el)) continue; // Obsidian can re-parent a notice element while stacking
        seenNotices.add(el);
        const text = el.textContent;
        if (!hostChromeDenylist.some((re) => re.test(text))) lc.notices.push({ n: ++lc.n, text });
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('error', (e) => lc.errs.push({ n: ++lc.n, text: String(e.message) }));
  window.addEventListener('unhandledrejection', (e) => lc.errs.push({ n: ++lc.n, text: 'rejection: ' + String(e.reason && (e.reason.stack || e.reason)) }));
  const origError = console.error.bind(console);
  console.error = (...a) => { lc.errs.push({ n: ++lc.n, text: 'console.error: ' + a.map((x) => (x && x.stack) || String(x)).join(' ') }); origError(...a); };
  return true;
})()`;

/**
 * SC-340 Task 8 review (I-1, follow-up): Obsidian's first-run "Do you trust the author of
 * this vault?" dialog is observed appearing at essentially ANY point across a whole run —
 * not once at start-up (probed extensively: cleanly dismissed at start-up, then open again
 * before the 9th scenario; dismissed there too, then open again mid-keystroke inside a
 * scenario; dismissed there, then open again ~90 ms into a different scenario's
 * timing-critical window). No fixed-length POLL, wherever placed, can bound that: it always
 * either wastes time when the dialog isn't coming, or has a gap when it is. A single
 * event-driven `MutationObserver`, installed once as early as possible and left running for
 * the WHOLE session, has no such gap — it dismisses the dialog the instant it is inserted,
 * before it can ever steal a keystroke or focus. This is the ONE centralized mechanism the
 * review asked for; every scattered per-scenario poll this task tried first is gone.
 *
 * Clicks the dialog's own header "X" (`.modal-header-button` inside its `.mod-trust-folder`
 * `.modal` — this dialog is NOT a standard Modal and has no `.modal-close-button`, confirmed
 * by dumping its real `outerHTML`) — safe here (unlike a per-scenario dismissal at a point
 * that asserts modal ABSENCE, e.g. G-S6i's orphaned-modal count, which this never touches)
 * because it is keyed on that class, never on text content a DSE modal could coincidentally
 * also show (Task 8 review round 2, "Trust selector"). Clicking the dialog's OTHER button,
 * "Trust author and enable plugins" (matched by text, since it carries no distinguishing
 * class), was tried first and measurably WORSE: it reproducibly starved `G-S5n`'s
 * dropped-write Notice — plausibly because that action is Obsidian's real "leave Restricted
 * Mode" trigger and may disturb plugin-scoped state the header "X" does not touch.
 */
const AUTO_DISMISS_TRUST_DIALOG = `(async () => {
  if (window.__lcTrustObserver) return true;
  // SC-531: wait IN-PAGE (same eval) until document.body is a Node. A separate
  // \`waitFor('!!document.body')\` eval is not enough: the harness once saw it pass and the
  // very next eval hit \`observe(null)\` ("parameter 1 is not of type 'Node'"), the page's
  // document having been replaced in between. Bounded, so a page that never gets a body is
  // reported (environment failure, exit 2) instead of hanging.
  const bodyDeadline = Date.now() + 20000;
  while (!(document.body instanceof Node)) {
    if (Date.now() > bodyDeadline) throw new Error('trust-dialog observer: document.body never became a Node within 20 s (SC-531)');
    await new Promise((r) => setTimeout(r, 25));
  }
  if (window.__lcTrustObserver) return true; // a concurrent install won while we waited
  const dismiss = (modal) => {
    // Probed (Task 8 review I-1 follow-up, real DOM dump): this dialog is NOT a standard
    // Modal (no .modal-close-button) -- it is mod-confirmation, with an INNER .modal
    // carrying .mod-trust-folder, whose own header "X" is .modal-header-button. Task 8
    // review round 2 (Trust selector): keyed on that class first -- but a future Obsidian
    // build could rename/drop it, so a /trust the author/i TEXT fallback still runs below
    // for whatever didn't match by class. Final review fix: that fallback explicitly skips
    // any container holding a DSE modal ('.dse-modal'/'.dse-condal-modal') -- without this,
    // a real DSE modal that happens to show note/statblock content containing "trust the
    // author" would match the text test and get its own header button clicked (dismissed)
    // by this trust-dialog dismisser, not by anything the test itself did.
    const byClass = modal.querySelector('.mod-trust-folder .modal-header-button');
    if (byClass) { byClass.click(); return; }
    if (modal.querySelector('.dse-modal, .dse-condal-modal')) return;
    if (/trust the author/i.test(modal.textContent)) modal.querySelector('.modal-header-button')?.click();
  };
  window.__lcTrustObserver = new MutationObserver(() => {
    // Re-scan every mutation batch, not only when a .modal-container node itself is freshly
    // added: Obsidian inserts an EMPTY container first and populates it (including its close
    // button) in a LATER batch -- a dismiss keyed only off the container's own insertion can
    // fire before the button exists. Cheap: at most a handful of open modals ever exist.
    document.querySelectorAll('.modal-container').forEach(dismiss);
  });
  window.__lcTrustObserver.observe(document.body, { childList: true, subtree: true });
  document.querySelectorAll('.modal-container').forEach(dismiss); // one already open at install time
  return true;
})()`;

let evSeq = 0; // per-call object group names for t.ev
function makeHarness(cdp) {
	const t = {
		cdp,
		sleep,
		failShots: null, // #324: the running scenario's pictures (main sets it)
		/** A failed check: `throw t.fail(message)`. Takes the FAIL picture now, before any cleanup can run. */
		fail(message) {
			t.failShots?.failed(message);
			return new Error(message);
		},
		/** A list of failures, one failing cell per push: the scenario asserts it is empty after its cleanup. */
		problems: () => createFailList(() => t.failShots),
		/** The same for a list that is ONE failing cell (its pushes are its broken expectations): one picture. */
		cellProblems: () => createFailList(() => t.failShots, { oneCell: true }),
		async ev(expr) {
			// The inspector holds the promise of an `awaitPromise: true` evaluate only WEAKLY: on Electron 43 / Chrome 150 it answered
			// "Promise was collected" for a promise that was alive and later settled (G-S62, r2a). So evaluate into a per-call object
			// group (a strong handle), await that object, and release the group when done. Not a retry: the expression runs once, and a
			// promise that never settles still hits the 30 s cdp.call timeout.
			const objectGroup = `lc-ev-${++evSeq}`;
			let r;
			try {
				r = await cdp.call('Runtime.evaluate', { expression: expr, objectGroup, returnByValue: false });
				if (!r.exceptionDetails && r.result?.subtype === 'promise') r = await cdp.call('Runtime.awaitPromise', { promiseObjectId: r.result.objectId, returnByValue: true });
				else if (!r.exceptionDetails && r.result?.objectId) r = await cdp.call('Runtime.callFunctionOn', { objectId: r.result.objectId, functionDeclaration: 'function () { return this; }', returnByValue: true });
			} catch (e) {
				t.failShots?.failed(e.message);
				throw e;
			} finally {
				cdp.call('Runtime.releaseObjectGroup', { objectGroup }).catch(() => {});
			}
			if (r.exceptionDetails) throw t.fail(`page eval failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
			return r.result?.value;
		},
		async waitFor(expr, what, timeoutMs = 15000) {
			const t0 = Date.now();
			for (;;) {
				if (await t.ev(expr)) return;
				if (Date.now() - t0 > timeoutMs) throw t.fail(`timed out waiting for ${what}`);
				await sleep(80);
			}
		},
		// #347: "Send block to sidebar" stamps the note BEFORE the sidebar leaf and its panel exist. Wait here, right after the stamp,
		// before reading `getLeavesOfType('dse-sidebar')[0].view`. Only a loaded DSE sidebar view has `panels` (a deferred leaf's
		// getState() can name panels that are not mounted).
		sidebarPanel: (label) => t.waitFor(`(app.workspace.getLeavesOfType('dse-sidebar')[0]?.view?.panels?.length ?? 0) > 0`, `${label}: a panel in the sidebar`),
		async open(rel, leafExpr = 'app.workspace.getMostRecentLeaf()') {
			await t.ev(`(async () => { const leaf = ${leafExpr}; await leaf.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'preview' }, active: true }); })()`);
			await t.waitFor(`(${leafExpr})?.view?.file?.path === ${JSON.stringify(rel)}`, `open ${rel}`);
			await sleep(700);
		},
		async reset(rel) {
			await t.ev(`(async () => { await app.vault.modify(app.vault.getAbstractFileByPath(${JSON.stringify(rel)}), ${JSON.stringify(FIXTURES[rel])}); })()`);
			await sleep(1000);
		},
		read: (rel) => fs.readFileSync(path.join(vault, rel), 'utf8'),
		async edit(rel, fnBodyExpr) {
			await t.ev(`(async () => { await app.vault.process(app.vault.getAbstractFileByPath(${JSON.stringify(rel)}), (c) => ${fnBodyExpr}); })()`);
		},
		integrity(rel) {
			const now = scanOutside(t.read(rel));
			const orig = scanOutside(FIXTURES[rel]);
			const allowed = new Set(orig.outside);
			const stray = now.outside.filter((l) => !allowed.has(l) && !/^shift \d+$/.test(l));
			return { ok: !now.inFence && now.opens === orig.opens && stray.length === 0, blocks: now.opens, stray: stray.slice(0, 3) };
		},
		counterValues: (rel) => (t.read(rel).match(/current_value: (\d+)/g) ?? []).map((s) => Number(s.split(': ')[1])),
		mark: () => t.ev('window.__lc.n'),
		modsSince: async (mark, rel) => t.ev(`__lc.mods.filter((m) => m.n > ${mark} && (${JSON.stringify(rel ?? null)} === null || m.path === ${JSON.stringify(rel ?? null)})).length`),
		notices: () => t.ev('__lc.notices.map((x) => x.text)'),
		noticesSince: (mark) => t.ev(`__lc.notices.filter((x) => x.n > ${mark}).map((x) => x.text)`),
		errorsSince: (mark) => t.ev(`__lc.errs.filter((x) => x.n > ${mark}).map((x) => x.text)`),
		expect(cond, message) {
			if (!cond) throw t.fail(message);
		},
		async shot(name) {
			const r = await cdp.call('Page.captureScreenshot', { format: 'png' });
			fs.mkdirSync(shotsDir, { recursive: true });
			const f = path.join(shotsDir, `${name}.png`);
			fs.writeFileSync(f, Buffer.from(r.data, 'base64'));
			return f;
		},
		/** SC-340 Task 8 review (Minor-2): the leaf's `containerEl` can carry a HIDDEN Live
		 *  Preview/source editor sibling alongside the visible Reading pane (§6.4/G-S6c) —
		 *  scoped helpers below query the VISIBLE `.markdown-reading-view` specifically
		 *  (falling back to the whole `containerEl` when no reading view is mounted at all,
		 *  e.g. a leaf that has never left Source mode) so a stray hidden widget can never be
		 *  the "first connected match" a click/tag/root picks. */
		readingScope: (leafExpr) => `((${leafExpr}).view.containerEl.querySelector('.markdown-reading-view') ?? (${leafExpr}).view.containerEl)`,
		/** Click `Increase …` on the index-th counter root of the given leaf's reading view. */
		async clickIncrease(index, leafExpr = 'app.workspace.getMostRecentLeaf()') {
			const ok = await t.ev(`(() => { const roots = Array.from(${t.readingScope(leafExpr)}.querySelectorAll('[data-dse-element="counter"]')).filter((r) => r.isConnected); const b = roots[${index}]?.querySelector('button[aria-label^="Increase"]'); if (!b) return false; b.click(); return true; })()`);
			t.expect(ok, `no Increase button on counter #${index}`);
		},
		// SC-340 (Task 8) helpers: the ViewRegistry itself, and tag/sameRoot for proving a
		// given root (not a fresh rebuild) survived a write.
		reg: `app.plugins.plugins['draw-steel-elements'].viewRegistry`,
		/** Live registry entries, optionally for one note: { path, docId, connected, loaded, el }. */
		async entries(rel) {
			return t.ev(`${t.reg}.liveEntries().filter((e) => ${JSON.stringify(rel ?? null)} === null || e.host.sourcePath === ${JSON.stringify(rel ?? null)}).map((e) => ({ path: e.host.sourcePath, docId: e.host.docId, connected: e.root.isConnected, loaded: !!e.view._loaded, el: e.root.getAttribute('data-dse-element') }))`);
		},
		/** Top-level DSE roots actually in the document. */
		rendered: () => t.ev(`Array.from(document.querySelectorAll('[data-dse-element]')).filter((r) => !r.parentElement.closest('[data-dse-element]')).length`),
		stats: () => t.ev(`Object.assign({}, ${t.reg}.stats)`),
		/** Tag the first connected root of `sel` in the given leaf's reading view; later `sameRoot` checks it. */
		async tag(sel, tagName, leafExpr = 'app.workspace.getMostRecentLeaf()') {
			const ok = await t.ev(`(() => { const r = Array.from(${t.readingScope(leafExpr)}.querySelectorAll('${sel}')).find((x) => x.isConnected); if (!r) return false; r.__lcTag = '${tagName}'; return true; })()`);
			t.expect(ok, `no ${sel} to tag`);
		},
		sameRoot: (sel, tagName, leafExpr = 'app.workspace.getMostRecentLeaf()') =>
			t.ev(`Array.from(${t.readingScope(leafExpr)}.querySelectorAll('${sel}')).some((x) => x.isConnected && x.__lcTag === '${tagName}')`),
		root: (sel, leafExpr = 'app.workspace.getMostRecentLeaf()') =>
			`Array.from(${t.readingScope(leafExpr)}.querySelectorAll('${sel}')).find((x) => x.isConnected)`,
		/** ConditionsModal: pick the first menu condition not already on the list. */
		async pickCondition() {
			if (!(await t.ev(`!!document.querySelector('.dse-condal-modal .dse-condal__menu-item')`))) {
				await t.ev(`document.querySelector('.dse-condal-modal .dse-condal__add').click()`);
				await t.waitFor(`!!document.querySelector('.dse-condal-modal .dse-condal__menu-item')`, 'condition menu');
			}
			return t.ev(`(() => { const have = new Set(Array.from(document.querySelectorAll('.dse-condal-modal .dse-condal__row .dse-condal__name')).map((n) => n.textContent)); const it = Array.from(document.querySelectorAll('.dse-condal-modal .dse-condal__menu-item')).find((i) => !have.has(i.querySelector('.dse-condal__menu-name')?.textContent)); const name = it.querySelector('.dse-condal__menu-name')?.textContent; it.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })); return name; })()`);
		},
		/** SC-377: a REAL mouse click (CDP Input.dispatchMouseEvent: move, press, release at the
		 *  element's centre) — never `.focus()`, which bypasses the very default action
		 *  (focus-on-mousedown) the click shield used to cancel. `elExpr` evaluates to the element. */
		async realClick(elExpr) {
			const pt = await t.ev(`(() => { const el = ${elExpr}; if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
			t.expect(pt && pt.w > 0 && pt.h > 0, `no visible element to click: ${elExpr}`);
			await sleep(150); // scrollIntoView settles
			const at = await t.ev(`(() => { const r = (${elExpr}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
			const base = { x: at.x, y: at.y, button: 'left', clickCount: 1 };
			await cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
			await cdp.call('Input.dispatchMouseEvent', { type: 'mousePressed', buttons: 1, ...base });
			await cdp.call('Input.dispatchMouseEvent', { type: 'mouseReleased', buttons: 0, ...base });
		},
		async key(k, code, vk) {
			await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
			await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
		},
	};
	return t;
}

// ------------------------------------------------------------------------ scenarios
const NOTICE_TEXT = (note) =>
	`Draw Steel Elements: a change to a block in ${note} was not saved — the block changed on disk first.`;

// SC-340 (Task 8) scenario helpers.
const TRACKER = '[data-dse-element="initiative"]';
const conditionsModalOpen = (t) => t.ev(`!!document.querySelector('.dse-condal-modal')`);

// SC-377 R1F: the two display modes every click-shield scenario must hold in.
const LC_LEAF = 'app.workspace.getMostRecentLeaf()';
const LC_MODES = [
	['Reading view', { mode: 'preview' }, (leaf) => `((${leaf}).view.containerEl.querySelector('.markdown-reading-view'))`],
	['Live Preview', { mode: 'source', source: false }, (leaf) => `((${leaf}).view.containerEl.querySelector('.markdown-source-view'))`],
];
/** Open `rel` fresh in the given mode (Live Preview: cursor parked on line 0, above every fence). */
async function enterMode(t, rel, [label, state, scopeOf], rootSel) {
	await t.open(rel);
	await t.reset(rel);
	await t.ev(`(async () => { await (${LC_LEAF}).setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, ...${JSON.stringify(state)} }, active: true }); })()`);
	await t.sleep(1500);
	const scope = scopeOf(LC_LEAF);
	const rootEl = `Array.from(${scope}.querySelectorAll('${rootSel}')).find((x) => x.isConnected)`;
	await t.waitFor(`!!(${rootEl})`, `${label}: ${rootSel} rendered`);
	if (state.mode === 'source') await t.ev(`(${LC_LEAF}).view.editor.setCursor({ line: 0, ch: 0 })`);
	return { scope, rootEl };
}
/** Window-capture recorder of each press's FINAL defaultPrevented (read after dispatch, since the root's
 *  own capture handler runs after a window-level one). */
const installPressRecorder = (t) =>
	t.ev(`(() => { if (!window.__lcPress) { window.__lcPress = []; for (const ty of ['pointerdown', 'mousedown']) window.addEventListener(ty, (e) => setTimeout(() => window.__lcPress.push({ ty, prevented: e.defaultPrevented }), 0), true); } window.__lcPress.length = 0; return true; })()`);
const activeDesc = (t) => t.ev(`(() => { const a = document.activeElement; return a ? a.tagName + '.' + String(a.className).slice(0, 50) : null; })()`);
/** The first leaf element with visible text that is not a control - "a non-editable part of the card". */
const plainTextExpr = (rootEl) =>
	`(() => { const root = ${rootEl}; const bad = 'button,input,textarea,select,.dse-chrome,.dse-chrome-summary,[contenteditable]'; return Array.from(root.querySelectorAll('h1,h2,h3,h4,div,span,label')).find((el) => { const m = el.closest(bad); return !(m && root.contains(m)) && !el.querySelector('*') && el.textContent.trim() && el.getBoundingClientRect().width > 0; }); })()`;

// SC-377 click-shield scenario body, shared by G-S9a/b/c. For each mode (Reading view, then
// Live Preview) and each input: a REAL click must make the input document.activeElement, typed
// text must land in it, and the block must not have been opened for source editing — the
// editor cursor (parked on line 0, above every fixture's fence) must not have moved, and the
// same root (not a rebuilt one) must still hold the focused input.
async function clickShieldScenario(t, { rel, root, inputs }) {
	const modes = [
		['Reading view', { mode: 'preview' }, (leaf) => `((${leaf}).view.containerEl.querySelector('.markdown-reading-view'))`],
		['Live Preview', { mode: 'source', source: false }, (leaf) => `((${leaf}).view.containerEl.querySelector('.markdown-source-view'))`],
	];
	const leaf = 'app.workspace.getMostRecentLeaf()';
	const notes = [];
	for (const [label, state, scopeOf] of modes) {
		await t.open(rel);
		await t.reset(rel);
		await t.ev(`(async () => { await (${leaf}).setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, ...${JSON.stringify(state)} }, active: true }); })()`);
		await t.sleep(1500);
		const scope = scopeOf(leaf);
		const rootEl = `Array.from(${scope}.querySelectorAll('${root}')).find((x) => x.isConnected)`;
		await t.waitFor(`!!(${rootEl})`, `${label}: ${root} rendered`);
		if (state.mode === 'source') {
			await t.ev(`(${leaf}).view.editor.setCursor({ line: 0, ch: 0 })`);
		}
		const m = await t.mark();
		await t.ev(`(${rootEl}).__lcTag = 's9'`);
		// Review MEDIUM-1: a press on a NON-editable part of the card is still prevented in BOTH
		// modes (in Live Preview an unbounded editable test climbed to CodeMirror's contenteditable
		// and prevented nothing): no native text selection, and focus does not move into the widget.
		{
			await installPressRecorder(t);
			const aeBefore = await activeDesc(t);
			await t.realClick(plainTextExpr(rootEl));
			await t.sleep(250);
			const presses = await t.ev('window.__lcPress.slice()');
			t.expect(presses.length > 0 && presses.every((p) => p.prevented), `${label}: a press on non-editable card text was not default-prevented: ${JSON.stringify(presses)}`);
			t.expect((await activeDesc(t)) === aeBefore, `${label}: a click on card text moved focus ${aeBefore} -> ${await activeDesc(t)}`);
			t.expect((await t.ev('String(getSelection())')) === '', `${label}: a click on card text started a native text selection`);
		}
		for (const input of inputs) {
			const inputEl = `(${rootEl}).querySelector('${input.sel}')`;
			await t.waitFor(`!!(${inputEl})`, `${label}: ${input.sel} rendered`);
			await t.realClick(inputEl);
			await t.sleep(250);
			const focused = await t.ev(`(() => { const i = ${inputEl}; const ae = document.activeElement; return { active: ae === i, activeTag: ae ? ae.tagName + '.' + String(ae.className).slice(0, 60) : null }; })()`);
			t.expect(focused.active, `${label}: a real click on ${input.sel} did not focus it (activeElement ${focused.activeTag})`);
			await t.cdp.call('Input.insertText', { text: input.typed });
			await t.sleep(250);
			const value = await t.ev(`${inputEl}.value`);
			const good = typeof input.expectValue === 'function' ? input.expectValue(value) : value === input.expectValue;
			t.expect(good, `${label}: typed "${input.typed}" into ${input.sel} but it holds "${value}"`);
			t.expect(await t.ev(`document.activeElement === ${inputEl}`), `${label}: focus left ${input.sel} after typing`);
		}
		if (state.mode === 'source') {
			const cur = await t.ev(`(${leaf}).view.editor.getCursor().line`);
			t.expect(cur === 0, `${label}: the click moved the editor cursor to line ${cur} — the block was opened for source editing`);
		}
		t.expect(await t.ev(`(${leaf}).view.getMode() === ${JSON.stringify(state.mode)}`), `${label}: the view changed mode`);
		t.expect(await t.ev(`Array.from(${scope}.querySelectorAll('${root}')).some((x) => x.isConnected && x.__lcTag === 's9')`), `${label}: the block was rebuilt`);
		t.expect((await t.errorsSince(m)).length === 0, `${label}: page errors ${JSON.stringify(await t.errorsSince(m))}`);
		notes.push(label);
	}
	await t.reset(rel);
	await t.open(rel);
	return `real click focused ${inputs.map((i) => i.sel.split('.').pop()).join(' + ')} and typed text landed in ${notes.join(' + ')}; no source edit opened`;
}

// SC-509 (G-S40) / SC-519 (G-S45): the block edit form driven by real mouse input. Shared so both scenarios open the
// pencil, wait for text and read the note the same way.
function formKit(t) {
	const waitText = async (rootExpr, want, label) => {
		const t0 = Date.now();
		for (;;) {
			const card = await t.ev(`(${rootExpr})?.textContent ?? '<no root>'`);
			if (card.includes(want)) return card;
			if (Date.now() - t0 > 8000) throw t.fail(`${label}: the card still reads ${JSON.stringify(card.slice(0, 80))}, not ${JSON.stringify(want)}`);
			await sleep(80);
		}
	};
	const waitDisk = async (rel, want, label) => {
		const t0 = Date.now();
		while (!t.read(rel).includes(want)) {
			if (Date.now() - t0 > 8000) throw t.fail(`${label}: the note never got ${JSON.stringify(want)}: ${JSON.stringify(t.read(rel))}`);
			await sleep(80);
		}
	};
	// Move onto the card, then up to the pencil in small steps (the chrome panel is click-through until the block is hovered).
	const hoverTo = async (rootExpr, target) => {
		const center = (el) => t.ev(`(() => { const r = (${el}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
		const from = await center(rootExpr);
		await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y });
		await t.waitFor(`(() => { const b = ${target}; return !!b && b.getBoundingClientRect().width > 0; })()`, `${target} is laid out`);
		const to = await center(target);
		// The panel is painted just OUTSIDE the card's top edge and only the card (or the panel) keeps it revealed: stay inside
		// the card until directly under the pencil, then go straight up onto it.
		const edge = await t.ev(`(() => { const r = (${rootExpr}).getBoundingClientRect(); return { x: Math.min(Math.max(${to.x}, r.left + 2), r.right - 2), y: r.top + 3 }; })()`);
		for (const [a, b] of [[from, edge], [edge, to]]) {
			for (let i = 1; i <= 8; i++) {
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 });
			}
		}
		try {
			await t.waitFor(`getComputedStyle((${target}).closest('.dse-chrome')).pointerEvents === 'auto'`, 'the chrome panel is revealed by the hover', 3000);
		} catch (e) {
			const dbg = await t.ev(`JSON.stringify({ root: (${rootExpr}).getBoundingClientRect().toJSON(), tgt: (${target}).getBoundingClientRect().toJSON(), panel: (${target}).closest('.dse-chrome').getBoundingClientRect().toJSON(), hov: (${rootExpr}).matches(':hover'), attr: (${rootExpr}).hasAttribute('data-dse-chrome'), cls: (${rootExpr}).className, from: ${JSON.stringify(from)}, to: ${JSON.stringify(to)}, op: getComputedStyle((${target}).closest('.dse-chrome')).opacity })`);
			throw t.fail(e.message + ' ' + dbg);
		}
	};
	const FORM = `document.querySelector('.modal-container .dse-modal')`;
	const SAVE = `Array.from(document.querySelectorAll('.modal-container .dse-modal button')).find((b) => b.getAttribute('aria-label') === 'Save')`;
	/** Hover onto the card's Edit pencil and really click it (the form may not be open yet when this returns). */
	const clickPencil = async (label, rootExpr) => {
		const pencil = `(${rootExpr}).querySelector('.dse-chrome button[aria-label^="Edit "]')`;
		t.expect(await t.ev(`!!(${pencil})`), `${label}: no Edit pencil - authoringControls is not taking effect`);
		await hoverTo(rootExpr, pencil);
		await t.realClick(pencil);
	};
	const waitFormOpen = (label) => t.waitFor(`!!(${FORM}) && !!${FORM}.querySelector('.dse-form__preview')`, `${label}: the edit form opened`);
	const clickSave = async (label) => {
		await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${label}: Save is enabled`);
		await t.realClick(SAVE);
		await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, `${label}: the form closed after Save`);
	};
	/** Pin the note's first `sel` block to the sidebar (Math.random pinned to an id YAML cannot read as a number, SC-383);
	 *  returns the stamped note and an expression for the panel's connected `sel` root. */
	const pinToSidebar = async (rel, sel) => {
		const noteRoot = t.root(sel);
		await t.waitFor(`!!(${noteRoot})`, 'sidebar: the note card rendered');
		await t.ev(`(() => { window.__lcRandom = Math.random; Math.random = () => 0xabcdef / 0x1000000; return true; })()`);
		// Count Obsidian's `modify` events for the note: the stamp's own is what the panel may rebuild itself for.
		await t.ev(`(() => { window.__lcStampMods = 0; window.__lcStampRef = app.vault.on('modify', (f) => { if (f.path === ${JSON.stringify(rel)}) window.__lcStampMods++; }); return true; })()`);
		try {
			await t.ev(`(${noteRoot}).querySelector('[data-dse-chrome-item="pin"]').click()`);
			const t0 = Date.now();
			while (!t.read(rel).includes('_dse_anchor:')) {
				if (Date.now() - t0 > 15000) throw t.fail(`sidebar: no anchor stamp; disk is ${JSON.stringify(t.read(rel))}`);
				await sleep(100);
			}
		} finally {
			await t.ev(`(() => { if (window.__lcRandom) Math.random = window.__lcRandom; delete window.__lcRandom; return true; })()`);
		}
		const stampedNote = t.read(rel); // the fixture plus the anchor line the pin stamped
		t.expect(stampedNote.replace(/_dse_anchor: [^\n]+\n/, '') === FIXTURES[rel], `sidebar: the pin changed more than the anchor line: ${JSON.stringify(stampedNote)}`);
		const panelRoot = `Array.from((app.workspace.getLeavesOfType('dse-sidebar')[0]?.view.containerEl ?? document.createElement('div')).querySelectorAll('${sel}')).find((x) => x.isConnected)`;
		await t.waitFor(`!!(${panelRoot})`, 'sidebar: the panel mounted');
		// The panel has caught up with the stamp (a condition, not a delay): Obsidian has delivered the stamp's `modify`, the panel's
		// host holds exactly the note's text, and its mounted element is loaded and is the card on screen. Whatever the panel rebuilds
		// for the stamp has then been done before a step clicks anything in it.
		try {
			await t.waitFor(
				`(async () => {
					if (window.__lcStampMods < 1) return false;
					const panel = app.workspace.getLeavesOfType('dse-sidebar')[0]?.view.panels?.[0];
					const host = panel?.host;
					const root = ${panelRoot};
					const child = host?.lastMountedChild;
					if (!host || !root || !child || !child._loaded || !root.closest('.dse-sidebar__panel')) return false;
					const disk = await app.vault.cachedRead(app.vault.getAbstractFileByPath(${JSON.stringify(rel)}));
					return host.cachedContent === disk;
				})()`,
				'sidebar: the panel caught up with the anchor stamp',
				15000,
			);
		} finally {
			await t.ev(`(() => { if (window.__lcStampRef) app.vault.offref(window.__lcStampRef); delete window.__lcStampRef; delete window.__lcStampMods; return true; })()`);
		}
		return { stampedNote, panelRoot };
	};
	return { waitText, waitDisk, hoverTo, FORM, SAVE, clickPencil, waitFormOpen, clickSave, pinToSidebar };
}

/**
 * SC-552 (G-S64): the page-side helpers, installed with `(${gs64Page.toString()})()` - the cards of a pane BY BLOCK (G-S61's rule: a Live Preview card belongs to the
 * n-th counter fence at or after its widget's line, a Reading view card is the n-th in document order), the registry entry of a card, and where that entry's element is
 * drawn now (read-only: no host call).
 */
function gs64Page() {
	const P = (window.__gs64 = { slot: {} });
	const topRoots = (w) => Array.from(w.querySelectorAll('[data-dse-element="counter"]')).filter((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]'));
	const valueOf = (r) => Number(Array.from(r.querySelectorAll('input')).map((i) => i.value).find((v) => v !== ''));
	const nameOf = (r) => r.querySelector('.dse-counter__name')?.textContent ?? '';
	const lineOf = (cm, w) => {
		try {
			return cm.state.doc.lineAt(cm.posAtDOM(w)).number - 1;
		} catch (e) {
			return null;
		}
	};
	P.fences = (cm) => {
		const out = [];
		cm.state.doc.toString().split('\n').forEach((l, i) => {
			if (/^(?:[ ]{0,3}>[ ]?)*```ds-counter\s*$/.test(l)) out.push(i);
		});
		return out;
	};
	P.cardsRaw = (leaf) => {
		if (!leaf || !leaf.view) return [];
		if (leaf.view.getMode() !== 'source') {
			const scope = leaf.view.containerEl.querySelector('.markdown-reading-view');
			return scope ? topRoots(scope).map((root, block) => ({ block, root, name: nameOf(root), value: valueOf(root) })) : [];
		}
		const cm = leaf.view.editor.cm;
		const fl = P.fences(cm);
		const out = [];
		for (const w of Array.from(cm.contentDOM.children).filter((x) => x.classList.contains('cm-embed-block'))) {
			const L = lineOf(cm, w);
			if (L === null) continue;
			const after = fl.filter((x) => x >= L);
			topRoots(w).forEach((root, k) => out.push({ block: fl.indexOf(after[k]), root, name: nameOf(root), value: valueOf(root) }));
		}
		return out.sort((a, b) => a.block - b.block);
	};
	P.cards = (leaf) => P.cardsRaw(leaf).map(({ root, ...rest }) => rest);
	P.root = (leaf, block) => P.cardsRaw(leaf).find((c) => c.block === block)?.root ?? null;
	const reg = () => app.plugins.plugins['draw-steel-elements']?.viewRegistry;
	P.entryOfRoot = (root) => (reg() && root ? [...reg().liveEntries()].find((e) => e.root === root) ?? null : null);
	/** Which block of `leaf` the entry's root is drawn on now (null: not in the pane's card list), and whether the registry released the entry. */
	P.where = (leaf, entry) => {
		if (!entry) return { none: true, released: false, block: null };
		const c = P.cardsRaw(leaf).find((x) => x.root === entry.root);
		return { block: c ? c.block : null, released: !!entry.released, connected: entry.root.isConnected };
	};
	/** The Components on the registry that are not live views: what a form kept open past its view leaves there. Must be 0 whenever no form is kept open. */
	P.holders = () => {
		const r = reg();
		if (!r) return -1;
		const views = new Set(r.liveEntries().map((e) => e.view));
		return r._children.filter((c) => !views.has(c)).length;
	};
	return true;
}

/**
 * SC-536 (G-S56): hooks that hold lookups and file reads at the points the reference guard cares about, and a settle that is a
 * CONDITION (nothing in flight except what we hold, then two painted frames, then the same again), never a delay.
 * `services.refs.resolve` is hooked on the current plugin instance (hook again after a plugin re-enable); `app.vault.read` /
 * `cachedRead` are hooked by path and survive a re-enable.
 */
function gs56Kit(t) {
	const REFUSED = '/Reference loop|nesting too deep/';
	const K = {
		async install() {
			await t.ev(`(() => {
				const K = (window.__gs56 ??= { calls: 0, raws: [], pendingResolve: 0, pendingReads: 0, holdRefs: false, holdPath: null, held: [] });
				if (!K.vaultOrig) {
					K.vaultOrig = {};
					for (const fn of ['cachedRead', 'read']) {
						const orig = app.vault[fn];
						K.vaultOrig[fn] = orig;
						const bound = orig.bind(app.vault);
						app.vault[fn] = (f) => {
							K.pendingReads++;
							const go = () => bound(f).finally(() => K.pendingReads--);
							if (K.holdPath && f && f.path === K.holdPath) return new Promise((res, rej) => K.held.push({ kind: 'read', go: () => go().then(res, rej) }));
							return go();
						};
					}
				}
				const refs = app.plugins.plugins['draw-steel-elements'].frameworkV2.services.refs;
				if (!refs.__gs56) {
					refs.__gs56 = true;
					const real = refs.resolve;
					K.refsOrig = { refs, resolve: real };
					const bound = real.bind(refs);
					refs.resolve = (raw, sp) => {
						K.calls++;
						K.raws.push(raw);
						K.pendingResolve++;
						const go = () => bound(raw, sp).finally(() => { K.pendingResolve--; });
						if (K.holdRefs) return new Promise((res, rej) => K.held.push({ kind: 'resolve', go: () => go().then(res, rej) }));
						return go();
					};
				}
				return true;
			})()`);
		},
		/** Put everything back: no holds, the original read/resolve functions. Held calls that were never released are dropped. */
		uninstall: () =>
			t.ev(`(() => {
				const K = window.__gs56;
				if (!K) return true;
				K.holdRefs = false;
				K.holdPath = null;
				K.held = [];
				for (const fn of Object.keys(K.vaultOrig ?? {})) app.vault[fn] = K.vaultOrig[fn];
				if (K.refsOrig) { K.refsOrig.refs.resolve = K.refsOrig.resolve; delete K.refsOrig.refs.__gs56; }
				delete window.__gs56;
				return true;
			})()`),
		/** Between phases: no holds, nothing held, counters back to zero (a dropped held call never settles on its own). */
		reset: () =>
			t.ev(`(() => {
				const K = window.__gs56;
				K.holdRefs = false;
				K.holdPath = null;
				K.pendingResolve -= K.held.filter((h) => h.kind === 'resolve').length;
				K.pendingReads -= K.held.filter((h) => h.kind === 'read').length;
				K.held = [];
				K.calls = 0;
				K.raws = [];
				return true;
			})()`),
		holdRefs: (on) => t.ev(`(() => { window.__gs56.holdRefs = ${on ? 'true' : 'false'}; return true; })()`),
		holdPath: (p) => t.ev(`(() => { window.__gs56.holdPath = ${JSON.stringify(p)}; return true; })()`),
		held: () => t.ev(`window.__gs56.held.length`),
		/** Release one held call (FIFO or LIFO); returns how many were held before. */
		releaseOne: (lifo) => t.ev(`(() => { const H = window.__gs56.held; if (!H.length) return 0; const n = H.length; (${lifo ? 'H.pop()' : 'H.shift()'}).go(); return n; })()`),
		async releaseAll(lifo) {
			for (;;) {
				if (!(await K.releaseOne(lifo))) return;
				await K.settle();
			}
		},
		async settle(ms = 15000) {
			const C = `(() => { const K = window.__gs56; const hr = K.held.filter((h) => h.kind === 'read').length; const hs = K.held.filter((h) => h.kind === 'resolve').length; return K.pendingReads === hr && (hr > 0 || K.pendingResolve === hs); })()`;
			await t.waitFor(C, 'lookups/reads settled', ms);
			await t.ev(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`);
			await t.waitFor(C, 'lookups/reads settled (2)', ms);
		},
		/** The leaf's top-level feature root in its Reading view. */
		ROOT: (leaf) => `(Array.from(${t.readingScope(leaf)}.querySelectorAll('[data-dse-element="feature"]')).filter((x) => x.isConnected && !x.parentElement.closest('[data-dse-element]'))[0])`,
		/** The cards a scope shows: its feature elements, and how many of those drew a card (the rest drew an error card). */
		tree: (scopeExpr) =>
			t.ev(`(() => { const sc = ${scopeExpr}; if (!sc) return null; const all = Array.from(sc.querySelectorAll('[data-dse-element="feature"]')).filter((x) => x.isConnected); const depth = (el) => { let d = 0; for (let p = el.parentElement; p; p = p.parentElement) if (p.matches && p.matches('[data-dse-element]')) d++; return d; }; const messages = Array.from(sc.querySelectorAll('.dse-error-card-message')).map((e) => e.textContent); return { roots: all.length, cards: all.filter((el) => !el.querySelector(':scope > .dse-error-card')).length, maxDepth: all.reduce((a, el) => Math.max(a, depth(el)), 0), messages, refused: messages.some((x) => ${REFUSED}.test(x)), text: sc.textContent.slice(0, 100) }; })()`),
		/** The same for a leaf's Reading view. */
		st: (leaf) => K.tree(t.readingScope(leaf)),
	};
	return K;
}

/**
 * SC-584 r5 (G-S77): one trial on a callout holding two counters (`SRC`, embedded by `HOST`) in `mode` ('rv' | 'lp'): the form on the LOWER counter's card, opened from the keyboard,
 * after `plus` (the + on that card, at once) or without it; its raw box is renamed (`from` -> `to`) and Save pressed. Returns what the note and the screen say; asserts nothing.
 */
async function gs77Trial(t, { SRC, HOST, mode, plus, from = 'Twin', to = 'Edited' }, judge) {
	const J = JSON.stringify;
	const { FORM, SAVE } = formKit(t);
	const rec = { SRC, mode, plus };
	const valuesOf = () => (t.read(SRC).match(/^[> ]*current_value: (\d+)$/gm) ?? []).map((x) => Number(x.replace(/^[> ]*current_value: /, '')));
	const namesOf = () => (t.read(SRC).match(/^[> ]*name: (\w+)$/gm) ?? []).map((x) => x.replace(/^[> ]*name: /, ''));
	await t.reset(SRC);
	await t.reset(HOST);
	const st = mode === 'rv' ? { mode: 'preview' } : { mode: 'source', source: false };
	await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); const leaf = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); await leaf.setViewState({ type: 'markdown', state: { file: ${J(HOST)}, ...${J(st)} }, active: true }); return true; })()`);
	const E = `app.plugins.plugins['draw-steel-elements'].viewRegistry.liveEntries().filter((e) => e.host.sourcePath === ${J(SRC)} && e.root.isConnected)`;
	await t.waitFor(`${E}.length === 2`, `${SRC} ${mode}: both counters of the embedded callout are drawn`, 15000);
	const ENTRY = `(() => { const es = ${E}; return es.reduce((a, b) => (a.root.getBoundingClientRect().top > b.root.getBoundingClientRect().top ? a : b)); })()`;
	t.expect(await t.ev(`!!(${ENTRY}).root.closest('.internal-embed, .markdown-embed')`), `${SRC} ${mode}: the card is not inside an embed element`);
	const pencil = `((${ENTRY}).root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
	await t.waitFor(`!!${pencil}`, `${SRC} ${mode}: the Edit pencil is drawn`);
	rec.before = valuesOf();
	if (plus) await t.ev(`(${ENTRY}).root.querySelector('button[aria-label^="Increase"]').click()`);
	await t.ev(`${pencil}.focus({ focusVisible: true })`);
	await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
	await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
	await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${SRC} ${mode}: the edit form opened`, 10000);
	await t.sleep(300); // the pin's open-time read of the note is long done
	rec.afterOpen = valuesOf();
	t.expect(await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace('name: ${from}', 'name: ${to}'); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`), `${SRC} ${mode}: the form has no raw box`);
	await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${SRC} ${mode}: Save is enabled`);
	const mp = await t.mark();
	await t.ev(`(${SAVE}).click()`);
	const t0 = Date.now();
	while (Date.now() - t0 < 4000 && !t.read(SRC).includes(`name: ${to}`) && !(await t.noticesSince(mp)).length) await t.sleep(50);
	rec.values = valuesOf();
	rec.names = namesOf();
	rec.notices = await t.noticesSince(mp);
	rec.formOpen = await t.ev(`!!document.querySelector('.modal-container .dse-modal')`);
	const rethrow = judgeNow(judge, rec); // #324: judged while the form, if it stayed open, is still there
	if (rec.formOpen) await t.key('Escape', 'Escape', 27).catch(() => {});
	rethrow();
	return rec;
}

/**
 * SC-595 (G-S83): one hover-preview trial with a REAL mouse (`Input.dispatchMouseEvent` for every move, press and release; the only
 * scripted input is `Input.insertText` for typing). `kind`: 'form' (a counter note: hover the link, + then the pencil, ...), 'stamina'
 * (the stamina bar note) or 'conditions' (the tracker note). Returns a record; asserts nothing but "the thing I need is there".
 *
 * Footguns (measured, SC-595 r1): the pencil sits in the chrome panel above the card, click-through until the card is hovered, so the
 * pointer goes onto the card's top edge directly under the pencil and then straight up (a diagonal leaves the card's box and the panel
 * hides again); a click on the empty spot where the panel was lands on the preview body and turns the preview into a source editor.
 * A card taller than the preview (the tracker) is aimed at its visible top. Obsidian's own "Update Available" Notice is not in the way
 * here (no sidebar clicks). `authoringControls` must be on or there is no pencil. The popover instance is at `view.previewMode.hoverPopover`
 * (Reading view) or `view.hoverPopover` (Live Preview), so cleanup looks in both.
 * A card's own + is written 400 ms after the press, and Obsidian then redraws the section: in a preview and in a Reading pane the SAME card root is moved
 * into it (a Live Preview pane rebuilds the card: a new root). Neither a moved element nor a new one is `:hover`, and a panel above the card cannot get that
 * back from a pointer resting on it: before #332 (a moved card) and #334 (a rebuilt one) the panel vanished there for good. How late the redraw came decided
 * the outcome (85 to 250 ms late was red), so `restThroughRedraw` fixes the order: rest on the pencil, then the redraw, then the press. A held write must be
 * released within the registry's 3 s claim window.
 */
function gs83Kit(t) {
	const J = JSON.stringify;
	const mouse = (type, x, y, extra = {}) => t.cdp.call('Input.dispatchMouseEvent', { type, x, y, ...extra });
	const center = (expr) =>
		t.ev(`(() => { const el = ${expr}; if (!el) return null; if (el.closest('.hover-popover') && !el.matches('[data-dse-element]')) el.scrollIntoView({ block: 'nearest' }); const r0 = el.getBoundingClientRect(); const pop = el.closest('.hover-popover'); let r = r0; if (el.matches('[data-dse-element]') && pop) { const pr = pop.getBoundingClientRect(); const top = Math.max(r0.top, pr.top) + 12; r = { left: r0.left, top, width: r0.width, height: 12 }; } return { x: Math.round(r.left + Math.min(r.width / 2, 40)), y: Math.round(r.top + r.height / 2), w: r.width, h: r.height }; })()`);
	const moveTo = async (expr, mods = 0) => {
		const p = await center(expr);
		t.expect(p && p.w > 0, `nothing to move to: ${expr}`);
		for (let i = 1; i <= 6; i++) await mouse('mouseMoved', p.x - 30 + i * 5, p.y, { modifiers: mods });
		return p;
	};
	const press = async (p) => {
		const base = { button: 'left', clickCount: 1 };
		await mouse('mousePressed', p.x, p.y, { buttons: 1, ...base });
		await mouse('mouseReleased', p.x, p.y, { buttons: 0, ...base });
	};
	const click = async (expr) => press(await moveTo(expr));
	const HITS = (expr, p) => `(() => { const el = ${expr}; const h = document.elementFromPoint(${p.x}, ${p.y}); return !!(el && h && (el === h || el.contains(h))); })()`;
	/** what a pointer that lost its control sees, for the failure message: the card against the one the walk started on, the hit at `p`, the control, the panel; and a screenshot, now (the scenario's own is taken much later) */
	const lost = async (expr, p, label) => {
		const state = await t
			.ev(`(() => { const el = ${expr}; const card = el?.closest('[data-dse-element]'); const h = document.elementFromPoint(${p.x}, ${p.y}); const r = el?.getBoundingClientRect(); const panel = el?.closest('.dse-chrome'); const cs = panel && getComputedStyle(panel); const walk = card?.__gs83walk; return { cardHover: card ? card.matches(':hover') : null, root: !card ? 'gone' : walk?.label === ${J(label)} ? 'same' : 'rebuilt', parent: walk?.label === ${J(label)} ? (walk.parent === card.parentElement ? 'same' : 'other') : null, at: h ? h.nodeName.toLowerCase() + Array.from(h.classList).slice(0, 4).map((c) => '.' + c).join('') : null, control: r ? [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10) : null, panel: cs ? 'pointer-events:' + cs.pointerEvents + ' opacity:' + cs.opacity : null }; })()`)
			.catch((e) => ({ unread: e.message }));
		const shot = await t.shot(`pointer-FAIL-${label.replace(/[^A-Za-z0-9]+/g, '-')}`).catch(() => 'none');
		return `[${label}] ${J(state)} [shot ${shot}]`;
	};
	/** a chrome control (the pencil) is revealed by the pointer hovering the card: onto the card's top edge, then straight up to the control, wait until the point hits it. Returns that point; the pointer rests there */
	const reveal = async (expr, label) => {
		const p = await center(expr);
		const from = await t.ev(`(() => { const r = (${expr}).closest('[data-dse-element]').getBoundingClientRect(); return { x: ${p ? p.x : 0}, y: Math.round(r.top + 10) }; })()`);
		t.expect(from && p, `reveal [${label}]: nothing at ${expr}`);
		await t.ev(`(() => { const card = (${expr}).closest('[data-dse-element]'); card.__gs83walk = { label: ${J(label)}, parent: card.parentElement }; return true; })()`);
		await mouse('mouseMoved', from.x, from.y);
		await t.sleep(120);
		for (let i = 1; i <= 8; i++) {
			await mouse('mouseMoved', from.x + ((p.x - from.x) * i) / 8, from.y + ((p.y - from.y) * i) / 8);
			await t.sleep(30);
		}
		const t0 = Date.now();
		for (;;) {
			if (await t.ev(HITS(expr, p))) break;
			if (Date.now() - t0 > 4000) throw t.fail(`the pointer never hits ${expr} at ${J(p)} ${await lost(expr, p, label)}`);
			await mouse('mouseMoved', p.x + ((Date.now() / 100) % 2), p.y);
			await t.sleep(100);
		}
		return p;
	};
	const clickRevealed = async (expr, label) => press(await reveal(expr, label));
	/** let go of a write `restThroughRedraw` holds and put `vault.process` back; harmless when there is none */
	const releaseWrite = () => t.ev(`(() => { const h = window.__gs83hold; if (!h) return false; delete window.__gs83hold; h.restore(); h.open(); return true; })()`);
	/**
	 * + on a counter card, then its pencil, in the worst order: the + write is held until the pointer rests on the pencil, so the redraw it causes comes under a resting pointer. The pencil must
	 * still be there with no mouse event at all; then the press. Returns the outcome line's words for it. `entries`: page expression for the live registry entries of the card's note where the card is shown.
	 * `rebuilt`: a Live Preview pane, where the redraw is a NEW root (no claim), not the same root moved.
	 */
	const restThroughRedraw = async (entries, src, label, rebuilt = false) => {
		const REG = `app.plugins.plugins['draw-steel-elements'].viewRegistry`;
		const ROOT = `(${entries})[0]?.root`;
		const pencil = `(${ROOT}?.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
		await t.waitFor(`!!${pencil}`, `${label}: the card has an Edit pencil`, 8000);
		try {
			await t.ev(`(() => { const v = app.vault; const own = Object.hasOwn(v, 'process'); const orig = v.process; const h = { restore: () => { if (own) v.process = orig; else delete v.process; } }; const gate = new Promise((r) => { h.open = r; }); v.process = function (file, ...rest) { return file?.path === ${J(src)} ? gate.then(() => orig.call(this, file, ...rest)) : orig.call(this, file, ...rest); }; window.__gs83hold = h; return true; })()`);
			const claims = await t.ev(`${REG}.stats.claims`);
			await t.ev(`(() => { const root = ${ROOT}; root.__gs83before = true; return true; })()`);
			const redrawn = rebuilt ? `!!e && !e.root.__gs83before && !!e.root.querySelector('button[aria-label^="Edit "]')` : `reg.stats.claims > ${claims} && !!e && !e.claiming`;
			await click(`${ROOT}.querySelector('button[aria-label^="Increase"]')`);
			const p = await reveal(pencil, `${label} after +`);
			t.expect(await t.ev(rebuilt ? `!!${ROOT}?.__gs83before` : `${REG}.stats.claims === ${claims}`), `${label}: the card was redrawn before the pointer rested on the pencil: the held + write got through, so this trial did not test the order it is for`);
			await releaseWrite();
			await t.waitFor(`(() => { const reg = ${REG}; const e = (${entries})[0]; return ${redrawn} && !reg.pendingWrites().some((x) => x.host.sourcePath === ${J(src)}) && e.root.isConnected; })()`, `${label}: the + was written and the card ${rebuilt ? 'was rebuilt in' : 'moved into'} its redrawn section`, 8000);
			await t.ev(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`); // the redraw is on screen
			const t0 = Date.now();
			while (!(await t.ev(HITS(pencil, p)))) {
				if (Date.now() - t0 > 500) throw t.fail(`the pencil vanished under the resting pointer when the card's own + redrew it, at ${J(p)} ${await lost(pencil, p, `${label} after +`)}`);
				await t.sleep(50);
			}
			await press(p);
			return "the pencil stayed under the resting pointer when the card's own + redrew it";
		} finally {
			await releaseWrite();
		}
	};
	const E = (src) => `app.plugins.plugins['draw-steel-elements'].viewRegistry.liveEntries().filter((e) => e.host.sourcePath === ${J(src)} && e.root.isConnected && e.root.closest('.hover-popover'))`;
	const ENTRY = (src) => `(${E(src)})[0]`;
	const POPOVER = `document.querySelector('.popover.hover-popover')`;
	const FORM = `document.querySelector('.modal-container .dse-modal')`;
	const RAW = `${FORM}.querySelector('textarea.dse-form__raw')`;
	const SAVE = `Array.from(document.querySelectorAll('.modal-container .dse-modal button')).find((b) => b.getAttribute('aria-label') === 'Save')`;
	const CANCEL = `Array.from(document.querySelectorAll('.modal-container .dse-modal button')).find((b) => b.getAttribute('aria-label') === 'Cancel')`;
	const state = () => t.ev(`({ popover: !!${POPOVER}, modal: !!document.querySelector('.modal-container .dse-modal, .modal-container .dse-condal-modal'), modals: document.querySelectorAll('.modal-container').length })`);
	const openHost = async (host, mode) => {
		await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); const leaf = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); await leaf.setViewState({ type: 'markdown', state: { file: ${J(host)}, mode: ${J(mode === 'lp' ? 'source' : 'preview')}, source: false }, active: true }); app.workspace.setActiveLeaf(leaf, { focus: true }); return true; })()`);
		if (mode === 'lp') await t.ev(`(() => { app.workspace.getMostRecentLeaf().view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
		const LINK = mode === 'lp' ? `document.querySelector('.workspace-leaf.mod-active .cm-content .cm-hmd-internal-link')` : `document.querySelector('.workspace-leaf.mod-active .markdown-reading-view a.internal-link')`;
		await t.waitFor(`!!${LINK}`, `${mode}: the link to the previewed note is drawn`, 10000);
		await t.sleep(500);
		return LINK;
	};
	const hover = async (link, src) => {
		await mouse('mouseMoved', 5, 5);
		await t.sleep(200);
		await moveTo(link, 2); // Ctrl held: page preview in Live Preview needs it
		const t0 = Date.now();
		let triggered = false;
		while (!(await t.ev(`(${E(src)}).length > 0`))) {
			if (Date.now() - t0 > 4000 && !triggered) {
				triggered = true; // the real hover gave no popover in 4 s: ask for it the way a hover does (the mouse path below is unchanged)
				await t.ev(`(() => { const a = ${link}; const leaf = app.workspace.getMostRecentLeaf(); app.workspace.trigger('hover-link', { event: new MouseEvent('mouseover', { ctrlKey: true, clientX: 200, clientY: 200 }), source: 'preview', hoverParent: leaf.view, targetEl: a, linktext: a.getAttribute('data-href') || a.textContent, sourcePath: leaf.view.file.path }); return true; })()`);
			}
			if (Date.now() - t0 > 12000) throw t.fail('no preview card');
			await t.sleep(80);
		}
		return triggered ? 'hover-link trigger' : 'real hover';
	};
	/** Close every modal and hover preview this trial left, and park the pointer away from everything. */
	const cleanup = async () => {
		await mouse('mouseMoved', 5, 5);
		await t.ev(`(() => { document.querySelectorAll('.modal-container').forEach((c) => c.querySelector('.modal-close-button')?.click()); return true; })()`);
		await t.sleep(200);
		await t.ev(`(() => { const v = app.workspace.getMostRecentLeaf().view; for (const o of [v, v.previewMode, v.editMode]) { try { o?.hoverPopover?.hide(); } catch (e) {} } document.querySelectorAll('.popover.hover-popover').forEach((p) => p.remove()); return true; })()`);
		await t.sleep(300);
	};
	return { J, mouse, moveTo, press, click, clickRevealed, restThroughRedraw, E, ENTRY, POPOVER, FORM, RAW, SAVE, CANCEL, state, openHost, hover, cleanup };
}

/**
 * SC-595 (G-S83): the block edit form opened from a hover preview with the real mouse. Returns the record; the scenario judges it.
 * + then the pencil, with the card's own redraw coming under the resting pointer; a press and release in the raw box; typed text; a real click on Save; a new form closed by Escape; a real click outside.
 */
async function gs83FormTrial(t, mode, judge) {
	const K = gs83Kit(t);
	const SRC = 'Lifecycle/gs83-src.md';
	const HOST = 'Lifecycle/gs83-host.md';
	const rec = { mode };
	try {
		await t.reset(SRC);
		await t.reset(HOST);
		const link = await K.openHost(HOST, mode);
		rec.hover = await K.hover(link, SRC);
		await K.moveTo(`${K.ENTRY(SRC)}.root`);
		await t.sleep(250);
		rec.redraw = await K.restThroughRedraw(K.E(SRC), SRC, `form ${mode}`);
		await t.waitFor(`!!${K.FORM}`, `${mode}: the edit form opened`, 10000);
		await t.sleep(300);
		rec.opened = await K.state();
		// the click that used to hide the preview (and the form): a real press and release inside the raw box
		await K.click(K.RAW);
		await t.sleep(400);
		rec.afterRawClick = await K.state();
		if (!(rec.afterRawClick.popover && rec.afterRawClick.modal)) return rec; // the click closed it (the bug): nothing below can be driven
		await t.ev(`(() => { const ta = ${K.RAW}; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
		await t.cdp.call('Input.insertText', { text: '\nnote: sc595' });
		await t.sleep(200);
		await K.click(K.RAW);
		await t.sleep(300);
		rec.typedKept = await t.ev(`!!${K.FORM} && ${K.RAW}.value.includes('note: sc595')`);
		const mp = await t.mark();
		await t.ev(`(() => { ${K.ENTRY(SRC)}.root.__gs83beforeSave = true; return true; })()`);
		await K.click(K.SAVE);
		const t0 = Date.now();
		while (Date.now() - t0 < 4000 && !t.read(SRC).includes('note: sc595')) await t.sleep(50);
		await t.sleep(400);
		rec.saved = t.read(SRC).includes('note: sc595');
		rec.notices = await t.noticesSince(mp);
		rec.afterSave = await K.state();
		// a new form on the same preview: Escape closes the form, the preview stays. Save rebuilds the card (a new root): walk onto THAT card, not onto the old one about to go
		await t.waitFor(`(() => { const root = (${K.ENTRY(SRC)})?.root; return !!root && !root.__gs83beforeSave && !!root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'); })()`, `${mode}: the preview card was rebuilt after Save, with its pencil`, 8000);
		await K.clickRevealed(`(${K.ENTRY(SRC)}.root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`, `form ${mode} after Save`);
		await t.waitFor(`!!${K.FORM}`, `${mode}: the second edit form opened`, 10000);
		await t.sleep(400);
		await t.key('Escape', 'Escape', 27);
		await t.sleep(500);
		rec.afterEscape = await K.state();
		// a third form: a real click on Cancel (the click that CLOSES a modal) closes only the form, the preview stays
		const PENCIL = `(${K.ENTRY(SRC)}.root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
		await t.waitFor(`!!${PENCIL}`, `${mode}: the preview card still has its pencil`, 8000);
		await K.clickRevealed(PENCIL, `form ${mode} after Escape`);
		await t.waitFor(`!!${K.FORM}`, `${mode}: the third edit form opened`, 10000);
		await t.sleep(400);
		await K.click(K.CANCEL);
		await t.sleep(500);
		rec.afterCancel = await K.state();
		// a real click outside the preview closes it, as Obsidian always did
		await K.click(`document.querySelector('.workspace-leaf.mod-active .view-header-title, .workspace-leaf.mod-active .view-header')`);
		const t1 = Date.now();
		while (Date.now() - t1 < 3000 && (await K.state()).popover) await t.sleep(100);
		rec.afterOutside = await K.state();
	} catch (e) {
		rec.error = e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		await K.cleanup();
		rethrow();
	}
	return rec;
}

/** GitHub #332 / #334 (G-S83): + then the pencil on the card in a plain pane, no preview, the same resting pointer: a Reading pane moves the card ('rv'), a Live Preview pane ('lp', the caret out of the block) rebuilds it. */
async function gs83PaneTrial(t, mode, judge) {
	const K = gs83Kit(t);
	const SRC = 'Lifecycle/gs83-src.md';
	const lp = mode === 'lp';
	const ENTRIES = `app.plugins.plugins['draw-steel-elements'].viewRegistry.liveEntries().filter((e) => e.host.sourcePath === ${K.J(SRC)} && e.root.isConnected && !e.root.closest('.hover-popover') && ${lp ? `!!e.root.closest('.cm-content') && ` : ''}e.root.getClientRects().length > 0)`;
	const rec = {};
	try {
		await t.reset(SRC);
		if (lp) {
			await t.open('Lifecycle/other.md');
			await t.ev(`(async () => { const leaf = app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: ${K.J(SRC)}, mode: 'source', source: false }, active: true }); app.workspace.setActiveLeaf(leaf, { focus: true }); leaf.view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
		} else await t.open(SRC);
		await t.waitFor(`(${ENTRIES}).length > 0`, `pane ${mode}: the card is drawn`, 10000);
		await t.sleep(lp ? 800 : 0);
		await K.moveTo(`(${ENTRIES})[0].root`);
		await t.sleep(250);
		rec.redraw = await K.restThroughRedraw(ENTRIES, SRC, `form pane ${mode}`, lp);
		await t.waitFor(`!!${K.FORM}`, `pane ${mode}: the edit form opened`, 10000);
		await t.sleep(300);
		rec.opened = await K.state();
		await t.key('Escape', 'Escape', 27);
		await t.sleep(500);
		rec.afterEscape = await K.state();
	} catch (e) {
		rec.error = e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		await K.cleanup();
		rethrow();
	}
	return rec;
}

/** SC-595 (G-S83): the stamina modal ('stamina') or the tracker's Conditions modal ('conditions') opened from a preview by a real click: a real click on the title leaves it open, Escape closes it. */
async function gs83ModalTrial(t, mode, kind, judge) {
	const K = gs83Kit(t);
	const [src, host] = kind !== 'conditions' ? ['Lifecycle/gs83-stam.md', 'Lifecycle/gs83-stam-host.md'] : ['Lifecycle/tracker.md', 'Lifecycle/gs83-trk-host.md'];
	const MODAL = kind !== 'conditions' ? `document.querySelector('.modal-container .dse-modal')` : `document.querySelector('.modal-container .dse-condal-modal')`;
	const rec = { mode, kind };
	try {
		await t.reset(src);
		await t.reset(host);
		const link = await K.openHost(host, mode);
		rec.hover = await K.hover(link, src);
		await K.moveTo(`${K.ENTRY(src)}.root`);
		await t.sleep(250);
		const opener = kind !== 'conditions' ? `${K.ENTRY(src)}.root.querySelector('[data-dse-control="stamina.bar"]')` : `${K.ENTRY(src)}.root.querySelectorAll('.dse-cond--add')[0]`;
		await t.waitFor(`!!(${opener})`, `${mode} ${kind}: the opener is drawn`, 8000);
		if (kind === 'stamtext') {
			// a real press ON a text node inside the bar (the "15"): Obsidian's click-to-edit helper then waits 150 ms, not 10, before it pushes its keymap scope
			const pt = await t.ev(`(() => { const op = ${opener}; const w = document.createTreeWalker(op, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (!n.textContent.trim()) continue; const r = new Range(); r.selectNodeContents(n); const q = r.getClientRects()[0]; if (q && q.width > 2) { const x = Math.round(q.left + q.width / 2); const y = Math.round(q.top + q.height / 2); const h = document.elementFromPoint(x, y); return { x, y, text: n.textContent.trim().slice(0, 20), digit: /\\d/.test(n.textContent), onText: !!h && h === n.parentElement, inBar: !!h && op.contains(h), hit: h ? (h.className || h.nodeName).toString().slice(0, 40) : null }; } } return null; })()`);
			t.expect(!!pt, `${mode} ${kind}: no text node to press in the stamina bar`);
			// the press must land ON the bar's number text (the 150 ms helper path), not beside it: check what is under the point, and say so in the outcome line
			t.expect(pt.digit && pt.onText && pt.inBar, `${mode} ${kind}: the press point is not on the bar's number text: ${JSON.stringify(pt)}`);
			rec.hit = `"${pt.text}" on ${pt.hit}`;
			await K.mouse('mouseMoved', pt.x, pt.y);
			await t.sleep(200);
			await K.press(pt);
			await t.waitFor(`!!${MODAL}`, `${mode} ${kind}: the modal opened`, 8000);
			await t.sleep(450); // past the helper's 150 ms push: Escape now must reach the modal's scope
			rec.opened = await K.state();
			await t.key('Escape', 'Escape', 27);
			await t.sleep(500);
			rec.afterEscape = await K.state();
			return rec;
		}
		await K.clickRevealed(opener, `${kind} modal ${mode}`);
		await t.waitFor(`!!${MODAL}`, `${mode} ${kind}: the modal opened`, 8000);
		await t.sleep(300);
		rec.opened = await K.state();
		await K.click(`(${MODAL}).closest('.modal').querySelector('.modal-title') || (${MODAL})`);
		await t.sleep(500);
		rec.afterTitleClick = await K.state();
		if (!(rec.afterTitleClick.popover && rec.afterTitleClick.modal)) return rec; // the click closed it (the bug): nothing below can be driven
		if (kind === 'conditions') {
			// "Add condition" redraws its own control inside the click: the target is detached when the click reaches the document
			await K.click(`(${MODAL}).closest('.modal-container').querySelector('button[aria-label="Add condition"]')`);
			await t.sleep(400);
			rec.afterAdd = await K.state();
		} else {
			// the free-heal confirmation (a second modal over this one): Confirm is the click that CLOSES it, the Stamina modal and its staged heal stay
			await K.click(`document.querySelector('.modal-container [data-dse-control="sedit.spend-recovery"]')`);
			await t.waitFor(`!!document.querySelector('[data-dse-control="sedit.free-heal.confirm"]')`, `${mode} ${kind}: the free-heal confirmation opened`, 6000);
			rec.freeHealOpen = await K.state();
			await K.click(`document.querySelector('[data-dse-control="sedit.free-heal.confirm"]')`);
			await t.sleep(500);
			rec.afterConfirm = await K.state();
			rec.healStaged = await t.ev(`(document.querySelector('.modal-container .dse-modal .dse-modal__footer .dse-btn--accent')?.textContent ?? '')`);
		}
		await t.key('Escape', 'Escape', 27);
		await t.sleep(500);
		// the first Escape in the open "Add condition" combobox backs out of just that (SC-431), the second closes the modal
		if (kind === 'conditions' && (await K.state()).modal) {
			await t.key('Escape', 'Escape', 27);
			await t.sleep(500);
		}
		rec.afterEscape = await K.state();
	} catch (e) {
		rec.error = e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		await K.cleanup();
		rethrow();
	}
	return rec;
}

/**
 * SC-597 (G-S87): a modal opened from a hover preview by the KEYBOARD. `opener`: 'stam-enter' / 'stam-space' (Enter / Space on the stamina bar) or 'mont-enter' (Enter on a montage board cell).
 * Real mouse for the hover and every click (gs83Kit), a script `.focus()` on the opener and a real CDP key (Input.dispatchKeyEvent) for the key; the pointer rests on the card inside the preview. Returns a record; the scenario judges it.
 * Footgun (measured, SC-597 r1): a CDP `keyDown` with no `text` does NOT activate a real `<button>` (no keypress), so a trial whose opener is a real button must send `text: '\r'`; the two openers here are `div`s with a keydown handler, which a
 * bare keyDown reaches.
 */
async function gs87Trial(t, mode, opener, judge) {
	const K = gs83Kit(t);
	const isMont = opener.startsWith('mont');
	const [src, host] = isMont ? ['Lifecycle/gs87-mont.md', 'Lifecycle/gs87-mont-host.md'] : ['Lifecycle/gs83-stam.md', 'Lifecycle/gs83-stam-host.md'];
	const MODAL = `document.querySelector('.modal-container .dse-modal')`;
	const OPENER = isMont ? `(${K.ENTRY(src)}).root.querySelector('.dse-mt__cell[role="button"][tabindex="0"]')` : `(${K.ENTRY(src)}).root.querySelector('[data-dse-control="stamina.bar"]')`;
	const rec = { mode, opener };
	const pressKey = async () => {
		await t.ev(`(() => { (${OPENER}).focus(); return true; })()`); // keyboard focus on the opener; no click anywhere
		if (opener.endsWith('space')) await t.key(' ', 'Space', 32);
		else await t.key('Enter', 'Enter', 13);
	};
	try {
		await t.reset(src);
		await t.reset(host);
		const link = await K.openHost(host, mode);
		rec.hover = await K.hover(link, src);
		await t.waitFor(`!!(${OPENER})`, `${mode} ${opener}: the opener is drawn`, 8000);
		await K.moveTo(`${K.ENTRY(src)}.root`); // the pointer rests on the card, inside the preview
		await t.sleep(400);
		await pressKey();
		await t.sleep(1500); // the bug: the preview and the modal were both gone ~300 ms after the key, with the pointer resting and no input
		rec.at1500 = await K.state();
		if (!(rec.at1500.popover && rec.at1500.modal)) return rec;
		await K.click(`(${MODAL}).closest('.modal').querySelector('.modal-title') || (${MODAL})`);
		await t.sleep(500);
		rec.afterTitleClick = await K.state();
		if (!(rec.afterTitleClick.popover && rec.afterTitleClick.modal)) return rec;
		if (!isMont) {
			// an Apply write: Healing 3, then a real click on Apply (15 -> 18)
			await t.ev(`(() => { const i = document.querySelector('.modal-container [data-dse-control="sedit.apply-amount"]'); i.focus(); i.select(); return true; })()`);
			await t.cdp.call('Input.insertText', { text: '3' });
			await K.click(`document.querySelector('.modal-container [data-dse-control="sedit.healing"]')`);
			await t.sleep(250);
			const m = await t.mark();
			await K.click(`document.querySelector('.modal-container [data-dse-control="sedit.apply"]')`);
			const t0 = Date.now();
			while (Date.now() - t0 < 4000 && !/current_stamina: 18/.test(t.read(src))) await t.sleep(50);
			await t.sleep(400);
			rec.saved = /current_stamina: 18/.test(t.read(src));
			rec.notices = await t.noticesSince(m);
			rec.afterApply = await K.state();
			// the same key again, then Escape 450 ms later (past the popover's 150 ms helper): only the modal closes
			await t.waitFor(`!!(${OPENER})`, `${mode} ${opener}: the bar is redrawn`, 8000);
			await pressKey();
			await t.sleep(450);
			rec.reopened = await K.state();
			await t.key('Escape', 'Escape', 27);
			await t.sleep(500);
			rec.afterEscape = await K.state();
		} else {
			await t.key('Escape', 'Escape', 27);
			await t.sleep(500);
			rec.afterEscape = await K.state();
		}
		// the pointer leaves the preview and rests 1.2 s: it stays (the preview is focused, as after a click)
		await K.mouse('mouseMoved', 700, 700);
		await K.mouse('mouseMoved', 5, 300);
		await t.sleep(1200);
		rec.afterRest = await K.state();
		// a real click outside closes it: the popover's own window click listener
		await K.click(`document.querySelector('.workspace-leaf.mod-active .view-header-title, .workspace-leaf.mod-active .view-header')`);
		const t1 = Date.now();
		while (Date.now() - t1 < 3000 && (await K.state()).popover) await t.sleep(100);
		rec.afterOutside = await K.state();
	} catch (e) {
		rec.error = e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		await K.cleanup();
		rethrow();
	}
	return rec;
}

/**
 * SC-598 (G-S91): the stamina modal opened from a hover preview by a REAL press on the bar's number text (the click-to-edit helper then waits 150 ms before it focuses the preview), then a second real press inside the modal soon after.
 * `target`: 'title' (a press on the modal title), 'dblq' (a double-click whose second press is sent 10 ms after the first release, without waiting for it: it is queued while the modal opens, and lands on the backdrop) or 'apply' (a press on the
 * Apply input, then Healing 3 + a real click on Apply) or 'reopen' (open, wait past the helper's 150 ms, Escape, then open AGAIN from the now focused preview with the same press and press the title: the base turned the preview into a source editor, keyboard focus inside it behind the open window). The in-page gap between the two trusted clicks is recorded (`gap`). Returns a record; the scenario judges it.
 * Footguns (measured, SC-598 r1): the second press must come within 150 ms of the opening click, so it is sent as soon as its point is known (no sleep); the press point must hit the number's own element (G-S83 `stamtext`).
 * SC-616: title / apply / reopen release the second press only after an in-page 11 ms timer (see the comment at the press; for `reopen` it changes nothing, the preview is already focused and gets no synthetic click), and `gapEnd` is the validity measure: the second click's capture minus the END of the opening click's dispatch (`gap`, from its start, stays for the messages).
 * Every call starts from fresh state (both fixtures rewritten, the host reopened, the hover and pointer redone; `K.cleanup` closes the modal and the preview), so the scenario may re-run a call.
 */
async function gs91Trial(t, mode, target, judge) {
	const K = gs83Kit(t);
	const J = JSON.stringify;
	const [src, host] = ['Lifecycle/gs83-stam.md', 'Lifecycle/gs83-stam-host.md'];
	const MODAL = `document.querySelector('.modal-container .dse-modal')`;
	const OPENER = `(${K.ENTRY(src)}).root.querySelector('[data-dse-control="stamina.bar"]')`;
	const rec = { mode, target };
	const st = () =>
		t.ev(`(() => { const pop = document.querySelector('.popover.hover-popover'); const a = document.activeElement; return { popover: !!pop, modal: !!${MODAL}, editing: !!pop && pop.classList.contains('is-editing'), editor: !!pop && !!Array.from(pop.querySelectorAll('.markdown-source-view, .cm-editor')).find((e) => e.offsetParent !== null), focusInPreview: !!(a && a.closest('.hover-popover')) }; })()`);
	try {
		await t.reset(src);
		await t.reset(host);
		const link = await K.openHost(host, mode);
		rec.hover = await K.hover(link, src);
		await t.waitFor(`!!(${OPENER})`, `${mode} ${target}: the bar is drawn`, 8000);
		await K.moveTo(`${K.ENTRY(src)}.root`);
		await t.sleep(400);
		// a real press ON the bar's number text (the "15"): the helper then waits 150 ms, not 10, before it focuses the preview
		const pt = await t.ev(`(() => { const op = ${OPENER}; op.scrollIntoView({ block: 'nearest' }); const w = document.createTreeWalker(op, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (!n.textContent.trim()) continue; const r = new Range(); r.selectNodeContents(n); const q = r.getClientRects()[0]; if (q && q.width > 2) { const x = Math.round(q.left + q.width / 2); const y = Math.round(q.top + q.height / 2); const h = document.elementFromPoint(x, y); return { x, y, text: n.textContent.trim().slice(0, 20), digit: /\\d/.test(n.textContent), onText: !!h && h === n.parentElement, inBar: !!h && op.contains(h), hit: h ? (h.className || h.nodeName).toString().slice(0, 40) : null }; } } return null; })()`);
		t.expect(!!pt, `${mode} ${target}: no text node to press in the stamina bar`);
		t.expect(pt.digit && pt.onText && pt.inBar, `${mode} ${target}: the press point is not on the bar's number text: ${J(pt)}`);
		rec.hit = `"${pt.text}" on ${pt.hit}`;
		await K.mouse('mouseMoved', pt.x, pt.y);
		await t.sleep(200);
		if (target === 'reopen') {
			// the first open: a real press on the number, past the helper's 150 ms (the preview is focused, `.is-editing`), then Escape closes only the modal
			await K.press(pt);
			await t.waitFor(`!!${MODAL}`, `${mode} ${target}: the first open did not open the modal`, 8000);
			await t.sleep(450);
			rec.firstOpen = await st();
			await t.key('Escape', 'Escape', 27);
			await t.sleep(500);
			rec.afterFirstClose = await st();
			await K.mouse('mouseMoved', pt.x, pt.y);
			await t.sleep(200);
		}
		// every click at the window, to measure the gap between the two trusted ones in the page's own clock: capture (`end: false`) and, for the
		// opening click, the end of its dispatch (window bubble, `end: true`; on the base Obsidian's click-to-edit helper armed its 150 ms timer for this click just before, at the embed container; on the head the 10 ms one is armed just after)
		await t.ev(`(() => { window.__gs91 = []; if (!window.__gs91l) { window.__gs91l = true; window.addEventListener('click', (e) => window.__gs91?.push({ t: performance.now(), trusted: e.isTrusted, end: false }), true); window.addEventListener('click', (e) => window.__gs91?.push({ t: performance.now(), trusted: e.isTrusted, end: true })); } return true; })()`);
		const b1 = { button: 'left', clickCount: 1 };
		const b2 = { button: 'left', clickCount: 2 };
		if (target === 'dblq') {
			await K.mouse('mousePressed', pt.x, pt.y, { buttons: 1, ...b1 });
			await t.sleep(70);
			const rel1 = K.mouse('mouseReleased', pt.x, pt.y, { buttons: 0, ...b1 });
			await new Promise((r) => setTimeout(r, 10));
			const pr2 = K.mouse('mousePressed', pt.x, pt.y, { buttons: 1, ...b2 });
			await rel1;
			await pr2;
			await t.sleep(70);
			await K.mouse('mouseReleased', pt.x, pt.y, { buttons: 0, ...b2 });
		} else {
			await K.press(pt);
			// ONE evaluation gives the point and what it hits (the vacuity gate below measures this lead)
			const p2 = await t.ev(
				target === 'title' || target === 'reopen'
					? `(() => { const el = document.querySelector('.modal-container .modal-title'); if (!el) return null; const r = el.getBoundingClientRect(); const x = Math.round(r.left + Math.min(r.width / 2, 40)); const y = Math.round(r.top + r.height / 2); const h = document.elementFromPoint(x, y); return { x, y, hit: h ? String(h.className || h.nodeName).slice(0, 40) : null }; })()`
					: `(() => { const el = document.querySelector('.modal-container [data-dse-control="sedit.apply-amount"]'); if (!el) return null; const r = el.getBoundingClientRect(); const x = Math.round(r.left + r.width / 2); const y = Math.round(r.top + r.height / 2); const h = document.elementFromPoint(x, y); return { x, y, hit: h ? String(h.className || h.nodeName).slice(0, 40) : null }; })()`,
			);
			t.expect(!!p2, `${mode} ${target}: the modal did not open from the press on the number`);
			rec.p2Hit = p2.hit;
			await K.mouse('mouseMoved', p2.x, p2.y);
			// The release waits for an in-page 11 ms timer armed once the press has been handled. DOM timers run in due order, so Obsidian's helper timer
			// for SC-598's synthetic click (10 ms, armed during the opening click, before this press) has run first: the trial tests what SC-598 promises,
			// a click after the preview had its 10 ms. A release sent at once raced that timer (queued input is handled before a due timer): SC-598's
			// documented residual, which hid the preview in 2 of 17 plain runs (SC-616). On the base the helper's timer is 150 ms, still not due, so the trial stays red there.
			// (reopen: the preview is already focused, so there is no synthetic click and no 10 ms timer; the hold changes nothing there, and that trial tests the 150 ms editor switch.)
			await K.mouse('mousePressed', p2.x, p2.y, { buttons: 1, ...b1 });
			await t.ev(`new Promise((r) => setTimeout(() => r(true), 11))`);
			await K.mouse('mouseReleased', p2.x, p2.y, { buttons: 0, ...b1 });
		}
		rec.gap = await t.ev(`(() => { const c = (window.__gs91 || []).filter((x) => x.trusted && !x.end); return c.length >= 2 ? Math.round(c[1].t - c[0].t) : null; })()`);
		// from the END of the opening click's dispatch to the second click: on the base the helper's 150 ms timer was armed then, so a value under 140 means the click came before it
		rec.gapEnd = await t.ev(`(() => { const a = window.__gs91 || []; const c = a.filter((x) => x.trusted && !x.end); const e = a.filter((x) => x.trusted && x.end); return c.length >= 2 && e.length >= 1 ? Math.round(c[1].t - e[0].t) : null; })()`);
		await t.sleep(700);
		rec.at700 = await st();
		if (target === 'apply' && rec.at700.popover && rec.at700.modal) {
			await t.ev(`(() => { const i = document.querySelector('.modal-container [data-dse-control="sedit.apply-amount"]'); i.focus(); i.select(); return true; })()`);
			await t.cdp.call('Input.insertText', { text: '3' });
			await K.click(`document.querySelector('.modal-container [data-dse-control="sedit.healing"]')`);
			await t.sleep(250);
			const m = await t.mark();
			await K.click(`document.querySelector('.modal-container [data-dse-control="sedit.apply"]')`);
			const t0 = Date.now();
			while (Date.now() - t0 < 4000 && !/current_stamina: 18/.test(t.read(src))) await t.sleep(50);
			await t.sleep(400);
			rec.saved = /current_stamina: 18/.test(t.read(src));
			rec.notices = await t.noticesSince(m);
			rec.afterApply = await st();
		} else if ((target === 'title' || target === 'reopen') && rec.at700.modal) {
			await t.key('Escape', 'Escape', 27);
			await t.sleep(500);
			rec.afterEscape = await st();
		}
		if ((await st()).popover) {
			// the pointer leaves the preview and rests 1.2 s: it stays; a real click outside closes it
			await K.mouse('mouseMoved', 700, 700);
			await K.mouse('mouseMoved', 5, 300);
			await t.sleep(1200);
			rec.afterRest = await st();
			await K.click(`document.querySelector('.workspace-leaf.mod-active .view-header-title, .workspace-leaf.mod-active .view-header')`);
			const t1 = Date.now();
			while (Date.now() - t1 < 3000 && (await st()).popover) await t.sleep(100);
			rec.afterOutside = await st();
		}
	} catch (e) {
		rec.error = e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		await K.cleanup();
		rethrow();
	}
	return rec;
}

/**
 * SC-594 (G-S92): one card write from a hover preview of a heading / block / whole-note link. A real Ctrl-hover shows the preview (gs83Kit), the pointer rests on the card, then `how`:
 *  - 'click': a real mouse click on + (`second` > 0: a second real click that many ms later, once the card is redrawn);
 *  - 'x-then-y': the pointer goes from the first link's preview onto the second link (T1 shape: both previews are real, the second opens with the first still the parent's popover), then a real click on + in the SECOND preview;
 *  - 'edit-script': the hovered counter is edited from outside (`vault.process`, A -> 9, or an identical counter added above the first counter when `add`, or the `## Other` section moved above `## Tracker` when `swap`: the metadata cache then lags and the hovered heading's old line holds `## Other`) and + is clicked by a SCRIPT in the SAME page task,
 *    inside the 17-44 ms before the preview redraws (measured, SC-594 r1: a real mouse click sent after the edit lands after the redraw and writes nothing).
 * Returns the record; the scenario judges it. Footgun: the + button is looked up AFTER the edit resolved, inside the same task (the old card is still on screen then).
 */
async function gs92Trial(t, { id, mode, how = 'click', second = 0, add = false, swap = false }, judge) {
	const K = gs83Kit(t);
	const J = JSON.stringify;
	const SRC = `Lifecycle/gs92-${id}-src.md`;
	const HOST = `Lifecycle/gs92-${id}-host.md`;
	const valuesOf = () => (t.read(SRC).match(/^[> ]*current_value: (\d+)$/gm) ?? []).map((x) => Number(x.replace(/^[> ]*current_value: /, '')));
	const BTN = `(${K.E(SRC)})[0].root.querySelector('button[aria-label^="Increase"]')`;
	const rec = { id, mode, how };
	try {
		await t.reset(SRC);
		await t.reset(HOST);
		const link = await K.openHost(HOST, mode);
		rec.hover = await K.hover(link, SRC);
		await t.sleep(400);
		if (how === 'x-then-y') {
			const Y = `document.querySelectorAll('.workspace-leaf.mod-active .markdown-reading-view a.internal-link')[1]`;
			await K.moveTo(Y, 2);
			const ty = Date.now();
			while (!(await t.ev(`Array.from(document.querySelectorAll('.hover-popover h2')).some((h) => h.textContent === 'Other') && (${K.E(SRC)}).length > 0`))) {
				if (Date.now() - ty > 8000) throw t.fail('the second preview never opened');
				const r = await t.ev(`(() => { const b = (${Y}).getBoundingClientRect(); return [Math.round(b.left + 10 + (Date.now() / 50) % 3), Math.round(b.top + b.height / 2)]; })()`);
				await K.mouse('mouseMoved', r[0], r[1], { modifiers: 2 });
				await t.sleep(100);
			}
			await t.sleep(500);
		}
		await K.moveTo(`(${K.E(SRC)})[0].root`);
		await t.sleep(300);
		rec.before = valuesOf();
		const before = t.read(SRC);
		const mk = await t.mark();
		if (how === 'edit-script') {
			const EDIT = swap
				? String.raw`(c) => c.replace(/(## Tracker\n\n\x60\x60\x60ds-counter[\s\S]*?\x60\x60\x60\n\n)(## Other\n\n\x60\x60\x60ds-counter[\s\S]*?\x60\x60\x60\n\n)/, '$2$1')`
				: add
				? `(c) => c.replace('TOP\\n', '\x60\x60\x60ds-counter\\nname: Twin\\ncurrent_value: 5\\nmax_value: 20\\nmin_value: 0\\n\x60\x60\x60\\n\\nadded\\n\\nTOP\\n')`
				: `(c) => c.replace('current_value: 5', 'current_value: 9')`;
			rec.clicked = await t.ev(`(async () => { await app.vault.process(app.vault.getAbstractFileByPath(${J(SRC)}), ${EDIT}); const b = ${BTN}; if (!b) return false; b.click(); return true; })()`);
			rec.edited = t.read(SRC);
		} else {
			await K.click(BTN);
			if (second > 0) {
				await t.sleep(second);
				rec.beforeSecond = valuesOf();
				await t.waitFor(`!!(${K.E(SRC)})[0]`, 'the card for the second click', 5000);
				await K.click(BTN);
			}
		}
		// a real click: wait for the write (or the Notice), at most 3.5 s; a scripted one is judged after the same settle time
		const landed = () => (how === 'edit-script' ? false : second > 0 ? valuesOf().includes(7) : t.read(SRC) !== before);
		const t0 = Date.now();
		while (Date.now() - t0 < 3500 && !landed() && !(await t.noticesSince(mk)).length) await t.sleep(50);
		await t.sleep(1500);
		rec.after = valuesOf();
		rec.note = t.read(SRC);
		rec.notices = (await t.noticesSince(mk)).filter((x) => /changed on disk first|can't tell where/.test(x));
	} catch (e) {
		rec.error = e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		await K.cleanup();
		rethrow();
	}
	return rec;
}

/**
 * SC-596 (G-S96): one Edit form opened from an embed (`kind` 'embed') or a hover preview ('hover') of part of SRC in the moment between an outside write and the redraw it causes, then Save. In ONE page task: the vault write resolves (A -> 9), then a script
 * clicks A's pencil (the part is still the one drawn before the edit: `staleAtOpen`; a real press lands in that 36-114 ms window only by chance). `pane`: SRC is also open in a second pane (Reading view), so the form is kept open past its card
 * (SC-552 `keepFormOpenOn`). The raw box's name is changed and Save pressed; the record has the note after the outside edit (`edited`), the note after Save (`note`), the Notices, whether the form is still open. Judged by the scenario.
 * `last`: A is the LAST `current_value: 5` of SRC (else the first).
 */
async function gs96Cell(t, { id, mode, kind, pane, last }, judge) {
	const K = gs83Kit(t);
	const J = JSON.stringify;
	const SRC = `Lifecycle/gs96-${id}-src.md`;
	const HOST = `Lifecycle/gs96-${id}-host.md`;
	const rec = { id, kind, mode, pane };
	const valuesOf = () => (t.read(SRC).match(/^[> ]*current_value: (\d+)$/gm) ?? []).map((x) => Number(x.replace(/^[> ]*current_value: /, '')));
	const namesOf = () => (t.read(SRC).match(/^[> ]*name: (\w+)$/gm) ?? []).map((x) => x.replace(/^[> ]*name: /, ''));
	const FORM = `document.querySelector('.modal-container .dse-modal')`;
	try {
		await t.reset(SRC);
		await t.reset(HOST);
		const inPart = kind === 'hover' ? `e.root.closest('.hover-popover')` : `e.root.closest('.internal-embed, .markdown-embed')`;
		const ES = `app.plugins.plugins['draw-steel-elements'].viewRegistry.liveEntries().filter((e) => e.host.sourcePath === ${J(SRC)} && e.root.isConnected && ${inPart})`;
		const splitPane = async () => {
			await t.ev(`(async () => { const leaf = app.workspace.getLeaf('split'); await leaf.setViewState({ type: 'markdown', state: { file: ${J(SRC)}, mode: 'preview' }, active: false }); return true; })()`);
			await t.sleep(600);
		};
		if (kind === 'hover') {
			const link = await K.openHost(HOST, mode);
			if (pane) {
				await splitPane();
				await t.ev(`(() => { const l = app.workspace.getLeavesOfType('markdown').find((x) => x.view.file?.path === ${J(HOST)}); app.workspace.setActiveLeaf(l, { focus: true }); return true; })()`);
				await t.sleep(300);
			}
			rec.hover = await K.hover(link, SRC);
			await t.sleep(400);
			await K.moveTo(`(${ES})[0].root`);
			await t.sleep(300);
		} else {
			const st = mode === 'rv' ? { mode: 'preview' } : { mode: 'source', source: false };
			await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); const leaf = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); await leaf.setViewState({ type: 'markdown', state: { file: ${J(HOST)}, ...${J(st)} }, active: true }); return true; })()`);
			if (mode === 'lp') await t.ev(`(() => { app.workspace.getMostRecentLeaf().view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
			if (pane) await splitPane();
			await t.waitFor(`(${ES}).length === 1`, `${id}: the embedded card is drawn`, 15000);
		}
		const PENCIL = `((${ES})[0].root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
		await t.waitFor(`!!${PENCIL}`, `${id}: the pencil is drawn`, 8000);
		rec.before = valuesOf();
		const mk = await t.mark();
		const EDIT = last
			? `(c) => { const i = c.lastIndexOf('current_value: 5'); return c.slice(0, i) + 'current_value: 9' + c.slice(i + 'current_value: 5'.length); }`
			: `(c) => c.replace('current_value: 5', 'current_value: 9')`;
		rec.open = await t.ev(`(async () => {
			const e = (${ES})[0];
			const host = e.host;
			await app.vault.process(app.vault.getAbstractFileByPath(${J(SRC)}), ${EDIT});
			const b = ${PENCIL};
			if (!b) return { clicked: false };
			const sec = (() => { try { return host.ctx.getSectionInfo(host.containerEl); } catch (err) { return null; } })();
			b.click();
			return { clicked: true, opened: !!${FORM}, staleAtOpen: !!sec && sec.text.includes('current_value: 5') && !sec.text.includes('current_value: 9') };
		})()`);
		rec.edited = t.read(SRC);
		await t.sleep(1500);
		rec.formOpenBeforeSave = await t.ev(`!!${FORM}`);
		if (rec.formOpenBeforeSave) {
			const SAVE = `Array.from(document.querySelectorAll('.modal-container .dse-modal button')).find((b) => b.getAttribute('aria-label') === 'Save')`;
			rec.renamed = await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace('name: Twin', 'name: Edited'); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
			await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${id}: Save is enabled`, 5000);
			await t.ev(`(${SAVE}).click()`);
			const t0 = Date.now();
			while (Date.now() - t0 < 3000 && !t.read(SRC).includes('name: Edited') && !(await t.noticesSince(mk)).length) await t.sleep(50);
			await t.sleep(400);
			rec.formOpenAfterSave = await t.ev(`!!${FORM}`);
		}
		rec.note = t.read(SRC);
		rec.values = valuesOf();
		rec.names = namesOf();
		const aIdx = last ? rec.names.length - 1 : 0;
		rec.wrote = !rec.names.includes('Edited') ? 'nothing' : rec.names.indexOf('Edited') === aIdx ? 'A (own)' : 'TWIN';
		rec.notices = (await t.noticesSince(mk)).filter((x) => /Draw Steel Elements/.test(x));
	} catch (e) {
		rec.error = e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		// a refused Save leaves the form open (and a kept-open form outlives its card): Cancel it, then Escape, until no modal is left
		for (let i = 0; i < 5 && (await t.ev(`!!document.querySelector('.modal-container')`)); i++) {
			await t.ev(`(() => { const b = Array.from(document.querySelectorAll('.modal-container .dse-modal button')).find((x) => x.getAttribute('aria-label') === 'Cancel'); if (b) b.click(); return true; })()`);
			await t.sleep(200);
			if (await t.ev(`!!document.querySelector('.modal-container')`)) await t.key('Escape', 'Escape', 27).catch(() => {});
			await t.sleep(200);
		}
		rec.modalsLeft = await t.ev(`document.querySelectorAll('.modal-container').length`);
		await K.cleanup();
		await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
		rethrow();
	}
	return rec;
}

// SC-601 (G-S97): the compendium search (an Obsidian SuggestModal, not a DseModal) opened while a hover preview is a source editor. Two compendium
// entries for the search to offer, both real statblocks (the goblin fixture of the jest suite, renamed) so the snapshot command can resolve either.
const gs97Statblock = (slug, title) =>
	fs
		.readFileSync(path.join(dir, '..', 'test', 'fixtures', 'md-dse', 'monster', 'goblin', 'statblock', 'goblin-stinker.md'), 'utf8')
		.replace(/goblin-stinker/g, slug)
		.replace(/Goblin Stinker/g, title)
		.replace('monster.goblin.statblock', 'monster.statblock');
Object.assign(FIXTURES, {
	'Compendium/gs97/gsprobe-goblin.md': gs97Statblock('gsprobe-goblin', 'Gsprobe Goblin'),
	'Compendium/gs97/gsprobe-kobold.md': gs97Statblock('gsprobe-kobold', 'Gsprobe Kobold'),
});
const GS97_CMD = 'draw-steel-elements:insert-compendium-reference';
const GS97_BLOCK_CMD = 'draw-steel-elements:insert-compendium-block';
const GS97_SRC_TEXT = (k) => `# gs97 ${k}\n\nalpha line one of the note\n\nbeta line two of the note body\n\nEND\n`;
let gs97Seq = 0;

/**
 * One trial of G-S97. `where` 'hover': a real Ctrl-hover on a link, then a real press on the preview's prose (Obsidian's click-to-edit helper turns the preview into a
 * source editor and sets `workspace.activeEditor` to the embed); 'pane': the same note in a pane (source mode). `open`: 'cmd' (executeCommandById, what a hotkey runs),
 * 'block' (the snapshot command), 'palette' (a real Ctrl+P, the typed name, Enter). `press`: a real press at 'input' | 'box' | 'bg' (the backdrop) | 'suggestion' | null.
 * `pick`: 'click' (a real press on the first suggestion) | 'keys' (ArrowDown + Enter) | null. `hide`: the preview is hidden by script (Obsidian's own `hide()`) while the
 * search is open (the choose-time backstop); `hideDuring`: the preview is hidden by script from inside `compendiumIndex.getEntity` (a one-shot page-side wrapper), i.e. AFTER the
 * choose-time check and before the snapshot is written (the block command's late re-check). All real CDP input. Returns what it measured and the list of broken expectations.
 */
async function gs97Trial(t, { name, where = 'hover', open = 'cmd', press = null, pick = null, hide = false, hideDuring = false }) {
	const K = gs83Kit(t);
	const J = JSON.stringify;
	const bad = t.cellProblems();
	const rec = { name };
	const OURS = `Array.from(document.querySelectorAll('.modal-container .prompt')).find((p) => (p.querySelector('input.prompt-input')?.placeholder ?? '').startsWith('Search '))`;
	const ANY_PROMPT = `document.querySelector('.modal-container .prompt')`;
	const desc = `(h) => h ? h.tagName + '.' + String(h.className).replace(/\\s+/g, '.').slice(0, 48) : null`;
	const state = () =>
		t.ev(`(() => { const pop = document.querySelector('.popover.hover-popover'); const ae = app.workspace.activeEditor;
			return { shown: !!pop && pop.isConnected && getComputedStyle(pop).display !== 'none' && pop.getBoundingClientRect().width > 0, editing: !!pop && pop.classList.contains('is-editing'),
				editor: !!pop && !!Array.from(pop.querySelectorAll('.cm-editor')).find((e) => e.offsetParent !== null), search: !!(${OURS}), inPreview: !!ae && !!ae.containerEl?.closest?.('.hover-popover') }; })()`);
	const point = (expr, xFrac = 0.5) =>
		t.ev(`(() => { const d = ${desc}; const el = ${expr}; if (!el) return null; const r = el.getBoundingClientRect(); if (!(r.width > 0)) return null; const x = Math.round(r.left + Math.min(r.width * ${xFrac}, 80)); const y = Math.round(r.top + r.height / 2); return { x, y, hit: d(document.elementFromPoint(x, y)) }; })()`);
	/** a point inside the prompt box that is not its input nor a suggestion (padding, the results' empty area) */
	const BOX_PT = `(() => { const d = ${desc}; const pr = ${ANY_PROMPT}; if (!pr) return null; const r = pr.getBoundingClientRect(); const bad = (h) => !h || !pr.contains(h) || h.matches('input') || !!h.closest('.suggestion-item'); const c = [];
		for (let dy = 2; dy < r.height; dy += 3) c.push([r.left + 3, r.top + dy], [r.right - 3, r.top + dy]); for (let dx = 6; dx < r.width; dx += 20) c.push([r.left + dx, r.bottom - 3], [r.left + dx, r.top + 2]);
		for (const [x0, y0] of c) { const x = Math.round(x0), y = Math.round(y0); const h = document.elementFromPoint(x, y); if (!bad(h)) return { x, y, hit: d(h) }; } return null; })()`;
	const BG_PT = `(() => { const bg = document.querySelector('.modal-container .modal-bg'); if (!bg) return null; const pop = document.querySelector('.popover.hover-popover'); const pr = pop ? pop.getBoundingClientRect() : null; const iw = innerWidth, ih = innerHeight;
		for (const [x, y] of [[20, ih - 20], [iw - 20, ih - 20], [iw - 20, 60], [20, 60], [Math.round(iw / 2), ih - 20]]) { if (pr && x >= pr.left && x <= pr.right && y >= pr.top && y <= pr.bottom) continue; if (document.elementFromPoint(x, y) === bg) return { x, y, hit: 'DIV.modal-bg' }; } return null; })()`;
	const pressAt = async (p) => {
		await K.mouse('mouseMoved', p.x, p.y);
		await K.press(p);
	};
	const key = async (k, code, vk, modifiers = 0, text) => {
		await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers, ...(text ? { text } : {}) });
		await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
	};
	const k = `${++gs97Seq}`;
	const src = `Lifecycle/gs97-${k}-src.md`;
	const host = `Lifecycle/gs97-${k}-host.md`;
	const marker = open === 'block' ? 'Gsprobe ' : 'gsprobe-';
	const landed = (rel) => t.read(rel).includes(marker);
	const chooses = !!pick || press === 'suggestion'; // a press on a suggestion IS the choice
	try {
		await t.ev(`(async () => { await app.vault.create(${J(src)}, ${J(GS97_SRC_TEXT(k))}); await app.vault.create(${J(host)}, ${J(`# gs97 ${k} host\n\nsee [[gs97-${k}-src]] here\n\nfiller\n`)}); return true; })()`);
		await t.waitFor(`!!app.metadataCache.resolvedLinks[${J(host)}]?.[${J(src)}]`, `gs97 ${name}: the host's link resolves`, 8000);
		if (where === 'pane') {
			await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); const leaf = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: ${J(src)}, mode: 'source', source: true }, active: true }); app.workspace.setActiveLeaf(leaf, { focus: true }); return true; })()`);
			await t.waitFor(`app.workspace.getMostRecentLeaf()?.view?.file?.path === ${J(src)} && !!app.workspace.getMostRecentLeaf().view.editor`, 'pane: the note is open in source mode', 8000);
			await t.sleep(400);
			const p = await point(`Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-line')).find((l) => l.textContent.includes('beta line two'))`, 0.4);
			t.expect(!!p, 'pane: no prose line to press');
			await pressAt(p);
			await t.sleep(300);
		} else {
			const link = await K.openHost(host, 'rv');
			await K.mouse('mouseMoved', 5, 5);
			await t.sleep(200);
			await K.moveTo(link, 2);
			const has = `Array.from(document.querySelectorAll('.popover.hover-popover')).some((p) => p.textContent.includes('beta line two'))`;
			const t0 = Date.now();
			let triggered = false;
			while (!(await t.ev(has))) {
				if (Date.now() - t0 > 4000 && !triggered) {
					triggered = true;
					await t.ev(`(() => { const a = ${link}; const leaf = app.workspace.getMostRecentLeaf(); app.workspace.trigger('hover-link', { event: new MouseEvent('mouseover', { ctrlKey: true, clientX: 200, clientY: 200 }), source: 'preview', hoverParent: leaf.view, targetEl: a, linktext: a.getAttribute('data-href') || a.textContent, sourcePath: leaf.view.file.path }); return true; })()`);
				}
				if (Date.now() - t0 > 12000) throw t.fail('no hover preview');
				await t.sleep(80);
			}
			await t.sleep(300);
			rec.hover = triggered ? 'hover-link trigger' : 'real hover';
			// a real press on the prose "beta line two" inside the preview: the helper turns it into a source editor (150 ms after a click on text)
			const p = await t.ev(`(() => { const pop = document.querySelector('.popover.hover-popover'); if (!pop) return null; const w = document.createTreeWalker(pop, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (!n.textContent.includes('beta line two')) continue; const r = new Range(); r.selectNodeContents(n); const q = r.getClientRects()[0]; if (!q) return null; const x = Math.round(q.left + q.width * 0.6); const y = Math.round(q.top + q.height / 2); const h = document.elementFromPoint(x, y); return { x, y, inPop: !!h && pop.contains(h) }; } return null; })()`);
			t.expect(p && p.inPop, `no prose to press in the preview: ${J(p)}`);
			await K.mouse('mouseMoved', p.x - 15, p.y);
			await t.sleep(80);
			await K.mouse('mouseMoved', p.x, p.y);
			await t.sleep(150);
			await K.press(p);
			await t.waitFor(`(() => { const pop = document.querySelector('.popover.hover-popover'); return !!pop && !!Array.from(pop.querySelectorAll('.cm-editor')).find((e) => e.offsetParent !== null); })()`, 'the preview became a source editor', 5000);
			await t.sleep(500);
			// anti-vacuity: this is the state the ticket is about (an editing preview that owns the active editor)
			const s0 = await state();
			if (!(s0.shown && s0.editing && s0.editor && s0.inPreview)) bad.push(`setup: the preview is not an editing preview owning activeEditor ${J(s0)}`);
		}
		const mark = await t.mark();
		// ---- open the search (the compendium commands are editor commands: with the focus in the preview's editor they run against the embed)
		if (open === 'palette') {
			await key('p', 'KeyP', 80, 2);
			await t.waitFor(`!!${ANY_PROMPT}`, 'Ctrl+P opened the command palette', 5000);
			await t.sleep(300);
			await t.cdp.call('Input.insertText', { text: 'compendium reference' });
			await t.sleep(400);
			await key('Enter', 'Enter', 13, 0, '\r');
		} else rec.cmdResult = await t.ev(`app.commands.executeCommandById(${J(open === 'block' ? GS97_BLOCK_CMD : GS97_CMD)})`);
		await t.waitFor(`!!(${OURS})`, `${name}: the compendium search opened`, 5000);
		await t.sleep(400);
		// ---- the press
		if (press) {
			const p =
				press === 'box' ? await t.ev(BOX_PT) : press === 'bg' ? await t.ev(BG_PT) : await point(press === 'input' ? `(${OURS})?.querySelector('input.prompt-input')` : `(${OURS})?.querySelector('.suggestion-item')`);
			t.expect(!!p, `${name}: no point for the ${press} press`);
			rec.pressHit = p.hit;
			await pressAt(p);
			await t.sleep(900); // Obsidian's popover hid itself 0-41 ms after such a press on the base (measured, SC-601 r1)
			const s1 = await state();
			rec.afterPress = s1;
			if (where === 'hover' && !(s1.shown && s1.editing)) bad.push(`the ${press} press closed the preview ${J(s1)}`);
			if (press === 'bg' && s1.search) bad.push('the backdrop press did not close the search');
			if (press === 'input' && !s1.search) bad.push('the input press closed the search');
		}
		if (hide) {
			// Obsidian hides the preview by some route the guard does not cover: the editor the search captured is gone
			const gone = await t.ev(`(() => { const v = app.workspace.getMostRecentLeaf().view; const hp = v.previewMode?.hoverPopover ?? v.hoverPopover; if (!hp) return 'no popover instance'; hp.hide(); return 'hidden'; })()`);
			rec.hide = gone;
			await t.waitFor(`!document.querySelector('.popover.hover-popover')`, `${name}: the preview was hidden`, 4000);
			await t.sleep(300);
			const s2 = await state();
			if (!s2.search) bad.push('hiding the preview closed the search');
		}
		if (hideDuring) {
			rec.hookInstalled = await t.ev(`(() => { const idx = app.plugins.plugins['draw-steel-elements'].compendiumIndex; const real = idx.getEntity; window.__gs97hook = { fired: 0, hid: false };
				idx.getEntity = function (code) { idx.getEntity = real; window.__gs97hook.fired++; const v = app.workspace.getMostRecentLeaf().view; const hp = v.previewMode?.hoverPopover ?? v.hoverPopover; window.__gs97hook.hid = !!hp; hp?.hide(); return real.call(this, code); }; return true; })()`);
		}
		// ---- the pick
		const searchOpen = await t.ev(`!!(${OURS})`);
		if (pick && searchOpen) {
			if (pick === 'click') {
				const p = await point(`(${OURS})?.querySelector('.suggestion-item')`);
				t.expect(!!p, `${name}: no suggestion to press`);
				await pressAt(p);
			} else {
				await key('ArrowDown', 'ArrowDown', 40);
				await t.sleep(150);
				await key('Enter', 'Enter', 13, 0, '\r');
			}
			if (hide || hideDuring) await t.sleep(1500);
			else {
				const t0 = Date.now();
				while (Date.now() - t0 < 6000 && !landed(src) && !landed(host)) await t.sleep(100);
				await t.sleep(400);
			}
		} else if (pick) bad.push('the search was already closed before the pick');
		if (press === 'suggestion') {
			const t0 = Date.now();
			while (Date.now() - t0 < 6000 && !landed(src) && !landed(host)) await t.sleep(100);
			await t.sleep(400);
		}
		if (chooses) {
			const sFinal = await state();
			rec.final = sFinal;
			rec.landed = { src: landed(src), host: landed(host) };
			if (hide || hideDuring) {
				if (landed(src) || landed(host)) bad.push('a pick into the closed preview wrote somewhere');
				const notices = await t.noticesSince(mark);
				rec.notices = notices;
				if (notices.filter((n) => /was closed, so nothing was inserted/.test(n)).length !== 1) bad.push(`not exactly one "closed" Notice ${J(notices)}`);
				if (hideDuring) {
					rec.hook = await t.ev(`window.__gs97hook`);
					if (!(rec.hook && rec.hook.fired === 1 && rec.hook.hid)) bad.push(`the getEntity hook did not hide the preview ${J(rec.hook)}`);
				}
			} else {
				if (!landed(src)) bad.push('the pick did not land in the edited note');
				if (landed(host)) bad.push('the pick landed in the host note');
				if (where === 'hover' && !(sFinal.shown && sFinal.editing)) bad.push(`the preview did not stay after the pick ${J(sFinal)}`);
				if (open === 'block' && !/```ds-/.test(t.read(src))) bad.push('the snapshot has no ds- fence');
			}
		}
		const errs = await t.errorsSince(mark);
		if (errs.length) bad.push(`page errors ${J(errs)}`);
	} catch (e) {
		bad.push(`harness: ${e.message}`);
	} finally {
		try {
			await t.ev(`(() => { const idx = app.plugins.plugins['draw-steel-elements']?.compendiumIndex; if (idx && Object.prototype.hasOwnProperty.call(idx, 'getEntity')) delete idx.getEntity; delete window.__gs97hook; return true; })()`);
			for (let i = 0; i < 4 && (await t.ev(`!!document.querySelector('.modal-container')`)); i++) {
				await key('Escape', 'Escape', 27);
				await t.sleep(200);
			}
			await K.cleanup();
		} catch (e) {
			bad.push(`cleanup: ${e.message}`);
		}
	}
	rec.bad = bad;
	return rec;
}

/**
 * SC-607 (G-S99): one + or Edit-form Save on the card of a preview of PART of a note (`kind` 'hover' or 'embed') after the note was changed from outside in a way that leaves the part's text unchanged (so the preview is NOT redrawn).
 * `how`: 'card' = in ONE page task the vault write resolves, a poll waits (one macrotask at a time) until the metadata cache has caught up while the OLD card is still on screen, then a script clicks its +; 'form-before' = the pencil first (a script
 * click), the outside edit, then Save (`pane`: the note also open in a second pane keeps the form open past its card); 'form-after' = the outside edit, the cache catches up, the pencil of the OLD card, Save; 'control' = no outside edit, a real click on +.
 * Returns the record; the scenario judges it. `edit` names one of the outside edits below.
 */
async function gs99Cell(t, { id, kind, mode, how, pane, edit }, judge) {
	const K = gs83Kit(t);
	const J = JSON.stringify;
	const SRC = `Lifecycle/gs99-${id}-src.md`;
	const HOST = `Lifecycle/gs99-${id}-host.md`;
	const EDITS = {
		// the FIRST of two ADJACENT identical `## Tracker` sections (heading, counter, blank)
		delFirstTracker: String.raw`(c) => c.replace(/## Tracker\n\n\x60\x60\x60ds-counter[\s\S]*?\x60\x60\x60\n\n/, '')`,
		swapNames: String.raw`(c) => c.replace('## Tracker\n', '## @@\n').replace('## Other\n', '## Tracker\n').replace('## @@\n', '## Other\n')`,
		swapMarkers: String.raw`(c) => c.replace('^pa\n', '^@@\n').replace('^pb\n', '^pa\n').replace('^@@\n', '^pb\n')`,
		// the UPPER block (fence + `^pa` marker + blank) of two adjacent identical blocks
		delUpperBlock: String.raw`(c) => c.replace(/\x60\x60\x60ds-counter[\s\S]*?\x60\x60\x60\n\^pa\n\n/, '')`,
	};
	const rec = { id, kind, mode, how, pane };
	const valuesOf = () => (t.read(SRC).match(/^[> ]*current_value: (\d+)$/gm) ?? []).map((x) => Number(x.replace(/^[> ]*current_value: /, '')));
	const namesOf = () => (t.read(SRC).match(/^[> ]*name: (\w+)$/gm) ?? []).map((x) => x.replace(/^[> ]*name: /, ''));
	const SIG = `(() => { const f = app.vault.getAbstractFileByPath(${J(SRC)}); const m = app.metadataCache.getFileCache(f) ?? {}; return (m.headings ?? []).map((h) => h.heading + '@' + h.position.start.line).join(',') + '|' + Object.entries(m.blocks ?? {}).map(([k, v]) => k + '@' + v.position.start.line).join(','); })()`;
	const inPart = kind === 'hover' ? `e.root.closest('.hover-popover')` : `e.root.closest('.internal-embed, .markdown-embed')`;
	const ES = `app.plugins.plugins['draw-steel-elements'].viewRegistry.liveEntries().filter((e) => e.host.sourcePath === ${J(SRC)} && e.root.isConnected && ${inPart})`;
	const BTN = `(${ES})[0].root.querySelector('button[aria-label^="Increase"]')`;
	const PENCIL = `((${ES})[0].root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
	const FORM = `document.querySelector('.modal-container .dse-modal')`;
	try {
		await t.reset(SRC);
		await t.reset(HOST);
		if (kind === 'hover') {
			const link = await K.openHost(HOST, mode);
			if (pane) {
				await t.ev(`(async () => { const leaf = app.workspace.getLeaf('split'); await leaf.setViewState({ type: 'markdown', state: { file: ${J(SRC)}, mode: 'preview' }, active: false }); return true; })()`);
				await t.sleep(600);
				await t.ev(`(() => { const l = app.workspace.getLeavesOfType('markdown').find((x) => x.view.file?.path === ${J(HOST)}); app.workspace.setActiveLeaf(l, { focus: true }); return true; })()`);
				await t.sleep(300);
			}
			rec.hover = await K.hover(link, SRC);
			await t.sleep(400);
			await K.moveTo(`(${ES})[0].root`);
			await t.sleep(300);
		} else {
			const st = mode === 'rv' ? { mode: 'preview' } : { mode: 'source', source: false };
			await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); const leaf = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); await leaf.setViewState({ type: 'markdown', state: { file: ${J(HOST)}, ...${J(st)} }, active: true }); return true; })()`);
			if (mode === 'lp') await t.ev(`(() => { app.workspace.getMostRecentLeaf().view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
			await t.waitFor(`(${ES}).length === 1`, `${id}: the embedded card is drawn`, 15000);
			await t.sleep(600);
		}
		rec.cards = await t.ev(`(${ES}).length`);
		rec.before = valuesOf();
		const mk = await t.mark();
		const OUTSIDE = `await app.vault.process(app.vault.getAbstractFileByPath(${J(SRC)}), ${EDITS[edit] ?? 'null'});`;
		if (how === 'control') {
			await K.click(BTN);
			const t0 = Date.now();
			while (Date.now() - t0 < 3500 && valuesOf().join() === rec.before.join() && !(await t.noticesSince(mk)).length) await t.sleep(50);
			await t.sleep(600);
		} else if (how === 'card') {
			rec.run = await t.ev(`(async () => {
  const sig = () => ${SIG};
  const b = ${BTN}; const before = sig(); const t0 = performance.now();
  ${OUTSIDE}
  let tCache = null, clicked = false;
  while (performance.now() - t0 < 1500 && !clicked) {
    if (tCache === null && sig() !== before) tCache = performance.now() - t0;
    if (tCache !== null && b.isConnected) { b.click(); clicked = true; }
    if (!b.isConnected) break;
    await new Promise((r) => setTimeout(r, 0));
  }
  return { tCache: tCache === null ? null : Math.round(tCache), clicked, oldCardGone: !b.isConnected };
})()`);
			rec.edited = t.read(SRC);
			const t0 = Date.now();
			while (Date.now() - t0 < 3500 && t.read(SRC) === rec.edited && !(await t.noticesSince(mk)).length) await t.sleep(50);
			await t.sleep(1500);
		} else {
			await t.waitFor(`!!${PENCIL}`, `${id}: the pencil is drawn`, 8000);
			if (how === 'form-before') {
				await t.ev(`(${PENCIL}).click()`);
				await t.sleep(400);
				rec.formOpenAtEdit = await t.ev(`!!${FORM}`);
				await t.ev(`(async () => { ${OUTSIDE} return true; })()`);
				await t.sleep(600);
			} else {
				rec.run = await t.ev(`(async () => {
  const sig = () => ${SIG};
  const b = ${PENCIL}; const before = sig(); const t0 = performance.now();
  ${OUTSIDE}
  let tCache = null, clicked = false;
  while (performance.now() - t0 < 1500 && !clicked) {
    if (tCache === null && sig() !== before) tCache = performance.now() - t0;
    if (tCache !== null && b.isConnected) { b.click(); clicked = true; }
    if (!b.isConnected) break;
    await new Promise((r) => setTimeout(r, 0));
  }
  return { tCache: tCache === null ? null : Math.round(tCache), clicked, oldCardGone: !b.isConnected };
})()`);
				await t.sleep(400);
			}
			rec.edited = t.read(SRC);
			rec.formOpenBeforeSave = await t.ev(`!!${FORM}`);
			if (rec.formOpenBeforeSave) {
				const SAVE = `Array.from(document.querySelectorAll('.modal-container .dse-modal button')).find((b) => b.getAttribute('aria-label') === 'Save')`;
				rec.renamed = await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace('name: Twin', 'name: Edited'); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
				await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${id}: Save is enabled`, 5000);
				await t.ev(`(${SAVE}).click()`);
				const t0 = Date.now();
				while (Date.now() - t0 < 3000 && !t.read(SRC).includes('name: Edited') && !(await t.noticesSince(mk)).length) await t.sleep(50);
				await t.sleep(400);
				rec.formOpenAfterSave = await t.ev(`!!${FORM}`);
			}
		}
		rec.note = t.read(SRC);
		rec.values = valuesOf();
		rec.names = namesOf();
		rec.notices = (await t.noticesSince(mk)).filter((x) => /Draw Steel Elements/.test(x));
	} catch (e) {
		rec.error = e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		// a refused Save leaves the form open (and a kept-open form outlives its card): Cancel it, then Escape, until no modal is left
		for (let i = 0; i < 5 && (await t.ev(`!!document.querySelector('.modal-container')`)); i++) {
			await t.ev(`(() => { const b = Array.from(document.querySelectorAll('.modal-container .dse-modal button')).find((x) => x.getAttribute('aria-label') === 'Cancel'); if (b) b.click(); return true; })()`);
			await t.sleep(200);
			if (await t.ev(`!!document.querySelector('.modal-container')`)) await t.key('Escape', 'Escape', 27).catch(() => {});
			await t.sleep(200);
		}
		rec.modalsLeft = await t.ev(`document.querySelectorAll('.modal-container').length`);
		await K.cleanup();
		await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
		rethrow();
	}
	return rec;
}

// ---- G-S115 (SC-621) fixtures and cell: insert before `const SCENARIOS = [` ----
const GS115_C5 = COUNTER(5, 'Twin');
const GS115_NOTE = {
	// two sections, different names, identical counters (a heading link names `Tracker`)
	named: (id) => `# gs115 ${id}\n\nTOP\n\n## Tracker\n\n${GS115_C5}\n\n## Other\n\n${GS115_C5}\n\n## After\n\nEND\n`,
	// two identical counters separated by a blank line, `^p` under the LOWER one (a block link names it)
	low: (id) => `# gs115 ${id}\n\nTOP\n\n${GS115_C5}\n\n${GS115_C5}\n^p\n\nEND\n`,
};
const GS115_RX_SEC = (name) => String.raw`new RegExp('## ${name}\\n\\n\x60\x60\x60ds-counter[\\s\\S]*?\x60\x60\x60\\n\\n')`;
const GS115_EDITS = {
	// the Tracker section deleted, `## Other` renamed `## Tracker`, END edited (one write)
	'del-P-rename+end': String.raw`(c) => c.replace(${GS115_RX_SEC('Tracker')}, '').replace('## Other\n', '## Tracker\n').replace('\nEND\n', '\nEND edited\n')`,
	'del-P-rename+top': String.raw`(c) => c.replace(${GS115_RX_SEC('Tracker')}, '').replace('## Other\n', '## Tracker\n').replace('\nTOP\n', '\nTOP edited\n')`,
	// the LOWER counter (the one `^p` names) deleted with the blank line above it, its `^p` line left (now under the upper), TOP edited
	'del-low-keepmark+top': `(c) => c.replace(${JSON.stringify(`${GS115_C5}\n\n${GS115_C5}\n^p`)}, ${JSON.stringify(`${GS115_C5}\n^p`)}).replace('\\nTOP\\n', '\\nTOP edited\\n')`,
	top: String.raw`(c) => c.replace('\nTOP\n', '\nTOP edited\n')`,
	none: null,
};
// G-S115 cells: [id, shape, note, link, kind, mode, how, edit, want]; one note per cell (a card Notice is rate limited per note)
const GS115_CELLS = [
	['a', 'named', '#Tracker', 'hover', 'rv', 'card', 'del-P-rename+end', 'refused'],
	['b', 'named', '#Tracker', 'hover', 'lp', 'form', 'del-P-rename+end', 'refused'],
	['c', 'named', '#Tracker', 'embed', 'rv', 'card', 'del-P-rename+end', 'refused'],
	['d', 'named', '#Tracker', 'embed', 'lp', 'form', 'del-P-rename+end', 'refused'],
	['e', 'low', '#^p', 'hover', 'rv', 'card', 'del-low-keepmark+top', 'refused'],
	['f', 'low', '#^p', 'embed', 'rv', 'form', 'del-low-keepmark+top', 'refused'],
	['g', 'named', '#Tracker', 'hover', 'rv', 'card', 'top', { values: [6, 5] }],
	['h', 'low', '#^p', 'embed', 'rv', 'card', 'none', { values: [5, 6] }],
	['i', 'named', '#Tracker', 'embed', 'rv', 'card', 'del-P-rename+top', 'refused'],
];
for (const [id, note, link, kind] of GS115_CELLS) {
	FIXTURES[`Lifecycle/gs115-${id}-src.md`] = GS115_NOTE[note](id);
	FIXTURES[`Lifecycle/gs115-${id}-host.md`] = kind === 'embed' ? `# gs115 ${id} host\n\n![[gs115-${id}-src${link}]]\n\nafter\n` : `# gs115 ${id} host\n\nsee [[gs115-${id}-src${link}]] here\n\nfiller\n`;
}

async function gs115Cell(t, { id, kind, mode, how, edit }, judge) {
	const K = gs83Kit(t);
	const J = JSON.stringify;
	const SRC = `Lifecycle/gs115-${id}-src.md`;
	const HOST = `Lifecycle/gs115-${id}-host.md`;
	const rec = { id, kind, mode, how, edit };
	const valuesOf = () => (t.read(SRC).match(/^[> ]*current_value: (\d+)$/gm) ?? []).map((x) => Number(x.replace(/^[> ]*current_value: /, '')));
	const namesOf = () => (t.read(SRC).match(/^[> ]*name: (\w+)$/gm) ?? []).map((x) => x.replace(/^[> ]*name: /, ''));
	const inPart = kind === 'hover' ? `e.root.closest('.hover-popover')` : `e.root.closest('.internal-embed, .markdown-embed')`;
	const ES = `app.plugins.plugins['draw-steel-elements'].viewRegistry.liveEntries().filter((e) => e.host.sourcePath === ${J(SRC)} && e.root.isConnected && ${inPart})`;
	const BTN = `(${ES})[0].root.querySelector('button[aria-label^="Increase"]')`;
	const PENCIL = `((${ES})[0].root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
	const FORM = `document.querySelector('.modal-container .dse-modal')`;
	try {
		await t.reset(SRC);
		await t.reset(HOST);
		rec.fixture = t.read(SRC);
		if (kind === 'hover') {
			const link = await K.openHost(HOST, mode);
			rec.hover = await K.hover(link, SRC);
			await t.sleep(400);
			await K.moveTo(`(${ES})[0].root`);
			await t.sleep(300);
		} else {
			const st = mode === 'rv' ? { mode: 'preview' } : { mode: 'source', source: false };
			await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); const leaf = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); await leaf.setViewState({ type: 'markdown', state: { file: ${J(HOST)}, ...${J(st)} }, active: true }); return true; })()`);
			if (mode === 'lp') await t.ev(`(() => { app.workspace.getMostRecentLeaf().view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
			await t.waitFor(`(${ES}).length === 1`, `${id}: the embedded card is drawn`, 15000);
			await t.sleep(600);
		}
		rec.cards = await t.ev(`(${ES}).length`);
		rec.mountValues = valuesOf();
		rec.before = t.read(SRC);
		const mk = await t.mark();
		const OUTSIDE = `await app.vault.process(app.vault.getAbstractFileByPath(${J(SRC)}), ${GS115_EDITS[edit] ?? '(c) => c'});`;
		const target = how === 'card' ? BTN : PENCIL;
		if (how === 'form') await t.waitFor(`!!${PENCIL}`, `${id}: the pencil is drawn`, 8000);
		if (edit === 'none') {
			if (how === 'card') await K.click(BTN);
			else await t.ev(`(${PENCIL}).click()`);
			rec.run = { clicked: true, real: how === 'card' };
		} else {
			// Click once the metadata cache has PARSED the written text: its 'changed' event carries that text and the file has an entry again. While
			// Obsidian re-indexes, getFileCache is null -- not "caught up", and the product refuses a click there (#237). No event in 5 s: no click.
			rec.run = await t.ev(`(async () => {
  const f = app.vault.getAbstractFileByPath(${J(SRC)});
  const b = ${target}; const events = []; let wake = () => {};
  const ref = app.metadataCache.on('changed', (file, data) => { if (file === f) { events.push({ data, at: performance.now() }); wake(); } });
  try {
    const t0 = performance.now();
    const written = ${OUTSIDE}
    const parsed = () => events.find((e) => e.data === written);
    const caughtUp = () => !!parsed() && app.metadataCache.getFileCache(f) !== null;
    await new Promise((done) => {
      const timer = setTimeout(done, 5000);
      wake = () => { if (caughtUp()) { clearTimeout(timer); done(); } };
      wake();
    });
    const tCache = parsed() ? Math.round(parsed().at - t0) : null;
    let clicked = false;
    if (caughtUp() && b.isConnected) { b.click(); clicked = true; }
    return { tCache, clicked, oldCardGone: !b.isConnected };
  } finally {
    app.metadataCache.offref(ref);
  }
})()`);
		}
		rec.edited = edit === 'none' ? rec.before : t.read(SRC);
		if (how === 'card') {
			const t0 = Date.now();
			while (Date.now() - t0 < 3500 && t.read(SRC) === rec.edited && !(await t.noticesSince(mk)).length) await t.sleep(50);
			await t.sleep(1200);
		} else {
			await t.sleep(400);
			rec.formOpenBeforeSave = await t.ev(`!!${FORM}`);
			if (rec.formOpenBeforeSave) {
				const SAVE = `Array.from(document.querySelectorAll('.modal-container .dse-modal button')).find((b) => b.getAttribute('aria-label') === 'Save')`;
				rec.renamed = await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace('name: Twin', 'name: Edited'); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
				await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${id}: Save is enabled`, 5000);
				await t.ev(`(${SAVE}).click()`);
				const t0 = Date.now();
				while (Date.now() - t0 < 3000 && !t.read(SRC).includes('name: Edited') && !(await t.noticesSince(mk)).length) await t.sleep(50);
				await t.sleep(400);
				rec.formOpenAfterSave = await t.ev(`!!${FORM}`);
			}
		}
		rec.note = t.read(SRC);
		rec.values = valuesOf();
		rec.names = namesOf();
		rec.notices = (await t.noticesSince(mk)).filter((x) => /Draw Steel Elements/.test(x));
	} catch (e) {
		rec.error = e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		for (let i = 0; i < 5 && (await t.ev(`!!document.querySelector('.modal-container')`)); i++) {
			await t.ev(`(() => { const b = Array.from(document.querySelectorAll('.modal-container .dse-modal button')).find((x) => x.getAttribute('aria-label') === 'Cancel'); if (b) b.click(); return true; })()`);
			await t.sleep(200);
			if (await t.ev(`!!document.querySelector('.modal-container')`)) await t.key('Escape', 'Escape', 27).catch(() => {});
			await t.sleep(200);
		}
		rec.modalsLeft = await t.ev(`document.querySelectorAll('.modal-container').length`);
		await K.cleanup();
		await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
		rethrow();
	}
	return rec;
}

// ---- G-S342 (GitHub #342, #368) fixtures and cells ----
// two Ogres that differ only by their number, both Grabbed: the detail row of the tracker shows one of them, and its buttons read the same for either
const GS342_OGRE = (id) => [`          - id: ${id}`, '            current_stamina: 60', '            conditions: [grabbed]'];
FIXTURES['Lifecycle/gs342-init.md'] = `# gs342 init\n\nTOP\n\n${fence('ds-initiative', ['heroes:', '  - name: Al', '    max_stamina: 30', 'enemy_groups:', '  - name: Ogres', '    creatures:', '      - name: Ogre', '        max_stamina: 60', '        amount: 2', '        instances:', ...GS342_OGRE(1), ...GS342_OGRE(2), 'malice:', '  value: 1'])}\n\nBOTTOM\n`;
FIXTURES['Lifecycle/gs342-plain.md'] = `# gs342 plain\n\nTOP\n\n${COUNTER(5, 'Solo')}\n\nBOTTOM\n`;
FIXTURES['Lifecycle/gs342-callouts.md'] = `# gs342 callouts\n\nTOP\n\n${QUOTED(['[!note] Camp'])}\n\nMID\n\n${QUOTED(['[!note] Camp'])}\n\nBOTTOM\n`;

/** Page side: hold the note's next write - it is done, but its `writeFile` promise settles only when `__gs342w.open()` is called. */
const gs342Hold = (rel) => `(() => { const fsp = app.vault.adapter.fsPromises; const orig = fsp.writeFile; const g = (window.__gs342w = { held: false, restore: () => { fsp.writeFile = orig; } }); const gate = new Promise((r) => { g.open = r; }); fsp.writeFile = function (...a) { const p = orig.apply(this, a); if (g.held || !String(a[0]).endsWith(${JSON.stringify(rel.split('/').pop())})) return p; return p.then(async (v) => { g.held = true; await gate; return v; }); }; return true; })()`;
/** Page side, before the press: let the held write go 15 ms after `down`; record whether the pressed node left the page before `up`, and which clicks reached a card. */
const gs342Probe = (down, up) => `(() => {
	const P = (window.__gs342p = { removed: false, clicks: [] });
	P.onClick = (e) => { if (e.target.closest?.('[data-dse-element]')) P.clicks.push(e.isTrusted ? 'browser' : 'tracker'); };
	P.onDown = (e) => {
		const target = e.target;
		const see = (records) => { if (records.some((r) => Array.from(r.removedNodes).some((n) => n.contains(target)))) P.removed = true; };
		const watch = new MutationObserver(see);
		watch.observe(document.body, { childList: true, subtree: true });
		window.addEventListener('${up}', () => { see(watch.takeRecords()); watch.disconnect(); }, { capture: true, once: true });
		setTimeout(window.__gs342w.open, 15);
	};
	P.drop = () => window.removeEventListener('${down}', P.onDown, true);
	window.addEventListener('${down}', P.onDown, { capture: true, once: true });
	window.addEventListener('click', P.onClick, true);
	return true;
})()`;
const GS342_CLEAN = `(() => { window.__gs342w?.open(); window.__gs342w?.restore(); const P = window.__gs342p; if (P) { P.drop(); window.removeEventListener('click', P.onClick, true); } delete window.__gs342w; delete window.__gs342p; return true; })()`;

/** GH #200: the tracker's selected creature is session state, so resetting a note does not put it back to the first one. */
const forgetSession = (t) => t.ev(`app.plugins.plugins['draw-steel-elements'].frameworkV2.services.session.clear()`);

/**
 * The tracker open in two panes. Pane A picks the roster cell of Ogre #2 (no write, GH #200) and then saves (Malice +); while that write is in flight, a press
 * in pane B, which still shows Ogre #1, on "Remove condition". The redraw reads pane A's pick from the session and puts Ogre #2 under the pointer. Returns
 * what was seen.
 */
async function gs342TwoPanes(t, mode, judge) {
	const J = JSON.stringify;
	const rel = 'Lifecycle/gs342-init.md';
	const mouse = (type, p, extra = {}) => t.cdp.call('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...extra });
	const down = (p) => mouse('mousePressed', p, { button: 'left', buttons: 1, clickCount: 1 });
	const up = (p) => mouse('mouseReleased', p, { button: 'left', buttons: 0, clickCount: 1 });
	const state = J({ type: 'markdown', state: { file: rel, mode: mode === 'lp' ? 'source' : 'preview', source: false }, active: true });
	const IN_PANE = (i, sel) => `Array.from(app.workspace.getLeavesOfType('markdown')[${i}].view.containerEl.querySelector(${J(mode === 'lp' ? '.markdown-source-view' : '.markdown-reading-view')})?.querySelectorAll(${J(sel)}) ?? []).filter((e) => e.getClientRects().length > 0)`;
	const point = async (i, sel, n = 0) => {
		const p = await t.ev(`(() => { const b = (${IN_PANE(i, sel)})[${n}]; if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
		t.expect(p, `${mode}: no ${sel} [${n}] in pane ${i}`);
		return p;
	};
	const shownName = () => t.ev(`(${IN_PANE(1, '.dse-init__detail .dse-init__name')})[0]?.textContent`);
	await mouse('mouseMoved', { x: 5, y: 5 });
	await t.reset(rel);
	await forgetSession(t); // the Reading view trial's pick would otherwise show in the Live Preview one before pane A clicks
	try {
		await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); for (const leaf of [app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(), null]) { const l = leaf ?? app.workspace.getLeaf('split', 'vertical'); await l.setViewState(${state}); if (${J(mode)} === 'lp') l.view.editor.setCursor({ line: 0, ch: 0 }); } })()`);
		await t.waitFor(`[0, 1].every((i) => app.workspace.getLeavesOfType('markdown')[i]) && (${IN_PANE(0, '.dse-init__detail')}).length === 1 && (${IN_PANE(1, '.dse-init__detail')}).length === 1`, `${mode}: the tracker in two panes`, 15000);
		await t.sleep(900);
		const mk = await t.mark();
		const before = await shownName();
		await t.ev(gs342Hold(rel));
		const cell = await point(0, '[data-dse-control="init.cell.stamina"]', 1);
		await mouse('mouseMoved', cell);
		await down(cell);
		await up(cell);
		const plus = await point(0, '[data-dse-control="init.malice.inc"]');
		await mouse('mouseMoved', plus);
		await down(plus);
		await up(plus);
		await t.waitFor('window.__gs342w.held === true', `${mode}: pane A's save is held`, 5000);
		const at = await point(1, '.dse-init__detail [data-dse-control="init.cond.remove"]');
		await mouse('mouseMoved', at);
		await t.ev(gs342Probe('pointerdown', 'pointerup'));
		await down(at);
		const t0 = Date.now();
		while (!(await t.ev('window.__gs342p.removed')) && Date.now() - t0 < 2000) await t.sleep(20);
		await t.sleep(120);
		await up(at);
		await t.sleep(1200);
		await t.waitFor(`${t.reg}.pendingWrites().length === 0`, `${mode}: write idle`, 5000);
		await t.sleep(300);
		const seen = await t.ev(`({ removed: window.__gs342p.removed, clicks: window.__gs342p.clicks.slice() })`);
		const note = t.read(rel);
		const grabbed = [1, 2].map((id) => new RegExp(`- id: ${id}\\b(?:(?!- id:|\\nmalice:)[\\s\\S])*grabbed`).test(note));
		const paneA = await t.ev(`(${IN_PANE(0, '.dse-init__detail .dse-init__name')})[0]?.textContent`);
		const rec = { ...seen, before, after: await shownName(), selected: paneA === 'Ogre #2' && !/selectedInstanceKey/.test(note), saved: /malice:\s*\n\s*value: 2\b/.test(note), grabbed, notices: await t.noticesSince(mk) };
		judge(rec); // #324: judged before the second pane goes
		return rec;
	} finally {
		await t.ev(GS342_CLEAN);
		await forgetSession(t);
		await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
	}
}

/**
 * One press with a REAL mouse (`input` 'space': real Space on the focused button, #368) on card `press`'s + while the redraw from a + on card 0 is in flight: that save's `writeFile` promise is held, let go 15 ms
 * after the press goes down, and it comes up only once the pressed node has left the page. `releaseOn`: the control under the release, or, for Space, the
 * control the focus is moved to before the key comes up (`Decrease`: the negative). Returns what was seen; asserts nothing but that the things it needs are there.
 */
async function gs342Trial(t, { rel, mode, cards, press, releaseOn = 'Increase', input = 'mouse' }) {
	const J = JSON.stringify;
	const mouse = (type, p, extra = {}) => t.cdp.call('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...extra });
	const down = (p) => mouse('mousePressed', p, { button: 'left', buttons: 1, clickCount: 1 });
	const up = (p) => mouse('mouseReleased', p, { button: 'left', buttons: 0, clickCount: 1 });
	const space = (type) => t.cdp.call('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32, ...(type === 'keyDown' ? { text: ' ', unmodifiedText: ' ' } : {}) });
	// the visible cards of the note, top to bottom (block order)
	const CARDS = `${t.reg}.liveEntries().filter((e) => e.host.sourcePath === ${J(rel)} && e.root.isConnected && e.root.getClientRects().length > 0).map((e) => e.root).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)`;
	const point = async (k, sign) => {
		const p = await t.ev(`(() => { const b = (${CARDS})[${k}]?.querySelector('button[aria-label^="${sign}"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
		t.expect(p, `${rel}: no ${sign} button on card ${k}`);
		return p;
	};
	const focus = async (k, sign) => t.expect(await t.ev(`(() => { const b = (${CARDS})[${k}]?.querySelector('button[aria-label^="${sign}"]'); b?.focus(); return !!b && document.activeElement === b; })()`), `${rel}: the ${sign} button on card ${k} did not take the focus`);
	await mouse('mouseMoved', { x: 5, y: 5 });
	await t.reset(rel);
	await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); const leaf = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: ${J(rel)}, mode: ${J(mode === 'lp' ? 'source' : 'preview')}, source: false }, active: true }); if (${J(mode)} === 'lp') leaf.view.editor.setCursor({ line: 0, ch: 0 }); })()`);
	await t.waitFor(`(${CARDS}).length === ${cards}`, `${rel} ${mode}: ${cards} card(s) drawn`, 15000);
	await t.sleep(900);
	const mk = await t.mark();
	try {
		await t.ev(gs342Hold(rel));
		const held = () => t.waitFor('window.__gs342w.held === true', `${rel} ${mode}: the first + write is held`, 5000);
		const redrawn = async () => {
			const t0 = Date.now();
			while (!(await t.ev('window.__gs342p.removed')) && Date.now() - t0 < 2000) await t.sleep(20);
			await t.sleep(120); // at least 70 ms after the press, and the redraw on screen
		};
		if (input === 'space') {
			await focus(0, 'Increase');
			await space('keyDown');
			await space('keyUp');
			await held();
			await focus(press, 'Increase');
			await t.ev(gs342Probe('keydown', 'keyup'));
			await space('keyDown');
			await redrawn();
			if (releaseOn !== 'Increase') await focus(press, releaseOn);
			await space('keyUp');
		} else {
			const first = await point(0, 'Increase');
			await mouse('mouseMoved', first);
			await down(first);
			await up(first);
			await held();
			const at = await point(press, 'Increase');
			await mouse('mouseMoved', at);
			await t.ev(gs342Probe('pointerdown', 'pointerup'));
			await down(at);
			await redrawn();
			let release = at;
			if (releaseOn !== 'Increase') {
				release = await point(press, releaseOn);
				await mouse('mouseMoved', release, { button: 'left', buttons: 1 });
			}
			await up(release);
		}
		await t.sleep(1200); // the tracker's wait (at most 500 ms) and the 400 ms save debounce
		await t.waitFor(`${t.reg}.pendingWrites().length === 0`, `${rel} ${mode}: write idle`, 5000);
		await t.sleep(300);
		const seen = await t.ev(`({ removed: window.__gs342p.removed, clicks: window.__gs342p.clicks.slice(), shown: (${CARDS}).map((r) => Number(r.querySelector('input')?.value)) })`);
		return { ...seen, values: t.counterValues(rel), notices: await t.noticesSince(mk) };
	} finally {
		await t.ev(GS342_CLEAN);
	}
}

// ---- G-S340 (GitHub #340) fixtures and cell ----
const GS340_NOTE = (id) => `# gs340 ${id}\n\nTOP\n\n## Tracker\n\n${COUNTER(1, 'Alpha')}\n\n${COUNTER(1, 'Beta')}\n\n## After\n\nEND\n`;
// [id, kind, mode, steps, want [Alpha, Beta]]: a step is a + on that counter's card (a real mouse click), or 'outside' (Alpha set to 7 from outside)
const GS340_CELLS = [
	['a', 'embed', 'rv', ['Alpha', 'Beta', 'Beta'], [2, 3]],
	['b', 'hover', 'rv', ['Alpha', 'Beta', 'Beta'], [2, 3]],
	['c', 'embed', 'lp', ['Alpha', 'Beta', 'Beta'], [2, 3]],
	['d', 'hover', 'lp', ['Alpha', 'Beta', 'Beta'], [2, 3]],
	['e', 'embed', 'rv', ['Beta', 'Alpha', 'Alpha'], [3, 2]],
	['f', 'embed', 'rv', ['outside', 'Beta'], [7, 2]],
];
for (const [id, kind] of GS340_CELLS) {
	FIXTURES[`Lifecycle/gs340-${id}-src.md`] = GS340_NOTE(id);
	FIXTURES[`Lifecycle/gs340-${id}-host.md`] = kind === 'embed' ? `# gs340 ${id} host\n\n![[gs340-${id}-src#Tracker]]\n\nafter\n` : `# gs340 ${id} host\n\nsee [[gs340-${id}-src#Tracker]] here\n\nfiller\n`;
}

async function gs340Cell(t, { id, kind, mode, steps }, judge) {
	const K = gs83Kit(t);
	const J = JSON.stringify;
	const SRC = `Lifecycle/gs340-${id}-src.md`;
	const HOST = `Lifecycle/gs340-${id}-host.md`;
	const rec = { clicks: 0 };
	const inPart = kind === 'hover' ? `e.root.closest('.hover-popover')` : `e.root.closest('.internal-embed, .markdown-embed')`;
	const ES = `app.plugins.plugins['draw-steel-elements'].viewRegistry.liveEntries().filter((e) => e.host.sourcePath === ${J(SRC)} && e.root.isConnected && ${inPart})`;
	const CARD = (name) => `(${ES}).find((e) => e.root.querySelector('.dse-counter__name')?.textContent === ${J(name)})`;
	const valueIn = (name) => Number(/^current_value: (\d+)$/m.exec(t.read(SRC).split('```ds-counter').find((b) => b.includes(`name: ${name}\n`)) ?? '')?.[1]);
	// the card that is NOT written by the first step: the one the bug stops
	const keptName = steps[0] === 'outside' ? 'Beta' : steps[1];
	try {
		await t.reset(SRC);
		await t.reset(HOST);
		if (kind === 'hover') {
			const link = await K.openHost(HOST, mode);
			rec.hover = await K.hover(link, SRC);
			await t.sleep(400);
			await K.moveTo(`(${ES})[0].root`);
			await t.sleep(300);
		} else {
			const st = mode === 'rv' ? { mode: 'preview' } : { mode: 'source', source: false };
			await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); const leaf = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); await leaf.setViewState({ type: 'markdown', state: { file: ${J(HOST)}, ...${J(st)} }, active: true }); return true; })()`);
			if (mode === 'lp') await t.ev(`(() => { app.workspace.getMostRecentLeaf().view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
		}
		await t.waitFor(`(${ES}).length === 2`, `${id}: both cards are drawn`, 15000);
		await t.sleep(600);
		await t.ev(`(() => { window.__gs340el = (${CARD(keptName)}).host.containerEl; return true; })()`);
		const mk = await t.mark();
		for (let i = 0; i < steps.length; i++) {
			const name = steps[i];
			const before = t.read(SRC);
			if (name === 'outside') {
				// the metadata cache has PARSED the written text (its 'changed' event carries it and the file has an entry again), as G-S115
				rec.outside = await t.ev(`(async () => {
  const f = app.vault.getAbstractFileByPath(${J(SRC)});
  const events = []; let wake = () => {};
  const ref = app.metadataCache.on('changed', (file, data) => { if (file === f) { events.push(data); wake(); } });
  try {
    const written = await app.vault.process(f, (c) => c.replace('name: Alpha\\ncurrent_value: 1', 'name: Alpha\\ncurrent_value: 7'));
    const caughtUp = () => events.includes(written) && app.metadataCache.getFileCache(f) !== null;
    await new Promise((done) => {
      const timer = setTimeout(done, 5000);
      wake = () => { if (caughtUp()) { clearTimeout(timer); done(); } };
      wake();
    });
    return caughtUp();
  } finally {
    app.metadataCache.offref(ref);
  }
})()`);
			} else {
				await K.click(`(${CARD(name)}).root.querySelector('button[aria-label^="Increase"]')`);
				rec.clicks++;
				const t0 = Date.now();
				while (Date.now() - t0 < 3000 && t.read(SRC) === before) await t.sleep(50);
			}
			await t.sleep(1500);
			if (i === 0) rec.kept = await t.ev(`(() => { const e = ${CARD(keptName)}; return !!e && e.host.containerEl === window.__gs340el && window.__gs340el.isConnected; })()`);
		}
		rec.values = [valueIn('Alpha'), valueIn('Beta')];
		rec.shown = await t.ev(`['Alpha', 'Beta'].map((n) => { const e = (${ES}).find((x) => x.root.querySelector('.dse-counter__name')?.textContent === n); return Number(e?.root.querySelector('.dse-counter__value')?.value); })`);
		rec.notices = (await t.noticesSince(mk)).filter((x) => /Draw Steel Elements/.test(x));
	} catch (e) {
		rec.error = e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		await K.cleanup();
		await t.ev(`(() => { delete window.__gs340el; app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
		rethrow();
	}
	return rec;
}

// ---- G-S367 (GitHub #367) fixtures and cell ----
// card 0 is the one whose write is held; `b` is the card with the unsaved clicks (card 0 itself when it is alone)
const GS367_NOTE = (...blocks) => `# gs367\n\nTOP\n\n${blocks.map((x, i) => `${x}\n\nM${i + 1}\n`).join('\n')}\nBOTTOM\n`;
const GS367_LAYOUTS = {
	two: { start: [5, 5], b: 1, note: GS367_NOTE(COUNTER(5, 'Twin'), COUNTER(5, 'Twin')) },
	three: { start: [5, 5, 5], b: 1, note: GS367_NOTE(COUNTER(5, 'Twin'), COUNTER(5, 'Twin'), COUNTER(5, 'Twin')) },
	callout: { start: [5, 3], b: 1, note: GS367_NOTE(QUOTED_XY(['[!note] Camp'])) },
	one: { start: [5], b: 0, note: GS367_NOTE(COUNTER(5, 'Solo')) },
	// A line of inline code with three backticks above each block: read as a fence it hid the blocks, and the card was moved to and fro for ever (a frozen page).
	inline: { start: [5, 5, 5], b: 1, note: GS367_NOTE(...[1, 2, 3].map(() => `\`\`\`2d10\`\`\` is a power roll\n\n${COUNTER(5, 'Twin')}`)) },
};
const GS367_CELLS = [['two', 'rv'], ['two', 'lp'], ['three', 'rv'], ['three', 'lp'], ['callout', 'rv'], ['callout', 'lp'], ['one', 'lp'], ['inline', 'rv'], ['inline', 'lp']];
for (const [id, mode] of GS367_CELLS) FIXTURES[`Lifecycle/gs367-${id}-${mode}.md`] = GS367_LAYOUTS[id].note;
// Two more, on two identical counters A and B with saves so slow that a third one waits behind them (`gs367Slow`): `twin` (Reading view) and `again` (Live Preview).
const GS367_SLOW = { twin: { mode: 'rv', want: [11, 8] }, again: { mode: 'lp', want: [6, 10] } };
for (const id of Object.keys(GS367_SLOW)) FIXTURES[`Lifecycle/gs367-${id}-${GS367_SLOW[id].mode}.md`] = GS367_LAYOUTS.two.note;

/** Page side: from now on every write of the note is done, but its `writeFile` promise settles only when released. */
const gs367Hold = (rel) => `(() => { const fsp = app.vault.adapter.fsPromises; const orig = fsp.writeFile; const g = (window.__gs367w = { held: [], open: false, restore: () => { fsp.writeFile = orig; } }); fsp.writeFile = function (...a) { const p = orig.apply(this, a); if (g.open || !String(a[0]).endsWith(${JSON.stringify(rel.split('/').pop())})) return p; return p.then((v) => new Promise((r) => g.held.push(() => r(v)))); }; return true; })()`;
/**
 * Page side: what `Vault.read` / `cachedRead` return for the note waits until `letReads()`. The read itself is done and out of the way of the next write, so Obsidian draws a text it read before
 * a write that is running by then.
 */
const gs367HoldReads = (rel) => `(() => { const g = window.__gs367w; const held = []; let on = true; for (const n of ['read', 'cachedRead']) { const orig = app.vault[n]; app.vault[n] = function (f, ...x) { const p = orig.call(this, f, ...x); return on && f.name === ${JSON.stringify(rel.split('/').pop())} ? p.then((v) => new Promise((r) => (on ? held.push(() => r(v)) : r(v)))) : p; }; } g.letReads = () => { on = false; delete app.vault.read; delete app.vault.cachedRead; held.splice(0).forEach((f) => f()); }; return true; })()`;
const GS367_OPEN_ALL = `(() => { const g = window.__gs367w; g.open = true; g.held.splice(0).forEach((f) => f()); return true; })()`;
const GS367_CLEAN = `(() => { const g = window.__gs367w; if (g) { g.letReads?.(); g.open = true; g.held.splice(0).forEach((f) => f()); g.restore(); } delete window.__gs367w; delete window.__gs367at; return true; })()`;

/**
 * + once on card 0 (its write is held), + three times on card `b`, let the write go, wait until Obsidian has drawn card 0 again, + twice more on card `b`
 * while its own write is held. Returns what the cards show right after the redraw.
 */
async function gs367Play({ click, held, letGo, watch, redrawn, shown }, b) {
	await click(0);
	await held('the first write');
	for (let i = 0; i < 3; i++) await click(b);
	await watch(0);
	await letGo();
	await redrawn(0);
	const after = await shown();
	await held(`after the redraw, the write of card ${b}'s three clicks`);
	for (let i = 0; i < 2; i++) await click(b);
	return after;
}

/**
 * The slow cells. A and B are clicked in one debounce, so B is written first and A right behind it, held. Obsidian's read of the note waits behind A. B is clicked again and that write
 * (`queued`) waits behind the read: the redraw that follows A's write is drawn while B's second write runs, held, from a note without it.
 * - `twin`: A then reads the number B's running write holds. B's card must not be put on A: three clicks on A stay in A.
 * - `again`: B's card is thrown away with a click that is in no write yet, and its successor is clicked and thrown away in turn, by B's second write: the third card shows every click.
 */
async function gs367Slow({ click, held, letGo, watch, redrawn, shown, queued, holdReads, letReads }, id) {
	const [onA, onB] = id === 'twin' ? [3, 2] : [1, 1];
	for (let i = 0; i < onA; i++) await click(0);
	for (let i = 0; i < onB; i++) await click(1);
	await held("B's first write");
	if (id === 'twin') await holdReads(); // the read B's first write asks for, too: it waits behind A's write
	await letGo();
	await held("A's write");
	await click(1);
	await queued(1, 5 + onB + 1);
	if (id === 'again') await click(1);
	await watch(id === 'twin' ? 0 : 1);
	if (id === 'twin') {
		await letGo();
		await held("B's second write");
		await letReads(); // drawn now: a note without the write that is running
		await redrawn(0);
		for (let i = 0; i < 3; i++) await click(0);
		return shown();
	}
	await letGo();
	await redrawn(1);
	await held("B's second write");
	await click(1);
	await watch(1);
	await letGo();
	await redrawn(1);
	const after = await shown();
	await click(1);
	return after;
}

/**
 * After a failed step (the time limit on every command, 30 s, is what ends a step on a stuck page): does the page still run script? A page in an endless
 * loop answers nothing. Its script is then ended and the window loaded again, so that the run can go on (ending the script alone is not enough: the page
 * is stuck again once the held writes are let go).
 */
async function gs367Frozen(t) {
	if (await t.cdp.send('Runtime.evaluate', { expression: '1' }, 5000).then(() => true, () => false)) return false;
	await t.cdp.send('Runtime.terminateExecution', {}, 5000).catch(() => {});
	await t.ev('(() => { window.__gs367old = true; return true; })()');
	await t.cdp.send('Page.reload', {}, 10000);
	await t.sleep(3000);
	await t.waitFor("!window.__gs367old && window.app?.workspace?.layoutReady === true && !!app.plugins?.plugins?.['draw-steel-elements']", 'the window loaded again', 45000);
	await t.sleep(800);
	await t.ev(PAGE_HELPERS);
	return true;
}

/** Open the cell's note, play it with every write held, let everything go. `judge` gets what was seen, with `error` when a write was not held or no redraw came where one was due. */
async function gs367Cell(t, { id, mode }, judge) {
	const J = JSON.stringify;
	const slow = id in GS367_SLOW;
	const { start, b } = GS367_LAYOUTS[slow ? 'two' : id];
	const rel = `Lifecycle/gs367-${id}-${mode}.md`;
	const SCOPE = `app.workspace.getMostRecentLeaf().view.containerEl.querySelector(${J(mode === 'lp' ? '.markdown-source-view' : '.markdown-reading-view')})`;
	const CARDS = `Array.from((${SCOPE}).querySelectorAll('[data-dse-element="counter"]')).filter((r) => r.isConnected && r.getClientRects().length > 0)`;
	const shown = () => t.ev(`(${CARDS}).map((r) => Number(r.querySelector('input.dse-counter__value')?.value))`);
	const mouse = (type, p, extra = {}) => t.cdp.call('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...extra });
	const click = async (k) => {
		const p = await t.ev(`(() => { const btn = (${CARDS})[${k}]?.querySelector('button[aria-label^="Increase"]'); if (!btn) return null; const r = btn.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
		t.expect(p, `${rel}: no + button on card ${k}`);
		await mouse('mouseMoved', p);
		await mouse('mousePressed', p, { button: 'left', buttons: 1, clickCount: 1 });
		await mouse('mouseReleased', p, { button: 'left', buttons: 0, clickCount: 1 });
	};
	const at = (k) => `(${CARDS})[${k}]?.parentElement`;
	const on = {
		click,
		shown,
		held: (what) => t.waitFor('window.__gs367w.held.length === 1', `${what} is held`, 5000),
		letGo: () => t.ev('(() => { window.__gs367w.held.shift()(); return true; })()'),
		/** Card `k` has handed over its save of `value` (it holds that claim ticket), behind the write that is held. */
		queued: (k, value) => t.waitFor(`(() => { const root = (${CARDS})[${k}]; const e = ${t.reg}.liveEntries().find((x) => x.root === root); return !!e && e.tickets.some((x) => x.body.includes('current_value: ${value}')); })()`, `card ${k}'s save of ${value} is waiting`, 5000),
		holdReads: () => t.ev(gs367HoldReads(rel)),
		letReads: () => t.ev('(() => { window.__gs367w.letReads(); return true; })()'),
		watch: (k) => t.ev(`(() => { window.__gs367at = ${at(k)}; return !!window.__gs367at; })()`),
		redrawn: async (k) => {
			await t.waitFor(`(${CARDS}).length === ${start.length} && ${at(k)} !== window.__gs367at`, `card ${k} drawn again`, 5000);
			await t.ev('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
		},
	};
	const rec = {};
	await mouse('mouseMoved', { x: 5, y: 5 });
	await t.reset(rel);
	try {
		await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); const leaf = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); await leaf.setViewState({ type: 'markdown', state: { file: ${J(rel)}, mode: ${J(mode === 'lp' ? 'source' : 'preview')}, source: false }, active: true }); if (${J(mode)} === 'lp') leaf.view.editor.setCursor({ line: 0, ch: 0 }); })()`);
		await t.waitFor(`(${CARDS}).length === ${start.length}`, `${start.length} card(s) drawn`, 15000);
		await t.sleep(900);
		const mk = await t.mark();
		await t.ev(gs367Hold(rel));
		rec.redrawn = slow ? await gs367Slow(on, id) : await gs367Play(on, b);
		await t.ev(GS367_OPEN_ALL);
		await t.sleep(900); // the 400 ms save debounce of the last clicks
		await t.waitFor(`${t.reg}.pendingWrites().length === 0`, 'write idle', 5000);
		await t.sleep(400);
		rec.shown = await shown();
		rec.values = t.counterValues(rel);
		rec.notices = (await t.noticesSince(mk)).filter((x) => /Draw Steel Elements/.test(x));
	} catch (e) {
		rec.error = (await gs367Frozen(t)) ? `the page was frozen: it answered nothing (${e.message})` : e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		await t.ev(GS367_CLEAN);
		rethrow();
	}
	return rec;
}

// ---- G-S370 (GitHub #370) fixtures and kit ----
const GS370_PRJ = fence('ds-project', ['goal_name: Bridge', 'goal_points: 100', 'accrued: 0', 'rolls: []', 'current_respite: 1']);
const GS370_PTY = fence('ds-party', ['members:', '  - name: Kira', '    victories: 0', 'party:', '  hero_tokens: 2']);
const GS370_NOTE = (id, body) => `# gs370 ${id}\n\nTOP\n\n${body}\n\nBOTTOM\n`;
const GS370_CALLOUT = 'Lifecycle/gs370-callout.md';
const GS370_PARTY = 'Lifecycle/gs370-party.md';
const GS370_TWINS = 'Lifecycle/gs370-twins.md';
FIXTURES[GS370_CALLOUT] = GS370_NOTE('callout', quoted(`[!note] Camp\n${COUNTER(5, 'Near')}\n\n${GS370_PRJ}`));
FIXTURES[GS370_PARTY] = GS370_NOTE('party', GS370_PTY);
FIXTURES[GS370_TWINS] = GS370_NOTE('twins', `${GS370_PRJ}\n\nMID\n\n${GS370_PRJ}`);
/** The project's boxes (roll, points, breakthrough, characteristic, skill) filled in by `fill`, and as the card is built. */
const GS370_FILLED = ['15', '17', true, '2', true];
const GS370_FRESH = ['', '', false, '0', false];
/** The `roll/points` of every row logged in the note. */
const gs370Rows = (text) => [...text.matchAll(/roll: (\d+)\n(?:> )?\s*points: (\d+)/g)].map((m) => `${m[1]}/${m[2]}`);

/** Real mouse and real keys on the visible `el` cards (`project` / `party`) of pane `pane`, counted top to bottom. */
function gs370Kit(t) {
	const J = JSON.stringify;
	const mouse = (type, p, extra = {}) => t.cdp.call('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...extra });
	const down = (p) => mouse('mousePressed', p, { button: 'left', buttons: 1, clickCount: 1 });
	const up = (p) => mouse('mouseReleased', p, { button: 'left', buttons: 0, clickCount: 1 });
	const cards = (el, pane = 0) => `${t.reg}.liveEntries().map((e) => e.root).filter((r) => r.getAttribute('data-dse-element') === ${J(el)} && r.getClientRects().length > 0 && app.workspace.getLeavesOfType('markdown')[${pane}]?.view.containerEl.contains(r)).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)`;
	const find = (el, sel, n = 0, pane = 0) => `(${cards(el, pane)})[${n}]?.querySelector(${J(sel)})`;
	const button = (el, label, n = 0, pane = 0) => find(el, `button[aria-label^="${label}"]`, n, pane);
	const point = async (expr) => {
		const p = await t.ev(`(() => { const e = ${expr}; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
		t.expect(p, `nothing to press: ${expr.slice(-90)}`);
		return p;
	};
	const click = async (expr) => {
		const p = await point(expr);
		await mouse('mouseMoved', p);
		await down(p);
		await up(p);
	};
	const type = async (expr, digits) => {
		await click(expr);
		await t.ev(`(() => { (${expr}).select(); return true; })()`);
		for (const ch of digits) {
			const key = { key: ch, code: `Digit${ch}`, windowsVirtualKeyCode: ch.charCodeAt(0) };
			await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', text: ch, unmodifiedText: ch, ...key });
			await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
		}
	};
	const fill = async (n = 0, pane = 0) => {
		await type(find('project', '.dse-prj__roll-input', n, pane), '15');
		await type(find('project', '.dse-prj__points-input', n, pane), '17');
		await click(find('project', '.dse-prj__breakthrough-label input', n, pane));
		await type(find('project', '.dse-prj__char-input', n, pane), '2');
		await click(find('project', '.dse-prj__skill-label input', n, pane));
	};
	/** What the boxes of every card hold, card by card. */
	const boxes = (el, pane = 0) => t.ev(`(${cards(el, pane)}).map((r) => Array.from(r.querySelectorAll('.dse-prj__roll-form input, .dse-party__award-input'), (i) => (i.type === 'checkbox' ? i.checked : i.value)))`);
	const count = (el, n, pane = 0) => t.waitFor(`(${cards(el, pane)}).length === ${n}`, `${n} ${el} card(s) in pane ${pane}`, 10000);
	/** No card of the pane has been replaced for 400 ms. */
	const still = async (el, pane = 0) => {
		const t0 = Date.now();
		for (let calm = 0; calm < 4; await t.sleep(100)) {
			calm = (await t.ev(`(() => { const all = ${cards(el, pane)}; const drawn = all.some((r) => !r.__gs370seen); all.forEach((r) => (r.__gs370seen = true)); return drawn; })()`)) ? 0 : calm + 1;
			t.expect(Date.now() - t0 < 10000, `the ${el} cards of pane ${pane} never stopped being drawn`);
		}
	};
	const tag = (el, n = 0, pane = 0) => t.ev(`(() => { (${cards(el, pane)})[${n}].__gs370old = true; return true; })()`);
	const redrawn = (el, n = 0, pane = 0) => t.waitFor(`(() => { const r = (${cards(el, pane)})[${n}]; return !!r && !r.__gs370old && !!r.querySelector('.dse-prj__roll-form input, .dse-party__award-input'); })()`, `card ${n} of pane ${pane} drawn again`, 8000);
	const idle = () => t.waitFor(`${t.reg}.pendingWrites().length === 0`, 'write idle', 6000);
	const show = async (rel, mode) => {
		await t.ev(`(async () => { const leaf = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: ${J(rel)}, mode: ${J(mode === 'lp' ? 'source' : 'preview')}, source: false }, active: true }); if (${J(mode)} === 'lp') leaf.view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
	};
	/** `rel` as it was, freshly opened in `panes` panes with `n` `el` cards in each. */
	const open = async (rel, mode, el, n, panes = 1) => {
		await mouse('mouseMoved', { x: 5, y: 5 });
		await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
		await show('Lifecycle/other.md', 'rv');
		await t.reset(rel);
		await show(rel, mode);
		for (let i = 1; i < panes; i++) await t.ev(`(async () => { const leaf = app.workspace.getLeaf('split', 'vertical'); await leaf.setViewState({ type: 'markdown', state: { file: ${J(rel)}, mode: ${J(mode === 'lp' ? 'source' : 'preview')}, source: false }, active: true }); if (${J(mode)} === 'lp') leaf.view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
		for (let i = 0; i < panes; i++) {
			await count(el, n, i);
			await still(el, i);
		}
	};
	return { mouse, down, up, cards, find, button, point, click, type, fill, boxes, count, still, tag, redrawn, idle, show, open };
}

// ---- G-S378 (GitHub #378) fixtures and cell ----
const GS378_CALLOUT = () => QUOTED(['[!note] Camp'], 5, 'Twin');
const GS378_NOTES = {
	whole: (id) => `# gs378 ${id}\n\nTOP\n\n${GS378_CALLOUT()}\n\nM1\n\n${GS378_CALLOUT()}\n\nM2\n`,
	heading: (id) => `# gs378 ${id}\n\nTOP\n\n## Camp\n\n${GS378_CALLOUT()}\n\nM1\n\n${GS378_CALLOUT()}\n\nM2\n\n## Other\n\nEND\n`,
	// GitHub #376: two identical counters, in no callout, under one heading
	plain: (id) => `# gs378 ${id}\n\nTOP\n\n## Camp\n\n${COUNTER(5, 'Twin')}\n\nM1\n\n${COUNTER(5, 'Twin')}\n\nM2\n\n## Other\n\nEND\n`,
};
// id -> the note's layout, how it is shown, the mode, the steps (a step is a real + on card 0, the upper, or 1; 'form' is the pencil of card 0, its value set to 46, Save) and the note's values after each
const GS378_ISSUE = { steps: [1, 0, 0, 1], want: [[5, 6], [6, 6], [7, 6], [7, 7]] };
const GS378_CELLS = [
	{ id: 'a', note: 'whole', show: 'embed', mode: 'rv', ...GS378_ISSUE },
	{ id: 'b', note: 'whole', show: 'embed', mode: 'lp', ...GS378_ISSUE },
	{ id: 'c', note: 'whole', show: 'hover', mode: 'rv', ...GS378_ISSUE },
	{ id: 'd', note: 'whole', show: 'embed', mode: 'rv', steps: [1, 0, 'form'], want: [[5, 6], [6, 6], [46, 6]] },
	// (e), (f): an embed of one heading, where the handed card must also be drawn again (`movedToTwin`) for its clicks to be saved; (f) is GitHub #376's own steps
	{ id: 'e', note: 'heading', part: 'Camp', show: 'embed', mode: 'rv', ...GS378_ISSUE },
	{ id: 'f', note: 'plain', part: 'Camp', show: 'embed', mode: 'lp', steps: [1, 0, 0, 1, 0, 1], want: [[5, 6], [6, 6], [7, 6], [7, 7], [8, 7], [8, 8]] },
];
for (const c of GS378_CELLS) {
	const src = `gs378-${c.id}-src`;
	const link = c.part ? `${src}#${c.part}` : src;
	FIXTURES[`Lifecycle/${src}.md`] = GS378_NOTES[c.note](c.id);
	FIXTURES[`Lifecycle/gs378-${c.id}-host.md`] = c.show === 'embed' ? `# gs378 ${c.id} host\n\n![[${link}]]\n\nafter\n` : `# gs378 ${c.id} host\n\nsee [[${link}]] here\n\nfiller\n`;
}
/** The note without what is inside its blocks: every byte of it must stay. */
const gs378Around = (note) => note.replace(/```ds-counter[\s\S]*?```/g, '@@BLOCK@@');

/**
 * Play one cell. After each step: the note's values, what the two cards show and the Notices. `moved`: after the second step the upper card is drawn in the element
 * the lower card was drawn in after the first, i.e. Obsidian handed it to the twin (without that the cell tests nothing).
 */
async function gs378Cell(t, { id, show, mode, steps }, judge) {
	const K = gs83Kit(t);
	const J = JSON.stringify;
	const SRC = `Lifecycle/gs378-${id}-src.md`;
	const HOST = `Lifecycle/gs378-${id}-host.md`;
	const scope = show === 'hover' ? `document.querySelector('.popover.hover-popover')` : `app.workspace.getMostRecentLeaf().view.containerEl.querySelector(${J(mode === 'lp' ? '.markdown-source-view' : '.markdown-reading-view')})`;
	const CARDS = `Array.from((${scope})?.querySelectorAll('.markdown-embed [data-dse-element="counter"]') ?? []).filter((r) => r.isConnected && r.getClientRects().length > 0)`;
	const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
	const rec = { steps: [] };
	try {
		if (steps.includes('form')) await t.ev(`${prefs}.set('authoringControls', true)`); // the Edit pencil
		await t.reset(SRC);
		await t.reset(HOST);
		if (show === 'hover') {
			const link = await K.openHost(HOST, mode);
			rec.hover = await K.hover(link, SRC);
			await t.sleep(400);
			await K.moveTo(`(${CARDS})[0]`);
		} else {
			await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); const leaf = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); await leaf.setViewState({ type: 'markdown', state: { file: ${J(HOST)}, mode: ${J(mode === 'lp' ? 'source' : 'preview')}, source: false }, active: true }); if (${J(mode)} === 'lp') leaf.view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
		}
		await t.waitFor(`(${CARDS}).length === 2`, `${id}: both cards are drawn`, 15000);
		await t.sleep(900);
		rec.around = gs378Around(t.read(SRC));
		const mk = await t.mark();
		for (let i = 0; i < steps.length; i++) {
			const before = t.read(SRC);
			if (steps[i] === 'form') {
				await K.clickRevealed(`(${CARDS})[0].querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]')`, `${id} pencil`);
				await t.waitFor(`!!${K.RAW}`, `${id}: the form is open`, 5000);
				await t.ev(`(() => { const box = ${K.RAW}; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, box.value.replace(/current_value: \\d+/, 'current_value: 46')); box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
				await K.click(K.SAVE);
			} else {
				await K.click(`(${CARDS})[${steps[i]}].querySelector('button[aria-label^="Increase"]')`);
			}
			const t0 = Date.now();
			while (Date.now() - t0 < 3000 && t.read(SRC) === before) await t.sleep(50);
			await t.sleep(1500);
			rec.steps.push({
				values: t.counterValues(SRC),
				shown: await t.ev(`(${CARDS}).map((r) => Number(r.querySelector('input.dse-counter__value')?.value))`),
				notices: (await t.noticesSince(mk)).filter((x) => /Draw Steel Elements/.test(x)),
			});
			if (i === 0) await t.ev(`(() => { window.__gs378el = (${CARDS})[1]?.parentElement ?? null; return true; })()`);
			if (i === 1) rec.moved = await t.ev(`!!window.__gs378el && (${CARDS})[0]?.parentElement === window.__gs378el`);
		}
		rec.outsideBlocks = gs378Around(t.read(SRC));
	} catch (e) {
		rec.error = e.message;
	} finally {
		const rethrow = judgeNow(judge, rec); // #324: judged before the cleanup
		await K.cleanup();
		await t.ev(`(() => { delete window.__gs378el; app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
		if (steps.includes('form')) await t.ev(`${prefs}.set('authoringControls', false)`);
		rethrow();
	}
	return rec;
}

const SCENARIOS = [
	{
		// SC-343: identical twins, 4 lines inserted above — the SECTION path writes the right twin.
		id: 'G-S7a',
		async run(t) {
			const rel = 'Lifecycle/twins.md';
			await t.open(rel);
			await t.reset(rel);
			await t.edit(rel, `c.replace('TOP', 'TOP\\n\\nshift 1\\n\\nshift 2')`);
			await t.sleep(1200);
			const m = await t.mark();
			await t.clickIncrease(1);
			await t.sleep(1500);
			const values = t.counterValues(rel);
			t.expect(JSON.stringify(values) === '[5,6]', `expected [5,6], got ${JSON.stringify(values)}`);
			t.expect(t.integrity(rel).ok, `note integrity: ${JSON.stringify(t.integrity(rel))}`);
			t.expect((await t.noticesSince(m)).length === 0, 'unexpected Notice');
			return `values=[5,6], writes=${await t.modsSince(m, rel)}`;
		},
	},
	{
		// SC-343: twins identical, +16 lines above, click the lower twin, navigate away 30 ms later:
		// the flush runs with the section gone and must pick the lower twin by position.
		id: 'G-S7b',
		async run(t) {
			const rel = 'Lifecycle/twins.md';
			await t.open(rel);
			await t.reset(rel);
			const add = Array.from({ length: 8 }, (_, i) => `\\n\\nshift ${i}`).join('');
			await t.edit(rel, `c.replace('TOP', 'TOP${add}')`);
			await t.sleep(1200);
			const m = await t.mark();
			await t.clickIncrease(1);
			await t.sleep(30);
			await t.open('Lifecycle/other.md');
			await t.sleep(1500);
			const values = t.counterValues(rel);
			t.expect(JSON.stringify(values) === '[5,6]', `expected [5,6] (lower twin), got ${JSON.stringify(values)}`);
			t.expect(t.integrity(rel).ok, 'note integrity');
			t.expect(t.read('Lifecycle/other.md') === FIXTURES['Lifecycle/other.md'], 'other.md was written');
			t.expect((await t.noticesSince(m)).length === 0, 'unexpected Notice');
			return 'values=[5,6] via durable locate';
		},
	},
	{
		// SC-336: a click, then navigate away in the same leaf 30 ms later — the edit lands.
		id: 'G-S6a',
		async run(t) {
			const rel = 'Lifecycle/counter.md';
			await t.open(rel);
			await t.reset(rel);
			const m = await t.mark();
			await t.clickIncrease(0);
			await t.sleep(30);
			await t.open('Lifecycle/other.md');
			await t.sleep(1500);
			t.expect(t.counterValues(rel)[0] === 11, `expected 11, got ${t.counterValues(rel)[0]}`);
			t.expect(t.integrity(rel).ok, 'note integrity');
			t.expect(t.read('Lifecycle/other.md') === FIXTURES['Lifecycle/other.md'], 'other.md was written');
			t.expect((await t.noticesSince(m)).length === 0, 'unexpected Notice');
			t.expect((await t.errorsSince(m)).length === 0, `errors: ${JSON.stringify(await t.errorsSince(m))}`);
			return 'current_value=11 after navigate-away';
		},
	},
	{
		// A click, then the leaf is closed 30 ms later — the edit lands.
		id: 'G-S6b',
		async run(t) {
			const rel = 'Lifecycle/counter.md';
			await t.open(rel);
			await t.reset(rel);
			await t.ev(`(async () => { const leaf = app.workspace.getLeaf('split', 'vertical'); window.__lcLeaf = leaf; await leaf.setViewState({ type: 'markdown', state: { file: '${rel}', mode: 'preview' }, active: true }); })()`);
			await t.sleep(1200);
			const m = await t.mark();
			await t.clickIncrease(0, 'window.__lcLeaf');
			await t.sleep(30);
			await t.ev('window.__lcLeaf.detach()');
			await t.sleep(1500);
			t.expect(t.counterValues(rel)[0] === 11, `expected 11, got ${t.counterValues(rel)[0]}`);
			t.expect(t.integrity(rel).ok, 'note integrity');
			t.expect((await t.noticesSince(m)).length === 0, 'unexpected Notice');
			t.expect((await t.errorsSince(m)).length === 0, 'errors');
			return 'current_value=11 after leaf close';
		},
	},
	{
		// SC-343 final review (Important-1): an unterminated fence at EOF, located again by
		// BODY on the durable path (navigate-away 30 ms later) — must still land and close
		// the fence, never a false "not saved" Notice (base build: locateByBody couldn't see
		// an unterminated fence at all, so this scenario FAILs there).
		id: 'G-S6u',
		async run(t) {
			for (const rel of UNTERMINATED_NOTES) await unterminatedTailCase(t, rel, true);
			t.expect(t.read('Lifecycle/other.md') === FIXTURES['Lifecycle/other.md'], 'other.md was written');
			return 'current_value=11 after navigate-away, fence closed, trailing newline(s) kept (LF, two blank lines, CRLF)';
		},
	},
	{
		// SC-477 (review r1, HIGH-1): the same unterminated fence written IN PLACE - click, stay on the note. Obsidian
		// 1.14.4 reports the section's lineEnd as the note's LAST line, blank tail included, so the write used to replace
		// the tail and drop the note's final newline(s). Must read exactly like G-S6u: the close fence, then the tail.
		id: 'G-S28',
		async run(t) {
			for (const rel of UNTERMINATED_NOTES) await unterminatedTailCase(t, rel, false);
			return 'current_value=11 in place, fence closed, trailing newline(s) kept (LF, two blank lines, CRLF)';
		},
	},
	{
		// SC-343 §8: a click, then an external edit of the same block inside the 400 ms delay.
		// The external edit wins, our write is dropped, and exactly ONE Notice says so — a
		// second miss on the same note inside 5 s adds no second Notice.
		id: 'G-S5n',
		async run(t) {
			const rel = 'Lifecycle/counter.md';
			await t.open(rel);
			await t.reset(rel);
			const m = await t.mark();
			await t.clickIncrease(0);
			await t.sleep(100);
			await t.edit(rel, `c.replace('name: Health', 'name: Vigor')`);
			await t.sleep(1500);
			const text = t.read(rel);
			t.expect(text.includes('name: Vigor') && t.counterValues(rel)[0] === 10, `external edit must win: ${text}`);
			let notices = await t.noticesSince(m);
			t.expect(notices.length === 1 && notices[0] === NOTICE_TEXT('counter'), `expected one Notice, got ${JSON.stringify(notices)}`);
			await t.clickIncrease(0);
			await t.sleep(100);
			await t.edit(rel, `c.replace('name: Vigor', 'name: Grit')`);
			await t.sleep(1500);
			notices = await t.noticesSince(m);
			t.expect(notices.length === 1, `rate limit: expected 1 Notice in 5 s, got ${notices.length}`);
			t.expect(t.integrity(rel).ok, 'note integrity');
			return 'external edit kept; 1 Notice for 2 dropped writes';
		},
	},
	{
		// Spec G-S1 (SC-331): the ConditionsModal stays open across 5 live writes; row follows.
		id: 'G-S1',
		async run(t) {
			const rel = 'Lifecycle/tracker.md';
			await t.open(rel);
			await t.reset(rel);
			await t.tag(TRACKER, 's1');
			const m = await t.mark();
			await t.ev(`${t.root(TRACKER)}.querySelectorAll('.dse-cond--add')[0].click()`);
			await t.waitFor(`!!document.querySelector('.dse-condal-modal')`, 'conditions modal');
			const steps = [];
			const probe = async (label, expectIcons) => {
				await t.sleep(900);
				const open = await conditionsModalOpen(t);
				const same = await t.sameRoot(TRACKER, 's1');
				const icons = await t.ev(`${t.root(TRACKER)}.querySelectorAll('.dse-init__conditions')[0].querySelectorAll('.dse-cond:not(.dse-cond--add)').length`);
				t.expect(open && same && icons === expectIcons, `${label}: modalOpen=${open} sameRoot=${same} icons=${icons} (want ${expectIcons})`);
				steps.push(label);
			};
			for (let i = 1; i <= 3; i++) {
				await t.pickCondition();
				await probe(`add#${i}`, i);
			}
			await t.ev(`document.querySelectorAll('.dse-condal-modal .dse-condal__row')[0].querySelector('.dse-condal__act:not(.dse-condal__act--delete)').click()`);
			await t.waitFor(`!!document.querySelector('.dse-condal-modal .dse-condal__editor')`, 'customize editor');
			await t.ev(`document.querySelector('.dse-condal-modal .dse-cond-icons__choice[aria-label="Icon: skull"]').click()`);
			await probe('icon=skull', 3);
			await t.ev(`document.querySelectorAll('.dse-condal-modal .dse-condal__row')[2].querySelector('.dse-condal__act--delete').click()`);
			await probe('delete#3', 2);
			const writes = await t.modsSince(m, rel);
			t.expect(writes === 5, `expected 5 writes, got ${writes}`);
			await t.ev(`document.querySelector('.dse-condal-modal .dse-modal__footer button').click()`);
			await t.sleep(600);
			t.expect(!(await conditionsModalOpen(t)), 'Done did not close the modal');
			t.expect(t.integrity(rel).ok, 'note integrity');
			// Done, then open the next combatant's modal 30..600 ms later (SC-331 MED-1)
			for (const gap of [30, 150, 300, 420, 600]) {
				await t.reset(rel);
				await t.ev(`${t.root(TRACKER)}.querySelectorAll('.dse-cond--add')[0].click()`);
				await t.waitFor(`!!document.querySelector('.dse-condal-modal')`, 'modal');
				await t.pickCondition();
				await t.sleep(150);
				await t.ev(`document.querySelector('.dse-condal-modal .dse-modal__footer button').click()`);
				await t.sleep(gap);
				await t.ev(`${t.root(TRACKER)}.querySelectorAll('.dse-cond--add')[1].click()`);
				await t.sleep(1300);
				t.expect(await conditionsModalOpen(t), `second modal closed at gap ${gap} ms`);
				await t.key('Escape', 'Escape', 27);
				await t.sleep(400);
			}
			// pool modal condition removal, grid and detail call sites
			for (const site of ['grid', 'detail']) {
				await t.reset(rel);
				await t.tag(TRACKER, `pool-${site}`);
				if (site === 'grid') await t.ev(`${t.root(TRACKER)}.querySelector('.dse-init__group--enemies .dse-init__cell').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
				else await t.ev(`${t.root(TRACKER)}.querySelector('.dse-init__group--enemies .dse-init__detail .dse-init__stamina').click()`);
				await t.waitFor(`!!document.querySelector('.modal-container .dse-sedit__minions')`, 'pool modal');
				for (let i = 0; i < 2; i++) {
					await t.ev(`document.querySelector('.modal-container .dse-minion__conditions .condition-icon').click()`);
					await t.sleep(1100);
					t.expect(await t.ev(`!!document.querySelector('.modal-container .dse-sedit__minions')`), `pool modal (${site}) closed after removal ${i + 1}`);
				}
				t.expect(await t.sameRoot(TRACKER, `pool-${site}`), `pool (${site}): tracker root replaced`);
				await t.key('Escape', 'Escape', 27);
				await t.sleep(500);
			}
			// SC-340 Task 8 addendum §3: no wrong-instance adoption anywhere above.
			const stats1 = await t.stats();
			t.expect(stats1.collisions === 0 && stats1.ambiguous === 0, `collisions=${stats1.collisions} ambiguous=${stats1.ambiguous}`);
			await t.reset(rel);
			return `modal open across 5 writes; Done→reopen 5/5; pool 2 sites × 2 removals; collisions=0 ambiguous=0`;
		},
	},
	{
		// Spec G-S2 (SC-339): select a creature, save (the group's turn toggle; a selection itself writes nothing, GH #200), open the creature's stamina modal
		// 150/380 ms later, so that the write lands as it opens.
		id: 'G-S2',
		async run(t) {
			const rel = 'Lifecycle/ogres.md';
			await t.open(rel);
			for (const gap of [150, 380]) {
				await t.reset(rel);
				await forgetSession(t);
				await t.ev(`${t.root(TRACKER)}.querySelectorAll('.dse-init__group--enemies .dse-init__cell')[1].click()`);
				await t.ev(`${t.root(TRACKER)}.querySelector('.dse-init__group--enemies [data-dse-control="init.group.turn"]').click()`);
				await t.sleep(gap);
				await t.ev(`${t.root(TRACKER)}.querySelector('.dse-init__group--enemies .dse-init__detail .dse-init__stamina').click()`);
				await t.sleep(1500);
				t.expect(await t.ev(`!!document.querySelector('.modal-container .dse-modal')`), `stamina modal closed (gap ${gap})`);
				const title = await t.ev(`document.querySelector('.modal-container .dse-modal .dse-modal__title-text')?.textContent`);
				t.expect(/Ogre #2/.test(title ?? ''), `the window is not Ogre #2's (gap ${gap}): ${title}`);
				t.expect(/has_taken_turn: true/.test(t.read(rel)), `the turn toggle's write did not land (gap ${gap})`);
				await t.key('Escape', 'Escape', 27);
				await t.sleep(400);
			}
			const stats2 = await t.stats();
			t.expect(stats2.collisions === 0 && stats2.ambiguous === 0, `collisions=${stats2.collisions} ambiguous=${stats2.ambiguous}`);
			await t.reset(rel);
			await forgetSession(t); // later scenarios open this note with the first creature, as before
			return "Ogre #2's stamina modal survives the turn toggle's write at 150 and 380 ms; collisions=0 ambiguous=0";
		},
	},
	{
		// Spec G-S3: type fast into the Malice label while an earlier click's write lands;
		// phase 2 (Task 8 addendum §3, Task 6 fix): a half-typed EDITABLE stepper draft is
		// not committed by the adoption blur, and a real blur (Tab) afterwards commits it.
		id: 'G-S3',
		async run(t) {
			const rel = 'Lifecycle/ogres.md';
			await t.open(rel);
			await t.reset(rel);
			await t.tag(TRACKER, 's3');
			const text = 'abcdefghijklmnopqrstuvwxyz0123456789';
			await t.ev(`${t.root(TRACKER)}.querySelector('button.dse-init__portrait-toggle').click()`);
			await t.sleep(250);
			await t.ev(`${t.root(TRACKER)}.querySelector('input.dse-init__malice-quickadd-label').focus()`);
			for (const ch of text) {
				await t.cdp.call('Input.insertText', { text: ch });
				await t.sleep(6);
			}
			await t.sleep(400);
			// SC-340 Task 8 addendum §3: if this fails because Obsidian's re-render leaves
			// activeElement on something other than the input/body/null, report the observed
			// activeElement (tag/class) rather than changing adoptView's rule.
			const st = await t.ev(
				`(() => { const i = ${t.root(TRACKER)}.querySelector('input.dse-init__malice-quickadd-label'); const ae = document.activeElement; return { value: i.value, active: ae === i, caret: i.selectionStart, activeTag: ae ? ae.tagName : null, activeClass: ae ? ae.className : null }; })()`,
			);
			t.expect(await t.sameRoot(TRACKER, 's3'), 'tracker root replaced (not adopted)');
			t.expect(st.value === text, `typed text lost: "${st.value}"`);
			t.expect(st.active && st.caret === text.length, `focus/caret lost: ${JSON.stringify(st)}`);
			t.expect(/has_taken_turn: true/.test(t.read(rel)), 'the earlier click did not write');
			const stats3a = await t.stats();
			t.expect(stats3a.collisions === 0 && stats3a.ambiguous === 0, `collisions=${stats3a.collisions} ambiguous=${stats3a.ambiguous}`);
			await t.reset(rel);

			// Phase 2: click the counter's own Increase (schedules a write, 400 ms debounce),
			// then within ~100 ms select the stepper input's shown value and start a NEW
			// half-typed draft. The click's write must land and adopt the view — the draft
			// must NOT commit during that adoption blur, but a later real blur (Tab) must.
			const rel2 = 'Lifecycle/counter.md';
			const COUNTER_SEL = '[data-dse-element="counter"]';
			await t.open(rel2);
			await t.reset(rel2);
			await t.tag(COUNTER_SEL, 's3b');
			const m2 = await t.mark();
			await t.clickIncrease(0);
			await t.sleep(90);
			await t.ev(`(() => { const i = ${t.root(COUNTER_SEL)}.querySelector('input.dse-stepper__input'); i.focus(); i.select(); })()`);
			// "14" — within [min_value 0, max_value 20], so the assertions below isolate
			// "was the draft committed" from clamping (a literal "42" would clamp to 20).
			await t.cdp.call('Input.insertText', { text: '1' });
			await t.sleep(20);
			await t.cdp.call('Input.insertText', { text: '4' });
			await t.sleep(1500);
			t.expect(await t.sameRoot(COUNTER_SEL, 's3b'), 'counter root replaced (not adopted)');
			const writes2 = await t.modsSince(m2, rel2);
			t.expect(writes2 === 1, `expected exactly 1 write before the Tab blur, got ${writes2}`);
			t.expect(t.counterValues(rel2)[0] === 11, `the half-typed draft committed during the adoption: current_value=${t.counterValues(rel2)[0]}`);
			const st2 = await t.ev(`(() => { const i = ${t.root(COUNTER_SEL)}.querySelector('input.dse-stepper__input'); return { value: i.value, active: document.activeElement === i }; })()`);
			t.expect(st2.active, `focus lost after adoption: ${JSON.stringify(st2)}`);
			t.expect(st2.value === '14', `typed draft lost: "${st2.value}"`);
			await t.key('Tab', 'Tab', 9);
			await t.sleep(700);
			t.expect(t.counterValues(rel2)[0] === 14, `Tab blur did not commit the typed draft: current_value=${t.counterValues(rel2)[0]}`);
			t.expect(t.integrity(rel2).ok, 'note integrity');
			await t.reset(rel2);
			return `0/${text.length} keystrokes lost; focus/caret kept; half-typed stepper draft not committed by adoption, committed by Tab; collisions=0 ambiguous=0`;
		},
	},
	{
		// Spec G-S4: pane + embed, then two panes — writer-only adoption; leaked copy refused.
		id: 'G-S4',
		async run(t) {
			const B = 'Lifecycle/B.md';
			await t.open('Lifecycle/A.md');
			await t.reset(B);
			await t.ev(`(async () => { const leaf = app.workspace.getLeaf('split', 'vertical'); window.__lcB = leaf; await leaf.setViewState({ type: 'markdown', state: { file: '${B}', mode: 'preview' }, active: true }); })()`);
			await t.sleep(1500);
			const leaked = (await t.entries(B)).filter((e) => !e.connected).length;
			const leafA = `app.workspace.getLeavesOfType('markdown').find((l) => l.view.file?.path === 'Lifecycle/A.md')`;
			const leafB = 'window.__lcB';
			for (const [writer, other] of [[leafB, leafA], [leafA, leafB], [leafB, leafA], [leafA, leafB]]) {
				await t.tag(TRACKER, 'w', writer);
				await t.tag(TRACKER, 'o', other);
				const m = await t.mark();
				await t.ev(`${t.root(TRACKER, writer)}.querySelector('.dse-init__round-advance').click()`);
				await t.sleep(2500);
				t.expect(await t.sameRoot(TRACKER, 'w', writer), 'writer lost its view');
				t.expect(!(await t.sameRoot(TRACKER, 'o', other)), 'the other instance kept a stale view');
				t.expect((await t.modsSince(m, B)) === 1, 'not exactly one write');
				const round = (t.read(B).match(/round: (\d+)/) ?? [null, '1'])[1];
				const shown = await t.ev(`Array.from(document.querySelectorAll('${TRACKER} .dse-init__round-value')).filter((x) => x.isConnected).map((x) => x.textContent)`);
				t.expect(shown.every((s) => s === `Round ${round}`), `instances disagree: ${JSON.stringify(shown)} vs round ${round}`);
			}
			t.expect((await t.entries(B)).filter((e) => !e.connected).length === leaked, 'a leaked copy was adopted');
			// a leaked copy (if Obsidian left one) writing its stale model is refused, note unchanged
			if (leaked > 0) {
				const before = t.read(B);
				await t.ev(`(() => { const e = ${t.reg}.liveEntries().find((x) => x.host.sourcePath === '${B}' && !x.root.isConnected); e.view.advanceRound(); })()`);
				await t.sleep(1500);
				t.expect(t.read(B) === before, 'the leaked copy overwrote the note');
			}
			t.expect(t.integrity(B).ok, 'note integrity');
			const stats4 = await t.stats();
			t.expect(stats4.collisions === 0 && stats4.ambiguous === 0, `collisions=${stats4.collisions} ambiguous=${stats4.ambiguous}`);
			await t.ev(`${leafB}.detach()`);
			await t.open(B);
			await t.reset(B);
			return `4 alternating writes: writer-only adoption, 1 write each; leaked copies=${leaked}, never claimed; collisions=0 ambiguous=0`;
		},
	},
	{
		// Spec G-S5: external edit and undo-like revert -> fresh view, old released.
		id: 'G-S5',
		async run(t) {
			const rel = 'Lifecycle/counter.md';
			await t.open(rel);
			await t.reset(rel);
			await t.tag('[data-dse-element="counter"]', 'c1');
			await t.edit(rel, `c.replace('current_value: 10', 'current_value: 12')`);
			await t.sleep(1500);
			t.expect(!(await t.sameRoot('[data-dse-element="counter"]', 'c1')), 'external edit was adopted');
			t.expect((await t.entries(rel)).length === 1, 'old view not released');
			const before = t.read(rel);
			await t.tag('[data-dse-element="counter"]', 'c2');
			await t.clickIncrease(0);
			await t.sleep(1500);
			t.expect(await t.sameRoot('[data-dse-element="counter"]', 'c2'), 'own write was not adopted');
			await t.ev(`(async () => { await app.vault.modify(app.vault.getAbstractFileByPath('${rel}'), ${JSON.stringify(before)}); })()`);
			await t.sleep(1500);
			t.expect(!(await t.sameRoot('[data-dse-element="counter"]', 'c2')), 'revert was adopted');
			t.expect((await t.entries(rel)).length === 1, 'old view not released after revert');
			await t.reset(rel);
			return 'external edit and revert rebuilt fresh; 1 live view';
		},
	},
	{
		// G-S6c: Reading -> Source -> Reading, with a pending write. Task 8 addendum §3: run
		// the toggle to BOTH Live Preview (source:false) and raw Source (source:true), on the
		// SAME leaf — the realistic shape of "Reading -> Source -> Reading" (SC-343's own
		// `G-S6b` covers the leaf-close twin case).
		//
		// Measured (this task, real Obsidian 1.14.2): switching mode WITHOUT leaving the leaf
		// does not unload our render child at all — Obsidian keeps the Reading pane's DOM
		// mounted (hidden) so mode-switching stays instant, and Live Preview separately
		// renders the block again as its own widget for an unfocused line (same code-block
		// processor) — a second live-and-connected registry entry that legitimately coexists
		// with the Reading one; confirmed harmless (neither is a claim/adoption —
		// `stats.claims` never moves).
		//
		// SC-340 Task 8 review (Minor-1): a prior revision of this scenario blamed its
		// failures on "Obsidian's own leaf-level view cache" and worked around them with a
		// fresh split leaf per variant. The real cause: `clickIncrease` picked the FIRST
		// connected `[data-dse-element="counter"]` in the leaf's `containerEl`, which is the
		// Live Preview widget's HIDDEN copy when one exists (it renders first in DOM order)
		// — that copy is never rebuilt by `t.reset()` (Live Preview only re-renders widgets
		// in its own viewport window), so a click on it wrote a STALE model whose write
		// SC-343's guard correctly dropped. Not a leak, not a leaf-cache artifact — a test
		// helper picking the wrong (correctly hidden) instance. Minor-2 scopes
		// clickIncrease/tag/sameRoot/root to the VISIBLE `.markdown-reading-view`
		// specifically, which fixes this at the root and restores the realistic same-leaf
		// round trip below.
		id: 'G-S6c',
		async run(t) {
			const rel = 'Lifecycle/counter.md';
			await t.open(rel);
			for (const [label, sourceFlag] of [['Live Preview', false], ['raw Source', true]]) {
				await t.reset(rel);
				const m = await t.mark();
				const claimsBefore = (await t.stats()).claims;
				await t.clickIncrease(0);
				await t.sleep(30);
				await t.ev(`(async () => { await app.workspace.getMostRecentLeaf().setViewState({ type: 'markdown', state: { file: '${rel}', mode: 'source', source: ${sourceFlag} } }); })()`);
				await t.sleep(1500);
				t.expect(t.counterValues(rel)[0] === 11, `pending write lost on Reading->${label}`);
				const writes = await t.modsSince(m, rel);
				t.expect(writes === 1, `expected 1 write in ${label}, got ${writes}`);
				// The discriminating signal that nothing was WRONGLY adopted into the
				// editor's own render of the block: `stats.claims` never moves — a claim
				// would mean the hidden Reading-mode root, not a fresh view, got adopted.
				const claimsAfter = (await t.stats()).claims;
				t.expect(claimsAfter === claimsBefore, `a claim happened during the ${label} toggle (${claimsBefore} -> ${claimsAfter})`);
				await t.ev(`(async () => { await app.workspace.getMostRecentLeaf().setViewState({ type: 'markdown', state: { file: '${rel}', mode: 'preview' } }); })()`);
				await t.sleep(1500);
				t.expect(t.counterValues(rel)[0] === 11, `value regressed after returning to Reading (${label})`);
				// Task 8 addendum §3's original intent, restored (Minor-1): after returning
				// to Reading, exactly ONE connected entry whose root sits in the VISIBLE
				// reading view — a same-leaf Live Preview widget entry (if any) may coexist
				// but must never be counted as a second Reading-mode instance.
				const readingEntries = await t.ev(
					`${t.reg}.liveEntries().filter((e) => e.host.sourcePath === '${rel}' && e.root.isConnected && e.root.closest('.markdown-reading-view')).length`,
				);
				t.expect(readingEntries === 1, `${label}: expected 1 connected reading-view entry, got ${readingEntries}`);
			}
			await t.reset(rel);
			// A Live Preview excursion's own widget entry stays alive (hidden) once back in
			// Reading — harmless (asserted above), but it must not leak into the NEXT
			// scenario's `entries(rel)` count: navigate away to force it (and the Reading
			// entry) to unload before returning.
			await t.open('Lifecycle/other.md');
			await t.sleep(1000);
			t.expect((await t.entries(rel)).length === 0, 'registry still holds a view for counter.md after navigating away');
			await t.open(rel);
			return 'write landed once per toggle, survived the round-trip; no adoption into the editor; 1 reading-view entry after each round-trip';
		},
	},
	{
		// G-S6d: previewMode.rerender(true) -> fresh views, old ones released.
		id: 'G-S6d',
		async run(t) {
			const rel = 'Lifecycle/counter.md';
			await t.open(rel);
			await t.tag('[data-dse-element="counter"]', 'rr');
			await t.ev(`app.workspace.getMostRecentLeaf().view.previewMode.rerender(true)`);
			await t.sleep(1500);
			t.expect(!(await t.sameRoot('[data-dse-element="counter"]', 'rr')), 'rerender adopted');
			t.expect((await t.entries(rel)).length === 1, 'old view not released');
			return 'fresh view, 1 live';
		},
	},
	{
		// G-S6e: plugin disable with a pending write, then enable.
		id: 'G-S6e',
		async run(t) {
			const rel = 'Lifecycle/counter.md';
			await t.open(rel);
			await t.reset(rel);
			await t.clickIncrease(0);
			await t.sleep(30);
			await t.ev(`(async () => { await app.plugins.disablePlugin('draw-steel-elements'); })()`);
			await t.sleep(1500);
			t.expect(t.counterValues(rel)[0] === 11, 'pending write lost on plugin disable');
			await t.ev(`(async () => { await app.plugins.enablePlugin('draw-steel-elements'); })()`);
			await t.sleep(2500);
			await t.ev(PAGE_HELPERS);
			const live = (await t.entries()).filter((e) => e.connected).length;
			const rendered = await t.rendered();
			t.expect(live === rendered, `after re-enable: live views ${live} != rendered ${rendered}`);
			await t.reset(rel);
			return `write landed; re-enable live=${live}=rendered`;
		},
	},
	{
		// G-S6f: pending write in an embed, then the embedding leaf is detached.
		id: 'G-S6f',
		async run(t) {
			const B = 'Lifecycle/B.md';
			await t.reset(B);
			await t.ev(`(async () => { const leaf = app.workspace.getLeaf('split', 'vertical'); window.__lcA = leaf; await leaf.setViewState({ type: 'markdown', state: { file: 'Lifecycle/A.md', mode: 'preview' }, active: true }); })()`);
			await t.sleep(1800);
			await t.ev(`${t.root(TRACKER, 'window.__lcA')}.querySelector('button.dse-init__portrait-toggle').click()`);
			await t.sleep(30);
			await t.ev('window.__lcA.detach()');
			await t.sleep(1500);
			t.expect(/has_taken_turn: true/.test(t.read(B)), 'embed write lost on leaf detach');
			t.expect(t.integrity(B).ok, 'note integrity');
			await t.reset(B);
			return 'write landed in B';
		},
	},
	{
		// G-S6g (rewritten by the SC-340 Task 8 addendum §2): hover popovers ARE writable in
		// Obsidian 1.14.2 (measured on base and head alike) — a click in the popover writes
		// the right note/block, and no connected registry entry survives its removal.
		id: 'G-S6g',
		async run(t) {
			const rel = 'Lifecycle/counter.md';
			await t.reset(rel);
			await t.open('Lifecycle/hoverhost.md');
			const m = await t.mark();
			await t.ev(`(() => { const a = app.workspace.getMostRecentLeaf().view.containerEl.querySelector('a.internal-link'); app.workspace.trigger('hover-link', { event: new MouseEvent('mouseover', { clientX: 400, clientY: 300 }), source: 'preview', hoverParent: app.workspace.getMostRecentLeaf().view, targetEl: a, linktext: 'counter', sourcePath: 'Lifecycle/hoverhost.md' }); })()`);
			await t.waitFor(`!!document.querySelector('.hover-popover [data-dse-element="counter"]')`, 'hover popover counter', 8000);
			// SC-340 Task 8 review (I-2): tag the popover's OWN root (not the leaf's — the
			// popover isn't inside containerEl) so it can be identified by reference after the
			// popover closes, since it won't match `.hover-popover …` anymore by then.
			await t.ev(`(() => { const r = document.querySelector('.hover-popover [data-dse-element="counter"]'); r.__lcTag = true; window.__lcHoverRoot = r; })()`);
			const ro = await t.ev(`document.querySelector('.hover-popover [data-dse-element="counter"]').getAttribute('data-dse-readonly')`);
			t.expect(ro !== 'true', `hover counter is read-only (data-dse-readonly=${ro})`);
			await t.ev(`document.querySelector('.hover-popover [data-dse-element="counter"] button[aria-label^="Increase"]').click()`);
			await t.sleep(1500);
			t.expect(t.counterValues(rel)[0] === 11, `hover click did not write the right block: current_value=${t.counterValues(rel)[0]}`);
			// SC-340 Task 8 review (I-2): the addendum's "the rest of the note byte-identical"
			// checked precisely — everything OUTSIDE the fence (the write re-serializes the
			// fenced YAML itself: field order and quoting — by design, not a miss; since SC-482 it no
			// longer ADDS defaulted fields like value_height/name_height that the block never
			// declared) must be byte-for-byte the fixture's.
			t.expect(
				JSON.stringify(scanOutside(t.read(rel)).outside) === JSON.stringify(scanOutside(FIXTURES[rel]).outside),
				'text outside the fence changed',
			);
			t.expect(t.integrity(rel).ok, 'note integrity');
			t.expect((await t.noticesSince(m)).length === 0, 'unexpected Notice');
			t.expect((await t.errorsSince(m)).length === 0, `errors: ${JSON.stringify(await t.errorsSince(m))}`);
			// SC-340 Task 8 review (New-2): the release check below only proves something once
			// there IS something tagged and live to release — if the popover's own write had
			// instead produced a FRESH view (a miss, not an adoption), the tagged root would
			// already be the released OLD one and a new, untagged view could leak unseen past
			// the isConnected/liveEntries checks after hide(). Assert the tagged root is still
			// the live, connected registered entry BEFORE closing it.
			t.expect(
				await t.ev(`${t.reg}.liveEntries().some((e) => e.root.__lcTag === true && e.root.isConnected)`),
				'popover write was not adopted (tagged root not live before close)',
			);
			// SC-340 Task 8 review (I-2): close through Obsidian's own popover API, not by
			// deleting the DOM out from under a still-registered, still-"connected" view — a
			// removed-but-never-unloaded view can't fail the assertions below either way.
			await t.ev(`(() => { const hp = app.workspace.getMostRecentLeaf().view.hoverPopover; if (hp?.hide) hp.hide(); else hp?.unload(); })()`);
			await t.sleep(500);
			const popoverDisconnected = await t.ev(`!window.__lcHoverRoot.isConnected`);
			t.expect(popoverDisconnected, 'popover root still connected after hoverPopover close');
			const stillRegistered = await t.ev(`${t.reg}.liveEntries().some((e) => e.root.__lcTag === true)`);
			t.expect(!stillRegistered, 'popover view still registered after hoverPopover close');
			await t.reset(rel);
			return 'hover popover counter is writable; click wrote the right block; text outside the fence unchanged; view released on close';
		},
	},
	{
		// G-S6h: a nested ds-counter (party hero_ref) survives the party's adoption, read-only.
		id: 'G-S6h',
		async run(t) {
			const rel = 'Lifecycle/party.md';
			await t.open(rel);
			await t.reset(rel);
			const nested = '[data-dse-element="party"] [data-dse-element="counter"]';
			t.expect(await t.ev(`!!${t.root(nested)}`), 'nested counter did not render');
			await t.tag('[data-dse-element="party"]', 'party');
			await t.tag(nested, 'nested');
			await t.ev(`${t.root('[data-dse-element="party"]')}.querySelector('button[aria-label="Increase Hero tokens"]').click()`);
			await t.sleep(1500);
			t.expect(/hero_tokens: 3/.test(t.read(rel)), 'party write did not land');
			t.expect(await t.sameRoot('[data-dse-element="party"]', 'party'), 'party not adopted');
			t.expect(await t.sameRoot(nested, 'nested'), 'nested counter was torn down by the adoption');
			t.expect((await t.ev(`${t.root(nested)}.getAttribute('data-dse-readonly')`)) === 'true', 'nested counter writable');
			await t.reset(rel);
			return 'nested card kept and read-only';
		},
	},
	{
		// G-S6i: fast navigation across several fixture notes (Task 8 addendum §3), then
		// other.md alone -> no connected live view remains; report the registry accounting.
		id: 'G-S6i',
		async run(t) {
			for (const rel of ['Lifecycle/tracker.md', 'Lifecycle/party.md', 'Lifecycle/counter.md', 'Lifecycle/twins.md']) {
				await t.ev(`(async () => { await app.workspace.getMostRecentLeaf().setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'preview' }, active: true }); })()`);
				await t.sleep(150);
			}
			await t.open('Lifecycle/other.md');
			await t.sleep(1000);
			const connected = (await t.entries()).filter((e) => e.connected).length;
			const rendered = await t.rendered();
			t.expect(connected === rendered, `live connected views ${connected} != rendered ${rendered}`);
			// SC-340 Task 8 review (I-1): count DSE's OWN modal classes, not every
			// `.modal-container` — an unrelated host-chrome dialog (Obsidian's first-run trust
			// dialog is auto-dismissed on sight for the whole run — see
			// AUTO_DISMISS_TRUST_DIALOG) must never be dismissed HERE by this check, since a
			// blind dismissal at this specific point could silently launder a real orphaned
			// DSE modal past it.
			t.expect((await t.ev('document.querySelectorAll(".modal-container .dse-modal, .dse-condal-modal").length')) === 0, 'orphaned DSE modal');
			const all = await t.entries();
			const disconnected = all.filter((e) => !e.connected);
			// Lifecycle/B.md is an embed of an already-leaked-copy-prone note (out of scope:
			// "fixing Obsidian's leaked embed copies" per the constraints) — any OTHER
			// disconnected, unreleased entry is worth flagging for the report, not failing on.
			const nonEmbedLeaks = disconnected.filter((e) => e.path !== 'Lifecycle/B.md');
			if (nonEmbedLeaks.length) console.log(`OBSIDIAN-LIFECYCLE G-S6i note: unreleased non-embed disconnected entries: ${JSON.stringify(nonEmbedLeaks)}`);
			return `live=${connected}=rendered; registry=${all.length} (disconnected=${disconnected.length}, non-embed=${nonEmbedLeaks.length}); 0 modals`;
		},
	},
	{
		// Spec G-S8 (SC-198 scroll pin), made discriminating by SC-459: a tall scrolled tracker
		// keeps scrollTop across its own write, in two phases.
		// Phase 1, view adoption ON (the default): SC-340 adopts the writer's view, the tracker
		// DOM is kept and the sizer never collapses, so scrollTop holds with or without the pin
		// (SC-459 r1, Obsidian 1.14.4: pin disabled -> held 8/8). Kept as the default-path check.
		// Phase 2, view adoption OFF (the SC-340 §6.6 kill switch, flipped at runtime: claim()
		// reads `enabled` on every call): the write's rebuild draws the tracker FRESH, which is
		// the path SC-198's clamp lives on. Measured (SC-459 r1, 1.14.4): unpinned, scrollTop
		// 2779 -> 2001 with the sizer's inline min-height 5501px -> 2446px; pinned, held. The
		// phase asserts the rebuild really happened (a tracker is rendered and its root was
		// replaced, sizer inline min-height fell below the scroll position — otherwise the
		// scenario proves nothing), that `data-dse-scroll-pin` was on the scroller at that
		// moment, that scrollTop never moved, and (sampling runs until the pin is released plus 10
		// frames, cap 5 s) that the sizer's inline min-height was back at or above the scroll
		// position when the pin came off, so the release cannot clamp unseen. Phase 1 also
		// asserts the tracker was ADOPTED, so a change that stops adoption is visible.
		id: 'G-S8',
		async run(t) {
			const rel = 'Lifecycle/tall.md';
			const scroller = `app.workspace.getMostRecentLeaf().view.containerEl.querySelector('.markdown-preview-view')`;
			const writeOnce = async (judge) => {
				await t.open(rel);
				await t.reset(rel);
				await t.ev(`(() => { const s = ${scroller}; const r = ${t.root(TRACKER)}; s.scrollTop = r.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop + 1500; })()`);
				await t.sleep(900);
				await t.tag(TRACKER, 'gs8');
				// A MutationObserver sees every inline min-height Obsidian writes on the sizer; a
				// rAF sample alone catches the collapse in ~1 frame. The inline value is read even
				// while pinned (the pin outranks it via !important, it does not stop the write).
				// Sampling runs until the pin is released plus 10 frames. The cap counts from the pin's FIRST
				// sighting (the pin's backstop, PIN_TTL_MS 2500 ms + 30 painted frames, about 3 s unloaded, + 2000 ms slack; hard cap 12 s; SC-472: a redrawn
				// pin is released by its redraw sooner), not from the click: under CPU load
				// the rebuild and so the release come late, and a click-relative cap flaked at 6x throttle
				// (SC-459 r5). A pin that never appears gives up at 5 s.
				// `mhAtRelease >= st0` is deliberately weaker than the real no-clamp bound (about st0 +
				// clientHeight): it is enough because a clamp at the release lands in the 10 post-release
				// frames, which feed stMin, so the scrollTop assertions fail on it anyway.
				const m = await t.ev(`new Promise((resolve) => { const s = ${scroller}; const st0 = s.scrollTop; const sr = s.getBoundingClientRect(); const b = Array.from(${t.root(TRACKER)}.querySelectorAll('button.dse-init__portrait-toggle')).find((x) => { const r = x.getBoundingClientRect(); return r.top > sr.top + 100 && r.bottom < sr.bottom - 100; }); const samples = []; let stMin = st0; let mhMin = Infinity; let pinAtCollapse = null; let pinFrames = 0; let pinSeen = false; let pinOnAt = 0; let released = false; let goneFrames = 0; let mhAtRelease = null; const sizerMh = () => { const z = s.querySelector('.markdown-preview-sizer'); return z ? parseFloat(z.style.minHeight) : NaN; }; const onScroll = () => { stMin = Math.min(stMin, s.scrollTop); }; s.addEventListener('scroll', onScroll); const mo = new MutationObserver(() => { const z = s.querySelector('.markdown-preview-sizer'); const mh = z ? parseFloat(z.style.minHeight) : NaN; if (!Number.isNaN(mh) && mh < mhMin) { mhMin = mh; if (mh < st0 && pinAtCollapse === null) pinAtCollapse = s.hasAttribute('data-dse-scroll-pin'); } }); mo.observe(s, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true }); const t0 = performance.now(); const tick = () => { samples.push(s.scrollTop); if (s.hasAttribute('data-dse-scroll-pin')) { pinFrames++; if (!pinSeen) pinOnAt = performance.now() - t0; pinSeen = true; released = false; goneFrames = 0; } else if (pinSeen) { if (!released) { released = true; mhAtRelease = sizerMh(); } goneFrames++; } if (goneFrames < 10 && performance.now() - t0 < (pinSeen ? Math.min(pinOnAt + 4500, 12000) : 5000)) requestAnimationFrame(tick); else { mo.disconnect(); s.removeEventListener('scroll', onScroll); resolve({ st0, frames: samples.length, stMin: Math.min(stMin, ...samples), stMax: Math.max(...samples), mhMin, pinAtCollapse, pinFrames, released, mhAtRelease, ms: Math.round(performance.now() - t0) }); } }; requestAnimationFrame(tick); b.click(); })`);
				// INFO-4: "not the same root" alone is also true when no tracker renders at all.
				m.present = await t.ev(`!!(${t.root(TRACKER)})`);
				m.rebuilt = m.present && !(await t.sameRoot(TRACKER, 'gs8'));
				t.expect(/has_taken_turn: true/.test(t.read(rel)), 'write did not land');
				const rethrow = judgeNow(judge, m); // #324: judged before the reset takes the tracker's state away
				await t.reset(rel);
				rethrow();
				return m;
			};
			const on = await writeOnce((on) => {
				t.expect(on.present, 'adoption on: no tracker is rendered after the write');
				t.expect(!on.rebuilt, 'adoption on: the tracker was rebuilt, not adopted (SC-340 adoption missed) — this phase no longer checks the default path');
				t.expect(on.stMin === on.st0 && on.stMax === on.st0, `adoption on: scrollTop moved: start ${on.st0} min ${on.stMin} max ${on.stMax}`);
				t.expect(!on.released || on.mhAtRelease >= on.st0, `adoption on: the sizer's inline min-height was ${on.mhAtRelease}px when the pin was released, below scrollTop ${on.st0}`);
			});
			const prevEnabled = await t.ev(`${t.reg}.enabled`);
			let off;
			try {
				await t.ev(`${t.reg}.enabled = false`);
				off = await writeOnce((off) => {
					t.expect(off.present, 'adoption off: no tracker is rendered after the write');
					t.expect(off.rebuilt, 'adoption off: the write did not rebuild the tracker — the phase cannot reach the SC-198 clamp');
					t.expect(off.mhMin < off.st0, `adoption off: the rebuild never collapsed the sizer below the scroll position (inline min-height min ${off.mhMin}px, scrollTop ${off.st0}) — nothing to pin against; re-measure SC-198 (SC-459)`);
					t.expect(off.pinAtCollapse === true, `adoption off: data-dse-scroll-pin was not on the scroller when the sizer collapsed to ${off.mhMin}px (pin frames ${off.pinFrames}, scrollTop min ${off.stMin} of start ${off.st0})`);
					t.expect(off.stMin === off.st0 && off.stMax === off.st0, `adoption off: scrollTop moved: start ${off.st0} min ${off.stMin} max ${off.stMax} (sizer inline min-height fell to ${off.mhMin}px, pin present ${off.pinAtCollapse})`);
					t.expect(off.released, `adoption off: the pin was never seen released within ${off.ms}ms (pin frames ${off.pinFrames}) — the release cannot be checked`);
					t.expect(off.mhAtRelease >= off.st0, `adoption off: the sizer's inline min-height was ${off.mhAtRelease}px when the pin was released, below scrollTop ${off.st0} — the release would clamp`);
				});
			} finally {
				await t.ev(`${t.reg}.enabled = ${JSON.stringify(prevEnabled)}`);
			}
			return `adoption on: scrollTop held at ${on.st0} over ${on.frames} frames; adoption off: tracker rebuilt, sizer min-height fell to ${off.mhMin}px under the pin and was ${off.mhAtRelease}px at its release, scrollTop held at ${off.st0} over ${off.frames} frames (${off.ms}ms)`;
		},
	},
	{
		// SC-377: the click shield used to preventDefault() every capture-phase mousedown in a
		// block, so the browser never focused an in-card <input> on a click (jsdom has no
		// focus-on-mousedown default, and the scenarios above all call .focus()). Real mouse
		// clicks, Reading view AND Live Preview, on initiative's Amount and Label fields.
		id: 'G-S9a',
		async run(t) {
			return clickShieldScenario(t, {
				rel: 'Lifecycle/ogres.md',
				root: '[data-dse-element="initiative"]',
				inputs: [
					{ sel: 'input.dse-init__malice-quickadd-amount', typed: '7', expectValue: '7' },
					{ sel: 'input.dse-init__malice-quickadd-label', typed: 'Feytouched', expectValue: 'Feytouched' },
				],
			});
		},
	},
	{
		id: 'G-S9b',
		async run(t) {
			return clickShieldScenario(t, {
				rel: 'Lifecycle/counter.md',
				root: '[data-dse-element="counter"]',
				// The editable stepper input shows the current value ("10") and the click places the
				// caret where it landed, so the digit lands somewhere inside it: assert one more
				// character that includes the typed one, not a position.
				inputs: [{ sel: 'input.dse-stepper__input', typed: '5', expectValue: (v) => v.length === 3 && v.includes('5') }],
			});
		},
	},
	{
		// SC-377 (owner ruling O6): the encounter title edits inline. A REAL click on the title
		// text swaps in the input (the shield stops mousedown from reaching Obsidian), typed text
		// lands, Enter commits and the write puts `name:` FIRST in the note without touching the
		// rest of the block; clearing the field removes it again. Reading view AND Live Preview
		// (R1F INFO-3); in Live Preview the editor cursor must stay on line 0 throughout.
		id: 'G-S9d',
		async run(t) {
			const rel = 'Lifecycle/ogres.md';
			for (const mode of LC_MODES) {
				const label = mode[0];
				const { rootEl } = await enterMode(t, rel, mode, '[data-dse-element="initiative"]');
				await t.ev(`(${rootEl}).__lcTag = 's9d'`);
				const text = `(${rootEl}).querySelector('.dse-init__title-text')`;
				const input = `(${rootEl}).querySelector('textarea.dse-init__title-input')`;
				await t.realClick(text);
				await t.sleep(250);
				t.expect(await t.ev(`document.activeElement === (${input})`), `${label}: a real click on the title did not open a focused input`);
				await t.cdp.call('Input.insertText', { text: 'Ford of Bruinen' });
				await t.sleep(150);
				// R2F: a real click ON the open editor (now a <textarea>) is the browser's to handle - the shield
				// must leave it focused and open, and the draft intact.
				await t.realClick(input);
				await t.sleep(200);
				t.expect(await t.ev(`document.activeElement === (${input}) && (${input}).value === 'Ford of Bruinen'`), `${label}: a real click on the open title editor closed it, blurred it or lost the draft`);
				await t.key('Enter', 'Enter', 13);
				await t.sleep(1500);
				t.expect(await t.ev(`!(${input})`), `${label}: Enter did not leave edit mode`);
				t.expect(/^```ds-initiative\nname: Ford of Bruinen\nheroes:/m.test(t.read(rel)), `${label}: name was not written first: ${t.read(rel).slice(0, 160)}`);
				t.expect(t.integrity(rel).ok, `${label}: note integrity`);
				if (mode[1].mode === 'preview') t.expect(await t.ev(`(${rootEl}).__lcTag === 's9d'`), `${label}: the tracker was rebuilt by the rename`);
				// Clear it again: click, select-all, delete, Enter.
				await t.realClick(text);
				await t.sleep(250);
				t.expect(await t.ev(`document.activeElement === (${input})`), `${label}: the second click did not open the input`);
				// Select-all + delete through the editing command (a bare CDP Backspace keyDown does not
				// edit a text field without a `commands` hint), then commit with a real Enter.
				await t.ev(`(() => { const i = ${input}; i.select(); return document.execCommand('delete'); })()`);
				await t.key('Enter', 'Enter', 13);
				await t.sleep(1500);
				t.expect(/^```ds-initiative\nheroes:/m.test(t.read(rel)), `${label}: clearing the title did not remove the top-level name: ${t.read(rel).slice(0, 160)}`);
				if (mode[1].mode === 'source') t.expect((await t.ev(`(${LC_LEAF}).view.editor.getCursor().line`)) === 0, `${label}: editing the title moved the editor cursor`);
			}
			await t.reset(rel);
			return 'real click opened a focused input, text landed, Enter wrote name: first; clearing removed it; Reading view + Live Preview, cursor stayed on line 0';
		},
	},
	{
		// SC-377 R1F LOW-1: "click away saves". The shield prevents a press on non-editable card
		// content, which also stopped focus leaving an in-card input, so its blur-commit never ran.
		// A REAL click on plain card text must now blur the focused in-card input, in both modes:
		// the title commits and persists, a half-typed ds-counter value commits, Amount keeps its
		// draft but loses focus, ds-party's award input loses focus.
		id: 'G-S9e',
		async run(t) {
			const clickAway = async (rootEl) => {
				await t.realClick(plainTextExpr(rootEl));
				await t.sleep(250);
			};
			for (const mode of LC_MODES) {
				const label = mode[0];
				const isLP = mode[1].mode === 'source';
				// the title commits and persists on a click elsewhere in the same card
				let { rootEl } = await enterMode(t, 'Lifecycle/ogres.md', mode, '[data-dse-element="initiative"]');
				await t.realClick(`(${rootEl}).querySelector('.dse-init__title-text')`);
				await t.sleep(250);
				await t.cdp.call('Input.insertText', { text: 'Away Title' });
				await clickAway(rootEl);
				await t.sleep(1500);
				t.expect(await t.ev(`!(${rootEl}).querySelector('textarea.dse-init__title-input')`), `${label}: clicking elsewhere in the card left the title input open`);
				t.expect(/^```ds-initiative\nname: Away Title\nheroes:/m.test(t.read('Lifecycle/ogres.md')), `${label}: the title was not saved on click-away: ${t.read('Lifecycle/ogres.md').slice(0, 120)}`);
				// Amount: focus is released, the draft stays
				await t.realClick(`(${rootEl}).querySelector('input.dse-init__malice-quickadd-amount')`);
				await t.sleep(200);
				await t.cdp.call('Input.insertText', { text: '6' });
				await clickAway(rootEl);
				const amt = await t.ev(`(() => { const i = (${rootEl}).querySelector('input.dse-init__malice-quickadd-amount'); return { focused: document.activeElement === i, value: i.value }; })()`);
				t.expect(!amt.focused && amt.value === '6', `${label}: Amount after click-away ${JSON.stringify(amt)}`);
				// ds-counter: a half-typed value commits on click-away
				({ rootEl } = await enterMode(t, 'Lifecycle/counter.md', mode, '[data-dse-element="counter"]'));
				await t.realClick(`(${rootEl}).querySelector('input.dse-stepper__input')`);
				await t.sleep(200);
				await t.ev(`(${rootEl}).querySelector('input.dse-stepper__input').select()`);
				await t.cdp.call('Input.insertText', { text: '7' });
				t.expect(t.counterValues('Lifecycle/counter.md')[0] === 10, `${label}: the counter committed before the click-away`);
				await clickAway(rootEl);
				await t.sleep(1500);
				t.expect(t.counterValues('Lifecycle/counter.md')[0] === 7, `${label}: the half-typed counter value was not committed on click-away (current_value=${t.counterValues('Lifecycle/counter.md')[0]})`);
				// ds-party award input: focus is released
				({ rootEl } = await enterMode(t, 'Lifecycle/party.md', mode, '[data-dse-element="party"]'));
				await t.realClick(`(${rootEl}).querySelector('input.dse-party__award-input')`);
				await t.sleep(200);
				t.expect(await t.ev(`document.activeElement === (${rootEl}).querySelector('input.dse-party__award-input')`), `${label}: the award input did not focus`);
				await clickAway(rootEl);
				t.expect(await t.ev(`document.activeElement !== (${rootEl}).querySelector('input.dse-party__award-input')`), `${label}: the award input kept focus after a click elsewhere in the card`);
				if (isLP) t.expect((await t.ev(`(${LC_LEAF}).view.editor.getCursor().line`)) === 0, `${label}: the click-away moved the editor cursor`);
			}
			for (const rel of ['Lifecycle/ogres.md', 'Lifecycle/counter.md', 'Lifecycle/party.md']) await t.reset(rel);
			return 'click on plain card text blurred the focused in-card input in Reading view + Live Preview: title and half-typed counter value saved, Amount/award lost focus';
		},
	},
	{
		// SC-377 R1F2 (NEW-LOW-B): "click away saves" across ELEMENT boundaries. Each DSE root has its own
		// shield; a press on root B used to look only at focus inside root B, so a title being edited in
		// tracker A stayed open and unsaved when the user clicked another element's card, or the same
		// tracker in a second pane. Real clicks, Reading view + Live Preview for the cross-element case,
		// Reading view for the second pane.
		id: 'G-S9f',
		async run(t) {
			const rel = 'Lifecycle/multi.md';
			for (const mode of LC_MODES) {
				const label = mode[0];
				const { scope, rootEl } = await enterMode(t, rel, mode, '[data-dse-element="initiative"]');
				const counterRoot = `Array.from(${scope}.querySelectorAll('[data-dse-element="counter"]')).find((x) => x.isConnected)`;
				await t.waitFor(`!!(${counterRoot})`, `${label}: counter rendered`);
				await t.realClick(`(${rootEl}).querySelector('.dse-init__title-text')`);
				await t.sleep(250);
				await t.cdp.call('Input.insertText', { text: 'Across Elements' });
				await t.realClick(plainTextExpr(counterRoot)); // a DIFFERENT element's card
				await t.sleep(1500);
				t.expect(await t.ev(`!(${rootEl}).querySelector('textarea.dse-init__title-input')`), `${label}: a click on another element's card left the title input open`);
				t.expect(/^```ds-initiative\nname: Across Elements\nheroes:/m.test(t.read(rel)), `${label}: the title was not saved on a click in another element: ${t.read(rel).slice(0, 120)}`);
				if (mode[1].mode === 'source') t.expect((await t.ev(`(${LC_LEAF}).view.editor.getCursor().line`)) === 0, `${label}: the click moved the editor cursor`);
			}
			// the same tracker in a second pane (Reading view)
			await t.open(rel);
			await t.reset(rel);
			await t.ev(`(window.__lcP1 = ${LC_LEAF}, true)`);
			await t.ev(`(async () => { const leaf = app.workspace.getLeaf('split', 'vertical'); window.__lcP2 = leaf; await leaf.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'preview' }, active: true }); })()`);
			await t.sleep(1500);
			const inPane = (leaf, sel) => `Array.from((${leaf}).view.containerEl.querySelectorAll('.markdown-reading-view ${sel}')).find((x) => x.isConnected)`;
			const p1 = inPane('window.__lcP1', '[data-dse-element="initiative"]');
			const p2 = inPane('window.__lcP2', '[data-dse-element="initiative"]');
			await t.waitFor(`!!(${p1}) && !!(${p2})`, 'both panes render the tracker');
			await t.realClick(`(${p1}).querySelector('.dse-init__title-text')`);
			await t.sleep(250);
			await t.cdp.call('Input.insertText', { text: 'Two Panes' });
			await t.realClick(plainTextExpr(p2)); // the same tracker, other pane
			await t.sleep(1500);
			t.expect(/^```ds-initiative\nname: Two Panes\nheroes:/m.test(t.read(rel)), `a click on the same tracker in another pane did not save the title: ${t.read(rel).slice(0, 120)}`);
			await t.ev(`(window.__lcP2.detach(), true)`);
			await t.sleep(500);
			await t.reset(rel);
			return 'a title being edited saved on a real click on another element\'s card (Reading view + Live Preview) and on the same tracker in a second pane';
		},
	},
	{
		id: 'G-S9c',
		async run(t) {
			return clickShieldScenario(t, {
				rel: 'Lifecycle/party.md',
				root: '[data-dse-element="party"]',
				inputs: [{ sel: 'input.dse-party__award-input', typed: '4', expectValue: (v) => v.length === 2 && v.includes('4') }],
			});
		},
	},
	{
		// SC-453: a CRLF note. The sidebar host used to miss its block (the anchor scan never matched a
		// fence line ending in \r), so no sidebar write landed; and a write that did land (reading mode)
		// left the note mixed-ending. Real bytes on disk: the note is written as CRLF, a Reading-view
		// click and then a sidebar-pinned click each write, and after each the file must be ALL-CRLF
		// (no bare LF, no bare CR), the edit landed, and the text above/below the block byte-identical.
		id: 'G-S10',
		async run(t) {
			const rel = 'Lifecycle/crlf.md';
			const PREFIX = '# crlf\r\n\r\nABOVE\r\n\r\n```ds-counter\r\n';
			const SUFFIX = '\r\n```\r\n\r\nBELOW\r\n';
			const allCrlf = (s) => !/\r(?!\n)|(?<!\r)\n/.test(s);
			const waitDisk = async (pred, what) => {
				const t0 = Date.now();
				while (!pred(t.read(rel))) {
					if (Date.now() - t0 > 15000) throw t.fail(`timed out waiting for ${what}; disk is ${JSON.stringify(t.read(rel))}`);
					await sleep(100);
				}
			};
			const check = (label, text, value) => {
				t.expect(allCrlf(text), `${label}: the note is not all-CRLF: ${JSON.stringify(text)}`);
				t.expect(text.startsWith(PREFIX) && text.endsWith(SUFFIX), `${label}: text outside the block changed: ${JSON.stringify(text)}`);
				t.expect(text.includes(`current_value: ${value}`), `${label}: the edit did not land (want current_value: ${value}): ${JSON.stringify(text)}`);
			};
			t.expect(t.read(rel) === FIXTURES[rel] && allCrlf(t.read(rel)), 'the fixture is not on disk as all-CRLF');

			// 1. Reading view: a click on Increase writes through ReadingModeBlockHost.
			await t.open(rel);
			await t.reset(rel);
			await t.waitFor(`!!(${t.root('[data-dse-element="counter"]')})`, 'the counter rendered in Reading view');
			await t.clickIncrease(0);
			await waitDisk((s) => s.includes('current_value: 11'), 'the Reading view write');
			check('Reading view', t.read(rel), 11);

			// 2. Sidebar: pin the block (stamps a _dse_anchor), then click Increase INSIDE the sidebar panel.
			await t.reset(rel);
			await t.ev(`(async () => { await (${LC_LEAF}).setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'source', source: false }, active: true }); })()`);
			await t.sleep(1500);
			await t.ev(`(${LC_LEAF}).view.editor.setCursor({ line: 5, ch: 0 })`);
			// SC-383: generateAnchorId can mint hex ids YAML reads as numbers (927e10, 012345), which loses the
			// anchor on the first write (~3% of runs). Pin Math.random to one that cannot ('abcdef') while pinning
			// (harmless once SC-360 fixes the generator; the assertions below do not depend on this value).
			await t.ev(`(() => { window.__lcRandom = Math.random; Math.random = () => 0xabcdef / 0x1000000; return true; })()`);
			try {
				t.expect(await t.ev(`app.commands.executeCommandById('draw-steel-elements:send-block-to-sidebar')`), 'the send-block-to-sidebar command did not run');
				await waitDisk((s) => s.includes('_dse_anchor:'), 'the anchor stamp');
				await t.sidebarPanel(rel);
			} finally {
				await t.ev(`(() => { if (window.__lcRandom) Math.random = window.__lcRandom; delete window.__lcRandom; return true; })()`);
			}
			// Whatever id generateAnchorId minted (it does not matter which: SC-383 / SC-360 own that), the id on
			// disk must be the one the panel holds, and YAML must read it as a STRING.
			const stamped = /_dse_anchor: ([^\r\n]+)\r\n/.exec(t.read(rel))?.[1];
			t.expect(!!stamped, `no _dse_anchor line stamped: ${JSON.stringify(t.read(rel))}`);
			const held = await t.ev(`app.workspace.getLeavesOfType('dse-sidebar')[0].view.getState().panels.map((p) => p.anchorId)`);
			t.expect(held.length === 1 && held[0] === stamped, `the panel holds ${JSON.stringify(held)} but disk has anchor ${JSON.stringify(stamped)}`);
			// `yaml` (eemeli v2) is what Obsidian's parseYaml is (test/mocks/obsidian-core.ts); the page cannot require('obsidian').
			const { parse: parseYaml } = await import('yaml');
			t.expect(typeof parseYaml(`k: ${stamped}`).k === 'string', `YAML reads the stamped id ${JSON.stringify(stamped)} as a non-string`);
			t.expect(allCrlf(t.read(rel)), `pinning stamped an LF line into the CRLF note: ${JSON.stringify(t.read(rel))}`);
			const panelCounter = `Array.from(app.workspace.getLeavesOfType('dse-sidebar')[0].view.containerEl.querySelectorAll('[data-dse-element="counter"]')).find((x) => x.isConnected)`;
			await t.waitFor(`!!(${panelCounter})`, 'the counter mounted in the sidebar panel');
			await t.ev(`(${panelCounter}).querySelector('button[aria-label^="Increase"]').click()`);
			await waitDisk((s) => s.includes('current_value: 11'), 'the sidebar write');
			const sidebarText = t.read(rel);
			t.expect(/_dse_anchor: [A-Za-z0-9_-]+\r\n```/.test(sidebarText), `the anchor did not survive the sidebar write: ${JSON.stringify(sidebarText)}`);
			t.expect(allCrlf(sidebarText) && sidebarText.startsWith(PREFIX) && sidebarText.endsWith('\r\n```\r\n\r\nBELOW\r\n'), `Sidebar: not all-CRLF or text outside the block changed: ${JSON.stringify(sidebarText)}`);
			t.expect(await t.ev(`!document.querySelector('[data-dse-sidebar-unavailable]')`), 'the sidebar panel degraded to the not-found card');

			// 3. Editor inserts (authoring scaffolds, compendium inserts) go through CodeMirror, whose document
			// is LF-normalised: Obsidian itself saves the WHOLE file back as LF after ANY editor edit (measured
			// on 1.14.4 with a one-character edit too). Nothing DSE-side applies, but the note must never end up
			// MIXED, so that stays pinned here: all-LF or all-CRLF, with the inserted text present.
			await t.ev(`(async () => { for (const l of app.workspace.getLeavesOfType('dse-sidebar')) l.detach(); })()`);
			await t.reset(rel);
			await t.ev(`(async () => { await (${LC_LEAF}).setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'source', source: false }, active: true }); })()`);
			await t.sleep(1500);
			await t.ev(`(${LC_LEAF}).view.editor.replaceRange('INSERT1\\nINSERT2\\n', { line: 2, ch: 0 })`);
			await waitDisk((s) => s.includes('INSERT2'), 'the editor insert to be saved');
			const inserted = t.read(rel);
			t.expect(allCrlf(inserted) || !inserted.includes('\r'), `an editor insert left the note mixed-ending: ${JSON.stringify(inserted)}`);

			await t.reset(rel);
			return 'CRLF note stayed all-CRLF on disk across a Reading view write and a sidebar pin + sidebar write (edits landed, text outside the block byte-identical); an editor insert never leaves it mixed';
		},
	},
	{
		// SC-455: a block inside a callout / blockquote, pinned to the sidebar and written from there. The
		// anchor stamp must land INSIDE the quote with the block's own prefix, and the sidebar write must keep
		// `> ` (or `> > `) on every line it writes. Real bytes on disk after each step: the edit landed, every
		// line between the fences carries the prefix, both fence lines and everything outside the block are
		// byte-identical to the fixture (apart from the one stamped anchor line).
		id: 'G-S11',
		async run(t) {
			const noted = [];
			for (const [rel, prefix] of [['Lifecycle/callout.md', '> '], ['Lifecycle/nested.md', '> > ']]) {
				const fixtureLines = FIXTURES[rel].split('\n');
				const open = fixtureLines.findIndex((l) => l === `${prefix}\`\`\`ds-counter`);
				const close = fixtureLines.findIndex((l, i) => i > open && l === `${prefix}\`\`\``);
				const outside = (text) => {
					const lines = text.split('\n');
					const end = lines.length - (fixtureLines.length - close);
					return { head: lines.slice(0, open + 1), tail: lines.slice(end), body: lines.slice(open + 1, end) };
				};
				const fx = outside(FIXTURES[rel]);
				const waitDisk = async (pred, what) => {
					const t0 = Date.now();
					while (!pred(t.read(rel))) {
						if (Date.now() - t0 > 15000) throw t.fail(`${rel}: timed out waiting for ${what}; disk is ${JSON.stringify(t.read(rel))}`);
						await sleep(100);
					}
				};
				const checkShape = (label, text) => {
					const now = outside(text);
					t.expect(JSON.stringify(now.head) === JSON.stringify(fx.head) && JSON.stringify(now.tail) === JSON.stringify(fx.tail), `${rel} ${label}: text outside the block (or a fence line) changed: ${JSON.stringify(text)}`);
					t.expect(now.body.length > 0 && now.body.every((l) => l.startsWith(prefix.trimEnd())), `${rel} ${label}: a block line lost its prefix: ${JSON.stringify(now.body)}`);
					return now;
				};
				t.expect(t.read(rel) === FIXTURES[rel], `${rel}: the fixture is not on disk`);

				// 1. Pin from the editor: the cursor on a line of the quoted fence.
				await t.reset(rel);
				await t.ev(`(async () => { await (${LC_LEAF}).setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'source', source: false }, active: true }); })()`);
				await t.sleep(1500);
				await t.ev(`(${LC_LEAF}).view.editor.setCursor({ line: ${open + 2}, ch: 0 })`);
				await t.ev(`(() => { window.__lcRandom = Math.random; Math.random = () => 0xabcdef / 0x1000000; return true; })()`); // SC-383, as G-S10
				try {
					t.expect(await t.ev(`app.commands.executeCommandById('draw-steel-elements:send-block-to-sidebar')`), `${rel}: the send-block-to-sidebar command did not run (not available inside the callout?)`);
					await waitDisk((s) => s.includes('_dse_anchor:'), 'the anchor stamp');
					await t.sidebarPanel(rel);
				} finally {
					await t.ev(`(() => { if (window.__lcRandom) Math.random = window.__lcRandom; delete window.__lcRandom; return true; })()`);
				}
				const stamped = t.read(rel);
				const id = /_dse_anchor: ([A-Za-z0-9_-]+)\n/.exec(stamped)?.[1];
				t.expect(!!id, `${rel}: no _dse_anchor stamped: ${JSON.stringify(stamped)}`);
				const expectedStamp = [...fixtureLines.slice(0, close), `${prefix}_dse_anchor: ${id}`, ...fixtureLines.slice(close)].join('\n');
				t.expect(stamped === expectedStamp, `${rel}: the stamp is not exactly one prefixed anchor line inside the block:\n got  ${JSON.stringify(stamped)}\n want ${JSON.stringify(expectedStamp)}`);
				const held = await t.ev(`app.workspace.getLeavesOfType('dse-sidebar')[0].view.getState().panels.map((p) => p.anchorId)`);
				t.expect(held.length === 1 && held[0] === id, `${rel}: the panel holds ${JSON.stringify(held)} but disk has anchor ${JSON.stringify(id)}`);

				// 2. Click Increase INSIDE the sidebar panel: the write goes through SidebarBlockHost.
				const panelCounter = `Array.from(app.workspace.getLeavesOfType('dse-sidebar')[0].view.containerEl.querySelectorAll('[data-dse-element="counter"]')).find((x) => x.isConnected)`;
				await t.waitFor(`!!(${panelCounter})`, `${rel}: the counter mounted in the sidebar panel`);
				await t.ev(`(${panelCounter}).querySelector('button[aria-label^="Increase"]').click()`);
				await waitDisk((s) => s.includes('current_value: 11'), 'the sidebar write');
				const written = t.read(rel);
				const now = checkShape('sidebar write', written);
				t.expect(now.body.includes(`${prefix}current_value: 11`) && now.body.includes(`${prefix}_dse_anchor: ${id}`), `${rel}: the edit or the anchor is missing / not prefixed: ${JSON.stringify(now.body)}`);
				t.expect(await t.ev(`!document.querySelector('[data-dse-sidebar-unavailable]')`), `${rel}: the sidebar panel degraded to the not-found card`);

				await t.ev(`(async () => { for (const l of app.workspace.getLeavesOfType('dse-sidebar')) l.detach(); })()`);
				await t.reset(rel);
				noted.push(rel.split('/')[1]);
			}
			return `a counter in ${noted.join(' and ')}: pinned from the editor (anchor stamped inside the quote with its prefix) and written from the sidebar, prefix on every block line, text outside the block byte-identical`;
		},
	},
	{
		// SC-460: a lone CR above the block. Obsidian numbers lines with CR, CRLF and LF each as one break (measured),
		// the plugin used to index the note with split('\n'): every Reading view click below a lone CR was dropped (a
		// Notice since SC-455, never saved) and a pin from the cursor could pick the wrong block. Real clicks, real
		// bytes: the edit landed in the right block, the lone CRs and every other byte are unchanged, the block keeps
		// the note's ending.
		id: 'G-S12',
		async run(t) {
			const outside = (text) => text.replace(/```ds-counter[\s\S]*?[\r\n]```/g, '@@');
			const blocks = (text) => text.match(/```ds-counter[\s\S]*?[\r\n]```/g) ?? [];
			const loneCrs = (text) => (text.match(/\r(?!\n)/g) ?? []).length;
			const waitDisk = async (rel, pred, what) => {
				const t0 = Date.now();
				while (!pred(t.read(rel))) {
					if (Date.now() - t0 > 15000) throw t.fail(`${rel}: timed out waiting for ${what}; disk is ${JSON.stringify(t.read(rel))}`);
					await sleep(100);
				}
			};
			/** `which` = index of the block that must hold current_value 11, every other block still 10. */
			const check = (rel, label, text, which) => {
				const fx = FIXTURES[rel];
				t.expect(outside(text) === outside(fx), `${rel} ${label}: text outside the blocks changed:\n got  ${JSON.stringify(outside(text))}\n want ${JSON.stringify(outside(fx))}`);
				const crOnly = !fx.includes('\n'); // a CR-only note: the block's own line count may change, so only the LF-free rule below applies
				if (!crOnly) t.expect(loneCrs(text) === loneCrs(fx), `${rel} ${label}: the lone CR count changed (${loneCrs(fx)} -> ${loneCrs(text)})`);
				else t.expect(!text.includes('\n'), `${rel} ${label}: a CR-only note picked up an LF: ${JSON.stringify(text)}`);
				const now = blocks(text);
				const was = blocks(fx);
				t.expect(now.length === was.length, `${rel} ${label}: block count changed`);
				now.forEach((b, i) => {
					if (i === which) {
						t.expect(/current_value: 11/.test(b), `${rel} ${label}: block #${i} did not get the edit: ${JSON.stringify(b)}`);
						const crlf = fx.includes('\r\n');
						const stray = crOnly ? b.match(/\n/) : crlf ? b.replace(/\r\n/g, '').match(/[\r\n]/) : b.match(/[\r]/);
						t.expect(!stray, `${rel} ${label}: the rewritten block mixes line endings: ${JSON.stringify(b)}`);
					} else {
						t.expect(b === was[i], `${rel} ${label}: block #${i} was touched: ${JSON.stringify(b)}`);
					}
				});
			};
			const readingClick = async (rel, idx) => {
				await t.open(rel);
				await t.reset(rel);
				const roots = `Array.from(${t.readingScope(LC_LEAF)}.querySelectorAll('[data-dse-element="counter"]')).filter((x) => x.isConnected)`;
				await t.waitFor(`${roots}.length >= ${idx + 1}`, `${rel}: counter #${idx} rendered in Reading view`);
				const m = await t.mark();
				await t.realClick(`(${roots})[${idx}].querySelector('button[aria-label^="Increase"]')`);
				await waitDisk(rel, (s) => s.includes('current_value: 11'), 'the Reading view write');
				t.expect((await t.noticesSince(m)).length === 0, `${rel}: a Notice appeared: ${JSON.stringify(await t.noticesSince(m))}`);
			};

			// 1. Reading view, a lone CR above and below: LF note, CRLF note, and the SECOND of two blocks.
			for (const [rel, idx] of [['Lifecycle/straycr-lf.md', 0], ['Lifecycle/straycr-crlf.md', 0], ['Lifecycle/straycr-cronly.md', 0], ['Lifecycle/straycr-twins.md', 1]]) {
				t.expect(t.read(rel) === FIXTURES[rel], `${rel}: the fixture is not on disk byte for byte`);
				await readingClick(rel, idx);
				check(rel, 'Reading view', t.read(rel), idx);
				await t.reset(rel);
			}

			// 2. Live Preview, same notes (LP hands the host an LF-normalised copy of the note).
			for (const rel of ['Lifecycle/straycr-lf.md', 'Lifecycle/straycr-crlf.md', 'Lifecycle/straycr-cronly.md']) {
				const { rootEl } = await enterMode(t, rel, LC_MODES[1], '[data-dse-element="counter"]');
				const m = await t.mark();
				await t.realClick(`(${rootEl}).querySelector('button[aria-label^="Increase"]')`);
				await waitDisk(rel, (s) => s.includes('current_value: 11'), 'the Live Preview write');
				check(rel, 'Live Preview', t.read(rel), 0);
				t.expect((await t.noticesSince(m)).length === 0, `${rel}: a Notice appeared in Live Preview`);
				await t.reset(rel);
			}

			// 3. Sidebar: pin the SECOND block from the editor cursor on its close fence, then click in the panel.
			const rel = 'Lifecycle/straycr-twins.md';
			await t.reset(rel);
			await t.ev(`(async () => { await (${LC_LEAF}).setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'source', source: false }, active: true }); })()`);
			await t.sleep(1500);
			const closeLine = await t.ev(`(() => { const ed = (${LC_LEAF}).view.editor; const r = []; for (let i = 0; i < ed.lineCount(); i++) if (ed.getLine(i) === '\`\`\`') r.push(i); return r[1]; })()`);
			await t.ev(`(${LC_LEAF}).view.editor.setCursor({ line: ${closeLine}, ch: 0 })`);
			const m = await t.mark();
			await t.ev(`(() => { window.__lcRandom = Math.random; Math.random = () => 0xabcdef / 0x1000000; return true; })()`); // SC-383, as G-S10
			try {
				t.expect(await t.ev(`app.commands.executeCommandById('draw-steel-elements:send-block-to-sidebar')`), 'the send-block-to-sidebar command did not run');
				await waitDisk(rel, (s) => s.includes('_dse_anchor:'), 'the anchor stamp');
				await t.sidebarPanel(rel);
			} finally {
				await t.ev(`(() => { if (window.__lcRandom) Math.random = window.__lcRandom; delete window.__lcRandom; return true; })()`);
			}
			const stamped = t.read(rel);
			const [first, second] = blocks(stamped);
			t.expect(!first.includes('_dse_anchor') && second.includes('_dse_anchor'), `the anchor went into the wrong block: ${JSON.stringify(stamped)}`);
			t.expect(outside(stamped) === outside(FIXTURES[rel]) && loneCrs(stamped) === loneCrs(FIXTURES[rel]), `the stamp changed text outside the blocks: ${JSON.stringify(stamped)}`);
			t.expect((await t.noticesSince(m)).length === 0, `pinning showed a Notice (a wrong-block "multiple blocks" one?): ${JSON.stringify(await t.noticesSince(m))}`);
			const panelCounter = `Array.from(app.workspace.getLeavesOfType('dse-sidebar')[0].view.containerEl.querySelectorAll('[data-dse-element="counter"]')).find((x) => x.isConnected)`;
			await t.waitFor(`!!(${panelCounter})`, 'the counter mounted in the sidebar panel');
			await t.ev(`(${panelCounter}).querySelector('button[aria-label^="Increase"]').click()`);
			await waitDisk(rel, (s) => s.includes('current_value: 11'), 'the sidebar write');
			const sidebarText = t.read(rel);
			t.expect(outside(sidebarText) === outside(FIXTURES[rel]) && loneCrs(sidebarText) === loneCrs(FIXTURES[rel]), `the sidebar write changed text outside the blocks: ${JSON.stringify(sidebarText)}`);
			const [b1, b2] = blocks(sidebarText);
			t.expect(b1 === blocks(FIXTURES[rel])[0] && /current_value: 11/.test(b2) && b2.includes('_dse_anchor'), `the sidebar write is wrong: ${JSON.stringify(sidebarText)}`);
			t.expect(await t.ev(`!document.querySelector('[data-dse-sidebar-unavailable]')`), 'the sidebar panel degraded to the not-found card');
			await t.ev(`(async () => { for (const l of app.workspace.getLeavesOfType('dse-sidebar')) l.detach(); })()`);
			await t.reset(rel);
			// 4. A CR-only note (its ONLY breaks are lone CRs) stays CR-only through a sidebar pin (the anchor stamp) and a panel write.
			{
				const rel = 'Lifecycle/straycr-cronly.md';
				await t.reset(rel);
				await t.ev(`(async () => { await (${LC_LEAF}).setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'source', source: false }, active: true }); })()`);
				await t.sleep(1500);
				await t.ev(`(${LC_LEAF}).view.editor.setCursor({ line: 6, ch: 0 })`); // inside the block (lines: '# stray', '', 'A', '', fence = 4, name = 5, current_value = 6)
				await t.ev(`(() => { window.__lcRandom = Math.random; Math.random = () => 0xabcdef / 0x1000000; return true; })()`); // SC-383, as G-S10
				try {
					t.expect(await t.ev(`app.commands.executeCommandById('draw-steel-elements:send-block-to-sidebar')`), 'the send-block-to-sidebar command did not run');
					await waitDisk(rel, (s) => s.includes('_dse_anchor:'), 'the anchor stamp');
					await t.sidebarPanel(rel);
				} finally {
					await t.ev(`(() => { if (window.__lcRandom) Math.random = window.__lcRandom; delete window.__lcRandom; return true; })()`);
				}
				const stamped = t.read(rel);
				t.expect(!stamped.includes('\n') && outside(stamped) === outside(FIXTURES[rel]), `the stamp left the CR-only note mixed or changed text outside the block: ${JSON.stringify(stamped)}`);
				const panel = `Array.from(app.workspace.getLeavesOfType('dse-sidebar')[0].view.containerEl.querySelectorAll('[data-dse-element="counter"]')).find((x) => x.isConnected)`;
				await t.waitFor(`!!(${panel})`, 'the CR-only counter mounted in the sidebar panel');
				await t.ev(`(${panel}).querySelector('button[aria-label^="Increase"]').click()`);
				await waitDisk(rel, (s) => s.includes('current_value: 11'), 'the CR-only sidebar write');
				const written = t.read(rel);
				t.expect(!written.includes('\n') && outside(written) === outside(FIXTURES[rel]) && /_dse_anchor: [A-Za-z0-9_-]+/.test(written), `the sidebar write changed a CR-only note's endings or outside text: ${JSON.stringify(written)}`);
				await t.ev(`(async () => { for (const l of app.workspace.getLeavesOfType('dse-sidebar')) l.detach(); })()`);
				await t.reset(rel);
			}
			return 'a lone CR above (and below) a block: Reading view clicks (LF note, CRLF note, 2nd of two blocks) and Live Preview clicks land in the right block, a sidebar pin from the 2nd block\'s close fence stamps it and its panel writes it, and a CR-only note stays CR-only (Reading view, Live Preview, sidebar); the lone CRs and every byte outside the blocks are unchanged';
		},
	},
	{
		// SC-326 r2/r3: the montage board scrolls sideways (SC-326 r1), and every write rebuilds the whole
		// element AND later has the host adopt its root into the re-drawn section — each throws a scroll
		// container's offset away — so a write from a far column must NOT snap the board back to round 1.
		// Reading view, real Obsidian, TWO 20-round blocks in one note: A scrolled MID-way (strictly between
		// 0 and its max), B at its far end. Each action is `.click()`ed and `scrollLeft` of BOTH boards is
		// sampled on every frame for 2.5 s (the 400 ms persist debounce, the write, the host re-draw and
		// adoption); both must hold their start offset on every frame — a write in one block must not move
		// the other either. Actions: three quick-trio taps and an End round in A (mid-scroll), then a
		// quick-trio tap and End round in B (far end).
		// SC-490 adds the pinned hero column to the same sampling: while a board overflows it is marked
		// `data-overflow="on"` and its name cells are `position: sticky` at the frame's left edge; the mark is
		// set by BoardView from a measurement and the board is rebuilt AND adopted into a re-drawn section by every
		// write, so every sampled frame (and the start, scrolled mid-way / to the far end) must show both boards
		// marked on with their name cell flush against the frame's left edge.
		id: 'G-S13',
		async run(t) {
			const rel = 'Lifecycle/montage.md';
			await t.open(rel);
			await t.reset(rel);
			const ROOT = (i) => `(Array.from(${t.readingScope(LC_LEAF)}.querySelectorAll('[data-dse-element="montage"]')).filter((r) => r.isConnected)[${i}])`;
			const BOARD = (i) => `(${ROOT(i)})?.querySelector('.dse-mt__board')`;
			await t.waitFor(`!!(${BOARD(0)}) && !!(${BOARD(1)})`, 'both montage boards');
			for (const i of [0, 1]) {
				const geo = await t.ev(`(() => { const b = ${BOARD(i)}; return { ox: getComputedStyle(b).overflowX, sw: b.scrollWidth, cw: b.clientWidth }; })()`);
				t.expect(geo.sw > geo.cw + 100 && (geo.ox === 'auto' || geo.ox === 'scroll'), `block ${'AB'[i]}: the 20-round board does not scroll sideways: ${JSON.stringify(geo)}`);
			}
			// A strictly mid-way (round 10's column, 150px in from the frame's left edge), B at its far end.
			await t.ev(`(() => { const a = ${BOARD(0)}; const c = a.querySelector('.dse-mt__cell[data-round="10"]'); a.scrollLeft = c.offsetLeft - 150; const b = ${BOARD(1)}; b.scrollLeft = b.scrollWidth; })()`);
			await t.sleep(300);
			const starts = await t.ev(`(() => { const a = ${BOARD(0)}; const b = ${BOARD(1)}; return { a: Math.round(a.scrollLeft), aMax: a.scrollWidth - a.clientWidth, b: Math.round(b.scrollLeft), bMax: b.scrollWidth - b.clientWidth }; })()`);
			t.expect(starts.a > 100 && starts.a < starts.aMax - 100, `block A is not strictly mid-scroll: ${JSON.stringify(starts)}`);
			t.expect(starts.b > 100 && Math.abs(starts.b - starts.bMax) <= 1, `block B is not at its far end: ${JSON.stringify(starts)}`);
			// SC-490: the pinned hero column of one board, as the page shows it right now: the overflow mark, the name cell's
			// `position`, and how far (px) the name cell lies from the frame's inner left edge.
			const PIN = (expr) => `(() => { const b = ${expr}; if (!b) return null; const n = b.querySelector('.dse-mt__board-name'); if (!n) return null; const fr = b.getBoundingClientRect(); return { attr: b.getAttribute('data-overflow'), pos: getComputedStyle(n).position, off: Math.round((n.getBoundingClientRect().left - (fr.left + b.clientLeft)) * 10) / 10 }; })()`;
			const pinBad = (p) => !p || p.attr !== 'on' || p.pos !== 'sticky' || Math.abs(p.off) > 0.5;
			for (const [i, name] of [[0, 'A (mid-scroll)'], [1, 'B (far end)']]) {
				const p = await t.ev(PIN(BOARD(i)));
				t.expect(!pinBad(p), `block ${name}: the hero column is not pinned at the frame's left edge before any write: ${JSON.stringify(p)}`);
			}
			const act = async (label, clickExpr) => {
				const r = await t.ev(`new Promise((resolve) => { const startA = ${BOARD(0)}.scrollLeft; const startB = ${BOARD(1)}.scrollLeft; const out = []; const pins = []; const pinOf = (b) => { if (!b) return null; const n = b.querySelector('.dse-mt__board-name'); if (!n) return null; const fr = b.getBoundingClientRect(); return { attr: b.getAttribute('data-overflow'), pos: getComputedStyle(n).position, off: Math.round((n.getBoundingClientRect().left - (fr.left + b.clientLeft)) * 10) / 10 }; }; const t0 = performance.now(); const tick = () => { const a = ${BOARD(0)}; const b = ${BOARD(1)}; out.push([a ? Math.round(a.scrollLeft) : null, b ? Math.round(b.scrollLeft) : null]); pins.push([pinOf(a), pinOf(b)]); if (performance.now() - t0 < 2500) requestAnimationFrame(tick); else resolve({ out, pins, startA: Math.round(startA), startB: Math.round(startB) }); }; const el = ${clickExpr}; if (!el) { resolve({ error: 'no control to click' }); return; } el.click(); requestAnimationFrame(tick); })`);
				t.expect(!r.error, `${label}: ${r.error}`);
				for (const [k, name, start] of [[0, 'A', r.startA], [1, 'B', r.startB]]) {
					const bad = r.out.filter((f) => f[k] === null || Math.abs(f[k] - start) > 1);
					t.expect(bad.length === 0, `${label}: block ${name}'s scrollLeft moved after the write — start ${start}, ${bad.length}/${r.out.length} frames off (e.g. ${JSON.stringify(bad[0])})`);
					const unpinned = r.pins.map((f, n) => [n, f[k]]).filter(([, p]) => pinBad(p));
					t.expect(unpinned.length === 0, `${label}: block ${name}'s hero column was not pinned at the frame's left edge on ${unpinned.length}/${r.pins.length} frames after the write (e.g. frame ${unpinned[0]?.[0]}: ${JSON.stringify(unpinned[0]?.[1])})`);
				}
				return `${label}: A held ${r.startA}, B held ${r.startB}, both hero columns pinned, over ${r.out.length} frames`;
			};
			const waitDisk = async (re, what) => {
				const t0 = Date.now();
				while (!re.test(t.read(rel)) && Date.now() - t0 < 10000) await t.sleep(100);
				t.expect(re.test(t.read(rel)), `${what} did not land: ${t.read(rel)}`);
			};
			const notes = [];
			for (const hero of ['Kira', 'Bram', 'Osric']) {
				notes.push(await act(`A quick-trio tap (${hero}, round 10)`, `(${ROOT(0)}).querySelector('.dse-mt__cell[data-hero="${hero}"][data-round="10"] .dse-mt__quick[data-kind="success"]')`));
				await waitDisk(new RegExp(`hero: ${hero}\\n\\s*round: 10\\n\\s*result: success`), `${hero}'s round-10 write`);
			}
			notes.push(await act('A End round', `Array.from((${ROOT(0)}).querySelectorAll('button')).find((b) => /^End round/.test(b.textContent.trim()))`));
			notes.push(await act('B quick-trio tap (Yenna, round 20, far end)', `(${ROOT(1)}).querySelector('.dse-mt__cell[data-hero="Yenna"][data-round="20"] .dse-mt__quick[data-kind="success"]')`));
			await waitDisk(/hero: Yenna\n\s*round: 20\n\s*result: success/, "Yenna's round-20 write");
			notes.push(await act('B End round', `Array.from((${ROOT(1)}).querySelectorAll('button')).find((b) => /^End round/.test(b.textContent.trim()))`));
			t.expect(t.integrity(rel).ok, 'note integrity');
			await t.reset(rel);
			return notes.join('; ');
		},
	},
	{
		// SC-470: the SC-198 pin for every Reading view of the note, not only the writer's (SC-459 F1).
		// (a) the note in two panes, a DSE write from pane A: pane B is redrawn fresh (adoption is
		// writer-only, G-S4) and used to clamp 2779 -> 2001. (b) a write that is not ours, with the
		// note open: `vault.process` from outside the plugin, and a write to the file on disk picked
		// up by Obsidian's file watcher (the Sync / git path) — both used to clamp the same way.
		// Per phase, on the OBSERVED pane (B in (a), the only pane in (b)) and with G-S8's recorder:
		// the write landed; anti-vacuity — the tracker was redrawn and the sizer's inline min-height
		// fell below the scroll position; `data-dse-scroll-pin` was on that scroller at the collapse;
		// scrollTop never moved; and the sizer was back at or above the scroll position at the release.
		id: 'G-S15',
		async run(t) {
			const rel = 'Lifecycle/tall.md';
			const A = 'window.__gs15A';
			const B = 'window.__gs15B';
			const scrollerOf = (leaf) => `(${leaf}).view.containerEl.querySelector('.markdown-reading-view .markdown-preview-view')`;
			const park = async (leaves) => {
				for (let i = 0; i < 3; i++) {
					for (const leaf of leaves) await t.ev(`(() => { const s = ${scrollerOf(leaf)}; const r = ${t.root(TRACKER, leaf)}; s.scrollTop = r.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop + 1500; })()`);
					await t.sleep(450);
				}
			};
			// Starts G-S8's recorder on `leaf`'s scroller (resolves on window.__gs15rec), returns at once.
			const record = (leaf) => t.ev(`(() => { window.__gs15rec = new Promise((resolve) => { const s = ${scrollerOf(leaf)}; const st0 = s.scrollTop; const samples = []; let stMin = st0; let mhMin = Infinity; let pinAtCollapse = null; let pinFrames = 0; let pinSeen = false; let pinOnAt = 0; let released = false; let goneFrames = 0; let mhAtRelease = null; const sizerMh = () => { const z = s.querySelector('.markdown-preview-sizer'); return z ? parseFloat(z.style.minHeight) : NaN; }; const onScroll = () => { stMin = Math.min(stMin, s.scrollTop); }; s.addEventListener('scroll', onScroll); const mo = new MutationObserver(() => { const mh = sizerMh(); if (!Number.isNaN(mh) && mh < mhMin) { mhMin = mh; if (mh < st0 && pinAtCollapse === null) pinAtCollapse = s.hasAttribute('data-dse-scroll-pin'); } }); mo.observe(s, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true }); const t0 = performance.now(); const tick = () => { samples.push(s.scrollTop); if (s.hasAttribute('data-dse-scroll-pin')) { pinFrames++; if (!pinSeen) pinOnAt = performance.now() - t0; pinSeen = true; released = false; goneFrames = 0; } else if (pinSeen) { if (!released) { released = true; mhAtRelease = sizerMh(); } goneFrames++; } if (goneFrames < 10 && performance.now() - t0 < (pinSeen ? Math.min(pinOnAt + 4500, 12000) : 5000)) requestAnimationFrame(tick); else { mo.disconnect(); s.removeEventListener('scroll', onScroll); resolve({ st0, frames: samples.length, stMin: Math.min(stMin, ...samples), stMax: Math.max(...samples), mhMin, pinAtCollapse, pinFrames, released, mhAtRelease, ms: Math.round(performance.now() - t0) }); } }; requestAnimationFrame(tick); }); return true; })()`);
			const check = async (phase, leaf, m, landed) => {
				t.expect(landed, `${phase}: the write did not land`);
				t.expect(await t.ev(`!!(${t.root(TRACKER, leaf)})`), `${phase}: no tracker is rendered after the write`);
				t.expect(!(await t.sameRoot(TRACKER, 'gs15', leaf)), `${phase}: the observed tracker was not redrawn — the phase cannot reach the SC-198 clamp`);
				t.expect(m.mhMin < m.st0, `${phase}: the redraw never collapsed the sizer below the scroll position (inline min-height min ${m.mhMin}px, scrollTop ${m.st0}) — nothing to pin against; re-measure (SC-459, SC-470)`);
				t.expect(m.pinAtCollapse === true, `${phase}: data-dse-scroll-pin was not on the scroller when the sizer collapsed to ${m.mhMin}px (pin frames ${m.pinFrames}, scrollTop min ${m.stMin} of start ${m.st0})`);
				t.expect(m.stMin === m.st0 && m.stMax === m.st0, `${phase}: scrollTop moved: start ${m.st0} min ${m.stMin} max ${m.stMax} (sizer inline min-height fell to ${m.mhMin}px, pin present ${m.pinAtCollapse})`);
				t.expect(m.released, `${phase}: the pin was never seen released within ${m.ms}ms (pin frames ${m.pinFrames}) — the release cannot be checked`);
				t.expect(m.mhAtRelease >= m.st0, `${phase}: the sizer's inline min-height was ${m.mhAtRelease}px when the pin was released, below scrollTop ${m.st0} — the release would clamp`);
				return `${phase}: sizer fell to ${m.mhMin}px under the pin, ${m.mhAtRelease}px at release, scrollTop held at ${m.st0} over ${m.frames} frames`;
			};
			// Every phase runs even after one fails, so a FAIL names every phase that clamped.
			const out = [];
			const fails = t.problems();
			const phase = async (fn) => {
				try {
					out.push(await fn());
				} catch (e) {
					fails.push(e instanceof Error ? e.message : String(e));
				}
			};
			// (a) two panes, the DSE write from pane A; observe pane B.
			await phase(async () => {
				await t.open(rel);
				await t.reset(rel);
				try {
					await t.ev(`(async () => { window.__gs15A = app.workspace.getMostRecentLeaf(); const b = app.workspace.getLeaf('split', 'vertical'); window.__gs15B = b; await b.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'preview' }, active: false }); app.workspace.setActiveLeaf(window.__gs15A, { focus: true }); })()`);
					await t.sleep(1500);
					await park([A, B]);
					await t.tag(TRACKER, 'gs15', B);
					const a0 = await t.ev(`${scrollerOf(A)}.scrollTop`);
					await record(B);
					const clicked = await t.ev(`(() => { const s = ${scrollerOf(A)}; const sr = s.getBoundingClientRect(); const b = Array.from(${t.root(TRACKER, A)}.querySelectorAll('button.dse-init__portrait-toggle')).find((x) => { const r = x.getBoundingClientRect(); return r.top > sr.top + 100 && r.bottom < sr.bottom - 100; }); if (!b) return false; b.click(); return true; })()`);
					t.expect(clicked, '(a) second pane: no visible portrait toggle in pane A');
					const mB = await t.ev('window.__gs15rec');
					const a1 = await t.ev(`${scrollerOf(A)}.scrollTop`);
					t.expect(a1 === a0, `(a) second pane: the writer pane A moved: ${a0} -> ${a1}`);
					return await check('(a) second pane', B, mB, /has_taken_turn: true/.test(t.read(rel)));
				} finally {
					await t.ev(`(() => { if (window.__gs15B) window.__gs15B.detach(); window.__gs15B = null; return true; })()`);
				}
			});
			// (b) a write that is not ours, the note open in one pane: in-app, then on disk (file watcher).
			for (const [name, write] of [
				['(b) external vault.process', () => t.edit(rel, `c.replace('  value: 1', '  value: 2')`)],
				['(b) external write on disk', async () => fs.writeFileSync(path.join(vault, rel), FIXTURES[rel].replace('  value: 1', '  value: 2'))],
			]) {
				await phase(async () => {
					await t.open(rel);
					await t.reset(rel);
					await t.ev(`(() => { window.__gs15A = app.workspace.getMostRecentLeaf(); return true; })()`);
					await park([A]);
					await t.tag(TRACKER, 'gs15', A);
					await record(A);
					await write();
					const m = await t.ev('window.__gs15rec');
					return await check(name, A, m, t.read(rel).includes('  value: 2'));
				});
			}
			await t.reset(rel);
			t.expect(fails.length === 0, fails.join(' | '));
			return out.join('; ');
		},
	},
	{
		// SC-457: a fence with whitespace before the language (` ``` ds-counter `). Obsidian renders it as the block, but
		// the host read its language as '', so once the note changed around the block (Reading view: rendered, 8 blocks of
		// text inserted above, a click, navigate away 30 ms later - the section is gone when the write flushes) the write
		// was looked up by body under the language '' and never found: dropped, with a "not saved" Notice. It must land,
		// and everything but the block's body must be exactly the original plus the shift (the opening line with its leading
		// whitespace, line endings, text above and below, a lone CR included, a twin block untouched).
		id: 'G-S14',
		async run(t) {
			const cases = [
				['Lifecycle/spaced-one.md', 0, 'one space'],
				['Lifecycle/spaced-three.md', 0, 'three spaces'],
				['Lifecycle/spaced-tab.md', 0, 'a tab'],
				['Lifecycle/spaced-extra.md', 0, 'a space and extra info'],
				['Lifecycle/spaced-crlf.md', 0, 'one space, CRLF note'],
				['Lifecycle/spaced-straycr.md', 0, 'one space, lone CR above'],
				['Lifecycle/spaced-twins.md', 0, 'spaced twin of an unspaced block'],
				['Lifecycle/spaced-twins.md', 1, 'unspaced twin of a spaced block'],
			];
			// A note with each block's body masked: the opening fence line and the close fence stay, bodies are returned apart.
			const shape = (text) => {
				const bodies = [];
				const outside = text.replace(/(```[^\r\n]*)((?:\r\n|\n)[\s\S]*?)((?:\r\n|\n)```)/g, (all, open, body, close) => (bodies.push(body), `${open}@@${close}`));
				return { outside, bodies };
			};
			for (const [rel, idx, label] of cases) {
				const fx = FIXTURES[rel];
				const eol = fx.includes('\r\n') ? '\r\n' : '\n';
				const shift = 'TOP' + Array.from({ length: 8 }, (_, i) => `${eol}${eol}shift ${i}`).join('');
				const shifted = fx.replace('TOP', shift); // the original plus the lines inserted above the block
				const was = shape(shifted);
				t.expect(t.read(rel) === fx, `${rel}: the fixture is not on disk byte for byte`);
				await t.open(rel);
				await t.reset(rel);
				await t.waitFor(`${t.readingScope(LC_LEAF)}.querySelectorAll('[data-dse-element="counter"]').length === ${rel.endsWith('twins.md') ? 2 : 1}`, `${rel}: the counter(s) rendered in Reading view`);
				await t.edit(rel, `c.replace('TOP', ${JSON.stringify(shift)})`);
				await t.sleep(1200);
				const m = await t.mark();
				await t.clickIncrease(idx);
				await t.sleep(30);
				await t.open('Lifecycle/other.md');
				await t.sleep(1500);
				const got = t.read(rel);
				const now = shape(got);
				// Everything but the block bodies - the opening fence lines (the leading whitespace included), the close fences,
				// the shift, the text above and below, a lone CR - is exactly the original; the element rewrites its own body.
				t.expect(now.outside === was.outside, `${rel} (${label}): text outside the block bodies changed:\n got  ${JSON.stringify(now.outside)}\n want ${JSON.stringify(was.outside)}`);
				t.expect(now.bodies.length === was.bodies.length, `${rel} (${label}): block count changed: ${JSON.stringify(got)}`);
				now.bodies.forEach((b, i) => {
					if (i === idx) {
						const before = Number(/current_value: (\d+)/.exec(was.bodies[i])[1]);
						t.expect(b.includes(`current_value: ${before + 1}`), `${rel} (${label}): block #${i} did not get the edit: ${JSON.stringify(b)}`);
						t.expect(!(eol === '\r\n' ? b.replace(/\r\n/g, '') : b).match(eol === '\r\n' ? /[\r\n]/ : /\r/), `${rel} (${label}): the rewritten block mixes line endings: ${JSON.stringify(b)}`);
					} else {
						t.expect(b === was.bodies[i], `${rel} (${label}): block #${i} was touched: ${JSON.stringify(b)}`);
					}
				});
				t.expect((await t.noticesSince(m)).length === 0, `${rel} (${label}): a Notice appeared: ${JSON.stringify(await t.noticesSince(m))}`);
				t.expect((await t.errorsSince(m)).length === 0, `${rel} (${label}): page errors ${JSON.stringify(await t.errorsSince(m))}`);
				t.expect(t.read('Lifecycle/other.md') === FIXTURES['Lifecycle/other.md'], 'other.md was written');
				await t.reset(rel);
			}
			return `a fence with whitespace before the language (${cases.map((c) => c[2]).join('; ')}): after the note changed around the block, a click then navigate-away still writes it, no Notice; the opening line, line endings and every byte outside the block bodies are unchanged`;
		},
	},
	{
		// SC-478: a Live Preview pane keeps its reading position when the DSE block it is reading is redrawn by a
		// write. Live Preview scrolls a CodeMirror `.cm-scroller`, not the Reading view's sizer (G-S8/G-S15): the
		// redrawn block's new Obsidian widget has a constant 50px height estimate, so CodeMirror's height map and
		// viewport land far below the block and the browser may clamp scrollTop — on stock 1.14.4 the pane parked
		// inside a tall tracker showed lines ~100 further down (3020 -> 2556 on this note). Phases: (a) the note in
		// Reading pane A and Live Preview pane B, a DSE write from A, B observed; (b1) an in-app `vault.process` from
		// outside the plugin and (b2) a write on disk picked up by the file watcher, one Live Preview pane; (c) the
		// Live Preview pane's OWN DSE write; (d) a second pane whose `setViewData` is held back (the late `set`
		// transaction of a pane behind a busy main thread, SC-472; held back until the wheel landed) and a REAL wheel on it in that gap: the restore must
		// land where the user scrolled to; (e) one outside write that inserts a paragraph right at the fence AND changes
		// the tracker. Per phase, on the observed pane: the write landed; anti-vacuity — the tracker was redrawn (a
		// fresh root); scrollTop never moved in any frame and the top visible line + offset is unchanged (phase (e):
		// two lines further down, the offset within the inserted paragraph's height — CodeMirror maps its own snapshot
		// anchor before the insertion; phase (d): measured after the wheel); the redrawn tracker is drawn again at its
		// old height; `data-dse-lp-hold` (the hold that keeps the redrawn block at its old height until our view
		// mounts) was seen on it and released; the observed pane's selection did not move. Every phase runs even
		// after one fails.
		id: 'G-S18',
		async run(t) {
			const rel = 'Lifecycle/tall.md';
			const LP = { mode: 'source', source: false };
			const src = (leaf) => `(${leaf}).view.containerEl.querySelector('.markdown-source-view')`;
			const scrollerOf = (leaf) => `${src(leaf)}.querySelector('.cm-scroller')`;
			const lpRoot = (leaf) => `Array.from(${src(leaf)}.querySelectorAll('${TRACKER}')).find((x) => x.isConnected)`;
			const rdScroller = (leaf) => `(${leaf}).view.containerEl.querySelector('.markdown-reading-view .markdown-preview-view')`;
			// The top visible line and the offset into it, from CodeMirror's height map (read only at rest).
			const topLine = (leaf) => `(() => { const cm = (${leaf}).view.editor.cm; const y = cm.scrollDOM.getBoundingClientRect().top - cm.documentTop; const b = cm.lineBlockAtHeight(Math.max(0, y)); return { line: cm.state.doc.lineAt(b.from).number, off: Math.round(y - b.top) }; })()`;
			const widgetH = (leaf) => `(() => { const r = ${lpRoot(leaf)}; const w = r && r.closest('.cm-embed-block'); return w ? Math.round(w.getBoundingClientRect().height) : null; })()`;
			const park = async (leaf) => {
				// CodeMirror draws only the viewport (+ a margin): step down until the tracker is drawn, then park in it.
				for (let i = 0; i < 12 && !(await t.ev(`!!(${lpRoot(leaf)})`)); i++) {
					await t.ev(`(() => { ${scrollerOf(leaf)}.scrollTop += 600; return true; })()`);
					await t.sleep(250);
				}
				for (let i = 0; i < 4; i++) {
					await t.ev(`(() => { const s = ${scrollerOf(leaf)}; const r = ${lpRoot(leaf)}; s.scrollTop = r.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop + 1500; })()`);
					await t.sleep(450);
				}
				await t.ev(`(() => { window.__gs18tag = ${lpRoot(leaf)}; return true; })()`);
				return t.ev(`({ tl: ${topLine(leaf)}, wh: ${widgetH(leaf)}, sel: (${leaf}).view.editor.cm.state.selection.main.head })`);
			};
			// Per-frame scrollTop of the observed scroller + a MutationObserver for the hold attribute (any change record counts: a hold set and
			// released inside one task is gone by the time a callback could look for it); resolves on
			// window.__gs18rec once the hold was released + 10 frames (cap: first sighting + 4500 ms, 12 s; 5 s with no hold: the hold is released on
			// the mount, or by its backstop - PIN_TTL_MS 2500 ms + 30 painted frames - when nothing is mounted; SC-472).
			const record = (leaf) => t.ev(`(() => { window.__gs18rec = new Promise((resolve) => { const s = ${scrollerOf(leaf)}; const st0 = s.scrollTop; const samples = []; let stMin = st0; let held = 0; let holdSeen = false; let holdPx = null; let holdOnAt = 0; let released = false; let goneFrames = 0; const onScroll = () => { stMin = Math.min(stMin, s.scrollTop); }; s.addEventListener('scroll', onScroll); const count = () => s.querySelectorAll('[data-dse-lp-hold]').length; const mo = new MutationObserver((recs) => { for (const r of recs) { if (r.type !== 'attributes') continue; if (!holdSeen) { holdSeen = true; holdOnAt = performance.now() - t0; } if (r.oldValue !== null) holdPx = Number(r.oldValue); else if (holdPx === null) holdPx = Number(r.target.getAttribute('data-dse-lp-hold')); } }); mo.observe(s, { attributes: true, attributeOldValue: true, attributeFilter: ['data-dse-lp-hold'], subtree: true }); const t0 = performance.now(); const tick = () => { samples.push(s.scrollTop); const n = count(); if (n) { held++; released = false; goneFrames = 0; } else if (holdSeen) { released = true; goneFrames++; } if (goneFrames < 10 && performance.now() - t0 < (holdSeen ? Math.min(holdOnAt + 4500, 12000) : 5000)) requestAnimationFrame(tick); else { mo.disconnect(); s.removeEventListener('scroll', onScroll); resolve({ st0, frames: samples.length, stMin: Math.min(stMin, ...samples), stMax: Math.max(...samples), holdSeen, holdPx, heldFrames: held, released, ms: Math.round(performance.now() - t0) }); } }; requestAnimationFrame(tick); }); return true; })()`);
			// `shift`: the top line may sit `lines` further down and up to `drift` px higher into its block (phase (e) only).
			const check = async (phase, leaf, before, m, landed, shift = { lines: 0, drift: 0 }) => {
				t.expect(landed, `${phase}: the write did not land`);
				await t.sleep(600); // let the redrawn view settle before reading the top line
				// anti-vacuity: the tracker the pane was reading was replaced (its root left the document)
				t.expect(await t.ev(`!!window.__gs18tag && !window.__gs18tag.isConnected`), `${phase}: the observed tracker was not redrawn — the phase cannot reach the Live Preview jump`);
				const after = await t.ev(`({ tl: ${topLine(leaf)}, wh: ${widgetH(leaf)}, sel: (${leaf}).view.editor.cm.state.selection.main.head })`);
				const pos = `scrollTop start ${m.st0} min ${m.stMin} max ${m.stMax}; top line ${before.tl.line}+${before.tl.off} -> ${after.tl.line}+${after.tl.off}; tracker drawn ${after.wh}px (was ${before.wh}px); hold seen ${m.holdSeen}`;
				t.expect(m.stMin === m.st0 && m.stMax === m.st0 && after.tl.line === before.tl.line + shift.lines && after.tl.off <= before.tl.off && after.tl.off >= before.tl.off - shift.drift, `${phase}: the pane lost its place: ${pos}`);
				t.expect(after.wh !== null && Math.abs(after.wh - before.wh) <= 2, `${phase}: the redrawn tracker is ${after.wh === null ? 'not drawn' : after.wh + 'px'}, was ${before.wh}px`);
				t.expect(m.holdSeen, `${phase}: data-dse-lp-hold was never set on the redrawn tracker (${pos})`);
				t.expect(m.released, `${phase}: the hold was never seen released within ${m.ms}ms (held frames ${m.heldFrames})`);
				t.expect(after.sel === before.sel, `${phase}: the selection moved ${before.sel} -> ${after.sel}`);
				return `${phase}: scrollTop held at ${m.st0} over ${m.frames} frames, top line ${after.tl.line}+${after.tl.off}, tracker ${after.wh}px, held ${m.holdPx}px for ${m.heldFrames} frames`;
			};
			const out = [];
			const fails = t.problems();
			const phase = async (fn) => {
				try {
					out.push(await fn());
				} catch (e) {
					fails.push(e instanceof Error ? e.message : String(e));
				}
			};
			const openLP = async () => {
				await t.open(rel);
				await t.reset(rel);
				await t.ev(`(async () => { window.__gs18A = app.workspace.getMostRecentLeaf(); await window.__gs18A.setViewState({ type: 'markdown', state: Object.assign({ file: ${JSON.stringify(rel)} }, ${JSON.stringify(LP)}), active: true }); window.__gs18A.view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
				await t.sleep(1500);
			};
			const A = 'window.__gs18A';
			const B = 'window.__gs18B';
			// (a) Reading pane A writes; Live Preview pane B observed.
			await phase(async () => {
				await t.open(rel);
				await t.reset(rel);
				try {
					await t.ev(`(async () => { window.__gs18A = app.workspace.getMostRecentLeaf(); const b = app.workspace.getLeaf('split', 'vertical'); window.__gs18B = b; await b.setViewState({ type: 'markdown', state: Object.assign({ file: ${JSON.stringify(rel)} }, ${JSON.stringify(LP)}), active: false }); b.view.editor.setCursor({ line: 0, ch: 0 }); app.workspace.setActiveLeaf(window.__gs18A, { focus: true }); return true; })()`);
					await t.sleep(1500);
					await t.ev(`(() => { const s = ${rdScroller(A)}; const r = Array.from(s.querySelectorAll('${TRACKER}')).find((x) => x.isConnected); s.scrollTop = r.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop + 1500; return true; })()`);
					const before = await park(B);
					await record(B);
					const clicked = await t.ev(`(() => { const s = ${rdScroller(A)}; const sr = s.getBoundingClientRect(); const b = Array.from(s.querySelectorAll('button.dse-init__portrait-toggle')).find((x) => { const r = x.getBoundingClientRect(); return r.top > sr.top + 100 && r.bottom < sr.bottom - 100; }); if (!b) return false; b.click(); return true; })()`);
					t.expect(clicked, '(a) Reading pane A: no visible portrait toggle');
					const m = await t.ev('window.__gs18rec');
					return await check('(a) another pane', B, before, m, /has_taken_turn: true/.test(t.read(rel)));
				} finally {
					await t.ev(`(() => { if (window.__gs18B) window.__gs18B.detach(); window.__gs18B = null; return true; })()`);
				}
			});
			// (b) a write that is not ours, the note open in one Live Preview pane: in-app, then on disk (file watcher).
			for (const [name, write] of [
				['(b1) external vault.process', () => t.edit(rel, `c.replace('  value: 1', '  value: 2')`)],
				['(b2) external write on disk', async () => fs.writeFileSync(path.join(vault, rel), FIXTURES[rel].replace('  value: 1', '  value: 2'))],
			]) {
				await phase(async () => {
					await openLP();
					const before = await park(A);
					await record(A);
					await write();
					const m = await t.ev('window.__gs18rec');
					return await check(name, A, before, m, t.read(rel).includes('  value: 2'));
				});
			}
			// (c) the Live Preview pane's own DSE write.
			await phase(async () => {
				await openLP();
				const before = await park(A);
				await record(A);
				const clicked = await t.ev(`(() => { const s = ${scrollerOf(A)}; const sr = s.getBoundingClientRect(); const b = Array.from(s.querySelectorAll('button.dse-init__portrait-toggle')).find((x) => { const r = x.getBoundingClientRect(); return r.top > sr.top + 100 && r.bottom < sr.bottom - 100; }); if (!b) return false; b.click(); return true; })()`);
				t.expect(clicked, '(c) Live Preview pane: no visible portrait toggle');
				const m = await t.ev('window.__gs18rec');
				return await check('(c) own write', A, before, m, /has_taken_turn: true/.test(t.read(rel)));
			});
			// (d) a late `set` transaction: pane B's setViewData is held back (forced, not timing luck), and a real wheel
			// on B lands in that gap, after `modify` captured B and before B's transaction. B must end where the wheel left it.
			await phase(async () => {
				await t.open(rel);
				await t.reset(rel);
				try {
					await t.ev(`(async () => { window.__gs18A = app.workspace.getMostRecentLeaf(); const b = app.workspace.getLeaf('split', 'vertical'); window.__gs18B = b; await b.setViewState({ type: 'markdown', state: Object.assign({ file: ${JSON.stringify(rel)} }, ${JSON.stringify(LP)}), active: false }); b.view.editor.setCursor({ line: 0, ch: 0 }); app.workspace.setActiveLeaf(window.__gs18A, { focus: true }); return true; })()`);
					await t.sleep(1500);
					await t.ev(`(() => { const s = ${rdScroller(A)}; const r = Array.from(s.querySelectorAll('${TRACKER}')).find((x) => x.isConnected); s.scrollTop = r.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop + 1500; return true; })()`);
					await park(B);
					const parkedSt = await t.ev(`${scrollerOf(B)}.scrollTop`);
					await t.ev(`(() => { window.__gs18go = null; const v = (${B}).view; const o = v.setViewData; v.setViewData = function (d, c) { v.setViewData = o; window.__gs18go = () => o.call(v, d, c); }; return true; })()`);
					const clicked = await t.ev(`(() => { const s = ${rdScroller(A)}; const sr = s.getBoundingClientRect(); const b = Array.from(s.querySelectorAll('button.dse-init__portrait-toggle')).find((x) => { const r = x.getBoundingClientRect(); return r.top > sr.top + 100 && r.bottom < sr.bottom - 100; }); if (!b) return false; b.click(); return true; })()`);
					t.expect(clicked, '(d) Reading pane A: no visible portrait toggle');
					// B's transaction is held back until released below, so the gap is as long as the wheel needs (the main thread is busy
					// with A's remount, so a timed gap would race the wheel). `modify` precedes `setViewData`: the capture is taken by now.
					await t.waitFor('typeof window.__gs18go === "function"', '(d) pane B reached setViewData');
					// the user wheels pane B up by 400px inside the gap
					const at = await t.ev(`(() => { const r = ${scrollerOf(B)}.getBoundingClientRect(); return { x: Math.round(r.left + r.width * 0.8), y: Math.round(r.top + r.height / 2) }; })()`);
					await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
					await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: -400 });
					await t.waitFor(`${scrollerOf(B)}.scrollTop < ${parkedSt - 100}`, '(d) the wheel reached pane B');
					await t.sleep(250);
					const before = await t.ev(`({ tl: ${topLine(B)}, wh: ${widgetH(B)}, sel: (${B}).view.editor.cm.state.selection.main.head, st: ${scrollerOf(B)}.scrollTop })`);
					t.expect(before.st < parkedSt - 100, `(d) the wheel did not move pane B: scrollTop ${parkedSt} -> ${before.st} (the phase cannot reach the late-transaction path)`);
					await record(B);
					await t.ev('(() => { window.__gs18go(); return true; })()'); // B's late `set` transaction
					const m = await t.ev('window.__gs18rec');
					return await check('(d) wheel before a late set', B, before, m, /has_taken_turn: true/.test(t.read(rel)));
				} finally {
					await t.ev(`(() => { if (window.__gs18go) window.__gs18go(); window.__gs18go = null; if (window.__gs18B) window.__gs18B.detach(); window.__gs18B = null; return true; })()`);
				}
			});
			// (e) one outside write that inserts a paragraph right at the fence's first line AND changes the tracker: the
			// diff is one replacement that starts at the old fence start, so the redrawn widget starts after the insertion.
			await phase(async () => {
				await openLP();
				const before = await park(A);
				await record(A);
				await t.edit(rel, `c.replace('\`\`\`ds-initiative\\n', 'INSERTED LINE.\\n\\n\`\`\`ds-initiative\\n').replace('  value: 1', '  value: 2')`);
				const m = await t.ev('window.__gs18rec');
				return await check('(e) insert above the fence + change', A, before, m, t.read(rel).includes('INSERTED LINE.') && t.read(rel).includes('  value: 2'), { lines: 2, drift: 60 });
			});
			await t.reset(rel);
			await t.open(rel); // back to Reading for the next scenario
			t.expect(fails.length === 0, fails.join(' | '));
			return out.join('; ');
		},
	},
	{
		// SC-492: with `experimental` + `authoringControls` on, the Edit pencil sits in the chrome panel INSIDE the clickable
		// stamina bar, so its click bubbled to the bar's handler and the Stamina modal opened on top of the edit form (seen
		// only in real Obsidian, SC-483 review INFO-1). The pencil must open the form alone - by a real mouse click, and by
		// Enter and Space on the focused button - while a real click on the bar itself still opens the Stamina modal.
		id: 'G-S32',
		async run(t) {
			const rel = 'Lifecycle/stamina.md';
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const BAR = '[data-dse-element="stamina-bar"]';
			const PENCIL = `${BAR} .dse-chrome button[aria-label="Edit Stamina bar"]`;
			const COLLAPSE = `${BAR} .dse-chrome button[data-dse-chrome-item="collapse"]`;
			const modals = () => t.ev(`Array.from(document.querySelectorAll('.modal-container .dse-modal')).map((m) => (m.querySelector('.dse-form__preview') ? 'form' : m.querySelector('.dse-sedit__apply-input') ? 'stamina' : 'other'))`);
			const closeModals = async (what) => {
				await t.key('Escape', 'Escape', 27);
				await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length === 0`, `${what}: the modal closed on Escape`);
			};
			// A real key press with its text, so the browser's own button activation (Enter on keydown, Space on keyup) runs.
			const press = async (key, code, vk, text) => {
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
			};
			// The chrome panel sits ABOVE the bar's cluster and is click-through until the block is hovered, so a pointer that
			// jumped straight onto it would find nothing there: like a person, move onto the bar first, then up to the pencil
			// in small steps.
			const hoverTo = async (target) => {
				const center = (sel) => t.ev(`(() => { const el = ${sel}; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
				const from = await center(`(${t.root(BAR)}).querySelector('.dse-stamina__cnums')`);
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y });
				await t.waitFor(`(() => { const b = ${t.root(target)}; return !!b && b.getBoundingClientRect().width > 0; })()`, `${target} is laid out`);
				const to = await center(t.root(target));
				for (let i = 1; i <= 8; i++) {
					await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 });
				}
				await t.waitFor(`getComputedStyle((${t.root(target)}).closest('.dse-chrome')).pointerEvents === 'auto'`, 'the chrome panel is revealed by the hover');
			};
			const m = await t.mark();
			await t.ev(`${prefs}.set('authoringControls', true)`);
			// Obsidian's own Notice stack (e.g. "Update available") sits over the top-right of the window, exactly where the
			// pencil is, and would take the pointer's hover: hide it for this scenario only (a Notice is still in the DOM).
			await t.ev(`(() => { const st = document.createElement('style'); st.id = 'lc-gs32-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); return true; })()`);
			try {
				await t.open(rel);
				await t.reset(rel);
				await t.waitFor(`!!(${t.root(BAR)})`, `${rel}: the stamina bar rendered`);
				t.expect(await t.ev(`!!(${t.root(PENCIL)})`), 'no Edit pencil in the chrome panel - authoringControls is not taking effect');
				t.expect(await t.ev(`!!(${t.root(BAR)}).querySelector('.dse-stamina--clickable')?.contains(${t.root(PENCIL)})`), 'the pencil is not inside the clickable bar - the scenario would be blind');

				// 1. A real mouse click on the pencil.
				await hoverTo(PENCIL);
				await t.realClick(t.root(PENCIL));
				await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length > 0`, 'a modal opened after the pencil click');
				await t.sleep(800); // a stray Stamina modal would have opened by now
				let open = await modals();
				t.expect(JSON.stringify(open) === '["form"]', `mouse click on the Edit pencil: expected only the edit form, got ${JSON.stringify(open)}`);
				await closeModals('mouse click');

				// 2. Enter and Space on the focused pencil (the browser turns each into a click with detail 0).
				for (const [name, key, code, vk, text] of [['Enter', 'Enter', 'Enter', 13, '\r'], ['Space', ' ', 'Space', 32, ' ']]) {
					await t.ev(`(${t.root(PENCIL)}).focus()`); // :focus-within reveals the panel, as for a Tab user
					t.expect(await t.ev(`document.activeElement === (${t.root(PENCIL)})`), `${name}: the pencil did not take focus`);
					await press(key, code, vk, text);
					await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length > 0`, `a modal opened after ${name} on the pencil`);
					await t.sleep(800);
					open = await modals();
					t.expect(JSON.stringify(open) === '["form"]', `${name} on the Edit pencil: expected only the edit form, got ${JSON.stringify(open)}`);
					await closeModals(name);
				}

				// 3. A real click on the bar itself still opens the Stamina modal (and only that).
				await t.realClick(`(${t.root(BAR)}).querySelector('.dse-stamina__cnums')`);
				await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length > 0`, 'a modal opened after a click on the bar');
				await t.sleep(400);
				open = await modals();
				t.expect(JSON.stringify(open) === '["stamina"]', `click on the bar: expected only the Stamina modal, got ${JSON.stringify(open)}`);
				await closeModals('bar click');

				// 4. The panel's collapse button is the same chrome (and ships without the experimental switch): it collapses the
				// block and nothing else.
				await hoverTo(COLLAPSE);
				await t.realClick(t.root(COLLAPSE));
				await t.waitFor(`(${t.root(BAR)}).hasAttribute('data-dse-collapsed')`, 'the block collapsed');
				await t.sleep(800);
				open = await modals();
				t.expect(open.length === 0, `click on the collapse button: expected no modal, got ${JSON.stringify(open)}`);
			} finally {
				await t.ev(`document.getElementById('lc-gs32-notice')?.remove()`);
				await t.ev(`${prefs}.set('authoringControls', false)`);
			}
			t.expect(t.read(rel) === FIXTURES[rel], `${rel} was written (nothing was applied, so it must be byte-identical): ${JSON.stringify(t.read(rel))}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return 'the Edit pencil opens only the edit form by real click, Enter and Space; the collapse button opens no modal; a real click on the bar still opens only the Stamina modal; the note is untouched';
		},
	},
	{
		// SC-498: the stamina bar opened on a mouse click only - no tab stop, Enter/Space did nothing. It is now one tab stop
		// (role=group, named "Edit Stamina: ..." and described with the key cue), Enter and Space open the Stamina modal like a click, and it shows the
		// shared focus ring when reached by keyboard. Real Tab / Enter / Space key events (CDP), as a person would press them.
		id: 'G-S36',
		async run(t) {
			const rel = 'Lifecycle/stamina-keyboard.md';
			const BAR = '[data-dse-element="stamina-bar"] .dse-stamina';
			const bar = t.root(BAR);
			const modals = () => t.ev(`Array.from(document.querySelectorAll('.modal-container .dse-modal')).map((m) => (m.querySelector('.dse-form__preview') ? 'form' : m.querySelector('.dse-sedit__apply-input') ? 'stamina' : 'other'))`);
			// Where the keyboard focus is, in words.
			const focusNow = () => t.ev(`(() => { const a = document.activeElement; if (!a) return 'none'; if (a === (${bar})) return 'bar'; return a.tagName.toLowerCase() + (a.className && typeof a.className === 'string' ? '.' + a.className.trim().split(/\\s+/).join('.') : ''); })()`);
			// A real key press with its text, so the browser's own default actions (Tab moves focus, Space scrolls) run.
			const press = async (key, code, vk, text) => {
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
			};
			const closeModal = async (what) => {
				await t.key('Escape', 'Escape', 27);
				await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length === 0`, `${what}: the modal closed on Escape`);
			};
			const m = await t.mark();
			await t.open(rel);
			await t.reset(rel);
			await t.waitFor(`!!(${bar})`, `${rel}: the stamina bar rendered`);
			t.expect(await t.ev(`!(${bar}).closest('[data-dse-element]').hasAttribute('data-dse-collapsed')`), `${rel}: the block is collapsed, so the bar cannot be a tab stop`);
			const facts = {};

			// 1. A real Tab from the start of the block reaches the bar: it is a tab stop, and it is exactly one.
			// The sequential-focus start point is a throwaway focusable placed just before the block (a selection or a blur leaves it
			// wherever the last interaction was, which made this flaky): a real Tab from there goes to the first tab stop after it.
			await t.ev(`(() => { const r = (${bar}).closest('[data-dse-element]'); let s = document.getElementById('lc-gs36-start'); if (!s) { s = document.createElement('span'); s.id = 'lc-gs36-start'; s.tabIndex = -1; r.parentElement.insertBefore(s, r); } s.focus(); return document.activeElement === s; })()`);
			let reached = '';
			for (let i = 0; i < 4 && reached !== 'bar'; i++) {
				await press('Tab', 'Tab', 9, undefined);
				reached = await focusNow();
				facts[`tab${i + 1}`] = reached;
			}
			t.expect(reached === 'bar', `a real Tab never reached the stamina bar (focus went: ${JSON.stringify(facts)})`);
			const ring = await t.ev(`(() => { const b = ${bar}; const cs = getComputedStyle(b); return { visible: b.matches(':focus-visible'), style: cs.outlineStyle, width: cs.outlineWidth, offset: cs.outlineOffset, role: b.getAttribute('role'), tab: b.getAttribute('tabindex'), name: b.getAttribute('aria-label'), desc: b.getAttribute('aria-description') }; })()`);
			t.expect(ring.visible && ring.style === 'solid' && ring.width === '2px' && ring.offset === '2px', `the Tab-focused bar shows no 2px solid kit ring: ${JSON.stringify(ring)}`);
			t.expect(ring.role === 'group' && ring.tab === '0' && /^Edit Stamina: 15 of 20, 5 temporary$/.test(ring.name) && ring.desc === 'Press Enter or Space to open the Stamina editor', `the bar's role/tabindex/name/description: ${JSON.stringify(ring)}`);
			t.expect((await modals()).length === 0, 'Tab alone opened a modal');
			facts.ring = `${ring.width} ${ring.style}, offset ${ring.offset}`;

			// 2. Enter and Space on the focused bar open the Stamina modal (and only that); Escape closes it and focus returns to the bar.
			for (const [name, key, code, vk, text] of [['Enter', 'Enter', 'Enter', 13, '\r'], ['Space', ' ', 'Space', 32, ' ']]) {
				t.expect((await focusNow()) === 'bar', `${name}: the bar does not hold focus before the press (${await focusNow()})`);
				await press(key, code, vk, text);
				await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length > 0`, `a modal opened after ${name} on the bar`);
				await t.sleep(600); // a doubled open (keydown + the click some browsers add on keyup) would be here by now
				const open = await modals();
				t.expect(JSON.stringify(open) === '["stamina"]', `${name} on the bar: expected exactly the Stamina modal, got ${JSON.stringify(open)}`);
				facts[`${name}-in-modal`] = await focusNow();
				await closeModal(name);
				await t.sleep(300);
				facts[`${name}-after-close`] = await focusNow();
				t.expect(facts[`${name}-after-close`] === 'bar', `${name}: after the modal closed, focus is on ${facts[`${name}-after-close`]}, not back on the bar`);
			}
			// The ring is still there after the modal round trip (Obsidian restores focus programmatically).
			facts.ringAfter = await t.ev(`(() => { const b = ${bar}; return getComputedStyle(b).outlineStyle + ' ' + b.matches(':focus-visible'); })()`);

			// 3. A real mouse click on the bar paints no ring (focus-visible, not focus), and still opens the modal. The bar is
			// blurred first (it still holds the keyboard focus from step 2, whose ring would otherwise stay), then the press and the
			// release are sent separately so the ring is read while the button is down, then again after Escape closes the modal. Whether the bar takes focus at all on a mouse press is recorded, not required.
			const ringShown = () => t.ev(`(() => { const b = ${bar}; return { focused: document.activeElement === b, visible: b.matches(':focus-visible'), outline: getComputedStyle(b).outlineStyle }; })()`);
			const noRing = (r) => !(r.visible && r.outline !== 'none');
			await t.ev(`(() => { document.activeElement?.blur?.(); return true; })()`);
			const at = await t.ev(`(() => { const el = (${bar}).querySelector('.dse-stamina__cnums'); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
			const pt = { x: at.x, y: at.y, button: 'left', clickCount: 1 };
			await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
			await t.cdp.call('Input.dispatchMouseEvent', { type: 'mousePressed', buttons: 1, ...pt });
			const down = await ringShown();
			facts.mouseDown = down.focused ? 'bar focused' : 'bar not focused (the element click shield, pipeline armClickShield, cancels the mousedown focus)';
			t.expect(noRing(down), `a mouse press on the bar draws the focus ring: ${JSON.stringify(down)}`);
			await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseReleased', buttons: 0, ...pt });
			await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length > 0`, 'a modal opened after a click on the bar');
			t.expect(JSON.stringify(await modals()) === '["stamina"]', 'a click on the bar: expected only the Stamina modal');
			await closeModal('click');
			await t.sleep(300);
			const back = await ringShown();
			facts.mouseClose = back.focused ? 'bar focused' : 'bar not focused';
			t.expect(noRing(back), `after a mouse-opened modal closes the bar draws the focus ring: ${JSON.stringify(back)}`);
			t.expect(t.read(rel) === FIXTURES[rel], `${rel} was written (nothing was applied, so it must be byte-identical): ${JSON.stringify(t.read(rel))}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return `a real Tab reaches the bar after ${JSON.stringify([facts.tab1, facts.tab2, facts.tab3, facts.tab4].filter(Boolean))} (ring ${facts.ring}); Enter and Space each open only the Stamina modal; focus: in modal ${facts['Enter-in-modal']}, after close ${facts['Enter-after-close']} / ${facts['Space-after-close']}; ring after round trip ${facts.ringAfter}; mouse: ${facts.mouseDown}, no ring while pressed and after close (${facts.mouseClose}); the note is untouched`;
		},
	},
	{
		// SC-487: Live Preview renders ```` ```ds-counter<U+200B> ```` as the block (it ends the name at the zero-width space; Reading view
		// shows plain code). "Pin to sidebar" there used to stamp an `_dse_anchor` into the note, then mount the "unavailable" card, and
		// lose every save made from the panel - because DSE read the block's type as `ds-counter<U+200B>`.
		id: 'G-S33',
		async run(t) {
			const rel = 'Lifecycle/zwsp.md';
			const OPEN = '```ds-counter' + ZWSP;
			const PREFIX = `# zwsp\n\nTOP\n\n${OPEN}\n`;
			const SUFFIX = '\n```\n\nBELOW\n';
			t.expect(t.read(rel) === FIXTURES[rel] && t.read(rel).includes(Buffer.from([0xe2, 0x80, 0x8b]).toString('utf8')), 'the fixture is not on disk with the zero-width space after the name');
			await enterMode(t, rel, LC_MODES[1], '[data-dse-element="counter"]');
			const m = await t.mark();
			const pinBtn = `Array.from(${LC_MODES[1][2](LC_LEAF)}.querySelectorAll('[data-dse-element="counter"]')).filter((x) => x.isConnected)[0]?.querySelector('[data-dse-chrome-item="pin"]')`;
			t.expect(await t.ev(`!!(${pinBtn})`), 'Live Preview: the block has no "Pin to sidebar" item');
			// SC-383: pin Math.random to an id YAML cannot read as a number (as G-S10 does).
			await t.ev(`(() => { window.__lcRandom = Math.random; Math.random = () => 0xabcdef / 0x1000000; return true; })()`);
			try {
				await t.ev(`(${pinBtn}).click()`);
				const t0 = Date.now();
				while (!t.read(rel).includes('_dse_anchor:')) {
					if (Date.now() - t0 > 15000) throw t.fail(`timed out waiting for the anchor stamp; disk is ${JSON.stringify(t.read(rel))}`);
					await sleep(100);
				}
			} finally {
				await t.ev(`(() => { if (window.__lcRandom) Math.random = window.__lcRandom; delete window.__lcRandom; return true; })()`);
			}
			const stamped = /_dse_anchor: ([^\n]+)\n/.exec(t.read(rel))?.[1];
			t.expect(!!stamped, `no _dse_anchor line stamped: ${JSON.stringify(t.read(rel))}`);
			// the panel mounts the counter (not the "unavailable" card) and holds the anchor that is on disk
			const panelCounter = `Array.from((app.workspace.getLeavesOfType('dse-sidebar')[0]?.view.containerEl ?? document.createElement('div')).querySelectorAll('[data-dse-element="counter"]')).find((x) => x.isConnected)`;
			await t.waitFor(`!!(${panelCounter})`, 'the counter mounted in the sidebar panel');
			t.expect(await t.ev(`!document.querySelector('[data-dse-sidebar-unavailable]')`), 'the sidebar panel shows the "unavailable" card');
			const held = await t.ev(`app.workspace.getLeavesOfType('dse-sidebar')[0].view.getState().panels.map((p) => p.anchorId)`);
			t.expect(held.length === 1 && held[0] === stamped, `the panel holds ${JSON.stringify(held)} but disk has anchor ${JSON.stringify(stamped)}`);
			// a write made from the panel lands in the note
			await t.ev(`(${panelCounter}).querySelector('button[aria-label^="Increase"]').click()`);
			const t1 = Date.now();
			while (!t.read(rel).includes('current_value: 11')) {
				if (Date.now() - t1 > 15000) throw t.fail(`timed out waiting for the panel write; disk is ${JSON.stringify(t.read(rel))}`);
				await sleep(100);
			}
			await t.sleep(600);
			const text = t.read(rel);
			t.expect(text.startsWith(PREFIX) && text.endsWith(SUFFIX), `the opening line (zero-width space included) or the text outside the block changed: ${JSON.stringify(text)}`);
			t.expect(/_dse_anchor: [A-Za-z0-9_-]+\n```/.test(text), `the anchor did not survive the panel write: ${JSON.stringify(text)}`);
			t.expect(text.split('_dse_anchor:').length === 2, `more than one anchor line: ${JSON.stringify(text)}`);
			t.expect((await t.noticesSince(m)).length === 0, `a Notice appeared: ${JSON.stringify(await t.noticesSince(m))}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			await t.ev(`(async () => { for (const l of app.workspace.getLeavesOfType('dse-sidebar')) l.detach(); })()`);
			await t.reset(rel);
			return 'Live Preview "Pin to sidebar" on a ds-counter fence with a zero-width space after the name: the anchor is stamped, the panel mounts the counter (not the unavailable card), a panel write lands; the opening line (zero-width space included) and the text above and below are byte-identical; no Notice';
		},
	},
	{
		// SC-509: the block edit form's Save wrote the note but the card kept its old content until the note was reopened. Every
		// host write got a view-adoption claim ticket, so Obsidian's rebuild of the section adopted the OLD view (old root, old
		// model) - and the sidebar swallowed the change as its own echo. Only the view's own persist is adopted/swallowed now.
		// Real hover + click on the pencil and on Save; the proof is the card's text, the claim count (must not move) and the old
		// tagged root (must be gone, so the card was really redrawn).
		id: 'G-S40',
		async run(t) {
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const m = await t.mark();
			const { waitText, waitDisk, FORM, SAVE, clickPencil, waitFormOpen, pinToSidebar } = formKit(t);
			// Pencil -> edit one thing -> Save, all by the real path. `edit` = { raw: [from, to] } or { field: [nameRe source, value] }.
			const formSave = async (label, rootExpr, edit) => {
				await clickPencil(label, rootExpr);
				await waitFormOpen(label);
				if (edit.raw) {
					const ok = await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace(${JSON.stringify(edit.raw[0])}, ${JSON.stringify(edit.raw[1])}); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
					t.expect(ok, `${label}: the form has no raw box`);
				} else {
					const ok = await t.ev(`(() => { const re = new RegExp(${JSON.stringify(edit.field[0])}, 'i'); const item = Array.from(${FORM}.querySelectorAll('.setting-item')).find((s) => re.test(s.querySelector('.setting-item-name')?.textContent ?? '')); const inp = item?.querySelector('input'); if (!inp) return Array.from(${FORM}.querySelectorAll('.setting-item-name')).map((n) => n.textContent).join('|'); inp.value = ${JSON.stringify(edit.field[1])}; inp.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
					t.expect(ok === true, `${label}: no form field matching /${edit.field[0]}/; fields: ${ok}`);
				}
				await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${label}: Save is enabled`);
				await t.realClick(SAVE);
				await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, `${label}: the form closed after Save`);
			};
			// Obsidian's Notice stack sits where the pencil is; hide it for this scenario only (a Notice is still recorded).
			await t.ev(`(() => { const st = document.createElement('style'); st.id = 'lc-gs40-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			const facts = [];
			try {
				// 1. Reading view: the form's Save redraws the card (raw box twice, typed field once).
				for (const [rel, sel, edit, oldT, newT, name] of [
					['Lifecycle/form-save-montage.md', '[data-dse-element="montage"]', { raw: ['The Heist', 'Other Job'] }, 'The Heist', 'Other Job', 'montage'],
					['Lifecycle/form-save-counter.md', '[data-dse-element="counter"]', { raw: ['Health', 'Wounds'] }, 'Health', 'Wounds', 'counter'],
					['Lifecycle/form-save-stamina.md', '[data-dse-element="stamina-bar"]', { field: ['^current stamina', '7'] }, '15/20', '7/20', 'stamina bar'],
				]) {
					await t.open(rel);
					await t.reset(rel);
					const root = t.root(sel);
					await t.waitFor(`!!(${root})`, `${name}: rendered`);
					t.expect((await waitText(root, oldT, name)).includes(oldT), `${name}: the fixture does not show ${oldT}`);
					await t.tag(sel, 'gs40');
					const before = await t.stats();
					await formSave(name, root, edit);
					const swap = edit.raw ?? ['current_stamina: 15', `current_stamina: ${edit.field[1]}`];
					await waitDisk(rel, swap[1], name);
					const card = await waitText(root, newT, name);
					await sleep(500); // a late adoption would have put the old root back by now
					const after = await t.stats();
					t.expect(!card.includes(oldT), `${name}: the card shows both the old and the new content: ${JSON.stringify(card.slice(0, 80))}`);
					t.expect(!(await t.sameRoot(sel, 'gs40')), `${name}: the old card root is still on screen - the card was not redrawn (adopted)`);
					t.expect(after.claims === before.claims, `${name}: the form's write was claimed by the old view (claims ${before.claims} -> ${after.claims})`);
					t.expect(await t.ev(`(${root}).textContent.includes(${JSON.stringify(newT)})`), `${name}: the card lost the new content`);
					// The whole note: the fixture with only the edited value changed (ABOVE / BELOW, the fences and every other line byte for byte).
					t.expect(t.read(rel) === FIXTURES[rel].replace(swap[0], swap[1]), `${name}: the note differs from the fixture beyond the edited value: ${JSON.stringify(t.read(rel))}`);
					facts.push(`${name}: ${oldT} -> ${newT}`);
				}

				// 2. Control: an in-card click is still the view's own write; the rebuild adopts the SAME root (claims +1).
				{
					const rel = 'Lifecycle/counter.md';
					await t.open(rel);
					await t.reset(rel);
					await t.waitFor(`!!(${t.root('[data-dse-element="counter"]')})`, 'control: rendered');
					await t.tag('[data-dse-element="counter"]', 'gs40c');
					const before = await t.stats();
					await t.clickIncrease(0);
					await waitDisk(rel, 'current_value: 11', 'control');
					await sleep(1000);
					const after = await t.stats();
					t.expect(await t.sameRoot('[data-dse-element="counter"]', 'gs40c'), 'control: an in-card click no longer adopts the same root (the harness cannot tell a redraw from an adoption)');
					t.expect(after.claims === before.claims + 1, `control: expected exactly one claim for the in-card click (claims ${before.claims} -> ${after.claims})`);
					facts.push('control: in-card Increase adopted the same root, one claim');
				}

				// 3. The sidebar: pin, then Save from the PANEL's pencil; the panel (and the note's own card) show the new content.
				{
					const rel = 'Lifecycle/form-save-sidebar.md';
					const sel = '[data-dse-element="montage"]';
					await t.open(rel);
					await t.reset(rel);
					const { stampedNote, panelRoot } = await pinToSidebar(rel, sel);
					await waitText(panelRoot, 'The Heist', 'sidebar');
					await formSave('sidebar', panelRoot, { raw: ['The Heist', 'Other Job'] });
					await waitDisk(rel, 'title: Other Job', 'sidebar');
					const card = await waitText(panelRoot, 'Other Job', 'sidebar panel');
					t.expect(!card.includes('The Heist'), `sidebar: the panel shows both the old and the new content: ${JSON.stringify(card.slice(0, 80))}`);
					const noteCard = await waitText(t.root(sel), 'Other Job', 'sidebar: the note card');
					t.expect(!noteCard.includes('The Heist'), 'sidebar: the note card kept the old content');
					t.expect(/_dse_anchor: [A-Za-z0-9_-]+/.test(t.read(rel)), `sidebar: the anchor did not survive the form's Save: ${JSON.stringify(t.read(rel))}`);
					// The whole note: what the pin left, with only the edited value changed (anchor line, ABOVE / BELOW and the fences included).
					t.expect(t.read(rel) === stampedNote.replace('title: The Heist', 'title: Other Job'), `sidebar: the note differs from the pinned note beyond the edited value: ${JSON.stringify(t.read(rel))}`);
					facts.push('sidebar: The Heist -> Other Job in the panel and the note card');
				}
			} finally {
				await t.ev(`(async () => { for (const l of app.workspace.getLeavesOfType('dse-sidebar')) l.detach(); })()`);
				await t.ev(`document.getElementById('lc-gs40-notice')?.remove()`);
				await t.ev(`${prefs}.set('authoringControls', false)`);
			}
			t.expect((await t.noticesSince(m)).length === 0, `a Notice appeared: ${JSON.stringify(await t.noticesSince(m))}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return `the form's Save redraws the card by real hover and click - ${facts.join('; ')}; claims did not move for a form write; no Notice, no page error`;
		},
	},
	{
		// SC-519: a card's in-card write waits out a ~400 ms debounce before it reaches the note. The block edit form read the
		// block's body when it opened, so a form opened inside that window started from the body BEFORE the click and its Save
		// wrote that body back: the click was lost without a message. (The sidebar form was worse: it always started from the
		// body the panel was first built from.) Now opening the form writes the pending edit first.
		// Staying inside the window is not left to timing: the plugin's own 400 ms debounce timer is HELD at a hook (captured, not
		// scheduled), so the click's write stays pending for as long as the real mouse needs to reach the pencil. Anti-vacuity:
		// the note file still holds the OLD value when the pencil is clicked. Opening the form flushes the held timer through
		// clearTimeout, so the held list is empty afterwards; a build that does not flush leaves the write held, and the
		// scenario drops it at the end.
		id: 'G-S45',
		async run(t) {
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const m = await t.mark();
			const kit = formKit(t);
			const valueOf = (rootExpr) => t.ev(`(${rootExpr})?.querySelector('.dse-counter__value')?.value ?? '<no counter>'`);
			const rawBody = () => t.ev(`${kit.FORM}?.querySelector('textarea.dse-form__raw')?.value ?? '<no raw box>'`);
			const holdOn = () =>
				t.ev(`(() => { const w = window; const h = { held: [], next: -1, set: w.setTimeout, clear: w.clearTimeout }; w.__lcHold = h;
					w.setTimeout = function (fn, delay, ...args) { if (delay === 400 && new Error().stack.includes('draw-steel-elements')) { const id = h.next--; h.held.push({ id, fn, args }); return id; } return h.set.call(w, fn, delay, ...args); };
					w.clearTimeout = function (id) { const i = h.held.findIndex((x) => x.id === id); if (i >= 0) { h.held.splice(i, 1); return undefined; } return h.clear.call(w, id); };
					return true; })()`);
			const heldCount = () => t.ev(`window.__lcHold ? window.__lcHold.held.length : -1`);
			const holdOff = () => t.ev(`(() => { const h = window.__lcHold; if (!h) return 0; window.setTimeout = h.set; window.clearTimeout = h.clear; const n = h.held.length; delete window.__lcHold; return n; })()`);
			/** The block's text with its fence body cut out, for "the note outside the block is untouched". */
			const outsideBlock = (text) => text.replace(/```ds-counter\n[\s\S]*?\n```/, '<block>');
			// Obsidian's Notice stack sits where the pencil is; hide it for this scenario only (a Notice is still recorded).
			await t.ev(`(() => { const st = document.createElement('style'); st.id = 'lc-gs45-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			const facts = [];
			try {
				// One phase = a counter in `rootExpr`, the note `rel`: Increase (held write) -> pencil -> form -> Save unchanged.
				const phase = async (name, rel, rootExpr, noteOutsideExpected, openedBy) => {
					t.expect((await valueOf(rootExpr)) === '3', `${name}: the fixture counter does not read 3: ${await valueOf(rootExpr)}`);
					await holdOn();
					await t.realClick(`(${rootExpr}).querySelector('button[aria-label^="Increase"]')`);
					await t.waitFor(`(${rootExpr}).querySelector('.dse-counter__value').value === '4'`, `${name}: the card shows 4 after the click`);
					t.expect((await heldCount()) === 1, `${name}: expected the click's write to be held (1 debounce timer), found ${await heldCount()}`);
					// Anti-vacuity: inside the debounce, the note still holds the old value.
					const atPencil = t.read(rel);
					t.expect(atPencil.includes('current_value: 3') && !atPencil.includes('current_value: 4'), `${name}: the note already changed before the pencil click (not inside the debounce): ${JSON.stringify(atPencil)}`);
					await kit.clickPencil(name, rootExpr);
					await kit.waitFormOpen(name);
					const rawAtOpen = await rawBody();
					const heldAtOpen = await heldCount();
					await kit.clickSave(name); // Save, nothing changed
					await kit.waitDisk(rel, 'current_value: 4', `${name} (the click was lost: the form started from ${JSON.stringify(rawAtOpen.slice(0, 120))})`);
					const note = t.read(rel);
					t.expect(!note.includes('current_value: 3'), `${name}: the note holds both values: ${JSON.stringify(note)}`);
					t.expect(/current_value: 4/.test(rawAtOpen), `${name}: the form opened with the body from before the click: ${JSON.stringify(rawAtOpen)}`);
					t.expect(heldAtOpen === 0, `${name}: the write was still held when the form opened (${heldAtOpen}) - opening the form did not write it`);
					t.expect(outsideBlock(note) === noteOutsideExpected(note), `${name}: the note outside the block changed: ${JSON.stringify(note)}`);
					await t.waitFor(`(${rootExpr})?.querySelector('.dse-counter__value')?.value === '4'`, `${name}: the card shows 4 after Save`);
					facts.push(`${name}: ${openedBy}`);
				};

				// 1. Reading view.
				{
					const rel = 'Lifecycle/form-stale-counter.md';
					const sel = '[data-dse-element="counter"]';
					await t.open(rel);
					await t.reset(rel);
					const root = t.root(sel);
					await t.waitFor(`!!(${root})`, 'Reading view: rendered');
					await t.tag(sel, 'gs45');
					const before = await t.stats();
					await phase('Reading view', rel, root, () => outsideBlock(FIXTURES[rel]), 'Increase, pencil inside the debounce, Save unchanged -> 4 kept');
					const after = await t.stats();
					// The flush was the view's own write, so Obsidian's rebuild of the section adopted the live view: one claim, same card root.
					// The unchanged Save then wrote the same bytes (Obsidian skips a no-op write), so nothing rebuilt it again.
					t.expect(after.claims === before.claims + 1, `Reading view: expected exactly one claim (the view's own flushed write); claims ${before.claims} -> ${after.claims}`);
					t.expect(await t.sameRoot(sel, 'gs45'), 'Reading view: the flushed write did not adopt the live card (it was redrawn)');
					t.expect((await valueOf(root)) === '4', 'Reading view: the card does not show 4');
				}
				t.expect((await holdOff()) === 0, 'Reading view: a debounce timer was still held when the phase ended');

				// 2. The sidebar: pin, then the same through the PANEL's pencil.
				{
					const rel = 'Lifecycle/form-stale-sidebar.md';
					const sel = '[data-dse-element="counter"]';
					await t.open(rel);
					await t.reset(rel);
					const { stampedNote, panelRoot } = await kit.pinToSidebar(rel, sel);
					await phase('Sidebar', rel, panelRoot, (note) => outsideBlock(stampedNote), 'Increase in the panel, pencil inside the debounce, Save unchanged -> 4 kept');
					t.expect(/_dse_anchor: [A-Za-z0-9_-]+/.test(t.read(rel)), `Sidebar: the anchor did not survive the form's Save: ${JSON.stringify(t.read(rel))}`);
					t.expect(outsideBlock(t.read(rel)) === outsideBlock(stampedNote), 'Sidebar: the note outside the block changed');
				}
			} finally {
				const dropped = await holdOff(); // a build that did not flush leaves its write held; drop it, never fire it
				await t.ev(`(async () => { for (const l of app.workspace.getLeavesOfType('dse-sidebar')) l.detach(); })()`);
				await t.ev(`document.getElementById('lc-gs45-notice')?.remove()`);
				await t.ev(`${prefs}.set('authoringControls', false)`);
				if (dropped) facts.push(`(dropped ${dropped} held write(s) at cleanup)`);
			}
			t.expect((await t.noticesSince(m)).length === 0, `a Notice appeared: ${JSON.stringify(await t.noticesSince(m))}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return `opening the block edit form flushes a pending in-card write first (the debounce timer held, the note still old when the pencil was clicked): ${facts.join('; ')}; the note outside the block untouched; no Notice, no page error`;
		},
	},
	{
		// SC-502: in Live Preview the chrome panel sits ABOVE the block, outside the box of the CodeMirror widget Obsidian draws the block
		// in, and Obsidian clips that widget (`contain: paint !important` on `.cm-content > [contenteditable=false]` since 1.15.0, and
		// `overflow: hidden` on `.cm-embed-block:hover` always). So the panel was never painted and a click at a button's centre went to
		// the editor line above: nothing opened, and the cursor jumped there (measured: elementFromPoint = `div.cm-line.cm-active`).
		// REAL mouse events (CDP press + release at the button's centre), never `.click()`. Three parts: (1) the stamina bar - the Edit
		// pencil opens only the edit form and leaves the cursor alone, Collapse collapses; (2) a click where the panel is HIDDEN still
		// reaches the editor line above (the fix must not leave an invisible shield there); (3) counter and statblock: every panel
		// button's centre hit-tests to that button, and a real Collapse click collapses. (r2) Collapsed, Expand and Obsidian's `</>` button no longer
		// overlap: a real click on Expand expands, a real click on `</>` still enters the source; and moving straight up across `</>` to
		// Collapse keeps the panel revealed.
		id: 'G-S44',
		async run(t) {
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const LP = LC_MODES[1];
			const cursorLine = () => t.ev(`app.workspace.getMostRecentLeaf().view.editor.getCursor().line`);
			const setCursor = (line) => t.ev(`app.workspace.getMostRecentLeaf().view.editor.setCursor({ line: ${line}, ch: 0 })`);
			const modals = () => t.ev(`Array.from(document.querySelectorAll('.modal-container .dse-modal')).map((m) => (m.querySelector('.dse-form__preview') ? 'form' : m.querySelector('.dse-sedit__apply-input') ? 'stamina' : 'other'))`);
			const closeModals = async (what) => {
				await t.key('Escape', 'Escape', 27);
				await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length === 0`, `${what}: the modal closed on Escape`);
			};
			const center = (sel) => t.ev(`(() => { const el = ${sel}; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
			const mouse = (type, x, y, extra = {}) => t.cdp.call('Input.dispatchMouseEvent', { type, x, y, ...extra });
			// What a real press + release at a point does (no scrolling, no hover first).
			const pressAt = async ({ x, y }) => {
				await mouse('mouseMoved', x, y);
				await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 });
				await mouse('mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1 });
			};
			// The block's root in Live Preview, scrolled so there is room above it for the panel.
			const rootOf = () => `Array.from(app.workspace.getMostRecentLeaf().view.containerEl.querySelectorAll('.markdown-source-view [data-dse-element]')).find((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]'))`;
			const panelOf = () => `(${rootOf()}).querySelector('.dse-chrome')`;
			const buttonsOf = () => `Array.from((${panelOf()}).querySelectorAll('button'))`;
			const hitOk = (btnExpr) => t.ev(`(() => { const b = ${btnExpr}; const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { ok: !!hit && (hit === b || b.contains(hit)), hit: hit ? hit.tagName.toLowerCase() + '.' + String(hit.className).trim().split(/\\s+/).slice(0, 3).join('.') : null }; })()`);
			const scrollToRoot = async () => {
				await t.ev(`(() => { const r = ${rootOf()}; r.scrollIntoView({ block: 'start' }); const sc = r.closest('.cm-scroller'); if (sc) sc.scrollTop = Math.max(0, sc.scrollTop - 220); return true; })()`);
				await t.sleep(300);
			};
			// A person moves the pointer onto the block, then up onto the panel: the panel is click-through until the block is hovered.
			const hoverTo = async (btnExpr) => {
				await scrollToRoot();
				const root = await t.ev(`(() => { const b = (${rootOf()}).getBoundingClientRect(); return { x: b.left + Math.min(b.width / 2, 300), y: b.top + Math.min(b.height / 2, 60) }; })()`);
				await mouse('mouseMoved', root.x - 40, root.y + 4);
				await mouse('mouseMoved', root.x, root.y);
				await t.waitFor(`getComputedStyle(${panelOf()}).pointerEvents === 'auto'`, 'the chrome panel is revealed by the hover');
				const to = await center(btnExpr);
				// Sideways inside the block until under the button, then STRAIGHT UP onto it. For Collapse (the rightmost button) that path
				// crosses Obsidian's own `</>` edit-block button at the block's top right, which is not inside the block's root: the panel must
				// stay revealed over it (SC-502 r2).
				await mouse('mouseMoved', to.x, root.y);
				for (let i = 1; i <= 8; i++) await mouse('mouseMoved', to.x, root.y + ((to.y - root.y) * i) / 8);
				// Not fatal here: a panel clipped by its widget loses the hover on the way up, and the hit-test assertions below say so.
				await t.sleep(150);
				return to;
			};
			const m = await t.mark();
			await t.ev(`${prefs}.set('authoringControls', true)`);
			await t.ev(`(() => { const st = document.createElement('style'); st.id = 'lc-gs44-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); return true; })()`);
			const facts = [];
			try {
				// ---- 1. stamina bar: pencil and Collapse by a real click
				let rel = 'Lifecycle/stamina-lp.md';
				const SB = '[data-dse-element="stamina-bar"]';
				await enterMode(t, rel, LP, SB);
				const ABOVE_LINE = 2;
				const PARKED = 9;
				const PENCIL = `(${rootOf()}).querySelector('.dse-chrome button[aria-label="Edit Stamina bar"]')`;
				const COLLAPSE = `(${rootOf()}).querySelector('.dse-chrome button[data-dse-chrome-item="collapse"]')`;
				t.expect(await t.ev(`!!(${PENCIL})`), 'no Edit pencil in the chrome panel - authoringControls is not taking effect');
				await setCursor(PARKED);
				await t.sleep(300);
				t.expect((await cursorLine()) === PARKED, 'the cursor did not park on the last line');

				// line above is the ACTIVE line (the ticket's `div.cm-line.cm-active` case): every button's centre must hit-test to the button
				await setCursor(ABOVE_LINE);
				await t.sleep(300);
				await hoverTo(PENCIL);
				for (const [i, label] of ['pencil', 'pin', 'collapse'].entries()) {
					const h = await hitOk(`(${buttonsOf()})[${i}]`);
					t.expect(h.ok, `line above active: elementFromPoint at the ${label} button's centre is ${h.hit}, not the button (panel revealed: ${await t.ev(`getComputedStyle(${panelOf()}).pointerEvents === 'auto'`)})`);
				}
				facts.push('active line above: every button centre hit-tests to its button');
				await setCursor(PARKED);
				await t.sleep(300);

				const pencilAt = await hoverTo(PENCIL);
				t.expect((await hitOk(PENCIL)).ok, `the pencil's centre hit-tests to ${(await hitOk(PENCIL)).hit}, not the pencil`);
				await pressAt(pencilAt);
				await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length > 0`, 'a modal opened after a real click on the Edit pencil (in Live Preview the click fell through to the editor line above)');
				await t.sleep(800); // a stray Stamina modal would have opened by now
				t.expect(JSON.stringify(await modals()) === '["form"]', `real click on the Edit pencil: expected only the edit form, got ${JSON.stringify(await modals())}`);
				t.expect((await cursorLine()) === PARKED, `the Edit pencil click moved the editor cursor to line ${await cursorLine()}`);
				await closeModals('pencil');
				facts.push('Edit pencil: only the edit form, cursor unmoved');

				const collapseAt = await hoverTo(COLLAPSE);
				await pressAt(collapseAt);
				await t.waitFor(`(() => { const r = ${rootOf()}; return !!r && r.hasAttribute('data-dse-collapsed'); })()`, 'the block collapsed after a real click on Collapse');
				await t.sleep(500);
				t.expect((await modals()).length === 0, `Collapse opened a modal: ${JSON.stringify(await modals())}`);
				t.expect((await cursorLine()) === PARKED, `the Collapse click moved the editor cursor to line ${await cursorLine()}`);
				facts.push('Collapse: collapsed, cursor unmoved');
				// The collapsed one-liner: Obsidian's own `</>` edit-block button sits at its top right, over where Expand used to be. A real click on
				// `</>` still enters the block's source (the cursor moves into the fence), and a real click on Expand expands the block.
				const HOST = `(${rootOf()}).closest('.cm-embed-block').querySelector('.edit-block-button')`;
				const EXPAND = `(${rootOf()}).querySelector('[data-dse-control="chrome.expand"]')`;
				const isCollapsed = (want) => `(() => { const r = ${rootOf()}; return !!r && r.hasAttribute('data-dse-collapsed') === ${want}; })()`;
				await scrollToRoot();
				const over = await center(`(${rootOf()})`);
				await mouse('mouseMoved', over.x, over.y); // the host button shows while the block is hovered
				await t.waitFor(`!!(${HOST}) && getComputedStyle(${HOST}).display !== 'none'`, "Obsidian's `</>` button on the collapsed block");
				t.expect((await hitOk(EXPAND)).ok, `collapsed: elementFromPoint at the Expand button's centre is ${(await hitOk(EXPAND)).hit}, not the button (Obsidian's \`</>\` covers it)`);
				t.expect((await hitOk(HOST)).ok, `collapsed: elementFromPoint at the \`</>\` button's centre is ${(await hitOk(HOST)).hit}, not the button`);
				const exp = await t.ev(`(() => { const e = (${EXPAND}).getBoundingClientRect(), h = (${HOST}).getBoundingClientRect(); return { overlap: Math.min(e.right, h.right) - Math.max(e.left, h.left) }; })()`);
				t.expect(exp.overlap <= 0, `collapsed: the Expand button overlaps Obsidian's \`</>\` button by ${exp.overlap}px`);
				await pressAt(await center(HOST));
				await t.sleep(500);
				const inFence = await cursorLine();
				t.expect(inFence > ABOVE_LINE && inFence < PARKED - 1, `a real click on \`</>\` did not enter the block's source: cursor is on line ${inFence}`);
				facts.push('collapsed: `</>` still enters the source');
				await setCursor(PARKED);
				await t.waitFor(`!!(${rootOf()}) && !!(${EXPAND})`, 'the collapsed block is drawn again after the cursor left it');
				await scrollToRoot();
				await pressAt(await center(EXPAND));
				await t.waitFor(isCollapsed(false), 'the block expanded after a real click on Expand (Obsidian\'s `</>` button covers it in Live Preview)');
				t.expect((await cursorLine()) === PARKED, `the Expand click moved the editor cursor to line ${await cursorLine()}`);
				facts.push('Expand: expands by a real click, cursor unmoved');
				// Collapse again, this time straight up from below across `</>` (the panel must stay revealed on the way), then expand by a real click
				const collapseAt2 = await hoverTo(COLLAPSE);
				t.expect((await hitOk(COLLAPSE)).ok, `straight up across \`</>\`: the Collapse button's centre hit-tests to ${(await hitOk(COLLAPSE)).hit} (panel revealed: ${await t.ev(`getComputedStyle(${panelOf()}).pointerEvents === 'auto'`)})`);
				await pressAt(collapseAt2);
				await t.waitFor(isCollapsed(true), 'the block collapsed after a real click on Collapse reached by moving straight up');
				facts.push('Collapse reached straight up across `</>`');
				await t.sleep(300);
				await pressAt(await center(EXPAND));
				await t.waitFor(isCollapsed(false), 'the block expanded again by a real click');

				// ---- 2. a click where the panel is HIDDEN reaches the editor line above
				await scrollToRoot();
				await t.ev(`document.activeElement?.blur?.()`); // a closed modal hands focus back to the pencil, and :focus-within would keep the panel revealed
				await mouse('mouseMoved', 300, 900); // far away: not over the block, so the panel is not revealed
				await t.sleep(250);
				const target = await center(PENCIL);
				t.expect((await t.ev(`getComputedStyle(${panelOf()}).pointerEvents`)) === 'none', 'the panel is still revealed with the pointer away from the block');
				const hidden = await t.ev(`(() => { const e = document.elementFromPoint(${target.x}, ${target.y}); return e ? e.className : null; })()`);
				t.expect(/cm-line/.test(String(hidden)), `hidden panel: elementFromPoint at the pencil's place is ${hidden}, not the editor line above`);
				await pressAt(target);
				await t.sleep(300);
				t.expect((await cursorLine()) === ABOVE_LINE, `a click where the hidden panel would be did not reach the editor line above: cursor is on line ${await cursorLine()}, wanted ${ABOVE_LINE}`);
				facts.push('hidden panel: the click lands on the editor line above');
				t.expect(t.read(rel) === FIXTURES[rel], `${rel} was written: ${JSON.stringify(t.read(rel))}`);

				// ---- 3. counter and statblock: every panel button is reachable, and a real Collapse click collapses
				const heightFails = t.problems(); // every block is checked before the first failure is reported
				for (const [rel2, sel, name] of [['Lifecycle/counter-lp.md', '[data-dse-element="counter"]', 'counter'], ['Lifecycle/feature-lp.md', '[data-dse-element="feature"]', 'feature'], ['Lifecycle/statblock-lp.md', '[data-dse-element="statblock"]', 'statblock']]) {
					await enterMode(t, rel2, LP, sel);
					const parked = FIXTURES[rel2].split('\n').length - 2; // the last text line, below the fence (its length differs per fixture)
					await setCursor(parked);
					await t.sleep(300);
					const COL = `(${rootOf()}).querySelector('.dse-chrome button[data-dse-chrome-item="collapse"]')`;
					// The widget must keep its block formatting context: the block root's own vertical margins (feature 24px, statblock 8px)
					// stay INSIDE it. If they collapse out, CodeMirror measures the widget's border box and undercounts the block (48px for a
					// feature card), which makes Live Preview jump while scrolling and mis-land clicks. CodeMirror's height for the widget must equal
					// the on-screen gap between the line above and the line below, and the widget must start where the line above ends.
					await t.waitFor(`!!(${rootOf()}) && !!(${rootOf()}).closest('.cm-embed-block')?.previousElementSibling && !!(${rootOf()}).closest('.cm-embed-block')?.nextElementSibling`, `${name}: the block is drawn as a widget between two lines`);
					const geo = await t.ev(`(() => { const w = (${rootOf()}).closest('.cm-embed-block'); const cm = app.workspace.getMostRecentLeaf().view.editor.cm; const prev = w.previousElementSibling.getBoundingClientRect(), next = w.nextElementSibling.getBoundingClientRect(), wr = w.getBoundingClientRect(); return { cmHeight: cm.lineBlockAt(cm.posAtDOM(w)).height, gap: next.top - prev.bottom, widgetTopOffset: wr.top - prev.bottom, widgetHeight: wr.height }; })()`);
					if (Math.abs(geo.cmHeight - geo.gap) >= 1) heightFails.push(`${name}: CodeMirror's height for the widget is ${geo.cmHeight}px but the block takes ${geo.gap}px on screen (the block's margins escape the widget)`);
					if (Math.abs(geo.widgetTopOffset) >= 1) heightFails.push(`${name}: the widget starts ${geo.widgetTopOffset}px below the line above (its margins escape the widget)`);
					const at = await hoverTo(COL);
					const n = await t.ev(`(${buttonsOf()}).length`);
					t.expect(n >= 2, `${name}: the chrome panel has ${n} buttons`);
					for (let i = 0; i < n; i++) {
						const h = await hitOk(`(${buttonsOf()})[${i}]`);
						const label = await t.ev(`(${buttonsOf()})[${i}].getAttribute('aria-label') || (${buttonsOf()})[${i}].getAttribute('data-dse-chrome-item')`);
						t.expect(h.ok, `${name}: elementFromPoint at the centre of "${label}" is ${h.hit}, not the button`);
					}
					await pressAt(at);
					await t.waitFor(`(() => { const r = ${rootOf()}; return !!r && r.hasAttribute('data-dse-collapsed'); })()`, `${name}: a real click on Collapse collapsed the block`);
					t.expect((await cursorLine()) === parked, `${name}: the Collapse click moved the editor cursor to line ${await cursorLine()}`);
					await t.sleep(300);
					await pressAt(await center(`(${rootOf()}).querySelector('[data-dse-control="chrome.expand"]')`));
					await t.waitFor(`(() => { const r = ${rootOf()}; return !!r && !r.hasAttribute('data-dse-collapsed'); })()`, `${name}: expanded again`);
					t.expect(t.read(rel2) === FIXTURES[rel2], `${rel2} was written: ${JSON.stringify(t.read(rel2))}`);
					facts.push(`${name}: height map = screen, ${n} buttons reachable, Collapse collapses, Expand expands`);
				}
				t.expect(heightFails.length === 0, heightFails.join(' | '));
			} finally {
				await t.ev(`document.getElementById('lc-gs44-notice')?.remove()`);
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.open('Lifecycle/other.md');
			}
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return `Live Preview, real mouse: ${facts.join('; ')}; no page errors`;
		},
	},
	{
		// SC-479: a tracker in note B embedded (`![[embtracker]]`) in note A, open in Reading view and parked at its END
		// (the embed's bottom and the text under it in view). A write to B redraws only the embed; inside that task the
		// embed's own sizer collapses (never seen in a frame) and A's scrollTop went 2887 -> 0 on stock 7046eb0 and c2758a2 (scroll
		// anchoring inside the collapsing embed; the passive clamp alone ends at 2375). The fix pins A's scroller as a
		// HOST pin (its sizer, plus scroll anchoring off on the host's EMBEDS - not on the scroller) from the `modify` event,
		// and the writer pin inside an embed reaches A's scroller. Phases: (a) in-app vault.process of B, (b) a write on disk via the file watcher,
		// (c) the embed's own DSE write with view adoption OFF (adoption keeps the writer's DOM, so only a miss redraws
		// it - G-S8's reason), (d) a second Reading pane showing B writes it (A a bystander), (e) a tall host parked BELOW the embed
		// and a write that adds a hero (the embed grows): nothing moves on screen - with anchoring switched off on the whole scroller
		// the visible text jumped by the embed's height change (r3 HIGH-1: 110 px), (f) a reader parked INSIDE a tall embed
		// (tracker + text under it), the viewport below the tracker, and a write that adds a hero: nothing moves on screen - the
		// embed anchoring stop applied unconditionally excluded the paragraph anchoring needed there and moved the text 110 px
		// (r5 MEDIUM-1), so the stop is gated by where the reader is. Per phase (a)-(d) on A: the write
		// landed; a tracker is drawn in the embed; anti-vacuity - the embedded tracker was redrawn (a fresh root) and A
		// was parked at its end; `data-dse-scroll-pin` was on A's scroller when the embedded tracker was replaced;
		// scrollTop identical in every frame through the pin's release + 10 frames; the pin was seen released. Every
		// phase runs even after one fails. No timed delay decides an outcome: the recorder starts before each write
		// and samples every frame until the pin is released, wherever Obsidian's redraw lands inside that window (it never
		// has to win a race), and the sleeps only let the parked scroll position settle, as in G-S15.
		id: 'G-S42',
		async run(t) {
			const host = 'Lifecycle/embhost.md';
			const rel = 'Lifecycle/embtracker.md';
			const A = 'window.__gs42A';
			const B = 'window.__gs42B';
			const scrollerOf = (leaf) => `(${leaf}).view.containerEl.querySelector('.markdown-reading-view > .markdown-preview-view')`;
			const embRoot = `Array.from(${scrollerOf(A)}.querySelectorAll('.internal-embed ${TRACKER}')).find((x) => x.isConnected)`;
			const park = async () => {
				await t.waitFor(`!!(${embRoot})`, 'the embedded tracker is drawn in the host');
				for (let i = 0; i < 3; i++) {
					await t.ev(`(() => { const s = ${scrollerOf(A)}; s.scrollTop = s.scrollHeight; return true; })()`);
					await t.sleep(450);
				}
				await t.ev(`(() => { ${embRoot}.__lcTag = 'gs42'; return true; })()`);
			};
			// Per frame: A's scrollTop; a MutationObserver notes whether the pin was on A's scroller when the tagged
			// embedded tracker left the document. Resolves on window.__gs42rec once the pin was released + 10 frames
			// (cap: first sighting + 4500 ms, 12 s; 5 s with no pin: the pin is released when the redraw is over, or by its backstop - PIN_TTL_MS
			// 2500 ms + 30 painted frames - when nothing is redrawn; SC-472).
			const record = () => t.ev(`(() => { window.__gs42rec = new Promise((resolve) => { const s = ${scrollerOf(A)}; const st0 = s.scrollTop; const max0 = s.scrollHeight - s.clientHeight; const tagged = Array.from(s.querySelectorAll('${TRACKER}')).find((x) => x.__lcTag === 'gs42'); const samples = []; let stMin = st0; let pinAtRedraw = null; let pinFrames = 0; let pinSeen = false; let pinOnAt = 0; let released = false; let goneFrames = 0; const onScroll = () => { stMin = Math.min(stMin, s.scrollTop); }; s.addEventListener('scroll', onScroll); const mo = new MutationObserver(() => { if (pinAtRedraw === null && tagged && !tagged.isConnected) pinAtRedraw = s.hasAttribute('data-dse-scroll-pin'); }); mo.observe(s, { childList: true, subtree: true }); const t0 = performance.now(); const tick = () => { samples.push(s.scrollTop); if (s.hasAttribute('data-dse-scroll-pin')) { pinFrames++; if (!pinSeen) pinOnAt = performance.now() - t0; pinSeen = true; released = false; goneFrames = 0; } else if (pinSeen) { released = true; goneFrames++; } if (goneFrames < 10 && performance.now() - t0 < (pinSeen ? Math.min(pinOnAt + 4500, 12000) : 5000)) requestAnimationFrame(tick); else { mo.disconnect(); s.removeEventListener('scroll', onScroll); resolve({ st0, max0, tagged: !!tagged, frames: samples.length, stMin: Math.min(stMin, ...samples), stMax: Math.max(...samples), pinAtRedraw, pinFrames, released, ms: Math.round(performance.now() - t0) }); } }; requestAnimationFrame(tick); }); return true; })()`);
			const check = async (phase, m, landed) => {
				t.expect(landed, `${phase}: the write did not land`);
				t.expect(await t.ev(`!!(${embRoot})`), `${phase}: no tracker is drawn in the embed after the write`);
				t.expect(m.tagged && !(await t.ev(`Array.from(${scrollerOf(A)}.querySelectorAll('${TRACKER}')).some((x) => x.isConnected && x.__lcTag === 'gs42')`)), `${phase}: the embedded tracker was not redrawn - the phase cannot reach the jump`);
				t.expect(m.st0 > 0 && m.st0 >= m.max0 - 1, `${phase}: the host was not parked at its end (scrollTop ${m.st0} of max ${m.max0}) - not the geometry that jumps`);
				t.expect(m.pinAtRedraw === true, `${phase}: data-dse-scroll-pin was not on the host's scroller when the embedded tracker was redrawn (pin frames ${m.pinFrames}, scrollTop min ${m.stMin} of start ${m.st0})`);
				t.expect(m.stMin === m.st0 && m.stMax === m.st0, `${phase}: the host's scrollTop moved: start ${m.st0} min ${m.stMin} max ${m.stMax} (pin present at the redraw ${m.pinAtRedraw})`);
				t.expect(m.released, `${phase}: the pin was never seen released within ${m.ms}ms (pin frames ${m.pinFrames})`);
				return `${phase}: host held at ${m.st0} over ${m.frames} frames, pinned ${m.pinFrames} frames`;
			};
			const out = [];
			const fails = t.problems();
			const phase = async (fn) => {
				try {
					out.push(await fn());
				} catch (e) {
					fails.push(e instanceof Error ? e.message : String(e));
				}
			};
			const openHost = async (hostRel = host) => {
				await t.open(hostRel);
				await t.ev(`(() => { window.__gs42A = app.workspace.getMostRecentLeaf(); return true; })()`);
			};
			const clickVisible = (scope, scroller) => t.ev(`(() => { const s = ${scroller}; const sr = s.getBoundingClientRect(); const all = Array.from((${scope}).querySelectorAll('button.dse-init__portrait-toggle')); const b = all.find((x) => { const r = x.getBoundingClientRect(); return r.top > sr.top && r.bottom < sr.bottom; }); if (!b) return 'none of ' + all.length + ' toggles in view; tops ' + all.slice(-3).map((x) => Math.round(x.getBoundingClientRect().top - sr.top)).join(',') + ' of a ' + Math.round(sr.height) + 'px scroller'; b.click(); return true; })()`);
			await t.reset(rel);
			let value = 1;
			// (a) / (b) a write that is not ours.
			for (const [name, write] of [
				['(a) external vault.process', (v) => t.edit(rel, `c.replace(/ {2}value: \\d+/, '  value: ${v}')`)],
				['(b) external write on disk', async (v) => fs.writeFileSync(path.join(vault, rel), t.read(rel).replace(/ {2}value: \d+/, `  value: ${v}`))],
			]) {
				await phase(async () => {
					await openHost();
					await park();
					await record();
					value++;
					await write(value);
					const m = await t.ev('window.__gs42rec');
					return await check(name, m, t.read(rel).includes(`  value: ${value}`));
				});
			}
			// (c) the embed's own DSE write, adoption off (a miss redraws the writer). Before the split-pane phase: a narrower pane
			// leaves the embed's inner sizer with a stale, taller min-height afterwards (blank space under the tracker).
			await phase(async () => {
				const prevEnabled = await t.ev(`${t.reg}.enabled`);
				try {
					await t.ev(`${t.reg}.enabled = false`);
					await openHost();
					await park();
					const before = t.read(rel);
					await record();
					const cd = await clickVisible(embRoot, scrollerOf(A));
					t.expect(cd === true, `(c) own write: no visible portrait toggle in the embedded tracker: ${cd}`);
					const m = await t.ev('window.__gs42rec');
					return await check('(c) the embed\'s own write, adoption off', m, t.read(rel) !== before);
				} finally {
					await t.ev(`${t.reg}.enabled = ${JSON.stringify(prevEnabled)}`);
				}
			});
			// (d) a second Reading pane showing B makes a DSE write; A is a bystander.
			await phase(async () => {
				await openHost();
				try {
					await t.ev(`(async () => { const b = app.workspace.getLeaf('split', 'vertical'); window.__gs42B = b; await b.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'preview' }, active: false }); app.workspace.setActiveLeaf(window.__gs42A, { focus: true }); return true; })()`);
					await t.waitFor(`!!(${t.root(TRACKER, B)})`, '(d) the tracker is drawn in the second pane');
					for (let i = 0; i < 3; i++) {
						await t.ev(`(() => { const s = ${scrollerOf(B)}; const r = ${t.root(TRACKER, B)}; s.scrollTop = r.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop + 1500; return true; })()`);
						await t.sleep(450);
					}
					await park();
					const before = t.read(rel);
					await record();
					const cc = await clickVisible(t.root(TRACKER, B), scrollerOf(B));
					t.expect(cc === true, `(d) second pane: no visible portrait toggle in the pane showing B: ${cc}`);
					const m = await t.ev('window.__gs42rec');
					return await check('(d) another pane', m, t.read(rel) !== before);
				} finally {
					await t.ev(`(() => { if (window.__gs42B) window.__gs42B.detach(); window.__gs42B = null; return true; })()`);
				}
			});
			// (e) a tall host parked BELOW the embed; a write that adds a hero makes the embed taller. Chrome compensates the height
			// change above the viewport (scrollTop moves, the text does not) unless anchoring is off for the whole scroller. The first
			// fully visible paragraph's on-screen top is sampled every frame from before the write.
			await phase(async () => {
				await t.reset(rel);
				await openHost('Lifecycle/embhosttall.md');
				const scroller = scrollerOf(A);
				const embedEl = `(${embRoot}).closest('.internal-embed')`;
				// the embed is virtualised: scroll down until it is drawn
				await t.ev(`(() => { ${scroller}.scrollTop = 0; return true; })()`);
				for (let i = 0; i < 60 && !(await t.ev(`!!(${embRoot})`)); i++) {
					await t.ev(`(() => { const s = ${scroller}; s.scrollTop += Math.round(s.clientHeight * 0.6); return true; })()`);
					await t.sleep(200);
				}
				await t.waitFor(`!!(${embRoot})`, '(e) the embedded tracker is drawn in the tall host');
				const diag = [];
				for (let i = 0; i < 3; i++) {
					diag.push(await t.ev(`(() => { const s = ${scroller}; const root = ${embRoot}; if (!root) return 'embed gone: scrollTop ' + Math.round(s.scrollTop) + ' of ' + Math.round(s.scrollHeight); const e = root.closest('.internal-embed'); s.scrollTop = e.getBoundingClientRect().bottom - s.getBoundingClientRect().top + s.scrollTop + 100; return 'scrollTop -> ' + Math.round(s.scrollTop) + ' of ' + Math.round(s.scrollHeight) + ', embed ' + Math.round(e.getBoundingClientRect().height) + ' px'; })()`));
					await t.sleep(450);
				}
				t.expect(await t.ev(`!!(${embRoot})`), `(e) the embedded tracker left the document while parking below it: ${diag.join(' | ')}`);
				await t.ev(`(() => { ${embRoot}.__lcTag = 'gs42'; return true; })()`);
				await t.ev(`(() => { window.__gs42rec = new Promise((resolve) => { const s = ${scroller}; const top = (el) => (el && el.isConnected ? Math.round(el.getBoundingClientRect().top - s.getBoundingClientRect().top) : null); const sr0 = s.getBoundingClientRect(); const ref = Array.from(s.querySelectorAll(':scope > .markdown-preview-sizer > div > p')).find((p) => { const r = p.getBoundingClientRect(); return r.top >= sr0.top && r.bottom <= sr0.bottom; }); const emb = ${embedEl}; const tagged = Array.from(s.querySelectorAll('${TRACKER}')).find((x) => x.__lcTag === 'gs42'); const ref0 = top(ref); const h0 = Math.round(emb.getBoundingClientRect().height); const st0 = s.scrollTop; const embBottom0 = Math.round(emb.getBoundingClientRect().bottom - sr0.top); const refs = []; let hEnd = h0; let pinAtRedraw = null; let pinFrames = 0; let pinSeen = false; let pinOnAt = 0; let goneFrames = 0; let released = false; let stEnd = st0; const mo = new MutationObserver(() => { if (pinAtRedraw === null && tagged && !tagged.isConnected) pinAtRedraw = s.hasAttribute('data-dse-scroll-pin'); }); mo.observe(s, { childList: true, subtree: true }); const t0 = performance.now(); const tick = () => { refs.push(top(ref)); hEnd = Math.round(emb.getBoundingClientRect().height); stEnd = s.scrollTop; if (s.hasAttribute('data-dse-scroll-pin')) { pinFrames++; if (!pinSeen) pinOnAt = performance.now() - t0; pinSeen = true; released = false; goneFrames = 0; } else if (pinSeen) { released = true; goneFrames++; } if (goneFrames < 10 && performance.now() - t0 < (pinSeen ? Math.min(pinOnAt + 4500, 12000) : 5000)) requestAnimationFrame(tick); else { mo.disconnect(); const seen = refs.filter((x) => x !== null); resolve({ ref0, refMin: seen.length ? Math.min(...seen) : null, refMax: seen.length ? Math.max(...seen) : null, refLost: refs.some((x) => x === null), h0, hEnd, st0, stEnd, embBottom0, tagged: !!tagged, pinAtRedraw, pinFrames, released, frames: refs.length, ms: Math.round(performance.now() - t0) }); } }; requestAnimationFrame(tick); }); return true; })()`);
				const newName = `Added ${Date.now() % 100000}`;
				await t.edit(rel, `c.replace('enemy_groups: []', ${JSON.stringify(`  - name: "${newName}"\n    max_stamina: 30\nenemy_groups: []`)})`);
				const m = await t.ev('window.__gs42rec');
				t.expect(t.read(rel).includes(newName), '(e) the write did not land');
				t.expect(await t.ev(`!!(${embRoot})`), '(e) no tracker is drawn in the embed after the write');
				t.expect(m.tagged && !(await t.ev(`Array.from(${scroller}.querySelectorAll('${TRACKER}')).some((x) => x.isConnected && x.__lcTag === 'gs42')`)), '(e) the embedded tracker was not redrawn - the phase cannot reach the shift');
				t.expect(m.ref0 !== null && m.embBottom0 < 0, `(e) the host was not parked below the embed (embed bottom ${m.embBottom0} px from the scroller top, reference ${m.ref0}) - not the geometry that shifts`);
				t.expect(m.hEnd - m.h0 >= 50, `(e) the embed did not grow (${m.h0} -> ${m.hEnd} px) - the phase cannot reach the shift`);
				t.expect(m.pinAtRedraw === true, `(e) data-dse-scroll-pin was not on the host's scroller when the embedded tracker was redrawn (pin frames ${m.pinFrames})`);
				t.expect(!m.refLost && m.refMin === m.ref0 && m.refMax === m.ref0, `(e) the text on screen moved: the first visible paragraph was at ${m.ref0} px from the scroller top, then min ${m.refMin} max ${m.refMax}${m.refLost ? ' (and left the document)' : ''}; embed ${m.h0} -> ${m.hEnd} px, scrollTop ${m.st0} -> ${m.stEnd}`);
				t.expect(m.released, `(e) the pin was never seen released within ${m.ms}ms (pin frames ${m.pinFrames})`);
				return `(e) tall host below the embed: text held at ${m.ref0} px over ${m.frames} frames while the embed grew ${m.h0} -> ${m.hEnd} px (scrollTop ${m.st0} -> ${m.stEnd}), pinned ${m.pinFrames} frames`;
			});
			// (f) the viewport INSIDE a tall embed, 150 px below its tracker (the embed's own text on screen); a write that adds a hero makes the
			// embed taller. Chrome compensates with a paragraph inside the embed as the anchor, so the text stays put and scrollTop moves; an
			// anchoring stop that excludes the whole embed holds scrollTop and the text moves by the row. The reference is the first fully visible
			// embed paragraph, found by its text in every frame (the embed's paragraphs may be rebuilt), sampled from before the write.
			await phase(async () => {
				const relLong = 'Lifecycle/embtrackerlong.md';
				await t.reset(relLong);
				await openHost('Lifecycle/embhostinside.md');
				const scroller = scrollerOf(A);
				await t.ev(`(() => { ${scroller}.scrollTop = 0; return true; })()`);
				for (let i = 0; i < 60 && !(await t.ev(`!!(${embRoot})`)); i++) {
					await t.ev(`(() => { const s = ${scroller}; s.scrollTop += Math.round(s.clientHeight * 0.6); return true; })()`);
					await t.sleep(200);
				}
				await t.waitFor(`(() => { const r = ${embRoot}; return !!r && r.querySelectorAll('button.dse-init__portrait-toggle').length === 20; })()`, '(f) the embed shows the 20-hero fixture');
				const diag = [];
				for (let i = 0; i < 3; i++) {
					diag.push(await t.ev(`(() => { const s = ${scroller}; const root = ${embRoot}; if (!root) return 'tracker gone: scrollTop ' + Math.round(s.scrollTop) + ' of ' + Math.round(s.scrollHeight); s.scrollTop = root.getBoundingClientRect().bottom - s.getBoundingClientRect().top + s.scrollTop + 150; return 'scrollTop -> ' + Math.round(s.scrollTop) + ' of ' + Math.round(s.scrollHeight); })()`));
					await t.sleep(450);
				}
				t.expect(await t.ev(`!!(${embRoot})`), `(f) the embedded tracker left the document while parking inside the embed: ${diag.join(' | ')}`);
				await t.ev(`(() => { ${embRoot}.__lcTag = 'gs42'; return true; })()`);
				await t.ev(`(() => { window.__gs42rec = new Promise((resolve) => { const s = ${scroller}; const rel = (el) => el.getBoundingClientRect().top - s.getBoundingClientRect().top; const sr0 = s.getBoundingClientRect(); const cand = Array.from(s.querySelectorAll('p')).find((p) => { const r = p.getBoundingClientRect(); return /I-POST/.test(p.textContent) && r.top >= sr0.top && r.bottom <= sr0.bottom; }); const txt = cand ? cand.textContent : null; const find = () => Array.from(s.querySelectorAll('p')).find((x) => x.isConnected && x.textContent === txt) || null; const top = () => { const el = txt ? find() : null; return el ? Math.round(rel(el)) : null; }; const root = ${embRoot}; const emb = root.closest('.internal-embed'); const tagged = Array.from(s.querySelectorAll('${TRACKER}')).find((x) => x.__lcTag === 'gs42'); const ref0 = top(); const h0 = Math.round(emb.getBoundingClientRect().height); const embTop0 = Math.round(rel(emb)); const embBottom0 = Math.round(emb.getBoundingClientRect().bottom - sr0.top); const rootBottom0 = Math.round(root.getBoundingClientRect().bottom - sr0.top); const st0 = s.scrollTop; const refs = []; let hEnd = h0; let stEnd = st0; let pinAtRedraw = null; let pinFrames = 0; let pinSeen = false; let pinOnAt = 0; let goneFrames = 0; let released = false; const mo = new MutationObserver(() => { if (pinAtRedraw === null && tagged && !tagged.isConnected) pinAtRedraw = s.hasAttribute('data-dse-scroll-pin'); }); mo.observe(s, { childList: true, subtree: true }); const t0 = performance.now(); const tick = () => { refs.push(top()); hEnd = Math.round(emb.getBoundingClientRect().height); stEnd = s.scrollTop; if (s.hasAttribute('data-dse-scroll-pin')) { pinFrames++; if (!pinSeen) pinOnAt = performance.now() - t0; pinSeen = true; released = false; goneFrames = 0; } else if (pinSeen) { released = true; goneFrames++; } if (goneFrames < 10 && performance.now() - t0 < (pinSeen ? Math.min(pinOnAt + 4500, 12000) : 5000)) requestAnimationFrame(tick); else { mo.disconnect(); const seen = refs.filter((x) => x !== null); resolve({ txt, ref0, refMin: seen.length ? Math.min(...seen) : null, refMax: seen.length ? Math.max(...seen) : null, refLost: refs.some((x) => x === null), h0, hEnd, st0, stEnd, embTop0, embBottom0, rootBottom0, tagged: !!tagged, pinAtRedraw, pinFrames, released, frames: refs.length, ms: Math.round(performance.now() - t0) }); } }; requestAnimationFrame(tick); }); return true; })()`);
				const newName = `Added ${Date.now() % 100000}`;
				await t.edit(relLong, `c.replace('enemy_groups: []', ${JSON.stringify(`  - name: "${newName}"\n    max_stamina: 30\nenemy_groups: []`)})`);
				const m = await t.ev('window.__gs42rec');
				t.expect(t.read(relLong).includes(newName), '(f) the write did not land');
				t.expect(await t.ev(`!!(${embRoot})`), '(f) no tracker is drawn in the embed after the write');
				t.expect(m.tagged && !(await t.ev(`Array.from(${scroller}.querySelectorAll('${TRACKER}')).some((x) => x.isConnected && x.__lcTag === 'gs42')`)), '(f) the embedded tracker was not redrawn - the phase cannot reach the shift');
				t.expect(!!m.txt && m.embTop0 < 0 && m.embBottom0 > 0 && m.rootBottom0 < 0, `(f) the reader was not parked inside the embed below its tracker (embed ${m.embTop0}..${m.embBottom0}, tracker bottom ${m.rootBottom0} from the scroller top, reference "${m.txt}") - not the geometry that shifts`);
				t.expect(m.hEnd - m.h0 >= 50, `(f) the embed did not grow (${m.h0} -> ${m.hEnd} px) - the phase cannot reach the shift`);
				t.expect(m.pinAtRedraw === true, `(f) data-dse-scroll-pin was not on the host's scroller when the embedded tracker was redrawn (pin frames ${m.pinFrames})`);
				t.expect(!m.refLost && m.refMin === m.ref0 && m.refMax === m.ref0, `(f) the text on screen moved: "${m.txt}" was at ${m.ref0} px from the scroller top, then min ${m.refMin} max ${m.refMax}${m.refLost ? ' (and left the document)' : ''}; embed ${m.h0} -> ${m.hEnd} px, scrollTop ${m.st0} -> ${m.stEnd}`);
				t.expect(m.released, `(f) the pin was never seen released within ${m.ms}ms (pin frames ${m.pinFrames})`);
				return `(f) inside the embed below its tracker: text held at ${m.ref0} px over ${m.frames} frames while the embed grew ${m.h0} -> ${m.hEnd} px (scrollTop ${m.st0} -> ${m.stEnd}), pinned ${m.pinFrames} frames`;
			});
			await t.reset(rel);
			await t.reset('Lifecycle/embtrackerlong.md');
			t.expect(fails.length === 0, fails.join(' | '));
			return out.join('; ');
		},
	},
	{
		// SC-518: SC-509 made the block edit form's Save redraw the card, so the root that held the Edit pencil is gone when the
		// form closes and Obsidian's focus return lands on a detached node: keyboard focus fell to <body>. Now the redrawn card's Edit
		// pencil takes focus once (the same hand-off SC-505 built for Pin), with the keyboard ring after a keyboard-opened form and
		// no ring after a mouse one. Real keys throughout (CDP): Tab to the pencil, Enter, change a field, Enter on Save.
		// Every phase records where focus ended up BEFORE asserting, so a failing build prints the whole picture, not the first miss.
		id: 'G-S50',
		async run(t) {
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const m = await t.mark();
			const kit = formKit(t);
			const { waitText, waitDisk, FORM, SAVE, hoverTo, waitFormOpen, pinToSidebar } = kit;
			const CANCEL = `Array.from(document.querySelectorAll('.modal-container .dse-modal button')).find((b) => b.getAttribute('aria-label') === 'Cancel')`;
			const press = async (key, code, vk, text) => {
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
			};
			const PENCIL = (rootExpr) => `(${rootExpr}).querySelector('.dse-chrome button[data-dse-chrome-item="edit"]')`;
			/** Tab (a real key) from just before the block until the Edit pencil holds focus; script focus only if Tab never gets there. */
			const reachPencil = async (label, rootExpr) => {
				await t.ev(`(() => { const r = ${rootExpr}; document.getElementById('lc-gs50-start')?.remove(); const s = document.createElement('span'); s.id = 'lc-gs50-start'; s.tabIndex = -1; r.parentElement.insertBefore(s, r); s.focus(); return document.activeElement === s; })()`);
				let how = '';
				for (let i = 1; i <= 8 && !how; i++) {
					await press('Tab', 'Tab', 9, undefined);
					if (await t.ev(`document.activeElement === ${PENCIL(rootExpr)}`)) how = `Tab x${i}`;
				}
				await t.ev(`document.getElementById('lc-gs50-start')?.remove()`);
				if (!how) {
					await t.ev(`${PENCIL(rootExpr)}.focus({ focusVisible: true })`);
					how = 'script focus (Tab never reached it)';
				}
				t.expect(await t.ev(`document.activeElement === ${PENCIL(rootExpr)}`), `${label}: the Edit pencil does not hold focus`);
				return how;
			};
			const edit = async (label, e) => {
				if (e.raw) {
					const ok = await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace(${JSON.stringify(e.raw[0])}, ${JSON.stringify(e.raw[1])}); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
					t.expect(ok, `${label}: the form has no raw box`);
				} else {
					const ok = await t.ev(`(() => { const re = new RegExp(${JSON.stringify(e.field[0])}, 'i'); const item = Array.from(${FORM}.querySelectorAll('.setting-item')).find((s) => re.test(s.querySelector('.setting-item-name')?.textContent ?? '')); const inp = item?.querySelector('input'); if (!inp) return false; inp.value = ${JSON.stringify(e.field[1])}; inp.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
					t.expect(ok, `${label}: no form field matching /${e.field[0]}/`);
				}
				await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${label}: Save is enabled`);
			};
			const formClosed = (label) => t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, `${label}: the form closed`);
			/** Where focus is, relative to the card as it is NOW (rootExpr is evaluated fresh). */
			const probe = (rootExpr) =>
				t.ev(`(() => { const a = document.activeElement; const root = ${rootExpr}; const pencil = root ? root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"]') : null;
					return { active: a ? a.tagName.toLowerCase() + (a.getAttribute('aria-label') ? '[' + a.getAttribute('aria-label') + ']' : '') : 'none', body: a === document.body, pencil: !!pencil && a === pencil, inRoot: !!root && !!a && root.contains(a),
						oldGone: !window.__gs50Old || !window.__gs50Old.isConnected, oldPencilGone: !window.__gs50OldPencil || !window.__gs50OldPencil.isConnected, ring: !!a && a.matches(':focus-visible') && getComputedStyle(a).outlineStyle !== 'none' }; })()`);
			const tagOld = (rootExpr) => t.ev(`(() => { window.__gs50Old = ${rootExpr}; window.__gs50OldPencil = ${PENCIL(rootExpr)}; return !!window.__gs50Old && !!window.__gs50OldPencil; })()`);
			const outcomes = [];
			const problems = t.problems();
			/** Keyboard open, change one thing, keyboard Save; then wait for the card to show it and for the rebuilds to settle. */
			// `mode`: 'fresh' (default) the card gets a new root and a new pencil; 'sidebar' the panel redraws the card into the same root (only the chrome
			// panel and its pencil are new); 'twin' Obsidian keeps the OLD section of the edited block and moves it to its identical twin's place without a
			// processor call (SC-481 redraws that element from the twin's own block, so the old root and pencil are gone from the document there too) and
			// the new ones are the upper card's. The mode only skips the old-pencil check. `wholeNote` null: the caller checks the note.
			const keyboardSave = async (label, rootExpr, e, newText, rel, want, wholeNote = FIXTURES[rel].replace(want[0], want[1]), mode = 'fresh', scrollEl = null) => {
				await tagOld(rootExpr);
				const how = await reachPencil(label, rootExpr);
				// The reading position (scrollTop and the card's top edge on screen), read with the pencil focused and again after the rebuilds settled.
				const place = () => (scrollEl ? t.ev(`(() => ({ st: (${scrollEl}).scrollTop, top: (${rootExpr}).getBoundingClientRect().top }))()`) : null);
				const place0 = await place();
				await press('Enter', 'Enter', 13, '\r');
				await waitFormOpen(label);
				await edit(label, e);
				await t.ev(`${SAVE}.focus({ focusVisible: true })`);
				await press('Enter', 'Enter', 13, '\r');
				await formClosed(label);
				await waitText(rootExpr, newText, label);
				const early = await probe(rootExpr);
				await t.sleep(1500); // the several rebuilds a write can cause have all happened by now
				const late = await probe(rootExpr);
				const place1 = await place();
				await waitDisk(rel, want[1], label);
				const moved = place0 && (Math.abs(place1.st - place0.st) > 1 || Math.abs(place1.top - place0.top) > 1);
				outcomes.push({ label, input: 'keyboard', pencil: how, early: early.active, late, scroll: place0 ? `scrollTop ${place0.st}->${place1.st}, card top ${place0.top.toFixed(1)}->${place1.top.toFixed(1)}` : undefined });
				if (moved) problems.push(`${label}: the reading position moved (scrollTop ${place0.st} -> ${place1.st}, card top ${place0.top.toFixed(1)} -> ${place1.top.toFixed(1)})`);
				if (!late.pencil) problems.push(`${label}: focus is on ${late.active}${late.body ? ' (<body>)' : ''}, not the redrawn card's Edit pencil (early read: ${early.active})`);
				if (mode === 'fresh' && !late.oldGone) problems.push(`${label}: the old card root is still in the document - the card was not redrawn`);
				if (mode !== 'twin' && !late.oldPencilGone) problems.push(`${label}: the old Edit pencil is still in the document - the card was not redrawn`);
				if (late.pencil && !late.ring) problems.push(`${label}: the pencil has focus but no keyboard focus ring`);
				if (wholeNote !== null) t.expect(t.read(rel) === wholeNote, `${label}: the note differs from the original beyond the edited value: ${JSON.stringify(t.read(rel))}`);
			};
			await t.ev(`(() => { const st = document.createElement('style'); st.id = 'lc-gs50-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			try {
				// 1. Reading view, keyboard: a raw-box form (montage) and a typed-field form (stamina bar).
				for (const [rel, sel, e, oldT, newT, want, name] of [
					['Lifecycle/form-save-montage.md', '[data-dse-element="montage"]', { raw: ['The Heist', 'Other Job'] }, 'The Heist', 'Other Job', ['title: The Heist', 'title: Other Job'], 'montage'],
					['Lifecycle/form-save-stamina.md', '[data-dse-element="stamina-bar"]', { field: ['^current stamina', '7'] }, '15/20', '7/20', ['current_stamina: 15', 'current_stamina: 7'], 'stamina bar'],
				]) {
					await t.open(rel);
					await t.reset(rel);
					const root = t.root(sel);
					await t.waitFor(`!!(${root})`, `${name}: rendered`);
					await waitText(root, oldT, name);
					await keyboardSave(`Reading view ${name}`, root, e, newT, rel, want);
				}

				// 2. Reading view, mouse: a pointer press never focuses the chrome pencil, so focus stays where it was (<body> here, as before SC-509); the hover panel hides again.
				{
					const rel = 'Lifecycle/form-save-montage.md';
					const sel = '[data-dse-element="montage"]';
					await t.open(rel);
					await t.reset(rel);
					const root = t.root(sel);
					await t.waitFor(`!!(${root})`, 'mouse: rendered');
					await waitText(root, 'The Heist', 'mouse');
					await tagOld(root);
					await t.ev(`(() => { document.activeElement?.blur?.(); return true; })()`);
					await hoverTo(root, PENCIL(root));
					await t.realClick(PENCIL(root));
					await waitFormOpen('mouse');
					await edit('mouse', { raw: ['The Heist', 'Other Job'] });
					await t.realClick(SAVE);
					await formClosed('mouse');
					await waitText(root, 'Other Job', 'mouse');
					const early = await probe(root);
					await t.sleep(1500);
					// The pointer leaves the card: the hover panel hides again unless something inside the card holds focus (:focus-within).
					await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 });
					await t.sleep(400);
					const late = await probe(root);
					const panel = await t.ev(`(() => { const p = (${root}).querySelector('.dse-chrome'); const cs = getComputedStyle(p); return cs.pointerEvents + '/' + cs.opacity; })()`);
					await waitDisk(rel, 'title: Other Job', 'mouse');
					outcomes.push({ label: 'Reading view montage', input: 'mouse', early: early.active, late, panel });
					// Pre-SC-509 and the build before this fix leave focus where it was (a pointer press never focuses the chrome pencil): <body> here.
					if (!late.body) problems.push(`Reading view mouse Save: focus is on ${late.active}, not where it was before the open (<body>)`);
					if (late.pencil || late.ring) problems.push('Reading view mouse Save: the pencil was given focus (or a ring) for a mouse user');
					if (panel !== 'none/0') problems.push(`Reading view mouse Save: the hover panel stays revealed after the pointer left (${panel}, expected none/0)`);
					t.expect(t.read(rel) === FIXTURES[rel].replace('title: The Heist', 'title: Other Job'), `mouse: the note differs from the fixture beyond the edited value: ${JSON.stringify(t.read(rel))}`);
				}

				// 3. Reading view, Cancel by keyboard: nothing is rebuilt, focus returns to the same pencil (unchanged by SC-518).
				{
					const rel = 'Lifecycle/form-save-montage.md';
					const sel = '[data-dse-element="montage"]';
					await t.open(rel);
					await t.reset(rel);
					const root = t.root(sel);
					await t.waitFor(`!!(${root})`, 'cancel: rendered');
					await waitText(root, 'The Heist', 'cancel');
					await tagOld(root);
					const how = await reachPencil('cancel', root);
					await press('Enter', 'Enter', 13, '\r');
					await waitFormOpen('cancel');
					await edit('cancel', { raw: ['The Heist', 'Other Job'] });
					await t.ev(`${CANCEL}.focus({ focusVisible: true })`);
					await press('Enter', 'Enter', 13, '\r');
					await formClosed('cancel');
					await t.sleep(1000);
					const late = await probe(root);
					const same = await t.ev(`${root} === window.__gs50Old`);
					outcomes.push({ label: 'Reading view montage', input: 'keyboard Cancel', pencil: how, late, sameRoot: same });
					if (!late.pencil || !same) problems.push(`Reading view Cancel: focus is on ${late.active}${late.body ? ' (<body>)' : ''} (same root: ${same}), not the same card's Edit pencil`);
					t.expect(t.read(rel) === FIXTURES[rel], `cancel: the note was written: ${JSON.stringify(t.read(rel))}`);
				}

				// 2b. A tall note, the card at ~60% of the pane (SC-479 changed the Reading-view scroll pin): a keyboard Save keeps scrollTop and the
				// card's top edge, and focus lands on the new pencil.
				{
					const rel = 'Lifecycle/form-save-tall.md';
					const sel = '[data-dse-element="montage"]';
					await t.open(rel);
					await t.reset(rel);
					const root = t.root(sel);
					const scroller = `(${t.readingScope(LC_LEAF)}.querySelector('.markdown-preview-view') ?? ${t.readingScope(LC_LEAF)})`;
					// Obsidian renders far sections lazily: scroll down in steps until the card exists.
					for (let i = 0; i < 40 && !(await t.ev(`!!(${root})`)); i++) {
						await t.ev(`(() => { const sc = ${scroller}; sc.scrollTop += sc.clientHeight * 0.8; return sc.scrollTop; })()`);
						await t.sleep(250);
					}
					await t.waitFor(`!!(${root})`, 'tall: rendered');
					await t.ev(`(() => { const sc = ${scroller}; const r = ${root}; const off = r.getBoundingClientRect().top - sc.getBoundingClientRect().top - 0.6 * sc.clientHeight; sc.scrollTop += off; return sc.scrollTop; })()`);
					await t.sleep(600);
					const atStart = await t.ev(`(() => ({ st: (${scroller}).scrollTop, top: (${root}).getBoundingClientRect().top, h: (${scroller}).clientHeight }))()`);
					t.expect(atStart.st > 500 && atStart.top > 0.4 * atStart.h && atStart.top < 0.8 * atStart.h, `tall: the card is not parked well below the top: ${JSON.stringify(atStart)}`);
					await waitText(root, 'The Heist', 'tall');
					await keyboardSave('Reading view tall note montage', root, { raw: ['The Heist', 'Other Job'] }, 'Other Job', rel, ['title: The Heist', 'title: Other Job'], undefined, 'fresh', scroller);
				}

				// 3b. Identical twins, the UPPER one edited (SC-518 r3): Obsidian matches sections by text, so the old upper section is reused at the
				// twin's position and the modal's focus return lands on ITS pencil. Focus must end on the edited (upper) card's new pencil.
				{
					const rel = 'Lifecycle/twins.md';
					const sel = '[data-dse-element="counter"]';
					await t.open(rel);
					await t.reset(rel);
					const upper = t.root(sel);
					await t.waitFor(`!!(${upper})`, 'twins: rendered');
					await waitText(upper, 'Twin', 'twins');
					await keyboardSave('Reading view identical twins (upper edited)', upper, { raw: ['name: Twin', 'name: Upper'] }, 'Upper', rel, ['name: Twin', 'name: Upper'], null, 'twin');
					const names = (t.read(rel).match(/^name: (\w+)$/gm) ?? []).join(',');
					t.expect(names === 'name: Upper,name: Twin' && t.integrity(rel).ok && t.counterValues(rel).join() === '5,5', `twins: the note is not the fixture with only the upper name changed: ${JSON.stringify(t.read(rel))}`);
					const twinFocus = await t.ev(`(() => { const roots = Array.from(${t.readingScope(LC_LEAF)}.querySelectorAll('${sel}')).filter((r) => r.isConnected); return roots.map((r) => r.contains(document.activeElement)); })()`);
					if (JSON.stringify(twinFocus) !== '[true,false]') problems.push(`identical twins: focus is not in the edited (upper) card only (per card: ${JSON.stringify(twinFocus)})`);
				}

				// 4. The sidebar panel, keyboard: pin, then Tab to the PANEL's pencil.
				{
					const rel = 'Lifecycle/form-save-sidebar.md';
					const sel = '[data-dse-element="montage"]';
					await t.open(rel);
					await t.reset(rel);
					const { stampedNote, panelRoot } = await pinToSidebar(rel, sel);
					await waitText(panelRoot, 'The Heist', 'sidebar');
					await t.ev(`(() => { document.activeElement?.blur?.(); return true; })()`);
					// The pinned note carries the anchor line the pin stamped: the whole note is that, with only the title changed.
					await keyboardSave('Sidebar panel montage', panelRoot, { raw: ['The Heist', 'Other Job'] }, 'Other Job', rel, ['title: The Heist', 'title: Other Job'], stampedNote.replace('title: The Heist', 'title: Other Job'), 'sidebar');
					await t.ev(`(async () => { for (const l of app.workspace.getLeavesOfType('dse-sidebar')) l.detach(); })()`);
				}

				// 5. Live Preview, keyboard (CodeMirror owns the widget's rebuild).
				{
					const rel = 'Lifecycle/stamina-lp.md';
					const SB = '[data-dse-element="stamina-bar"]';
					await enterMode(t, rel, LC_MODES[1], SB);
					const rootOf = `Array.from(app.workspace.getMostRecentLeaf().view.containerEl.querySelectorAll('.markdown-source-view [data-dse-element]')).find((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]'))`;
					await t.waitFor(`!!(${PENCIL(rootOf)})`, 'Live Preview: the Edit pencil rendered');
					await waitText(rootOf, '15/20', 'Live Preview');
					await keyboardSave('Live Preview stamina bar', rootOf, { field: ['^current stamina', '7'] }, '7/20', rel, ['current_stamina: 15', 'current_stamina: 7']);
				}
			} finally {
				await t.ev(`(async () => { for (const l of app.workspace.getLeavesOfType('dse-sidebar')) l.detach(); })()`);
				await t.ev(`document.getElementById('lc-gs50-notice')?.remove()`);
				await t.ev(`document.getElementById('lc-gs50-start')?.remove()`);
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- outcomes: ${JSON.stringify(outcomes)}`);
			t.expect((await t.noticesSince(m)).length === 0, `a Notice appeared: ${JSON.stringify(await t.noticesSince(m))}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return `after a form Save focus is on the redrawn card's Edit pencil, old root/pencil gone (ring after a keyboard open; a mouse Save leaves focus where it was and the hover panel hides; identical twins: the edited upper card; Cancel leaves it on the same pencil): ${outcomes.map((o) => `${o.label} by ${o.input}${o.pencil ? ` (${o.pencil})` : ''} -> ${o.late.active}${o.late.ring ? ' +ring' : ''}${o.scroll ? ` (${o.scroll})` : ''}`).join('; ')}; the note is the fixture with only the edited value changed; no Notice, no page error`;
		},
	},
	{
		// SC-481: identical blocks. After a write to one of several blocks with the same text, Obsidian hands the written block's OLD
		// rendered element to the next identical block below it and calls no processor for it. That element still held the writer's live
		// view: the twin showed the writer's value, a click on it wrote the writer's block, and (after the writer was adopted into its new
		// section) the twin's card was empty until the note was reopened. Every phase asserts: one card per block, each card shows ITS
		// block's value (the one on disk, per position), a click changes only the block of the card clicked, and the note is the fixture
		// with exactly the intended changes. Reading view (2 twins, 3 twins, montage twins, view adoption off, the block edit form's Save on
		// the upper twin) and Live Preview. Every phase runs even after one fails, so a failing build prints the whole picture.
		id: 'G-S53',
		async run(t) {
			const m = await t.mark();
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const { waitFormOpen, FORM, SAVE, hoverTo } = formKit(t);
			const problems = t.problems();
			const outcomes = [];
			const KIND = { counter: '[data-dse-element="counter"]', montage: '[data-dse-element="montage"]' };
			/** The top-level cards of `kind` in `scope`, in document order, as drawn now. */
			const cardsIn = (scope, kind) =>
				t.ev(`Array.from((${scope}).querySelectorAll('${KIND[kind]}')).filter((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]')).map((r) => ({
					name: r.querySelector('.dse-counter__name')?.textContent ?? r.querySelector('h1,h2,h3,h4')?.textContent ?? '',
					value: ${kind === 'counter' ? `Number(Array.from(r.querySelectorAll('input')).map((i) => i.value).find((v) => v !== ''))` : `Number((r.textContent.match(/round\\s*(\\d+)/i) ?? [])[1])`},
					tag: r.__lcTag ?? null }))`);
			const diskOf = (rel, kind) => (kind === 'montage' ? (t.read(rel).match(/current_round: (\d+)/g) ?? []).map((s) => Number(s.split(': ')[1])) : t.counterValues(rel));
			const namesOf = (rel) => (t.read(rel).match(/^(?:> )?name: (\w+)$/gm) ?? []).map((s) => s.replace(/^(?:> )?name: /, ''));
			/** The counter blocks of a note as sorted-line signatures (a write re-orders a body's keys, so compare the lines, not the order). */
			const counterBlocks = (rel) => [...t.read(rel).split('\n').map((l) => l.replace(/^> ?/, '')).join('\n').matchAll(/^```ds-counter\n([\s\S]*?)\n```$/gm)].map((x) => x[1].split('\n').sort().join('|'));
			const sig = (value, name) => counterLines(value, name).sort().join('|');
			const click = (scope, kind, idx) =>
				t.ev(
					kind === 'montage'
						? `(() => { const roots = Array.from((${scope}).querySelectorAll('${KIND.montage}')).filter((r) => r.isConnected); const b = roots[${idx}] && Array.from(roots[${idx}].querySelectorAll('button')).find((x) => /^End round/.test(x.textContent.trim())); if (!b) return false; b.click(); return true; })()`
						: `(() => { const roots = Array.from((${scope}).querySelectorAll('${KIND.counter}')).filter((r) => r.isConnected); const b = roots[${idx}]?.querySelector('button[aria-label^="Increase"]'); if (!b) return false; b.click(); return true; })()`,
				);
			const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
			/** Wait (bounded) for the note to read `want`, then for the several rebuilds a write can cause to have happened. */
			const settle = async (rel, kind, want) => {
				const t0 = Date.now();
				while (!same(diskOf(rel, kind), want) && Date.now() - t0 < 5000) await t.sleep(80);
				await t.sleep(1500);
			};
			/** One click, then check the picture: the right block changed, one card per block, each card shows its block. */
			const step = async (label, { rel, kind, scope, idx, want, tag = null }) => {
				const stats0 = await t.stats();
				if (tag !== null) await t.ev(`(() => { const roots = Array.from((${scope}).querySelectorAll('${KIND[kind]}')).filter((r) => r.isConnected); roots[${idx}].__lcTag = ${JSON.stringify(tag)}; return true; })()`);
				const clicked = await click(scope, kind, idx);
				if (!clicked) {
					problems.push(`${label}: there is no control on card #${idx}`);
					return null;
				}
				await settle(rel, kind, want);
				const cards = await cardsIn(scope, kind);
				const disk = diskOf(rel, kind);
				const stats1 = await t.stats();
				outcomes.push(`${label}: cards ${JSON.stringify(cards.map((c) => c.value))} disk ${JSON.stringify(disk)} claims +${stats1.claims - stats0.claims} collisions +${stats1.collisions - stats0.collisions}`);
				if (!same(disk, want)) problems.push(`${label}: the click on card #${idx} left the blocks at ${JSON.stringify(disk)}, expected ${JSON.stringify(want)} (it wrote another block)`);
				if (cards.length !== disk.length) problems.push(`${label}: ${cards.length} card(s) for ${disk.length} blocks (a card is missing)`);
				else if (!same(cards.map((c) => c.value), disk)) problems.push(`${label}: the cards show ${JSON.stringify(cards.map((c) => c.value))} but the blocks hold ${JSON.stringify(disk)}`);
				if (tag !== null) {
					if (cards[idx]?.tag !== tag) problems.push(`${label}: the clicked card's own view was not kept in place (the card at #${idx} is not the one that was clicked)`);
					if (stats1.claims - stats0.claims !== 1) problems.push(`${label}: the rebuild adopted ${stats1.claims - stats0.claims} view(s), expected 1`);
					if (stats1.collisions - stats0.collisions !== 0) problems.push(`${label}: the adoption was refused as a second copy of one block (collisions +${stats1.collisions - stats0.collisions})`);
				}
				return { cards, disk };
			};
			const phase = async (label, fn) => {
				try {
					await fn();
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				}
			};
			const reading = () => t.readingScope(LC_LEAF);
			// A neutral note first, so the note is drawn from scratch in every phase whatever the phase before left in the pane.
			const openFresh = async (rel) => {
				await t.open('Lifecycle/other.md');
				await t.reset(rel);
				await t.open(rel);
				await t.waitFor(`Array.from(${reading()}.querySelectorAll('[data-dse-element]')).some((r) => r.isConnected)`, `${rel}: rendered`);
				await t.sleep(600);
			};
			// Outside a blockquote / callout the note is checked line by line (t.integrity); inside one, the lines outside every quote must be the fixture's.
			const outsideQuotes = (text) => text.split('\n').filter((l) => !l.startsWith('>')).join('\n');
			const wholeNoteIs = (label, rel, values, names = null, quoted = false) => {
				const want = values.map((v, i) => sig(v, names ? names[i] : 'Twin'));
				const outsideOk = quoted ? outsideQuotes(t.read(rel)) === outsideQuotes(FIXTURES[rel]) : t.integrity(rel).ok;
				if (!same(counterBlocks(rel), want) || !outsideOk) problems.push(`${label}: the note is not the fixture with only the intended changes (blocks ${JSON.stringify(counterBlocks(rel))}, integrity ${JSON.stringify(t.integrity(rel))})`);
			};

			await t.ev(`(() => { if (!document.getElementById('lc-gs53-notice')) { const st = document.createElement('style'); st.id = 'lc-gs53-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			const adoption = await t.ev(`${t.reg}.enabled`);
			try {
				// 1. Reading view, two identical counters: upper click, then lower click.
				await phase('Reading view, 2 twins', async () => {
					const rel = 'Lifecycle/twin-pair.md';
					await openFresh(rel);
					await step('2 twins, click upper', { rel, kind: 'counter', scope: reading(), idx: 0, want: [6, 5], tag: 'gs53-upper' });
					await step('2 twins, then click lower', { rel, kind: 'counter', scope: reading(), idx: 1, want: [6, 6] });
					wholeNoteIs('2 twins', rel, [6, 6]);
				});
				// 2. Three identical counters: upper then middle; and middle then lower (the old middle element moves to the lower place).
				await phase('Reading view, 3 twins', async () => {
					const rel = 'Lifecycle/twin-triplets.md';
					await openFresh(rel);
					await step('3 twins, click upper', { rel, kind: 'counter', scope: reading(), idx: 0, want: [6, 5, 5], tag: 'gs53-upper' });
					await step('3 twins, then click middle', { rel, kind: 'counter', scope: reading(), idx: 1, want: [6, 6, 5] });
					await step('3 twins, then click lower', { rel, kind: 'counter', scope: reading(), idx: 2, want: [6, 6, 6] });
					wholeNoteIs('3 twins (upper, middle, lower)', rel, [6, 6, 6]);
					await openFresh(rel);
					await step('3 twins fresh, click middle', { rel, kind: 'counter', scope: reading(), idx: 1, want: [5, 6, 5], tag: 'gs53-middle' });
					await step('3 twins fresh, then click lower', { rel, kind: 'counter', scope: reading(), idx: 2, want: [5, 6, 6] });
					wholeNoteIs('3 twins (middle, lower)', rel, [5, 6, 6]);
				});
				// 3. Two identical montages: End round on the upper, then on the lower.
				await phase('Reading view, montage twins', async () => {
					const rel = 'Lifecycle/twin-montage.md';
					await openFresh(rel);
					await step('montage twins, End round on upper', { rel, kind: 'montage', scope: reading(), idx: 0, want: [2, 1], tag: 'gs53-upper' });
					await step('montage twins, then End round on lower', { rel, kind: 'montage', scope: reading(), idx: 1, want: [2, 2] });
					if (!t.integrity(rel).ok) problems.push(`montage twins: the note changed outside the blocks: ${JSON.stringify(t.integrity(rel))}`);
				});
				// 4. View adoption off (the kill switch): the writer is not adopted, so the reused element must be redrawn by the reconcile alone.
				await phase('Reading view, adoption off', async () => {
					const rel = 'Lifecycle/twin-pair.md';
					await t.ev(`${t.reg}.enabled = false`);
					await openFresh(rel);
					await step('adoption off, click upper', { rel, kind: 'counter', scope: reading(), idx: 0, want: [6, 5] });
					await step('adoption off, then click lower', { rel, kind: 'counter', scope: reading(), idx: 1, want: [6, 6] });
					wholeNoteIs('adoption off', rel, [6, 6]);
					await t.ev(`${t.reg}.enabled = ${JSON.stringify(adoption)}`);
				});
				// 5. The block edit form's Save on the upper twin (not a view write, so no adoption), then a click on the lower twin: the edit survives.
				await phase('Reading view, form Save', async () => {
					const rel = 'Lifecycle/twin-pair.md';
					await t.ev(`${prefs}.set('authoringControls', true)`);
					await openFresh(rel);
					const root = `Array.from(${reading()}.querySelectorAll('${KIND.counter}')).filter((r) => r.isConnected)[0]`;
					const pencil = `(${root}).querySelector('.dse-chrome button[data-dse-chrome-item="edit"]')`;
					await t.waitFor(`!!(${pencil})`, 'form: the Edit pencil rendered');
					await hoverTo(root, pencil);
					await t.realClick(pencil);
					await waitFormOpen('form Save');
					const typed = await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace('name: Twin', 'name: Edited'); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
					t.expect(typed, 'form Save: the form has no raw box');
					await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, 'form Save: Save enabled');
					await t.realClick(SAVE);
					await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, 'form Save: the form closed');
					const t0 = Date.now();
					while (!namesOf(rel).includes('Edited') && Date.now() - t0 < 5000) await t.sleep(80);
					await t.sleep(1500);
					const cards = await cardsIn(reading(), 'counter');
					outcomes.push(`form Save upper: cards ${JSON.stringify(cards.map((c) => c.name + '=' + c.value))} disk ${JSON.stringify(namesOf(rel))} ${JSON.stringify(t.counterValues(rel))}`);
					if (!same(cards.map((c) => c.name + '=' + c.value), ['Edited=5', 'Twin=5'])) problems.push(`form Save upper: the cards read ${JSON.stringify(cards.map((c) => c.name + '=' + c.value))}, expected ["Edited=5","Twin=5"]`);
					await step('form Save upper, then click lower', { rel, kind: 'counter', scope: reading(), idx: 1, want: [5, 6] });
					if (!same(namesOf(rel), ['Edited', 'Twin'])) problems.push(`form Save upper, then click lower: the note's names are ${JSON.stringify(namesOf(rel))}, expected ["Edited","Twin"] (the click overwrote the edit)`);
					wholeNoteIs('form Save upper, then lower', rel, [5, 6], ['Edited', 'Twin']);
				});
				// 5b. The same twins inside a callout and inside a blockquote: Reading view hands such a block the WHOLE quote as its section, so the
				// check that finds a reused element has to find the fence inside it. Upper click, lower click; adoption off; the edit form's Save on the upper
				// twin and then a click on the lower one (the bug erased the edit and wrote the upper block).
				for (const [kind, rel] of [['callout', 'Lifecycle/twin-callouts.md'], ['quote', 'Lifecycle/twin-quotes.md']]) {
					await phase(`Reading view, ${kind} twins`, async () => {
						await openFresh(rel);
						await step(`${kind} twins, click upper`, { rel, kind: 'counter', scope: reading(), idx: 0, want: [6, 5], tag: `gs53-${kind}` });
						await step(`${kind} twins, then click lower`, { rel, kind: 'counter', scope: reading(), idx: 1, want: [6, 6] });
						wholeNoteIs(`${kind} twins`, rel, [6, 6], null, true);
						const errorCards = await t.ev(`Array.from(${reading()}.querySelectorAll('.dse-error-card')).filter((e) => e.isConnected).length`);
						if (errorCards !== 0) problems.push(`${kind} twins: ${errorCards} error card(s) are drawn (the block's quote lines were read as its YAML)`);
					});
					await phase(`Reading view, ${kind} twins, adoption off`, async () => {
						await t.ev(`${t.reg}.enabled = false`);
						await openFresh(rel);
						await step(`${kind} twins adoption off, click upper`, { rel, kind: 'counter', scope: reading(), idx: 0, want: [6, 5] });
						await step(`${kind} twins adoption off, then click lower`, { rel, kind: 'counter', scope: reading(), idx: 1, want: [6, 6] });
						wholeNoteIs(`${kind} twins adoption off`, rel, [6, 6], null, true);
						await t.ev(`${t.reg}.enabled = ${JSON.stringify(adoption)}`);
					});
					await phase(`Reading view, ${kind} twins, form Save`, async () => {
						await t.ev(`${prefs}.set('authoringControls', true)`);
						await openFresh(rel);
						const root = `Array.from(${reading()}.querySelectorAll('${KIND.counter}')).filter((r) => r.isConnected)[0]`;
						const pencil = `(${root}).querySelector('.dse-chrome button[data-dse-chrome-item="edit"]')`;
						await t.waitFor(`!!(${pencil})`, `${kind} form: the Edit pencil rendered`);
						// A callout's title sits where the hover menu is drawn, so the pointer never reveals it there: open the form from the keyboard.
						await t.ev(`${pencil}.focus({ focusVisible: true })`);
						await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
						await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
						await waitFormOpen(`${kind} form Save`);
						const typed = await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace('name: Twin', 'name: Edited'); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
						t.expect(typed, `${kind} form Save: the form has no raw box`);
						await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${kind} form Save: Save enabled`);
						await t.realClick(SAVE);
						await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, `${kind} form Save: the form closed`);
						const t0 = Date.now();
						while (!namesOf(rel).includes('Edited') && Date.now() - t0 < 5000) await t.sleep(80);
						await t.sleep(1500);
						const cards = await cardsIn(reading(), 'counter');
						outcomes.push(`${kind} form Save upper: cards ${JSON.stringify(cards.map((c) => c.name + '=' + c.value))} disk ${JSON.stringify(namesOf(rel))} ${JSON.stringify(t.counterValues(rel))}`);
						if (!same(cards.map((c) => c.name + '=' + c.value), ['Edited=5', 'Twin=5'])) problems.push(`${kind} form Save upper: the cards read ${JSON.stringify(cards.map((c) => c.name + '=' + c.value))}, expected ["Edited=5","Twin=5"]`);
						await step(`${kind} form Save upper, then click lower`, { rel, kind: 'counter', scope: reading(), idx: 1, want: [5, 6] });
						if (!same(namesOf(rel), ['Edited', 'Twin'])) problems.push(`${kind} form Save upper, then click lower: the note's names are ${JSON.stringify(namesOf(rel))}, expected ["Edited","Twin"] (the click overwrote the edit)`);
						wholeNoteIs(`${kind} form Save upper, then lower`, rel, [5, 6], ['Edited', 'Twin'], true);
					});
				}
				// 6. Live Preview: the same bug without adoption (CodeMirror reuses the upper widget for the lower block).
				await phase('Live Preview, 2 twins', async () => {
					const rel = 'Lifecycle/twin-pair.md';
					const { scope } = await enterMode(t, rel, LC_MODES[1], KIND.counter);
					await t.waitFor(`Array.from((${scope}).querySelectorAll('${KIND.counter}')).filter((r) => r.isConnected).length === 2`, 'Live Preview: both twins drawn');
					await step('Live Preview, click upper', { rel, kind: 'counter', scope, idx: 0, want: [6, 5] });
					await step('Live Preview, then click lower', { rel, kind: 'counter', scope, idx: 1, want: [6, 6] });
					wholeNoteIs('Live Preview', rel, [6, 6]);
				});
			} finally {
				await t.ev(`${t.reg}.enabled = ${JSON.stringify(adoption)}`);
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs53-notice')?.remove()`);
				for (const rel of ['Lifecycle/twin-pair.md', 'Lifecycle/twin-triplets.md', 'Lifecycle/twin-montage.md', 'Lifecycle/twin-callouts.md', 'Lifecycle/twin-quotes.md']) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- outcomes: ${outcomes.join('; ')}`);
			t.expect((await t.noticesSince(m)).length === 0, `a Notice appeared: ${JSON.stringify(await t.noticesSince(m))}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return `identical blocks keep their own card, value and block (Reading view: 2 twins, 3 twins, montage twins, adoption off, form Save; Live Preview): ${outcomes.join('; ')}`;
		},
	},
	{
		// SC-533: the chrome panel's frame-border vars are measured a frame after the mount, so a panel that is out of the document at that frame has to
		// be measured later. Live Preview (CodeMirror) mounts the widgets just below the viewport, detaches them within ~150 ms and re-attaches the same DOM when
		// the reader scrolls to them; Reading view builds the sections below the fold off-document. Each phase opens the note fresh, scrolls down half a
		// screen at a time and, for every panel that is on screen, waits (frames, not a timer) until its vars are set, then measures the panel against its
		// card: right edge 10 px inside, bottom edge on the card's top (the shots "chrome placement" check's numbers). Every block of the note must be measured.
		// Anti-vacuity: a hook on createDiv/requestAnimationFrame records, per panel, whether it was in the document when it was created and at the first
		// animation frame after; the phase needs panels that were NOT in the document at that frame, and every anchor needs a non-zero border (with a 0 px
		// border a missing var is invisible).
		id: 'G-S54',
		async run(t) {
			const rel = 'Lifecycle/chrome-frame.md';
			const MARKERS = [
				['SB One', 'statblock'], ['SB Two', 'statblock'], ['SB Three', 'statblock'], ['15/20', 'stamina-bar'], ['Init Ida', 'initiative'],
				['SB Four', 'statblock'], ['SB Five', 'statblock'], ['Init Two', 'initiative'], ['SB Six', 'statblock'], ['7/24', 'stamina-bar'],
			];
			const TOP_VAR = '--dse-chrome-frame-border-top';
			const m = await t.mark();
			const HOOK = `(() => {
				const G = (window.__gs54 = { created: [] });
				G.origDiv = Node.prototype.createDiv;
				Node.prototype.createDiv = function (o, cb) {
					const el = G.origDiv.call(this, o, cb);
					if (o && o.cls === 'dse-chrome') G.created.push({ el, atCreate: this.isConnected, atFrame: null });
					return el;
				};
				G.origRaf = window.requestAnimationFrame;
				window.requestAnimationFrame = function (cb) {
					return G.origRaf.call(window, (ts) => {
						for (const c of G.created) if (c.atFrame === null) c.atFrame = c.el.isConnected;
						return cb(ts);
					});
				};
				return true;
			})()`;
			const UNHOOK = `(() => { const G = window.__gs54; if (G) { Node.prototype.createDiv = G.origDiv; window.requestAnimationFrame = G.origRaf; delete window.__gs54; } return true; })()`;
			const SCAN = (scopeSel, scrollerSel) => `(async () => {
				const G = window.__gs54;
				const leaf = app.workspace.getMostRecentLeaf();
				const scope = leaf.view.containerEl.querySelector(${JSON.stringify(scopeSel)});
				const sc = scope.querySelector(${JSON.stringify(scrollerSel)}) ?? scope;
				const frames = (n) => new Promise((res) => { const f = () => (--n <= 0 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
				const MARKERS = ${JSON.stringify(MARKERS)};
				const measures = [];
				let panelsSeen = 0;
				const sample = async () => {
					for (const p of Array.from(scope.querySelectorAll('.dse-chrome'))) {
						if (!p.isConnected) continue;
						const a = p.parentElement;
						const root = p.closest('[data-dse-element]');
						const sr = sc.getBoundingClientRect();
						const ar = a.getBoundingClientRect();
						if (ar.bottom <= sr.top || ar.top >= sr.bottom) continue;
						const hit = MARKERS.find(([txt, kind]) => root.getAttribute('data-dse-element') === kind && (root.textContent || '').includes(txt));
						if (!hit) continue;
						panelsSeen++;
						for (let i = 0; i < 40 && p.isConnected && p.style.getPropertyValue(${JSON.stringify(TOP_VAR)}) === ''; i++) await frames(1);
						if (!p.isConnected) continue;
						const pr = p.getBoundingClientRect();
						const ar2 = a.getBoundingClientRect();
						const c = G.created.find((x) => x.el === p);
						measures.push({ marker: hit[0], kind: hit[1], bt: parseFloat(getComputedStyle(a).borderTopWidth) || 0, varSet: p.style.getPropertyValue(${JSON.stringify(TOP_VAR)}) !== '',
							inset: +(ar2.right - pr.right).toFixed(2), gap: +(ar2.top - pr.bottom).toFixed(2), tracked: !!c, atCreate: c ? c.atCreate : null, atFrame: c ? c.atFrame : null });
					}
				};
				sc.scrollTop = 0;
				await frames(3);
				let steps = 0;
				for (; steps < 120; steps++) {
					await sample();
					const before = sc.scrollTop;
					sc.scrollTop = before + Math.round(sc.clientHeight * 0.5);
					await frames(2);
					if (sc.scrollTop === before) { await sample(); break; }
				}
				return { steps, panelsSeen, measures, scrollHeight: sc.scrollHeight };
			})()`;
			const fails = t.problems();
			const out = [];
			const phase = async (label, state, scopeSel, scrollerSel) => {
				await t.ev(`(async () => { await app.workspace.getMostRecentLeaf().setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); })()`);
				await t.waitFor(`app.workspace.getMostRecentLeaf()?.view?.file?.path === 'Lifecycle/other.md'`, 'park on other.md');
				await t.ev(`(async () => { const leaf = app.workspace.getMostRecentLeaf(); await leaf.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, ...${JSON.stringify(state)} }, active: true }); if (${JSON.stringify(state.mode)} === 'source') leaf.view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
				await t.waitFor(`(() => { const s = app.workspace.getMostRecentLeaf().view.containerEl.querySelector(${JSON.stringify(scopeSel)}); return !!s && !!s.querySelector('[data-dse-element="statblock"] .dse-chrome'); })()`, `${label}: the first block rendered`);
				const r = await t.ev(SCAN(scopeSel, scrollerSel));
				const bad = t.cellProblems();
				const missing = MARKERS.filter(([txt]) => !r.measures.some((x) => x.marker === txt)).map(([txt]) => txt);
				if (missing.length) bad.push(`blocks never measured: ${missing.join(', ')}`);
				for (const x of r.measures) {
					const off = [];
					if (Math.abs(x.inset - 10) > 0.5) off.push(`inset ${x.inset} (want 10)`);
					if (Math.abs(x.gap) > 0.5) off.push(`gap ${x.gap} (want 0)`);
					const msg = `${x.marker}: ${off.join(', ')}${x.varSet ? '' : ', no frame-border var on the panel'}`;
					if (off.length && !bad.includes(msg)) bad.push(msg);
				}
				const late = r.measures.filter((x) => x.atFrame === false);
				const lateMarkers = [...new Set(late.map((x) => x.marker))];
				const thin = r.measures.filter((x) => !(x.bt > 0)).map((x) => x.marker);
				const untracked = r.measures.filter((x) => !x.tracked).length;
				const vac = t.cellProblems();
				if (late.length === 0) vac.push('no panel was out of the document at its first animation frame - the phase cannot reach the defect');
				if (thin.length) vac.push(`anchors with a 0 px border (${[...new Set(thin)].join(', ')}) - a missing var would be invisible`);
				if (untracked) vac.push(`${untracked} panels were not created through the hook`);
				out.push(`${label}: ${new Set(r.measures.map((x) => x.marker)).size}/${MARKERS.length} blocks measured over ${r.steps} scroll steps, ${late.length} measurements of panels out of the document at their first frame (${lateMarkers.join(', ') || 'none'}), inset/gap ${bad.length ? 'WRONG' : 'all 10 / 0'}`);
				if (vac.length) fails.push(`${label}: ANTI-VACUITY: ${vac.join('; ')}`);
				if (bad.length) fails.push(`${label}: ${bad.slice(0, 6).join(' | ')}${bad.length > 6 ? ` (+${bad.length - 6} more)` : ''}`);
			};
			try {
				await t.ev(HOOK);
				await phase('Live Preview', { mode: 'source', source: false }, '.markdown-source-view', '.cm-scroller');
				await t.ev(`window.__gs54.created.length = 0`);
				await phase('Reading view', { mode: 'preview' }, '.markdown-reading-view', '.markdown-preview-view');
			} finally {
				await t.ev(UNHOOK);
				await t.open('Lifecycle/other.md');
			}
			t.expect(fails.length === 0, `${fails.join(' || ')} -- ${out.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return out.join('; ');
		},
	},
	{
		// SC-522: a LIVE PREVIEW host note A embeds B (`![[B]]`, a tracker). A write to B re-renders the embed, which is empty for part
		// of one task: the scroller's scrollHeight drops by the tracker's height and the browser clamps A's scrollTop (measured, 1.15.0:
		// 6800 -> 3745 with the embed near A's end and A parked at its end; 7510 -> 7441 and the text under the embed 69 px lower, parked
		// below it). And a click in the embedded card makes Obsidian move A's selection onto the embed with scrollIntoView (5420 -> 3916).
		id: 'G-S52',
		async run(t) {
			const rel = 'Lifecycle/lpembtracker.md';
			const A = 'window.__gs52A';
			const B = 'window.__gs52B';
			const LP = { mode: 'source', source: false };
			const cmOf = (leaf) => `(${leaf}).view.editor.cm`;
			const embedOf = (leaf) => `Array.from(${cmOf(leaf)}.contentDOM.children).find((e) => e.classList.contains('internal-embed') && !!e.querySelector('${TRACKER}'))`;
			const embRoot = `((${embedOf(A)}) || null)?.querySelector('${TRACKER}')`;
			const openHost = async (hostRel) => {
				await t.open(hostRel);
				await t.ev(`(async () => { window.__gs52A = app.workspace.getMostRecentLeaf(); await window.__gs52A.setViewState({ type: 'markdown', state: Object.assign({ file: ${JSON.stringify(hostRel)} }, ${JSON.stringify(LP)}), active: true }); window.__gs52A.view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
				await t.sleep(1500);
			};
			// CodeMirror draws only the viewport (+ a margin): step down until the embedded tracker is drawn, then park.
			const park = async (where) => {
				const s = `${cmOf(A)}.scrollDOM`;
				await t.ev(`(() => { ${s}.scrollTop = 0; return true; })()`);
				for (let i = 0; i < 60 && !(await t.ev(`!!(${embRoot})`)); i++) {
					await t.ev(`(() => { const s = ${s}; s.scrollTop += Math.round(s.clientHeight * 0.6); return true; })()`);
					await t.sleep(200);
				}
				await t.waitFor(`!!(${embRoot}) && (${embRoot}).childElementCount > 0`, `the embedded tracker is drawn in the Live Preview host (${where})`);
				for (let i = 0; i < 3; i++) {
					await t.ev(`(() => { const s = ${s}; const e = ${embedOf(A)}; const sr = s.getBoundingClientRect(); const top = e.getBoundingClientRect().top - sr.top + s.scrollTop; const h = e.getBoundingClientRect().height; s.scrollTop = ${JSON.stringify(where)} === 'end' ? s.scrollHeight : ${JSON.stringify(where)} === 'below' ? top + h + 400 : top + 1500; return true; })()`);
					await t.sleep(450);
				}
				t.expect(await t.ev(`!!(${embRoot})`), `(${where}) the embedded tracker left the document while parking`);
				await t.ev(`(() => { (${embRoot}).__lcTag = 'gs52'; return true; })()`);
			};
			// Per frame: A's scrollTop and the on-screen top of a reference text (an editor line, found by its text, or a hero name inside the
			// embed); a MutationObserver notes whether the embed's hold was on when the tagged tracker left the document. Resolves on
			// window.__gs52rec once the hold was released + 10 frames (cap: first sighting + 4500 ms, 12 s; 5 s with no hold: the hold is released by
			// the remount, or by its backstop - PIN_TTL_MS 2500 ms + 30 painted frames - when nothing is redrawn; SC-472).
			// `mountedHeld` counts frames where the embed already shows a mounted tracker other than the tagged one while the hold is
			// still on: the hold must be released by the remount itself, never left to its timer.
			const record = (ref) => t.ev(`(() => { window.__gs52rec = new Promise((resolve) => { const cm = ${cmOf(A)}; const s = cm.scrollDOM; const emb = ${embedOf(A)}; const ref = ${JSON.stringify(ref)}; const top = () => { const sr = s.getBoundingClientRect(); const pool = ref.inEmbed ? Array.from(emb.querySelectorAll('.dse-init__name')) : Array.from(cm.contentDOM.children).filter((l) => l.classList.contains('cm-line')); const el = pool.find((x) => x.isConnected && x.textContent === ref.text); return el ? Math.round(el.getBoundingClientRect().top - sr.top) : null; }; const st0 = s.scrollTop; const max0 = s.scrollHeight - s.clientHeight; const ref0 = top(); const sel0 = cm.state.selection.main.head; const tagged = Array.from(emb.querySelectorAll('${TRACKER}'))[ref.tagIdx || 0]; const isTagged = !!tagged && tagged.__lcTag === 'gs52'; const sts = []; const refs = []; let stMin = st0; let holdAtRedraw = null; let holdFrames = 0; let holdSeen = false; let holdOnAt = 0; let released = false; let goneFrames = 0; let mountedHeld = 0; let redrawSeen = false; let heldAfterRedraw = 0; const onScroll = () => { stMin = Math.min(stMin, s.scrollTop); }; s.addEventListener('scroll', onScroll); const mo = new MutationObserver(() => { if (holdAtRedraw === null && tagged && !tagged.isConnected) holdAtRedraw = emb.hasAttribute('data-dse-lp-embed-hold'); if (tagged && !tagged.isConnected) redrawSeen = true; }); mo.observe(emb, { childList: true, subtree: true }); const t0 = performance.now(); const tick = () => { sts.push(s.scrollTop); refs.push(top()); const held = emb.hasAttribute('data-dse-lp-embed-hold'); if (held && redrawSeen) heldAfterRedraw++; if (held) { holdFrames++; if (!holdSeen) holdOnAt = performance.now() - t0; holdSeen = true; released = false; goneFrames = 0; if (Array.from(emb.querySelectorAll('${TRACKER}')).some((r) => r !== tagged && r.isConnected && r.childElementCount > 0)) mountedHeld++; } else if (holdSeen) { released = true; goneFrames++; } if (goneFrames < 10 && performance.now() - t0 < (holdSeen ? Math.min(holdOnAt + 4500, 12000) : 5000)) requestAnimationFrame(tick); else { mo.disconnect(); s.removeEventListener('scroll', onScroll); const known = refs.filter((v) => v !== null); resolve({ st0, max0, ref0, isTagged, redrawn: !!tagged && !tagged.isConnected, frames: sts.length, stMin: Math.min(stMin, ...sts), stMax: Math.max(...sts), stEnd: s.scrollTop, refMin: known.length ? Math.min(...known) : null, refMax: known.length ? Math.max(...known) : null, refLost: refs.some((v) => v === null), refEnd: top(), sel0, sel1: cm.state.selection.main.head, holdAtRedraw, holdFrames, heldAfterRedraw, mountedHeld, released, ms: Math.round(performance.now() - t0) }); } }; requestAnimationFrame(tick); }); return true; })()`);
			const firstLineBelowEmbed = () => t.ev(`(() => { const cm = ${cmOf(A)}; const s = cm.scrollDOM; const sr = s.getBoundingClientRect(); const eb = (${embedOf(A)}).getBoundingClientRect().bottom; const l = Array.from(cm.contentDOM.children).find((x) => { const r = x.getBoundingClientRect(); return x.classList.contains('cm-line') && /\\S/.test(x.textContent) && r.top >= Math.max(sr.top, eb) && r.bottom <= sr.bottom; }); return l ? l.textContent : null; })()`);
			const pos = (m) => `scrollTop start ${m.st0} min ${m.stMin} max ${m.stMax} end ${m.stEnd}; text at ${m.ref0} px, min ${m.refMin} max ${m.refMax} end ${m.refEnd}${m.refLost ? ' (left the screen)' : ''}; hold at the redraw ${m.holdAtRedraw}, hold frames ${m.holdFrames}`;
			// `redraw`: the tagged tracker must have been replaced (anti-vacuity: the phase reaches Obsidian's re-render). `hold`: the embed's
			// hold must be seen and released (off for (e): an adopted click redraws nothing, and that phase is about the click alone).
			const check = (phase, m, landed, { redraw = true, end = false, hold = true } = {}) => {
				t.expect(landed, `${phase}: the write did not land`);
				t.expect(m.isTagged, `${phase}: the embedded tracker was not tagged before the write`);
				if (redraw) t.expect(m.redrawn, `${phase}: the embedded tracker was not redrawn - the phase cannot reach the clamp`);
				if (end) t.expect(m.st0 > 0 && m.st0 >= m.max0 - 1, `${phase}: the host was not parked at its end (scrollTop ${m.st0} of max ${m.max0}) - not the geometry that jumps`);
				t.expect(m.ref0 !== null, `${phase}: no reference text on screen before the write`);
				if (redraw) t.expect(m.holdAtRedraw === true, `${phase}: ${'data-dse-lp-embed-hold'} was not on the host's embed when the embedded tracker was redrawn (${pos(m)})`);
				t.expect(m.stMin === m.st0 && m.stMax === m.st0 && m.stEnd === m.st0, `${phase}: the host's scrollTop moved: ${pos(m)}`);
				t.expect(!m.refLost && m.refMin === m.ref0 && m.refMax === m.ref0 && m.refEnd === m.ref0, `${phase}: the text on screen moved: ${pos(m)}`);
				if (hold) t.expect(m.released, `${phase}: the hold was never seen released within ${m.ms}ms (hold frames ${m.holdFrames})`);
				t.expect(m.mountedHeld === 0, `${phase}: the hold outlived the remount by ${m.mountedHeld} frames - it must be released by our view mounting, not by its timer`);
				t.expect(m.sel1 === m.sel0, `${phase}: the host's selection moved ${m.sel0} -> ${m.sel1}`);
				return `${phase}: host held at ${m.st0} over ${m.frames} frames, text at ${m.ref0} px, held ${m.holdFrames} frames`;
			};
			const out = [];
			const fails = t.problems();
			const phase = async (fn) => {
				try {
					out.push(await fn());
				} catch (e) {
					fails.push(e instanceof Error ? e.message : String(e));
				}
			};
			await t.reset(rel);
			let value = 1;
			// (a) / (b) a write that is not ours; the host's embed is near its end and the host parked at its end.
			for (const [name, write] of [
				['(a) external vault.process', (v) => t.edit(rel, `c.replace(/ {2}value: \\d+/, '  value: ${v}')`)],
				['(b) external write on disk', async (v) => fs.writeFileSync(path.join(vault, rel), t.read(rel).replace(/ {2}value: \d+/, `  value: ${v}`))],
			]) {
				await phase(async () => {
					await openHost('Lifecycle/lpembhostend.md');
					await park('end');
					await record({ text: 'E-END 1.', inEmbed: false });
					value++;
					await write(value);
					const m = await t.ev('window.__gs52rec');
					return check(name, m, t.read(rel).includes(`  value: ${value}`), { end: true });
				});
			}
			// (c) a second Reading pane showing B makes a DSE write; A is a bystander parked at its end.
			await phase(async () => {
				await openHost('Lifecycle/lpembhostend.md');
				try {
					await t.ev(`(async () => { const b = app.workspace.getLeaf('split', 'vertical'); window.__gs52B = b; await b.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'preview' }, active: false }); app.workspace.setActiveLeaf(window.__gs52A, { focus: true }); return true; })()`);
					await t.waitFor(`!!(${t.root(TRACKER, B)})`, '(c) the tracker is drawn in the second pane');
					for (let i = 0; i < 3; i++) {
						await t.ev(`(() => { const s = (${B}).view.containerEl.querySelector('.markdown-reading-view > .markdown-preview-view'); const r = ${t.root(TRACKER, B)}; s.scrollTop = r.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop + 1200; return true; })()`);
						await t.sleep(450);
					}
					await park('end');
					const before = t.read(rel);
					await record({ text: 'E-END 1.', inEmbed: false });
					const clicked = await t.ev(`(() => { const s = (${B}).view.containerEl.querySelector('.markdown-reading-view > .markdown-preview-view'); const sr = s.getBoundingClientRect(); const b = Array.from(s.querySelectorAll('button.dse-init__portrait-toggle')).find((x) => { const r = x.getBoundingClientRect(); return r.top > sr.top + 20 && r.bottom < sr.bottom - 20; }); if (!b) return false; b.click(); return true; })()`);
					t.expect(clicked, '(c) second pane: no visible portrait toggle');
					const m = await t.ev('window.__gs52rec');
					return check('(c) another pane', m, t.read(rel) !== before, { end: true });
				} finally {
					await t.ev(`(() => { if (window.__gs52B) window.__gs52B.detach(); window.__gs52B = null; return true; })()`);
				}
			});
			// (d) a tall host parked BELOW the embed; a write that adds a hero makes the embed taller: the first line under the embed must
			// stay put on screen (CodeMirror compensates the growth above the viewport once the clamp is gone; stock: +69 px).
			await phase(async () => {
				await t.reset(rel);
				await openHost('Lifecycle/lpembhosttall.md');
				await park('below');
				const text = await firstLineBelowEmbed();
				t.expect(!!text, '(d) no text line on screen under the embed');
				// unrounded on purpose: the growth is fractional (109.546875 px measured), see the scrollTop check below
				const h0 = await t.ev(`(${embedOf(A)}).getBoundingClientRect().height`);
				await record({ text, inEmbed: false });
				const newName = `Added ${Date.now() % 100000}`;
				await t.edit(rel, `c.replace('enemy_groups: []', ${JSON.stringify(`  - name: "${newName}"\n    max_stamina: 30\nenemy_groups: []`)})`);
				const m = await t.ev('window.__gs52rec');
				const h1 = await t.ev(`(${embedOf(A)}).getBoundingClientRect().height`);
				t.expect(h1 - h0 >= 50, `(d) the embed did not grow (${h0.toFixed(2)} -> ${h1.toFixed(2)} px) - the phase cannot reach the height change`);
				// WHY "< 1" and not "=== growth": scrollTop is a WHOLE number and the growth is fractional (109.546875 px measured), so the
				// browser rounds the compensated scrollTop: Chrome 106 landed 7509 -> 7618 (+109), Chrome 150 lands 7510 -> 7620 (+110).
				// Less than one pixel is the tightest bound that is true on both. The failure this guards is a clamp of 41+ px (stock: +69,
				// or 6800 -> 3745 with the hold off); a control bundle with holdEmbedsOf disabled still fails this check (7510 -> 7551).
				t.expect(Math.abs(m.stEnd - m.st0 - (h1 - h0)) < 1, `(d) the host's scrollTop did not take the growth above the viewport: ${m.st0} -> ${m.stEnd} (+${m.stEnd - m.st0}), embed ${h0.toFixed(2)} -> ${h1.toFixed(2)} px (+${(h1 - h0).toFixed(2)}); allowed difference < 1 px`);
				// scrollTop moves by the growth (that is how the text stays put): the text's settled position is checked, not every frame -
				// CodeMirror compensates a widget growing above the viewport at its next measure, one frame after the growth, on stock too
				// (measured: stock +178 px for that frame then +69 for good; with the hold 0 px for good).
				// the reference line's top is a Math.round()ed reading, so a true leftover below 1 px (-0.45 px on Chrome 150) can read as 1
				t.expect(!m.refLost && Math.abs(m.refEnd - m.ref0) <= 1, `(d) below the embed, a hero added: the text on screen moved by more than 1 px: ${pos(m)}`);
				const took = `scrollTop ${m.st0} -> ${m.stEnd} as the embed grew ${h0.toFixed(2)} -> ${h1.toFixed(2)} px`;
				Object.assign(m, { stMin: m.st0, stMax: m.st0, stEnd: m.st0, refMin: m.ref0, refMax: m.ref0, refEnd: m.ref0 });
				return `${check('(d) below the embed, a hero added', m, t.read(rel).includes(newName)).replace(/host held at \d+ over/, 'text settled where it was after')}, ${took}`;
			});
			// (e) a real click on the embedded card (adoption on: the click is adopted, nothing is redrawn): Obsidian's embed click handler
			// must not move the host's selection onto the embed and scroll it to the embed's top (stock: 5420 -> 3916).
			await phase(async () => {
				await t.reset(rel);
				await openHost('Lifecycle/lpembhosttall.md');
				// a write the embed has not shown yet, so the card is drawn from what is on disk now (an embed left over from the
				// phase before would hold the old body, and its click would be refused as "changed on disk first")
				value++;
				await t.edit(rel, `c.replace(/ {2}value: \\d+/, '  value: ${value}')`);
				await park('in');
				await t.waitFor(`(() => { const m = (${embRoot})?.querySelector('.dse-init__malice-num, .dse-init__malice-value'); return !!m && m.textContent.includes('${value}'); })()`, '(e) the embedded tracker shows the latest write');
				await t.ev(`(() => { (${embRoot}).__lcTag = 'gs52'; return true; })()`);
				const ref = await t.ev(`(() => { const s = ${cmOf(A)}.scrollDOM; const sr = s.getBoundingClientRect(); const n = Array.from((${embedOf(A)}).querySelectorAll('.dse-init__name')).find((x) => { const r = x.getBoundingClientRect(); return r.top >= sr.top && r.bottom <= sr.bottom; }); return n ? n.textContent : null; })()`);
				t.expect(!!ref, '(e) no hero name on screen inside the embed');
				const at = await t.ev(`(() => { const s = ${cmOf(A)}.scrollDOM; const sr = s.getBoundingClientRect(); const b = Array.from((${embedOf(A)}).querySelectorAll('button.dse-init__portrait-toggle')).find((x) => { const r = x.getBoundingClientRect(); return r.top > sr.top + 20 && r.bottom < sr.bottom - 20; }); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
				t.expect(!!at, '(e) no visible portrait toggle in the embedded tracker');
				const before = t.read(rel);
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
				await record({ text: ref, inEmbed: true });
				const base = { x: at.x, y: at.y, button: 'left', clickCount: 1 };
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mousePressed', buttons: 1, ...base });
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseReleased', buttons: 0, ...base });
				const m = await t.ev('window.__gs52rec');
				const landed = await (async () => { for (let i = 0; i < 40 && t.read(rel) === before; i++) await t.sleep(100); return t.read(rel) !== before; })();
				if (!landed) throw t.fail(`(e) a click in the embedded card, adoption on: the write did not land (clicked at ${JSON.stringify(at)}; hit ${await t.ev(`(() => { const e = document.elementFromPoint(${at.x}, ${at.y}); const r = e && e.closest('[data-dse-element]'); return e ? e.tagName + '.' + String(e.className).slice(0, 60) + ' readonly=' + (r && r.getAttribute('data-dse-readonly')) + ' pressed=' + e.getAttribute('aria-pressed') + ' label=' + e.getAttribute('aria-label') : null; })()`)}; errors ${JSON.stringify(await t.errorsSince(0)).slice(-400)}; notices ${JSON.stringify(await t.noticesSince(0)).slice(-300)}; host has_taken_turn ${/has_taken_turn/.test(t.read('Lifecycle/lpembhosttall.md'))}; B turns ${(t.read(rel).match(/has_taken_turn: true/g) || []).length}; ${pos(m)})`);
				return check('(e) a click in the embedded card, adoption on', m, landed, { redraw: false, hold: false });
			});
			// (f) a redraw that brings no fresh tracker of ours: B holds two trackers and the write DELETES the second block, host parked at its
			// end. Obsidian removes that section and adds nothing; the embed shrinks 3437 -> 1806 px and the host ends at its new end (stock: the
			// same clamp). The hold must not keep a blank band up for its timer: it is released within a few frames of the redraw. The bound is
			// a frame count, not a time: the timer is ~150 frames away.
			await phase(async () => {
				const two = 'Lifecycle/lpembtwo.md';
				const twoDel = FIXTURES[two].replace(new RegExp('W-MID\\n\\n' + '`'.repeat(3) + 'ds-initiative[\\s\\S]*?' + '`'.repeat(3) + '\\n'), 'W-MID\n');
				t.expect(twoDel !== FIXTURES[two] && (twoDel.match(/ds-initiative/g) || []).length === 1, '(f) the fixture edit did not delete exactly one block');
				await t.reset(two);
				await openHost('Lifecycle/lpembhosttwo.md');
				await park('end');
				await t.waitFor(`(() => { const rs = (${embedOf(A)}).querySelectorAll('${TRACKER}'); return rs.length === 2 && Array.from(rs).every((r) => r.childElementCount > 0); })()`, '(f) both trackers of the embedded note are drawn');
				await t.ev(`(() => { (${embedOf(A)}).querySelectorAll('${TRACKER}')[1].__lcTag = 'gs52'; return true; })()`);
				const h0 = await t.ev(`Math.round((${embedOf(A)}).getBoundingClientRect().height)`);
				await record({ text: 'E-END 1.', inEmbed: false, tagIdx: 1 });
				await t.ev(`app.vault.modify(app.vault.getAbstractFileByPath(${JSON.stringify(two)}), ${JSON.stringify(twoDel)})`);
				const m = await t.ev('window.__gs52rec');
				const h1 = await t.ev(`Math.round((${embedOf(A)}).getBoundingClientRect().height)`);
				const max1 = await t.ev(`(() => { const s = ${cmOf(A)}.scrollDOM; return Math.round(s.scrollHeight - s.clientHeight); })()`);
				const why = `scrollTop ${m.st0} -> ${m.stEnd} (new end ${max1}); embed ${h0} -> ${h1} px; hold at the redraw ${m.holdAtRedraw}, hold frames ${m.holdFrames}, after the redraw ${m.heldAfterRedraw}`;
				t.expect((await t.ev(`(() => { const e = ${embedOf(A)}; return e ? e.querySelectorAll('${TRACKER}').length : -1; })()`)) === 1, '(f) the embed does not show exactly one tracker after the delete');
				t.expect(m.isTagged && m.redrawn, `(f) the deleted block's tracker was not tagged / not removed - the phase cannot reach the redraw (${why})`);
				t.expect(m.st0 > 0 && m.st0 >= m.max0 - 1, `(f) the host was not parked at its end (scrollTop ${m.st0} of max ${m.max0})`);
				t.expect(h0 - h1 >= 50, `(f) the embed did not shrink (${why})`);
				t.expect(m.holdAtRedraw === true, `(f) data-dse-lp-embed-hold was not on the host's embed when the block was removed (${why})`);
				t.expect(m.released, `(f) the hold was never seen released within ${m.ms}ms (${why})`);
				t.expect(m.heldAfterRedraw <= 5, `(f) the hold stayed on for ${m.heldAfterRedraw} frames after the redraw - a blank band until its timer (${why})`);
				t.expect(Math.abs(m.stEnd - max1) <= 1, `(f) the host did not end at its new end (${why})`);
				t.expect(m.sel1 === m.sel0, `(f) the host's selection moved ${m.sel0} -> ${m.sel1}`);
				return `(f) a block deleted from B: hold released ${m.heldAfterRedraw} frames after the redraw, host ${m.st0} -> ${m.stEnd} (its new end), embed ${h0} -> ${h1} px`;
			});
			await t.reset(rel);
			await t.reset('Lifecycle/lpembtwo.md');
			await t.open('Lifecycle/other.md'); // back to Reading for the next scenario
			t.expect(fails.length === 0, fails.join(' | '));
			return out.join('; ');
		},
	},
	{
		// SC-545: turn the plugin off and on without closing the note. Live Preview rebuilds only its code-block widgets; a CALLOUT or EMBED widget is
		// reused with its cached DOM, so the card in it was the OLD instance's (its view unloaded, its listeners gone, owned by no live registry) and a
		// click on it did nothing. The unloading instance now leaves the card's widget context on its element and the new instance draws a fresh card
		// there at layout-ready (replugRemount.ts); only a note that still holds an undrawn block is rebuilt with setViewData(.., true) (fallback).
		// Every phase: anti-vacuity (a real click on the card writes), tag the cards, plugin off, plugin on, then: every tagged card is out of the
		// document, the new cards are owned by the LIVE registry, a real click on the new card writes (+1) and the card shows the disk value; no
		// page error, no Notice; and the fallback did NOT run (no setViewData(.., true) between disable and the end of the settle) - the normal off/on
		// never rebuilds the note (an embed whose card Obsidian itself replaced with the raw fence while the plugin was off, phase (b), may cost one rebuild). (a) a counter in a callout, (b) a counter in a note embedded in Live Preview, (c) twin callouts, clicks 1, 0, 1,
		// (d) a stamina bar in a callout (the real click opens the Stamina modal), (e) a callout mid-pane in a tall note: scrollTop and the card's
		// top unchanged (+-1 px), (f) a + whose write is still pending when the plugin is turned off: the write lands, the callout is a card
		// again after enable and the next + writes (this one MAY use the fallback; the number is reported), (g) controls: a plain fence in the
		// same note and the callout's + in Reading view, (h) a callout that CodeMirror has taken out of the page at the toggle (scrolled away, then scrolled back). Own leaf (its tab is in its keep set); the plugin is enabled again in `finally`.
		id: 'G-S63',
		async run(t) {
			const m = await t.mark();
			const ID = 'draw-steel-elements';
			const J = JSON.stringify;
			const problems = t.problems();
			const outcomes = [];
			const G = 'window.__gs63';
			const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
			const phase = async (label, fn) => {
				try {
					await fn();
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				}
			};
			await t.ev(`(() => { if (!document.getElementById('lc-gs63-notice')) { const st = document.createElement('style'); st.id = 'lc-gs63-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`(() => {
				const P = (window.__gs63 = {});
				const keep = new Set(app.workspace.getLeavesOfType('markdown'));
				P.keep = keep;
				P.main = app.workspace.getMostRecentLeaf();
				keep.add(P.main); // an empty tab is not a markdown leaf yet: it becomes the scenario's own
				P.cm = () => P.main.view.editor.cm;
				P.reg = () => app.plugins.plugins['${ID}']?.viewRegistry ?? null;
				P.owned = (r) => !!P.reg()?.liveEntries().some((e) => e.root === r);
				P.roots = (kind) => Array.from(P.cm().contentDOM.querySelectorAll('[data-dse-element="' + kind + '"]')).filter((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]'));
				P.sv = []; // every setViewData(data, true) (the fallback's call; Obsidian itself only makes it while it opens a note)
				return true;
			})()`);
			// The leaf must show a note before its view class is known: the fallback is a call on MarkdownView.prototype.setViewData.
			await t.open('Lifecycle/other.md', `${G}.main`);
			await t.ev(`(() => {
				const P = ${G};
				let owner = Object.getPrototypeOf(P.main.view);
				while (owner && !Object.prototype.hasOwnProperty.call(owner, 'setViewData')) owner = Object.getPrototypeOf(owner);
				if (!owner) throw new Error('no setViewData on the markdown view class');
				P.svOwner = owner;
				P.svOrig = owner.setViewData;
				owner.setViewData = function (data, clear) {
					if (clear === true) P.sv.push({ path: this.file?.path ?? null });
					return P.svOrig.apply(this, arguments);
				};
				return true;
			})()`);
			/** Open `rel` fresh in Live Preview on the scenario's leaf, the cursor on line 0, and bring the n-th `ds-<kind>` block into view (`scrollText`: the text to centre instead). */
			const openLP = async (rel, kind, n, scrollText = null) => {
				await t.ev(`(async () => { const keep = ${G}.keep; app.workspace.getLeavesOfType('markdown').filter((l) => !keep.has(l)).forEach((l) => l.detach()); app.workspace.setActiveLeaf(${G}.main, { focus: true }); return true; })()`);
				await t.open('Lifecycle/other.md', `${G}.main`);
				await t.reset(rel);
				await t.ev(`(async () => { await ${G}.main.setViewState({ type: 'markdown', state: { file: ${J(rel)}, mode: 'source', source: false }, active: true }); ${G}.main.view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
				await t.waitFor(`${G}.main.view.file?.path === ${J(rel)} && ${G}.main.view.getMode() === 'source'`, `${rel} is open in Live Preview`);
				await t.sleep(700);
				if (scrollText) await t.ev(`(async () => { const cm = ${G}.cm(); cm.dispatch({ effects: cm.constructor.scrollIntoView(cm.state.doc.toString().indexOf(${J(scrollText)}), { y: 'center' }) }); return true; })()`);
				else await t.ev(`(async () => { const cm = ${G}.cm(); const lines = cm.state.doc.toString().split('\\n'); const i = lines.findIndex((l) => new RegExp('^(?:[ ]{0,3}>[ ]?)*\`\`\`ds-' + ${J(kind)}).test(l)); cm.dispatch({ effects: cm.constructor.scrollIntoView(cm.state.doc.line(i + 1).from, { y: 'center' }) }); return true; })()`);
				await t.waitFor(`${G}.roots(${J(kind)}).length > ${n} && ${G}.roots(${J(kind)}).every((r) => ${G}.owned(r))`, `${rel}: the ${kind} cards are drawn and owned`);
				await t.sleep(700);
			};
			/** A REAL click at the centre of `expr` (never scrolled again: the element is already in view). */
			const click = async (expr) => {
				const ok = await t.ev(`(() => { const el = ${expr}; if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })()`);
				t.expect(ok, `no visible element to click: ${expr}`);
				const at = await t.ev(`(() => { const r = (${expr}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
				const base = { x: at.x, y: at.y, button: 'left', clickCount: 1 };
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mousePressed', buttons: 1, ...base });
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseReleased', buttons: 0, ...base });
			};
			const plus = (kind, n) => `(${G}.roots(${J(kind)})[${n}])?.querySelector('button[aria-label^="Increase"]')`;
			const shownValues = () => t.ev(`${G}.roots('counter').map((r) => Number(r.querySelector('.dse-counter__value')?.value))`);
			/** Wait (a poll, not a sleep) until the note's counter values are `want`; false if they never are. */
			const diskIs = async (rel, want, ms = 5000) => {
				const t0 = Date.now();
				while (!same(t.counterValues(rel), want)) {
					if (Date.now() - t0 > ms) return false;
					await t.sleep(80);
				}
				return true;
			};
			/** A real + on card `n`: the note must become `want`, and the cards must show the note's values (`cards`: the note's counters in card order). */
			const plusWrites = async (label, rel, kind, n, want, cards = want) => {
				await click(plus(kind, n));
				if (!(await diskIs(rel, want))) throw t.fail(`${label}: the + click did not write: want ${J(want)}, the note has ${J(t.counterValues(rel))}`);
				if (kind === 'counter') {
					const t0 = Date.now();
					while (!same(await shownValues(), cards) && Date.now() - t0 < 4000) await t.sleep(80);
					const shown = await shownValues();
					if (!same(shown, cards)) throw t.fail(`${label}: the cards show ${J(shown)}, the note has ${J(cards)}`);
				}
			};
			/**
			 * Tag the cards of `kind`, turn the plugin off and on, wait (poll) until `until` holds (default: every tagged card is out of the document and
			 * the same number of cards is drawn and owned by the live registry), then let a late rebuild settle. `beforeDisable` runs after the tagging.
			 * Never throws for a card that is not redrawn: the numbers come back, the phase asserts.
			 */
			const offOn = async (kind, { until = null, beforeDisable = null, whileOff = null } = {}) => {
				const pre = await t.ev(`(() => { ${G}.pre = ${G}.roots(${J(kind)}); ${G}.pre.forEach((r) => { r.__gs63 = 'pre'; }); return ${G}.pre.length; })()`);
				t.expect(pre > 0, `no ${kind} card to tag before the plugin is turned off`);
				if (beforeDisable) await beforeDisable();
				const sv0 = await t.ev(`${G}.sv.length`);
				await t.ev(`(async () => { await app.plugins.disablePlugin('${ID}'); return true; })()`);
				await t.waitFor(`!app.plugins.plugins['${ID}']`, 'the plugin is off');
				await t.sleep(800); // the off state itself is the scenario: Obsidian rebuilds what it rebuilds while no processor exists
				const offResult = whileOff ? await whileOff() : null;
				await t.ev(`(async () => { await app.plugins.enablePlugin('${ID}'); return true; })()`);
				await t.waitFor(`!!${G}.reg()`, 'the plugin is on');
				const cond = until ?? `${G}.pre.every((r) => !r.isConnected) && ${G}.roots(${J(kind)}).length === ${pre} && ${G}.roots(${J(kind)}).every((r) => ${G}.owned(r))`;
				let redrawn = true;
				try {
					await t.waitFor(cond, `the ${kind} cards are redrawn`, 5000);
				} catch {
					redrawn = false;
				}
				await t.sleep(700);
				const after = await t.ev(`(() => ({
					gone: ${G}.pre.map((r) => !r.isConnected),
					now: ${G}.roots(${J(kind)}).length,
					owned: ${G}.roots(${J(kind)}).map((r) => ${G}.owned(r)),
					rebuilds: ${G}.sv.length - ${sv0},
					modal: !!document.querySelector('.modal-container .dse-modal'),
				}))()`);
				return { pre, redrawn, offResult, ...after };
			};
			/** The checks every phase shares. `allowRebuild`: the fallback may have run (phase (f)). */
			const expectReplugged = (label, o, { allowRebuild = false } = {}) => {
				const bad = t.cellProblems();
				if (!o.gone.every(Boolean)) bad.push(`${o.gone.filter((g) => !g).length} of ${o.gone.length} cards are still the pre-disable DOM (not redrawn)`);
				if (o.now !== o.pre) bad.push(`${o.now} cards drawn, ${o.pre} before`);
				if (!o.owned.every(Boolean)) bad.push(`${o.owned.filter((x) => !x).length} of ${o.owned.length} cards are owned by no live view`);
				if (!allowRebuild && o.rebuilds !== 0) bad.push(`the fallback ran (${o.rebuilds} setViewData(.., true) call(s)): the normal off/on must not rebuild the note`);
				if (bad.length) problems.push(`${label}: ${bad.join('; ')}`);
				outcomes.push(`${label}: tagged ${o.pre}, out of the document ${o.gone.filter(Boolean).length}, drawn ${o.now}, owned ${o.owned.filter(Boolean).length}, rebuilds ${o.rebuilds}`);
			};
			const noModal = async () => {
				if (await t.ev(`!!document.querySelector('.modal-container .dse-modal')`)) {
					await t.key('Escape', 'Escape', 27);
					await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, 'the modal closed');
				}
			};
			try {
				// (a) the ticket's case: a counter in a callout.
				await phase('(a) counter in a callout', async () => {
					const rel = 'Lifecycle/replug-callout.md';
					await openLP(rel, 'counter', 0);
					await plusWrites('(a) before', rel, 'counter', 0, [6]);
					const o = await offOn('counter');
					expectReplugged('(a) counter in a callout', o);
					await plusWrites('(a) after off/on', rel, 'counter', 0, [7]);
					outcomes.push(`(a) after off/on the + wrote: disk ${J(t.counterValues(rel))}`);
				});
				// (b) a counter in a note embedded in a Live Preview host.
				await phase('(b) counter in an LP embed', async () => {
					const host = 'Lifecycle/replug-embed-host.md';
					const src = 'Lifecycle/replug-embed-src.md';
					await t.reset(src);
					await openLP(host, 'counter', 0, '![[Lifecycle/replug-embed-src]]');
					t.expect(await t.ev(`!!${G}.roots('counter')[0]?.closest('.internal-embed')`), '(b) set-up: the counter is not drawn in an embed');
					await plusWrites('(b) before', src, 'counter', 0, [6]);
					// Sample the embed at the end of the off dwell: did Obsidian replace its card with the raw fence while no processor existed? (Seen at SC-545 r4, not
					// reproduced in r5's 18 toggles; the trigger is not identified.) If it did, nothing redraws the embed after enable and the stash has no element to draw
					// into: that is the fallback's case (one rebuild). If the embed kept its card, the remount draws the new one and the note must NOT be rebuilt.
					const o = await offOn('counter', { whileOff: () => t.ev(`${G}.cm().contentDOM.querySelectorAll('.internal-embed pre > code[class*="language-ds-"]').length`) });
					const rawWhileOff = o.offResult;
					expectReplugged('(b) counter in an LP embed', o, { allowRebuild: rawWhileOff > 0 });
					if (o.rebuilds > 1) problems.push(`(b) the fallback ran ${o.rebuilds} times`);
					outcomes.push(`(b) raw fence in the embed while off: ${rawWhileOff} (${rawWhileOff > 0 ? 'the fallback may rebuild once' : 'no rebuild allowed'})`);
					await plusWrites('(b) after off/on', src, 'counter', 0, [7]);
				});
				// (c) twin callouts (identical text): one per block, each showing its own block, clicks 1, 0, 1.
				await phase('(c) twin callouts', async () => {
					const rel = 'Lifecycle/twin-callouts.md';
					await openLP(rel, 'counter', 1);
					await plusWrites('(c) before', rel, 'counter', 0, [6, 5]);
					const o = await offOn('counter');
					expectReplugged('(c) twin callouts', o);
					await plusWrites('(c) after off/on, block 1', rel, 'counter', 1, [6, 6]);
					await plusWrites('(c) after off/on, block 0', rel, 'counter', 0, [7, 6]);
					await plusWrites('(c) after off/on, block 1 again', rel, 'counter', 1, [7, 7]);
				});
				// (d) a stamina bar in a callout: the real click opens the Stamina modal, before and after.
				await phase('(d) stamina bar in a callout', async () => {
					const rel = 'Lifecycle/replug-stamina.md';
					const bar = `(${G}.roots('stamina-bar')[0])?.querySelector('.dse-stamina')`;
					await openLP(rel, 'stamina-bar', 0);
					await click(bar);
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal')`, '(d) before off/on: the real click opens the Stamina modal');
					await noModal();
					const o = await offOn('stamina-bar');
					expectReplugged('(d) stamina bar in a callout', o);
					t.expect(!o.modal, '(d) a modal was open after the off/on');
					await click(bar);
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal')`, '(d) after off/on: the real click opens the Stamina modal', 5000);
					outcomes.push('(d) after off/on the real click opened the Stamina modal');
					await noModal();
					if (t.read(rel) !== FIXTURES[rel]) problems.push('(d) the note changed although only the modal was opened');
				});
				// (e) a callout in the middle of a tall note: the redraw does not move the page (scrollTop and the card's top edge, +-1 px).
				await phase('(e) callout mid-pane in a tall note', async () => {
					const rel = 'Lifecycle/replug-mid.md';
					await openLP(rel, 'counter', 0);
					const metrics = () => t.ev(`(() => { const sc = ${G}.cm().scrollDOM; const r = ${G}.roots('counter')[0]; return { st: sc.scrollTop, top: r ? r.getBoundingClientRect().top - sc.getBoundingClientRect().top : null }; })()`);
					await plusWrites('(e) before', rel, 'counter', 0, [6]);
					await t.sleep(700);
					const before = await metrics();
					t.expect(before.st > 500, `(e) set-up: the editor is not scrolled into the note (scrollTop ${before.st})`);
					const o = await offOn('counter');
					expectReplugged('(e) callout mid-pane', o);
					const after = await metrics();
					const dSt = Math.abs(after.st - before.st);
					const dTop = Math.abs(after.top - before.top);
					outcomes.push(`(e) scrollTop ${Math.round(before.st)} -> ${Math.round(after.st)}, card top ${Math.round(before.top)} -> ${Math.round(after.top)}`);
					if (dSt > 1 || dTop > 1) problems.push(`(e) the page moved: scrollTop ${before.st} -> ${after.st}, card top ${before.top} -> ${after.top}`);
					await plusWrites('(e) after off/on', rel, 'counter', 0, [7]);
				});
				// (f) a + whose write is still pending (the 400 ms debounce) when the plugin is turned off: the unload flushes it, and the note changes under
				// the callout while no processor exists. The write lands; the callout is a card again after enable; the next + writes.
				await phase('(f) write pending at disable', async () => {
					const rel = 'Lifecycle/replug-callout.md';
					await openLP(rel, 'counter', 0);
					await plusWrites('(f) before', rel, 'counter', 0, [6]);
					const o = await offOn('counter', {
						beforeDisable: async () => {
							await t.ev(`(${plus('counter', 0)}).click()`);
							await t.sleep(30);
						},
					});
					expectReplugged('(f) write pending at disable', o, { allowRebuild: true });
					if (!same(t.counterValues(rel), [7])) problems.push(`(f) the pending write was lost: the note has ${J(t.counterValues(rel))}, want [7]`);
					await plusWrites('(f) after off/on', rel, 'counter', 0, [8]);
				});
				// (g) controls that were never broken: a plain fence in a note that also has a callout, and the callout's + in Reading view.
				await phase('(g) controls', async () => {
					const rel = 'Lifecycle/replug-mixed.md';
					await openLP(rel, 'counter', 1);
					await plusWrites('(g) before', rel, 'counter', 1, [5, 4]);
					const o = await offOn('counter', { until: `${G}.pre[1] && !${G}.pre[1].isConnected && ${G}.roots('counter')[1] && ${G}.owned(${G}.roots('counter')[1])` });
					const label = '(g) plain fence';
					if (!o.gone[1]) problems.push(`${label}: the plain fence's card is still the pre-disable DOM`);
					if (!o.owned[1]) problems.push(`${label}: the plain fence's new card is owned by no live view`);
					if (o.rebuilds !== 0) problems.push(`${label}: the fallback ran (${o.rebuilds})`);
					outcomes.push(`${label}: redrawn ${o.gone[1]}, owned ${o.owned[1]}, rebuilds ${o.rebuilds}`);
					await plusWrites('(g) plain fence after off/on', rel, 'counter', 1, [5, 5]);
					await t.ev(`(async () => { await ${G}.main.setViewState({ type: 'markdown', state: { file: ${J(rel)}, mode: 'preview' }, active: true }); return true; })()`);
					const inView = `Array.from(${G}.main.view.containerEl.querySelectorAll('.markdown-reading-view [data-dse-element="counter"]')).filter((r) => r.isConnected)`;
					await t.waitFor(`${inView}.length === 2 && ${inView}.every((r) => r.querySelector('button[aria-label^="Increase"]'))`, '(g) the counters are drawn in Reading view');
					await t.realClick(`${inView}[0].querySelector('button[aria-label^="Increase"]')`);
					if (!(await diskIs(rel, [6, 5]))) problems.push(`(g) the + in Reading view did not write: ${J(t.counterValues(rel))}`);
					else outcomes.push('(g) Reading view + wrote [6,5]');
				});
				// (h) a callout that CodeMirror has taken out of the page when the plugin is turned off (scrolled well past it: the widget keeps its DOM, detached, and its card is
				// still held by the registry). Nothing in the page to redraw at layout-ready; the editor update that puts the widget back when the note is scrolled back
				// must draw the card: a fresh root owned by the live registry, a real + writes, and the note was not rebuilt.
				await phase('(h) callout off the page at the toggle', async () => {
					const rel = 'Lifecycle/replug-far.md';
					await openLP(rel, 'counter', 0);
					await plusWrites('(h) before', rel, 'counter', 0, [6]);
					const toEnd = `(async () => { const cm = ${G}.cm(); cm.dispatch({ effects: cm.constructor.scrollIntoView(cm.state.doc.length, { y: 'end' }) }); return true; })()`;
					const toBlock = `(async () => { const cm = ${G}.cm(); const lines = cm.state.doc.toString().split('\\n'); const i = lines.findIndex((l) => /^(?:[ ]{0,3}>[ ]?)*\`\`\`ds-counter/.test(l)); cm.dispatch({ effects: cm.constructor.scrollIntoView(cm.state.doc.line(i + 1).from, { y: 'center' }) }); return true; })()`;
					let off = null;
					const sv0 = await t.ev(`${G}.sv.length`);
					const o = await offOn('counter', {
						until: 'true',
						beforeDisable: async () => {
							await t.ev(toEnd);
							await t.waitFor(`${G}.pre.every((r) => !r.isConnected)`, '(h) CodeMirror took the callout out of the page', 8000);
							off = await t.ev(`({ detached: ${G}.pre.map((r) => !r.isConnected), held: ${G}.pre.map((r) => !!${G}.reg()?.liveEntries().some((e) => e.root === r)), st: ${G}.cm().scrollDOM.scrollTop })`);
						},
					});
					t.expect(off && off.detached.every(Boolean) && off.held.every(Boolean), `(h) set-up: the callout's card must be out of the page and still held by the registry at the toggle (${J(off)})`);
					outcomes.push(`(h) at the toggle: card out of the page ${J(off.detached)}, held by the registry ${J(off.held)}, scrollTop ${Math.round(off.st)}; after enable (still off the page): rebuilds ${o.rebuilds}`);
					await t.ev(toBlock);
					let back = true;
					try {
						await t.waitFor(`${G}.roots('counter').length === 1 && ${G}.pre.every((r) => !r.isConnected) && ${G}.roots('counter').every((r) => ${G}.owned(r))`, '(h) the card is drawn again when scrolled back', 6000);
					} catch {
						back = false;
					}
					const st = await t.ev(`({ roots: ${G}.roots('counter').length, sameOld: ${G}.roots('counter').map((r) => ${G}.pre.includes(r)), owned: ${G}.roots('counter').map((r) => ${G}.owned(r)) })`);
					if (!back) problems.push(`(h) scrolled back: the card on screen is not a redrawn, owned card (${J(st)})`);
					await plusWrites('(h) after off/on and scroll back', rel, 'counter', 0, [7]);
					const rebuilds = (await t.ev(`${G}.sv.length`)) - sv0;
					if (rebuilds !== 0) problems.push(`(h) the fallback ran (${rebuilds} setViewData(.., true) call(s)) between the toggle and the click`);
					outcomes.push(`(h) scrolled back: cards ${st.roots}, old root on screen ${J(st.sameOld)}, owned ${J(st.owned)}, + wrote [7], rebuilds ${rebuilds}`);
				});
			} finally {
				await t.ev(`(async () => { if (!app.plugins.plugins['${ID}']) await app.plugins.enablePlugin('${ID}'); return true; })()`);
				await t.ev(`(() => { const P = ${G}; if (P.svOwner) P.svOwner.setViewData = P.svOrig; return true; })()`);
				await t.ev(`document.getElementById('lc-gs63-notice')?.remove()`);
				await t.ev(`(() => { const keep = ${G}.keep; app.workspace.getLeavesOfType('markdown').filter((l) => !keep.has(l)).forEach((l) => l.detach()); return true; })()`);
				for (const r of ['Lifecycle/replug-callout.md', 'Lifecycle/replug-embed-host.md', 'Lifecycle/replug-embed-src.md', 'Lifecycle/replug-stamina.md', 'Lifecycle/replug-mid.md', 'Lifecycle/replug-mixed.md', 'Lifecycle/replug-far.md', 'Lifecycle/twin-callouts.md']) await t.reset(r);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.noticesSince(m)).length === 0, `a Notice appeared: ${J(await t.noticesSince(m))}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return `after a plugin off/on a click on a card in a Live Preview callout or embed writes and the card shows the note (the cards were drawn again, owned by the live registry, the note not rebuilt): ${outcomes.join('; ')}`;
		},
	},
	{
		// SC-552: the block edit form opened on one of several identical blocks. The pencil opens the form at once (the clicked card has nothing of its own pending), but a
		// write above it (a click's write inside its 400 ms debounce, an outside edit, Sync) makes Obsidian hand the form's element to the block BELOW, or throw it away
		// (two identical blocks, or the last of them), and Save followed the element: the edit was written into the twin, and with the element thrown away the form
		// closed by itself with nothing saved. The form now pins its block when it opens (note text + fence line); Save maps that line through whatever was written since
		// and writes the block it lands on, and a form whose view Obsidian threw away stays open (strict Save: its pin or no write; plugin unload still closes it).
		// SC-549 (wide): the first click of a round pins the clicked card's block too, so a + followed within 400 ms by typing in the note or an outside edit above lands in
		// the block clicked. No timed delay anywhere: the plugin's 400 ms debounce timer is HELD (G-S45's hook) and fired by hand, and every wait is a condition.
		// Each phase: the ordering is forced by construction (the + is held; the pencil is pressed; the held write is fired), the hand-over is proved to have happened
		// BEFORE Save (the form's registry entry is on the next block down, or released), then Save / the finish, and the disk, the names, one card per block and the text
		// outside the blocks are checked. (a) LP callouts c3, + 0, form 1 · (b) LP plain p3 · (c) Reading view callouts c3 · (d) Reading view plain p3 · (e) two panes
		// (+ in LP, form in Reading view) · (f) LP c4, + 0, form 2 · (g) K: RV c2, + 0, form 1 stays open through the write and Save lands · (h) residual: LP c3, form 1, an
		// in-app outside edit of block 0 · (i) the same on disk (Reading view plain) · (k) an outside edit that also inserts text above · (l) a kept-open form closes when
		// the plugin is disabled · (m) control: the form after the click's write has landed · (n) SC-549: + on block 1 held, an in-app outside edit of block 0, fire ·
		// (o) SC-549 LP: + on block 1 held, 'Z' typed into block 0's title, fire · (p) K-strict: a kept-open form whose block was deleted writes nothing and says why ·
		// (q) a kept-open form on the unterminated trailing fence (its section redrawn by blank lines added at the end of the note) saves into that block · (r) the note navigated away in its pane, (s) its pane closed, with a pinned form open: the form closes with its view and nothing is written (a form is kept open only while its note is still shown). Before the fix, (a)-(k) FAIL and (g) (p) (q) cannot even keep the form open. SC-556: (x) (y) (xa) (ya) (xb) (zh) (z) a form on a card in a heading embed, a block embed or a hover preview (`![[src#Tracker]]`) of a long note: Save lands in the embedded block, not in an identical block outside the section (Reading view, Live Preview), and an outside edit of the embedded block writes nothing. SC-556: (v) a form that is not kept open (three plain twins, Reading view) whose own block is edited from outside while it is open, (w) the same with the block deleted: Save writes nothing, one Notice, the form stays open, the outside change is kept (base: the edit lands in the identical twin that is left).
		id: 'G-S64',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const { FORM, SAVE } = formKit(t);
			const problems = t.problems();
			const outcomes = [];
			const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
			const namesOf = (rel) => (t.read(rel).match(/^(?:> ?)*name: (\w+)$/gm) ?? []).map((s) => s.replace(/^(?:> ?)*name: /, ''));
			const outsideBlocks = (text) => text.split('\n').map((l) => l.replace(/^(?:> ?)+/, '')).join('\n').replace(/^```ds-[\w-]+\n[\s\S]*?\n```$/gm, '');
			const C3 = 'Lifecycle/twin-callouts-3.md';
			const C2 = 'Lifecycle/twin-callouts.md';
			const C4 = 'Lifecycle/twin-callouts-4.md';
			const P2 = 'Lifecycle/twin-pair.md';
			const P3 = 'Lifecycle/twin-triplets.md';
			const UT = 'Lifecycle/form-pin-unterminated.md';
			const P3D = 'Lifecycle/form-strict-triplets.md';
			const ALL = [C3, C2, C4, P2, P3, UT, P3D, 'Lifecycle/gs64-emb-src.md', 'Lifecycle/gs64-emb-host.md', 'Lifecycle/gs64-embb-src.md', 'Lifecycle/gs64-embb-host.md', 'Lifecycle/gs64-hov-host.md', 'Lifecycle/gs584-hov-short.md', 'Lifecycle/gs584-hov-short-host.md', 'Lifecycle/gs584-hov-head-host.md', 'Lifecycle/gs584-hov-head-src.md', 'Lifecycle/gs584-hov-twin.md', 'Lifecycle/gs584-hov-twin-host.md', 'Lifecycle/gs584-cal-src.md', 'Lifecycle/gs584-cal-host.md'];
			await t.ev(`(() => { if (!document.getElementById('lc-gs64-notice')) { const st = document.createElement('style'); st.id = 'lc-gs64-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`(${gs64Page.toString()})()`);
			const A = 'window.__gs64.A';
			const B = 'window.__gs64.B';
			const stOf = (mode) => (mode === 'rv' ? { mode: 'preview' } : { mode: 'source', source: false });
			const blocksOf = (rel) => (FIXTURES[rel].match(/```ds-counter/g) ?? []).length;
			const formOpen = () => t.ev(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`);
			// ---- the plugin's 400 ms debounce timer, held and fired by hand (G-S45's hook)
			const holdOn = () =>
				t.ev(`(() => { const w = window; const h = { held: [], next: -1, set: w.setTimeout, clear: w.clearTimeout }; w.__gs64Hold = h;
					w.setTimeout = function (fn, delay, ...args) { if (delay === 400 && new Error().stack.includes('draw-steel-elements')) { const id = h.next--; h.held.push({ id, fn, args }); return id; } return h.set.call(w, fn, delay, ...args); };
					w.clearTimeout = function (id) { const i = h.held.findIndex((x) => x.id === id); if (i >= 0) { h.held.splice(i, 1); return undefined; } return h.clear.call(w, id); };
					return true; })()`);
			const heldCount = () => t.ev(`window.__gs64Hold ? window.__gs64Hold.held.length : -1`);
			const fireHeld = () => t.ev(`(() => { const x = window.__gs64Hold.held.shift(); x.fn(...x.args); return true; })()`);
			const holdOff = () => t.ev(`(() => { const h = window.__gs64Hold; if (!h) return 0; window.setTimeout = h.set; window.clearTimeout = h.clear; const n = h.held.length; delete window.__gs64Hold; return n; })()`);
			async function park() {
				for (const L of [A, B]) if (await t.ev(`!!(${L}) && !!(${L}).view && (${L}).view.getMode?.() === 'source'`)) await t.ev(`(${L}).view.editor.setCursor({ line: 0, ch: 0 })`);
			}
			/** Live Preview draws only the blocks near the viewport: bring every block of `leaf` into view once (never count widgets without it, SC-543). */
			const showAll = async (leaf, n) => {
				if (!(await t.ev(`(${leaf}).view.getMode() === 'source'`))) return;
				for (let b = 0; b < n; b++) {
					await t.ev(`(() => { const L = ${leaf}; const cm = L.view.editor.cm; const fl = window.__gs64.fences(cm); const pos = cm.state.doc.line(fl[${b}] + 1).from; L.view.editor.scrollIntoView({ from: L.view.editor.offsetToPos(pos), to: L.view.editor.offsetToPos(pos) }, true); return true; })()`);
					await t.waitFor(`window.__gs64.cardsRaw(${leaf}).some((c) => c.block === ${b})`, `block ${b} is drawn`);
				}
			};
			/** One markdown leaf (A) in `mode` on `rel`, every card drawn, the cursor parked; the note is the fixture. */
			const open = async (rel, mode) => {
				const n = blocksOf(rel);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); window.__gs64.A = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); window.__gs64.B = null; return true; })()`);
				await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); })()`);
				await t.reset(rel);
				await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: ${J(rel)}, ...${J(stOf(mode))} }, active: true }); })()`);
				await t.waitFor(`(${A}).view?.file?.path === ${J(rel)}`, `${rel}: opened`);
				await park();
				await showAll(A, n);
				await t.waitFor(`window.__gs64.cards(${A}).length === ${n}`, `${rel}: every card is drawn`);
				await park();
			};
			const openB = async (rel, mode) => {
				const n = blocksOf(rel);
				await t.ev(`(async () => { const leaf = app.workspace.getLeaf('split', 'vertical'); window.__gs64.B = leaf; await leaf.setViewState({ type: 'markdown', state: { file: ${J(rel)}, ...${J(stOf(mode))} }, active: true }); })()`);
				await t.waitFor(`(${B}).view?.file?.path === ${J(rel)}`, `${rel}: pane B opened`);
				await park();
				await showAll(B, n);
				await t.waitFor(`window.__gs64.cards(${B}).length === ${n}`, `${rel}: every card of pane B is drawn`);
			};
			const incr = (leaf, block) => `(window.__gs64.root(${leaf}, ${block})?.querySelector('button[aria-label^="Increase"]'))`;
			const pencilOf = (leaf, block) => `(window.__gs64.root(${leaf}, ${block})?.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
			/** The registry entry of the card at `block`, remembered as `slot` (the form's, or the clicked card's). */
			const remember = (slot, leaf, block) => t.ev(`(() => { window.__gs64.slot = window.__gs64.slot ?? {}; window.__gs64.slot[${J(slot)}] = window.__gs64.entryOfRoot(window.__gs64.root(${leaf}, ${block})); return !!window.__gs64.slot[${J(slot)}]; })()`);
			const whereIs = (slot, leaf) => t.ev(`window.__gs64.where(${leaf}, window.__gs64.slot[${J(slot)}])`);
			/** Press Enter on a block's pencil (the Live Preview pencil cannot be clicked with the mouse, SC-523). */
			const pressPencil = async (label, leaf, block) => {
				await t.waitFor(`!!${pencilOf(leaf, block)}`, `${label}: the Edit pencil is drawn`);
				t.expect(await remember('form', leaf, block), `${label}: no registry entry for the card of block ${block}`);
				await t.ev(`${pencilOf(leaf, block)}.focus({ focusVisible: true })`);
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
			};
			/** Proof that the hand-over happened before Save: the entry is on the next block down, or released (its element was thrown away). */
			const waitHandedOver = (label, slot, leaf, from) =>
				t.waitFor(`(() => { const w = window.__gs64.where(${leaf}, window.__gs64.slot[${J(slot)}]); return w.released || w.block === ${from + 1}; })()`, `${label}: Obsidian handed the card of block ${from} to the block below (or threw it away)`, 10000);
			const waitDisk = async (label, rel, test, what) => {
				const t0 = Date.now();
				while (!test()) {
					if (Date.now() - t0 > 10000) throw t.fail(`${label}: ${what}; the note is ${J(t.read(rel))}`);
					await t.sleep(60);
				}
			};
			const typeRename = async (label, from, to) => {
				t.expect(await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace('name: ${from}', 'name: ${to}'); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`), `${label}: the form has no raw box`);
				await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${label}: Save is enabled`);
			};
			const clickSave = async (label) => {
				await t.ev(`(${SAVE}).click()`);
				await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, `${label}: the form closed after Save`, 10000);
			};
			/** Waits (a condition, max 8 s) until every card of every pane shows its block's value and name: the redraws have finished. */
			const settle = async (rel, leaves) => {
				const n = blocksOf(rel);
				let shown = [];
				const t0 = Date.now();
				for (;;) {
					const disk = t.counterValues(rel);
					const names = namesOf(rel);
					let ok = true;
					shown = [];
					for (const [k, mode] of leaves) {
						const leaf = k === 'B' ? B : A;
						await showAll(leaf, n);
						const cards = await t.ev(`window.__gs64.cards(${leaf})`);
						shown.push(`${k}:${mode}[${cards.map((c) => c.block + ':' + c.name + '=' + c.value).join(' ')}]`);
						if (cards.length !== n || cards.some((c) => c.value !== disk[c.block] || c.name !== names[c.block])) ok = false;
					}
					if (ok || Date.now() - t0 > 8000) break;
					await t.sleep(80);
				}
				return shown;
			};
			/** The picture must be the note: every card shows its block's value and name. */
			const judge = async (label, rel, want, wantNames, leaves, outsideText = FIXTURES[rel]) => {
				const n = blocksOf(rel);
				const shown = await settle(rel, leaves);
				await park();
				const disk = t.counterValues(rel);
				const names = namesOf(rel);
				if (!same(disk, want)) problems.push(`${label}: the blocks hold ${J(disk)}, expected ${J(want)}`);
				if (wantNames && !same(names, wantNames)) problems.push(`${label}: the note's names are ${J(names)}, expected ${J(wantNames)}`);
				for (const [k, mode] of leaves) {
					const cards = await t.ev(`window.__gs64.cards(${k === 'B' ? B : A})`);
					if (cards.length !== n) problems.push(`${label}: pane ${k} (${mode}) draws ${cards.length} card(s) for ${n} blocks`);
					for (const c of cards) {
						if (c.value !== disk[c.block]) problems.push(`${label}: pane ${k} (${mode}) card of block ${c.block} shows ${c.value}, the block holds ${disk[c.block]}`);
						if (c.name !== names[c.block]) problems.push(`${label}: pane ${k} (${mode}) card of block ${c.block} is named ${c.name}, the block is ${names[c.block]}`);
					}
				}
				if (outsideBlocks(t.read(rel)) !== outsideBlocks(outsideText)) problems.push(`${label}: the note's text outside the blocks changed`);
				outcomes.push(`${label}: disk ${J(disk)} names ${J(names)} cards ${shown.join(' ')}`);
			};
			const cleanupForm = async () => {
				await t.ev(`(async () => { if (!app.plugins.plugins['draw-steel-elements']) await app.plugins.enablePlugin('draw-steel-elements'); return true; })()`);
				if (await formOpen()) {
					await t.key('Escape', 'Escape', 27);
					await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, 'the form closed on Escape').catch(() => {});
				}
				await holdOff();
			};
			const noNotices = async (label, mk, allow = null) => {
				const ns = (await t.noticesSince(mk)).filter((x) => !(allow && allow.test(x)));
				if (ns.length) problems.push(`${label}: a Notice appeared: ${J(ns)}`);
			};
			/** The form's card is kept: a forced start for the phases that need a form on the lower of two identical callouts (the view is thrown away). */
			const keptForm = async (label, rel, mode = 'rv') => {
				await open(rel, mode);
				const before = t.read(rel);
				await holdOn();
				await t.realClick(incr(A, 0));
				await t.waitFor(`window.__gs64Hold && window.__gs64Hold.held.length === 1`, `${label}: the click's write is held (one debounce timer)`);
				await pressPencil(label, A, 1);
				await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${label}: the edit form opened`);
				t.expect((await heldCount()) === 1 && t.read(rel) === before, `${label}: the held write is not the only thing pending / the note already changed`);
				await fireHeld();
				await holdOff();
				await waitHandedOver(label, 'form', A, 1);
				const at = await whereIs('form', A);
				t.expect(at.released, `${label}: expected the form's view to be thrown away, found ${J(at)}`);
				t.expect(await formOpen(), `${label}: the form closed by itself (${J(at)})`);
			};
			/**
			 * One form phase. `how`: 'click' = the + on block `plus` is held, the pencil of `form` is pressed, the held write is fired; 'inapp' / 'disk' = the form is opened
			 * and block 0's value is set to 7 from outside (in-app vault.process / a file write); 'shift' = the same plus a paragraph inserted above the blocks.
			 * `kept`: the form's view is thrown away by the redraw (2 twins / the last twin): the form must STAY open. `finish`: 'save' (default), 'keep' (leave it open), 'strict'.
			 */
			const formCase = async (label, { rel, mode, panes = null, how, plus = 0, form, want, names, kept = false }) => {
				const leaves = [['A', mode], ...(panes ? [['B', panes]] : [])];
				const formLeaf = panes ? B : A;
				const mk = await t.mark();
				try {
					await open(rel, mode);
					if (panes) await openB(rel, panes);
					const before = t.read(rel);
					if (how === 'click') {
						await holdOn();
						await remember('clicked', A, plus);
						await t.realClick(incr(A, plus));
						await t.waitFor(`window.__gs64Hold && window.__gs64Hold.held.length === 1`, `${label}: the click's write is held (one debounce timer)`);
						t.expect(t.read(rel) === before, `${label}: the note changed before the pencil (not inside the debounce): ${J(t.read(rel))}`);
					}
					await pressPencil(label, formLeaf, form);
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${label}: the edit form opened`);
					if (how === 'click') {
						t.expect((await heldCount()) === 1, `${label}: ${await heldCount()} timer(s) held after the form opened, expected the click's one`);
						await fireHeld();
						await holdOff();
					} else {
						const value7 = (c) => c.replace(/current_value: 5/, 'current_value: 7');
						if (how === 'disk') fs.writeFileSync(path.join(vault, rel), value7(before));
						else if (how === 'shift') await t.edit(rel, J(value7(before).replace('\n\nTOP\n\n', '\n\nTOP\n\nNEW PARAGRAPH\n\n')));
						else await t.edit(rel, J(value7(before)));
					}
					await waitHandedOver(label, 'form', formLeaf, form);
					const at = await whereIs('form', formLeaf);
					t.expect(!kept || at.released, `${label}: expected the form's view to be thrown away, found ${J(at)}`);
					t.expect(await formOpen(), `${label}: the form closed by itself before Save (${J(at)})`);
					await typeRename(label, 'Twin', 'Edited');
					await clickSave(label);
					await waitDisk(label, rel, () => t.read(rel).includes('name: Edited'), 'the edit never reached the note');
					await judge(label, rel, want, names, leaves, how === 'shift' ? FIXTURES[rel].replace('\n\nTOP\n\n', '\n\nTOP\n\nNEW PARAGRAPH\n\n') : FIXTURES[rel]);
					const holders = await t.ev('window.__gs64.holders()');
					if (holders !== 0) problems.push(`${label}: ${holders} component(s) left on the registry after Save (a closed form was kept open)`);
					outcomes.push(`${label}: form's card ${J(at.released ? 'released' : 'on block ' + at.block)} at Save, registry holders ${holders}`);
					await noNotices(label, mk);
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await cleanupForm();
				}
			};
			/** (m) control: the form opened AFTER the click's write has landed and the redraws have finished. */
			const lateCase = async (label) => {
				const mk = await t.mark();
				try {
					await open(C3, 'lp');
					await t.realClick(incr(A, 0));
					await waitDisk(label, C3, () => t.counterValues(C3)[0] === 6, 'the click never reached the note');
					await settle(C3, [['A', 'lp']]);
					await pressPencil(label, A, 1);
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${label}: the edit form opened`);
					await typeRename(label, 'Twin', 'Edited');
					await clickSave(label);
					await waitDisk(label, C3, () => t.read(C3).includes('name: Edited'), 'the edit never reached the note');
					await judge(label, C3, [6, 5, 5], ['Twin', 'Edited', 'Twin'], [['A', 'lp']]);
					await noNotices(label, mk);
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await cleanupForm();
				}
			};
			/** (n), (o) SC-549: the + on block 1 is held, something above it makes Obsidian hand its card to the block below, then the held write is fired. */
			const wideCase = async (label, { mode, how, want, allowNotice = null }) => {
				const mk = await t.mark();
				try {
					await open(C3, mode);
					const before = t.read(C3);
					await holdOn();
					await remember('clicked', A, 1);
					await t.realClick(incr(A, 1));
					await t.waitFor(`window.__gs64Hold && window.__gs64Hold.held.length === 1`, `${label}: the click's write is held (one debounce timer)`);
					if (how === 'inapp') await t.edit(C3, J(before.replace(/current_value: 5/, 'current_value: 7')));
					else {
						// a typed character in the upper callout's title line (the editor changes; nothing is saved yet)
						await t.ev(`(() => { const ed = (${A}).view.editor; const k = ed.getValue().split('\\n').findIndex((l) => /^> \\[!note\\] Camp/.test(l)); ed.replaceRange('Z', { line: k, ch: ed.getLine(k).length }); return k; })()`);
					}
					await waitHandedOver(label, 'clicked', A, 1);
					// GH #367: the card is moved back to its own block and writes at once, which takes its timer out of the queue: nothing is then left to fire
					if ((await heldCount()) > 0) await fireHeld();
					await holdOff();
					await waitDisk(label, C3, () => t.counterValues(C3).filter((v) => v === 6).length === 1, "the click's write never reached the note");
					if (how === 'type') {
						// Obsidian merges the file's change into the dirty editor on its own schedule; saving before that would write the editor's old text over the note
						await t.waitFor(`(${A}).view.editor.getValue().includes('current_value: 6') && (${A}).view.editor.getValue().includes('CampZ')`, `${label}: the editor took the written value`, 10000);
						await t.ev(`(async () => { await (${A}).view.save(); })()`);
					}
					await judge(label, C3, want, null, [['A', mode]], how === 'type' ? FIXTURES[C3].replace('[!note] Camp', '[!note] CampZ') : FIXTURES[C3]);
					await noNotices(label, mk, allowNotice);
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await cleanupForm();
				}
			};
			/** (l) a kept-open form closes when the plugin is disabled; (p) its Save is strict: its block was deleted from outside, so nothing is written and the Notice says why. */
			const keptCase = async (label, finish, rel = C2, mode = 'rv') => {
				const mk = await t.mark();
				try {
					await keptForm(label, rel, mode);
					await typeRename(label, 'Twin', 'Edited');
					if (finish === 'plugin-off' || finish === 'plugin-off-click') {
						const beforeOff = t.read(rel);
						await t.ev(`(async () => { await app.plugins.disablePlugin('draw-steel-elements'); })()`);
						await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, `${label}: the form closed when the plugin was disabled`, 10000);
						t.expect(t.read(rel) === beforeOff, `${label}: disabling the plugin with the form open changed the note: ${J(t.read(rel))}`);
						await t.ev(`(async () => { await app.plugins.enablePlugin('draw-steel-elements'); })()`);
						await t.waitFor(`!!app.plugins.plugins['draw-steel-elements']?.viewRegistry && window.__gs64.cardsRaw(${A}).length === 2`, `${label}: the plugin is back and both cards are drawn`, 20000);
						await t.ev(PAGE_HELPERS);
						if (finish === 'plugin-off-click') {
							// SC-545 together with a kept-open form: the cards are drawn again after the off/on and a click lands in the block clicked
							await showAll(A, 2);
							await t.realClick(incr(A, 1));
							await waitDisk(label, rel, () => t.counterValues(rel)[1] === 6, 'the click on the redrawn card never reached the note');
							await judge(label, rel, [6, 6], ['Twin', 'Twin'], [['A', mode]]);
						}
						await noNotices(label, mk);
						outcomes.push(`${label}: closed with the plugin, the note unchanged${finish === 'plugin-off-click' ? ', the redrawn card counts in its own block' : ''}`);
						return;
					}
					// the form's block (the lower one) is deleted from outside and the upper one holds the form's own body again, so a write that fell back to
					// "the block that holds this body" would land in the upper block; the strict Save must refuse instead
					// back to the fixture's text (the click rewrote the upper block's keys, and it would no longer hold the form's body), minus the lower block
					const lines = FIXTURES[rel].split('\n');
					const starts = lines.flatMap((l, i) => (l === '> [!note] Camp' || l === '```ds-counter' ? [i] : []));
					let end = starts[1];
					if (lines[end].startsWith('>')) while (lines[end + 1]?.startsWith('>')) end++;
					else end = lines.indexOf('```', end + 1);
					lines.splice(starts[1], end - starts[1] + 1);
					const gone = lines.join('\n');
					await t.edit(rel, J(gone));
					const mp = await t.mark();
					await t.ev(`(${SAVE}).click()`);
					await t.waitFor(`__lc.notices.some((x) => x.n > ${mp})`, `${label}: Save said nothing`, 10000);
					const ns = await t.noticesSince(mp);
					t.expect(ns.length === 1 && /was not saved/.test(ns[0]), `${label}: expected the one 'not saved' Notice, got ${J(ns)}`);
					t.expect(await formOpen(), `${label}: the form closed on a Save that wrote nothing`);
					t.expect(t.read(rel) === gone, `${label}: the note changed: ${J(t.read(rel))}`);
					outcomes.push(`${label}: Save wrote nothing, one Notice (${ns[0].slice(0, 60)}...), the form stayed open`);
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await cleanupForm();
				}
			};
			/** (t) a form that was cancelled is not kept open when its view is thrown away later: the registry holds nothing for it. */
			const cancelCase = async (label) => {
				const mk = await t.mark();
				try {
					await open(C2, 'rv');
					const before = t.read(C2);
					await pressPencil(label, A, 1);
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${label}: the edit form opened`);
					await t.key('Escape', 'Escape', 27);
					await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, `${label}: the form closed on Escape`);
					await t.edit(C2, J(before.replace(/current_value: 5/, 'current_value: 7'))); // the upper block is written: Obsidian throws the lower card's element away
					await waitHandedOver(label, 'form', A, 1);
					const at = await whereIs('form', A);
					t.expect(at.released, `${label}: expected the cancelled form's view to be thrown away, found ${J(at)}`);
					await settle(C2, [['A', 'rv']]);
					const holders = await t.ev('window.__gs64.holders()');
					t.expect(holders === 0, `${label}: ${holders} component(s) left on the registry for a form that was cancelled`);
					outcomes.push(`${label}: registry holders ${holders}`);
					await noNotices(label, mk);
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await cleanupForm();
				}
			};
			/**
			 * (q) a kept-open form on the unterminated trailing fence: an outside edit adds blank lines at the end of the note, so Obsidian draws that section again
			 * (its text changed) and throws the old element away while the note is still shown; the pin places the write in the trailing block (a strict Save).
			 */
			const unterminatedCase = async (label) => {
				const mk = await t.mark();
				try {
					await open(UT, 'rv');
					const before = t.read(UT);
					await pressPencil(label, A, 1);
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${label}: the edit form opened`);
					await t.edit(UT, J(before + '\n\n'));
					await t.waitFor(`window.__gs64.slot.form.released === true`, `${label}: the card's view was thrown away by the redraw`, 10000);
					t.expect(await formOpen(), `${label}: the form closed when its card was redrawn`);
					await typeRename(label, 'Twin', 'Edited');
					await clickSave(label);
					const fix = FIXTURES[UT];
					const at = fix.lastIndexOf('```ds-counter');
					await waitDisk(label, UT, () => t.read(UT).includes('name: Edited'), 'the edit never reached the note');
					const now = t.read(UT);
					// (the raw box of an unterminated block carries the source's trailing newline, so the written block can end with one blank line - the same on the base build, not this ticket's)
					t.expect(now.startsWith(fix.slice(0, at)) && /^```ds-counter\nname: Edited\ncurrent_value: 5\nmax_value: 20\nmin_value: 0\n\n?```\n+$/.test(now.slice(at)), `${label}: the note is not the closed twin untouched + the edited trailing block: ${J(now)}`);
					outcomes.push(`${label}: the trailing block got the edit, the closed twin untouched`);
					await noNotices(label, mk);
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await cleanupForm();
				}
			};
			/**
			 * (v), (w) SC-556 (`rel`: a note of its own per phase, since a dropped write's Notice is shown once per note per 5 s): a form whose card is NOT kept open (three plain twins, Reading view; Obsidian reuses the card's element for a block further down) and whose OWN block
			 * is edited ('edit', on disk) or deleted ('delete', in-app) from outside while it is open: Save writes nothing, the one Notice says so, the form stays open and the
			 * outside change is kept. Base: Save follows the element / searches by body and writes the identical twin that is left (the note then holds an `Edited` block nobody opened).
			 */
			const strictCase = async (label, how, rel) => {
				const mk = await t.mark();
				try {
					await open(rel, 'rv');
					const before = t.read(rel);
					await pressPencil(label, A, 1);
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${label}: the edit form opened`);
					await typeRename(label, 'Twin', 'Edited');
					let outside;
					if (how === 'edit') {
						const parts = before.split('current_value: 5');
						outside = parts[0] + 'current_value: 5' + parts[1] + 'current_value: 9' + parts.slice(2).join('current_value: 5');
						fs.writeFileSync(path.join(vault, rel), outside);
					} else {
						const lines = before.split('\n');
						const starts = lines.flatMap((l, i) => (l === '```ds-counter' ? [i] : []));
						lines.splice(starts[1], lines.indexOf('```', starts[1] + 1) - starts[1] + 2); // the middle block and the blank line after it
						outside = lines.join('\n');
						await t.edit(rel, J(outside));
					}
					const want = t.counterValues(rel);
					await t.waitFor(`(() => { const c = window.__gs64.cards(${A}); return c.length === ${want.length} && JSON.stringify(c.map((x) => x.value)) === ${J(JSON.stringify(want))}; })()`, `${label}: every card shows the outside change`, 10000);
					const at = await whereIs('form', A);
					t.expect(await formOpen(), `${label}: the form closed by itself before Save (${J(at)})`);
					const mp = await t.mark();
					await t.ev(`(${SAVE}).click()`);
					await t.waitFor(`__lc.notices.some((x) => x.n > ${mp})`, `${label}: Save said nothing`, 10000).catch(async (e) => {
						throw t.fail(`${e.message} | the form is ${(await formOpen()) ? 'open' : 'closed'}, the note is ${J(t.read(rel))}, the outside text was ${J(outside)}`);
					});
					const ns = await t.noticesSince(mp);
					const text = `Draw Steel Elements: a change to a block in ${rel.split('/').pop().replace(/\.md$/, '')} was not saved \u2014 the block changed on disk first.`;
					t.expect(ns.length === 1 && ns[0] === text, `${label}: expected the one Notice ${J(text)}, got ${J(ns)}`);
					t.expect(await formOpen(), `${label}: the form closed on a Save that wrote nothing`);
					t.expect(t.read(rel) === outside, `${label}: the note changed on Save: ${J(t.read(rel))}`);
					const holders = await t.ev('window.__gs64.holders()');
					outcomes.push(`${label}: the form's card ${J(at.released ? 'released (kept open)' : 'on block ' + at.block)} at Save, Save wrote nothing, one Notice, the form stayed open, the note is the outside text, registry holders ${holders}`);
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await cleanupForm();
				}
			};
			/**
			 * (x), (y), (xa), (ya), (xb), (z) SC-556: a block edit form on a card inside an EMBED of part of a note: a HEADING embed (`![[src#Tracker]]`) of a long note, or (kind 'block') a BLOCK embed (`![[src#^id]]`) of the lower of two identical blocks. Obsidian gives such a block only the section's text, so its
			 * pin is rebased onto the whole note (ReadingModeBlockHost.rebaseCardPin); without that every Save of a note over ~400 lines outside the section was refused ("changed on disk first")
			 * although nothing had changed (r6: the pin is now rebased by the embed's own link, verified against the note; a block embed with an identical block elsewhere used to write the OTHER block;
			 * 'plus' = the + on the card and at once its pencil: the section text Obsidian reports is stale when the form opens). `how`: 'save' = Save lands in the embedded block (an identical counter outside the section, above it, is untouched, every other byte too);
			 * 'edit' = the embedded block is edited from outside while the form is open: nothing is written into the twin, and if the form is still open Save writes nothing and says why.
			 */
			const embedCase = async (label, how, mode, kind = 'heading') => {
				const SRC = kind === 'callout' ? 'Lifecycle/gs584-cal-src.md' : kind === 'block' ? 'Lifecycle/gs64-embb-src.md' : 'Lifecycle/gs64-emb-src.md';
				const HOST = kind === 'callout' ? 'Lifecycle/gs584-cal-host.md' : kind === 'block' ? 'Lifecycle/gs64-embb-host.md' : 'Lifecycle/gs64-emb-host.md';
				const mk = await t.mark();
				try {
					await t.reset(SRC);
					await t.reset(HOST);
					await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); window.__gs64.A = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); window.__gs64.B = null; return true; })()`);
					await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); })()`);
					await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: ${J(HOST)}, ...${J(stOf(mode))} }, active: true }); })()`);
					await t.waitFor(`(${A}).view?.file?.path === ${J(HOST)}`, `${label}: the host note opened`);
					const E = `app.plugins.plugins['draw-steel-elements'].viewRegistry.liveEntries().filter((e) => e.host.sourcePath === ${J(SRC)} && e.root.isConnected)`;
					await t.waitFor(`${E}.length === 1`, `${label}: one live card of the embedded section`, 15000);
					t.expect(await t.ev(`!!${E}[0].root.closest('.internal-embed, .markdown-embed')`), `${label}: the card is not inside an embed element (the pin rebase is keyed on it)`);
					const pencil = `(${E}[0].root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
					await t.waitFor(`!!${pencil}`, `${label}: the Edit pencil is drawn`);
					// 'plus': the + on the card and, at once, its pencil: the + is written first (SC-519) and the embed has not been redrawn yet when the form opens,
					// so the section text Obsidian reports for the block is still the old one (value 5) while the note holds 6
					if (how === 'plus') await t.ev(`${E}[0].root.querySelector('button[aria-label^="Increase"]').click()`);
					await t.ev(`${pencil}.focus({ focusVisible: true })`);
					await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
					await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${label}: the edit form opened`);
					await t.sleep(300); // the pin's rebase (one cachedRead) is long done
					await typeRename(label, 'Twin', 'Edited');
					const before = t.read(SRC);
					const tracker = kind !== 'heading' ? before.lastIndexOf('name: Twin') : before.indexOf('name: Twin', before.indexOf('## Tracker')); // the embedded block's name line
					const blockEnd = before.indexOf('```', tracker);
					if (how === 'save' || how === 'plus') {
						await clickSave(label);
						await waitDisk(label, SRC, () => t.read(SRC).includes('name: Edited'), 'the edit never reached the note (Save refused or written elsewhere)');
						const now = t.read(SRC);
						let block = before.slice(tracker, blockEnd).replace('name: Twin', 'name: Edited');
						if (how === 'plus') block = block.replace('current_value: 5', 'current_value: 6');
						const want = before.slice(0, tracker) + block + before.slice(blockEnd);
						t.expect(now === want, `${label}: the note is not "the embedded block edited, every other byte untouched": ${J(now.slice(0, 80))}... (the other block ${kind === 'block' ? 'above' : 'above the section'} is the twin)`);
						t.expect((now.match(/name: Twin/g) ?? []).length === 1 && (now.match(/name: Edited/g) ?? []).length === 1, `${label}: the identical block outside the section was touched`);
						await noNotices(label, mk);
						outcomes.push(`${label}: Save landed in the embedded block (${before.split('\n').length} lines in the note), the twin above and every other byte untouched, no Notice`);
					} else {
						const outside = before.slice(0, tracker) + before.slice(tracker).replace('current_value: 5', 'current_value: 9');
						fs.writeFileSync(path.join(vault, SRC), outside);
						await waitDisk(label, SRC, () => t.read(SRC) === outside, 'the outside edit is not on disk');
						await t.waitFor(`(() => { const e = ${E}; return e.length === 0 || e.some((x) => Array.from(x.root.querySelectorAll('input')).some((i) => i.value === '9')); })() || !document.querySelector('.modal-container .dse-modal')`, `${label}: the embed shows the outside change (or the form closed with its view)`, 10000);
						if (await formOpen()) {
							const mp = await t.mark();
							await t.ev(`(${SAVE}).click()`);
							await t.waitFor(`__lc.notices.some((x) => x.n > ${mp})`, `${label}: Save said nothing`, 10000);
							const ns = await t.noticesSince(mp);
							t.expect(ns.length === 1 && /was not saved/.test(ns[0]), `${label}: expected the one 'not saved' Notice, got ${J(ns)}`);
							t.expect(await formOpen(), `${label}: the form closed on a Save that wrote nothing`);
							outcomes.push(`${label}: the form stayed open; Save wrote nothing, one Notice`);
						} else {
							outcomes.push(`${label}: the form closed with its embed's redraw; nothing was written`);
						}
						t.expect(t.read(SRC) === outside, `${label}: the note changed after the outside edit: ${J(t.read(SRC).slice(0, 80))}`);
						t.expect(!t.read(SRC).includes('name: Edited'), `${label}: the edit was written into a block of the note`);
					}
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await cleanupForm();
				}
			};
			/**
			 * (zh) SC-556 / SC-596: a form on the card of a HOVER PREVIEW of a block link (`[[note#^id]]`) of a short note with an identical block above the linked one. The preview card has no
			 * `src` and is given only the block's text (which occurs twice), so the text cannot say which block it shows. SC-596: the hover's own link does (the `hover-link` record, `^id` under the
			 * lower block, checked by `cardLinkLine` exactly as a card's + is since SC-594): Save lands in the LINKED block, the block above is never written, no Notice. (Before SC-596 the form's pin was
			 * placed by a text search that cannot tell the two apart and Save wrote NOTHING with a Notice; before r8 the part's pin was mapped against the whole note and landed on the block ABOVE.)
			 */
			const hoverCase = async (label) => {
				const SRC = 'Lifecycle/gs64-embb-src.md';
				const HOST = 'Lifecycle/gs64-hov-host.md';
				const mk = await t.mark();
				try {
					await t.reset(SRC);
					await t.reset(HOST);
					await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); window.__gs64.A = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); window.__gs64.B = null; return true; })()`);
					await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); })()`);
					await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: ${J(HOST)}, mode: 'preview' }, active: true }); })()`);
					await t.waitFor(`!!document.querySelector('.workspace-leaf.mod-active a.internal-link')`, `${label}: the link is drawn`);
					await t.ev(`(() => { const a = document.querySelector('.workspace-leaf.mod-active a.internal-link'); const leaf = app.workspace.getMostRecentLeaf(); app.workspace.trigger('hover-link', { event: new MouseEvent('mouseover', { ctrlKey: true, metaKey: true, clientX: 200, clientY: 200 }), source: 'preview', hoverParent: leaf.view, targetEl: a, linktext: a.getAttribute('data-href'), sourcePath: ${J(HOST)} }); return true; })()`);
					const E = `app.plugins.plugins['draw-steel-elements'].viewRegistry.liveEntries().filter((e) => e.host.sourcePath === ${J(SRC)} && e.root.isConnected && e.root.closest('.hover-popover'))`;
					await t.waitFor(`${E}.length >= 1`, `${label}: a card in the hover preview`, 15000);
					t.expect(await t.ev(`!${E}[0].host.containerEl.closest('.internal-embed[src], .markdown-embed[src]')`), `${label}: the preview card has a src after all (this phase is about the shape that has none)`);
					const pencil = `(${E}[0].root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
					await t.waitFor(`!!${pencil}`, `${label}: the Edit pencil is drawn in the preview`);
					await t.ev(`${pencil}.click()`);
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${label}: the edit form opened`, 10000);
					await t.sleep(300);
					await typeRename(label, 'Twin', 'Edited');
					const before = t.read(SRC);
					await clickSave(label);
					await waitDisk(label, SRC, () => t.read(SRC).includes('name: Edited'), 'the edit never reached the note (Save refused or written elsewhere)');
					const now = t.read(SRC);
					const at = before.lastIndexOf('name: Twin'); // the linked block is the lower one (it carries the ^id)
					t.expect(now === before.slice(0, at) + 'name: Edited' + before.slice(at + 'name: Twin'.length), `${label}: the note is not "the linked block edited, every other byte untouched": ${J(now)}`);
					await noNotices(label, mk);
					outcomes.push(`${label}: the hover card has no src; Save landed in the linked block (the hover's link places it), the block above untouched, no Notice`);
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await cleanupForm();
					await t.ev(`(() => { document.querySelectorAll('.popover.hover-popover').forEach((p) => p.remove()); return true; })()`);
				}
			};
			/**
			 * (zk)-(zn) SC-584: a form on the card of a HOVER PREVIEW (no `src`, so its pin starts partial) opened with + on the card and at once its pencil. The + is on disk when the form opens
			 * (value 6) but the section text Obsidian reports for the preview is still the old one (5), so neither the link nor the text can place the pin: the pin is the position of the
			 * card's own + write (ReadingModeBlockHost `lastWrite`, SC-584 r3), judged against the note by the usual pin rules. `kind`: 'short' = a note with ONE counter: Save lands in it and nothing else changes; 'heading' = a hover of
			 * `[[long note#Tracker]]` whose note has another counter (value 3) above the section: Save lands in the Tracker counter, the other is untouched; 'twin' = the upper counter
			 * already holds 6, so after the + on the LOWER one two blocks read the same when the form opens: Save still lands in the LOWER one (the position, not a search for the body), the upper is untouched; 'edit' = as
			 * 'short', then ONE outside write edits the form's own block AND appends a block with the old body: a Save that searched the note for the body would write that block; here nothing is
			 * written into it (if the preview and its form are still there, Save writes nothing and shows the Notice).
			 */
			const hoverPlusCase = async (label, kind) => {
				const SRC = kind === 'heading' ? 'Lifecycle/gs584-hov-head-src.md' : kind === 'twin' ? 'Lifecycle/gs584-hov-twin.md' : 'Lifecycle/gs584-hov-short.md';
				const HOST = kind === 'heading' ? 'Lifecycle/gs584-hov-head-host.md' : kind === 'twin' ? 'Lifecycle/gs584-hov-twin-host.md' : 'Lifecycle/gs584-hov-short-host.md';
				const base = SRC.replace(/^Lifecycle\//, '').replace(/\.md$/, '');
				const valuesOf = (rel) => (t.read(rel).match(/^current_value: (\d+)$/gm) ?? []).map((x) => Number(x.replace('current_value: ', '')));
				const noticeText = `Draw Steel Elements: a change to a block in ${base} was not saved — the block changed on disk first.`;
				const mk = await t.mark();
				try {
					await t.reset(SRC);
					await t.reset(HOST);
					await t.ev(`(async () => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); window.__gs64.A = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); window.__gs64.B = null; return true; })()`);
					await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); })()`);
					await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: ${J(HOST)}, mode: 'preview' }, active: true }); })()`);
					await t.waitFor(`!!document.querySelector('.workspace-leaf.mod-active a.internal-link')`, `${label}: the link is drawn`);
					await t.ev(`(() => { const a = document.querySelector('.workspace-leaf.mod-active a.internal-link'); const leaf = app.workspace.getMostRecentLeaf(); app.workspace.trigger('hover-link', { event: new MouseEvent('mouseover', { ctrlKey: true, metaKey: true, clientX: 200, clientY: 200 }), source: 'preview', hoverParent: leaf.view, targetEl: a, linktext: a.getAttribute('data-href'), sourcePath: ${J(HOST)} }); return true; })()`);
					const E = `app.plugins.plugins['draw-steel-elements'].viewRegistry.liveEntries().filter((e) => e.host.sourcePath === ${J(SRC)} && e.root.isConnected && e.root.closest('.hover-popover'))`;
					await t.waitFor(`${E}.length >= ${kind === 'twin' ? 2 : 1}`, `${label}: every card of the hover preview is drawn`, 15000);
					// a hover preview hides itself about half a second after the pointer left it (measured: 3 samples in 750 ms), and its form closes with it: hold it open (restored in the cleanup below)
					await t.ev(`(() => { const hp = app.workspace.getMostRecentLeaf().view.hoverPopover; window.__gs584Hide = hp.hide; hp.hide = () => {}; return true; })()`);
					// the card the + is pressed on: the lowest one on screen (the only one, except in 'twin')
					const ENTRY = `(() => { const es = ${E}; return es.reduce((a, b) => (a.root.getBoundingClientRect().top > b.root.getBoundingClientRect().top ? a : b)); })()`;
					t.expect(await t.ev(`!(${ENTRY}).host.containerEl.closest('.internal-embed[src], .markdown-embed[src]')`), `${label}: the preview card has a src after all (this phase is about the shape that has none)`);
					const pencil = `((${ENTRY}).root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
					await t.waitFor(`!!${pencil}`, `${label}: the Edit pencil is drawn in the preview`);
					const before = t.read(SRC);
					await t.ev(`(${ENTRY}).root.querySelector('button[aria-label^="Increase"]').click()`);
					await t.ev(`${pencil}.click()`);
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${label}: the edit form opened`, 10000);
					await t.sleep(300); // the pin's open-time read of the note (one cachedRead) is long done
					const afterPlus = t.read(SRC);
					t.expect(afterPlus !== before && valuesOf(SRC).includes(6), `${label}: the + is not in the note when the form opened: ${J(valuesOf(SRC))}`);
					await typeRename(label, 'Twin', 'Edited');
					if (kind === 'short' || kind === 'heading') {
						await clickSave(label);
						await waitDisk(label, SRC, () => t.read(SRC).includes('name: Edited'), 'the edit never reached the note (Save refused or written elsewhere)');
						t.expect(valuesOf(SRC).join() === (kind === 'short' ? '6' : '3,6'), `${label}: the counters hold ${J(valuesOf(SRC))}`);
						t.expect(namesOf(SRC).join() === (kind === 'short' ? 'Edited' : 'Twin,Edited'), `${label}: the names are ${J(namesOf(SRC))} (the block outside the hover must stay Twin)`);
						t.expect(outsideBlocks(t.read(SRC)) === outsideBlocks(before), `${label}: the note's text outside the blocks changed`);
						await noNotices(label, mk);
						outcomes.push(`${label}: the hover card has no src; after + and the pencil (section text stale, the note holds the +) Save landed in its block (values ${J(valuesOf(SRC))}, names ${J(namesOf(SRC))}), no Notice`);
					} else if (kind === 'twin') {
						await clickSave(label);
						await waitDisk(label, SRC, () => t.read(SRC).includes('name: Edited'), 'the edit never reached the note (Save refused or written elsewhere)');
						t.expect(valuesOf(SRC).join() === '6,6' && namesOf(SRC).join() === 'Twin,Edited', `${label}: counters ${J(valuesOf(SRC))}, names ${J(namesOf(SRC))} (the lower block must be the edited one)`);
						t.expect(outsideBlocks(t.read(SRC)) === outsideBlocks(before), `${label}: the note's text outside the blocks changed`);
						await noNotices(label, mk);
						outcomes.push(`${label}: two blocks read the same when the form opened; Save landed in the lower one (the + block), the upper untouched, no Notice`);
					} else {
						const block = afterPlus.match(/```ds-counter\n[\s\S]*?\n```/)[0]; // the block as the + left it
						const outside = `${afterPlus.replace('current_value: 6', 'current_value: 9')}\nGAP\n\n${block}\n`;
						fs.writeFileSync(path.join(vault, SRC), outside);
						await waitDisk(label, SRC, () => t.read(SRC) === outside, 'the outside edit is not on disk');
						await t.waitFor(`(() => { const e = ${E}; return e.length === 0 || e.some((x) => Array.from(x.root.querySelectorAll('input')).some((i) => i.value === '9')); })() || !document.querySelector('.modal-container .dse-modal')`, `${label}: the preview shows the outside change (or the form closed with it)`, 10000);
						if (await formOpen()) {
							const mp = await t.mark();
							await t.ev(`(${SAVE}).click()`);
							await t.waitFor(`__lc.notices.some((x) => x.n > ${mp})`, `${label}: Save said nothing`, 10000);
							const ns = await t.noticesSince(mp);
							t.expect(ns.length === 1 && ns[0] === noticeText, `${label}: expected the one Notice ${J(noticeText)}, got ${J(ns)}`);
							t.expect(await formOpen(), `${label}: the form closed on a Save that wrote nothing`);
							outcomes.push(`${label}: the form stayed open; Save wrote nothing into the block with the old body, one Notice`);
						} else {
							outcomes.push(`${label}: the form closed with its preview's redraw; nothing was written`);
						}
						t.expect(t.read(SRC) === outside, `${label}: the note changed after the outside edit: ${J(t.read(SRC))}`);
					}
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await cleanupForm();
					await t.ev(`(() => { const hp = app.workspace.getMostRecentLeaf().view.hoverPopover; if (hp && window.__gs584Hide) { hp.hide = window.__gs584Hide; hp.hide(); } delete window.__gs584Hide; document.querySelectorAll('.popover.hover-popover').forEach((p) => p.remove()); return true; })()`);
				}
			};
			/** (r) the note leaves the screen with a pinned form open - navigated away in its pane, or its pane closed (a second pane): the form closes with its view, nothing is written. */
			const leaveCase = async (label, how) => {
				const mk = await t.mark();
				try {
					await open(C3, 'rv');
					const before = t.read(C3);
					if (how === 'close') {
						await openB(C3, 'rv');
						await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); })()`);
						await t.waitFor(`(${A}).view?.file?.path === 'Lifecycle/other.md'`, `${label}: pane A left the note`);
					}
					const leaf = how === 'close' ? B : A;
					await pressPencil(label, leaf, 1);
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${label}: the edit form opened`);
					await typeRename(label, 'Twin', 'Edited');
					if (how === 'close') await t.ev(`(${leaf}).detach()`);
					else await t.ev(`(async () => { await (${leaf}).setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); })()`);
					await t.waitFor(`window.__gs64.slot.form.released === true`, `${label}: the card's view was released`, 10000);
					await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, `${label}: the form closed with its view (the note is no longer shown)`, 5000);
					t.expect(t.read(C3) === before, `${label}: the note changed: ${J(t.read(C3))}`);
					outcomes.push(`${label}: the form closed with its view, the note unchanged`);
					await noNotices(label, mk);
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await cleanupForm();
				}
			};
			try {
				await t.ev(`${prefs}.set('authoringControls', true)`);
				// (a)-(f): the ticket's steps on every surface. Base: Edited lands one block down.
				await formCase('(a) LP callouts, + 0 held, form 1', { rel: C3, mode: 'lp', how: 'click', form: 1, want: [6, 5, 5], names: ['Twin', 'Edited', 'Twin'] });
				await formCase('(b) LP plain fences', { rel: P3, mode: 'lp', how: 'click', form: 1, want: [6, 5, 5], names: ['Twin', 'Edited', 'Twin'] });
				await formCase('(c) Reading view callouts', { rel: C3, mode: 'rv', how: 'click', form: 1, want: [6, 5, 5], names: ['Twin', 'Edited', 'Twin'] });
				await formCase('(d) Reading view plain fences', { rel: P3, mode: 'rv', how: 'click', form: 1, want: [6, 5, 5], names: ['Twin', 'Edited', 'Twin'] });
				await formCase('(e) two panes: + in Live Preview, form in Reading view', { rel: C3, mode: 'lp', panes: 'rv', how: 'click', form: 1, want: [6, 5, 5], names: ['Twin', 'Edited', 'Twin'] });
				await formCase('(f) LP four callouts, + 0 held, form 2', { rel: C4, mode: 'lp', how: 'click', form: 2, want: [6, 5, 5, 5], names: ['Twin', 'Twin', 'Edited', 'Twin'] });
				// (g) K: two twins - the form on the lower one used to close itself with nothing saved.
				await formCase('(g) Reading view, two callouts, form on the lower one stays open', { rel: C2, mode: 'rv', how: 'click', form: 1, kept: true, want: [6, 5], names: ['Twin', 'Edited'] });
				// (h), (i), (k): the residual - no click at all, an outside edit while the form is open.
				await formCase('(h) LP callouts, form 1, outside edit of block 0 (in-app)', { rel: C3, mode: 'lp', how: 'inapp', form: 1, want: [7, 5, 5], names: ['Twin', 'Edited', 'Twin'] });
				await formCase('(i) Reading view plain fences, form 1, outside edit of block 0 on disk', { rel: P3, mode: 'rv', how: 'disk', form: 1, want: [7, 5, 5], names: ['Twin', 'Edited', 'Twin'] });
				await formCase('(k) LP callouts, form 1, an outside edit that also inserts a paragraph above', { rel: C3, mode: 'lp', how: 'shift', form: 1, want: [7, 5, 5], names: ['Twin', 'Edited', 'Twin'] });
				await keptCase('(l) a kept-open form closes when the plugin is disabled', 'plugin-off');
				await keptCase('(u) Live Preview: a kept-open form, the plugin disabled and enabled again: the form closes, the note is unchanged, the redrawn card counts in its own block', 'plugin-off-click', C2, 'lp');
				await lateCase('(m) control: the form opened after the click\'s write landed');
				await wideCase('(n) SC-549: + on block 1 held, an outside edit of block 0, then the write', { mode: 'lp', how: 'inapp', want: [7, 6, 5] });
				await wideCase('(o) SC-549: + on block 1 held, a character typed in block 0\'s title, then the write', { mode: 'lp', how: 'type', want: [5, 6, 5], allowNotice: /merg/i });
				await keptCase('(p) K-strict: the kept-open form\'s block was deleted, Save writes nothing', 'strict', P2);
				await unterminatedCase('(q) a kept-open form on the unterminated trailing fence (its section redrawn) saves into that block');
				await leaveCase('(r) the note navigated away in its pane: the form closes with its view', 'navigate');
				await leaveCase('(s) the pane closed: the form closes with its view', 'close');
				await cancelCase('(t) a cancelled form is not kept open when its view is thrown away later');
				// (v), (w) SC-556: a form that is NOT kept open is strict too.
				await strictCase('(v) SC-556: three plain twins, Reading view, form 1, its own block edited from outside: Save writes nothing', 'edit', P3);
				await strictCase('(w) SC-556: three plain twins, Reading view, form 1, its own block deleted from outside: Save writes nothing', 'delete', P3D);
				await embedCase('(x) SC-556: a form in a heading embed of a 600-paragraph note, Reading view: Save lands in the embedded block, not the identical block outside it', 'save', 'rv');
				await embedCase('(y) SC-556: the same in Live Preview', 'save', 'lp');
				await embedCase('(xa) SC-556: + on the card then at once its pencil (the section text is stale when the form opens), a heading embed of a long note, Reading view: Save lands in the embedded block', 'plus', 'rv');
				await embedCase('(ya) SC-556: the same in Live Preview', 'plus', 'lp');
				await embedCase('(xb) SC-556: a block embed (![[note#^id]]) of the lower of two identical blocks of a short note: Save writes the embedded block, not the one above', 'save', 'rv', 'block');
				await hoverCase('(zh) SC-556: a hover preview ([[note#^id]]) of a block with an identical block above it: Save lands in the linked block and never in the block above (SC-596)');
				// SC-584: the two shapes SC-556 refused although nothing was ambiguous.
				await hoverPlusCase('(zk) SC-584: a hover preview of a short note with ONE counter, + then at once its pencil: Save lands in the counter', 'short');
				await hoverPlusCase('(zl) SC-584: a hover preview of [[long note#Tracker]], + then the pencil: Save lands in the Tracker counter, the other counter above the section is untouched', 'heading');
				await hoverPlusCase('(zm) SC-584: + then the pencil, the + made the block read like the one above it: Save lands in the lower (the + block), never the upper', 'twin');
				await hoverPlusCase('(zn) SC-584 control: + then the pencil, the form\'s own block edited from outside and a block with the old body added: nothing is written into it', 'edit');
				await embedCase('(xc) SC-584: a block embed (![[note#^id]]) of the lower of two identical callouts with text after the counter, Reading view: Save lands in the embedded callout', 'save', 'rv', 'callout');
				await embedCase('(yc) SC-584: the same in Live Preview', 'save', 'lp', 'callout');
				await embedCase('(xd) SC-584: + on the card of a block embed of a callout, then at once its pencil, Reading view: Save lands in the embedded callout', 'plus', 'rv', 'callout');
				await embedCase('(yd) SC-584: the same in Live Preview', 'plus', 'lp', 'callout');
				// (zc) and (z) are NOT controls: the outside edit's redraw of the embed closes the form (measured at SC-584 r2), so "nothing is written" holds whatever the code does. They are no-write smoke checks.
				// The control with teeth for a block embed of a callout / of a block is the jest host suite (reading-mode-host-pin.test.ts: the lower callout edited from outside after the +, P1-P3).
				await embedCase('(zc) SC-584 smoke check (not a control, see above): the embedded callout\'s counter is edited from outside while its form is open: nothing is written into the identical callout', 'edit', 'rv', 'callout');
				await embedCase('(z) SC-556: the embedded block is edited from outside while its form is open: nothing is written into the twin', 'edit', 'rv');
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs64-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of ALL) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- outcomes: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return `the block edit form opened on one of several identical blocks saves into the block it was opened on: ${outcomes.join('; ')}`;
		},
	},
	{
		// SC-537: identical callouts in Live Preview. After a write to the upper callout Obsidian gives the lower slot the upper's OLD widget (no processor call);
		// the editor-driven pass (livePreviewReconcile.ts) must redraw it from the lower block. Real mouse clicks; cards are read with the cursor parked.
		id: 'G-S57',
		async run(t) {
			const m = await t.mark();
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const { waitFormOpen, FORM, SAVE } = formKit(t);
			const CM = `(${LC_LEAF}).view.editor.cm`;
			const problems = t.problems();
			const outcomes = [];
			const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
			const namesOf = (rel) => (t.read(rel).match(/^(?:> ?)*name: (\w+)$/gm) ?? []).map((s) => s.replace(/^(?:> ?)*name: /, ''));
			const outsideQuotes = (text) => text.split('\n').filter((l) => !l.startsWith('>')).join('\n');
			const phase = async (label, fn) => {
				try {
					await fn();
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				}
			};
			await t.ev(`(() => { if (!document.getElementById('lc-gs57-notice')) { const st = document.createElement('style'); st.id = 'lc-gs57-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			// Page side: the cards of the editor by block (a card belongs to the n-th counter fence at or after its widget's line), and a log of why views were released.
			await t.ev(`(() => {
				const P = (window.__gs57 = { released: [] });
				const reg = ${t.reg};
				reg.release = function (entry, why) { P.released.push(why); return Object.getPrototypeOf(this).release.call(this, entry, why); };
				const lineOf = (cm, w) => { try { return cm.state.doc.lineAt(cm.posAtDOM(w)).number - 1; } catch (e) { return null; } };
				P.lineOf = lineOf;
				P.widgets = (cm) => Array.from(cm.contentDOM.children).filter((x) => x.classList.contains('cm-embed-block') && x.classList.contains('cm-callout'));
				P.cards = (cm) => {
					const fences = [];
					cm.state.doc.toString().split('\\n').forEach((l, i) => { if (/^(?:[ ]{0,3}>[ ]?)*\`\`\`ds-counter\\s*$/.test(l)) fences.push(i); });
					const out = [];
					for (const w of P.widgets(cm)) {
						const L = lineOf(cm, w);
						if (L === null) continue;
						const after = fences.filter((x) => x >= L);
						Array.from(w.querySelectorAll('[data-dse-element="counter"]')).filter((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]')).forEach((r, k) => out.push({ block: fences.indexOf(after[k]), name: r.querySelector('.dse-counter__name')?.textContent ?? '', value: Number(Array.from(r.querySelectorAll('input')).map((i) => i.value).find((v) => v !== '')) }));
					}
					return out.sort((a, b) => a.block - b.block);
				};
				P.rootFor = (cm, block) => {
					const fences = [];
					cm.state.doc.toString().split('\\n').forEach((l, i) => { if (/^(?:[ ]{0,3}>[ ]?)*\`\`\`ds-counter\\s*$/.test(l)) fences.push(i); });
					for (const w of P.widgets(cm)) {
						const L = lineOf(cm, w);
						if (L === null) continue;
						const after = fences.filter((x) => x >= L);
						const roots = Array.from(w.querySelectorAll('[data-dse-element="counter"]')).filter((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]'));
						const k = roots.findIndex((_, i) => fences.indexOf(after[i]) === block);
						if (k >= 0) return roots[k];
					}
					return null;
				};
				return true;
			})()`);
			const park = async () => {
				await t.ev(`(${LC_LEAF}).view.editor.setCursor({ line: 0, ch: 0 })`);
				await t.sleep(1200);
			};
			/** Open `rel` in Live Preview with the cursor parked; `far`: only the first card is on screen (the others are far below). */
			const openLP = async (rel, far = false) => {
				await t.open('Lifecycle/other.md');
				await t.reset(rel);
				await t.ev(`(async () => { await (${LC_LEAF}).setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'source', source: false }, active: true }); })()`);
				await t.waitFor(`!!window.__gs57.rootFor(${CM}, 0)`, `${rel}: the first card is drawn`);
				await park();
				if (far) {
					const drawn = await t.ev(`window.__gs57.cards(${CM}).length`);
					if (drawn !== 1) problems.push(`${rel}: expected only the first card on screen, found ${drawn} (the lower twin must be off screen)`);
					return;
				}
				await t.waitFor(`window.__gs57.cards(${CM}).length === ${(FIXTURES[rel].match(/```ds-counter/g) ?? []).length}`, `${rel}: every card is drawn`);
			};
			/** Scroll the editor so the card of `block` is in the middle of the pane, and wait until it is drawn. */
			const scrollToBlock = async (block) => {
				await t.ev(`(async () => { const cm = ${CM}; const fl = []; cm.state.doc.toString().split('\\n').forEach((l, i) => { if (/^(?:[ ]{0,3}>[ ]?)*\`\`\`ds-counter\\s*$/.test(l)) fl.push(i); }); cm.dispatch({ effects: cm.constructor.scrollIntoView(cm.state.doc.line(fl[${block}] + 1).from, { y: 'center' }) }); return true; })()`);
				await t.waitFor(`!!window.__gs57.rootFor(${CM}, ${block})`, `the card of block ${block} is drawn after the scroll`);
				await t.sleep(1200);
			};
			const cardsNow = () => t.ev(`window.__gs57.cards(${CM})`);
			/** What the user sees with the cursor parked must be the note: one card per block, the block's own name and value. */
			const expectPicture = async (label, rel, wantValues, wantNames, partial = false) => {
				const cards = await cardsNow();
				const disk = t.counterValues(rel);
				outcomes.push(`${label}: cards ${JSON.stringify(cards.map((c) => c.block + ':' + c.value))} disk ${JSON.stringify(disk)}${wantNames ? ' names ' + JSON.stringify(namesOf(rel)) : ''}`);
				if (!same(disk, wantValues)) problems.push(`${label}: the blocks hold ${JSON.stringify(disk)}, expected ${JSON.stringify(wantValues)} (the click wrote another block)`);
				if (partial) {
					// Far-apart twins: only the cards on screen exist; each must show its own block.
					const names = namesOf(rel);
					// (Right after a click the clicked callout is source, so no card may be drawn at all; after a scroll the card scrolled to must be.)
					if (partial === 'scrolled' && cards.length === 0) problems.push(`${label}: no card is drawn`);
					for (const c of cards) {
						if (c.value !== disk[c.block]) problems.push(`${label}: the card of block ${c.block} shows ${c.value} but the block holds ${disk[c.block]}`);
						if (wantNames && c.name !== names[c.block]) problems.push(`${label}: the card of block ${c.block} is named ${c.name} but the block is ${names[c.block]}`);
					}
					if (wantNames && !same(names, wantNames)) problems.push(`${label}: the note's names are ${JSON.stringify(names)}, expected ${JSON.stringify(wantNames)}`);
					return;
				}
				if (cards.length !== disk.length) problems.push(`${label}: ${cards.length} card(s) for ${disk.length} blocks`);
				else if (!same(cards.map((c) => c.value), disk)) problems.push(`${label}: the cards show ${JSON.stringify(cards.map((c) => c.value))} but the blocks hold ${JSON.stringify(disk)}`);
				if (wantNames) {
					if (!same(namesOf(rel), wantNames)) problems.push(`${label}: the note's names are ${JSON.stringify(namesOf(rel))}, expected ${JSON.stringify(wantNames)}`);
					if (cards.length === wantNames.length && !same(cards.map((c) => c.name), wantNames)) problems.push(`${label}: the cards are named ${JSON.stringify(cards.map((c) => c.name))}, expected ${JSON.stringify(wantNames)}`);
				}
			};
			/** A REAL click on + of the card of `block`; wait for the note, park the cursor, then compare the picture. */
			const clickStep = async (label, rel, block, wantValues, wantNames = null, { stay = false } = {}) => {
				const before = JSON.stringify([t.counterValues(rel), namesOf(rel)]);
				const btn = `(window.__gs57.rootFor(${CM}, ${block})?.querySelector('button[aria-label^="Increase"]'))`;
				if (!(await t.ev(`!!${btn}`))) {
					problems.push(`${label}: there is no + on the card of block ${block}`);
					return;
				}
				await t.realClick(btn);
				const t0 = Date.now();
				while (JSON.stringify([t.counterValues(rel), namesOf(rel)]) === before && Date.now() - t0 < 5000) await t.sleep(80);
				await t.sleep(1500);
				// `stay`: far-apart twins - parking the cursor would scroll the pane back to the top; read what is on screen instead.
				if (!stay) await park();
				await expectPicture(label, rel, wantValues, wantNames, stay);
			};
			/** The block edit form's Save on the card of `block`, opened from the keyboard (a callout's title sits where the hover menu is drawn). */
			const formSave = async (label, block, from, to, rel) => {
				const pencil = `(window.__gs57.rootFor(${CM}, ${block})?.querySelector('.dse-chrome button[data-dse-chrome-item="edit"]'))`;
				await t.waitFor(`!!${pencil}`, `${label} the Edit pencil is drawn`);
				await t.ev(`${pencil}.focus({ focusVisible: true })`);
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
				await waitFormOpen(`${label} form Save`);
				const typed = await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace('name: ${from}', 'name: ${to}'); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
				t.expect(typed, `${label} the form has no raw box`);
				await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${label} Save enabled`);
				await t.realClick(SAVE);
				await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, `${label} the form closed`);
				const t0 = Date.now();
				while (!namesOf(rel).includes(to) && Date.now() - t0 < 5000) await t.sleep(80);
				await t.sleep(1500);
			};
			const wholeNote = (label, rel, wantSigs) => {
				const blocks = [...t.read(rel).split('\n').map((l) => l.replace(/^(?:> ?)+/, '')).join('\n').matchAll(/^```ds-counter\n([\s\S]*?)\n```$/gm)].map((x) => x[1].split('\n').sort().join('|'));
				if (!same(blocks, wantSigs.map(([v, n]) => counterLines(v, n).sort().join('|'))) || outsideQuotes(t.read(rel)) !== outsideQuotes(FIXTURES[rel])) problems.push(`${label}: the note is not the fixture with only the intended changes (blocks ${JSON.stringify(blocks)})`);
			};
			const released = () => t.ev('window.__gs57.released.slice()');
			try {
				// (a) two callouts: upper then lower. Anti-vacuity: the upper widget's DOM, tagged before the click, sits in the lower slot afterwards.
				await phase('(a) two callouts', async () => {
					const rel = 'Lifecycle/twin-callouts.md';
					await t.ev(`window.__gs57.released.length = 0`);
					await openLP(rel);
					const lowerLine = await t.ev(`(() => { const P = window.__gs57; const cm = ${CM}; const ws = P.widgets(cm); ws[0].__gs57 = 'upper'; return P.lineOf(cm, ws[1]); })()`);
					await clickStep('(a) click upper', rel, 0, [6, 5]);
					const tagged = await t.ev(`(() => { const P = window.__gs57; const cm = ${CM}; const w = P.widgets(cm).find((x) => x.__gs57 === 'upper'); return w ? P.lineOf(cm, w) : 'gone'; })()`);
					if (tagged !== lowerLine) problems.push(`(a) the upper widget was expected in the lower slot (line ${lowerLine}) after the click, found ${JSON.stringify(tagged)}: the scenario would not exercise the reuse`);
					const releases = await released();
					if (!releases.includes('reused-by-twin')) problems.push(`(a) no view was released as reused-by-twin (releases: ${JSON.stringify(releases)})`);
					await clickStep('(a) then click lower', rel, 1, [6, 6]);
					wholeNote('(a)', rel, [[6, 'Twin'], [6, 'Twin']]);
				});
				// (b) the block edit form's Save on the upper callout, then a click on the lower one: the edit must survive.
				await phase('(b) form Save', async () => {
					const rel = 'Lifecycle/twin-callouts.md';
					await t.ev(`${prefs}.set('authoringControls', true)`);
					await openLP(rel);
					await formSave('(b)', 0, 'Twin', 'Edited', rel);
					await park();
					await expectPicture('(b) form Save on upper', rel, [5, 5], ['Edited', 'Twin']);
					await clickStep('(b) then click lower', rel, 1, [5, 6], ['Edited', 'Twin']);
					wholeNote('(b)', rel, [[5, 'Edited'], [6, 'Twin']]);
					await t.ev(`${prefs}.set('authoringControls', false)`);
				});
				// (c) three callouts: upper, then middle (the old middle widget goes to the lower slot).
				await phase('(c) three callouts', async () => {
					const rel = 'Lifecycle/twin-callouts-3.md';
					await openLP(rel);
					await clickStep('(c) click upper', rel, 0, [6, 5, 5]);
					await clickStep('(c) then click middle', rel, 1, [6, 6, 5]);
					await clickStep('(c) then click lower', rel, 2, [6, 6, 6]);
					wholeNote('(c)', rel, [[6, 'Twin'], [6, 'Twin'], [6, 'Twin']]);
				});
				// (d) two blocks per callout (Twin, Other): upper Twin, lower Twin, lower Other.
				await phase('(d) two blocks per callout', async () => {
					const rel = 'Lifecycle/twin-callouts-xy.md';
					await openLP(rel);
					await clickStep('(d) click upper X', rel, 0, [6, 3, 5, 3]);
					await clickStep('(d) then click lower X', rel, 2, [6, 3, 6, 3]);
					await clickStep('(d) then click lower Y', rel, 3, [6, 3, 6, 4]);
					wholeNote('(d)', rel, [[6, 'Twin'], [3, 'Other'], [6, 'Twin'], [4, 'Other']]);
				});
				// (e) a callout inside a callout.
				await phase('(e) nested callouts', async () => {
					const rel = 'Lifecycle/twin-callouts-nested.md';
					await openLP(rel);
					await clickStep('(e) click upper', rel, 0, [6, 5]);
					await clickStep('(e) then click lower', rel, 1, [6, 6]);
					wholeNote('(e)', rel, [[6, 'Twin'], [6, 'Twin']]);
				});
				// (f) twins far apart: the lower callout is off screen when the upper one is written, so the editor hands the writer's widget to a slot it
				// is not drawing. The widget is attached later by a scroll (no text change, no processor call): the card must then show the lower block.
				await phase('(f) far-apart twins', async () => {
					const rel = 'Lifecycle/twin-callouts-far.md';
					await openLP(rel, true);
					await clickStep('(f) click upper', rel, 0, [6, 5], null, { stay: true });
					await scrollToBlock(1);
					await expectPicture('(f) scrolled to the lower', rel, [6, 5], null, 'scrolled');
					await clickStep('(f) then click lower', rel, 1, [6, 6], null, { stay: true });
					await scrollToBlock(0);
					await expectPicture('(f) scrolled back to the upper', rel, [6, 6], null, 'scrolled');
					// Form Save on the upper, then scroll down and click the lower: the edit must survive.
					await t.ev(`${prefs}.set('authoringControls', true)`);
					await openLP(rel, true);
					await formSave('(f)', 0, 'Twin', 'Edited', rel);
					await scrollToBlock(1);
					await expectPicture('(f) form Save on upper, scrolled to the lower', rel, [5, 5], ['Edited', 'Twin'], 'scrolled');
					await clickStep('(f) form Save, then click lower', rel, 1, [5, 6], ['Edited', 'Twin'], { stay: true });
					await scrollToBlock(0);
					await expectPicture('(f) form Save, scrolled back to the upper', rel, [5, 6], ['Edited', 'Twin'], 'scrolled');
					await t.ev(`${prefs}.set('authoringControls', false)`);
					if (outsideQuotes(t.read(rel)) !== outsideQuotes(FIXTURES[rel])) problems.push('(f) the note text outside the callouts changed');
				});
				// (g) a click on the lower callout's title right after + on the upper one: the lower callout is raw source when the write lands (the cursor is
				// inside it), and Obsidian hands it the writer's widget all the same. When the cursor leaves, the update that draws it again only moves the selection.
				await phase('(g) title click right after the write', async () => {
					const rel = 'Lifecycle/twin-callouts.md';
					await openLP(rel);
					const upperPlus = `(window.__gs57.rootFor(${CM}, 0)?.querySelector('button[aria-label^="Increase"]'))`;
					const title = `(window.__gs57.rootFor(${CM}, 1)?.closest('.cm-embed-block.cm-callout')?.querySelector('.callout-title'))`;
					t.expect(await t.ev(`!!${upperPlus} && !!${title}`), '(g) the upper + and the lower callout title are drawn');
					await t.realClick(upperPlus);
					await t.sleep(100);
					await t.realClick(title);
					const t0 = Date.now();
					while (!same(t.counterValues(rel), [6, 5]) && Date.now() - t0 < 5000) await t.sleep(80);
					await t.sleep(1500);
					// Anti-vacuity: the title click put the cursor inside the lower callout, so it is source, not a card.
					const sel = await t.ev(`(() => { const cm = ${CM}; return cm.state.doc.lineAt(cm.state.selection.main.head).number - 1; })()`);
					const lowerHeader = t.read(rel).split('\n').findIndex((l, i, all) => /^> \[!/.test(l) && all.slice(0, i).some((x) => /^> \[!/.test(x)));
					if (sel < lowerHeader) problems.push(`(g) the title click did not put the cursor in the lower callout (line ${sel}, the callout starts at ${lowerHeader}): the scenario would not exercise a raw twin`);
					await park();
					await expectPicture('(g) after + upper, title click lower, cursor parked', rel, [6, 5], null);
					await clickStep('(g) then click lower', rel, 1, [6, 6]);
					wholeNote('(g)', rel, [[6, 'Twin'], [6, 'Twin']]);
				});
			} finally {
				await t.ev(`delete ${t.reg}.release`);
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs57-notice')?.remove()`);
				for (const rel of ['Lifecycle/twin-callouts.md', 'Lifecycle/twin-callouts-3.md', 'Lifecycle/twin-callouts-xy.md', 'Lifecycle/twin-callouts-nested.md', 'Lifecycle/twin-callouts-far.md']) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- outcomes: ${outcomes.join('; ')}`);
			t.expect((await t.noticesSince(m)).length === 0, `a Notice appeared: ${JSON.stringify(await t.noticesSince(m))}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return `identical callouts in Live Preview keep their own card, value and block (2 callouts, form Save, 3 callouts, two blocks per callout, nested, far apart, a title click right after the write): ${outcomes.join('; ')}`;
		},
	},
	{
		// SC-540: in Live Preview a click on a control of a DSE card inside a callout used to select the whole callout (Obsidian's callout widget
		// does that for any click whose target is not under `.cm-editor, .interactive-child`): the card turned into its markdown, the cursor sat inside
		// it, the editor scrolled to it. Real mouse clicks (CDP) and a real Enter key; every phase opens its note fresh in Live Preview (cursor on line 0).
		// Own leaf: the scenario records the markdown leaves that exist and detaches the ones it adds (a Ctrl-clicked link opens a new tab).
		id: 'G-S62',
		async run(t) {
			const m = await t.mark();
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const problems = t.problems();
			const outcomes = [];
			const G = 'window.__gs62';
			const phase = async (label, fn) => {
				try {
					await fn();
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				}
			};
			await t.ev(`(() => { if (!document.getElementById('lc-gs62-notice')) { const st = document.createElement('style'); st.id = 'lc-gs62-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			// Page side: the editor, the top-level DSE roots by kind, and what a user sees (raw callout source lines, callout widgets, the selection, the scroll).
			await t.ev(`(() => {
				const P = (window.__gs62 = {});
				const keep = new Set(app.workspace.getLeavesOfType('markdown'));
				P.keep = keep;
				P.main = app.workspace.getMostRecentLeaf();
				keep.add(P.main); // an empty tab is not a markdown leaf yet: it becomes the scenario's own
				P.cm = () => P.main.view.editor.cm;
				P.roots = (kind) => Array.from(P.cm().contentDOM.querySelectorAll('[data-dse-element="' + kind + '"]')).filter((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]'));
				P.fenceLines = (kind) => { const out = []; P.cm().state.doc.toString().split('\\n').forEach((l, i) => { if (/^(?:[ ]{0,3}>[ ]?)*\`\`\`ds-/.test(l) && l.includes('ds-' + kind)) out.push(i); }); return out; };
				P.snap = () => {
					const cm = P.cm(); const sel = cm.state.selection.main;
					const roots = Array.from(cm.contentDOM.querySelectorAll('[data-dse-element]')).filter((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]'));
					return {
						anchor: sel.anchor, head: sel.head, st: Math.round(cm.scrollDOM.scrollTop),
						raw: Array.from(cm.contentDOM.querySelectorAll('.cm-line')).filter((l) => /^\\s*>\\s*\\[!/.test(l.textContent)).length,
						widgets: cm.contentDOM.querySelectorAll('.cm-embed-block.cm-callout').length,
						roots: roots.length, rootsInCallout: roots.filter((r) => r.closest('.cm-embed-block.cm-callout')).length,
						modal: !!document.querySelector('.modal-container .dse-modal'),
						file: P.main.view.file?.path ?? null, leaves: app.workspace.getLeavesOfType('markdown').length,
					};
				};
				return true;
			})()`);
			const R = (kind, n) => `${G}.roots(${JSON.stringify(kind)})[${n}]`;
			/** Open `rel` fresh in Live Preview on the scenario's leaf, the cursor on line 0, and bring the n-th `ds-<kind>` block's line into view (`clip`: then scroll `clip` px further, so the top of the callout is cut off). */
			const openLP = async (rel, kind, n, clip = 0, scrollText = null) => {
				await t.ev(`(async () => { const keep = ${G}.keep; app.workspace.getLeavesOfType('markdown').filter((l) => !keep.has(l)).forEach((l) => l.detach()); app.workspace.setActiveLeaf(${G}.main, { focus: true }); return true; })()`);
				await t.open('Lifecycle/other.md', `${G}.main`);
				await t.reset(rel);
				await t.ev(`(async () => { await ${G}.main.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'source', source: false }, active: true }); ${G}.main.view.editor.setCursor({ line: 0, ch: 0 }); return true; })()`);
				await t.sleep(1500);
				if (scrollText) await t.ev(`(async () => { const cm = ${G}.cm(); cm.dispatch({ effects: cm.constructor.scrollIntoView(cm.state.doc.toString().indexOf(${JSON.stringify(scrollText)}), { y: 'center' }) }); return true; })()`);
				else await t.ev(`(async () => { const cm = ${G}.cm(); const line = ${G}.fenceLines(${JSON.stringify(kind)})[${n}]; cm.dispatch({ effects: cm.constructor.scrollIntoView(cm.state.doc.line(line + 1).from${clip ? ' - 2, { y: \'start\', yMargin: 0 }' : ', { y: \'center\' }'}) }); return true; })()`);
				await t.waitFor(`${G}.roots(${JSON.stringify(kind)}).length > ${n}`, `${rel}: the ${kind} block ${n} is drawn`);
				await t.sleep(1500);
				if (clip) {
					await t.ev(`(() => { ${G}.cm().scrollDOM.scrollTop += ${clip}; return true; })()`);
					await t.sleep(800);
				}
			};
			/** A REAL click at the centre of `expr` (not scrolled again when `still`), with modifier bits `mods` (Ctrl = 2). */
			const click = async (expr, { still = false, mods = 0 } = {}) => {
				const ok = await t.ev(`(() => { const el = ${expr}; if (!el) return false; ${still ? '' : "el.scrollIntoView({ block: 'center', inline: 'center' });"} const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })()`);
				t.expect(ok, `no visible element to click: ${expr}`);
				await t.sleep(250);
				const at = await t.ev(`(() => { const r = (${expr}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
				const base = { x: at.x, y: at.y, button: 'left', clickCount: 1, modifiers: mods };
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y, modifiers: mods });
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mousePressed', buttons: 1, ...base });
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseReleased', buttons: 0, ...base });
			};
			const snap = () => t.ev(`${G}.snap()`);
			const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
			/** What the user sees after the click must be what they saw before: the callout is a card (a DSE root in a callout widget, no raw callout line), the cursor and the scroll have not moved. */
			const expectDrawn = (label, before, after) => {
				const bad = t.cellProblems();
				if (after.raw > 0) bad.push(`the callout is shown as markdown source (${after.raw} raw callout line(s))`);
				if (after.rootsInCallout < 1) bad.push(`no DSE card is drawn inside a callout widget (${after.rootsInCallout} of ${after.roots} roots)`);
				if (after.anchor !== before.anchor || after.head !== before.head) bad.push(`the editor selection moved ${before.anchor}-${before.head} -> ${after.anchor}-${after.head}`);
				if (after.st !== before.st) bad.push(`the editor scrolled ${before.st} -> ${after.st}`);
				if (bad.length) problems.push(`${label}: ${bad.join('; ')}`);
				outcomes.push(`${label}: ${after.raw > 0 ? 'source' : 'card'}, selection ${after.anchor}-${after.head}, scrollTop ${after.st}`);
			};
			const waitDisk = async (rel, want) => {
				const t0 = Date.now();
				while (!same(t.counterValues(rel), want) && Date.now() - t0 < 6000) await t.sleep(80);
				await t.sleep(1500);
			};
			const rel = 'Lifecycle/callout-click.md';
			const plus = (kind, n) => `(${R(kind, n)})?.querySelector('button[aria-label^="Increase"]')`;
			try {
				// (a) + on the counter in the callout, the callout's top cut off so a selection would scroll it: the note is written and the callout stays a card.
				await phase('(a) + in a callout', async () => {
					await openLP(rel, 'counter', 0, 30);
					const before = await snap();
					t.expect(before.rootsInCallout === 1 && before.raw === 0, `(a) set-up: the card is not drawn in a callout widget (${JSON.stringify(before)})`);
					await click(plus('counter', 0), { still: true });
					await waitDisk(rel, [6, 5]);
					const after = await snap();
					if (!same(t.counterValues(rel), [6, 5])) problems.push(`(a) the + click did not write the block: ${JSON.stringify(t.counterValues(rel))}`);
					expectDrawn('(a) + in a callout', before, after);
				});
				// (b) Enter on the focused Edit pencil opens the form (a real key); the form closes with Escape; the callout stays a card, the selection unmoved.
				await phase('(b) Enter on the pencil', async () => {
					await t.ev(`${prefs}.set('authoringControls', true)`);
					await openLP(rel, 'counter', 0);
					const before = await snap();
					const pencil = `(${R('counter', 0)})?.querySelector('.dse-chrome button[data-dse-chrome-item="edit"]')`;
					await t.waitFor(`!!${pencil}`, '(b) the Edit pencil is drawn');
					await t.ev(`${pencil}.focus({ focusVisible: true })`);
					await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
					await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
					await t.waitFor(`!!document.querySelector('.modal-container .dse-modal')`, '(b) the edit form opened');
					await t.sleep(800);
					expectDrawn('(b) form open', before, await snap());
					await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
					await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
					await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, '(b) the form closed');
					await t.sleep(1000);
					expectDrawn('(b) form closed', before, await snap());
					if (t.read(rel) !== FIXTURES[rel]) problems.push('(b) the note changed although the form was cancelled');
					await t.ev(`${prefs}.set('authoringControls', false)`);
				});
				// (c) Obsidian's own callout controls are untouched: a click on the callout's text, on its title and on its `</>` button still opens the
				// source (the cursor goes inside the callout, the card is gone: this is also what proves this scenario can see source mode), and the fold chevron folds.
				await phase('(c) the callout\'s own controls', async () => {
					const W = `(${R('counter', 0)})?.closest('.cm-embed-block.cm-callout')`;
					for (const [name, target] of [['text', `(${W})?.querySelector('.callout-content > p')`], ['title', `(${W})?.querySelector('.callout-title')`], ['</> button', `(${W})?.querySelector('.edit-block-button')`]]) {
						await openLP(rel, 'counter', 0);
						const before = await snap();
						await click(target);
						await t.sleep(1500);
						const after = await snap();
						outcomes.push(`(c) ${name}: ${after.raw > 0 ? 'source' : 'card'}, selection ${before.anchor}-${before.head} -> ${after.anchor}-${after.head}`);
						if (after.raw === 0 || after.anchor === before.anchor && after.head === before.head) problems.push(`(c) a click on the callout's ${name} no longer opens its source (raw lines ${after.raw}, selection ${before.anchor}-${before.head} -> ${after.anchor}-${after.head})`);
					}
					const frel = 'Lifecycle/callout-fold.md';
					await openLP(frel, 'counter', 0);
					const before = await snap();
					const folded = () => t.ev(`(${R('counter', 0)}) ? (${R('counter', 0)}).closest('.cm-embed-block.cm-callout').querySelector('.callout').classList.contains('is-collapsed') : null`);
					const was = await folded();
					await click(`(${R('counter', 0)})?.closest('.cm-embed-block.cm-callout')?.querySelector('.callout-fold')`);
					await t.sleep(1000);
					const after = await snap();
					const now = await folded();
					outcomes.push(`(c) chevron: collapsed ${was} -> ${now}, ${after.raw > 0 ? 'source' : 'card'}`);
					if (was !== true || now !== false) problems.push(`(c) the fold chevron did not unfold the callout (collapsed ${was} -> ${now})`);
					if (after.raw > 0 || after.anchor !== before.anchor || after.head !== before.head) problems.push(`(c) the fold chevron moved the cursor or opened the source (selection ${before.anchor}-${before.head} -> ${after.anchor}-${after.head}, raw ${after.raw})`);
				});
				// (d) an internal link in a card in a callout still opens: a plain click in this tab, a Ctrl-click in a new one.
				await phase('(d) an internal link in a callout', async () => {
					const lrel = 'Lifecycle/callout-link.md';
					const link = `(${R('feature', 0)})?.querySelector('a.internal-link')`;
					await openLP(lrel, 'feature', 0);
					const before = await snap();
					t.expect(before.rootsInCallout === 1 && (await t.ev(`!!(${link})`)), `(d) set-up: no link in a card in a callout widget (${JSON.stringify(before)})`);
					await click(link);
					await t.waitFor(`${G}.main.view.file?.path === 'Lifecycle/other.md'`, '(d) a plain click on the link opens its note in this tab', 8000).catch((e) => problems.push(e.message));
					outcomes.push(`(d) plain click: this tab shows ${await t.ev(`${G}.main.view.file?.path`)}`);
					await openLP(lrel, 'feature', 0);
					const leaves0 = (await snap()).leaves;
					await click(link, { mods: 2 });
					await t.waitFor(`app.workspace.getLeavesOfType('markdown').length > ${leaves0}`, '(d) a Ctrl-click on the link opens a new tab', 8000).catch((e) => problems.push(e.message));
					// Let the new tab finish loading its note before the next phase detaches it: closing a leaf whose editor is still being set up makes Obsidian log
					// `RangeError: Field is not present in this state` (WE.saveHistory) from its own onUnloadFile - measured on 2 of 6 runs without this settle (the wait for the note plus 1.5 s).
					await t.waitFor(`app.workspace.getLeavesOfType('markdown').filter((l) => l !== ${G}.main).every((l) => l.view.file?.path === 'Lifecycle/other.md')`, '(d) the new tab shows its note', 8000).catch((e) => problems.push(e.message));
					await t.sleep(1500);
					const other = await t.ev(`app.workspace.getLeavesOfType('markdown').filter((l) => l !== ${G}.main).map((l) => l.view.file?.path)`);
					outcomes.push(`(d) Ctrl-click: new tab(s) ${JSON.stringify(other)}, this tab ${await t.ev(`${G}.main.view.file?.path`)}`);
					if (!other.includes('Lifecycle/other.md')) problems.push(`(d) the Ctrl-click did not open Lifecycle/other.md in a new tab (tabs: ${JSON.stringify(other)})`);
					if ((await t.ev(`${G}.main.view.file?.path`)) !== lrel) problems.push('(d) the Ctrl-click navigated this tab');
				});
				// (e) a click on the card's own text (the counter's name, not a control) does not open the callout's source either.
				await phase('(e) card text', async () => {
					await openLP(rel, 'counter', 0, 30);
					const before = await snap();
					await click(`(${R('counter', 0)})?.querySelector('.dse-counter__name')`, { still: true });
					await t.sleep(1500);
					expectDrawn('(e) a click on the card text', before, await snap());
					if (t.read(rel) !== FIXTURES[rel]) problems.push('(e) a click on the card text changed the note');
				});
				// (f) control: the same + on a plain fence outside any callout (already clean before this change).
				await phase('(f) plain fence', async () => {
					await openLP(rel, 'counter', 1);
					const before = await snap();
					await click(plus('counter', 1), { still: true });
					await waitDisk(rel, [5, 6]);
					const after = await snap();
					if (!same(t.counterValues(rel), [5, 6])) problems.push(`(f) the + click did not write the plain block: ${JSON.stringify(t.counterValues(rel))}`);
					if (after.anchor !== before.anchor || after.head !== before.head || after.st !== before.st) problems.push(`(f) a click on a plain fence moved the selection or the scroll (${before.anchor}-${before.head} @${before.st} -> ${after.anchor}-${after.head} @${after.st})`);
					outcomes.push(`(f) plain fence +: selection ${after.anchor}-${after.head}, scrollTop ${after.st}`);
				});
				// (g) a control whose click handler REBUILDS the card (an initiative tracker's Advance round) detaches its own button during the click; Obsidian's
				// deferred selection then walks up from a detached target and never meets the marked root. The callout must stay a card, selection unmoved, the round written.
				await phase('(g) Advance round in a callout', async () => {
					const irel = 'Lifecycle/callout-init.md';
					await openLP(irel, 'initiative', 0);
					const advance = `(${R('initiative', 0)})?.querySelector('button[aria-label="Advance round"]')`;
					t.expect(await t.ev(`!!(${advance})`), '(g) set-up: no Advance round button on the initiative in the callout');
					await t.ev(`(${advance}).scrollIntoView({ block: 'center' })`);
					await t.sleep(600);
					const before = await snap();
					t.expect(before.rootsInCallout === 1 && before.raw === 0, `(g) set-up: the tracker is not drawn in a callout widget (${JSON.stringify(before)})`);
					await click(advance, { still: true });
					const t0 = Date.now();
					while (t.read(irel) === FIXTURES[irel] && Date.now() - t0 < 6000) await t.sleep(80);
					await t.sleep(1500);
					if (t.read(irel) === FIXTURES[irel]) problems.push('(g) Advance round did not write the note');
					expectDrawn('(g) Advance round in a callout', before, await snap());
				});
				// (h) the same control in an initiative inside a Live Preview EMBED (SC-522's path, same gap): the embed is not selected, the host selection and scroll stay.
				await phase('(h) Advance round in an LP embed', async () => {
					const hrel = 'Lifecycle/callout-init-host.md';
					const srel = 'Lifecycle/callout-init-src.md';
					await openLP(hrel, 'initiative', 0, 0, '![[Lifecycle/callout-init-src]]');
					const advance = `(${R('initiative', 0)})?.querySelector('button[aria-label="Advance round"]')`;
					t.expect(await t.ev(`!!(${advance})`), '(h) set-up: no Advance round button on the embedded initiative');
					await t.ev(`(${advance}).scrollIntoView({ block: 'center' })`);
					await t.sleep(600);
					const before = await snap();
					await click(advance, { still: true });
					const t0 = Date.now();
					while (t.read(srel) === FIXTURES[srel] && Date.now() - t0 < 6000) await t.sleep(80);
					await t.sleep(1500);
					const after = await snap();
					if (t.read(srel) === FIXTURES[srel]) problems.push('(h) Advance round did not write the embedded note');
					if (after.anchor !== before.anchor || after.head !== before.head) problems.push(`(h) the host editor selection moved ${before.anchor}-${before.head} -> ${after.anchor}-${after.head} (the embed was selected)`);
					if (after.st !== before.st) problems.push(`(h) the host editor scrolled ${before.st} -> ${after.st}`);
					if (after.roots < 1) problems.push('(h) no DSE card is drawn in the embed afterwards');
					outcomes.push(`(h) Advance round in an LP embed: written, selection ${after.anchor}-${after.head}, scrollTop ${after.st}`);
					await t.reset(srel);
				});
				// (i) Reading view is untouched: the same + in the callout note in Reading view writes and puts no `interactive-child` on any card (the class would matter in a canvas).
				await phase('(i) Reading view', async () => {
					await t.open('Lifecycle/other.md', `${G}.main`);
					await t.reset(rel);
					await t.open(rel, `${G}.main`);
					const inView = `Array.from(${G}.main.view.containerEl.querySelectorAll('.markdown-reading-view [data-dse-element="counter"]')).filter((r) => r.isConnected)`;
					await t.waitFor(`${inView}.length === 2 && ${inView}.every((r) => r.querySelector('button[aria-label^="Increase"]'))`, '(i) the counters are drawn in Reading view');
					t.expect(await t.ev(`!!${inView}[0].closest('.callout')`), '(i) set-up: the first counter is not inside a callout in Reading view');
					await t.realClick(`${inView}[0].querySelector('button[aria-label^="Increase"]')`);
					await waitDisk(rel, [6, 5]);
					const marked = await t.ev(`${inView}.map((r) => r.classList.contains('interactive-child') || !!r.closest('.interactive-child'))`);
					if (!same(t.counterValues(rel), [6, 5])) problems.push(`(i) the + click in Reading view did not write the block: ${JSON.stringify(t.counterValues(rel))}`);
					if (marked.some(Boolean)) problems.push(`(i) a card in Reading view carries interactive-child: ${JSON.stringify(marked)}`);
					outcomes.push(`(i) Reading view +: disk ${JSON.stringify(t.counterValues(rel))}, marked ${JSON.stringify(marked)}`);
				});
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs62-notice')?.remove()`);
				await t.ev(`(() => { const keep = ${G}.keep; app.workspace.getLeavesOfType('markdown').filter((l) => !keep.has(l)).forEach((l) => l.detach()); return true; })()`);
				for (const r of ['Lifecycle/callout-click.md', 'Lifecycle/callout-fold.md', 'Lifecycle/callout-link.md', 'Lifecycle/callout-init.md', 'Lifecycle/callout-init-src.md', 'Lifecycle/callout-init-host.md']) await t.reset(r);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.noticesSince(m)).length === 0, `a Notice appeared: ${JSON.stringify(await t.noticesSince(m))}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return `a card in a Live Preview callout stays a card on a + click, the pencil's Enter and a click on its text (selection and scroll unmoved); the callout's text, title and </> still open its source, the chevron folds, an internal link opens (plain and Ctrl); a plain fence as before: ${outcomes.join('; ')}`;
		},
	},
	{
		// SC-544: two quick clicks on identical blocks. The second click comes before the first block's write (the 400 ms debounce), and that write makes Obsidian
		// hand the OLD element of the block still waiting (the middle one) to the next identical twin; its debounced write was then placed through the twin's
		// block ([6,5,6] instead of [6,6,5]). ReadingModeBlockHost.replaceSource now writes every other pending view of the note first, while its element is on its
		// own block. Real mouse clicks, 120 ms apart (the second one is a "quick" click: one eval for the point, then press and release, no scroll, no sleep).
		// Per phase: anti-vacuity (click 2 is logged BEFORE the first write of the note), the disk values, one card per block showing its block's value and name (read
		// with the cursor parked; the click targets are found by block, so it does not matter whether the clicked callout turns into source), the text outside the
		// blocks unchanged, and, in Live Preview, a per-frame recorder that no card with a pending edit sits on a block other than the one it was clicked on.
		// SC-557: the recorder also counts cards that do not match their block in the editor's document: a card that shows the disk value while the document has not taken it
		// yet is catching up (bounded by CATCH_UP_CAP_MS, not counted); 3 other such frames in a row fail (see the recorder's comment).
		// #254: Obsidian writes a note by emptying the file and then filling it, so a disk read can land inside its own write (a torn read). The recorder now sees every
		// write of the note (it wraps the adapter's writeFile while it records) and judges such a torn frame against the value that write carries, so the stale-card check
		// runs in that frame instead of being blind. It also fails the phase when the disk holds a value no write it saw produced (a missed write) or when the note
		// changed while it saw no write at all, so the new reference can not go quietly wrong (see the recorder's comment).
		// (a) LP 3 callouts, upper then middle; (b) the same with a third click at ~280 ms; (c) LP 4 callouts, blocks 1 and 2; (d) LP callouts of two counters, X then Y;
		// (e) LP: the upper's edit form open, a script + on the middle, Save 120 ms later; (f) LP plain fences; (g) Reading view callouts; (h) Reading view plain
		// fences; (i) two panes, upper in Live Preview, middle in the Reading view pane; (j) controls that were clean before and must stay clean.
		// It sits before G-S56, which runs last and replaces every other leaf.
		id: 'G-S61',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const { waitFormOpen, FORM, SAVE } = formKit(t);
			const problems = t.problems();
			const outcomes = [];
			const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
			const namesOf = (rel) => (t.read(rel).match(/^(?:> ?)*name: (\w+)$/gm) ?? []).map((s) => s.replace(/^(?:> ?)*name: /, ''));
			const outsideBlocks = (text) => text.split('\n').map((l) => l.replace(/^(?:> ?)+/, '')).join('\n').replace(/^```ds-[\w-]+\n[\s\S]*?\n```$/gm, '');
			// SC-557: the longest wall time a card may be AHEAD of the editor's document (the card shows the disk value, the document has not taken it yet). Measured on the
			// green build (12 cores, 12-16 busy loops): 10 runs before the rebase onto SC-552 at a loadavg of 7-26: at most 6 frames / 117 ms (the document up to 117 ms behind
			// the disk); 10 runs after it at 0.8-13.9: at most 4 frames / 83 ms (71 ms behind); 6 more at 0.5-18.2: 4 frames / 67 ms; quiet machine: 1 frame / 17 ms. The worst
			// seen on a GitHub runner is 300 ms (#254), about 3.3 times under the 1000 ms cap, which is still far below what an editor that never catches up would show.
			const CATCH_UP_CAP_MS = 1000;
			const staleStats = (rec) => ` [catching up: longest ${rec.catchUp.frames} frame(s) / ${rec.catchUp.ms} ms, document behind the disk up to ${rec.cuSinceMax} ms after the write; stale cards: catching up ${rec.k.cu}, on a torn disk read ${rec.k.u}, document had the disk value ${rec.k.dd}, neither ${rec.k.x}; disk reads: torn in ${rec.torn} frame(s) (${rec.tornExpl} explained by a write in flight; longest run of the others ${rec.tornLongest}; longest run of torn frames of any kind, what the old rule judged: ${rec.tornAnyLongest}), failed in ${rec.readErr}; writes of the note seen ${rec.writes} (longest ${rec.wMaxMs} ms), missed ${rec.missed}${rec.odd.length ? '; counted: ' + rec.odd.join(', ') : ''}]`;
			/** The problem the recorder found, or null. */
			const wrongCards = (rec) => {
				// The counted frames come first in the message: the first samples of the run are usually catching-up frames.
				const seen = `${rec.pending} frame(s) of ${rec.frames} with a pending edit on a block the card was not clicked on, ${rec.counted} frame(s) (${rec.longest} in a row) with a card that did not match its block and was not catching up (${[...rec.odd, ...rec.samples].join(' | ')})`;
				// A recorder that cannot read the note cannot tell a card that is ahead from a card that is wrong: it fails the phase rather than judge without the disk.
				if (rec.readErr > 0) return `the recorder could not read the note from disk in ${rec.readErr} frame(s), so its stale-frame check did not run (${seen})`;
				// #254: the torn-read reference is the write the recorder saw, so a write it did not see (or none at all) leaves it judging against the wrong value.
				if (rec.wErr) return `the recorder's write wrapper failed (${rec.wErr}), so its reference may be wrong (${seen})`;
				if (rec.missed > 0) return `the recorder missed a write of the note: the disk held values that no write it saw produced, in ${rec.missed} read(s) (${rec.missedSamples.join(' | ')}), so its reference may be wrong (${seen})`;
				if (rec.noWrite) return `the recorder saw no write of the note, but the note's values changed on disk during the recording (${rec.noWrite}), so its reference was never the written value (${seen})`;
				if (rec.unsettled > 0) return `a write of the note was still in flight when the recorder stopped, so its final check did not run (${seen})`;
				if (rec.pending > 0 || rec.longest >= 3) return `wrong cards on screen - ${seen}`;
				if (rec.tornLongest >= 3) return `the recorder's disk read was torn in ${rec.tornLongest} frames in a row, so its stale-frame check did not run (${seen})`;
				if (rec.catchUp.ms > CATCH_UP_CAP_MS) return `the editor document did not catch up with the write within ${CATCH_UP_CAP_MS} ms: a card showed the note's new value for ${rec.catchUp.frames} frame(s) / ${rec.catchUp.ms} ms while the document still held the old one (${rec.samples.join(' | ')})`;
				return null;
			};
			const T3 = 'Lifecycle/twin-callouts-3.md';
			const T2 = 'Lifecycle/twin-callouts.md';
			const T4 = 'Lifecycle/twin-callouts-4.md';
			const XY3 = 'Lifecycle/twin-callouts-xy3.md';
			const PL3 = 'Lifecycle/twin-triplets.md';
			const ALL = [T3, T2, T4, XY3, PL3];
			await t.ev(`(() => { if (!document.getElementById('lc-gs61-notice')) { const st = document.createElement('style'); st.id = 'lc-gs61-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			// Page side: the cards by block (Live Preview: the k-th DSE root of a widget belongs to the k-th counter fence at or after the widget's line; Reading view:
			// document order), a log of the + clicks and of the note's writes, and a per-frame recorder of wrong cards.
			await t.ev(`(() => {
				const reg = ${t.reg};
				const P = (window.__gs61 = { clicks: [], mods: [], rid: 0, clickBlock: {}, rec: null });
				const now = () => Math.round(performance.now());
				const topRoots = (w) => Array.from(w.querySelectorAll('[data-dse-element="counter"]')).filter((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]'));
				const valueOf = (r) => Number(Array.from(r.querySelectorAll('input')).map((i) => i.value).find((v) => v !== ''));
				const nameOf = (r) => r.querySelector('.dse-counter__name')?.textContent ?? '';
				const lineOf = (cm, w) => { try { return cm.state.doc.lineAt(cm.posAtDOM(w)).number - 1; } catch (e) { return null; } };
				const fences = (cm) => { const out = []; cm.state.doc.toString().split('\\n').forEach((l, i) => { if (/^(?:[ ]{0,3}>[ ]?)*\`\`\`ds-counter\\s*$/.test(l)) out.push(i); }); return out; };
				P.cardsRaw = (leaf) => {
					if (leaf.view.getMode() !== 'source') {
						const scope = leaf.view.containerEl.querySelector('.markdown-reading-view');
						return scope ? topRoots(scope).map((root, block) => ({ block, root, name: nameOf(root), value: valueOf(root) })) : [];
					}
					const cm = leaf.view.editor.cm;
					const fl = fences(cm);
					const out = [];
					for (const w of Array.from(cm.contentDOM.children).filter((x) => x.classList.contains('cm-embed-block'))) {
						const L = lineOf(cm, w);
						if (L === null) continue;
						const after = fl.filter((x) => x >= L);
						topRoots(w).forEach((root, k) => out.push({ block: fl.indexOf(after[k]), root, name: nameOf(root), value: valueOf(root) }));
					}
					return out.sort((a, b) => a.block - b.block);
				};
				P.cards = (leaf) => P.cardsRaw(leaf).map(({ root, ...rest }) => rest);
				P.root = (leaf, block) => P.cardsRaw(leaf).find((c) => c.block === block)?.root ?? null;
				document.addEventListener('click', (e) => {
					if (!e.target.closest || !e.target.closest('button[aria-label^="Increase"]')) return;
					const top = e.target.closest('[data-dse-element]');
					let block = null;
					for (const l of app.workspace.getLeavesOfType('markdown')) {
						if (!l.view.containerEl.contains(top)) continue;
						block = P.cardsRaw(l).find((c) => c.root === top)?.block ?? null;
					}
					if (top && block !== null) {
						if (top.__gs61 === undefined) top.__gs61 = ++P.rid;
						P.clickBlock[top.__gs61] = block;
					}
					P.clicks.push({ t: now(), block });
				}, true);
				P.modRef = app.vault.on('modify', () => P.mods.push(now()));
				/**
				 * Every frame, two kinds of wrong card. (1) A card whose edit is pending but which sits on a block other than the one it was clicked on: never legitimate here
				 * (the bug showed it for 7-9 frames). (2) A card with nothing pending that shows another value than its block's in the editor's document (cm.state.doc).
				 * Kind (2) is judged against the note on DISK, read synchronously every frame (a build with the bug leaves the disk right and the card wrong, or the other way round):
				 *  - CATCHING UP: the document has not taken the block's disk value yet and the card shows that disk value (SC-557: under load the card, redrawn from the
				 *    write, is up to 6 frames ahead of the editor's document; the document took the disk value up to 117 ms after the write in the measured runs). It is not counted
				 *    as a stale frame in the run below; a run of catching-up frames is bounded in wall time instead (CATCH_UP_CAP_MS, from the page's rAF timestamps), so an
				 *    editor that never catches up still fails.
				 *  - STALE (counted): the document already holds the disk value and the card differs, or the card matches neither the document nor the disk. A run of 3 such
				 *    frames fails; a catching-up frame inside the run neither adds to it nor ends it, only a frame with no wrong card does.
				 * A disk read can land inside Obsidian's write. Obsidian writes a note with a non-atomic fsPromises.writeFile: open(O_TRUNC) empties the file, then the text is written.
				 * The note stays empty for as long as the write is in flight. On a local ext4 disk that was mostly the second of two back-to-back writes, whose open waits for the first
				 * one's write-back; on GitHub runners the first write also stalled (60 to 170 ms), cause not established. Proven: the write itself was in flight for the whole tear (53 to
				 * 301 ms on runners, for tears of 3 frames or more). Not established: why the runner's writes stall. A read can therefore hold fewer values than the document for a frame or more, and reading it again
				 * in the same frame does not help.
				 * #254: while it records, the recorder wraps app.vault.adapter.fsPromises.writeFile (a pass-through: it returns the original promise, and recStop puts
				 * the original back) and keeps, for the recorded note only, the writes issued and not settled (inFlight) and the values of the most recently issued write's data (last),
				 * taken at the call, so they can not be torn.
				 *  - A WHOLE read is the reference, as before.
				 *  - A TORN read with a write of the note in flight whose value count equals the document's is EXPLAINED: the frame is judged against last with the same rule as a
				 *    whole read (cu / dd / x), so the stale-card check runs in that frame instead of being blind. An explained frame neither adds to nor ends the run of unexplained
				 *    torn frames below.
				 *  - Any other TORN read (no write in flight, or one whose count does not fit the document) can not be judged against the disk: it adds to a counted run that is already
				 *    going (so a torn frame can not lower the count of a wrong card) and is otherwise judged catching up (bounded by the cap like any other). Judging it against the
				 *    last whole read instead counted a card that is merely ahead of the document (measured: 2 such frames in a row under load). 3 such frames in a row (green: 0, in
				 *    540 runner cell-runs) fail the phase: every frame would be judged catching up and the check would be off.
				 *  - The new reference must not go quietly wrong: a whole read with no write in flight that differs from last is a MISSED WRITE (a write that did not pass through the
				 *    wrapper), and so is the final read at recStop; a note whose values changed between the first and the final read while no write was seen at all fails too. So does a
				 *    write still in flight at recStop (the final read can not run), and an error in the wrapper's own bookkeeping.
				 *  - A read that THROWS leaves every stale card judged against nothing: they are counted, and the phase fails (readErr), because the check would otherwise be silently off.
				 * The outcome line reports the writes seen, the torn frames explained by a write in flight and the longest run of torn frames of any kind (what the old rule judged),
				 * so a green run shows where the old recorder would have gone red.
				 */
				P.recStart = (leaf) => {
					if (P.recUnwrap) P.recUnwrap();
					const R = (P.rec = { frames: 0, pending: 0, stale: 0, hard: 0, run: 0, longest: 0, samples: [], stop: false, k: { cu: 0, u: 0, dd: 0, x: 0 }, torn: 0, tornRun: 0, tornLongest: 0, tornExpl: 0, tornAnyRun: 0, tornAnyLongest: 0, readErr: 0, odd: [], cuRun: { n: 0, t0: 0, max: 0, maxMs: 0 }, cuSinceMax: 0, writes: 0, inFlight: 0, last: null, wMaxMs: 0, firstWhole: null, missed: 0, missedSamples: [], noWrite: '', unsettled: 0, wErr: '', done: null });
					const fs = (window.require ?? require)('fs');
					const diskFile = app.vault.adapter.getFullPath(leaf.view.file.path);
					const valuesOf = (text) => { const out = []; text.replace(/current_value: (\\d+)/g, (_, v) => out.push(Number(v))); return out; };
					const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
					// #254: the wrapper runs synchronously at the call, never throws into the product, returns the ORIGINAL promise and follows its settlement on a side chain that
					// handles both outcomes (the product still sees a rejection, and no unhandled one is made here).
					const fsp = app.vault.adapter.fsPromises;
					const origWrite = fsp.writeFile;
					const wrapped = function (...args) {
						let t0 = null;
						try {
							if (!R.stop && args[0] === diskFile) {
								R.writes++;
								R.inFlight++;
								t0 = performance.now();
								R.last = valuesOf(String(args[1]));
							}
						} catch (e) {
							R.wErr = String(e).slice(0, 80);
						}
						const done = () => { try { if (t0 !== null) { R.inFlight--; R.wMaxMs = Math.max(R.wMaxMs, Math.round(performance.now() - t0)); } } catch (e) { R.wErr = String(e).slice(0, 80); } };
						let pr;
						try {
							pr = origWrite.apply(this, args);
						} catch (e) {
							done();
							throw e;
						}
						if (t0 !== null) { try { pr.then(done, done); } catch (e) { done(); } }
						return pr;
					};
					fsp.writeFile = wrapped;
					// Puts the original back, only if the installed function is still this recorder's own (another wrapper on top of it is left alone).
					P.recUnwrap = () => { try { if (fsp.writeFile === wrapped) fsp.writeFile = origWrite; } catch (e) { /* nothing to restore */ } P.recUnwrap = null; };
					// The final read, at recStop: with no write in flight the disk must hold what the last write carried (a write that did not pass through the wrapper is a missed
					// one); with no write seen at all, the note's values must be what they were at the first whole read.
					R.finish = () => {
						if (R.inFlight > 0) {
							R.unsettled = R.inFlight;
							return;
						}
						try {
							const fin = valuesOf(fs.readFileSync(diskFile, 'utf8'));
							if (R.last !== null) {
								if (!same(fin, R.last)) { R.missed++; if (R.missedSamples.length < 3) R.missedSamples.push('final read ' + JSON.stringify(fin) + ' vs the last write ' + JSON.stringify(R.last)); }
							} else if (R.firstWhole !== null && !same(fin, R.firstWhole)) R.noWrite = 'from ' + JSON.stringify(R.firstWhole) + ' to ' + JSON.stringify(fin);
						} catch (e) {
							R.readErr++;
						}
					};
					const tick = (ts) => {
						if (R.stop) return;
						R.frames++;
						const cm = leaf.view.editor.cm;
						const dv = valuesOf(cm.state.doc.toString());
						let since = null;
						let ref = null;
						let torn = false;
						let explained = false;
						try {
							const read = valuesOf(fs.readFileSync(diskFile, 'utf8'));
							since = Math.round(Date.now() - fs.statSync(diskFile).mtimeMs);
							if (read.length === dv.length) {
								ref = read;
								if (R.firstWhole === null) R.firstWhole = read;
								if (R.inFlight === 0 && R.last !== null && !same(read, R.last)) { R.missed++; if (R.missedSamples.length < 3) R.missedSamples.push('frame ' + R.frames + ': disk ' + JSON.stringify(read) + ' vs the last write ' + JSON.stringify(R.last)); }
							} else {
								torn = true;
								R.torn++;
								// EXPLAINED: a write of the note is in flight and carries as many values as the document: judged against it, as a whole read is.
								if (R.inFlight > 0 && R.last !== null && R.last.length === dv.length) {
									explained = true;
									ref = R.last;
									R.tornExpl++;
								}
							}
						} catch (e) {
							R.readErr++;
						}
						const refName = explained ? 'write' : 'disk';
						R.tornAnyRun = torn ? R.tornAnyRun + 1 : 0;
						R.tornAnyLongest = Math.max(R.tornAnyLongest, R.tornAnyRun);
						// An explained frame neither adds to nor resets the run of unexplained torn frames.
						if (!explained) {
							R.tornRun = torn ? R.tornRun + 1 : 0;
							R.tornLongest = Math.max(R.tornLongest, R.tornRun);
						}
						const live = reg.liveEntries();
						const pend = [];
						const stale = [];
						let counted = false;
						for (const c of P.cardsRaw(leaf)) {
							if (c.block < 0) continue;
							const e = live.find((x) => x.root === c.root);
							if (e && e.view.hasPendingWrite && e.view.hasPendingWrite()) {
								if (c.root.__gs61 !== undefined && P.clickBlock[c.root.__gs61] !== c.block) pend.push(c);
							} else if (c.value !== dv[c.block]) {
								stale.push(c);
								const kind = torn && !explained ? (R.run > 0 ? 'x' : 'u') : ref === null ? 'x' : dv[c.block] !== ref[c.block] ? (c.value === ref[c.block] ? 'cu' : 'x') : 'dd';
								R.k[kind]++;
								if (kind === 'cu' || kind === 'u') {
									if (since !== null) R.cuSinceMax = Math.max(R.cuSinceMax, since);
								} else {
									counted = true;
									if (R.odd.length < 6) R.odd.push(kind + ' b' + c.block + '=' + c.value + '/doc' + dv[c.block] + '/' + refName + (ref ? ref[c.block] : 'unread') + ' +' + since + 'ms');
								}
							}
						}
						if (pend.length) R.pending++;
						if (!stale.length) R.run = 0;
						else if (counted) R.longest = Math.max(R.longest, ++R.run);
						if (stale.length) R.stale++;
						if (counted) R.hard++;
						const catching = stale.length > 0 && !counted;
						if (catching) {
							if (!R.cuRun.n) R.cuRun.t0 = ts;
							R.cuRun.n++;
							R.cuRun.max = Math.max(R.cuRun.max, R.cuRun.n);
							R.cuRun.maxMs = Math.max(R.cuRun.maxMs, ts - R.cuRun.t0);
						} else if (R.cuRun.n) {
							R.cuRun.maxMs = Math.max(R.cuRun.maxMs, ts - R.cuRun.t0);
							R.cuRun.n = 0;
						}
						if ((pend.length || stale.length) && R.samples.length < 4) R.samples.push([...pend.map((c) => 'pending b' + c.block + '=' + c.value + '/clicked' + P.clickBlock[c.root.__gs61]), ...stale.map((c) => 'b' + c.block + '=' + c.value + '/doc' + dv[c.block] + '/' + refName + (ref ? ref[c.block] : 'unread') + ' +' + since + 'ms')].join(' '));
						requestAnimationFrame(tick);
					};
					requestAnimationFrame(tick);
				};
				// Idempotent: the scenario also calls it from a finally; the first call does the final read and puts the original writeFile back.
				P.recStop = () => { const R = P.rec; if (!R) return null; if (R.done) return R.done; R.stop = true; if (R.finish) R.finish(); if (P.recUnwrap) P.recUnwrap(); return (R.done = { frames: R.frames, pending: R.pending, stale: R.stale, counted: R.hard, longest: R.longest, samples: R.samples, k: R.k, torn: R.torn, tornLongest: R.tornLongest, tornExpl: R.tornExpl, tornAnyLongest: R.tornAnyLongest, readErr: R.readErr, odd: R.odd, catchUp: { frames: R.cuRun.max, ms: Math.round(R.cuRun.maxMs) }, cuSinceMax: R.cuSinceMax, writes: R.writes, wMaxMs: R.wMaxMs, missed: R.missed, missedSamples: R.missedSamples, noWrite: R.noWrite, unsettled: R.unsettled, wErr: R.wErr }); };
				return true;
			})()`);
			const A = 'window.__gs61.A';
			const B = 'window.__gs61.B';
			const leafOf = (k) => (k === 'B' ? B : A);
			/** One markdown leaf (A) in `mode` ('lp' | 'rv') on `rel`, the cursor parked; the note is the fixture. */
			const open = async (rel, mode) => {
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); window.__gs61.A = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); window.__gs61.B = null; return true; })()`);
				await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); })()`);
				await t.sleep(400);
				await t.reset(rel);
				const st = mode === 'rv' ? { file: rel, mode: 'preview' } : { file: rel, mode: 'source', source: false };
				await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: ${J(st)}, active: true }); })()`);
				await t.waitFor(`(${A}).view?.file?.path === ${J(rel)}`, `${rel}: opened`);
				await park();
				const blocks = (FIXTURES[rel].match(/```ds-counter/g) ?? []).length;
				await t.waitFor(`window.__gs61.cards(${A}).length === ${blocks}`, `${rel}: every card is drawn`);
			};
			const openB = async (rel, mode) => {
				const st = mode === 'rv' ? { file: rel, mode: 'preview' } : { file: rel, mode: 'source', source: false };
				await t.ev(`(async () => { const leaf = app.workspace.getLeaf('split', 'vertical'); window.__gs61.B = leaf; await leaf.setViewState({ type: 'markdown', state: ${J(st)}, active: true }); })()`);
				await t.waitFor(`(${B}).view?.file?.path === ${J(rel)}`, `${rel}: pane B opened`);
				await park();
				const blocks = (FIXTURES[rel].match(/```ds-counter/g) ?? []).length;
				await t.waitFor(`window.__gs61.cards(${B}).length === ${blocks}`, `${rel}: every card of pane B is drawn`);
			};
			async function park() {
				for (const L of [A, B]) if (await t.ev(`!!(${L}) && (${L}).view?.getMode?.() === 'source'`)) await t.ev(`(${L}).view.editor.setCursor({ line: 0, ch: 0 })`);
				await t.sleep(1200);
			}
			const btn = (leaf, block) => `(window.__gs61.root(${leaf}, ${block})?.querySelector('button[aria-label^="Increase"]'))`;
			/** A real click with no scroll and no sleep (the card must be on screen): one eval for the point, then press and release. */
			const quickClick = async (elExpr) => {
				const at = await t.ev(`(() => { const el = ${elExpr}; if (!el) return null; const r = el.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) return null; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
				if (!at) return false;
				const base = { x: at.x, y: at.y, button: 'left', clickCount: 1 };
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mousePressed', buttons: 1, ...base });
				await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseReleased', buttons: 0, ...base });
				return true;
			};
			const click = async (label, k, block, quick) => {
				const expr = btn(leafOf(k), block);
				if (!(await t.ev(`!!${expr}`))) {
					problems.push(`${label}: there is no + on the card of block ${block}`);
					return false;
				}
				if (quick) return quickClick(expr);
				await t.realClick(expr);
				return true;
			};
			/** Wait until the note has had `writes` more writes (or 4 s), then let the redraws finish. */
			const settle = async (writes, mods0) => {
				const t0 = Date.now();
				while ((await t.ev('window.__gs61.mods.length')) < mods0 + writes && Date.now() - t0 < 4000) await t.sleep(80);
				await t.sleep(600);
				await park();
			};
			/** The picture with the cursor parked must be the note: the blocks hold `want`, one card per block shows its block's value (and name). */
			const judge = async (label, rel, want, wantNames, modes) => {
				const disk = t.counterValues(rel);
				const names = namesOf(rel);
				const shown = [];
				if (!same(disk, want)) problems.push(`${label}: the blocks hold ${J(disk)}, expected ${J(want)} (a click was written into another block)`);
				if (wantNames && !same(names, wantNames)) problems.push(`${label}: the note's names are ${J(names)}, expected ${J(wantNames)}`);
				for (const [k, mode] of modes) {
					const cards = await t.ev(`window.__gs61.cards(${leafOf(k)})`);
					shown.push(`${k}:${mode}[${cards.map((c) => c.block + ':' + c.value).join(' ')}]`);
					if (cards.length !== disk.length) problems.push(`${label}: pane ${k} (${mode}) draws ${cards.length} card(s) for ${disk.length} blocks`);
					for (const c of cards) {
						if (c.value !== disk[c.block]) problems.push(`${label}: pane ${k} (${mode}) card of block ${c.block} shows ${c.value}, the block holds ${disk[c.block]}`);
						if (wantNames && c.name !== names[c.block]) problems.push(`${label}: pane ${k} (${mode}) card of block ${c.block} is named ${c.name}, the block is ${names[c.block]}`);
					}
				}
				if (outsideBlocks(t.read(rel)) !== outsideBlocks(FIXTURES[rel])) problems.push(`${label}: the note's text outside the blocks changed`);
				outcomes.push(`${label}: disk ${J(disk)} cards ${shown.join(' ')}`);
			};
			/**
			 * One case. `steps`: [pane, block] clicks, the first a real click, the rest quick ones `gap` ms after the one before. `follow`: [block, want] a slow click afterwards
			 * on that block (it must write the block it is on). `fast`: false for the controls (click 2 may come after the first write).
			 */
			const runCase = async (label, { rel, mode, steps, gap = 120, want, names = null, follow = null, panes = null, fast = true, record = mode === 'lp' && fast }) => {
				try {
					await open(rel, mode);
					if (panes) await openB(rel, panes);
					const modes = [['A', mode], ...(panes ? [['B', panes]] : [])];
					await t.ev('(() => { window.__gs61.clicks.length = 0; window.__gs61.mods.length = 0; return true; })()');
					if (record) await t.ev(`window.__gs61.recStart(${A})`);
					for (let i = 0; i < steps.length; i++) {
						if (i) await t.sleep(gap);
						if (!(await click(label, steps[i][0], steps[i][1], i > 0))) break;
					}
					await settle(steps.length, 0);
					const rec = record ? await t.ev('window.__gs61.recStop()') : null;
					const log = await t.ev('({ clicks: window.__gs61.clicks, mods: window.__gs61.mods })');
					if (fast) {
						// Anti-vacuity: the second click is inside the first block's debounce, i.e. before the note's first write.
						if (log.clicks.length !== steps.length) problems.push(`${label}: ${log.clicks.length} + click(s) were logged for ${steps.length}`);
						else if (!(log.mods.length && log.clicks[1].t < log.mods[0])) problems.push(`${label}: click 2 (t ${log.clicks[1]?.t}) did not come before the first write (t ${log.mods[0]}): the phase would not exercise the pending edit`);
					}
					await judge(label, rel, want, names, modes);
					if (rec) outcomes.push(`${label}: wrong-card frames: pending-on-another-block ${rec.pending}, stale ${rec.stale} (counted ${rec.counted}, longest counted run ${rec.longest}) of ${rec.frames}${staleStats(rec)}`);
					if (rec && wrongCards(rec)) problems.push(`${label}: ${wrongCards(rec)}`);
					if (follow) {
						const [block, want2] = follow;
						const mods0 = (await t.ev('window.__gs61.mods.length'));
						if (await click(`${label} then`, 'A', block, false)) await settle(1, mods0);
						await judge(`${label} then click block ${block}`, rel, want2, names, modes);
					}
				} catch (e) {
					problems.push(`${label}: ${e.message}`);
				} finally {
					await t.ev('window.__gs61.recStop()').catch(() => {});
				}
			};
			const formSave = async (label, block, from, to, plus, gap) => {
				const pencil = `(window.__gs61.root(${A}, ${block})?.querySelector('.dse-chrome button[data-dse-chrome-item="edit"]'))`;
				await t.waitFor(`!!${pencil}`, `${label}: the Edit pencil is drawn`);
				await t.ev(`${pencil}.focus({ focusVisible: true })`);
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
				await waitFormOpen(`${label} form`);
				t.expect(await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace('name: ${from}', 'name: ${to}'); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`), `${label}: the form has no raw box`);
				await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${label}: Save is enabled`);
				// The form is modal: the + on the other block is a script click (the card still handles it like a user's), Save follows `gap` ms later.
				t.expect(await t.ev(`(() => { const b = ${btn(A, plus)}; if (!b) return false; b.click(); return true; })()`), `${label}: no + on block ${plus}`);
				await t.sleep(gap);
				await t.ev(`(${SAVE}).click()`);
				await t.waitFor(`!document.querySelector('.modal-container .dse-modal')`, `${label}: the form closed`);
			};
			try {
				// (a) LP, three callouts: + upper, + middle 120 ms later. Base: [6,5,6], the lower card shows the middle's 6 for 7-9 frames.
				await runCase('(a) LP callouts, upper then middle', { rel: T3, mode: 'lp', steps: [['A', 0], ['A', 1]], want: [6, 6, 5], follow: [2, [6, 6, 6]] });
				// (b) the same with a third click ~280 ms after the second. Base: [6,5,7].
				await runCase('(b) LP callouts, upper, middle, lower', { rel: T3, mode: 'lp', steps: [['A', 0], ['A', 1], ['A', 2]], gap: 250, want: [6, 6, 6] });
				// (c) four callouts, blocks 1 and 2. Base: [5,6,5,6].
				await runCase('(c) LP four callouts, blocks 1 then 2', { rel: T4, mode: 'lp', steps: [['A', 1], ['A', 2]], want: [5, 6, 6, 5], follow: [3, [5, 6, 6, 6]] });
				// (d) two counters per callout: X of the upper, Y of the middle. Base: [6,3,5,3,5,4].
				await runCase('(d) LP callouts of two counters, X upper then Y middle', { rel: XY3, mode: 'lp', steps: [['A', 0], ['A', 3]], want: [6, 3, 5, 4, 5, 3] });
				// (e) the upper's edit form is open, a + on the middle, Save 120 ms later. Base: [5,5,6].
				await t.ev(`${prefs}.set('authoringControls', true)`);
				try {
					const label = '(e) LP callouts, form Save on the upper 120 ms after + on the middle';
					try {
						await open(T3, 'lp');
						await t.ev('(() => { window.__gs61.clicks.length = 0; window.__gs61.mods.length = 0; return true; })()');
						await t.ev(`window.__gs61.recStart(${A})`);
						await formSave(label, 0, 'Twin', 'Edited', 1, 120);
						await settle(2, 0);
						const rec = await t.ev('window.__gs61.recStop()');
						const log = await t.ev('({ clicks: window.__gs61.clicks, mods: window.__gs61.mods })');
						if (!(log.clicks.length === 1 && log.mods.length >= 1)) problems.push(`${label}: the + click or the writes were not logged (${J(log)})`);
						await judge(label, T3, [5, 6, 5], ['Edited', 'Twin', 'Twin'], [['A', 'lp']]);
						if (rec) outcomes.push(`${label}: wrong-card frames: pending-on-another-block ${rec.pending}, stale ${rec.stale} (counted ${rec.counted}, longest counted run ${rec.longest}) of ${rec.frames}${staleStats(rec)}`);
						if (rec && wrongCards(rec)) problems.push(`${label}: ${wrongCards(rec)}`);
					} catch (e) {
						problems.push(`${label}: ${e.message}`);
					}
				} finally {
					await t.ev(`${prefs}.set('authoringControls', false)`);
				}
				// (f) LP plain fences: + 0, + 1. Base: [6,5,6].
				await runCase('(f) LP plain fences, first then second', { rel: PL3, mode: 'lp', steps: [['A', 0], ['A', 1]], want: [6, 6, 5], follow: [2, [6, 6, 6]] });
				// (g) Reading view callouts. Base: [6,5,6].
				await runCase('(g) Reading view callouts, first then second', { rel: T3, mode: 'rv', steps: [['A', 0], ['A', 1]], want: [6, 6, 5], follow: [2, [6, 6, 6]] });
				// (h) Reading view plain fences. Base: [6,5,6].
				await runCase('(h) Reading view plain fences, first then second', { rel: PL3, mode: 'rv', steps: [['A', 0], ['A', 1]], want: [6, 6, 5] });
				// (i) two panes of the same note: + upper in the Live Preview pane, + middle in the Reading view pane. Base: [6,5,6].
				await runCase('(i) two panes, upper in Live Preview, middle in Reading view', { rel: T3, mode: 'lp', panes: 'rv', steps: [['A', 0], ['B', 1]], want: [6, 6, 5], follow: [2, [6, 6, 6]] });
				// (j) controls: these were clean before the fix and must stay clean.
				await runCase('(j1) LP callouts, middle then lower', { rel: T3, mode: 'lp', steps: [['A', 1], ['A', 2]], want: [5, 6, 6] });
				await runCase('(j2) LP callouts, upper then middle 700 ms apart', { rel: T3, mode: 'lp', steps: [['A', 0], ['A', 1]], gap: 700, want: [6, 6, 5], fast: false });
				await runCase('(j3) LP two callouts, upper then lower', { rel: T2, mode: 'lp', steps: [['A', 0], ['A', 1]], want: [6, 6] });
				try {
					await open(T3, 'lp');
					const label = '(j4) LP callouts, three slow clicks';
					for (const [block, want] of [[0, [6, 5, 5]], [1, [6, 6, 5]], [2, [6, 6, 6]]]) {
						const mods0 = await t.ev('window.__gs61.mods.length');
						if (await click(label, 'A', block, false)) await settle(1, mods0);
						await judge(`${label} (block ${block})`, T3, want, null, [['A', 'lp']]);
					}
				} catch (e) {
					problems.push(`(j4): ${e.message}`);
				}
			} finally {
				await t.ev(`(() => { const P = window.__gs61; if (P?.modRef) app.vault.offref(P.modRef); if (P?.rec) P.rec.stop = true; if (P?.recUnwrap) P.recUnwrap(); return true; })()`);
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs61-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of ALL) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- outcomes: ${outcomes.join('; ')}`);
			t.expect((await t.noticesSince(m)).length === 0, `a Notice appeared: ${J(await t.noticesSince(m))}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return `two quick clicks on identical blocks each land in the block clicked and every card shows its own block (Live Preview callouts: 3 and 4 callouts, a third click, two counters per callout, a form Save; Live Preview plain fences; Reading view callouts and plain fences; two panes; slow and spread-out controls): ${outcomes.join('; ')}`;
		},
	},
	{
		// G-S59 (SC-472): the scroll pin / hold is released by the REDRAW it protects, not by a timer that a busy main thread can outrun.
		// Another pane's redraw can occupy the main thread for seconds, so the redraw of the pane we watch starts late - more than
		// PIN_TTL_MS (2.5 s) after the write - and a pin or hold that a plain 2.5 s timer already dropped lets the browser clamp scrollTop
		// (stock: Reading 2779 -> 2001, Live Preview host 7486 -> 3745). A real load cannot be scripted, so the main thread is kept busy for
		// BUSY_MS (4 s) right after each write, which is what makes the redraw late. There is no CPU throttle (SC-561): under CDP's 8x throttle a
		// write's ~2 s of style and layout work took 14-20 s at idle against the 30 s cap and failed under load; without it the wait is 5.5-9.4 s at
		// load 6-35 and the two SC-472 controls (the develop build before SC-472, a plain 2.5 s timer) still FAIL (a) and (b) on every write.
		// Phases, 3 writes each, an outside vault.process:
		//   (a) Reading pane A and Live Preview pane B of tall.md, both parked in the tracker, A observed (SC-470's sibling case);
		//   (b) a Live Preview host of lpembtracker.md parked at its end (SC-522), a Reading pane showing the tracker's note parked in it.
		// Event-based wait, no timer decides an outcome: until the pin / hold attribute was seen on and is gone AND the observed tracker was
		// replaced and a mounted one is back (cap 30 s). Per write: scrollTop identical in every frame, the pin on when the tracker was
		// replaced, released, the tracker redrawn. Anti-vacuity: the write -> redraw latency is recorded per write and a phase FAILS as vacuous
		// unless at least one of its writes was redrawn later than PIN_TTL_MS (otherwise the race was not exercised).
		id: 'G-S59',
		async run(t) {
			const PIN_TTL_MS = 2500; // redrawBackstop.ts
			const WRITES = 3;
			const BUSY_MS = 4000;
			const CAP_MS = 30000;
			const RD = (leaf) => `(${leaf}).view.containerEl.querySelector('.markdown-reading-view > .markdown-preview-view')`;
			const parkReading = async (leaf, below = 1500) => {
				for (let i = 0; i < 3; i++) {
					await t.ev(`(() => { const s = ${RD(leaf)}; const r = ${t.root(TRACKER, leaf)}; s.scrollTop = r.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop + ${below}; return true; })()`);
					await t.sleep(450);
				}
			};
			// Starts the recorder (window.__gs59, polled through `.done`): per frame the scroller's scrollTop and whether the attribute `attr` is on
			// `attrEl()`; a MutationObserver notes when the tagged tracker is replaced (milliseconds after window.__gs59t0, the write) and whether the
			// attribute was on then. `mounted()` says a mounted tracker other than the tagged one is in the pane. Done once the attribute was seen on and is
			// gone, the tracker was replaced and is mounted, plus 10 frames; it stops by itself after 40 s.
			const record = (cfg) => t.ev(`(() => { const s = ${cfg.scroller}; const tagged = ${cfg.tagged}; const attrEl = ${cfg.attrEl}; const mounted = ${cfg.mounted}; const attr = ${JSON.stringify(cfg.attr)}; const other = ${cfg.other ?? 'null'}; const st = { otherAt: null, done: false, isTagged: !!tagged && tagged.__lcTag === 'gs59', st0: s.scrollTop, max0: s.scrollHeight - s.clientHeight, frames: 0, stMin: s.scrollTop, stMax: s.scrollTop, stEnd: s.scrollTop, pinSeen: false, released: false, redrawAt: null, pinAtRedraw: null, framesOn: 0, afterDone: 0, ready: false, timedOut: false }; window.__gs59 = st; const mo = new MutationObserver(() => { if (st.otherAt === null && other && !other.isConnected) st.otherAt = Math.round(performance.now() - (window.__gs59t0 ?? performance.now())); if (st.redrawAt === null && tagged && !tagged.isConnected) { st.redrawAt = Math.round(performance.now() - (window.__gs59t0 ?? performance.now())); st.pinAtRedraw = !!attrEl() && attrEl().hasAttribute(attr); } }); mo.observe(other ? document.body : s, { childList: true, subtree: true }); const t0 = performance.now(); const tick = () => { const v = s.scrollTop; st.frames++; st.stMin = Math.min(st.stMin, v); st.stMax = Math.max(st.stMax, v); st.stEnd = v; const el = attrEl(); const on = !!el && el.hasAttribute(attr); if (on) { st.pinSeen = true; st.framesOn++; } else if (st.pinSeen) st.released = true; if (st.released && st.redrawAt !== null && mounted()) { st.ready = true; st.afterDone++; } if (st.afterDone >= 10) { st.done = true; mo.disconnect(); return; } if (performance.now() - t0 > 40000) { st.timedOut = true; st.done = true; mo.disconnect(); return; } requestAnimationFrame(tick); }; requestAnimationFrame(tick); return true; })()`);
			// One write with the main thread kept busy after it; returns the recorder's state. The spin is the only source of lateness (SC-561: no throttle).
			const busyWrite = async (rel, value) => {
				let busyRef = null;
				let waitedMs = 0;
				try {
					// A slow `modify` handler of some other plugin: the main thread is busy for BUSY_MS (wall clock) right after the write, so the
					// redraw that follows starts later than PIN_TTL_MS whatever the order in which Obsidian's panes handle the write (measured under
					// a throttle alone, phase (b)'s embed redraw came 0.4 s after the write in some runs and 12 s in others).
					busyRef = await t.ev(`(() => { const rel = ${JSON.stringify(rel)}; const ref = app.vault.on('modify', (f) => { if (f.path !== rel) return; setTimeout(() => { const end = performance.now() + ${BUSY_MS}; while (performance.now() < end); }, 0); }); window.__gs59busy = ref; return true; })()`);
					await t.ev(`(async () => { window.__gs59t0 = performance.now(); await app.vault.process(app.vault.getAbstractFileByPath(${JSON.stringify(rel)}), (c) => c.replace(/ {2}value: \\d+/, '  value: ${value}')); })()`);
					try {
						// released + redrawn + mounted is the outcome, then the 10 frames after it (waitedMs: the wait after the write call, to be read against CAP_MS)
						const w0 = Date.now();
						await t.waitFor('window.__gs59 && (window.__gs59.ready || window.__gs59.done)', `the pin or hold released and the tracker redrawn (${rel}, write value ${value})`, CAP_MS);
						await t.waitFor('window.__gs59 && window.__gs59.done', `the 10 frames after the release (${rel}, write value ${value})`, CAP_MS);
						waitedMs = Date.now() - w0;
					} catch (e) {
						const state = await t.ev('JSON.stringify(Object.assign({ atMs: Math.round(performance.now() - (window.__gs59t0 ?? 0)) }, window.__gs59))').catch(() => 'state unreadable');
						throw t.fail(`${e instanceof Error ? e.message : String(e)}; recorder state ${state}`);
					}
				} finally {
					if (busyRef) await t.ev(`(() => { if (window.__gs59busy) app.vault.offref(window.__gs59busy); window.__gs59busy = null; return true; })()`);
				}
				return t.ev(`Object.assign({ waitedMs: ${waitedMs} }, window.__gs59)`);
			};
			const check = (tag, m, value, rel, what) => {
				t.expect(t.read(rel).includes(`  value: ${value}`), `${tag}: the write did not land`);
				t.expect(!m.timedOut, `${tag}: the pin or hold was not released and the tracker redrawn within 40 s of page time (${JSON.stringify(m)})`);
				t.expect(m.isTagged, `${tag}: the observed tracker was not tagged before the write`);
				t.expect(m.redrawAt !== null, `${tag}: the observed tracker was never replaced - the write cannot reach the clamp`);
				t.expect(m.st0 > 0, `${tag}: the pane was not scrolled before the write`);
				t.expect(m.stMin === m.st0 && m.stMax === m.st0 && m.stEnd === m.st0, `${tag}: scrollTop moved: start ${m.st0}, min ${m.stMin}, max ${m.stMax}, end ${m.stEnd} over ${m.frames} frames (tracker replaced ${m.redrawAt} ms after the write, ${what} on ${m.framesOn} frames, on at the redraw: ${m.pinAtRedraw})`);
				t.expect(m.pinSeen && m.released, `${tag}: ${what} was never seen on and then released (seen ${m.pinSeen}, released ${m.released}, ${m.framesOn} frames on)`);
				t.expect(m.pinAtRedraw === true, `${tag}: ${what} was not on when the tracker was replaced (${m.redrawAt} ms after the write) - it was dropped before the redraw`);
				return m.redrawAt;
			};
			const out = [];
			const fails = t.problems();
			// A phase: setup once, then WRITES writes (park/tag, record, busy write, check, reset); every write runs even after one fails.
			const phase = async (name, rel, { setup, park, tagRecord, what, teardown }) => {
				const lat = [];
				const notes = [];
				try {
					await t.reset(rel);
					await setup();
					for (let k = 0; k < WRITES; k++) {
						const tag = `${name} write ${k + 1}`;
						try {
							await park();
							const cfg = await tagRecord();
							await record(cfg);
							const m = await busyWrite(rel, k + 2);
							lat.push(m.redrawAt);
							notes.push(`${m.redrawAt} ms${m.otherAt !== null ? ` (other pane ${m.otherAt} ms)` : ''} (held ${m.st0}, waited ${m.waitedMs} ms)`);
							check(tag, m, k + 2, rel, what);
						} catch (e) {
							fails.push(e instanceof Error ? e.message : String(e));
						}
						try {
							await t.reset(rel); // then wait for the pin / hold of that write to go
							await t.waitFor(`!document.querySelector('[data-dse-scroll-pin], [data-dse-lp-embed-hold], [data-dse-lp-hold]')`, 'the pin and holds of the reset write to be gone', CAP_MS);
							await t.sleep(600); // let the layout settle before parking again
						} catch (e) {
							fails.push(`${name} write ${k + 1} reset: ${e instanceof Error ? e.message : String(e)}`);
						}
					}
					// (a write that errored has no latency: its own message says why, and a vacuity verdict on the rest would only bury it)
					if (lat.length === WRITES && !lat.some((ms) => ms !== null && ms > PIN_TTL_MS)) {
						fails.push(`${name}: vacuous - no write was redrawn later than PIN_TTL_MS (${PIN_TTL_MS} ms); latencies ${JSON.stringify(lat)}. The race this scenario is about was not exercised`);
					}
				} catch (e) {
					fails.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
				} finally {
					try {
						await teardown();
					} catch {
						/* best effort */
					}
				}
				out.push(`${name}: write -> redraw ${notes.join(', ')}`);
			};

			// (a) Reading pane A + Live Preview pane B of tall.md; an outside vault.process; A observed.
			{
				const rel = 'Lifecycle/tall.md';
				const A = 'window.__gs59A';
				const cmB = 'window.__gs59B.view.editor.cm';
				const lpRootB = `Array.from(${cmB}.contentDOM.querySelectorAll('${TRACKER}')).find((x) => x.isConnected)`;
				await phase('(a) Reading pane + Live Preview pane', rel, {
					setup: async () => {
						await t.open(rel);
						await t.ev(`(async () => { window.__gs59A = app.workspace.getMostRecentLeaf(); const b = app.workspace.getLeaf('split', 'vertical'); window.__gs59B = b; await b.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'source', source: false }, active: false }); app.workspace.setActiveLeaf(window.__gs59A, { focus: true }); return true; })()`);
						await t.sleep(2000);
					},
					park: async () => {
						// B (Live Preview) inside the tracker too: its widget is drawn and redrawn, which is the load on the main thread
						for (let i = 0; i < 12 && !(await t.ev(`!!(${lpRootB})`)); i++) {
							await t.ev(`(() => { ${cmB}.scrollDOM.scrollTop += 600; return true; })()`);
							await t.sleep(250);
						}
						for (let i = 0; i < 2; i++) {
							await t.ev(`(() => { const s = ${cmB}.scrollDOM; const r = ${lpRootB}; if (r) s.scrollTop = r.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop + 1500; return true; })()`);
							await t.sleep(300);
						}
						await parkReading(A);
					},
					tagRecord: async () => {
						await t.tag(TRACKER, 'gs59', A);
						return {
							scroller: RD(A),
							tagged: t.root(TRACKER, A),
							attrEl: `() => ${RD(A)}`,
							mounted: `() => Array.from(${t.readingScope(A)}.querySelectorAll('${TRACKER}')).some((x) => x.isConnected && x.__lcTag !== 'gs59' && x.childElementCount > 0)`,
							attr: 'data-dse-scroll-pin',
						};
					},
					what: 'the Reading pane\'s data-dse-scroll-pin',
					teardown: async () => {
						await t.ev(`(() => { if (window.__gs59B) window.__gs59B.detach(); window.__gs59B = null; return true; })()`);
					},
				});
			}

			// (b) a Live Preview host (lpembhostend.md) parked at its end embedding the tracker's note, a second Reading pane showing that note.
			{
				const rel = 'Lifecycle/lpembtracker.md';
				const host = 'Lifecycle/lpembhostend.md';
				const A = 'window.__gs59A';
				const C = 'window.__gs59C';
				const cmA = `(${A}).view.editor.cm`;
				const embedOf = `Array.from(${cmA}.contentDOM.children).find((e) => e.classList.contains('internal-embed') && !!e.querySelector('${TRACKER}'))`;
				const embRoot = `((${embedOf}) || null)?.querySelector('${TRACKER}')`;
				await phase('(b) Live Preview host embedding the tracker + a Reading pane of it', rel, {
					setup: async () => {
						await t.open(host);
						await t.ev(`(async () => { window.__gs59A = app.workspace.getMostRecentLeaf(); await window.__gs59A.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(host)}, mode: 'source', source: false }, active: true }); window.__gs59A.view.editor.setCursor({ line: 0, ch: 0 }); const c = app.workspace.getLeaf('split', 'vertical'); window.__gs59C = c; await c.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'preview' }, active: false }); app.workspace.setActiveLeaf(window.__gs59A, { focus: true }); return true; })()`);
						await t.waitFor(`!!(${t.root(TRACKER, C)})`, '(b) the tracker is drawn in the second pane', 60000);
					},
					park: async () => {
						await parkReading(C, 1500); // the second pane: the load
						const s = `${cmA}.scrollDOM`;
						await t.ev(`(() => { ${s}.scrollTop = 0; return true; })()`);
						for (let i = 0; i < 60 && !(await t.ev(`!!(${embRoot})`)); i++) {
							await t.ev(`(() => { const s = ${s}; s.scrollTop += Math.round(s.clientHeight * 0.6); return true; })()`);
							await t.sleep(200);
						}
						await t.waitFor(`!!(${embRoot}) && (${embRoot}).childElementCount > 0`, '(b) the embedded tracker is drawn in the Live Preview host', 60000);
						for (let i = 0; i < 3; i++) {
							await t.ev(`(() => { const s = ${s}; s.scrollTop = s.scrollHeight; return true; })()`);
							await t.sleep(450);
						}
						t.expect(await t.ev(`!!(${embRoot})`), '(b) the embedded tracker left the document while parking');
					},
					tagRecord: async () => {
						await t.ev(`(() => { (${embRoot}).__lcTag = 'gs59'; return true; })()`);
						await t.tag(TRACKER, 'gs59', C);
						return {
							other: t.root(TRACKER, C),
							scroller: `${cmA}.scrollDOM`,
							tagged: embRoot,
							attrEl: `(() => { const e = ${embedOf}; return () => e; })()`,
							mounted: `() => { const e = ${embedOf}; return !!e && Array.from(e.querySelectorAll('${TRACKER}')).some((x) => x.isConnected && x.__lcTag !== 'gs59' && x.childElementCount > 0); }`,
							attr: 'data-dse-lp-embed-hold',
						};
					},
					what: 'the host embed\'s data-dse-lp-embed-hold',
					teardown: async () => {
						await t.ev(`(() => { if (window.__gs59C) window.__gs59C.detach(); window.__gs59C = null; return true; })()`);
					},
				});
			}

			// (c) the reader SCROLLS while the redraw is late (SC-472 r3 MEDIUM-1, r5 MEDIUM-1). Neither Obsidian's scroll virtualisation taking the tracker's
			// section (the arm-time root) out of the document, nor a block being rendered for the first time because the reader scrolled it into view, is a
			// redraw: the sizer is still at its arm-time height, and the pin must still be on when the late redraw collapses it (versions that counted
			// them released at once: 7456 -> 3889, and 10111 -> 6544 with two trackers). The redraw is made late by holding the pane's `setViewData`
			// (as G-S18 (d) does) and is let go at write + (PIN_TTL_MS - 100 ms), a moment the test constructs: a correct build must still be pinned
			// then, and the scroll has ended before it (asserted), so a release at ANY earlier point - however delayed - is caught. Real CDP wheel
			// events scroll; no busy spin. Three scrolls: to the note's end, down then back up (one tracker), and to the second tracker
			// of a two-tracker note (pin-virt2.md). Anti-vacuity: the root left the document (one tracker) / a second root was drawn (two), the sizer
			// was untouched until the redraw was let go, then collapsed and came back. The bound at the end is the floor: the page cannot be higher
			// than the arm-time scrollHeight allows (Obsidian re-measures the sections the reader scrolled into: -512 px here, -448 px on stock).
			// SC-561: the scroll must end before GO_AT (asserted) and that is the only part of (c) that load can break, because each wheel step makes Obsidian
			// render the sections it passes and the second tracker's first mount costs 1-2.5 s of main thread by itself. So the scrolls are two large wheel steps
			// (2 x 3000; down then up 2 x 3000, -1800; second tracker 2 x 6000) instead of 10 x 600 and an attempt whose scroll still ended after GO_AT is discarded
			// and the variant re-run (ENV_RETRIES = 2): only that environment check can trigger a re-run, the product assertions run on the valid attempt.
			{
				const A = 'window.__gs59A';
				const RDA = RD(A);
				const SIZER = `${RDA}.querySelector(':scope > .markdown-preview-sizer')`;
				const GO_AT = PIN_TTL_MS - 100; // a correct build is pinned until at least PIN_TTL_MS + 30 painted frames; it must stay below PIN_TTL_MS
				const ENV_RETRIES = 2; // re-runs of a variant whose scroll was too slow (environment only), SC-561
				try {
					await t.reset('Lifecycle/pin-virt.md');
					await t.open('Lifecycle/pin-virt.md');
					await t.ev(`(() => { window.__gs59A = app.workspace.getMostRecentLeaf(); return true; })()`);
					for (const variant of [
						{ name: 'to the end', rel: 'Lifecycle/pin-virt.md', kind: 'tagLeft' },
						{ name: 'down then up', rel: 'Lifecycle/pin-virt.md', kind: 'tagLeft' },
						{ name: 'to the second tracker', rel: 'Lifecycle/pin-virt2.md', kind: 'second' },
					]) {
						const rel = variant.rel;
						const tag = `(c) scroll ${variant.name}`;
						try {
							// A scroll that ends after GO_AT is an environment problem (the machine is loaded), not a verdict on the pin: re-run the variant, at most ENV_RETRIES times,
							// and only when this check alone failed. The product assertions below run on the attempt whose environment was valid (SC-561).
							let scrolledBy = 0;
							const envRetries = [];
							for (let attempt = 0; ; attempt++) {
								await t.reset(rel);
								await t.open(rel);
								await t.waitFor(`!document.querySelector('[data-dse-scroll-pin]')`, `${tag}: the pin of the reset write is gone`, CAP_MS);
								await t.ev(`(() => { ${RDA}.scrollTop = 0; return true; })()`);
								await t.waitFor(`!!(${t.root(TRACKER, A)})`, `${tag}: the tracker is drawn again`, CAP_MS);
								await parkReading(A);
								await t.tag(TRACKER, 'gs59', A);
								await t.ev(`(() => { const s = ${RDA}; const tagged = ${t.root(TRACKER, A)}; const sz = ${SIZER}; const mh0 = parseFloat(sz.style.minHeight); const o = (${A}).view.setViewData; const v = (${A}).view; window.__gs59go = null; v.setViewData = function (d, c) { v.setViewData = o; window.__gs59go = () => o.call(v, d, c); }; const roots0 = new Set(Array.from(s.querySelectorAll('[data-dse-element]'))); const st = { mh0, sh0: s.scrollHeight, ch0: s.clientHeight, st0: Math.round(s.scrollTop), tagLeft: false, second: false, writeAt: null, goAt: null, low: null, back: null, pinAtLow: null, pinOn: false, pinOff: null, stAfterGoMin: null, frames: 0, done: false, mhNow: mh0 }; window.__gs59c = st; const mo = new MutationObserver(() => { const z = ${SIZER}; const mh = z ? parseFloat(z.style.minHeight) : NaN; st.mhNow = mh; if (!tagged.isConnected) st.tagLeft = true; if (Array.from(s.querySelectorAll('[data-dse-element]')).some((r) => r.isConnected && !roots0.has(r) && r.childElementCount > 0)) st.second = true; if (st.goAt !== null && st.low === null && mh < mh0 - 2) { st.low = Math.round(performance.now() - st.goAt); st.pinAtLow = s.hasAttribute('data-dse-scroll-pin'); st.stAtLow = Math.round(s.scrollTop); st.shMin = s.scrollHeight; st.ch = s.clientHeight; } if (st.low !== null && st.back === null && mh >= mh0 - 2) st.back = Math.round(performance.now() - st.goAt); }); mo.observe(s, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] }); const tick = () => { if (st.abort) { st.done = true; mo.disconnect(); return; } st.frames++; const on = s.hasAttribute('data-dse-scroll-pin'); if (on) st.pinOn = true; if (st.pinOn && !on && st.pinOff === null) st.pinOff = st.goAt === null ? -1 : Math.round(performance.now() - st.goAt); if (st.goAt !== null) { const v = Math.round(s.scrollTop); st.stAfterGoMin = st.stAfterGoMin === null ? v : Math.min(st.stAfterGoMin, v); if (st.low !== null && st.back === null) st.shMin = Math.min(st.shMin, s.scrollHeight); } if (st.pinOff !== null && st.back !== null && st.pinOff >= 0) { st.afterDone = (st.afterDone || 0) + 1; } if ((st.afterDone || 0) >= 10 || performance.now() - (st.t0 ??= performance.now()) > 40000) { st.done = true; st.stEnd = Math.round(s.scrollTop); st.endMax = Math.round(s.scrollHeight - s.clientHeight); mo.disconnect(); return; } requestAnimationFrame(tick); }; requestAnimationFrame(tick); return true; })()`);
								await t.ev(`(async () => { window.__gs59c.writeAt = performance.now(); await app.vault.process(app.vault.getAbstractFileByPath(${JSON.stringify(rel)}), (c) => c.replace('  value: 1', '  value: 2')); })()`);
								await t.waitFor('typeof window.__gs59go === "function"', `${tag}: the pane reached setViewData`, CAP_MS);
								const c = await t.ev(`(() => { const r = ${RDA}.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
								const wheel = async (dy, n) => {
									for (let i = 0; i < n; i++) {
										await t.cdp.call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c.x, y: c.y, deltaX: 0, deltaY: dy });
										await t.sleep(16);
									}
								};
								if (variant.kind === 'second') {
									await wheel(6000, 2);
								} else {
									await wheel(3000, 2);
									if (variant.name === 'down then up') await wheel(-1800, 1);
								}
								scrolledBy = await t.ev('Math.round(performance.now() - window.__gs59c.writeAt)');
								if (scrolledBy >= GO_AT) {
									if (attempt >= ENV_RETRIES) throw t.fail(`${tag}: environment (re-run, check /proc/loadavg): the scroll took ${scrolledBy} ms, past the ${GO_AT} ms the redraw is let go at; a build that is still pinned there may legitimately let go from its backstop (${PIN_TTL_MS} ms)`);
									envRetries.push(`${tag} attempt ${attempt + 1}: ${scrolledBy} ms`);
									// the discarded attempt's recorder is stopped, not awaited: when the scroll took 3 s or more a correct build's backstop has already released the pin (pinOff -1), so `done` would only come from the 40 s self-stop (SC-561 r4)
									await t.ev(`(() => { window.__gs59c.abort = true; if (window.__gs59go) { try { window.__gs59go(); } catch {} } window.__gs59go = null; return true; })()`);
									continue;
								}
								break;
							}
							await t.waitFor(variant.kind === 'second' ? 'window.__gs59c.second' : 'window.__gs59c.tagLeft', variant.kind === 'second' ? `${tag}: the second tracker was drawn` : `${tag}: the tracker's section left the document (virtualisation)`, CAP_MS);
							await t.waitFor(`performance.now() - window.__gs59c.writeAt >= ${GO_AT}`, `${tag}: write + ${GO_AT} ms`, CAP_MS);
							const mid = await t.ev(`(() => { const s = ${RDA}; const z = ${SIZER}; return { pin: s.hasAttribute('data-dse-scroll-pin'), st: Math.round(s.scrollTop), mh: parseFloat(z.style.minHeight), at: Math.round(performance.now() - window.__gs59c.writeAt) }; })()`);
							const pre = await t.ev('Object.assign({}, window.__gs59c)');
							t.expect((variant.kind === 'second' ? pre.second : pre.tagLeft) && Math.abs(mid.mh - pre.mh0) <= 2, `${tag}: not the geometry under test: the section left ${pre.tagLeft}, a second tracker drawn ${pre.second}, the sizer ${pre.mh0} -> ${mid.mh} before the redraw`);
							t.expect(mid.pin, `${tag}: the pin was released before the late redraw (${mid.at} ms after the write), when the reader's scroll ${variant.kind === 'second' ? 'drew a second tracker' : 'took the tracker\'s section out of the document'} (scrollTop ${pre.st0} -> ${mid.st}, sizer untouched at ${mid.mh})`);
							await t.ev(`(() => { window.__gs59c.goAt = performance.now(); window.__gs59go(); return true; })()`);
							await t.waitFor('window.__gs59c.done', `${tag}: the redraw finished and the pin released`, CAP_MS);
							const m = await t.ev('Object.assign({}, window.__gs59c)');
							t.expect(m.low !== null && m.back !== null, `${tag}: the redraw never collapsed the sizer and brought it back (low ${m.low}, back ${m.back}) - it cannot reach the clamp`);
							t.expect(m.pinAtLow === true, `${tag}: the pin was not on when the sizer collapsed`);
							t.expect(m.pinOff !== null && m.pinOff >= 0, `${tag}: the pin was never released after the redraw`);
							// The clamp is the pin's job: while the sizer is collapsed the scroller must not get shorter than it was at the arm (stock, pin
							// released early: scrollHeight 4.9k and scrollTop 7456 -> 3889).
							t.expect(m.shMin >= m.sh0 - 2, `${tag}: the scroller got shorter while the sizer was collapsed (scrollHeight ${m.sh0} at the arm, ${m.shMin} then) - the pin was not holding; pin released ${m.pinOff} ms after the redraw was let go, sizer collapsed at ${m.low} ms and back at ${m.back} ms`);
							// At the end the page may be higher than the reader left it, but not beyond what the arm-time height allows.
							t.expect(m.stEnd >= Math.min(mid.st, m.sh0 - m.ch0) - 2, `${tag}: the reader was moved: scrollTop ${mid.st} before the redraw, min ${m.stAfterGoMin} after it, ${m.stEnd} at the end (the arm-time floor allows ${m.sh0 - m.ch0})`);
							out.push(`${tag}: pin on ${mid.at} ms after the write, scrollHeight stayed ${m.shMin} (arm ${m.sh0}) through the collapse (reader at ${mid.st}, end ${m.stEnd}), sizer collapsed ${m.low} ms and back ${m.back} ms after the redraw was let go, pin released at ${m.pinOff} ms, scroll ended ${scrolledBy} ms after the write${envRetries.length ? ` (after ${envRetries.length} discarded attempt(s) whose scroll was too slow: ${envRetries.join(', ')})` : ''}`);
						} catch (e) {
							fails.push(e instanceof Error ? e.message : String(e));
							await t.ev(`(() => { if (window.__gs59go) { try { window.__gs59go(); } catch {} } window.__gs59go = null; return true; })()`).catch(() => {});
						}
					}
				} catch (e) {
					fails.push(`(c): ${e instanceof Error ? e.message : String(e)}`);
				}
			}

			await t.reset('Lifecycle/tall.md');
			await t.reset('Lifecycle/lpembtracker.md');
			await t.reset('Lifecycle/pin-virt.md');
			await t.reset('Lifecycle/pin-virt2.md');
			await t.open('Lifecycle/other.md'); // back to Reading for the next scenario
			t.expect(fails.length === 0, `${fails.join(' | ')} -- write -> redraw latencies: ${out.join('; ')}`);
			return `${out.join('; ')}; main thread busy ${BUSY_MS} ms after each of ${WRITES} writes per phase, no CPU throttle`;
		},
	},
	{
		// SC-520: the chrome panel's buttons of a block that is the FIRST thing inside a `> [!note]` callout, by a REAL mouse. The panel
		// hangs over the callout's title row (it sits above the block, and the block starts where the title ends); Obsidian's
		// `.callout-content { overflow-x: auto }` is a scroll container, so it cut the panel off in Live Preview AND Reading view, and a
		// click at a button's centre landed on `div.callout-title` (in Live Preview that put the cursor in the callout and swapped the callout
		// for its source; on a foldable callout it also folded it). With the clip lifted the click reaches the button, but Obsidian's callout
		// widget also listens for `click` and would move the cursor into the callout whatever was pressed; SC-540's interactive-child mark on the
		// DSE root (armClickShield) keeps that handler off every click inside the root, the panel included, so nothing extra is needed for the buttons.
		// Why lifecycle and not e2e: it runs the pinned Obsidian (obsidian-lifecycle.pin.mjs), the Edit pencil needs `experimental` + `authoringControls`
		// (no e2e control id), and the checks (widget height, `</>`, fold chevron) are Live Preview geometry like G-S44's.
		id: 'G-S49',
		async run(t) {
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const LP = LC_MODES[1];
			const RV = LC_MODES[0];
			const cursorLine = () => t.ev(`app.workspace.getMostRecentLeaf().view.editor.getCursor().line`);
			const setCursor = (line) => t.ev(`app.workspace.getMostRecentLeaf().view.editor.setCursor({ line: ${line}, ch: 0 })`);
			const modals = () => t.ev(`Array.from(document.querySelectorAll('.modal-container .dse-modal')).map((m) => (m.querySelector('.dse-form__preview') ? 'form' : m.querySelector('.dse-sedit__apply-input') ? 'stamina' : 'other'))`);
			const closeModals = async (what) => {
				await t.key('Escape', 'Escape', 27);
				await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length === 0`, `${what}: the modal closed on Escape`);
			};
			const center = (sel) => t.ev(`(() => { const el = ${sel}; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
			const mouse = (type, x, y, extra = {}) => t.cdp.call('Input.dispatchMouseEvent', { type, x, y, ...extra });
			const pressAt = async ({ x, y }) => {
				await mouse('mouseMoved', x, y);
				await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 });
				await mouse('mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1 });
			};
			// the mode being exercised ('lp' | 'rv'); the root is the block (never one nested in another block)
			let scopeSel = '.markdown-source-view';
			const rootOf = () => `Array.from(app.workspace.getMostRecentLeaf().view.containerEl.querySelectorAll('${scopeSel} [data-dse-element]')).find((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]'))`;
			const panelOf = () => `(${rootOf()}).querySelector('.dse-chrome')`;
			const buttonsOf = () => `Array.from((${panelOf()}).querySelectorAll('button'))`;
			const calloutOf = () => `(${rootOf()}).closest('.callout')`;
			const titleOf = () => `(${calloutOf()}).querySelector(':scope > .callout-title')`;
			const foldOf = () => `(${titleOf()}).querySelector('.callout-fold')`;
			const hostBtn = () => `(${rootOf()}).closest('.cm-embed-block').querySelector('.edit-block-button')`;
			const hitOk = (btnExpr) => t.ev(`(() => { const b = ${btnExpr}; const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { ok: !!hit && (hit === b || b.contains(hit)), hit: hit ? hit.tagName.toLowerCase() + '.' + String(hit.className).trim().split(/\\s+/).slice(0, 3).join('.') : null }; })()`);
			// The same, over the button's WHOLE face (5 x 3 points): Obsidian's `</>` used to cover Collapse's right 8px in a Live Preview callout.
			const hitAcross = (btnExpr) => t.ev(`(() => { const b = ${btnExpr}; const r = b.getBoundingClientRect(); for (const fx of [0.06, 0.25, 0.5, 0.75, 0.94]) for (const fy of [0.15, 0.5, 0.85]) { const hit = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy); if (!(hit && (hit === b || b.contains(hit)))) return { ok: false, hit: hit ? hit.tagName.toLowerCase() + '.' + String(hit.className).trim().split(/\\s+/).slice(0, 3).join('.') : null, at: Math.round(r.width * fx) + 'px of ' + Math.round(r.width) + 'px across, ' + Math.round(r.height * fy) + 'px down' }; } return { ok: true }; })()`);
			const scrollToRoot = async () => {
				await t.ev(`(() => { const r = ${rootOf()}; r.scrollIntoView({ block: 'start' }); let sc = r.parentElement; while (sc && !(sc.scrollHeight > sc.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement; if (sc) sc.scrollTop = Math.max(0, sc.scrollTop - 240); return true; })()`);
				await t.sleep(300);
			};
			// A person moves the pointer onto the block, then straight up onto the panel button.
			const hoverTo = async (btnExpr) => {
				await scrollToRoot();
				const root = await t.ev(`(() => { const b = (${rootOf()}).getBoundingClientRect(); return { x: b.left + Math.min(b.width / 2, 300), y: b.top + Math.min(b.height / 2, 60) }; })()`);
				await mouse('mouseMoved', root.x - 40, root.y + 4);
				await mouse('mouseMoved', root.x, root.y);
				await t.waitFor(`getComputedStyle(${panelOf()}).pointerEvents === 'auto'`, 'the chrome panel is revealed by the hover');
				const to = await center(btnExpr);
				await mouse('mouseMoved', to.x, root.y);
				for (let i = 1; i <= 8; i++) await mouse('mouseMoved', to.x, root.y + ((to.y - root.y) * i) / 8);
				await t.sleep(150);
				return to;
			};
			const awayFromBlock = async () => {
				await mouse('mouseMoved', 5, 900);
				await t.waitFor(`getComputedStyle(${panelOf()}).pointerEvents === 'none'`, 'the chrome panel hides again with the pointer away');
			};
			// where the callout is: still the rendered callout (Live Preview: the widget, not its source), folded or not
			const calloutState = () => t.ev(`(() => { const r = ${rootOf()}; const c = r && r.closest('.callout'); return { drawn: !!c, folded: !!c && c.classList.contains('is-collapsed'), widget: !!(r && r.closest('.cm-callout')) }; })()`);
			const isCollapsed = (want) => `(() => { const r = ${rootOf()}; return !!r && r.hasAttribute('data-dse-collapsed') === ${want}; })()`;
			const buttonCount = async () => t.ev(`(${buttonsOf()}).length`);
			const labelOf = (i) => t.ev(`(${buttonsOf()})[${i}].getAttribute('aria-label') || (${buttonsOf()})[${i}].getAttribute('data-dse-chrome-item')`);
			const allButtonsHit = async (name) => {
				const n = await buttonCount();
				t.expect(n >= 2, `${name}: the chrome panel has ${n} buttons`);
				for (let i = 0; i < n; i++) {
					const h = await hitOk(`(${buttonsOf()})[${i}]`);
					t.expect(h.ok, `${name}: elementFromPoint at the centre of "${await labelOf(i)}" is ${h.hit}, not the button (a callout title covers the panel; panel revealed: ${await t.ev(`getComputedStyle(${panelOf()}).pointerEvents === 'auto'`)})`);
					const w = await hitAcross(`(${buttonsOf()})[${i}]`);
					t.expect(w.ok, `${name}: "${await labelOf(i)}" is covered ${w.at}: elementFromPoint there is ${w.hit} (Obsidian's \`</>\` button over the panel's right edge)`);
				}
				return n;
			};

			const m = await t.mark();
			await t.ev(`${prefs}.set('authoringControls', true)`);
			await t.ev(`(() => { const st = document.createElement('style'); st.id = 'lc-gs49-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); return true; })()`);
			const facts = [];
			const SB = '[data-dse-element="stamina-bar"]';
			try {
				// ---- 1. Live Preview, stamina bar first in a default callout: pencil, Collapse, Expand by a real click
				let rel = 'Lifecycle/callout-stamina-lp.md';
				scopeSel = '.markdown-source-view';
				await enterMode(t, rel, LP, SB);
				const PARKED = FIXTURES[rel].split('\n').length - 2; // the last text line, below the callout
				const CALLOUT_FIRST = 4; // the `> [!note]` line (0 `# title`, 1 blank, 2 text, 3 blank)
				const PENCIL = `(${rootOf()}).querySelector('.dse-chrome button[aria-label="Edit Stamina bar"]')`;
				const COLLAPSE = `(${rootOf()}).querySelector('.dse-chrome button[data-dse-chrome-item="collapse"]')`;
				const EXPAND = `(${rootOf()}).querySelector('[data-dse-control="chrome.expand"]')`;
				t.expect(await t.ev(`!!(${PENCIL})`), 'no Edit pencil in the chrome panel - authoringControls is not taking effect');
				await setCursor(PARKED);
				await t.sleep(300);
				t.expect((await cursorLine()) === PARKED, 'the cursor did not park on the last line');
				t.expect((await calloutState()).widget, 'the callout is not drawn as a widget (the cursor is inside it)');

				await hoverTo(PENCIL);
				const n1 = await allButtonsHit('Live Preview, stamina bar first in a callout');
				facts.push(`LP callout: ${n1} buttons hit-test to themselves`);
				// the panel is over the title row, and it is the only thing there that is not click-through while hidden
				const pencilAt = await hoverTo(PENCIL);
				await pressAt(pencilAt);
				await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length > 0`, 'a modal opened after a real click on the Edit pencil (the click landed on the callout title)');
				await t.sleep(800);
				t.expect(JSON.stringify(await modals()) === '["form"]', `real click on the Edit pencil: expected only the edit form, got ${JSON.stringify(await modals())}`);
				t.expect((await cursorLine()) === PARKED, `the Edit pencil click moved the editor cursor to line ${await cursorLine()} (Obsidian's callout widget opened the callout as source)`);
				await closeModals('pencil');
				const afterPencil = await calloutState();
				t.expect(afterPencil.widget && !afterPencil.folded, `after the pencil click the callout is not the drawn callout any more: ${JSON.stringify(afterPencil)}`);
				facts.push('Edit pencil: only the edit form, cursor unmoved, callout still drawn');

				const collapseAt = await hoverTo(COLLAPSE);
				await pressAt(collapseAt);
				await t.waitFor(isCollapsed(true), 'the block collapsed after a real click on Collapse');
				await t.sleep(500);
				t.expect((await modals()).length === 0, `Collapse opened a modal: ${JSON.stringify(await modals())}`);
				t.expect((await cursorLine()) === PARKED, `the Collapse click moved the editor cursor to line ${await cursorLine()} (the callout opened as source)`);
				const afterCollapse = await calloutState();
				t.expect(afterCollapse.widget && !afterCollapse.folded, `after the Collapse click the callout is not the drawn, unfolded callout: ${JSON.stringify(afterCollapse)}`);
				facts.push('Collapse: collapsed, cursor unmoved, callout still drawn');
				// the one-liner at the top of the callout: Expand is reachable (and clear of `</>`), and a real click expands it without opening the source
				await scrollToRoot();
				const over = await center(`(${rootOf()})`);
				await mouse('mouseMoved', over.x, over.y);
				await t.waitFor(`!!(${hostBtn()}) && getComputedStyle(${hostBtn()}).display !== 'none'`, "Obsidian's `</>` button on the callout");
				t.expect((await hitOk(EXPAND)).ok, `collapsed: elementFromPoint at the Expand button's centre is ${(await hitOk(EXPAND)).hit}, not the button`);
				await pressAt(await center(EXPAND));
				await t.waitFor(isCollapsed(false), 'the block expanded after a real click on Expand');
				await t.sleep(300);
				t.expect((await cursorLine()) === PARKED, `the Expand click moved the editor cursor to line ${await cursorLine()}`);
				t.expect((await calloutState()).widget, 'the Expand click turned the callout into its source');
				facts.push('Expand: expands, cursor unmoved');
				// Collapse by a real press at its RIGHT EDGE: the 8px there used to be under Obsidian's `</>` (the press opened the callout's source)
				await hoverTo(COLLAPSE);
				const edge = await t.ev(`(() => { const r = (${COLLAPSE}).getBoundingClientRect(); return { x: r.right - 3, y: r.top + r.height / 2 }; })()`);
				await pressAt(edge);
				await t.waitFor(isCollapsed(true), "a real press on Collapse's right edge collapsed the block (Obsidian's `</>` button covers that edge)");
				await t.sleep(300);
				t.expect((await cursorLine()) === PARKED && (await calloutState()).widget, `Collapse's right edge: the cursor moved to line ${await cursorLine()} or the callout opened as source`);
				await scrollToRoot();
				await pressAt(await center(EXPAND));
				await t.waitFor(isCollapsed(false), 'expanded again after the right-edge Collapse');
				facts.push("Collapse's right edge works");

				// ---- 2. Obsidian's own controls on the callout stay reachable by mouse (pointer away: the panel is click-through)
				await awayFromBlock();
				const titleHit = await hitOk(titleOf());
				t.expect(titleHit.ok, `the callout title's centre hit-tests to ${titleHit.hit}, not the title`);
				await scrollToRoot();
				const over2 = await center(`(${rootOf()})`);
				await mouse('mouseMoved', over2.x, over2.y);
				await t.waitFor(`!!(${hostBtn()}) && getComputedStyle(${hostBtn()}).display !== 'none'`, "Obsidian's `</>` button on the callout");
				const hostHit = await hitAcross(hostBtn());
				t.expect(hostHit.ok, `Obsidian's \`</>\` button hit-tests to ${hostHit.hit} ${hostHit.at}, not the button (the chrome panel covers it)`);
				await pressAt(await center(hostBtn()));
				await t.sleep(500);
				const inCallout = await cursorLine();
				t.expect(inCallout >= CALLOUT_FIRST && inCallout < PARKED - 1, `a real click on \`</>\` did not open the callout's source: cursor is on line ${inCallout}`);
				facts.push('`</>` still opens the callout source, the title is reachable');
				t.expect(t.read(rel) === FIXTURES[rel], `${rel} was written: ${JSON.stringify(t.read(rel))}`);

				// ---- 3. a foldable callout: pencil and Collapse do not fold it; the chevron and the title still do
				rel = 'Lifecycle/callout-fold-lp.md';
				await enterMode(t, rel, LP, SB);
				const PARKED2 = FIXTURES[rel].split('\n').length - 2;
				await setCursor(PARKED2);
				await t.sleep(300);
				const penAt = await hoverTo(PENCIL);
				await pressAt(penAt);
				await t.waitFor(`document.querySelectorAll('.modal-container .dse-modal').length > 0`, 'a modal opened after a real click on the Edit pencil of a foldable callout');
				await t.sleep(500);
				t.expect(JSON.stringify(await modals()) === '["form"]', `foldable callout, pencil: expected only the edit form, got ${JSON.stringify(await modals())}`);
				await closeModals('foldable pencil');
				let st = await calloutState();
				t.expect(st.widget && !st.folded && (await cursorLine()) === PARKED2, `foldable callout, pencil click: ${JSON.stringify(st)}, cursor ${await cursorLine()} (the click reached the callout title)`);
				const colAt = await hoverTo(COLLAPSE);
				await pressAt(colAt);
				await t.waitFor(isCollapsed(true), 'the block collapsed after a real click on Collapse in a foldable callout');
				await t.sleep(400);
				st = await calloutState();
				t.expect(st.widget && !st.folded && (await cursorLine()) === PARKED2, `foldable callout, Collapse click folded or opened the callout: ${JSON.stringify(st)}, cursor ${await cursorLine()}`);
				await scrollToRoot();
				await pressAt(await center(EXPAND));
				await t.waitFor(isCollapsed(false), 'the block expanded again');
				// pointer away, then the fold chevron by a real click: the callout folds, and unfolds again
				await awayFromBlock();
				t.expect((await hitOk(foldOf())).ok, `the fold chevron's centre hit-tests to ${(await hitOk(foldOf())).hit}, not the chevron`);
				await pressAt(await center(foldOf()));
				await t.waitFor(`!!(${calloutOf()}) && (${calloutOf()}).classList.contains('is-collapsed')`, 'the callout folded after a real click on its fold chevron');
				await pressAt(await center(foldOf()));
				await t.waitFor(`!!(${calloutOf()}) && !(${calloutOf()}).classList.contains('is-collapsed')`, 'the callout unfolded after a second real click on its fold chevron');
				facts.push('foldable callout: pencil and Collapse leave it unfolded, the chevron still folds it');
				t.expect(t.read(rel) === FIXTURES[rel], `${rel} was written: ${JSON.stringify(t.read(rel))}`);

				// ---- 4. counter, feature, statblock first in a callout: every button reachable, the widget keeps its height, Collapse/Expand by a real click
				const heightFails = t.problems();
				for (const [rel2, sel, name] of [['Lifecycle/callout-counter-lp.md', '[data-dse-element="counter"]', 'counter'], ['Lifecycle/callout-feature-lp.md', '[data-dse-element="feature"]', 'feature'], ['Lifecycle/callout-statblock-lp.md', '[data-dse-element="statblock"]', 'statblock']]) {
					await enterMode(t, rel2, LP, sel);
					const parked = FIXTURES[rel2].split('\n').length - 2;
					await setCursor(parked);
					await t.sleep(300);
					await t.waitFor(`!!(${rootOf()}) && !!(${rootOf()}).closest('.cm-embed-block')?.previousElementSibling && !!(${rootOf()}).closest('.cm-embed-block')?.nextElementSibling`, `${name}: the callout is drawn as a widget between two lines`);
					// lifting the clip must not change the callout's box: CodeMirror's height for the widget equals the on-screen gap (the block's own
					// margins - feature 24px, statblock 8px - stay inside the callout content, SC-502 HIGH-1), and the widget starts where the line above ends
					const geo = await t.ev(`(() => { const w = (${rootOf()}).closest('.cm-embed-block'); const cm = app.workspace.getMostRecentLeaf().view.editor.cm; const prev = w.previousElementSibling.getBoundingClientRect(), next = w.nextElementSibling.getBoundingClientRect(), wr = w.getBoundingClientRect(); return { cmHeight: cm.lineBlockAt(cm.posAtDOM(w)).height, gap: next.top - prev.bottom, widgetTopOffset: wr.top - prev.bottom }; })()`);
					if (Math.abs(geo.cmHeight - geo.gap) >= 1) heightFails.push(`${name}: CodeMirror's height for the callout widget is ${geo.cmHeight}px but it takes ${geo.gap}px on screen (the block's margins escape the callout content)`);
					if (Math.abs(geo.widgetTopOffset) >= 1) heightFails.push(`${name}: the callout widget starts ${geo.widgetTopOffset}px below the line above`);
					const COL = `(${rootOf()}).querySelector('.dse-chrome button[data-dse-chrome-item="collapse"]')`;
					const at = await hoverTo(COL);
					const n = await allButtonsHit(`Live Preview, ${name} first in a callout`);
					await pressAt(at);
					await t.waitFor(isCollapsed(true), `${name}: a real click on Collapse collapsed the block`);
					await t.sleep(300);
					t.expect((await cursorLine()) === parked, `${name}: the Collapse click moved the editor cursor to line ${await cursorLine()}`);
					t.expect((await calloutState()).widget, `${name}: the Collapse click turned the callout into its source`);
					await pressAt(await center(`(${rootOf()}).querySelector('[data-dse-control="chrome.expand"]')`));
					await t.waitFor(isCollapsed(false), `${name}: expanded again`);
					t.expect(t.read(rel2) === FIXTURES[rel2], `${rel2} was written: ${JSON.stringify(t.read(rel2))}`);
					facts.push(`${name}: ${n} buttons reachable, height map = screen, Collapse/Expand work`);
				}
				t.expect(heightFails.length === 0, heightFails.join(' | '));

				// ---- 5. control: text above the block in the callout (the panel sits over that text, never was clipped)
				rel = 'Lifecycle/callout-second-lp.md';
				await enterMode(t, rel, LP, SB);
				const PARKED3 = FIXTURES[rel].split('\n').length - 2;
				await setCursor(PARKED3);
				await t.sleep(300);
				const colAt3 = await hoverTo(COLLAPSE);
				await allButtonsHit('Live Preview, stamina bar second in a callout');
				await pressAt(colAt3);
				await t.waitFor(isCollapsed(true), 'second in the callout: a real click on Collapse collapsed the block');
				await t.sleep(300);
				t.expect((await cursorLine()) === PARKED3 && (await calloutState()).widget, `second in the callout: Collapse moved the cursor to line ${await cursorLine()} or opened the callout as source`);
				await pressAt(await center(EXPAND));
				await t.waitFor(isCollapsed(false), 'second in the callout: expanded again');
				facts.push('block second in the callout (control): unchanged');

				// ---- 5b. a callout that also holds wide content (a 14-column table): it still scrolls sideways, and the last column is reachable
				// (the callout is the scroller when the block is first, Obsidian's content box when it is second: either way, by a real wheel)
				const wideCheck = async (name) => {
					const info = await t.ev(`(() => { const c = ${calloutOf()}; const tbl = c.querySelector('table'); if (!tbl) return { err: 'no table' }; const cands = [c.querySelector(':scope > .callout-content'), c]; const sc = cands.find((e) => e && e.scrollWidth > e.clientWidth + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowX)); const tr = tbl.getBoundingClientRect(), cr = c.getBoundingClientRect(); return { tableOverhang: Math.round(tr.right - cr.right), scroller: sc ? sc.className.split(' ')[0] : null, y: tr.top + tr.height / 2, x: cr.left + cr.width / 2 }; })()`);
					t.expect(!info.err, `${name}: ${info.err}`);
					t.expect(info.tableOverhang > 200, `${name}: the fixture table is not wider than the callout (overhang ${info.tableOverhang}px)`);
					t.expect(info.scroller, `${name}: the table sticks out ${info.tableOverhang}px past the callout but nothing scrolls sideways (the chrome block cut the callout's own scrolling)`);
					for (let i = 0; i < 8; i++) {
						await mouse('mouseWheel', info.x, info.y, { deltaX: 500, deltaY: 0 });
						await t.sleep(120);
					}
					const last = await t.ev(`(() => { const c = ${calloutOf()}; const th = c.querySelector('table th:last-child'); const r = th.getBoundingClientRect(), cr = c.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { inside: r.right <= cr.right + 1 && r.left >= cr.left, hit: !!hit && (hit === th || th.contains(hit)), scrollLeft: [c.querySelector(':scope > .callout-content'), c].map((e) => Math.round(e.scrollLeft)) }; })()`);
					t.expect(last.inside && last.hit, `${name}: after a real sideways wheel the last table column is not reachable inside the callout (scrollLeft ${JSON.stringify(last.scrollLeft)}, inside ${last.inside}, hit ${last.hit})`);
					return info.scroller;
				};
				for (const [relW, nameW] of [['Lifecycle/callout-wide-lp.md', 'block first'], ['Lifecycle/callout-wide-second-lp.md', 'block second']]) {
					scopeSel = '.markdown-source-view';
					await enterMode(t, relW, LP, SB);
					await setCursor(FIXTURES[relW].split('\n').length - 2);
					await t.sleep(400);
					const scr = await wideCheck(`Live Preview, wide table, ${nameW}`);
					facts.push(`wide table (${nameW}, Live Preview): scrolls on .${scr}`);
				}

				// ---- 6. Reading view: the same callouts, the same real clicks
				for (const [rel3, name] of [['Lifecycle/callout-stamina-lp.md', 'callout'], ['Lifecycle/callout-fold-lp.md', 'foldable callout']]) {
					scopeSel = '.markdown-reading-view';
					await enterMode(t, rel3, RV, SB);
					// the button expressions name the root of the mode they are built in: rebuilt here for Reading view
					const COLLAPSE_RV = `(${rootOf()}).querySelector('.dse-chrome button[data-dse-chrome-item="collapse"]')`;
					const EXPAND_RV = `(${rootOf()}).querySelector('[data-dse-control="chrome.expand"]')`;
					const at = await hoverTo(COLLAPSE_RV);
					await allButtonsHit(`Reading view, stamina bar first in a ${name}`);
					await pressAt(at);
					await t.waitFor(isCollapsed(true), `Reading view, ${name}: a real click on Collapse collapsed the block`);
					await t.sleep(300);
					st = await calloutState();
					t.expect(st.drawn && !st.folded, `Reading view, ${name}: the Collapse click folded the callout: ${JSON.stringify(st)}`);
					await pressAt(await center(EXPAND_RV));
					await t.waitFor(isCollapsed(false), `Reading view, ${name}: expanded again`);
					t.expect(t.read(rel3) === FIXTURES[rel3], `${rel3} was written: ${JSON.stringify(t.read(rel3))}`);
				}
				scopeSel = '.markdown-reading-view';
				await enterMode(t, 'Lifecycle/callout-wide-lp.md', RV, SB);
				await wideCheck('Reading view, wide table, block first');
				facts.push('Reading view: both callouts reachable, Collapse/Expand work, callout not folded, wide table scrolls');
			} finally {
				await t.ev(`document.getElementById('lc-gs49-notice')?.remove()`);
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.open('Lifecycle/other.md');
			}
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return `real mouse, block first in a callout: ${facts.join('; ')}; no page errors`;
		},
	},
	{
		// G-S73 (SC-480): a card write whose pin cannot be placed (its block was deleted from outside) is never written into an identical twin. See the header.
		// It sits before G-S56, which runs last and replaces every other leaf.
		id: 'G-S73',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			await t.ev(`(() => { if (!document.getElementById('lc-gs73-notice')) { const st = document.createElement('style'); st.id = 'lc-gs73-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`(${gs64Page.toString()})()`);
			const A = 'window.__gs64.A';
			const stOf = (mode) => (mode === 'rv' ? { mode: 'preview' } : { mode: 'source', source: false });
			const problems = t.problems();
			const outcomes = [];
			const dropped = (rel) => `Draw Steel Elements: a change to a block in ${rel.split('/').pop().replace(/\.md$/, '')} was not saved \u2014 the block changed on disk first.`;
			async function trial([id, build, mode, variant, xIdx, outcome]) {
				const rel = `Lifecycle/gs73-${id}-${mode}.md`;
				const label = `${id} (${mode === 'rv' ? 'Reading view' : 'Live Preview'}, ${variant})`;
				const mk = await t.mark();
				try {
					await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); window.__gs64.A = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); window.__gs64.B = null; return true; })()`);
					await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); })()`);
					await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: ${J(rel)}, ...${J(stOf(mode))} }, active: true }); })()`);
					await t.waitFor(`(${A}).view?.file?.path === ${J(rel)}`, `${label}: opened`);
					if (mode === 'lp') await t.ev(`(${A}).view.editor.setCursor({ line: 0, ch: 0 })`);
					// Live Preview draws only the blocks near the viewport: bring every block into view once (SC-543).
					if (mode === 'lp') {
						for (let b = 0; b < 2; b++) {
							await t.ev(`(() => { const L = ${A}; const cm = L.view.editor.cm; const fl = window.__gs64.fences(cm); const pos = cm.state.doc.line(fl[${b}] + 1).from; L.view.editor.scrollIntoView({ from: L.view.editor.offsetToPos(pos), to: L.view.editor.offsetToPos(pos) }, true); return true; })()`);
							await t.waitFor(`window.__gs64.cardsRaw(${A}).some((c) => c.block === ${b})`, `${label}: block ${b} is drawn`);
						}
					}
					await t.waitFor(`window.__gs64.cards(${A}).length === 2`, `${label}: both cards are drawn`);
					await t.sleep(500);
					const before = t.read(rel);
					t.expect(before === GS73_BUILD[build](5, false), `${label}: the note is not the fixture: ${J(before)}`);
					const ok = await t.ev(`(() => { const b = window.__gs64.root(${A}, ${xIdx})?.querySelector('button[aria-label^="Increase"]'); if (!b) return false; b.click(); return true; })()`);
					t.expect(ok, `${label}: no Increase button on block ${xIdx}`);
					// the outside edit, at once: the + is still inside its 400 ms debounce
					const after = GS73_BUILD[build](5, true);
					await t.edit(rel, J(after));
					if (variant === 'stay') await t.sleep(2500);
					else {
						await t.sleep(30);
						await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); })()`);
						await t.sleep(1500);
					}
					const got = t.read(rel);
					const ns = (await t.noticesSince(mk)).filter((x) => /changed on disk first|can't tell where/.test(x));
					if (outcome === 'refused') {
						t.expect(got === after, `${label}: the note is not what the outside edit left (a + was written into a block that was never clicked): ${J(got)}`);
						t.expect(ns.length === 1 && ns[0] === dropped(rel), `${label}: expected the one Notice ${J(dropped(rel))}, got ${J(ns)}`);
						outcomes.push(`${id}/${mode}/${variant}: nothing written, one Notice`);
					} else {
						// the plugin writes the block's YAML in its own key order, so compare the counters' values and every byte outside the blocks
						const want = GS73_BUILD[build](6, true);
						const vals = (text) => (text.match(/current_value: (\d+)/g) ?? []).map((x) => Number(x.split(': ')[1]));
						const outside = (text) => text.replace(/^```ds-counter\n[\s\S]*?\n```$/gm, '```');
						t.expect(J(vals(got)) === J(vals(want)) && outside(got) === outside(want), `${label}: the + did not land in the clicked block (want ${J(vals(want))}): ${J(got)}`);
						t.expect(ns.length === 0, `${label}: unexpected Notice ${J(ns)}`);
						outcomes.push(`${id}/${mode}: landed in the clicked block, no Notice`);
					}
				} catch (e) {
					problems.push(e.message.startsWith(label) ? e.message : `${label}: ${e.message}`);
				}
			}
			for (const tr of GS73_TRIALS) await trial(tr);
			t.expect(problems.length === 0, problems.join(' || '));
			const errs = await t.errorsSince(m);
			t.expect(errs.length === 0, `page errors: ${errs.join(' | ')}`);
			return `${outcomes.length} trials: ${outcomes.slice(0, 3).join('; ')}; ...; no page error`;
		},
	},
	{
		// G-S77 (SC-584 r5): a callout holding two counters, embedded as a block or by its heading (Reading view and Live Preview): + on the lower counter, then at once its pencil: Save lands in the
		// LOWER counter, the upper one is untouched, no Notice. See the header. It sits before G-S56, which runs last and replaces every other leaf. (Not a control for "an outside edit is refused":
		// the redraw such an edit causes closes the form, so that is covered by the jest host suite, reading-mode-host-pin.test.ts.)
		id: 'G-S77',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const problems = t.problems();
			const outcomes = [];
			const files = ['cal', 'calh', 'hq', 'hqh', 'li', 'lih'].flatMap((k) => [`Lifecycle/gs77-${k}-src.md`, `Lifecycle/gs77-${k}-host.md`]);
			await t.ev(`(() => { if (!document.getElementById('lc-gs77-notice')) { const st = document.createElement('style'); st.id = 'lc-gs77-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			try {
				// 'lower': Save must write the LOWER counter (the + was written, so both read the same). 'safe': a list item - what Save does there is whatever it did before (the write
				// is refused in a list shape), the claim is only that the UPPER counter is never written.
				for (const [label, kind, mode, want] of [
					['(a) callout, block embed (![[note#^id]]), Reading view', 'cal', 'rv', 'lower'],
					['(b) callout, block embed, Live Preview', 'cal', 'lp', 'lower'],
					['(c) callout, heading embed (![[note#Tracker]]), Reading view', 'calh', 'rv', 'lower'],
					['(d) callout, heading embed, Live Preview', 'calh', 'lp', 'lower'],
					['(e) header-less quote whose first line is the upper fence, block embed, Reading view', 'hq', 'rv', 'lower'],
					['(f) header-less quote, block embed, Live Preview', 'hq', 'lp', 'lower'],
					['(g) header-less quote, heading embed, Reading view', 'hqh', 'rv', 'lower'],
					['(h) header-less quote, heading embed, Live Preview', 'hqh', 'lp', 'lower'],
					['(i) list item holding two counters, block embed, Reading view', 'li', 'rv', 'safe'],
					['(j) list item, heading embed, Reading view', 'lih', 'rv', 'safe'],
				]) {
					try {
						await gs77Trial(t, { SRC: `Lifecycle/gs77-${kind}-src.md`, HOST: `Lifecycle/gs77-${kind}-host.md`, mode, plus: true }, (r) => {
							const upperUntouched = r.names[0] === 'Twin';
							const ok = want === 'lower' ? J(r.afterOpen) === J([6, 6]) && J(r.values) === J([6, 6]) && J(r.names) === J(['Twin', 'Edited']) && r.notices.length === 0 : upperUntouched;
							if (!ok) problems.push(`${label}: before ${J(r.before)}, with the form open ${J(r.afterOpen)}, after Save values ${J(r.values)} names ${J(r.names)} (${want === 'lower' ? 'the LOWER counter must be the edited one' : 'the UPPER counter must stay Twin'}), notices ${J(r.notices)}`);
							else outcomes.push(`${label}: + on the lower counter and the pencil: Save ${upperUntouched && J(r.names) === J(['Twin', 'Edited']) ? 'wrote the lower counter' : 'wrote nothing'} (names ${J(r.names)}, values ${J(r.values)}), the upper untouched, notices ${J(r.notices.length)}`);
						});
					} catch (e) {
						problems.push(`${label}: ${e.message}`);
					}
				}
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs77-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of files) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S83 (SC-595): a hover preview, the REAL mouse. A block edit form opened from it (+, then the pencil) survives a press and release inside it, typed text and a real click on Save land
		// in the note (no Notice, the preview still shown), a real click outside closes the preview, Escape on a new form closes the form and leaves the preview; the stamina modal and the
		// tracker's Conditions modal opened from a preview stay open under a real click on their title and close on Escape. Obsidian's page-preview popover hides itself on any click that
		// reaches its window and is not inside it; a DseModal opened from a preview now stops its own clicks at its document (and puts its keymap scope back on top). It sits before G-S56,
		// which runs last. The form, the stamina modal and the Conditions modal are each tried in Reading view and Live Preview; the stamina modal is also opened by a press on the bar's number text (Obsidian then waits 150 ms before it pushes its keymap scope) and closed by Escape 450 ms later.
		// GitHub #332 / #334: the first opening of each form, and a cell on a plain pane in Reading view and in Live Preview (form pane rv / lp), hold the + write until the pointer rests on the pencil: the redraw it causes must leave the pencil under the pointer with no mouse event, and the press must open the form.
		id: 'G-S83',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const problems = t.problems();
			const outcomes = [];
			const files = ['Lifecycle/gs83-src.md', 'Lifecycle/gs83-host.md', 'Lifecycle/gs83-stam.md', 'Lifecycle/gs83-stam-host.md', 'Lifecycle/gs83-trk-host.md', 'Lifecycle/tracker.md'];
			await t.ev(`(() => { if (!document.getElementById('lc-gs83-notice')) { const st = document.createElement('style'); st.id = 'lc-gs83-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			try {
				for (const mode of ['rv', 'lp']) {
					const label = `form ${mode}`;
					const bad = t.cellProblems();
					const r = await gs83FormTrial(t, mode, (r) => {
						if (r.error) bad.push(`error: ${r.error}`);
						else {
							if (!(r.opened.popover && r.opened.modal)) bad.push(`not open together after the pencil ${J(r.opened)}`);
							if (!(r.afterRawClick.popover && r.afterRawClick.modal)) bad.push(`a real click in the raw box closed ${J(r.afterRawClick)} (preview and form must both stay)`);
							else if (!r.typedKept) bad.push('the typed text did not survive the clicks');
							if (r.afterSave) {
								if (!r.saved) bad.push('a real click on Save did not put the edit in the note');
								if (r.notices.length) bad.push(`Notice(s) after Save ${J(r.notices)}`);
								if (!(r.afterSave.popover && !r.afterSave.modal)) bad.push(`after Save the form must be closed and the preview shown ${J(r.afterSave)}`);
								if (!(r.afterEscape.popover && !r.afterEscape.modal)) bad.push(`Escape must close the form and leave the preview ${J(r.afterEscape)}`);
								if (!(r.afterCancel.popover && !r.afterCancel.modal)) bad.push(`Cancel must close the form and leave the preview ${J(r.afterCancel)}`);
								if (r.afterOutside.popover) bad.push('a real click outside did not close the preview');
							}
						}
					});
					if (bad.length) problems.push(`${label}: ${bad.join('; ')}`);
					else outcomes.push(`${label} (${r.hover}): ${r.redraw}, press+release in the raw box left preview and form open, typed text kept, Save landed (no Notice, preview shown), Escape closed a new form and Cancel another (preview shown both times), a click outside closed the preview`);
				}
				for (const mode of ['rv', 'lp']) {
					await gs83PaneTrial(t, mode, (pane) => {
						if (pane.error) problems.push(`form pane ${mode}: error: ${pane.error}`);
						else if (!pane.opened.modal || pane.afterEscape.modal) problems.push(`form pane ${mode}: the press must open the form and Escape close it ${J(pane)}`);
						else outcomes.push(`form pane ${mode}: ${pane.redraw}, the press opened the form, Escape closed it`);
					});
				}
				for (const [mode, kind] of [['rv', 'stamina'], ['lp', 'stamina'], ['rv', 'stamtext'], ['rv', 'conditions'], ['lp', 'conditions']]) {
					const label = `${kind} modal ${mode}`;
					const bad = t.cellProblems();
					const r = await gs83ModalTrial(t, mode, kind, (r) => {
						if (r.error) bad.push(`error: ${r.error}`);
						else {
							if (!(r.opened.popover && r.opened.modal)) bad.push(`not open together ${J(r.opened)}`);
							if (kind !== 'stamtext' && !(r.afterTitleClick.popover && r.afterTitleClick.modal)) bad.push(`a real click on the title closed ${J(r.afterTitleClick)}`);
							else if (kind === 'conditions' && !(r.afterAdd.popover && r.afterAdd.modal)) bad.push(`a real click on "Add condition" closed ${J(r.afterAdd)}`);
							else if (kind === 'stamina' && !(r.afterConfirm.popover && r.afterConfirm.modals === 1 && /Gain/.test(r.healStaged))) bad.push(`free-heal Confirm must close only the confirmation and keep the Stamina modal with its staged heal ${J(r.afterConfirm)} footer ${J(r.healStaged)}`);
							if (r.afterEscape && !(r.afterEscape.popover && !r.afterEscape.modal)) bad.push(`Escape must close the modal and leave the preview ${J(r.afterEscape)}`);
						}
					});
					if (bad.length) problems.push(`${label}: ${bad.join('; ')}`);
					else if (kind === 'stamtext') outcomes.push(`${label} (${r.hover}): opened by a real press on the bar's number text (${r.hit}), Escape 450 ms later closed the modal (preview shown)`);
					else outcomes.push(`${label} (${r.hover}): a real click on the title ${kind === 'conditions' ? 'and on "Add condition"' : 'and free-heal Confirm'} left preview and modal open, Escape closed the modal (preview shown)`);
				}
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs83-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of files) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S87 (SC-597): a hover preview, a modal opened from it by the KEYBOARD. Enter / Space on the stamina bar and Enter on a montage board cell used to call the opener directly: no click went through the preview, Obsidian's
		// hover timer hid the preview about 300 ms later and the modal closed with it. The key now clicks the element the mouse clicks, so the keyboard path does what the mouse path does: at 1.5 s the preview and the modal are
		// both open, a real click on the title keeps both, Apply writes the note with no Notice, Escape (also 450 ms after a reopen by the same key) closes only the modal, the preview stays with the pointer away and a real click
		// outside closes it. Trials: stamina Enter in Reading view and Live Preview, stamina Space (Reading view), montage Enter (Reading view). It sits before G-S56, which runs last.
		id: 'G-S87',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const problems = t.problems();
			const outcomes = [];
			const files = ['Lifecycle/gs83-stam.md', 'Lifecycle/gs83-stam-host.md', 'Lifecycle/gs87-mont.md', 'Lifecycle/gs87-mont-host.md'];
			await t.ev(`(() => { if (!document.getElementById('lc-gs83-notice')) { const st = document.createElement('style'); st.id = 'lc-gs83-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			try {
				for (const [mode, opener] of [['rv', 'stam-enter'], ['lp', 'stam-enter'], ['rv', 'stam-space'], ['rv', 'mont-enter']]) {
					const label = `${opener} ${mode}`;
					const isMont = opener.startsWith('mont');
					const bad = t.cellProblems();
					const r = await gs87Trial(t, mode, opener, (r) => {
						if (r.error) bad.push(`error: ${r.error}`);
						else if (!(r.at1500.popover && r.at1500.modal)) bad.push(`1.5 s after the key the preview and the ${isMont ? 'sheet' : 'modal'} must both be open ${J(r.at1500)}`);
						else if (!(r.afterTitleClick.popover && r.afterTitleClick.modal)) bad.push(`a real click on the title closed ${J(r.afterTitleClick)}`);
						else {
							if (!isMont) {
								if (!r.saved) bad.push('Healing 3 + a real click on Apply did not put current_stamina: 18 in the note');
								if (r.notices.length) bad.push(`Notice(s) after Apply ${J(r.notices)}`);
								if (!(r.afterApply.popover && !r.afterApply.modal)) bad.push(`after Apply the modal must be closed and the preview shown ${J(r.afterApply)}`);
								if (!(r.reopened.popover && r.reopened.modal)) bad.push(`the same key must reopen the modal and keep it open 450 ms later ${J(r.reopened)}`);
							}
							if (!(r.afterEscape.popover && !r.afterEscape.modal)) bad.push(`Escape must close the ${isMont ? 'sheet' : 'modal'} and leave the preview ${J(r.afterEscape)}`);
							if (!r.afterRest.popover) bad.push('with the pointer away for 1.2 s the preview closed');
							if (r.afterOutside.popover) bad.push('a real click outside did not close the preview');
						}
					});
					if (bad.length) problems.push(`${label}: ${bad.join('; ')}`);
					else outcomes.push(`${label} (${r.hover}): the key opened the ${isMont ? 'sheet' : 'modal'} and 1.5 s later preview and ${isMont ? 'sheet' : 'modal'} were both open, a real click on the title kept both, ${isMont ? 'Escape closed the sheet' : 'Healing 3 + Apply wrote current_stamina: 18 (no Notice), a reopen by the same key and Escape 450 ms later closed only the modal'} (preview shown), the preview stayed with the pointer away, a click outside closed it`);
				}
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs83-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of files) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S91 (SC-598): a hover preview, the stamina modal opened from it by a REAL press on the bar's "15", then a second real press inside the modal within the 150 ms Obsidian's click-to-edit helper waits before it focuses the preview. Obsidian's window-capture click listener hid
		// the preview 5 ms after that second press (a press on the title, on the Apply input, the second press of a double-click) and the modal closed with it. The opening click is now default-prevented and the preview gets one synthetic click from the anchor, so it is focused after 10 ms.
		// Per trial: the preview is still shown 700 ms after the second press and is never a source editor; title: the modal is open too, Escape closes only the modal; apply: Healing 3 + Apply writes current_stamina: 18 with no Notice (modal closed, preview shown); dblq: the
		// backdrop press closes the modal and leaves the preview (the window closes on a double-click, as in a pane). Then the pointer away for 1.2 s keeps the preview and a real click outside closes it. Six trials: Reading view and Live Preview title, Reading view and Live Preview
		// double-click, Reading view apply, and Reading view reopen (open, Escape, open again from the focused preview, title press within 150 ms: no source editor, focus not in the preview, Escape closes only the modal). Never put a bracketed ticket id in a title here. It sits before G-S56, which runs last.
		// SC-616: the title / apply / reopen presses are released after an in-page 11 ms timer (the helper's 10 ms timer has run by then; a zero-length press raced it, SC-598's documented residual), and the validity gate is `gapEnd < 140`, from the END of the opening click's
		// dispatch (on the base the helper's 150 ms timer is armed then). A trial whose ONLY problem is that gate (a host too slow to prove anything) is re-run from fresh state, at most twice, and the outcome line names the retries; a product failure (preview or modal gone, editor, focus) is never re-run.
		id: 'G-S91',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const problems = t.problems();
			const outcomes = [];
			const files = ['Lifecycle/gs83-stam.md', 'Lifecycle/gs83-stam-host.md'];
			await t.ev(`(() => { if (!document.getElementById('lc-gs83-notice')) { const st = document.createElement('style'); st.id = 'lc-gs83-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			try {
				for (const [mode, target] of [['rv', 'title'], ['lp', 'title'], ['rv', 'dblq'], ['lp', 'dblq'], ['rv', 'apply'], ['rv', 'reopen']]) {
					const label = `${target} ${mode}`;
					const gaps = []; // gapEnd of each attempt the host was too slow to prove anything with
					for (;;) {
						let rerun = false;
						await gs91Trial(t, mode, target, (r) => {
							const bad = []; // plain on purpose (#324): read back, and the trial may be re-run; the scenario's list takes the picture
							if (r.error) bad.push(`error: ${r.error}`);
							else {
								if (r.gap === null || (target !== 'dblq' && (r.gapEnd === null || r.gapEnd >= 140))) bad.push(`the second click came ${r.gapEnd} ms after the opening click's dispatch ended (${r.gap} ms after it started): it must come inside the helper's 150 ms or the trial proves nothing (a loaded host?)`); // the queued double-click is red on the base at any gap: its second mousedown clears the helper's timer
								if (!r.at700.popover) bad.push(`700 ms after the second press the preview was gone (second click ${r.gap} ms after the opening click${target !== 'dblq' ? `, ${r.gapEnd} ms after its dispatch ended` : ''}) ${J(r.at700)}`);
								else {
									if (r.at700.editor) bad.push(`the preview turned into a source editor ${J(r.at700)}`);
									if (target !== 'dblq' && !r.at700.modal) bad.push(`700 ms after the second press the modal was gone ${J(r.at700)}`);
									if ((target === 'title' || target === 'reopen') && !(r.afterEscape.popover && !r.afterEscape.modal)) bad.push(`Escape must close only the modal ${J(r.afterEscape)}`);
									if (target === 'reopen') {
										if (!(r.firstOpen.popover && r.firstOpen.modal)) bad.push(`the first open must leave the preview and the modal open ${J(r.firstOpen)}`);
										if (!(r.afterFirstClose.popover && !r.afterFirstClose.modal)) bad.push(`Escape after the first open must close only the modal ${J(r.afterFirstClose)}`);
										if (!r.afterFirstClose.editing) bad.push(`the preview must be focused (.is-editing) before the second open, or this trial does not test a re-open ${J(r.afterFirstClose)}`);
										if (r.at700.focusInPreview) bad.push(`the keyboard focus moved into the preview behind the open modal ${J(r.at700)}`);
									}
									if (target === 'dblq' && r.at700.modal) bad.push(`the backdrop press of the double-click should have closed the modal ${J(r.at700)}`);
									if (target === 'apply') {
										if (!r.saved) bad.push('Healing 3 + a real click on Apply did not put current_stamina: 18 in the note');
										if (r.notices.length) bad.push(`Notice(s) after Apply ${J(r.notices)}`);
										if (!(r.afterApply.popover && !r.afterApply.modal)) bad.push(`after Apply the modal must be closed and the preview shown ${J(r.afterApply)}`);
									}
									if (!r.afterRest?.popover) bad.push('with the pointer away for 1.2 s the preview closed');
									if (r.afterOutside?.popover) bad.push('a real click outside did not close the preview');
								}
							}
							// a trial whose ONLY problem is the inconclusive-gap gate (the host was too slow to prove anything) is re-run, from fresh state (gs91Trial rewrites both fixtures, reopens the host and redoes the hover), up to twice;
							// a product failure (preview or modal gone, editor, focus) is never re-run: the gate message is pushed first, so one message means it was the only one
							if (!r.error && target !== 'dblq' && r.gap !== null && r.gapEnd !== null && r.gapEnd >= 140 && bad.length === 1 && gaps.length < 2) {
								gaps.push(r.gapEnd);
								rerun = true;
								return;
							}
							const retried = gaps.length ? ` (re-run ${gaps.length}x, the host was too slow to prove anything: ${gaps.join(', ')} ms from the end of the opening dispatch)` : '';
							if (bad.length) problems.push(`${label}${retried}: ${bad.join('; ')}`);
							else
								outcomes.push(
									`${label}${retried} (${r.hover}; press on ${r.hit}, second press ${r.gap} ms later${target !== 'dblq' ? ` (${r.gapEnd} ms after the opening click's dispatch ended)` : ''}${r.p2Hit ? ` on ${r.p2Hit}` : ''}): the preview stayed, no source editor` +
										(target === 'title' ? ', the modal stayed, Escape closed only the modal' : target === 'reopen' ? ', opened a second time from the focused preview (open, Escape, open again) the modal stayed, the focus stayed out of the preview, Escape closed only the modal' : target === 'apply' ? ', Healing 3 + Apply wrote current_stamina: 18 (no Notice)' : ', the backdrop press closed the modal and left the preview') +
										', the preview stayed with the pointer away, a click outside closed it',
								);
						});
						if (!rerun) break;
					}
				}
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs83-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of files) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S92 (SC-594): a card's + in a hover preview of a heading / block link, an identical counter elsewhere in the note: the + is saved into the HOVERED counter (a real Ctrl-hover and a real click), the identical counter is
		// untouched, no Notice. (a) `[[long#Tracker]]`, Reading view; (b) the same, Live Preview; (c) a short note; (d) `[[note#^id]]` with an identical block carrying another id; (e) a second real + 450 ms after the first (the
		// ticket's shape: the preview's part is still the old one); (f) a callout under the heading, an identical callout elsewhere. With teeth: (g) a block hover and (h) a heading hover whose counter is edited from outside and
		// + is clicked by a script in the SAME page task (inside the 17-44 ms before the preview redraws): nothing is written, one dropped-write Notice, never the identical counter; (i) a whole-note hover, an identical block added
		// above from outside, + by script: the hovered block is written, not the added one; (j) a heading hover, the identical `## Other` section moved ABOVE `## Tracker` from outside and + by script in the same task (the metadata cache still
		// has the old lines): nothing is written, one Notice, never the counter that now sits under the old line (the 0bf5989d bundle wrote it, no Notice); (k) hover `[[#Tracker]]`, then `[[#Other]]` with the first preview open: a real + in the
		// second preview lands in ITS counter. Each trial has its own note (a card Notice is rate limited per note). It sits before G-S56, which runs last.
		id: 'G-S92',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const problems = t.problems();
			const outcomes = [];
			const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'].flatMap((k) => [`Lifecycle/gs92-${k}-src.md`, `Lifecycle/gs92-${k}-host.md`]);
			const dropped = (id) => `Draw Steel Elements: a change to a block in gs92-${id}-src was not saved \u2014 the block changed on disk first.`;
			await t.ev(`(() => { if (!document.getElementById('lc-gs92-notice')) { const st = document.createElement('style'); st.id = 'lc-gs92-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			try {
				for (const [label, spec, want] of [
					['(a) [[long#Tracker]], Reading view', { id: 'a', mode: 'rv' }, { after: [6, 5] }],
					['(b) [[long#Tracker]], Live Preview', { id: 'b', mode: 'lp' }, { after: [6, 5] }],
					['(c) a short note, Reading view', { id: 'c', mode: 'rv' }, { after: [6, 5] }],
					['(d) [[note#^id]], an identical block with another id, Reading view', { id: 'd', mode: 'rv' }, { after: [6, 5] }],
					['(e) a second real + 450 ms after the first, Reading view', { id: 'e', mode: 'rv', second: 450 }, { after: [7, 5] }],
					['(f) a callout under the heading, an identical callout elsewhere, Reading view', { id: 'f', mode: 'rv' }, { after: [5, 6] }],
					['(g) block hover, the counter edited from outside, scripted + in the same task', { id: 'g', mode: 'rv', how: 'edit-script' }, { refused: true }],
					['(h) heading hover, the counter edited from outside, scripted + in the same task', { id: 'h', mode: 'rv', how: 'edit-script' }, { refused: true }],
					['(i) whole-note hover, an identical block added above, scripted + in the same task', { id: 'i', mode: 'rv', how: 'edit-script', add: true }, { after: [5, 6] }],
					['(j) heading hover, the identical section moved above it from outside (the metadata cache lags), scripted + in the same task', { id: 'j', mode: 'rv', how: 'edit-script', swap: true }, { refused: true }],
					['(k) hover [[#Tracker]], then [[#Other]] while the first preview is open, real + in the second preview, Reading view', { id: 'k', mode: 'rv', how: 'x-then-y' }, { after: [5, 6] }],
				]) {
					const bad = t.cellProblems();
					const r = await gs92Trial(t, spec, (r) => {
						if (r.error) bad.push(`error: ${r.error}`);
						else if (r.how === 'edit-script' && r.clicked !== true) bad.push(`the scripted click found no + button (the preview was redrawn first): ${J(r.clicked)}`);
						else if (want.refused) {
							const wantNote = r.edited;
							if (r.note !== wantNote) bad.push(`the note is not what the outside edit left (a + was written into a counter, values ${J(r.after)})`);
							if (!(r.notices.length === 1 && r.notices[0] === dropped(spec.id))) bad.push(`expected the one Notice ${J(dropped(spec.id))}, got ${J(r.notices)}`);
						} else {
							if (J(r.after) !== J(want.after)) bad.push(`values ${J(r.after)}, want ${J(want.after)} (before ${J(r.before)})`);
							if (r.notices.length) bad.push(`unexpected Notice ${J(r.notices)}`);
						}
					});
					if (bad.length) problems.push(`${label} (${r.hover}): ${bad.join('; ')}`);
					else outcomes.push(`${label} (${r.hover}): ${want.refused ? 'nothing written, one Notice' : `values ${J(r.after)}, no Notice`}`);
				}
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs92-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of files) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S96 (SC-596): the Edit FORM of a counter in an embed / hover preview of part of a note, pressed between an outside write and the redraw, the source note also open in a second pane (the form stays open past its card): Save must not write the
		// identical counter (the twin). Each pane cell: nothing is written (the note is what the outside edit left), exactly one "changed on disk first" Notice, the form still open, the outside edit kept (9). The pre-fix bundle wrote the twin
		// with no Notice in these cells. The control without the second pane: the form closes with its card (nothing to Save). It sits before G-S56, which runs last.
		id: 'G-S96',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const problems = t.problems();
			const outcomes = [];
			const cells = [
				{ id: 'be-rv', label: 'block embed, Reading view, no second pane (control)', kind: 'embed', mode: 'rv', pane: false, last: true },
				{ id: 'be-rv-pane', label: 'block embed, Reading view', kind: 'embed', mode: 'rv', pane: true, last: true },
				{ id: 'be-lp-pane', label: 'block embed, Live Preview', kind: 'embed', mode: 'lp', pane: true, last: true },
				{ id: 'he-rv-pane', label: 'heading embed of two `## Tracker` sections, Reading view', kind: 'embed', mode: 'rv', pane: true, last: false },
				{ id: 'bh-rv-pane', label: 'block hover, Reading view', kind: 'hover', mode: 'rv', pane: true, last: true },
				{ id: 'bh-lp-pane', label: 'block hover, Live Preview', kind: 'hover', mode: 'lp', pane: true, last: true },
				{ id: 'hh-rv-pane', label: 'heading hover, Reading view', kind: 'hover', mode: 'rv', pane: true, last: true },
				{ id: 'hh-lp-pane', label: 'heading hover, Live Preview', kind: 'hover', mode: 'lp', pane: true, last: true },
			];
			const files = cells.flatMap((c) => [`Lifecycle/gs96-${c.id}-src.md`, `Lifecycle/gs96-${c.id}-host.md`]);
			const dropped = (id) => `Draw Steel Elements: a change to a block in gs96-${id}-src was not saved — the block changed on disk first.`;
			await t.ev(`(() => { if (!document.getElementById('lc-gs96-notice')) { const st = document.createElement('style'); st.id = 'lc-gs96-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			try {
				for (const c of cells) {
					const bad = t.cellProblems();
					const r = await gs96Cell(t, c, (r) => {
						if (r.error) bad.push(`error: ${r.error}`);
						else if (!r.open || r.open.clicked !== true) bad.push(`the pencil was not found after the outside edit (the card was redrawn first): ${J(r.open)}`);
						else if (!r.open.opened) bad.push('the form did not open');
						else if (r.wrote === 'TWIN') bad.push(`Save wrote the TWIN (values ${J(r.values)}, Notices ${J(r.notices)})`);
						else if (c.pane) {
							if (!r.open.staleAtOpen) bad.push('the part was not the stale one at open (the shape is not reached)');
							if (!r.formOpenBeforeSave) bad.push('the form closed before Save (the second pane did not keep it open)');
							if (r.note !== r.edited) bad.push(`the note is not what the outside edit left (values ${J(r.values)})`);
							if (!(r.notices.length === 1 && r.notices[0] === dropped(c.id))) bad.push(`expected the one Notice ${J(dropped(c.id))}, got ${J(r.notices)}`);
							if (!r.formOpenAfterSave) bad.push('the form closed after the refused Save (it must stay open)');
							if (!r.values.includes(9)) bad.push(`the outside edit is gone (values ${J(r.values)})`);
						} else {
							if (r.note !== r.edited) bad.push(`the note is not what the outside edit left (values ${J(r.values)})`);
							if (r.formOpenBeforeSave) bad.push('the control form stayed open (the card unloading should have closed it)');
						}
					});
					if (r.modalsLeft) bad.push(`${r.modalsLeft} modal(s) left open`);
					if (bad.length) problems.push(`${c.label}: ${bad.join('; ')}`);
					else outcomes.push(`${c.label}: ${c.pane ? 'form kept open, Save wrote nothing, one Notice, outside edit kept' : 'form closed with its card, nothing written'}`);
				}
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs96-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of files) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S97 (SC-601): the compendium search (`CompendiumSearchModal`, an Obsidian SuggestModal, not a DseModal) opened by its editor command while a hover preview is a source editor
		// (a real Ctrl-hover, a real press on the preview's prose). Obsidian's popover hid the preview on the first press in the search (input, box, backdrop; app.js 1.15.1, its window
		// BUBBLE click listener) and the pick that followed went into the closed preview's detached editor, nothing written, no Notice. Now the search guards its clicks at its document
		// (the SC-595 guard) and a pick into an editor that is gone shows a Notice and writes nothing. Nine trials, real CDP input, assertions on outcomes: (1) command, press in the input,
		// press a suggestion; (2) command, press the box, ArrowDown + Enter; (3) command, press the backdrop (the search closes, the preview stays); (4) the command palette (real Ctrl+P, typed
		// name, Enter), press in the input, press a suggestion; (5) the snapshot command, press in the input, press a suggestion (a ds- block lands); (6) command, press a suggestion at once (control,
		// green on the base too); (7) the note in a pane, press in the input, press a suggestion (control, green on the base too); (8) the preview hidden by script behind the open search, then a pick:
		// one Notice, nothing written; (9) the snapshot command, press in the input, the preview hidden from inside `compendiumIndex.getEntity` (a page-side wrapper: after the choose-time check, before the
		// write), then a press on a suggestion: exactly one Notice, nothing written (red on the bundle without the late re-check). In every hover trial the preview must still be shown and `.is-editing`, and the reference lands in the hovered note on disk, never the host. Sits after G-S92
		// (after G-S96) and before G-S56, which runs last. The r1 probe (114 trials, about 19 min) is preserved in the SC-601 sdd folder.
		id: 'G-S97',
		async run(t) {
			const J = JSON.stringify;
			const trials = [
				{ name: 'cmd input click', press: 'input', pick: 'click' },
				{ name: 'cmd box keys', press: 'box', pick: 'keys' },
				{ name: 'cmd backdrop', press: 'bg' },
				{ name: 'palette input click', open: 'palette', press: 'input', pick: 'click' },
				{ name: 'block input click', open: 'block', press: 'input', pick: 'click' },
				{ name: 'cmd suggestion', press: 'suggestion' },
				{ name: 'pane input click', where: 'pane', press: 'input', pick: 'click' },
				{ name: 'cmd preview hidden then keys', hide: true, pick: 'keys' },
				{ name: 'block preview hidden while the snapshot resolves', open: 'block', press: 'input', pick: 'click', hideDuring: true },
			];
			const failures = t.problems();
			const outcomes = [];
			await t.ev(`(() => { if (!document.getElementById('lc-gs97-notice')) { const st = document.createElement('style'); st.id = 'lc-gs97-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			try {
				for (const spec of trials) {
					const r = await gs97Trial(t, spec);
					console.log(`G-S97-REC ${J(r)}`);
					outcomes.push(`${spec.name}: ${r.bad.length ? 'FAIL' : 'ok'}`);
					for (const b of r.bad) failures.push(`${spec.name}: ${b}`);
				}
			} finally {
				await t.ev(`document.getElementById('lc-gs97-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				await t.open('Lifecycle/other.md');
			}
			t.expect(failures.length === 0, `${failures.length} broken expectations: ${failures.join(' | ')}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S99 (SC-607): a preview of PART of a note (a hover or an embed) that stays open while the note is changed from outside in a way that leaves the part's text unchanged, so Obsidian does not redraw it and the link now names another,
		// identical counter. A + (or an Edit form's Save) used to be written into that other counter with no Notice (10 of the 11 writing cells at the c6077860 bundle). Now: nothing is written (the note is what the outside edit left), exactly one
		// "changed on disk first" Notice, the outside edit kept. (a) heading hover, the first of two adjacent identical `## Tracker` sections deleted (Reading view and Live Preview); (b) heading hover, `## Tracker` / `## Other` swapped; (c) heading
		// embed, as (a); (d) block hover, the `^pa` / `^pb` markers swapped; (e2) a block hover's FORM opened first (the note also open in a second pane keeps it open), the upper of two adjacent identical blocks deleted, Save; (e3) a heading hover's form
		// opened AFTER the swap (the cache has caught up, the preview is still the old part), Save. The control has no outside edit: a real + is saved into the hovered counter, no Notice. It sits before G-S56, which runs last.
		id: 'G-S99',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const problems = t.problems();
			const outcomes = [];
			const cells = [
				{ id: 'a-rv', label: '(a) heading hover, the first of two adjacent identical sections deleted, Reading view', kind: 'hover', mode: 'rv', how: 'card', edit: 'delFirstTracker' },
				{ id: 'a-lp', label: '(a) heading hover, the first section deleted, Live Preview', kind: 'hover', mode: 'lp', how: 'card', edit: 'delFirstTracker' },
				{ id: 'b-rv', label: '(b) heading hover, the two heading names swapped, Reading view', kind: 'hover', mode: 'rv', how: 'card', edit: 'swapNames' },
				{ id: 'c-rv', label: '(c) heading embed, the first of two adjacent identical sections deleted, Reading view', kind: 'embed', mode: 'rv', how: 'card', edit: 'delFirstTracker' },
				{ id: 'd-rv', label: '(d) block hover, the `^pa` / `^pb` markers swapped, Reading view', kind: 'hover', mode: 'rv', how: 'card', edit: 'swapMarkers' },
				{ id: 'e2-rv', label: '(e2) block hover, form open (second pane), the upper of two adjacent identical blocks deleted, Save, Reading view', kind: 'hover', mode: 'rv', how: 'form-before', pane: true, edit: 'delUpperBlock' },
				{ id: 'e3-rv', label: '(e3) heading hover, names swapped, the form opened after the cache caught up, Save, Reading view', kind: 'hover', mode: 'rv', how: 'form-after', edit: 'swapNames' },
				{ id: 'ctl-rv', label: 'control: heading hover, no outside edit, real + (saved)', kind: 'hover', mode: 'rv', how: 'control' },
			];
			const files = cells.flatMap((c) => [`Lifecycle/gs99-${c.id}-src.md`, `Lifecycle/gs99-${c.id}-host.md`]);
			const dropped = (id) => `Draw Steel Elements: a change to a block in gs99-${id}-src was not saved — the block changed on disk first.`;
			await t.ev(`(() => { if (!document.getElementById('lc-gs99-notice')) { const st = document.createElement('style'); st.id = 'lc-gs99-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			try {
				for (const c of cells) {
					const bad = t.cellProblems();
					const r = await gs99Cell(t, c, (r) => {
						if (r.error) bad.push(`error: ${r.error}`);
						else if (c.how === 'control') {
							if (J(r.values) !== J([6, 5])) bad.push(`values ${J(r.values)}, want [6,5] (before ${J(r.before)})`);
							if (r.notices.length) bad.push(`unexpected Notice ${J(r.notices)}`);
						} else {
							if (r.how === 'card' && !(r.run && r.run.clicked === true)) bad.push(`the scripted click did not reach the OLD card's + (${J(r.run)}): the shape was not reached`);
							if (r.how === 'form-after' && !(r.run && r.run.clicked === true)) bad.push(`the pencil of the OLD card was not pressed (${J(r.run)}): the shape was not reached`);
							if (r.how.startsWith('form')) {
								if (!r.formOpenBeforeSave) bad.push('the form was not open before Save (the shape was not reached)');
								if (!r.formOpenAfterSave) bad.push('the form closed after the refused Save (it must stay open)');
							}
							if (r.note !== r.edited) bad.push(`the note is not what the outside edit left: a counter was written (values ${J(r.values)}, names ${J(r.names)}, before ${J(r.before)})`);
							if (!(r.notices.length === 1 && r.notices[0] === dropped(c.id))) bad.push(`expected the one Notice ${J(dropped(c.id))}, got ${J(r.notices)}`);
						}
					});
					if (r.modalsLeft) bad.push(`${r.modalsLeft} modal(s) left open`);
					if (bad.length) problems.push(`${c.label}${r.hover ? ` (${r.hover})` : ''}: ${bad.join('; ')}`);
					else outcomes.push(`${c.label}: ${c.how === 'control' ? `values ${J(r.values)}, no Notice` : 'nothing written, one Notice, the outside edit kept'}`);
				}
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs99-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of files) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S108 (SC-612): a whole-note pin of one of two identical blank-line twins, the other (or the pinned one) deleted from outside while the form is open / inside the click's round. See the header.
		// It sits before G-S56, which runs last and replaces every other leaf. One note per cell (a card Notice is rate limited per note).
		id: 'G-S108',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const { FORM, SAVE } = formKit(t);
			const problems = t.problems();
			const outcomes = [];
			const C5 = COUNTER(5, 'Twin');
			const EDIT = {
				// the upper twin deleted
				del0: (s) => s.replace(`${C5}\n\n`, ''),
				// the lower twin deleted and TOP edited in the same write
				del1top: (s) => {
					const i = s.lastIndexOf(`${C5}\n\n`);
					return (s.slice(0, i) + s.slice(i + C5.length + 2)).replace('TOP\n', 'TOP edited\n');
				},
				// an identical counter added right below the first
				add: (s) => s.replace(`${C5}\n\n`, `${C5}\n\n${C5}\n\n`),
			};
			// [id, mode, how, target block, outside edit]
			const cells = [
				['a-rv', 'rv', 'form', 0, 'del0', '(a) form on the upper twin, the upper deleted, Reading view'],
				['b-lp', 'lp', 'form', 0, 'del0', '(b) form on the upper twin, the upper deleted, Live Preview'],
				['c-rv', 'rv', 'card', 0, 'del0', '(c) + on the upper twin, the upper deleted inside the round, Reading view'],
				['d-lp', 'lp', 'card', 0, 'del0', '(d) + on the upper twin, the upper deleted inside the round, Live Preview'],
				['e-rv', 'rv', 'form', 1, 'del1top', '(e) form on the lower twin, the lower deleted and TOP edited, Reading view'],
				['f-lp', 'lp', 'card', 1, 'del1top', '(f) + on the lower twin, the lower deleted and TOP edited, Live Preview'],
				['g-rv', 'rv', 'form-cost', 0, 'add', '(g) form on the upper twin, an identical counter added right below it: refused, then reopened and saved, Reading view'],
				['h-rv', 'rv', 'form', 0, null, 'control (h): form with no outside edit, Reading view'],
				['i-lp', 'lp', 'card', 0, null, 'control (i): + with no outside edit, Live Preview'],
				['j-rv', 'rv', 'card-twice', 0, null, 'control (j): + twice on one card, Reading view'],
				['k-lp', 'lp', 'sibling', 0, null, "control (k): a sibling twin's + then this card's + inside the sibling's round, Live Preview"],
				['l-rv', 'rv', 'form', 1, 'del1top', '(l) form on the lower twin, the lower deleted and TOP edited, a counter of another value below the twins, Reading view'],
				['m-lp', 'lp', 'form', 1, 'del1top', '(m) the same, Live Preview'],
				['n-rv', 'rv', 'card', 1, 'del1top', '(n) + on the lower twin, the lower deleted and TOP edited, a counter of another value below the twins, Reading view'],
				['o-lp', 'lp', 'card', 1, 'del1top', '(o) the same, Live Preview'],
			];
			const files = cells.map(([id]) => `Lifecycle/gs108-${id}.md`);
			const A = 'window.__gs64.A';
			const stOf = (mode) => (mode === 'rv' ? { mode: 'preview' } : { mode: 'source', source: false });
			const incr = (block) => `(window.__gs64.root(${A}, ${block})?.querySelector('button[aria-label^="Increase"]'))`;
			const pencilOf = (block) => `(window.__gs64.root(${A}, ${block})?.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
			const formOpen = () => t.ev(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`);
			const press = async (expr, label) => t.expect(await t.ev(`(() => { const b = ${expr}; if (!b) return false; b.click(); return true; })()`), label);
			const names = (text) => (text.match(/^name: (\w+)$/gm) ?? []).map((x) => x.slice(6));
			/** The pencil of `block` focused and Enter pressed (the form opens), the raw box's name renamed to Edited. */
			const openAndRename = async (rel, block) => {
				await t.waitFor(`!!${pencilOf(block)}`, `${rel}: the pencil of block ${block} is drawn`);
				await t.ev(`${pencilOf(block)}.focus({ focusVisible: true })`);
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
				await t.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
				await t.waitFor(`!!document.querySelector('.modal-container .dse-modal .dse-form__preview')`, `${rel}: the edit form opened`);
				t.expect(await t.ev(`(() => { const ta = ${FORM}.querySelector('textarea.dse-form__raw'); if (!ta) return false; ta.value = ta.value.replace('name: Twin', 'name: Edited'); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`), `${rel}: no raw box`);
				await t.waitFor(`!!(${SAVE}) && !(${SAVE}).disabled`, `${rel}: Save is enabled`);
			};
			const saveAndWait = async (rel, want) => {
				const mp = await t.mark();
				await t.ev(`(${SAVE}).click()`);
				const t0 = Date.now();
				while (Date.now() - t0 < 3000 && t.read(rel) === want && !(await t.noticesSince(mp)).length) await t.sleep(50);
				await t.sleep(400);
			};
			const cancelForm = async () => {
				for (let i = 0; i < 5 && (await t.ev(`!!document.querySelector('.modal-container')`)); i++) {
					await t.ev(`(() => { const b = Array.from(document.querySelectorAll('.modal-container .dse-modal button')).find((x) => x.getAttribute('aria-label') === 'Cancel'); if (b) b.click(); return true; })()`);
					await t.sleep(200);
					if (await t.ev(`!!document.querySelector('.modal-container')`)) await t.key('Escape', 'Escape', 27).catch(() => {});
					await t.sleep(200);
				}
			};
			await t.ev(`(() => { if (!document.getElementById('lc-gs108-notice')) { const st = document.createElement('style'); st.id = 'lc-gs108-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			await t.ev(`(${gs64Page.toString()})()`);
			try {
				for (const [id, mode, how, target, editName, label] of cells) {
					const rel = `Lifecycle/gs108-${id}.md`;
					const dropped = NOTICE_TEXT(`gs108-${id}`);
					const mk = await t.mark();
					const bad = t.cellProblems();
					let note = '';
					try {
						await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); window.__gs64.A = app.workspace.getLeavesOfType('markdown')[0] ?? app.workspace.getMostRecentLeaf(); window.__gs64.B = null; return true; })()`);
						await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); })()`);
						await t.ev(`(async () => { await (${A}).setViewState({ type: 'markdown', state: { file: ${J(rel)}, ...${J(stOf(mode))} }, active: true }); })()`);
						await t.waitFor(`(${A}).view?.file?.path === ${J(rel)}`, `${label}: opened`);
						const cardCount = (FIXTURES[rel].match(/^```ds-counter$/gm) ?? []).length;
						if (mode === 'lp') {
							await t.ev(`(${A}).view.editor.setCursor({ line: 0, ch: 0 })`);
							// Live Preview draws only the blocks near the viewport: bring each block into view once (SC-543).
							for (let b = 0; b < cardCount; b++) {
								await t.ev(`(() => { const L = ${A}; const cm = L.view.editor.cm; const fl = window.__gs64.fences(cm); const pos = cm.state.doc.line(fl[${b}] + 1).from; L.view.editor.scrollIntoView({ from: L.view.editor.offsetToPos(pos), to: L.view.editor.offsetToPos(pos) }, true); return true; })()`);
								await t.waitFor(`window.__gs64.cardsRaw(${A}).some((c) => c.block === ${b})`, `${label}: block ${b} is drawn`);
							}
							await t.ev(`(${A}).view.editor.setCursor({ line: 0, ch: 0 })`);
						}
						await t.waitFor(`window.__gs64.cards(${A}).length === ${cardCount}`, `${label}: all ${cardCount} cards are drawn`);
						await t.sleep(500);
						const before = t.read(rel);
						t.expect(before === FIXTURES[rel], `${label}: the note is not the fixture: ${J(before)}`);
						const edited = editName ? EDIT[editName](before) : null;
						t.expect(edited === null || edited !== before, `${label}: the outside edit changed nothing`);
						if (how === 'form' || how === 'form-cost') {
							await openAndRename(rel, target);
							if (edited !== null) {
								await t.edit(rel, J(edited));
								await t.sleep(1500); // the redraw of the outside edit
							}
							const openAtSave = await formOpen();
							if (!openAtSave) bad.push('the form was not open at Save (the shape was not reached)');
							else await saveAndWait(rel, edited ?? before);
							const openAfter = await formOpen();
							if (edited === null) {
								if (!(names(t.read(rel)).join() === 'Edited,Twin') || (await t.noticesSince(mk)).filter((x) => /Draw Steel Elements/.test(x)).length) bad.push(`control: the Save did not land in the upper counter without a Notice (names ${J(names(t.read(rel)))})`);
								if (openAfter) bad.push('control: the form is still open after a successful Save');
							} else {
								if (t.read(rel) !== edited) bad.push(`the note is not what the outside edit left: a counter was written (names ${J(names(t.read(rel)))}, note ${J(t.read(rel))})`);
								const ns = (await t.noticesSince(mk)).filter((x) => /changed on disk first|can't tell where/.test(x));
								if (!(ns.length === 1 && ns[0] === dropped)) bad.push(`expected the one Notice ${J(dropped)}, got ${J(ns)}`);
								if (!openAfter) bad.push('the form closed after the refused Save (it must stay open)');
							}
							if (how === 'form-cost' && bad.length === 0) {
								// the form closed and opened again, on the note as it is now: it saves into the block it was opened on
								await cancelForm();
								await t.waitFor(`window.__gs64.cards(${A}).length === 3`, `${label}: three cards are drawn`);
								await t.sleep(500);
								const mp = await t.mark();
								await openAndRename(rel, target);
								await saveAndWait(rel, edited);
								const after = t.read(rel);
								if (names(after).join() !== 'Edited,Twin,Twin') bad.push(`the reopened form did not save into the upper counter (names ${J(names(after))})`);
								if ((await t.noticesSince(mp)).filter((x) => /Draw Steel Elements/.test(x)).length) bad.push('the reopened form showed a Notice');
								if (await formOpen()) bad.push('the reopened form is still open after Save');
							}
						} else if (how === 'card') {
							await press(incr(target), `${label}: no Increase button on block ${target}`);
							if (edited !== null) await t.edit(rel, J(edited)); // at once: the + is still inside its 400 ms debounce
							await t.sleep(2500);
							if (edited !== null) {
								if (t.read(rel) !== edited) bad.push(`the note is not what the outside edit left: a counter was written (values ${J(t.counterValues(rel))}, note ${J(t.read(rel))})`);
								const ns = (await t.noticesSince(mk)).filter((x) => /changed on disk first|can't tell where/.test(x));
								if (!(ns.length === 1 && ns[0] === dropped)) bad.push(`expected the one Notice ${J(dropped)}, got ${J(ns)}`);
							} else if (J(t.counterValues(rel)) !== J([6, 5]) || (await t.noticesSince(mk)).filter((x) => /Draw Steel Elements/.test(x)).length) {
								bad.push(`control: values ${J(t.counterValues(rel))}, want [6,5], no Notice`);
							}
						} else if (how === 'card-twice') {
							// the user's own rounds, no outside edit: + on the target, the write, and a second + right after it (the section may still be the old note)
							await press(incr(target), `${label}: no Increase button`);
							const t0 = Date.now();
							while (Date.now() - t0 < 2000 && t.read(rel) === before) await t.sleep(5);
							await press(incr(target), `${label}: no Increase button for the second +`);
							await t.sleep(2500);
							if (J(t.counterValues(rel)) !== J([7, 5]) || (await t.noticesSince(mk)).filter((x) => /Draw Steel Elements/.test(x)).length) bad.push(`control: values ${J(t.counterValues(rel))}, want [7,5], no Notice`);
						} else if (how === 'sibling') {
							// + on the OTHER twin, then + on the target inside the other's 400 ms round (the flush writes the sibling first)
							await press(incr(1 - target), `${label}: no Increase button on the other block`);
							await t.sleep(100);
							await press(incr(target), `${label}: no Increase button on the target`);
							await t.sleep(2500);
							if (J(t.counterValues(rel)) !== J([6, 6]) || (await t.noticesSince(mk)).filter((x) => /Draw Steel Elements/.test(x)).length) bad.push(`control: values ${J(t.counterValues(rel))}, want [6,6], no Notice`);
						}
						note = t.read(rel);
					} catch (e) {
						bad.push(`error: ${e.message}`);
					} finally {
						await cancelForm();
					}
					if (await t.ev(`!!document.querySelector('.modal-container')`)) bad.push('a modal is left open');
					if (bad.length) problems.push(`${label}: ${bad.join('; ')} (note ${J(note)})`);
					else outcomes.push(`${label}: ${editName === null ? 'saved, no Notice' : how === 'form-cost' ? 'refused with one Notice, then the reopened form saved' : 'nothing written, one Notice, the outside edit kept'}`);
				}
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs108-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of files) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S112 (SC-619, SC-719): a hover preview of a HEADING of a note saved with CRLF. See the header. (a)-(d), (g) are saved into the hovered counter; (e), (f) are refused with one Notice, nothing written;
		// (h) the mixed-ending note (heading line CRLF over an LF-only blank line) is saved too, on every Obsidian.
		// It sits before G-S56, which runs last and replaces every other leaf. One note per phase (a card Notice is rate limited per note).
		id: 'G-S112',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const K = gs83Kit(t);
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			// outside edits that keep the note's CRLF (a regex on `\r?\n`, as Sync or another editor would leave it)
			const EDIT = {
				swapNames: String.raw`c.replace(/## Tracker(\r?\n)/, '## @@$1').replace(/## Other(\r?\n)/, '## Tracker$1').replace(/## @@(\r?\n)/, '## Other$1')`,
				delFirstTracker: String.raw`c.replace(/## Tracker\r?\n\r?\n\x60\x60\x60ds-counter[\s\S]*?\x60\x60\x60\r?\n\r?\n/, '')`,
			};
			// [id, mode, how, outside edit, want, label]
			const cells = [
				['a-rv', 'rv', 'plus', null, { values: [6, 5] }, '(a) Reading view, + in the hover of #Tracker'],
				['b-lp', 'lp', 'plus', null, { values: [6, 5] }, '(b) Live Preview, + in the hover of #Tracker'],
				['c-rv', 'rv', 'plus', null, { values: [5, 6] }, '(c) Reading view, + in the hover of #Other'],
				['d-rv', 'rv', 'form', null, { names: ['Edited', 'Twin'], values: [5, 5] }, '(d) Reading view, the Edit form in the hover of #Tracker, Save'],
				['e-rv', 'rv', 'plus', 'swapNames', { refused: true }, '(e) Reading view, the two heading names swapped from outside, +'],
				['f-rv', 'rv', 'plus', 'delFirstTracker', { refused: true }, '(f) Reading view, the upper of two adjacent identical sections deleted from outside, +'],
				['g-rv', 'rv', 'plus', null, { values: [6, 5] }, '(g) Reading view, the fence right under the heading (no blank line), + in the hover of #Tracker'],
				['h-rv', 'rv', 'plus', null, { values: [6, 5], mixed: true }, '(h) Reading view, a CRLF heading line over an LF-only blank line (mixed endings), + in the hover of #Tracker'],
			];
			// the hover part's first three characters, exactly, per Obsidian version: [below 1.16.0, from 1.16.0] (measured on 1.15.1 and 1.16.1; the 1.16.0 boundary is assumed)
			const HEADS = { def: ['\n\r\n', '\r\n`'], 'g-rv': ['\n``', '```'], 'h-rv': ['\n\n`', '\n``'] };
			const files = cells.flatMap(([id]) => [`Lifecycle/gs112-${id}-src.md`, `Lifecycle/gs112-${id}-host.md`]);
			const problems = t.problems();
			const outcomes = [];
			const allCrlf = (text) => text.includes('\r\n') && !/[^\r]\n/.test(text);
			const outside = (text) => text.replace(/```ds-counter[\s\S]*?```/g, '```');
			const namesOf = (text) => (text.match(/^name: (\w+)\r?$/gm) ?? []).map((x) => x.slice(6).trim());
			await t.ev(`(() => { if (!document.getElementById('lc-gs112-notice')) { const st = document.createElement('style'); st.id = 'lc-gs112-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			try {
				for (const [id, mode, how, editName, want, label] of cells) {
					const SRC = `Lifecycle/gs112-${id}-src.md`;
					const HOST = `Lifecycle/gs112-${id}-host.md`;
					const bad = t.cellProblems();
					let note = '';
					let edited = null;
					const ES = `app.plugins.plugins['draw-steel-elements'].viewRegistry.liveEntries().filter((e) => e.host.sourcePath === ${J(SRC)} && e.root.isConnected && e.root.closest('.hover-popover'))`;
					const BTN = `(${ES})[0].root.querySelector('button[aria-label^="Increase"]')`;
					const PENCIL = `((${ES})[0].root.querySelector('.dse-chrome button[data-dse-chrome-item="edit"], button[aria-label^="Edit "]'))`;
					try {
						await t.reset(SRC);
						await t.reset(HOST);
						const before = t.read(SRC);
						t.expect(before === FIXTURES[SRC] && (want.mixed ? before.includes('## Tracker\r\n\n') && !allCrlf(before) : allCrlf(before)), `${label}: the note is not the ${want.mixed ? 'mixed-ending' : 'all-CRLF'} fixture: ${J(before)}`);
						const mk = await t.mark();
						const link = await K.openHost(HOST, mode);
						await K.hover(link, SRC);
						await t.sleep(700);
						await K.moveTo(`(${ES})[0].root`);
						await t.sleep(300);
						// the shape under test, exact for the running Obsidian (SC-719): below 1.16.0 the part starts one character after the heading line's content, here the stray LF of the heading's CRLF; from 1.16.0 it starts after the
						// heading's whole line break, so no stray LF. A head that is neither (or the wrong one for this version) fails: the slice the phase was written for was not reached.
						const head = await t.ev(`(() => { const e = (${ES})[0]; let sec = null; try { sec = e.host.ctx.getSectionInfo(e.host.containerEl); } catch (x) {} return sec ? sec.text.slice(0, 3) : null; })()`);
						const [headOld, headNew] = HEADS[id] ?? HEADS.def;
						if (semverCmp(t.obsidianVersion, '1.16.0') < 0) {
							if (head !== headOld) bad.push(`Obsidian ${t.obsidianVersion} (below 1.16.0): the hover's part must start with exactly ${J(headOld)} (the stray LF), got ${J(head)}: the slice this phase expects was not reached`);
						} else if (head !== headNew || (!want.mixed && head.startsWith('\n'))) {
							bad.push(`Obsidian ${t.obsidianVersion} (1.16.0 or later): the hover's part must start with exactly ${J(headNew)}${want.mixed ? '' : ' and not with an LF'}, got ${J(head)}: the slice this phase expects was not reached`);
						}
						if (editName) {
							edited = null;
							await t.edit(SRC, EDIT[editName]);
							await t.sleep(1200);
							edited = t.read(SRC);
							t.expect(edited !== before && allCrlf(edited), `${label}: the outside edit changed nothing or lost the CRLF`);
						}
						if (how === 'plus') {
							await K.click(BTN);
							await t.sleep(1500);
						} else {
							await t.waitFor(`!!${PENCIL}`, `${label}: the pencil is drawn`, 8000);
							await K.clickRevealed(PENCIL, `G-S112 ${label}`);
							await t.waitFor(`!!${K.FORM}`, `${label}: the edit form opened`, 10000);
							await t.sleep(300);
							t.expect(await t.ev(`(() => { const ta = ${K.RAW}; if (!ta) return false; ta.value = ta.value.replace('name: Twin', 'name: Edited'); ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`), `${label}: no raw box in the form`);
							await t.waitFor(`!!(${K.SAVE}) && !(${K.SAVE}).disabled`, `${label}: Save is enabled`, 5000);
							await K.click(K.SAVE);
							const t0 = Date.now();
							while (Date.now() - t0 < 3000 && !t.read(SRC).includes('name: Edited') && !(await t.noticesSince(mk)).length) await t.sleep(50);
							await t.sleep(500);
						}
						note = t.read(SRC);
						const ns = (await t.noticesSince(mk)).filter((x) => /Draw Steel Elements/.test(x));
						if (want.refused) {
							if (note !== edited) bad.push(`the note is not what the outside edit left: a counter was written (values ${J(t.counterValues(SRC))}, names ${J(namesOf(note))})`);
							const dropped = NOTICE_TEXT(`gs112-${id}-src`);
							if (!(ns.length === 1 && ns[0] === dropped)) bad.push(`expected the one Notice ${J(dropped)}, got ${J(ns)}`);
						} else {
							if (want.values && J(t.counterValues(SRC)) !== J(want.values)) bad.push(`values ${J(t.counterValues(SRC))}, want ${J(want.values)}`);
							if (want.names && J(namesOf(note)) !== J(want.names)) bad.push(`names ${J(namesOf(note))}, want ${J(want.names)}`);
							if (!want.names && J(namesOf(note)) !== J(['Twin', 'Twin'])) bad.push(`names ${J(namesOf(note))}: the twin or the hovered counter was renamed`);
							if (ns.length) bad.push(`unexpected Notice ${J(ns)}`);
							if (outside(note) !== outside(before)) bad.push(`the text outside the fences changed: ${J(outside(note))}`);
							// (h): every byte outside the written block (the hovered, FIRST counter: the card re-serialises its own fields), the twin and each line's own ending included, is the fixture's; the block itself stays CRLF
							if (want.mixed) {
								const fence = /```ds-counter[\s\S]*?```/;
								const block = fence.exec(note)?.[0] ?? '';
								if (note.replace(fence, '@@BLOCK@@') !== before.replace(fence, '@@BLOCK@@')) bad.push(`a byte outside the written block changed: ${J(note)}`);
								if (!block.includes('current_value: 6') || /[^\r]\n/.test(block)) bad.push(`the written block is not the hovered counter at 6 with CRLF endings: ${J(block)}`);
							}
						}
						if (!want.mixed && !allCrlf(note)) bad.push(`the note is no longer all-CRLF: ${J(note)}`);
						if (await t.ev(`!!document.querySelector('.modal-container')`) && !want.refused) bad.push('a modal is left open');
					} catch (e) {
						bad.push(`error: ${e.message}`);
					} finally {
						for (let i = 0; i < 5 && (await t.ev(`!!document.querySelector('.modal-container')`)); i++) {
							await t.ev(`(() => { const b = ${K.CANCEL}; if (b) b.click(); return true; })()`);
							await t.sleep(200);
							if (await t.ev(`!!document.querySelector('.modal-container')`)) await t.key('Escape', 'Escape', 27).catch(() => {});
							await t.sleep(200);
						}
						await K.cleanup();
						await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
					}
					if (bad.length) problems.push(`${label}: ${bad.join('; ')} (note ${J(note)})`);
					else outcomes.push(`${label}: ${want.refused ? 'nothing written, one Notice' : want.mixed ? 'saved into the hovered counter, no Notice, every other byte unchanged' : 'saved into the hovered counter, no Notice, all-CRLF'}`);
				}
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs112-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of files) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S115 (SC-621): a counter drawn in a hover preview / an embed of PART of a note (`#Tracker`, `#^p`); one outside write deletes the counter the
		// card was drawn from AND edits a line on one side of the pair (the part's text is unchanged: no redraw), then a scripted + (or the pencil + Save)
		// on the OLD card once the metadata cache has parsed the written text (its 'changed' event; an empty entry mid-index does not count, #237).
		// (a)-(f): nothing written, exactly one "changed on disk first" Notice (df92a3f6 wrote the
		// OTHER counter in every one); (g)-(h) controls saved into the hovered counter; (i) the same deletion with TOP edited instead (refused on both).
		// One note per cell. It sits before G-S56, which runs last.
		id: 'G-S115',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const prefs = `app.plugins.plugins['draw-steel-elements'].frameworkV2.services.prefs`;
			const problems = t.problems();
			const outcomes = [];
			const dropped = (id) => `Draw Steel Elements: a change to a block in gs115-${id}-src was not saved \u2014 the block changed on disk first.`;
			await t.ev(`(() => { if (!document.getElementById('lc-gs115-notice')) { const st = document.createElement('style'); st.id = 'lc-gs115-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			await t.ev(`${prefs}.set('authoringControls', true)`);
			try {
				for (const [id, , , kind, mode, how, edit, want] of GS115_CELLS) {
					const label = `(${id}) ${kind} ${mode} ${how} ${edit}`;
					const bad = t.cellProblems();
					const r = await gs115Cell(t, { id, kind, mode, how, edit }, (r) => {
						if (r.error) bad.push(`error: ${r.error}`);
						else if (!(r.run && r.run.clicked === true)) bad.push(`the OLD card was not clicked (${J(r.run)}): the shape was not reached`);
						else if (want === 'refused') {
							if (how === 'form' && !r.formOpenBeforeSave) bad.push('the form was not open before Save (the shape was not reached)');
							if (r.note !== r.edited) bad.push(`a counter was written (values ${J(r.values)}, names ${J(r.names)})`);
							if (!(r.notices.length === 1 && r.notices[0] === dropped(id))) bad.push(`expected the one Notice ${J(dropped(id))}, got ${J(r.notices)}`);
						} else {
							if (J(r.values) !== J(want.values)) bad.push(`values ${J(r.values)}, want ${J(want.values)}`);
							if (r.notices.length) bad.push(`unexpected Notice ${J(r.notices)}`);
						}
					});
					if (r.modalsLeft) bad.push(`${r.modalsLeft} modal(s) left open`);
					// every failing cell names its click time (the "not clicked" line above already carries the record)
					if (bad.length && r.run && (r.error || r.run.clicked === true)) bad.push(`run ${J(r.run)}`);
					if (bad.length) problems.push(`${label}: ${bad.join('; ')}`);
					else outcomes.push(`${label}: ${want === 'refused' ? 'nothing written, one Notice' : `values ${J(r.values)}, no Notice`}`);
				}
			} finally {
				await t.ev(`${prefs}.set('authoringControls', false)`);
				await t.ev(`document.getElementById('lc-gs115-notice')?.remove()`);
				await t.ev(`(() => { app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const [id] of GS115_CELLS) {
					await t.reset(`Lifecycle/gs115-${id}-src.md`);
					await t.reset(`Lifecycle/gs115-${id}-host.md`);
				}
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S340 (GitHub #340): two counters in one embed / hover preview of a heading (`#Tracker`). A + on one is saved; Obsidian keeps the other's card
		// and only gives it the new part text; + on it, twice, with the real mouse, must be saved too (they were refused until the note was reopened).
		// (a)-(d) embed / hover, Reading view / Live Preview; (e) the order reversed; (f) the sibling edited from outside instead. Note, shown values, no
		// Notice, and the same card element before and after the first write (Obsidian keeps it in all four shapes, measured 1.15.1). One note per cell. Before G-S56, which runs last.
		id: 'G-S340',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const problems = t.problems();
			const outcomes = [];
			await t.ev(`(() => { if (!document.getElementById('lc-gs340-notice')) { const st = document.createElement('style'); st.id = 'lc-gs340-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			try {
				for (const [id, kind, mode, steps, want] of GS340_CELLS) {
					const label = `(${id}) ${kind} ${mode} ${steps.join(',')}`;
					const bad = t.cellProblems();
					const r = await gs340Cell(t, { id, kind, mode, steps }, (r) => {
						if (r.error) bad.push(`error: ${r.error}`);
						else {
							if (steps[0] === 'outside' && r.outside !== true) bad.push('the outside edit was never parsed (the shape was not reached)');
							if (r.kept !== true) bad.push('the other card was redrawn (the shape was not reached)');
							if (J(r.values) !== J(want)) bad.push(`note values ${J(r.values)}, want ${J(want)}`);
							if (J(r.shown) !== J(r.values)) bad.push(`the cards show ${J(r.shown)}, the note ${J(r.values)}`);
							if (r.notices.length) bad.push(`unexpected Notice ${J(r.notices)}`);
						}
					});
					if (bad.length) problems.push(`${label}: ${bad.join('; ')} [card kept: ${r.kept}]`);
					else outcomes.push(`${label}: values ${J(r.values)}, cards show the same, no Notice, card kept: ${r.kept}`);
				}
			} finally {
				await t.ev(`document.getElementById('lc-gs340-notice')?.remove()`);
				for (const [id] of GS340_CELLS) {
					await t.reset(`Lifecycle/gs340-${id}-src.md`);
					await t.reset(`Lifecycle/gs340-${id}-host.md`);
				}
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S342 (GitHub #342, #368): a press (mouse, or Space) whose card is redrawn by a save between its down and up still counts - once, in its own block, and
		// only when released on the same control. See gs342Trial. Before G-S56, which runs last.
		id: 'G-S342',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const problems = t.problems();
			const outcomes = [];
			const PLAIN = 'Lifecycle/gs342-plain.md';
			const TWINS = 'Lifecycle/gs342-callouts.md';
			await t.ev(`(() => { if (!document.getElementById('lc-gs342-notice')) { const st = document.createElement('style'); st.id = 'lc-gs342-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			try {
				for (const mode of ['rv', 'lp']) {
					// [note, its cards, the card pressed, the release, the note's values after: card 0's first + plus the press]
					for (const [rel, cards, press, releaseOn, want] of [
						[PLAIN, 1, 0, 'Increase', [7]],
						[TWINS, 2, 0, 'Increase', [7, 5]],
						[TWINS, 2, 1, 'Increase', [6, 6]],
						[PLAIN, 1, 0, 'Decrease', [6]],
					]) {
						const label = `${mode} ${rel.includes('plain') ? 'plain' : 'twin callouts'}, + on card ${press}${releaseOn === 'Increase' ? '' : `, released on ${releaseOn}`}`;
						let r;
						try {
							r = await gs342Trial(t, { rel, mode, cards, press, releaseOn });
						} catch (e) {
							problems.push(`${label}: ${e instanceof Error ? e.message : String(e)}`);
							continue;
						}
						const bad = t.cellProblems();
						if (!r.removed) bad.push('the pressed node never left the page during the press (the redraw did not fall inside it: nothing was tested)');
						if (J(r.values) !== J(want)) bad.push(`note values ${J(r.values)}, want ${J(want)}`);
						if (J(r.shown) !== J(r.values)) bad.push(`the cards show ${J(r.shown)}, the note ${J(r.values)}`);
						const clicks = releaseOn === 'Increase' ? 1 : 0;
						if (r.clicks.length !== clicks) bad.push(`${r.clicks.length} click(s) reached a card (${r.clicks.join(', ')}), want ${clicks}`);
						if (r.notices.length) bad.push(`unexpected Notice ${J(r.notices)}`);
						if (bad.length) problems.push(`${label}: ${bad.join('; ')}`);
						else outcomes.push(`${label}: redrawn inside the press, values ${J(r.values)}${r.clicks.length ? `, one click (${r.clicks[0]})` : ', no click'}`);
					}
				}
				// #368: the same with Space on the focused button. The saved card gets the focus back with the redraw; its twin does not (nothing has it)
				for (const mode of ['rv', 'lp']) {
					for (const [rel, cards, press, releaseOn, want] of [
						[PLAIN, 1, 0, 'Increase', [7]],
						[TWINS, 2, 1, 'Increase', [6, 6]],
						[PLAIN, 1, 0, 'Decrease', [6]],
					]) {
						const label = `${mode} ${rel.includes('plain') ? 'plain' : 'twin callouts'}, Space on card ${press}'s +${releaseOn === 'Increase' ? '' : `, the focus moved to ${releaseOn} before the key up`}`;
						let r;
						try {
							r = await gs342Trial(t, { rel, mode, cards, press, releaseOn, input: 'space' });
						} catch (e) {
							problems.push(`${label}: ${e instanceof Error ? e.message : String(e)}`);
							continue;
						}
						const bad = t.cellProblems();
						if (!r.removed) bad.push('the pressed node never left the page during the press (the redraw did not fall inside it: nothing was tested)');
						if (J(r.values) !== J(want)) bad.push(`note values ${J(r.values)}, want ${J(want)}`);
						if (J(r.shown) !== J(r.values)) bad.push(`the cards show ${J(r.shown)}, the note ${J(r.values)}`);
						const clicks = releaseOn === 'Increase' ? 1 : 0;
						if (r.clicks.length !== clicks) bad.push(`${r.clicks.length} click(s) reached a card (${r.clicks.join(', ')}), want ${clicks}`);
						if (r.notices.length) bad.push(`unexpected Notice ${J(r.notices)}`);
						if (bad.length) problems.push(`${label}: ${bad.join('; ')}`);
						else outcomes.push(`${label}: redrawn inside the press, values ${J(r.values)}${r.clicks.length ? `, one click (${r.clicks[0]})` : ', no click'}`);
					}
				}
				// two panes on one tracker: the button under the pointer is now another creature's, and must not be clicked
				for (const mode of ['rv', 'lp']) {
					const label = `${mode} two panes, Remove condition on Ogre #1 while the other pane selects Ogre #2`;
					const bad = t.cellProblems();
					const judge = (r) => {
						if (!r.removed) bad.push('the pressed node never left the page during the press (the redraw did not fall inside it: nothing was tested)');
						if (r.before !== 'Ogre #1' || r.after !== 'Ogre #2' || !r.selected || !r.saved) bad.push(`the pane pressed showed ${J(r.before)} then ${J(r.after)}, pane A open on Ogre #2 and no key in the note: ${r.selected}, pane A's save landed: ${r.saved} (the shape was not reached)`);
						if (J(r.grabbed) !== J([true, true])) bad.push(`Grabbed is left on [Ogre #1, Ogre #2] = ${J(r.grabbed)}, want both`);
						if (r.clicks.length) bad.push(`${r.clicks.length} click(s) reached a card (${r.clicks.join(', ')}), want none`);
						if (r.notices.length) bad.push(`unexpected Notice ${J(r.notices)}`);
					};
					let rethrow = () => {};
					try {
						await gs342TwoPanes(t, mode, (r) => (rethrow = judgeNow(judge, r)));
					} catch (e) {
						problems.push(`${label}: ${e instanceof Error ? e.message : String(e)}`);
						continue;
					}
					rethrow();
					if (bad.length) problems.push(`${label}: ${bad.join('; ')}`);
					else outcomes.push(`${label}: redrawn inside the press, both still Grabbed, no click`);
				}
			} finally {
				await t.ev(`document.getElementById('lc-gs342-notice')?.remove()`);
				await t.reset(PLAIN);
				await t.reset(TWINS);
				await t.reset('Lifecycle/gs342-init.md');
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S367 (GitHub #367): the clicks on a counter are kept when another counter's save, held, makes Obsidian draw the cards again before they are saved. See
		// gs367Cell. Before G-S56, which runs last.
		id: 'G-S367',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const problems = t.problems();
			const outcomes = [];
			const cells = [...GS367_CELLS, ...Object.keys(GS367_SLOW).map((id) => [id, GS367_SLOW[id].mode])];
			await t.ev(`(() => { if (!document.getElementById('lc-gs367-notice')) { const st = document.createElement('style'); st.id = 'lc-gs367-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			try {
				for (const [id, mode] of cells) {
					const { start, b } = GS367_LAYOUTS[id in GS367_SLOW ? 'two' : id];
					// card 0 gets one +; card `b` three before the redraw and two after it (all six on the card that is alone)
					const want = GS367_SLOW[id]?.want ?? start.map((v, i) => v + (i === 0 ? 1 : 0) + (i === b ? 5 : 0));
					const onRedraw = id === 'twin' ? 8 : id === 'again' ? 9 : start[b] + 3 + (b === 0 ? 1 : 0);
					const bad = t.cellProblems();
					const r = await gs367Cell(t, { id, mode }, (r) => {
						if (r.error) bad.push(`error: ${r.error}`);
						else {
							if (r.redrawn[b] !== onRedraw) bad.push(`right after the redraw card ${b} shows ${r.redrawn[b]}, want ${onRedraw} (cards ${J(r.redrawn)})`);
							if (J(r.values) !== J(want)) bad.push(`note values ${J(r.values)}, want ${J(want)}`);
							if (J(r.shown) !== J(want)) bad.push(`the cards show ${J(r.shown)}, want ${J(want)}`);
							if (r.notices.length) bad.push(`unexpected Notice ${J(r.notices)}`);
						}
					});
					if (bad.length) problems.push(`(${id} ${mode}) ${bad.join('; ')}`);
					else outcomes.push(`(${id} ${mode}) note and cards ${J(r.values)}`);
				}
			} finally {
				await t.ev(`document.getElementById('lc-gs367-notice')?.remove()`);
				for (const [id, mode] of cells) await t.reset(`Lifecycle/gs367-${id}-${mode}.md`);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S370 (GitHub #370): what is typed or ticked in a project or party card is still there when the card is drawn again, and reaches no other
		// block, pane or later card. See the header.
		id: 'G-S370',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const K = gs370Kit(t);
			const problems = t.problems();
			const outcomes = [];
			const cell = async (label, run) => {
				const bad = [];
				const check = (what, got, want) => void (J(got) === J(want) || bad.push(`${what} ${J(got)}, want ${J(want)}`));
				try {
					await run(check);
				} catch (e) {
					bad.push(e instanceof Error ? e.message : String(e));
				} finally {
					await t.ev(GS342_CLEAN);
				}
				if (bad.length) problems.push(`${label}: ${bad.join('; ')}`);
				else outcomes.push(label);
			};
			const neighbour = () => K.click(K.button('counter', 'Increase'));
			const outside = (rel, from, to) => t.edit(rel, `c.replace(${J(from)}, ${J(to)})`);
			await t.ev(`(() => { if (!document.getElementById('lc-gs370-notice')) { const st = document.createElement('style'); st.id = 'lc-gs370-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			try {
				for (const mode of ['rv', 'lp']) {
					await cell(`1 ${mode}: a neighbour's save keeps the project's five boxes, then Add logs them`, async (check) => {
						await K.open(GS370_CALLOUT, mode, 'project', 1);
						await K.fill();
						check('typed', await K.boxes('project'), [GS370_FILLED]);
						await K.tag('project');
						await neighbour();
						await K.redrawn('project');
						await K.idle();
						check('boxes after the redraw', await K.boxes('project'), [GS370_FILLED]);
						await K.click(K.button('project', 'Add project roll'));
						await t.waitFor(`app.vault.adapter.read(${J(GS370_CALLOUT)}).then((c) => c.includes('roll: '))`, 'the row in the note', 5000);
						await K.idle();
						check('rows', gs370Rows(t.read(GS370_CALLOUT)), ['15/37']);
					});
					await cell(`2 ${mode}: a save from the other pane keeps the party's 5, Award gives 5`, async (check) => {
						await K.open(GS370_PARTY, mode, 'party', 1, 2);
						await K.type(K.find('party', '.dse-party__award-input'), '5');
						await K.tag('party');
						await K.click(K.button('party', 'Increase', 0, 1)); // the first stepper: Kira's Victories, 0 -> 1
						await K.redrawn('party');
						await K.idle();
						await K.still('party');
						check('boxes of the two panes', [await K.boxes('party'), await K.boxes('party', 1)], [[['5']], [['1']]]);
						await K.click(K.button('party', 'Award'));
						await t.waitFor(`app.vault.adapter.read(${J(GS370_PARTY)}).then((c) => !c.includes('victories: 1\\n'))`, 'the award in the note', 5000);
						await K.idle();
						check('victories', Number(/victories: (\d+)/.exec(t.read(GS370_PARTY))[1]), 6);
					});
					await cell(`3 ${mode}: Add held over the redraw logs the typed numbers once`, async (check) => {
						await K.open(GS370_CALLOUT, mode, 'project', 1);
						await K.fill();
						await t.ev(gs342Hold(GS370_CALLOUT));
						await neighbour();
						await t.waitFor('window.__gs342w.held === true', 'the +\'s write is held', 5000);
						const at = await K.point(K.button('project', 'Add project roll'));
						await K.mouse('mouseMoved', at);
						await t.ev(gs342Probe('pointerdown', 'pointerup'));
						await K.down(at);
						await t.waitFor('window.__gs342p.removed === true', 'the redraw inside the press', 3000);
						await K.count('project', 1);
						await K.still('project');
						await K.up(at);
						await t.sleep(1200); // the press tracker's wait (at most 500 ms) and the 400 ms save debounce
						await K.idle();
						check('rows', gs370Rows(t.read(GS370_CALLOUT)), ['15/37']);
					});
					await cell(`4 ${mode}: plain twins, the upper one saved in the other pane: 15 stays in the upper`, async (check) => {
						await K.open(GS370_TWINS, mode, 'project', 2, 2);
						await K.type(K.find('project', '.dse-prj__roll-input'), '15');
						await K.click(K.button('project', 'Log respite', 0, 1));
						await t.waitFor(`(${K.cards('project')}).some((r) => r.textContent.includes('Respite 2'))`, 'the saved block drawn in the first pane', 8000);
						await K.idle();
						await K.count('project', 2);
						await K.still('project');
						await K.still('project', 1);
						const rolls = async (pane) => (await K.boxes('project', pane)).map((b) => b[0]);
						check('Roll boxes of the two panes', [await rolls(0), await rolls(1)], [['15', ''], ['', '']]);
					});
				}
				await cell('5 lp: a number typed while the card\'s own save is on its way is kept', async (check) => {
					await K.open(GS370_CALLOUT, 'lp', 'project', 1);
					await t.ev(gs342Hold(GS370_CALLOUT));
					await K.click(K.button('project', 'Log respite'));
					await t.waitFor('window.__gs342w.held === true', 'the respite\'s write is held', 5000);
					await K.type(K.find('project', '.dse-prj__roll-input'), '15');
					await K.tag('project');
					await t.ev('(() => { window.__gs342w.open(); return true; })()');
					await K.redrawn('project');
					await K.idle();
					await K.still('project');
					check('Roll box after the redraw', (await K.boxes('project'))[0]?.[0], '15');
				});
				// guards: a draft never comes back
				for (const mode of ['rv', 'lp']) {
					await cell(`6 ${mode}: fresh after away and back, and after the block was deleted and put back`, async (check) => {
						await K.open(GS370_CALLOUT, mode, 'project', 1);
						await K.fill();
						await K.show('Lifecycle/other.md', mode);
						await K.count('project', 0);
						await K.show(GS370_CALLOUT, mode);
						await K.count('project', 1);
						await K.still('project');
						check('away and back', await K.boxes('project'), [GS370_FRESH]);
						await K.fill();
						await outside(GS370_CALLOUT, quoted(GS370_PRJ), '> gone');
						await K.count('project', 0);
						await t.sleep(100);
						await outside(GS370_CALLOUT, '> gone', quoted(GS370_PRJ));
						await K.count('project', 1);
						await K.still('project');
						check('deleted and put back', await K.boxes('project'), [GS370_FRESH]);
					});
					await cell(`7 ${mode}: an identical card added elsewhere, then the typed one deleted: fresh`, async (check) => {
						await K.open(GS370_CALLOUT, mode, 'project', 1);
						await K.fill();
						await outside(GS370_CALLOUT, 'BOTTOM', `${quoted(`[!note] Two\n${COUNTER(3, 'Other')}\n\n${GS370_PRJ}`)}\n\nBOTTOM`);
						await K.count('project', 2);
						await K.still('project');
						// one edit: the typed card goes, and the copy's callout is drawn again for its counter
						await t.edit(GS370_CALLOUT, `c.replace(${J(quoted(GS370_PRJ))}, '> gone').replace('current_value: 3', 'current_value: 4')`);
						await K.count('project', 1);
						await t.waitFor(`(${K.cards('counter')}).some((r) => r.querySelector('input')?.value === '4')`, 'the copy\'s callout drawn again', 8000);
						await K.still('project');
						check('the copy', await K.boxes('project'), [GS370_FRESH]);
					});
				}
				t.expect((await t.noticesSince(m)).every((n) => !n.includes('not saved')), `unexpected Notice ${J(await t.noticesSince(m))}`);
			} finally {
				await t.ev(`(() => { document.getElementById('lc-gs370-notice')?.remove(); app.workspace.getLeavesOfType('markdown').slice(1).forEach((l) => l.detach()); return true; })()`);
				for (const rel of [GS370_CALLOUT, GS370_PARTY, GS370_TWINS]) await t.reset(rel);
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S378 (GitHub #378): two identical callouts, each with an identical counter, in a note another note embeds or a hover previews. A + on the lower counter and
		// one on the upper bring both to the same number, and Obsidian hands the lower card's element to the upper block, with the card in it: further clicks must
		// still change the counter they are made on. (a) the issue's order in a Reading view embed, (b) in Live Preview, (c) in a hover preview, (d) the block edit
		// form of the card that was handed up; (e), (f) an embed of one heading, with callouts and with plain counters (#376). Each cell: the shape was reached (the element moved), after EACH step the note's values and each card showing
		// them, no Notice, and nothing outside the blocks changed. Before the fix the click after the hand-off is written into the lower block. One note per cell.
		// Before G-S56, which runs last.
		id: 'G-S378',
		async run(t) {
			const m = await t.mark();
			const J = JSON.stringify;
			const problems = t.problems();
			const outcomes = [];
			await t.ev(`(() => { if (!document.getElementById('lc-gs378-notice')) { const st = document.createElement('style'); st.id = 'lc-gs378-notice'; st.textContent = '.notice-container { display: none !important; }'; document.head.appendChild(st); } return true; })()`);
			try {
				for (const cell of GS378_CELLS) {
					const label = `(${cell.id}) ${cell.show}${cell.part ? ' of a heading' : ''} ${cell.mode} ${cell.steps.join(',')}`;
					const bad = t.cellProblems();
					const r = await gs378Cell(t, cell, (r) => {
						if (r.error) bad.push(`error: ${r.error}`);
						if (r.moved !== true) bad.push('the lower card was not handed to the upper block (the shape was not reached)');
						r.steps.forEach((s, i) => {
							const step = `after step ${i + 1} (${cell.steps[i]})`;
							if (J(s.values) !== J(cell.want[i])) bad.push(`${step} note values ${J(s.values)}, want ${J(cell.want[i])}`);
							if (J(s.shown) !== J(s.values)) bad.push(`${step} the cards show ${J(s.shown)}, the note ${J(s.values)}`);
							if (s.notices.length) bad.push(`${step} unexpected Notice ${J(s.notices)}`);
						});
						if (!r.error && r.outsideBlocks !== r.around) bad.push(`the note changed outside its blocks: ${J(r.outsideBlocks)}`);
					});
					if (bad.length) problems.push(`${label}: ${bad.join('; ')}`);
					else outcomes.push(`${label}: card handed up, values ${J(r.steps.map((s) => s.values))}, cards show the same, no Notice`);
				}
			} finally {
				await t.ev(`document.getElementById('lc-gs378-notice')?.remove()`);
				for (const { id } of GS378_CELLS) {
					await t.reset(`Lifecycle/gs378-${id}-src.md`);
					await t.reset(`Lifecycle/gs378-${id}-host.md`);
				}
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${J(await t.errorsSince(m))}`);
			return outcomes.join('; ');
		},
	},
	{
		// G-S56 (SC-536): the reference guard follows the DOM, not the block's identity. A card that references itself stops at one
		// "Reference loop" card nested inside it (Reading view and Live Preview), a chain of seven distinct references stops at five
		// cards and a depth-cap card without making the sixth lookup, and a card that is live twice -- two panes, a plugin
		// off/on, a double redraw -- is never refused. Lookups and file reads are held at hooks and released by hand (never a timer).
		// It RUNS LAST and, before anything else, DETACHES every other markdown and sidebar leaf (earlier scenarios leave leaves behind whose
		// hidden editors look up the next note's blocks too, which doubles the lookups it counts); it works in a fresh leaf of its own. A
		// scenario added after it must set up its own leaves and not rely on the ones the earlier scenarios used.
		id: 'G-S56',
		async run(t) {
			const K = gs56Kit(t);
			const m = await t.mark();
			const problems = t.problems();
			const outcomes = [];
			const LOOP_MSG = 'Reference loop: @Gs56Cyc.md is already shown by a card this one is inside.';
			const CAP_MSG = 'Reference nesting too deep: more than 5 references inside one another.';
			const LEAF = 'app.workspace.getMostRecentLeaf()';
			const P1 = 'window.__gs56p1';
			const P2 = 'window.__gs56p2';
			const LP = 'window.__gs56lp';
			const TEXT = (leaf) => `((${K.ROOT(leaf)})?.textContent ?? '')`;
			const refusedOrCard = (leaf) => `(/Ref Strike|Reference loop|nesting too deep|failed/.test(${TEXT(leaf)}))`;
			const splitP2 = (rel, active) =>
				t.ev(`(async () => { const leaf = app.workspace.getLeaf('split', 'vertical'); ${P2} = leaf; await leaf.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'preview' }, active: ${active} }); return true; })()`);
			const detachExtraLeaves = () => t.ev(`(() => { for (const k of ['__gs56p2', '__gs56lp']) { try { window[k]?.detach(); } catch {} window[k] = null; } return true; })()`);
			const rerender = (leaf) => t.ev(`(() => { ${leaf}.view.previewMode.rerender(true); return true; })()`);
			const bothPanes = async () => ({ p1: await K.st(P1), p2: await K.st(P2) });
			/** One card per pane, no guard card in either. */
			const expectOneCardEach = (label, s) => {
				for (const [pane, x] of [['pane 1', s.p1], ['pane 2', s.p2]]) {
					t.expect(x.roots === 1 && x.cards === 1 && !x.refused && /Ref Strike/.test(x.text), `${label}: ${pane} shows ${x.cards} card(s) in ${x.roots} feature element(s)${x.refused ? ' and a guard card' : ''}: ${JSON.stringify(x.text)}`);
				}
			};
			const phase = async (label, fn) => {
				try {
					outcomes.push(`${label}: ${await fn()}`);
				} catch (e) {
					problems.push(`${label}: ${e instanceof Error ? e.message : String(e)}`);
				} finally {
					await K.reset();
					await detachExtraLeaves();
					await t.open('Lifecycle/other.md');
				}
			};
			/** Open `rel`, hold every lookup, release them one at a time (at most 8 levels). */
			const stepThrough = async (rel, mode, label) => {
				await K.reset();
				await K.holdRefs(true);
				if (mode === 'reading') await t.open(rel);
				else {
					// A leaf of its own, detached after: a leaf that has been in Live Preview keeps an editor beside its Reading view that
					// would draw (and look up) the next note's blocks too.
					await t.ev(`(async () => { const leaf = app.workspace.getLeaf('tab'); ${LP} = leaf; await leaf.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, mode: 'source', source: false }, active: true }); })()`);
					await t.waitFor(`(${LP})?.view?.file?.path === ${JSON.stringify(rel)}`, `${label}: open ${rel} in Live Preview`);
				}
				const scope = mode === 'reading' ? t.readingScope(LEAF) : `(${LP}).view.containerEl.querySelector('.markdown-source-view')`;
				const refusalShown = `(${scope}).querySelectorAll('.dse-error-card').length > 0`;
				await t.waitFor(`window.__gs56.held.length >= 1 || ${refusalShown}`, `${label}: the first lookup or a refusal`);
				let levels = 0;
				let stopped = false;
				for (let i = 0; i < 8; i++) {
					await K.settle();
					if ((await K.held()) === 0) {
						stopped = true;
						break;
					}
					levels++;
					await K.releaseOne(false);
				}
				const { lookups, raws } = await t.ev(`({ lookups: window.__gs56.calls, raws: window.__gs56.raws.slice() })`); // one eval: the count and the list name the same lookups
				return { levels, stopped, lookups, raws, tree: await K.tree(scope) };
			};
			const cycleCase = (label, rel, mode) =>
				phase(label, async () => {
					const r = await stepThrough(rel, mode, label);
					t.expect(r.stopped, `a lookup was still starting after ${r.levels} released (${r.lookups} made: ${r.raws.join(' ')}; ${r.tree.cards} card(s)): the chain does not stop`);
					t.expect(r.lookups === 2, `${r.lookups} lookups made, want 2 (the card's, and the one nested reference's)`);
					t.expect(r.tree.roots === 2 && r.tree.maxDepth === 1 && r.tree.cards === 1, `want one card plus one guard card nested one level inside it, got ${r.tree.roots} feature element(s), ${r.tree.cards} card(s), depth ${r.tree.maxDepth}`);
					t.expect(r.tree.messages.length === 1 && r.tree.messages[0] === LOOP_MSG, `the nested card says ${JSON.stringify(r.tree.messages)}, want ${JSON.stringify(LOOP_MSG)}`);
					return `${r.lookups} lookups, 1 card + 1 loop card inside it, settled`;
				});

			try {
				// The scenarios before this one leave leaves behind (a leaf that was in Live Preview keeps an editor beside its Reading view,
				// which draws -- and looks up -- the next note's blocks too; so do pinned panels). Start from one fresh Reading-view leaf.
				await t.ev(`(async () => { const leaf = app.workspace.getLeaf('tab'); await leaf.setViewState({ type: 'markdown', state: { file: 'Lifecycle/other.md', mode: 'preview' }, active: true }); for (const type of ['markdown', 'dse-sidebar']) for (const l of app.workspace.getLeavesOfType(type)) if (l !== leaf) l.detach(); return true; })()`);
				await t.waitFor(`(${LEAF})?.view?.file?.path === 'Lifecycle/other.md'`, 'a fresh leaf on Lifecycle/other.md');
				await K.install();

				// (a) / (a') a note whose card references itself, in Reading view and in Live Preview
				await cycleCase('(a) cycle, Reading view', 'Lifecycle/gs56-cycle.md', 'reading');
				await cycleCase("(a') cycle, Live Preview", 'Lifecycle/gs56-cycle-lp.md', 'live-preview');

				// anti-vacuity for (a): seven DISTINCT references (no cycle) stop at the depth cap, without the sixth lookup
				await phase('(cap) seven distinct references', async () => {
					const r = await stepThrough('Lifecycle/gs56-chain.md', 'reading', 'cap');
					t.expect(r.stopped, `a lookup was still starting after ${r.levels} released (${r.lookups} made: ${r.raws.join(' ')}; ${r.tree.cards} card(s))`);
					t.expect(r.lookups === 5 && r.levels === 5, `${r.lookups} lookups made (${r.levels} released), want 5: the sixth level must not look anything up`);
					t.expect(r.tree.roots === 6 && r.tree.cards === 5, `want 5 cards and the cap card, got ${r.tree.roots} feature element(s) and ${r.tree.cards} card(s)`);
					t.expect(r.tree.messages.length === 1 && r.tree.messages[0] === CAP_MSG, `the cap card says ${JSON.stringify(r.tree.messages)}, want ${JSON.stringify(CAP_MSG)}`);
					return '5 lookups, 5 cards + the depth-cap card';
				});

				const openCard = async () => {
					await t.open('Lifecycle/gs56-refcard.md');
					await t.ev(`(() => { ${P1} = ${LEAF}; return true; })()`);
					await t.waitFor(`/Ref Strike/.test(${TEXT(P1)})`, 'pane 1: the card');
					await K.settle();
				};

				// (b) one note live in two panes at once: pane 2 opens while pane 1 redraws, both reads held at the same time
				await phase('(b) two live copies (split + redraw)', async () => {
					await openCard();
					const passes = [];
					for (const lifo of [false, true]) {
						await K.holdPath('Gs56Ref.md');
						await splitP2('Lifecycle/gs56-refcard.md', true);
						await t.waitFor('window.__gs56.held.length >= 1', 'pane 2: its read held');
						await rerender(P1);
						await t.waitFor(`window.__gs56.held.length >= 2 || /Reference loop|nesting too deep/.test(${TEXT(P1)})`, 'pane 1: its redraw held (or refused)');
						const held = await K.held();
						await K.holdPath(null);
						await K.releaseAll(lifo);
						await K.settle();
						await t.waitFor(`${refusedOrCard(P1)} && ${refusedOrCard(P2)}`, 'both panes drawn');
						t.expect(held === 2, `${lifo ? 'LIFO' : 'FIFO'}: ${held} read(s) held at once, want 2 (the other pane's was refused)`);
						expectOneCardEach(lifo ? 'LIFO' : 'FIFO', await bothPanes());
						passes.push(lifo ? 'LIFO' : 'FIFO');
						await detachExtraLeaves();
						await K.settle();
					}
					return `2 reads held at once, then one card per pane (released ${passes.join(' then ')})`;
				});

				// (c) two panes, the plugin disabled and enabled again: both panes redraw at once, both reads held
				await phase('(c) plugin off/on with two panes', async () => {
					await openCard();
					await splitP2('Lifecycle/gs56-refcard.md', false);
					await t.waitFor(`/Ref Strike/.test(${TEXT(P2)})`, 'pane 2: the card');
					await K.settle();
					const passes = [];
					for (const lifo of [false, true]) {
						await K.holdPath('Gs56Ref.md');
						await t.ev(`(async () => { await app.plugins.disablePlugin('draw-steel-elements'); await app.plugins.enablePlugin('draw-steel-elements'); return true; })()`);
						await t.waitFor(`window.__gs56.held.length >= 2 || ((/Reference loop|nesting too deep/.test(${TEXT(P1)}) || /Reference loop|nesting too deep/.test(${TEXT(P2)})) && window.__gs56.held.length >= 1)`, 'both reads held (or one held and one refused)');
						const held = await K.held();
						await K.holdPath(null);
						await K.releaseAll(lifo);
						await K.settle();
						await t.waitFor(`${refusedOrCard(P1)} && ${refusedOrCard(P2)}`, 'both panes drawn after enable');
						t.expect(held === 2, `${lifo ? 'LIFO' : 'FIFO'}: ${held} read(s) held at once, want 2`);
						expectOneCardEach(lifo ? 'LIFO' : 'FIFO', await bothPanes());
						passes.push(lifo ? 'LIFO' : 'FIFO');
					}
					return `2 reads held across the re-enable, then one card per pane (released ${passes.join(' then ')})`;
				});

				// (d) the same card redrawn twice while the first redraw's read is held
				await phase('(d) redraw twice', async () => {
					await openCard();
					await K.holdPath('Gs56Ref.md');
					await rerender(P1);
					await t.waitFor('window.__gs56.held.length >= 1', 'the first redraw: its read held');
					await rerender(P1);
					await t.waitFor(`window.__gs56.held.length >= 2 || /Reference loop|nesting too deep/.test(${TEXT(P1)})`, 'the second redraw: its read held (or refused)');
					const held = await K.held();
					await K.holdPath(null);
					await K.releaseAll(false);
					await K.settle();
					await t.waitFor(refusedOrCard(P1), 'the card drawn');
					const s = await K.st(P1);
					t.expect(held === 2, `${held} read(s) held at once, want 2`);
					t.expect(s.roots === 1 && s.cards === 1 && !s.refused && /Ref Strike/.test(s.text), `the pane shows ${s.cards} card(s) in ${s.roots} feature element(s)${s.refused ? ' and a guard card' : ''}: ${JSON.stringify(s.text)}`);
					return '2 reads held at once, then one card';
				});
			} finally {
				await K.uninstall();
				await t.open('Lifecycle/other.md');
			}
			t.expect(problems.length === 0, `${problems.join(' | ')} -- passed: ${outcomes.join('; ')}`);
			t.expect((await t.errorsSince(m)).length === 0, `page errors ${JSON.stringify(await t.errorsSince(m))}`);
			return `${outcomes.join('; ')}; no page error`;
		},
	},
];

// ---------------------------------------------------------------------------- the part table (GitHub #323)
// On EVERY run, in every mode, before anything is launched: a scenario that is in no part would be skipped by every CI cell, so it fails them all.
{
	const problems = checkParts(SCENARIOS.map((s) => s.id), LIFECYCLE_PARTS);
	for (const p of problems) console.log(`OBSIDIAN-LIFECYCLE environment: part table (visual-harness/lifecycle-parts.mjs): ${p}`);
	if (!problems.length && CLI.checkParts) {
		for (const l of formatPartTable(LIFECYCLE_PARTS)) console.log(`OBSIDIAN-LIFECYCLE ${l}`);
		console.log(`OBSIDIAN-LIFECYCLE parts ok: ${LIFECYCLE_PARTS.length} parts, ${SCENARIOS.length} scenarios, each in exactly one part`);
	}
	if (problems.length || CLI.checkParts) {
		fs.rmSync(work, { recursive: true, force: true });
		process.exit(problems.length ? 2 : 0);
	}
}

// ---------------------------------------------------------------------------- Obsidian versions (SC-719)
/** `x.y.z` as numbers; anything else is an error naming the text (a version compare must never guess). */
function semverParts(v) {
	const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v));
	if (!m) throw new Error(`not an x.y.z Obsidian version: ${JSON.stringify(v)}`);
	return [Number(m[1]), Number(m[2]), Number(m[3])];
}
/** A real semver compare (1.9.0 < 1.16.0, which a plain string sort gets wrong): negative, 0 or positive. */
function semverCmp(a, b) {
	const x = semverParts(a);
	const y = semverParts(b);
	for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
	return 0;
}

// ---------------------------------------------------------------------------- which Obsidian (GitHub #323, SC-719)
/** Where the pinned Obsidian lives: the same cache dir `npm run e2e` uses (obsidian-launcher's layout, Linux). */
function pinnedFiles() {
	const cache = obsidianCacheDir();
	const { app, installer } = LIFECYCLE_OBSIDIAN;
	return {
		cache,
		bin: path.join(cache, 'obsidian-installer', `linux-${process.arch}`, `Obsidian-${installer}`, 'obsidian'),
		asar: path.join(cache, 'obsidian-app', `obsidian-${app}.asar`),
	};
}
const pinnedPresent = (f) => fs.existsSync(f.bin) && fs.existsSync(f.asar);

/** Decides which Obsidian to launch, fetching the pinned one when it is not cached. Returns
 *  `{ bin, asarPath, asarName, expectVersion, expectedBy, label, asarNote, startHint, noSandbox, env }`. Environment problems are envFail (exit 2). */
async function resolveObsidian() {
	const bin = process.env.DSE_LIFECYCLE_BIN;
	const asarEnv = process.env.DSE_LIFECYCLE_ASAR;
	const installed = CLI.obsidian === 'installed' || (CLI.obsidian === null && (bin !== undefined || asarEnv !== undefined));
	if (installed) {
		const why = CLI.obsidian === 'installed' ? '--obsidian=installed' : `${bin !== undefined ? 'DSE_LIFECYCLE_BIN' : 'DSE_LIFECYCLE_ASAR'} is set`;
		console.log(`OBSIDIAN-LIFECYCLE obsidian: installed mode (${why}): the machine's own Obsidian, not the pin in visual-harness/obsidian-lifecycle.pin.mjs`);
		const BIN = bin ?? '/usr/bin/obsidian';
		if (!fs.existsSync(BIN)) envFail(`no Obsidian binary at ${BIN}`);
		const cfg = path.join(os.homedir(), '.config', 'obsidian');
		// SC-719: the installed asars, oldest to newest by a real semver compare (a plain sort puts 1.9.x after 1.16.x). DSE_LIFECYCLE_ASAR=<x.y.z> launches that one (a hard failure when it is not installed, listing what is);
		// unset launches the newest.
		const asars = (fs.existsSync(cfg) ? fs.readdirSync(cfg) : [])
			.map((f) => ({ f, v: /^obsidian-(\d+\.\d+\.\d+)\.asar$/.exec(f)?.[1] }))
			.filter((a) => a.v)
			.sort((a, b) => semverCmp(a.v, b.v));
		if (!asars.length) envFail('no obsidian-<x.y.z>.asar in ~/.config/obsidian — open Obsidian once so it self-updates');
		if (asarEnv !== undefined && !/^\d+\.\d+\.\d+$/.test(asarEnv)) envFail(`DSE_LIFECYCLE_ASAR must be an x.y.z version (for obsidian-<x.y.z>.asar), got ${JSON.stringify(asarEnv)}`);
		const asar = asarEnv === undefined ? asars.at(-1) : asars.find((a) => a.v === asarEnv);
		if (!asar) envFail(`DSE_LIFECYCLE_ASAR=${asarEnv}: no ${path.join(cfg, `obsidian-${asarEnv}.asar`)}; installed: ${asars.map((a) => a.v).join(', ')}`);
		return {
			bin: BIN,
			asarPath: path.join(cfg, asar.f),
			asarName: asar.f,
			expectVersion: asarEnv,
			expectedBy: `DSE_LIFECYCLE_ASAR=${asarEnv}`,
			label: `installed ${BIN}`,
			asarNote: `${asarEnv === undefined ? 'newest' : 'pinned by DSE_LIFECYCLE_ASAR'} of ${asars.map((a) => a.v).join(', ')}`,
			startHint: ` (the binary was ${BIN})`,
			noSandbox: false,
			env: {},
		};
	}
	if (CLI.obsidian === 'pinned' && (bin !== undefined || asarEnv !== undefined)) envFail('--obsidian=pinned with DSE_LIFECYCLE_BIN / DSE_LIFECYCLE_ASAR set: those two only apply to --obsidian=installed (unset them, or drop --obsidian=pinned)');
	const { app, installer } = LIFECYCLE_OBSIDIAN;
	console.log(`OBSIDIAN-LIFECYCLE obsidian: pinned mode (${CLI.obsidian === 'pinned' ? '--obsidian=pinned' : 'the default'}): app ${app} + installer ${installer} from visual-harness/obsidian-lifecycle.pin.mjs`);
	if (process.platform !== 'linux') envFail(`the pinned Obsidian is the Linux build (this harness needs Xvfb); on ${process.platform} use --obsidian=installed`);
	const f = pinnedFiles();
	const fetchCmd = `npx obsidian-launcher download desktop -v ${app} -i ${installer} -c ${f.cache}`;
	let from = 'cache hit';
	if (!pinnedPresent(f)) {
		console.log(`OBSIDIAN-LIFECYCLE obsidian: not cached; downloading Obsidian ${app} (app) + installer ${installer} through obsidian-launcher into ${f.cache} (about 365 MB)`);
		try {
			const { default: ObsidianLauncher } = await import('obsidian-launcher');
			const launcher = new ObsidianLauncher({ cacheDir: f.cache });
			await launcher.downloadInstaller(installer);
			await launcher.downloadApp(app);
		} catch (e) {
			envFail(`could not fetch the pinned Obsidian ${app} / installer ${installer} (${e instanceof Error ? e.message : String(e)}); fetch it with: ${fetchCmd}`);
		}
		if (!pinnedPresent(f)) envFail(`obsidian-launcher finished but ${fs.existsSync(f.bin) ? f.asar : f.bin} is missing; fetch it with: ${fetchCmd}`);
		from = 'downloaded now';
	}
	const home = path.join(work, 'home');
	for (const d of ['', '.config', '.cache', '.local/share']) fs.mkdirSync(path.join(home, d), { recursive: true });
	return {
		bin: f.bin,
		asarPath: f.asar,
		asarName: path.basename(f.asar),
		expectVersion: app,
		expectedBy: `the pin (visual-harness/obsidian-lifecycle.pin.mjs: app ${app} + installer ${installer})`,
		label: `pinned app ${app} + installer ${installer}, ${from}`,
		asarNote: `pinned by visual-harness/obsidian-lifecycle.pin.mjs: app ${app} + installer ${installer}; ${from} in ${f.cache}`,
		// Appended to "Obsidian exited during start-up": a damaged cached download (a truncated binary) is otherwise a bare message with no path and no fix (r5b LOW 3).
		startHint: ` (the binary was ${f.bin}; if that cached download is damaged, delete ${path.dirname(f.bin)} and ${f.asar} (the cache directory is ${f.cache}) and re-run: the pinned Obsidian is then downloaded again)`,
		// The launcher's chrome-sandbox is not setuid root, and Ubuntu 24.04 (the CI runner) blocks the unprivileged-user-namespace sandbox
		// for an unconfined binary, so Electron would abort at start-up. e2e gets the same flag from wdio-obsidian-service. Not a test setting:
		// the page under test is our own vault.
		noSandbox: true,
		// A private HOME (and XDG dirs): the run reads nothing from ~/.config/obsidian and leaves nothing in the user's own profile.
		env: { HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_CACHE_HOME: path.join(home, '.cache'), XDG_DATA_HOME: path.join(home, '.local/share') },
	};
}

// ---------------------------------------------------------------------------- main
async function main() {
	// DSE_LIFECYCLE_BUNDLE: take the built plugin from another dir (used to prove the gate
	// discriminates against an older build). Default: this repo's own fresh build.
	const bundleDir = process.env.DSE_LIFECYCLE_BUNDLE ?? repo;
	let ok = 0;
	let failed = 0;
	const selected = SCENARIOS.filter((s) => !ONLY.length || ONLY.includes(s.id));
	// SC-343 fix round 1 (Important-2): ONE try/finally for the whole run. envFail now
	// THROWS (it used to call process.exit(2) directly, which skips every finally — the
	// reason envFail calls past this point used to leave Xvfb/Obsidian running) so it, and
	// any genuinely unexpected error, both unwind through here: cleanup() always runs, and
	// the scratch temp dir is resolved (kept only when a FAIL screenshot justifies it).
	try {
		// SC-343 fix round 2 (promoted — a false green in a mandatory gate): `--only` naming
		// nothing that exists (a typo'd id) used to run zero scenarios and print a cheerful
		// `done: 0/0 ok, 0 failed`, exit 0 — indistinguishable from a real 0-scenario success.
		// That is a usage error, not a passing run. Checked INSIDE the try (not before it) so
		// the same finally deletes the `work` dir mkdtempSync already created at module load,
		// instead of leaving an empty scratch dir behind.
		// SC-343 final review: this must fire whenever ANY named id is unknown, not only when
		// EVERY named id is — `--only=G-S7a,G-S5N` (one valid id plus a typo) used to silently
		// skip the typo and exit 0 on `done: 1/1 ok`, hiding a usage error behind a real pass.
		if (ONLY.length) {
			const validIds = new Set(SCENARIOS.map((s) => s.id));
			const unknown = ONLY.filter((id) => !validIds.has(id));
			if (unknown.length) envFail(`--only names unknown scenario id(s): ${unknown.join(', ')}`);
		}
		for (const f of ['main.js', 'styles.css', 'manifest.json']) {
			if (!fs.existsSync(path.join(bundleDir, f))) envFail(`missing built ${f} in ${bundleDir} — run \`npm run obsidian-lifecycle\` (it builds first)`);
		}
		// SC-551: a pinned port must be free (fast, clear failure; any listener counts, not only a CDP server). Not a proof
		// of anything: the port can be taken between this check and our Obsidian's bind, which is what proveCdpOwned
		// below catches. Port 0 needs no pre-check - the OS hands out a free one.
		// Checked outside any try/catch that could swallow envFail's throw (portInUse never throws).
		if (!Number.isInteger(REQUESTED_PORT) || REQUESTED_PORT < 0 || REQUESTED_PORT > 65535) envFail(`DSE_LIFECYCLE_PORT must be a port number (1-65535) or unset, got ${JSON.stringify(process.env.DSE_LIFECYCLE_PORT)}`);
		if (REQUESTED_PORT !== 0 && (await portInUse(REQUESTED_PORT))) envFail(`port ${REQUESTED_PORT} is already in use — another instance owns it`);
		const ob = await resolveObsidian();
		console.log(`OBSIDIAN-LIFECYCLE asar: ${ob.asarName} (${ob.asarNote})`);

		// scratch vault = demo-vault copy (no plugins, no workspace) + fixtures + the fresh build
		spawnSync('bash', ['-c', `mkdir -p "${vault}" && cd "${path.join(repo, 'demo-vault')}" && tar --exclude=./.obsidian/plugins --exclude=./.obsidian/workspace.json -cf - . | tar -xf - -C "${vault}"`], { stdio: 'inherit' });
		const pdir = path.join(vault, '.obsidian', 'plugins', 'draw-steel-elements');
		fs.mkdirSync(pdir, { recursive: true });
		for (const f of ['main.js', 'styles.css', 'manifest.json']) fs.copyFileSync(path.join(bundleDir, f), path.join(pdir, f));
		// SC-406: the 7.0.0 release gate defaults OFF (no sidebar, no pin/unpin items). The
		// sidebar scenarios below need them, so the scratch vault's data.json turns it ON.
		fs.writeFileSync(path.join(pdir, 'data.json'), JSON.stringify({ experimental: true }));
		fs.writeFileSync(path.join(vault, '.obsidian', 'community-plugins.json'), JSON.stringify(['draw-steel-elements']));
		for (const [rel, text] of Object.entries(FIXTURES)) {
			fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
			fs.writeFileSync(path.join(vault, rel), text);
		}
		fs.mkdirSync(udd, { recursive: true });
		fs.writeFileSync(path.join(udd, 'obsidian.json'), JSON.stringify({ vaults: { [VAULT_ID]: { path: vault, ts: Date.now(), open: true } } }));
		fs.writeFileSync(path.join(udd, `${VAULT_ID}.json`), JSON.stringify({ x: 0, y: 0, width: 1440, height: 1100, isMaximized: false, devTools: false, zoom: 0 }));
		fs.copyFileSync(ob.asarPath, path.join(udd, ob.asarName));

		const x = await startXvfb();
		clearStaleReport(udd); // fresh scratch dir: a no-op, but the proof below must only ever read a file our child wrote
		const child = spawn(ob.bin, [`--user-data-dir=${udd}`, `--remote-debugging-port=${REQUESTED_PORT}`, '--window-size=1440,1100', ...(ob.noSandbox ? ['--no-sandbox'] : [])], {
			env: { ...process.env, ...ob.env, DISPLAY: x.display },
			stdio: 'ignore',
		});
		liveObsidian = child; // tracked now, not only if start-up completes (Important-2)
		let alive = true;
		child.once('exit', () => (alive = false));

		// SC-551: the CDP port is ours only when OUR Obsidian reported it and the browser id on it matches (why and how:
		// scripts/cdp-owned.mjs). Only HTTP reads happen before this resolves - never a Runtime command in a stranger.
		let PORT;
		let BROWSER_ID;
		try {
			({ port: PORT, guid: BROWSER_ID } = await proveCdpOwned({ child, userDataDir: udd, expectedPort: REQUESTED_PORT }));
		} catch (e) {
			if (e instanceof CdpOwnershipError) envFail(e.reason === 'exited' ? `${e.message}${ob.startHint}` : e.message);
			throw e;
		}
		let target;
		const t0 = Date.now();
		while (!target) {
			if (!alive) envFail(`Obsidian exited during start-up${ob.startHint}`);
			if (Date.now() - t0 > 45000) envFail('no CDP page target after 45 s');
			try {
				target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => p.type === 'page' && p.url.startsWith('app://obsidian.md'));
			} catch {
				/* not up yet */
			}
			if (!target) await sleep(300);
		}
		// SC-551 r4: one more look at WHO serves the port right before the first connect (ours may have died and the number been taken since the proof).
		if (!(await servesBrowser(PORT, BROWSER_ID))) envFail(`port ${PORT}: the CDP server there is no longer our Obsidian's browser — another instance owns it`);
		const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
		const t = makeHarness(cdp);
		// Installed as early as CDP allows (document.body exists once the page shell has
		// loaded, well before layoutReady) so the observer is live for the dialog's very
		// first possible appearance, with no polling gap — see AUTO_DISMISS_TRUST_DIALOG.
		await t.waitFor('!!document.body', 'document.body', 20000);
		await t.ev(AUTO_DISMISS_TRUST_DIALOG);
		await t.waitFor('window.app?.workspace?.layoutReady === true', 'layoutReady', 45000);
		// SC-531: install again now that the app is up -- a no-op while the observer is still
		// there, a re-install if the page's context was replaced since the first eval (the
		// window flag, and the observer with it, would have gone with the old context).
		await t.ev(AUTO_DISMISS_TRUST_DIALOG);
		if (!(await t.ev("!!app.plugins?.plugins?.['draw-steel-elements']"))) {
			await t.ev(`(async () => { await app.plugins.setEnable(true); await app.plugins.enablePluginAndSave('draw-steel-elements'); })()`);
		}
		await t.waitFor("!!app.plugins.plugins['draw-steel-elements']", 'plugin loaded', 20000);
		// #331: on a cold machine the page is scriptable seconds before Chromium's GPU process lets the window paint (up to 7.7 s after
		// the plugin had loaded, measured on GitHub runners). Obsidian's Reading view draws in requestAnimationFrame, so a scenario that
		// starts earlier acts on a note that was never drawn (G-S7a, first of part 1: "no Increase button on counter #1"). Not a retry,
		// not a sleep.
		await t.ev('window.__lcFirstFrame = false; requestAnimationFrame(() => { window.__lcFirstFrame = true; }); true');
		await t.waitFor('window.__lcFirstFrame === true', "the window's first animation frame", 30000);
		await sleep(800);
		await t.ev(PAGE_HELPERS);
		const version = await t.ev('require("electron").ipcRenderer.sendSync("version")');
		t.obsidianVersion = version; // SC-719: scenarios whose expectation depends on the running Obsidian (G-S112's hover slice) read it here
		// SC-719 r3 INFO-4: the asar is chosen by its file NAME; a pin that names a file holding another version must not run (before any scenario)
		if (ob.expectVersion !== undefined && version !== ob.expectVersion) envFail(`${ob.expectedBy} launched Obsidian ${version}: the pinned file does not hold the version it is named for`);
		console.log(`OBSIDIAN-LIFECYCLE start: obsidian ${version} [${ob.label}], display ${x.display}, port ${PORT}, ${selected.length} scenario(s)`);
		// #324: DSE_LIFECYCLE_SHOT_LOG=1 prints every picture taken (also those of swallowed checks, which are never written) and its time.
		const shotLog = (id) => (process.env.DSE_LIFECYCLE_SHOT_LOG ? (line) => console.log(`OBSIDIAN-LIFECYCLE ${id} shot-log: ${line.replace(/\s+/g, ' ')}`) : undefined);
		const failPng = async () => Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' }, CAPTURE_TIMEOUT_MS)).data, 'base64');
		for (const s of selected) {
			try {
				t.failShots = createFailShots({ capture: failPng, gate: cdp.gate, log: shotLog(s.id) });
				const summary = await s.run(t);
				t.failShots = null;
				ok++;
				console.log(`OBSIDIAN-LIFECYCLE ${s.id} ok (${summary})`);
			} catch (e) {
				// SC-343 fix round 2 (Minor-6): a SIGINT/SIGTERM kills Obsidian, which closes
				// the CDP socket and fails whatever scenario is mid-run — that's the signal
				// doing its job, not a real scenario FAIL. Stop counting/logging and let the
				// shared finally + the exit-code check below report this as an interrupted
				// run (exit 2), not a batch of fake FAILs.
				if (shuttingDownOnSignal) break;
				failed++;
				const message = e instanceof Error ? e.message : String(e);
				const shots = t.failShots.pick(message);
				t.failShots = null;
				// The pictures taken when the checks failed, then the page as the scenario left it (after its cleanup).
				let shotPath = await writeFailShots({ id: s.id, shots, dir: shotsDir });
				try {
					shotPath += ` [shot at the end ${await t.shot(`${s.id}-FAIL-end`)}]`;
				} catch {
					/* best effort */
				}
				console.log(`OBSIDIAN-LIFECYCLE ${s.id} FAIL: ${message}${shotPath}`);
				// #347: a scenario that failed before its own cleanup leaves the sidebar open, and the next sidebar scenario then reads its
				// panel. Close it, after the screenshot. Best effort: a dead CDP socket must not hide the FAIL or stop the run.
				// A pin slower than the scenario's wait can still open the sidebar after this.
				try {
					await t.ev(`(() => { for (const l of app.workspace.getLeavesOfType('dse-sidebar')) l.detach(); return true; })()`);
				} catch {
					/* best effort */
				}
			}
		}
	} finally {
		await cleanup();
		// SC-343 fix round 1 (promoted Minor-5), narrowed in fix round 2 (New Minor): the
		// scratch temp dir (vault + udd + the copied asar, ~30 MB/run) is only worth keeping
		// when a FAIL screenshot actually landed in shotsDir — `failed > 0` alone over-kept:
		// t.shot() fails quietly (best-effort) when the CDP socket is already down, e.g. on
		// the same SIGINT/SIGTERM that produced the "failure" in the first place.
		if (fs.existsSync(shotsDir)) {
			console.log(`OBSIDIAN-LIFECYCLE temp dir kept (has FAIL screenshot(s)): ${work}`);
		} else {
			try {
				fs.rmSync(work, { recursive: true, force: true });
			} catch {
				/* best effort */
			}
		}
	}
	console.log(`OBSIDIAN-LIFECYCLE done: ${ok}/${selected.length} ok, ${failed} failed`);
	// SC-343 fix round 2 (Minor-6): a SIGINT/SIGTERM already decided this run is exit 2
	// (onSignal will call process.exit(2) itself once its own cleanup() finishes) — report
	// the same code here rather than racing to exit 1 first off a `failed` count that's
	// low only because the loop broke out early, not because those scenarios passed.
	process.exit(shuttingDownOnSignal ? 2 : failed === 0 ? 0 : 1);
}
main().catch((e) => {
	// envFail already printed its own "environment: …" line before throwing; only log here
	// for a genuinely unexpected error (anything NOT an EnvFailure), same as before.
	if (!(e instanceof EnvFailure)) {
		console.log(`OBSIDIAN-LIFECYCLE environment: ${e instanceof Error ? e.stack : String(e)}`);
	}
	process.exit(2);
});
