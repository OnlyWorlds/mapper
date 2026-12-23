import { describe, expect, it } from 'vitest';
import { putBackBody, readsAs } from './put-back';
import { withoutUnknown } from './rows';

const pin = {
  id: 'p1', type: 'pin', name: 'Ben', description: 'By the well', supertype: null, map: 'm1', element_type: 'character', element_id: 'c1', x: 500, y: 600, z: 3,
  x_note: { by: 'hand' }, atlas_color: '#aa3300', change_seq: 812, created_by: 'mem-1', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z', world: 'w', doors: [],
};

describe('a Pin put back as it was', () => {
  it('keeps its id, its fields and its extension keys, and sends nothing keel keeps by itself', () => {
    expect(putBackBody(pin)).toEqual({ id: 'p1', name: 'Ben', description: 'By the well', supertype: null, map: 'm1', element_type: 'character', element_id: 'c1', x: 500, y: 600, z: 3, x_note: { by: 'hand' }, atlas_color: '#aa3300' });
  });

  it('keeps the hidden mark, and says nothing of it on a Pin without one', () => {
    expect(putBackBody({ ...pin, hidden: true })?.hidden).toBe(true);
    expect(putBackBody({ ...pin, hidden: false })).not.toHaveProperty('hidden');
  });

  it('sends the map as an id when it was served whole, and a name always', () => {
    expect(putBackBody({ id: 'p1', map: { id: 'm1', name: 'Isle' } })).toEqual({ id: 'p1', name: '', map: 'm1' });
  });

  it('keeps a field this page does not know, and can be asked again without it', () => {
    const body = putBackBody({ ...pin, mood: 'calm' })!;
    expect(body.mood).toBe('calm');
    expect(withoutUnknown('pin', body, 'mood')).toEqual(putBackBody(pin));
    for (const known of ['x', 'x_note', 'id', 'elsewhere', null]) expect(withoutUnknown('pin', body, known)).toBeNull();
  });

  it('gives nothing for a Pin not served whole', () => {
    expect(putBackBody({ ...pin, known_of: true })).toBeNull();
    expect(putBackBody({ ...pin, x_served_trimmed: ['characters'] })).toBeNull();
  });

  it('tells the Pin as put back from one another hand made or changed', () => {
    const body = putBackBody(pin)!;
    expect(readsAs({ ...pin, change_seq: 900, supertype: '' }, body)).toBe(true);
    expect(readsAs({ ...pin, x: 1 }, body)).toBe(false);
  });
});
