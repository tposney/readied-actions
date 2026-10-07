// Unit tests for the pure rules. Run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityReach, hostile, matches, needsConfirm } from '../scripts/logic.mjs';

const melee = (reach) => ({ type: 'attack', attack: { type: { value: 'melee' } }, range: { reach } });

test('a melee attack reaches its reach, 5 ft by default', () => {
    assert.deepEqual(activityReach(melee(10)), { distance: 10, long: null, source: 'Reach' });
    assert.equal(activityReach(melee(null)).distance, 5);
});

test('a ranged weapon reaches its normal range and reports its long range', () => {
    const bow = { type: 'attack', attack: { type: { value: 'ranged' } }, range: { value: 80, long: 320, units: 'ft' } };
    assert.deepEqual(activityReach(bow), { distance: 80, long: 320, source: 'Range' });
});

test('touch is reach or 5 ft; a self-centred area is its size', () => {
    assert.deepEqual(activityReach({ type: 'heal', range: { units: 'touch' } }), { distance: 5, long: null, source: 'Touch' });
    assert.deepEqual(activityReach({ type: 'save', range: { units: 'self' }, target: { template: { size: 15 } } }), { distance: 15, long: null, source: 'Area' });
});

test('no activity, or one without a range, falls back to a default', () => {
    assert.equal(activityReach(null).source, 'Default');
    assert.deepEqual(activityReach({ type: 'utility', range: {} }), { distance: 30, long: null, source: 'Default' });
    assert.equal(activityReach({ type: 'save', range: { units: 'self' }, target: {} }).distance, 5);
});

const tok = (uuid, disposition, actor = uuid) => ({ uuid, disposition, actor });

test('hostility is opposite dispositions; a neutral readier treats anyone non-neutral as hostile', () => {
    assert.equal(hostile(tok('a', 1), tok('b', -1)), true);
    assert.equal(hostile(tok('a', 1), tok('b', 1)), false);
    assert.equal(hostile(tok('a', 1), tok('b', 0)), false);
    assert.equal(hostile(tok('a', 0), tok('b', 1)), true);
    assert.equal(hostile(tok('a', 0), tok('b', 0)), false);
});

test('"who" matches hostile, any, ally and the chosen target, never the readier itself', () => {
    const me = tok('me', 1), orc = tok('orc', -1), friend = tok('friend', 1);
    assert.equal(matches({ who: 'hostile' }, me, orc), true);
    assert.equal(matches({ who: 'hostile' }, me, friend), false);
    assert.equal(matches({ who: 'ally' }, me, friend), true);
    assert.equal(matches({ who: 'ally' }, me, orc), false);
    assert.equal(matches({ who: 'any' }, me, friend), true);
    assert.equal(matches({ who: 'target', targetUuid: 'orc' }, me, orc), true);
    assert.equal(matches({ who: 'target', targetUuid: 'orc' }, me, friend), false);
    assert.equal(matches({ who: 'any' }, me, me), false);
    assert.equal(matches({ who: 'any' }, me, tok('copy', 1, 'me')), false);   // another token of the same actor
    assert.equal(matches({ who: 'any' }, me, null), false);
});

test('target confirmation: always, never, or only when the trigger is not hostile', () => {
    const me = tok('me', 1);
    assert.equal(needsConfirm({ confirm: 'always' }, me, tok('orc', -1)), true);
    assert.equal(needsConfirm({ confirm: 'never' }, me, tok('friend', 1)), false);
    assert.equal(needsConfirm({ confirm: 'unlessHostile' }, me, tok('orc', -1)), false);
    assert.equal(needsConfirm({ confirm: 'unlessHostile' }, me, tok('friend', 1)), true);
    assert.equal(needsConfirm({ confirm: 'unlessHostile' }, me, null), true);
});
