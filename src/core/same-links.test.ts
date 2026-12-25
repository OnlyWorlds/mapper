import { describe, expect, it } from 'vitest';
import { A, C, id, world } from './fixture';
import { sameLinks } from './same-links';
import type { Row } from './types';

const bodies = (change: (b: Row[]) => Row[] = (b) => b) => change(world().bodies);
const on = (id: string, more: object) => (b: Row[]) => b.map((r) => (r.id === id ? { ...r, ...more } : r));

describe('the same elements and links', () => {
  it('whatever words changed, and in whatever order they were read', () => {
    expect(sameLinks(bodies(), bodies((b) => on(A, { name: 'Akra the old', description: 'x' })(b).reverse()), 'owner')).toBe(true);
  });
  it('not with an element more or fewer, a link more or fewer, or one hidden', () => {
    expect(sameLinks(bodies(), bodies((b) => b.slice(1)), 'owner')).toBe(false);
    // One that is linked to nothing, too.
    expect(sameLinks(bodies(), bodies((b) => [...b, { id: id(90), type: 'location', name: 'Lone' }]), 'owner')).toBe(false);
    expect(sameLinks(bodies(), bodies(on(C, { parent_location: null })), 'owner')).toBe(false);
    expect(sameLinks(bodies(), bodies(on(C, { partner: A })), 'owner')).toBe(false);
    expect(sameLinks(bodies(), bodies(on(C, { hidden: true })), 'owner')).toBe(false);
  });
});
