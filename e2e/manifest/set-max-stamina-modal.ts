// SC-393: SetMaxStaminaModal (src/views/SetMaxStaminaModal.ts), opened by the "Set max Stamina" button of a "Stamina not set" row
// in the initiative tracker (`init.setmax`, a hero's row or a creature's detail row). It asks for one whole number above 0 (Set stays
// disabled until the box holds one) and writes `max_stamina:` onto that entry. Never opened on load. `rows` cite the SC-393
// scenarios in e2e/specs/initiative/stamina-not-set.e2e.ts: U01 the row, U02 Set, U03 Cancel, U04 Enter, U05 the keyboard.
import { c, surface } from './surface';

export default surface('set-max-stamina-modal', {
	reach: [{ host: 'initiative', control: 'init.setmax', ...c(['click'], ['U01', 'U02']) }],
	controls: {
		'init.setmax.input': c(['type', 'press:Enter'], ['U02', 'U04']),
		'init.setmax.cancel': c(['click'], ['U03']),
		'init.setmax.confirm': c(['click'], ['U02']),
	},
});
