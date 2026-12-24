// Lines an engine writes about itself, never the page's, each measured on a bare page in that engine.
//
// WebKit (Playwright's Windows build): it refuses its own stylesheets under style-src 'self' (a <select>'s
// inner style, and the one Playwright adds for a screenshot; Chromium and Firefox none), and it words a request
// cut short (a read in flight when the page moves on) as one refused "due to access control checks". Every
// answer the walks' fake keel gives carries its CORS headers, a picture's too, so on keel's address and the
// media host's that line is the cut. It
// hands that line as a page error too, split at its first colon ("Fetch API cannot load https" and the rest).
// A host the fake does not serve, and a script's own throw, still read red.
//
// It words a cut read of a `blob:` address the same way: the page reads a picture it holds itself, and moves on
// before that is done. Only an address of the page's own origin is let pass (maps.onlyworlds.com, or the walks' own
// server), and that such a picture is really drawn is a check of its own in the walks (picture-b.mjs, `list`).

const STYLE = /^Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline'/;
const CUT = /(\/www\.onlyworlds\.com\/api|(?<!blob:https:\/)\/media\.onlyworlds\.com)\/.* due to access control checks/;
const CUT_BLOB = /^Cannot load blob:(https:\/\/maps\.onlyworlds\.com|http:\/\/(127\.0\.0\.1|localhost):\d+)\/[0-9a-f-]{36} due to access control checks/;

/** A console line that is the engine's own. */
export const engineOwn = (which, text) => which === 'webkit' && (STYLE.test(text) || CUT.test(text) || CUT_BLOB.test(text));

/** A page error that is the engine's cut-read line (a `blob:` one is whole only in the stack: the split loses a letter of its address). */
export const engineOwnError = (which, e) => which === 'webkit' && ((/^Fetch API cannot load/.test(String(e?.name)) && CUT.test(String(e?.message))) || CUT_BLOB.test(String(e?.stack)));
