import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOLD_MS, makeModes, type ModeHost } from './modes';

/** A host that writes down what the mode asks of it; a Pin lies under every press unless `pin` is null. */
function host(pin: string | null = 'pin:a') {
  const log: string[] = [];
  const h: ModeHost = {
    pan: (dx, dy) => void log.push(`pan ${dx},${dy}`),
    press: () => void log.push('press'),
    gestureEnded: () => void log.push('ended'),
    grab: () => pin,
    lift: (id) => void log.push(`lift ${id}`),
    dragPin: (id, x, y) => void log.push(`drag ${id} ${x},${y}`),
    dropPin: (id, x, y) => void log.push(`drop ${id} ${x},${y}`),
    dragCancel: (id) => void log.push(`let go ${id}`),
  };
  return { h, log };
}
const at = (x: number, y: number, pointerType = 'touch') => ({ clientX: x, clientY: y, button: 0, pointerType, timeStamp: 0 }) as PointerEvent;

describe('a drag that begins on a Pin', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('by a finger that moves at once pans the map, and the Pin stays', () => {
    const { h, log } = host();
    const look = makeModes().look;
    look.down(h, at(10, 10));
    look.move(h, at(30, 10));
    vi.advanceTimersByTime(HOLD_MS * 2);
    look.move(h, at(40, 10));
    look.up(h, at(40, 10));
    expect(log).toEqual(['pan 20,0', 'pan 10,0', 'ended']);
  });

  it('by a finger held still first takes the Pin along', () => {
    const { h, log } = host();
    const look = makeModes().look;
    look.down(h, at(10, 10));
    look.move(h, at(12, 10)); // a finger is never quite still
    vi.advanceTimersByTime(HOLD_MS);
    look.move(h, at(40, 10));
    look.up(h, at(50, 10));
    expect(log).toEqual(['lift pin:a', 'drag pin:a 40,10', 'drop pin:a 50,10']);
  });

  it('by a mouse or a pen takes the Pin at once', () => {
    for (const kind of ['mouse', 'pen']) {
      const { h, log } = host();
      const look = makeModes().look;
      look.down(h, at(10, 10, kind));
      look.move(h, at(40, 10, kind));
      look.up(h, at(50, 10, kind));
      expect(log, kind).toEqual(['drag pin:a 40,10', 'drop pin:a 50,10']);
    }
  });

  it('a finger held and lifted where it was is a press, and the Pin is let go first', () => {
    const { h, log } = host();
    const look = makeModes().look;
    look.down(h, at(10, 10));
    vi.advanceTimersByTime(HOLD_MS);
    look.up(h, at(10, 10));
    expect(log).toEqual(['lift pin:a', 'let go pin:a', 'press']);
  });

  it('a second finger lets a lifted Pin go, and one that came before the hold leaves nothing to come', () => {
    const { h, log } = host();
    const look = makeModes().look;
    look.down(h, at(10, 10));
    vi.advanceTimersByTime(HOLD_MS);
    look.cancel(h);
    look.down(h, at(10, 10));
    look.cancel(h);
    vi.advanceTimersByTime(HOLD_MS * 2);
    expect(log).toEqual(['lift pin:a', 'let go pin:a']);
  });

  it('a finger held on the bare map still pans after', () => {
    const { h, log } = host(null);
    const look = makeModes().look;
    look.down(h, at(10, 10));
    vi.advanceTimersByTime(HOLD_MS);
    look.move(h, at(30, 10));
    look.up(h, at(30, 10));
    expect(log).toEqual(['pan 20,0', 'ended']);
  });
});
