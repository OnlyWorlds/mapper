import { describe, expect, it } from 'vitest';
import { alwaysDark } from './dark';

describe('the page in an app that is dark', () => {
  it('holds the rules for a dark computer always, those for a light one never, and leaves every other as it is', () => {
    const texts = ['(prefers-color-scheme: dark)', '(prefers-color-scheme: light)', '(max-width: 640px)', '(prefers-reduced-motion: reduce)'];
    const rules = [...texts.map((mediaText) => ({ media: { mediaText } })), { selectorText: 'body' }];
    alwaysDark([{ cssRules: rules }, { cssRules: [{ media: { mediaText: texts[0] } }] }] as unknown as CSSStyleSheet[]);
    expect(rules.map((r) => ('media' in r ? r.media.mediaText : null))).toEqual(['all', 'not all', texts[2], texts[3], null]);
  });
});
