// A real mouse wheel notch for the specs (chromedriver -> CDP Input.dispatchMouseEvent), never a synthetic WheelEvent.
import { browser } from '@wdio/globals';
import type { ChainablePromiseElement } from 'webdriverio';
import { dse } from './dse';

/** One wheel notch with the pointer over `target`, then two frames for the page to act on it. Positive `deltaY` is down. */
export async function wheelOver(target: ChainablePromiseElement, deltaY: number): Promise<void> {
	await browser.action('wheel').scroll({ origin: await target.getElement(), deltaX: 0, deltaY, duration: 0 }).perform();
	await dse.page('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
}
