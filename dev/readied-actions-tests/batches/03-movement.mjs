import { doc, activity, readied, regions, sandbox, testMessage, findDialog, clickIn, readyFor, startMove, midiActive, wait } from '../helpers.mjs';

// actor1 stands at (3600, 1800); Orc1 starts four squares left at (3200, 1900); actor2 two squares below.
export function registerMovementTests(quench) {
    quench.registerBatch('quench.readied-actions.movement', (context) => {
        const { describe, it, beforeEach, afterEach, assert } = context;
        describe('3. Movement Trigger Tests', function () {
            let sb;
            beforeEach(async function () { sb = sandbox(); await sb.setup(); });
            afterEach(async function () { this.timeout(60000); await sb.restore(); });

            it('3.1 a hostile coming into reach is stopped at the edge and the readier is asked', async function () {
                await testMessage('3.1', 'a hostile coming into reach is stopped at the edge and the readier is asked');
                this.timeout(30000);
                const eff = await readyFor('actor1', 'Longsword', { trigger: 'enter', distance: 5 });
                const orc = doc('Orc1');
                const moving = startMove('Orc1', 3500, 1800);
                const prompt = await findDialog('.readied-prompt');
                assert.ok(prompt, 'prompt shown');
                // midi-next splits the move at the edge (its first part done); core's region pauses it
                // midi-next stops it in the first space within the distance (here its destination); the region at its edge
                if (eff.flags['readied-actions'].readied.midiWatched) assert.isAtMost(orc.x, 3500, 'stopped in the first space within 5 ft');
                else {
                    assert.equal(orc.movement.state, 'paused', 'movement paused');
                    assert.isBelow(orc.x, 3500, 'stopped at the edge, short of the destination');
                }
                assert.include(prompt.element.textContent, 'Orc1 has come within 5 ft');
                assert.notOk(prompt.element.querySelector('.readied-targets'), 'no target picker for a hostile');
                await clickIn('.readied-prompt', 'hold');
                await moving;
                await orc.object?.movementAnimationPromise;
                assert.deepEqual([orc.x, orc.y], [3500, 1800], 'movement finished after Hold');
                assert.ok(readied('actor1'), 'still readied after Hold');
            });

            it('3.2 releasing attacks the creature that came into reach and spends the reaction', async function () {
                await testMessage('3.2', 'releasing attacks the creature that came into reach and spends the reaction');
                this.timeout(40000);
                if (!midiActive()) this.skip();
                const actor = doc('actor1').actor;
                await readyFor('actor1', 'Longsword', { trigger: 'enter', distance: 5 });
                const moving = startMove('Orc1', 3500, 1800);
                assert.isTrue(await clickIn('.readied-prompt', 'release'), 'released');
                await moving;
                await wait(2500);
                const workflow = [...MidiQOL.Workflow.workflows.values()].at(-1);
                assert.equal(workflow.item.name, 'Longsword');
                assert.deepEqual([...workflow.targets].map(t => t.name), ['Orc1']);
                assert.isTrue(MidiQOL.hasUsedReaction(actor), 'reaction spent');
                assert.notOk(readied('actor1'));
                assert.lengthOf(regions(), 0);
                assert.deepEqual([doc('Orc1').x, doc('Orc1').y], [3500, 1800], 'movement finished');
            });

            it('3.3 an ally triggering "any creature" gets the target picker', async function () {
                await testMessage('3.3', 'an ally triggering "any creature" gets the target picker');
                this.timeout(30000);
                if (!activity('actor1', 'Cure Wounds')) this.skip();
                await readyFor('actor1', 'Cure Wounds', { trigger: 'enter', distance: 5, who: 'any' });
                const moving = startMove('actor2', 3500, 1900);
                const prompt = await findDialog('.readied-prompt');
                assert.ok(prompt?.element.querySelector('.readied-targets'), 'picker shown');
                const checked = prompt.element.querySelector('input[name=target]:checked');
                assert.equal(checked.value, doc('actor2').uuid, 'the trigger creature is pre-selected');
                assert.ok(prompt.element.querySelector('.readied-friend'), 'party members are flagged');
                await clickIn('.readied-prompt', 'hold');
                await moving;
            });

            it('3.4 a creature already in reach, or a hostile when only allies count, does not trigger', async function () {
                await testMessage('3.4', 'a creature already in reach, or a hostile when only allies count, does not trigger');
                this.timeout(30000);
                await readyFor('actor1', 'Longsword', { trigger: 'enter', distance: 5, who: 'ally' });
                await startMove('Orc1', 3500, 1800);
                assert.notOk(await findDialog('.readied-prompt', { timeout: 2000 }), 'no prompt');
                assert.ok(readied('actor1'));
            });

            it('3.5 leaving reach triggers a "leaves" readied action', async function () {
                await testMessage('3.5', 'leaving reach triggers a "leaves" readied action');
                this.timeout(30000);
                // Orc2 starts adjacent, below actor1; it steps left, crossing no one
                await readyFor('actor1', 'Longsword', { trigger: 'leave', distance: 5 });
                const moving = startMove('Orc2', 3400, 1900);
                const prompt = await findDialog('.readied-prompt');
                assert.ok(prompt, 'prompt shown');
                assert.include(prompt.element.textContent, 'Orc2 is leaving 5 ft');
                await clickIn('.readied-prompt', 'hold');
                await moving;
            });

            it('3.6 a hostile moving near the readier triggers "moves near you"', async function () {
                await testMessage('3.6', 'a hostile moving near the readier triggers "moves near you"');
                this.timeout(30000);
                // Orc2 starts adjacent, below actor1, and steps left: still within 10 ft
                await readyFor('actor1', 'Longsword', { trigger: 'moves', distance: 10 });
                const moving = startMove('Orc2', 3500, 1900);
                const prompt = await findDialog('.readied-prompt');
                assert.ok(prompt, 'prompt shown');
                assert.include(prompt.element.textContent, 'Orc2 is moving within 10 ft');
                await clickIn('.readied-prompt', 'hold');
                await moving;
                assert.deepEqual([doc('Orc2').x, doc('Orc2').y], [3500, 1900], 'movement finished after Hold');
            });

            it('3.7 a hostile coming to the chosen place triggers "comes to a place", far from the readier', async function () {
                await testMessage('3.7', 'a hostile coming to the chosen place triggers "comes to a place", far from the readier');
                this.timeout(30000);
                // the space (3300, 1900), between Orc1 (3200, 1900) and actor1's row; Orc1 walks through it
                const eff = await readyFor('actor1', 'Longsword', { trigger: 'place', distance: 0, place: { x: 3350, y: 1950, elevation: 0, level: doc('actor1').level ?? null } });
                assert.ok(eff.flags['readied-actions'].readied.place, 'the place is recorded');
                const moving = startMove('Orc1', 3400, 1900);
                const prompt = await findDialog('.readied-prompt');
                assert.ok(prompt, 'prompt shown');
                assert.include(prompt.element.textContent, 'Orc1 has come to the place');
                await clickIn('.readied-prompt', 'hold');
                await moving;
            });

            it('3.8 midi-next: a creature teleported into reach is asked about once it lands, not stopped', async function () {
                await testMessage('3.8', 'midi-next: a creature teleported into reach is asked about once it lands, not stopped');
                this.timeout(30000);
                if (!midiActive() || !MidiQOL.deferred?.watchesTriggers) this.skip();
                await readyFor('actor1', 'Longsword', { trigger: 'enter', distance: 5 });
                const orc = doc('Orc1');
                await orc.move([{ x: 3500, y: 1800, action: 'displace' }], { method: 'api' });
                const prompt = await findDialog('.readied-prompt');
                assert.ok(prompt, 'prompt shown');
                assert.deepEqual([orc.x, orc.y], [3500, 1800], 'it landed before the question');
                await clickIn('.readied-prompt', 'hold');
            });

            it('3.9 a creature the readier can\'t perceive (invisible) doesn\'t trigger', async function () {
                await testMessage('3.9', 'a creature the readier can\'t perceive (invisible) doesn\'t trigger');
                this.timeout(30000);
                const reader = doc('actor1');
                if (!reader.sight?.enabled) this.skip();
                await doc('Orc1').actor.toggleStatusEffect('invisible', { active: true });
                await wait(500);
                await readyFor('actor1', 'Longsword', { trigger: 'enter', distance: 5 });
                await startMove('Orc1', 3500, 1800);
                assert.notOk(await findDialog('.readied-prompt', { timeout: 2000 }), 'no prompt');
                assert.ok(readied('actor1'), 'still readied');
            });
        });
    });
}
