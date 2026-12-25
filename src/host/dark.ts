// The app around the page is dark whatever the computer is set to, so there the page is dark too: the rules the
// style sheet keeps for a dark computer hold always, and those for a light one never. The colours stand in the
// sheet alone, and the canvas and the 3D view, which read them off the page, follow.

const HOLDS: Record<string, string> = { '(prefers-color-scheme: dark)': 'all', '(prefers-color-scheme: light)': 'not all' };

export function alwaysDark(sheets: Iterable<CSSStyleSheet>): void {
  for (const sheet of sheets) {
    for (const rule of sheet.cssRules) {
      const { media } = rule as Partial<CSSMediaRule>;
      if (media && Object.hasOwn(HOLDS, media.mediaText)) media.mediaText = HOLDS[media.mediaText];
    }
  }
}
