import { describe, expect, it } from 'vitest';
import {
  accountHeadWords, keyHeadWords, newMapWords, offAskWords, SKETCH_ROW_WORDS, swapWords, TAKE_OFF_YES,
  droppedWords, endsSketchHold, namesSketch, isSignedInWriter, KEY_REFUSED_LINE, keyWords, PIN_REQUIRED_LINE, signedInPerson,
  clampDrop, clampMove, elementGoneWords, elsewhereWords, goneWords, isWriter, mapGoneWords, needsOwnPin, pinWallWords, refusalWords, leaveWords, stayDelta, formAsk, leftWords, placeSpot, roundXY, undoAllowed, UndoStack, UNDO_MAX, undoWords, withDrafts, mapNeedsPinWords, pinCancelledWords, PIN_ASK_LINE, PIN_OWNER_LABEL, PIN_PERSON_ASK_LINE, PIN_WRONG_LINE, STAYS_LINE, visibleMiddle, noLayoutsWriterWords,
} from './board';
import type { Slice } from './slice';
import { WorldStore } from './store';

describe('who gets the board: a pasted key, by /me', () => {
  const me = (scope: string, kind: string, role: string) => ({ scope, kind, role });
  it('the owner’s write key', () => expect(isWriter(me('write', 'owner', 'owner'))).toBe(true));
  it('a co-builder’s write key', () => expect(isWriter(me('write', 'person', 'co_builder'))).toBe(true));
  it('the owner’s read key (role owner, scope read): no board', () => expect(isWriter(me('read', 'owner', 'owner'))).toBe(false));
  it('a co-builder’s read key', () => expect(isWriter(me('read', 'person', 'co_builder'))).toBe(false));
  it('a contributor', () => expect(isWriter(me('write', 'person', 'contributor'))).toBe(false));
  it('a guest', () => expect(isWriter(me('write', 'person', 'guest'))).toBe(false));
  it('a player (a friend with no account)', () => expect(isWriter(me('write', 'player', 'guest'))).toBe(false));
  it('an AI seat, even a co-builder’s', () => expect(isWriter(me('write', 'agent', 'co_builder'))).toBe(false));
  it('the role spelled co-builder is not keel’s', () => expect(isWriter(me('write', 'person', 'co-builder'))).toBe(false));
  it('no answer', () => {
    expect(isWriter(null)).toBe(false);
    expect(isWriter(undefined)).toBe(false);
  });
  it('a person needs their own PIN; the owner does not always', () => {
    expect(needsOwnPin(me('write', 'person', 'co_builder'))).toBe(true);
    expect(needsOwnPin(me('write', 'owner', 'owner'))).toBe(false);
  });
});

describe('who gets the board: a sign-in, by the account’s world row', () => {
  it('the owner', () => expect(isSignedInWriter({ role: 'owner' })).toBe(true));
  it('the owner, whatever member_role says', () => expect(isSignedInWriter({ role: 'owner', member_role: 'guest' })).toBe(true));
  it('a co-builder', () => expect(isSignedInWriter({ role: 'collaborator', member_role: 'co_builder' })).toBe(true));
  it('a contributor: no board', () => expect(isSignedInWriter({ role: 'collaborator', member_role: 'contributor' })).toBe(false));
  it('a guest: no board', () => expect(isSignedInWriter({ role: 'collaborator', member_role: 'guest' })).toBe(false));
  it('a member with no role named: no board', () => expect(isSignedInWriter({ role: 'collaborator' })).toBe(false));
  it('a role keel does not spell (co-builder): no board', () => expect(isSignedInWriter({ role: 'collaborator', member_role: 'co-builder' })).toBe(false));
  it('a role no person holds (an AI seat’s, a player’s): no board', () => {
    expect(isSignedInWriter({ role: 'collaborator', member_role: 'agent' })).toBe(false);
    expect(isSignedInWriter({ role: 'collaborator', member_role: 'player' })).toBe(false);
  });
  it('no row (a world off the account’s list, read as the public): no board', () => {
    expect(isSignedInWriter(null)).toBe(false);
    expect(isSignedInWriter(undefined)).toBe(false);
  });
  it('a co-builder saves with their own PIN; the owner with the world’s', () => {
    expect(signedInPerson({ role: 'collaborator', member_role: 'co_builder' })).toBe(true);
    expect(signedInPerson({ role: 'owner' })).toBe(false);
    expect(signedInPerson({ role: 'collaborator', member_role: 'contributor' })).toBe(false);
  });
});

describe('a sign-in’s words', () => {
  it('no key made: refused, or no answer', () => {
    expect(keyWords('Ada', 'saved', 'refused')).toBe('Ada was not saved: OnlyWorlds did not make a key for saving in this world. Try again.');
    expect(keyWords('The map', 'made', 'lost')).toBe('The map was not made: OnlyWorlds could not be reached to make a key for saving. Check the connection and try again.');
  });
  it('changes dropped at a sign-out or an ending, with the contract’s last line', () => {
    expect(droppedWords(1, 'signed-out')).toBe('A change was not saved: you signed out before it was sent. Sign in again to keep placing.');
    expect(droppedWords(3, 'ended')).toBe('3 changes were not saved: the sign-in ended before they were sent. Sign in again to keep placing.');
  });
  it('a key keel no longer takes, a role changed, the sign-in ended first', () => {
    expect(refusalWords('Ada', 'saved', 'minted')).toBe(`Ada was not saved: ${KEY_REFUSED_LINE}`);
    expect(refusalWords('Ada', 'taken off', 'role')).toBe('Ada was not taken off: OnlyWorlds did not let this sign-in save it. Your role in this world may have changed.');
    expect(refusalWords('Ada', 'undone', 'ended')).toBe('Ada was not undone: the sign-in ended first. Sign in again to keep placing.');
  });
  it('the account with no PIN, in the contract’s words, and the one thing that brings the tools back', () =>
    expect(PIN_REQUIRED_LINE).toBe('Set a PIN on your OnlyWorlds account to save maps in worlds you help build. Once it is set, sign out here and sign in again.'));
});

describe('where a Pin lands', () => {
  const frame = { w: 2000, h: 2000 };
  it('rounds to whole map units', () => {
    expect(roundXY(10.4, 10.6)).toEqual([10, 11]);
    expect(roundXY(-0.4, 1999.5)).toEqual([-0, 2000]);
  });
  it('a drop left of or below the frame lands on its edge', () => {
    expect(clampDrop(-40, -3, frame)).toEqual([0, 0]);
    expect(clampDrop(2400, 2100.7, frame)).toEqual([2000, 2000]);
    expect(clampDrop(512.2, 700.8, frame)).toEqual([512, 701]);
  });
  it('a move inside the frame clamps to it', () => {
    expect(clampMove({ x: 100, y: 100 }, { x: -30, y: 2050 }, frame)).toEqual([0, 2000]);
  });
  it('a Pin already outside the frame moves by the delta, never jumps to an edge', () => {
    expect(clampMove({ x: 3500, y: 100 }, { x: 3510.4, y: 120 }, frame)).toEqual([3510, 120]);
    expect(clampMove({ x: -40, y: 100 }, { x: -35, y: 90 }, frame)).toEqual([-35, 90]);
  });
  it('each axis on its own: outside on x, inside on y', () => {
    expect(clampMove({ x: 3500, y: 1990 }, { x: 3520, y: 2030 }, frame)).toEqual([3520, 2000]);
  });
});

describe('Place without a drag', () => {
  const frame = { w: 2000, h: 2000 };
  it('the centre when nothing covers it', () => {
    expect(placeSpot({ x: 1000.4, y: 999.6 }, [], frame, 20)).toEqual([1000, 1000]);
  });
  it('steps right by a Pin’s diameter until it covers no other', () => {
    expect(placeSpot({ x: 1000, y: 1000 }, [{ x: 1000, y: 1000 }, { x: 1020, y: 1000 }], frame, 20)).toEqual([1040, 1000]);
  });
  it('wraps to the next row down, half a Pin inside the frame', () => {
    expect(placeSpot({ x: 1990, y: 1000 }, [{ x: 1990, y: 1000 }], frame, 20)).toEqual([10, 980]);
  });
  it('a centre outside the frame starts half a Pin inside its edge', () => {
    expect(placeSpot({ x: -500, y: 5000 }, [], frame, 20)).toEqual([10, 1990]);
  });
});

describe('Undo: ownSeq and the refusal', () => {
  it('sends only when the store’s seq is the board’s own last write', () => {
    expect(undoAllowed(52, 52)).toBe(true);
    expect(undoAllowed(53, 52)).toBe(false); // someone wrote since
    expect(undoAllowed(null, 52)).toBe(false);
    expect(undoAllowed(52, undefined)).toBe(false);
  });
  it('place, move, undo the move: the undo of the place sends the seq of the undo before it', () => {
    // A stack that kept the place's own seq (50) would send it after the move (51) and its undo (52).
    const own = new Map<string, number>();
    own.set('p', 50); // the place landed
    own.set('p', 51); // the move landed
    own.set('p', 52); // the move's undo landed
    expect(undoAllowed(52, own.get('p'))).toBe(true);
    expect(undoAllowed(52, 50)).toBe(false);
  });
  it('keeps at most 50, newest last; a Pin’s entries drop together', () => {
    const u = new UndoStack();
    for (let i = 0; i < UNDO_MAX + 5; i++) u.push({ act: 'move', pin: i % 2 ? 'a' : 'b', name: `n${i}`, from: { x: 0, y: 0 } });
    expect(u.size).toBe(UNDO_MAX);
    expect(u.top()?.name).toBe(`n${UNDO_MAX + 4}`);
    u.dropPin('a');
    expect(u.entries().every((e) => e.pin === 'b')).toBe(true);
  });
  it('words', () => {
    expect(undoWords({ act: 'move', name: 'Host C', from: { x: 1000, y: 2000 } })).toBe('Undo moving Host C back to 1000, 2000');
    expect(undoWords({ act: 'place', name: 'Ada' })).toBe('Undo placing Ada');
    expect(undoWords({ act: 'take off', name: 'Ada' })).toBe('Undo taking Ada off');
  });
});

describe('the PIN, one name per road', () => {
  it('an owner’s pasted key: the OnlyWorlds PIN of the world’s owner, if one is set', () => {
    expect(PIN_OWNER_LABEL).toBe('The OnlyWorlds PIN of the world’s owner, if one is set');
    expect(PIN_ASK_LINE).toBe('Type the OnlyWorlds PIN of the world’s owner to save changes.');
    expect(pinCancelledWords(false)).toBe('The changes waiting were not saved: saving them needs the OnlyWorlds PIN of the world’s owner.');
    expect(mapNeedsPinWords(false)).toBe('The map was not made: saving it needs the OnlyWorlds PIN of the world’s owner.');
  });
  it('signed in, or a co-builder’s key: your OnlyWorlds PIN', () => {
    expect(PIN_PERSON_ASK_LINE).toBe('Type your OnlyWorlds PIN to save changes in this world.');
    expect(pinCancelledWords(true)).toBe('The changes waiting were not saved: saving them needs your OnlyWorlds PIN.');
    expect(mapNeedsPinWords(true)).toBe('The map was not made: saving it needs your OnlyWorlds PIN.');
  });
  it('a wrong one says what to do', () => expect(PIN_WRONG_LINE).toBe('That PIN is not right. Type it again.'));
  it('a take off says its cost', () => expect(STAYS_LINE).toBe('The element stays in the world.'));
});

describe('Place’s steps stay half a Pin inside the plan', () => {
  it('twenty Places from the middle: each clear of the others, none on or past the edge', () => {
    const frame = { w: 2000, h: 2000 };
    const d = 70;
    const taken: { x: number; y: number }[] = [];
    for (let i = 0; i < 20; i++) taken.push((([x, y]) => ({ x, y }))(placeSpot({ x: 1000, y: 1000 }, taken, frame, d)));
    expect(taken.every((p) => p.x >= d / 2 && p.x <= frame.w - d / 2 && p.y >= d / 2 && p.y <= frame.h - d / 2)).toBe(true);
    expect(taken.every((p, i) => taken.every((q, j) => i === j || Math.hypot(p.x - q.x, p.y - q.y) >= d))).toBe(true);
  });
  it('a start on the edge is brought half a Pin inside', () => {
    expect(placeSpot({ x: 1000, y: 2000 }, [], { w: 2000, h: 2000 }, 70)).toEqual([1000, 1965]);
  });
});

describe('Place’s middle: the part of the plan in view', () => {
  // A phone: 390 wide; the bar to y 120, the sheet from y 420; the plan drawn from y 300 to 690.
  it('is the middle of the plan’s part above the sheet, not of the free part', () => {
    expect(visibleMiddle([0, 120, 390, 420], [0, 690, 390, 300], 10)).toEqual([195, 360]);
  });
  it('stays a Pin’s radius inside the plan', () => {
    expect(visibleMiddle([0, 120, 390, 305], [0, 690, 390, 300], 10)).toEqual([195, 310]);
  });
  it('is the plan’s own middle when none of it is in view', () => {
    expect(visibleMiddle([0, 0, 390, 200], [0, 690, 390, 300], 10)).toEqual([195, 495]);
  });
});

describe('the refusals’ words', () => {
  it('a 412 on a move', () => {
    expect(elsewhereWords('Ada')).toBe('Ada was changed somewhere else since this page read it (another tab, Atlas or someone else). It is shown as it is now; your change was not saved.');
  });
  it('a 412 on a take out', () => {
    expect(elsewhereWords('Ada', 'taken off')).toBe('Ada was changed somewhere else since this page read it (another tab, Atlas or someone else). It is shown as it is now; it was not taken off.');
  });
  it('a refused undo of a move', () => {
    expect(elsewhereWords('Ada', 'undone')).toBe('Ada was changed somewhere else since this page read it (another tab, Atlas or someone else). It is shown as it is now; it was not undone.');
  });
  it('a 404 or 410', () => expect(goneWords('Ada')).toBe('Ada is no longer on this map. Someone took it off somewhere else.'));
  it('invalid_link on the map and on the element', () => {
    expect(mapGoneWords('Ada')).toBe('Ada was not placed: this map is no longer in the world. Go back to the world’s maps.');
    expect(elementGoneWords('Ada')).toBe('Ada was not placed: it is no longer in the world.');
  });
  it('refusals say what did not happen and the one thing to do, never a status code', () => {
    expect(refusalWords('Ada', 'saved', 'key')).toBe('Ada was not saved: OnlyWorlds did not accept this key. Open the world again with a write key.');
    expect(refusalWords('Ada', 'taken off', 'server')).toBe('Ada was not taken off: OnlyWorlds could not answer. Try again.');
    expect(refusalWords('The map', 'made', 'change')).toBe('The map was not made: OnlyWorlds did not accept the change. Open the map again, then try once more.');
    expect(refusalWords('Ada', 'saved', 'version')).toBe('Ada was not saved: this page does not have its current version. Open the map again, then try once more.');
  });
  it('the PIN wall: after a write nothing was saved; at the key form nothing was being saved', () => {
    expect(pinWallWords(900)).toBe('OnlyWorlds is holding PIN checks on this account after too many wrong PINs. Nothing was saved. Try again in 15 minutes.');
    expect(pinWallWords(30, false)).toBe('OnlyWorlds is holding PIN checks on this account after too many wrong PINs. Try again in 30 s.');
  });
});

describe('leaving a world: the dialog says only what is true, by state', () => {
  const none = { inFlight: false, forPin: 0, queued: 0, unsettled: 0 };
  it('a write on the wire', () => expect(leaveWords({ ...none, inFlight: true })).toBe('A change is still saving: it finishes on its own.'));
  it('a write on the wire and two acts held for the PIN', () => {
    expect(leaveWords({ ...none, inFlight: true, forPin: 2 })).toBe('A change is still saving: it finishes on its own. 2 changes waiting for the PIN are not saved if you leave.');
  });
  it('one act held for the PIN', () => expect(leaveWords({ ...none, forPin: 1 })).toBe('A change waiting for the PIN is not saved if you leave.'));
  it('said for a Sign out', () => expect(leaveWords({ ...none, forPin: 1, queued: 2 }, 'sign out')).toBe('A change waiting for the PIN is not saved if you sign out. 2 changes waiting to be sent are not saved if you sign out.'));
  it('for a Sign out, says only what it drops: a write in flight is not its to say', () => expect(leaveWords({ ...none, inFlight: true, queued: 1 }, 'sign out')).toBe('A change waiting to be sent is not saved if you sign out.'));
  it('a writer’s empty Layouts says what makes one', () => {
    expect(noLayoutsWriterWords(true)).toBe('No layouts in this world yet. Save one in Atlas, or press Draw one now to see one here.');
    expect(noLayoutsWriterWords(false)).toBe('No layouts in this world yet. Save one in Atlas.');
  });
  it('acts waiting their turn', () => expect(leaveWords({ ...none, inFlight: true, queued: 3 })).toBe('A change is still saving: it finishes on its own. 3 changes waiting to be sent are not saved if you leave.'));
  it('a create not confirmed never says it goes on saving', () => {
    expect(leaveWords({ ...none, unsettled: 1 })).toBe('A change could not be confirmed: if it was saved, the map shows it when you open it again.');
  });
});

describe('after Leave, and New map’s ask', () => {
  it('what Leave dropped, where the board is drawn again', () => {
    expect(leftWords(1)).toBe('A change was not saved: you chose to leave before it was sent.');
    expect(leftWords(3)).toBe('3 changes were not saved: you chose to leave before they were sent.');
  });
  it('the form’s own ask first; else the board’s, whenever it comes', () => {
    expect(formAsk('own', 'board')).toEqual({ ask: 'own', own: true });
    expect(formAsk(null, 'board')).toEqual({ ask: 'board', own: false });
    expect(formAsk(null, null)).toBeNull();
  });
});

describe('Stay after Back or Forward: back to the entry drawn, never writing over one', () => {
  it('Back one entry: forward one', () => expect(stayDelta(3, 2)).toBe(1));
  it('Back twice while the dialog was open: forward two', () => expect(stayDelta(3, 1)).toBe(2));
  it('Forward one: back one', () => expect(stayDelta(1, 2)).toBe(-1));
  it('depths that cannot tell: no move (nothing written over either)', () => expect(stayDelta(0, 0)).toBeNull());
});

describe('the Pins being saved, drawn over the slice', () => {
  const MAP = 'm1';
  const base: Slice = { mapId: MAP, groundId: null, maps: [], pins: [{ id: 'p1', map: MAP, element_id: 'e1', x: 1, y: 1 }], markers: [], zones: [], bodies: [], pinned: ['e1'] };
  it('a place is added, a move replaces by id, another map’s draft is left out', () => {
    const store = new WorldStore();
    store.put('character', [{ id: 'e2', name: 'Ada' }]);
    const drafts = new Map([
      ['p1', { id: 'p1', map: MAP, element_id: 'e1', x: 50, y: 60 }],
      ['p2', { id: 'p2', map: MAP, element_id: 'e2', x: 5, y: 6 }],
      ['p3', { id: 'p3', map: 'other', element_id: 'e2', x: 5, y: 6 }],
    ]);
    const s = withDrafts(base, store, drafts);
    expect(s.pins.map((p) => [p.id, p.x])).toEqual([['p1', 50], ['p2', 5]]);
    expect(s.bodies.map((b) => b.id)).toEqual(['e2']);
    expect(s.pinned.sort()).toEqual(['e1', 'e2']);
  });
  it('no drafts: the slice as it was', () => {
    expect(withDrafts(base, new WorldStore(), new Map())).toBe(base);
  });
});

describe('the board’s words from a reader’s close walk', () => {
  it('(2) a write key’s head agrees with the note under it; a read key still reads', () => {
    expect(keyHeadWords({ scope: 'write', kind: 'owner', role: 'owner' }, true, 'owner')).toBe('Opened with your key and PIN, as the world’s owner.');
    expect(keyHeadWords({ scope: 'write', kind: 'owner', role: 'owner' }, false, 'owner')).toBe('Opened with your key, as the world’s owner.');
    expect(keyHeadWords({ scope: 'write', kind: 'person', role: 'co_builder' }, true, 'guest')).toBe('Opened with your key and PIN, as a co-builder.');
    expect(keyHeadWords({ scope: 'read', kind: 'owner', role: 'owner' }, false, 'owner')).toBe('Read with your key, as the world’s owner.');
    expect(keyHeadWords({ scope: 'write', kind: 'person', role: 'contributor' }, false, 'guest')).toBe('Read with your key, as this key reads it.');
    expect(keyHeadWords(null, false, 'guest')).toBe('Read with your key, as this key reads it.');
  });
  it('a signed-in writer says so; a reader keeps its line', () => {
    expect(accountHeadWords({ role: 'owner' }, 'yours')).toBe('Signed in, as the world’s owner.');
    expect(accountHeadWords({ role: 'member', member_role: 'co_builder' }, 'a member (co-builder)')).toBe('Signed in, as a co-builder.');
    expect(accountHeadWords({ role: 'member', member_role: 'contributor' }, 'a member (contributor)')).toBe('Read with your sign-in, as a member (contributor).');
    expect(accountHeadWords({ role: 'member' }, 'a member')).toBe('Read with your sign-in, as a member.');
  });
  it('(5) Take off asks once, naming what goes', () => {
    expect(offAskWords(['Ada'])).toBe('Take Ada off this map?');
    expect(offAskWords(['Ada'], false)).toBe('Take Ada off this map? This cannot be undone.');
    expect(offAskWords(['Ada', 'Ben'])).toBe('Take Ada and Ben off this map?');
    expect(offAskWords(['Ada', 'Ben', 'Cy'])).toBe('Take Ada, Ben and Cy off this map?');
    expect(TAKE_OFF_YES).toBe('Take off');
  });
  it('(11) New map says it makes a plan; (22) Swap shows the direction; (16) a sketch row says what it is', () => {
    expect(newMapWords(2000)).toBe('A plan 2000 by 2000, with no picture.');
    expect(swapWords('West Lighthouse', 'Crumblefields')).toBe('West Lighthouse → Crumblefields');
    expect(SKETCH_ROW_WORDS).toBe('Sketch element, not saved');
  });
  it('UndoStack removes the very entry named, wherever it stands, and nothing else', () => {
    const u = new UndoStack();
    const a = { act: 'place' as const, pin: 'p1', name: 'Ada' };
    const b = { act: 'place' as const, pin: 'p2', name: 'Ben' };
    const c = { act: 'move' as const, pin: 'p1', name: 'Ada', from: { x: 1, y: 2 } };
    u.push(a);
    u.push(b);
    u.push(c);
    expect(u.remove(b)).toBe(true);
    expect(u.entries()).toEqual([a, c]);
    expect(u.remove(b)).toBe(false);
    expect(u.remove({ ...a })).toBe(false);
    expect(u.entries()).toEqual([a, c]);
  });
  it('(5) UndoStack drops a link entry at either end, and only links', () => {
    const u = new UndoStack();
    u.push({ act: 'place', pin: 'p1', name: 'Ada' });
    u.push({ act: 'link', pin: 'el-ada', name: 'Ada', link: { type: 'character', field: 'birthplace', kind: 'single_link', other: 'el-h', otherName: 'H', old: null } });
    u.push({ act: 'link', pin: 'el-b', name: 'Ben', link: { type: 'character', field: 'friends', kind: 'multi_link', other: 'el-ada', otherName: 'Ada', old: null } });
    u.push({ act: 'link', pin: 'el-b', name: 'Ben', link: { type: 'character', field: 'birthplace', kind: 'single_link', other: 'el-h', otherName: 'H', old: null } });
    u.dropLinksOf('el-ada');
    expect(u.entries().map((e) => `${e.act}:${e.pin}`)).toEqual(['place:p1', 'link:el-b']);
  });
});

describe('a sketch element’s keys', () => {
  it('Enter names it, but never the Enter that ends an input method’s composition', () => {
    expect(namesSketch({ key: 'Enter' })).toBe(true);
    expect(namesSketch({ key: 'Enter', isComposing: true })).toBe(false);
    expect(namesSketch({ key: 'Enter', keyCode: 229 })).toBe(false);
    expect(namesSketch({ key: 'a' })).toBe(false);
  });
  it('a just-made sketch’s hold on Backspace ends at any other press, not at a repeat or a modifier alone', () => {
    expect(endsSketchHold({ key: 'a' })).toBe(true);
    expect(endsSketchHold({ key: 'ArrowLeft' })).toBe(true);
    expect(endsSketchHold({ key: 'Backspace' })).toBe(false);
    expect(endsSketchHold({ key: 'a', repeat: true })).toBe(false);
    for (const key of ['Shift', 'Control', 'Alt', 'Meta']) expect(endsSketchHold({ key })).toBe(false);
  });
});
