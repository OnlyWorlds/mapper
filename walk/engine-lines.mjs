// Lines an engine writes about itself, never the page's, each measured on a bare page in that engine.
//
// WebKit (Playwright's Windows build): it refuses its own stylesheets under style-src 'self' (a <select>'s
// inner style, and the one Playwright adds for a screenshot; Chromium and Firefox none), and it words a request
// cut short (a read in flight when the page moves on) as one refused "due to access control checks". Every
// answer the walks' fake keel gives carries its CORS headers, so on keel's address that line is the cut. It
// hands that line as a page error too, split at its first colon ("Fetch API cannot load https" and the rest).
// A host the fake does not serve, and a script's own throw, still read red.

const STYLE = /^Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline'/;
const CUT = /\/www\.onlyworlds\.com\/api\/.* due to access control checks/;

/** A console line that is the engine's own. */
export const engineOwn = (which, text) => which === 'webkit' && (STYLE.test(text) || CUT.test(text));

/** A page error that is the engine's cut-read line. */
export const engineOwnError = (which, e) => which === 'webkit' && /^Fetch API cannot load/.test(String(e?.name)) && CUT.test(String(e?.message));
