// MontageSetLimitsModal (src/elements/montage/ConfigModals.ts): "Set limits...", a Difficulty row of three buttons (Easy, Moderate, Hard; SC-691), a Success limit and a Failure limit number field (both
// pre-filled with the current limits) with Cancel / Save (SC-438). Opened by the chrome panel's "Set limits..." item. Save writes
// `Number(value) || 0` truncated and floored at 0 (0 means "no limit set").
// Obsidian's own X and backdrop are host ids the driver resolves from its selectors.
// `rows` cite the SC-438 scenario group S: S01 save, S02 invalid / cleared value, S03 limit below the current tally, S04 cancel,
// S05 Escape / close / backdrop, S06 keyboard. SC-691 adds the Difficulty buttons (limits-difficulty.e2e.ts): S08-S09 the numbers for the heroes on the board
// (none: the book's five-hero numbers), S10 the pressed state, S11-S13 Save / Cancel / Escape, S14 a one-time fill, S15 typed numbers win, S16-S17 what a write
// leaves alone, S18 an outside edit while the window is open, S19 keyboard (the window opens in the Success limit field), S20 the shared label column, S21 a mouse open (no ring on a button, Enter in the field does what Save does). #295 adds S22 (limits-modal.e2e.ts): typing at once replaces the number (Success limit on open, Failure limit after Tab). GH #236 adds S23 (limits-modal.e2e.ts): Enter in either field saves. Each button is one id, `.<easy|moderate|hard>`.
import { c, surface } from './surface';

export default surface('montage-limits-modal', {
	reach: [{ host: 'montage', control: 'montage.chrome.set-limits', ...c(['click'], ['S01']) }],
	controls: {
		'montage.limits.difficulty.easy': c(['click', 'press:Enter', 'press:Space'], ['S08', 'S10', 'S19']),
		'montage.limits.difficulty.moderate': c(['click', 'press:Enter', 'press:Space'], ['S08', 'S10', 'S19']),
		'montage.limits.difficulty.hard': c(['click', 'press:Enter', 'press:Space'], ['S08', 'S10', 'S19']),
		'montage.limits.success': c(['type', 'press:Enter'], ['S01', 'S02', 'S03', 'S21', 'S22', 'S23']),
		'montage.limits.failure': c(['type', 'press:Enter'], ['S01', 'S02', 'S03', 'S22', 'S23']),
		'montage.limits.cancel': c(['click', 'press:Enter'], ['S04', 'S06']),
		'montage.limits.save': c(['click', 'press:Enter'], ['S01', 'S06']),
		'modal.close': c(['click', 'press:Escape'], ['S05']),
		'modal.backdrop': c(['click'], ['S05']),
	},
});
