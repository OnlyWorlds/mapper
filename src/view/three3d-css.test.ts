import { describe, expect, it } from 'vitest';
import { css } from './three3d';

describe('css: a theme colour as three.js takes it', () => {
  it('reads a hex with its alpha apart (#rrggbbaa, #rgba), never as three\'s default', () => {
    const a = css('#28344e6b');
    expect(a.color.getHexString()).toBe('28344e');
    expect(a.alpha).toBeCloseTo(0x6b / 255, 5);
    const b = css('#f008');
    expect(b.color.getHexString()).toBe('ff0000');
    expect(b.alpha).toBeCloseTo(0x88 / 255, 5);
  });
  it('keeps the forms it read before', () => {
    expect(css('#28344e').color.getHexString()).toBe('28344e');
    expect(css('#28344e').alpha).toBe(1);
    const r = css('rgba(40, 52, 78, 0.5)');
    expect(r.color.getHexString()).toBe('28344e');
    expect(r.alpha).toBe(0.5);
  });
});
