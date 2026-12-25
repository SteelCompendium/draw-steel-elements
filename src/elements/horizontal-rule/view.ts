// Plan 09 Task 1 (D2 §3.1) — HorizontalRuleView on the kit divider.
//
// onMount renders the kit `divider` (axis "h", ornament ◆): the `.dse-hr` + fade lines +
// diamond DOM Plan 08 already ships CSS for (--dse-rule / --dse-rule-fade — Legacy maps
// them to today's values, so no visual change). It replaced the legacy
// Common/horizontalRuleProcessor builder, deleted in Plan 09 Task 10.
import { divider } from '@/framework/kit';
import { ElementView } from '@/framework/view';

export class HorizontalRuleView extends ElementView<void> {
	protected onMount(root: HTMLElement): void {
		divider(root, { axis: 'h', ornament: true }, this);
	}
}
