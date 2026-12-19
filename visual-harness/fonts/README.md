# Vendored fonts for the shots harness

`npm run shots` (`visual-harness/shoot.mjs`) starts Chromium with **its own fontconfig**: these
font files and `fonts.conf.in`, nothing from the host. That is what makes the frozen print PNGs
(`*--steel-print.png`, `*--steel-realprint.png`) byte-identical on a maintainer's machine, on a
contributor's, and on GitHub's runner. See `../hermetic-fonts.mjs` for the code and
`../freeze/` for the byte check built on top of it.

## Why this exists

Chromium on Linux draws every non-web font through its bundled fontconfig, and that reads the
**host** configuration. Measured on the same tree (#323): the runner's subpixel setting
(`rgba=rgb`) moved every screen-media text glyph, and the choice of system fonts (`system-ui` ->
DejaVu Sans; Obsidian's print stack ends in `'Arial'`) moved the rest, so only 134 of the 280
baseline hashes matched on GitHub. With this config both sides render the same bytes.

## What the config pins

- **One font directory**: this one. No `/usr/share/fonts`, `~/.fonts`, `~/.local/share/fonts`,
  and no include of `/etc/fonts/conf.d`.
- **Rendering**: grayscale antialiasing, slight hinting, `rgba` none, default LCD filter (the
  values the maintainer's machine resolved when the baseline was made).
- **Names**: `sans-serif`/`system-ui`/any unknown family -> DejaVu Sans, `serif` -> DejaVu Serif,
  `monospace` -> DejaVu Sans Mono, `Arial`/`Helvetica` -> Liberation Sans.
- `shoot.mjs` writes the effective config (absolute `<dir>`, a cache dir) to
  `visual-harness/dist/fonts.conf` (gitignored) at every start, and **passes it as the browser's
  whole environment**: a `FONTCONFIG_FILE` exported by the caller is ignored.
- Before launching, `shoot.mjs` hashes every font file here against `SHA256SUMS`. A missing,
  altered or unlisted font file makes the run **fail** (exit 1) rather than render with a
  substitute. Check by hand: `cd visual-harness/fonts && sha256sum -c SHA256SUMS`.

macOS and Windows: Chromium has no fontconfig there, so none of this applies, the start-up line
says `NOT PORTABLE`, and the PNG bytes cannot match the Linux baseline. Use the Linux CI result
for the freeze check.

## The files

Copied from Ubuntu's packages (the same builds a stock Ubuntu runner carries), not from the
upstream tarballs: the upstream release files are not byte-identical to the distro's builds
(different sha256), and the distro builds are what the baseline hashes were made with. Total
4,748,080 bytes. Only the faces the fixtures' text actually uses are vendored (found with CDP
`CSS.getPlatformFontsForNode` over every fixture page: DejaVu Sans Regular/Bold/Oblique, DejaVu
Sans Mono Regular/Bold, and Liberation Sans Regular/Bold/Italic), plus DejaVu Serif so that the
`serif` generic resolves like it does on a normal machine. Bold-oblique and mono-oblique faces are
not vendored; a fixture that needs them would get a synthesised slant, identically everywhere.

| File | Family | Version | Package / source | sha256 | Licence |
|---|---|---|---|---|---|
| `DejaVuSans.ttf` | DejaVu Sans | 2.37 | Ubuntu `fonts-dejavu-core` 2.37-2build1 | `690243adfefe0ce154b547db6205794bd30ac4277275179517a90994f4980648` | Bitstream Vera + public-domain DejaVu changes |
| `DejaVuSans-Bold.ttf` | DejaVu Sans Bold | 2.37 | `fonts-dejavu-core` | `d1c3ff99f1e1ce1827a33efd4dad81f40babda06bff9e43bd7591c86662a287b` | same |
| `DejaVuSans-Oblique.ttf` | DejaVu Sans Oblique | 2.37 | Ubuntu `fonts-dejavu-extra` 2.37-2build1 | `407e832b067328af32a4941b1fc96be1affb88a2727cb8a95c752c310018217a` | same |
| `DejaVuSansMono.ttf` | DejaVu Sans Mono | 2.37 | `fonts-dejavu-core` | `39c29931201f08dd89fdba4129c76288e6baeecf7c94fe4f6a757f2b50718b1b` | same |
| `DejaVuSansMono-Bold.ttf` | DejaVu Sans Mono Bold | 2.37 | `fonts-dejavu-core` | `f8aa70b5d4210d77624f5b5b5cf094fadf9fd019caf5b528fa5af42fc4ac43a5` | same |
| `DejaVuSerif.ttf` | DejaVu Serif | 2.37 | `fonts-dejavu-core` | `3731a19f2b50d86d81dd1a1effcd81492ed1fa44f6ea904792dd98fdae9b3dfe` | same |
| `DejaVuSerif-Bold.ttf` | DejaVu Serif Bold | 2.37 | `fonts-dejavu-core` | `f81ce497906182460f9a4beb89bec7c1265af2182f8110c25821dfc88486942e` | same |
| `LiberationSans-Regular.ttf` | Liberation Sans | 2.1.5 | Ubuntu `fonts-liberation2` 2.1.5-1 | `8d91388f1d3604b3b8ae0e3ee2d140e50cd6122f9214514f4aca772540a4076d` | SIL OFL 1.1 |
| `LiberationSans-Bold.ttf` | Liberation Sans Bold | 2.1.5 | `fonts-liberation2` | `ba0e0dc3f7aca5b0afbc31e800531ee43be3aa79ae35b2ef1f6470a9547765c4` | same |
| `LiberationSans-Italic.ttf` | Liberation Sans Italic | 2.1.5 | `fonts-liberation2` | `01f559e5c501d3d5777647c6a92b3ff37a4523bcf4f3b6e97ae052af567618b1` | same |

Upstream: DejaVu <https://github.com/dejavu-fonts/dejavu-fonts> (release `version_2_37`);
Liberation <https://github.com/liberationfonts/liberation-fonts> (release `2.1.5`). Licence texts
(the Debian copyright files, which carry the full licences): `LICENSE-DejaVu.txt`,
`LICENSE-Liberation.txt`. `SHA256SUMS` is the machine-checked copy of the hash column.

No proprietary fonts. Noto Color Emoji is **not** vendored (11 MB): no fixture draws an emoji.

## Changing the set

Adding, removing or replacing a font file changes pixels, so it is a **rebaseline event** for the
freeze check (`../freeze/baseline.sha256`), which needs the maintainer's explicit approval. Update
this table, `SHA256SUMS` and the licence file in the same commit.
