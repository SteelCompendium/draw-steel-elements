// visual-harness/emoji-font.pin.mjs — #323 (the committed pin for the emoji font).
//
// `npm run shots` draws the feature-block ⭐ / ❇ icons (and any other emoji in a fixture) with
// Noto Color Emoji. The font is 10-11 MB, so it is NOT committed: `emoji-font.mjs` fetches this
// one release file into the gitignored `dist/emoji-font/` on first use, verifies it against the
// sha256 below, and the harness fontconfig (`hermetic-fonts.mjs`) then lists that directory.
// Same pattern as `obsidian-app-css.pin.mjs` (pinned URL + hash, cache, loud on a mismatch).
//
// WHY v2.047. The Ubuntu `fonts-noto-color-emoji` 2.047 package the maintainer's baseline images
// were made with ships a file (11,085,148 bytes, sha256 0f03293e…) that is not byte-identical to
// ANY upstream tag's `fonts/NotoColorEmoji.ttf` (checked: v2.028 … v2.051). Of the candidates,
// upstream v2.047 is the one that draws the same pixels: all 10 `featureblock*--steel-dark/light.png`
// were byte-identical to the pre-change shots with it, and not with v2.048 or v2.051 (different
// artwork) nor v2.034-v2.042.
//
// `source` is a TAG of github.com/googlefonts/noto-emoji (never a branch), and the hash is the
// real guard: whatever the URL serves, only these bytes are used. Changing the pin changes
// emoji pixels (10 non-frozen `featureblock*--steel-dark/light.png`; no frozen print capture
// draws an emoji), so bump it deliberately and re-run `npm run shots` to look at them.
export const EMOJI_FONT_PIN = Object.freeze({
	family: 'Noto Color Emoji',
	file: 'NotoColorEmoji.ttf',
	release: 'v2.047',
	source: 'https://raw.githubusercontent.com/googlefonts/noto-emoji/v2.047/fonts/NotoColorEmoji.ttf',
	sha256: '39ee3c587e10e89669b9ff32703261d10d5f9c4dd5ad147b6b5a1c5200591817',
	bytes: 10_643_852,
	licence: 'SIL Open Font License 1.1',
});
