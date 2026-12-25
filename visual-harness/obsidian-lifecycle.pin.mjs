// visual-harness/obsidian-lifecycle.pin.mjs — GitHub #323 (and #199).
//
// THE pin for the Obsidian that `npm run obsidian-lifecycle` launches by default, read by the harness
// and by the `lifecycle-part` job in .github/workflows/plugin-ci.yml (cache key + download), so a
// contributor and CI run the same Obsidian. obsidian-lifecycle.mjs fetches exactly these two files
// through obsidian-launcher (the package e2e already uses) into the same cache dir e2e uses.
//
// Why 1.15.1: it is the newest PUBLIC Obsidian (desktop-releases.json `latestVersion`). 1.16.x is an
// Insiders build: obsidian-launcher refuses it without a paid login, and a fork pull request gets no
// secrets, so it cannot be "the same version for everyone". Installer 1.15.1 is Electron 43 / Chrome 150.
// The installer must not be newer than the app, and obsidian-launcher's own default installer for an app
// is the EARLIEST one (1.5.8), so the installer is always named here.
//
// The e2e suite keeps its own pin (`const PINNED` in e2e/run.mjs, 1.14.4): its measured numbers
// (counts, coverage pairs) are on 1.14.4 and moving it is a full-e2e measurement of its own. The two
// pins are separate on purpose until someone measures e2e on this one.
//
// ON A BUMP: change the two numbers (the CI cache key follows them), run all seven parts
// (`npm run obsidian-lifecycle -- --part=N/7`, N = 1..7) and confirm 66/66, and update the numbers in
// the dse-verify skill. `--obsidian=installed` still runs whatever Obsidian is installed on the machine.
// Two more things read this pin:
//  - `npm run shots` compares its copy of Obsidian's button CSS with the APP version named here (the
//    button host-copy pin; the `shots-freeze` job, step "Fetch the pinned Obsidian app asar", downloads
//    it into ~/.config/obsidian), so on a bump also run a full `DSE_SHOTS_STRICT=1 npm run shots` with
//    that asar fetched and expect `host-copy pin OK`; a changed app.css can print HOST COPY DRIFTED and
//    turn that job red for a reason the seven lifecycle parts never show.
//  - app and installer versions must stay EQUAL. A truncated cached app asar is not detected (only the
//    version it reports is checked): Obsidian then falls back to the app bundled inside the installer without
//    a word, which is harmless only while that bundled app is the same version as the pinned one.
export const LIFECYCLE_OBSIDIAN = Object.freeze({ app: '1.15.1', installer: '1.15.1' });
