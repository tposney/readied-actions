import { doc, readied, sandbox, testMessage, findDialog, clickIn, readyFor, startCombat, midiActive, api, wait } from '../helpers.mjs';

// Orc2 starts adjacent to actor1, within Longsword's reach; turn and activity triggers out of reach don't prompt.
export function registerTurnTests(quench) {
    quench.registerBatch('quench.readied-actions.turns', (context) => {
        const { describe, it, beforeEach, afterEach, assert } = context;
        describe('4. Turn and Activity Trigger Tests', function () {
            let sb;
            beforeEach(async function () { sb = sandbox(); await sb.setup(); });
            afterEach(async function () { this.timeout(60000); await sb.restore(); });

            it('4.1 a hostile starting its turn prompts; the readied action lapses at the readier\'s next turn', async function () {
                await testMessage('4.1', 'a hostile starting its turn prompts; the readied action lapses at the readier\'s next turn');
                this.timeout(30000);
                const combat = await startCombat('actor1', 'Orc2');
                await readyFor('actor1', 'Longsword', { trigger: 'turnStart' });
                await combat.nextTurn();
                const prompt = await findDialog('.readied-prompt');
                assert.ok(prompt, 'prompt on Orc2\'s turn');
                assert.include(prompt.element.textContent, 'Orc2 starts its turn');
                await clickIn('.readied-prompt', 'hold');
                await wait(500);
                assert.ok(readied('actor1'), 'held');
                await combat.nextTurn();
                await wait(1500);
                assert.equal(combat.combatant.name, 'actor1');
                assert.notOk(readied('actor1'), 'lapsed at the start of actor1\'s turn');
            });

            it('4.2 a hostile ending its turn prompts', async function () {
                await testMessage('4.2', 'a hostile ending its turn prompts');
                this.timeout(30000);
                const combat = await startCombat('actor1', 'Orc2', 'actor2');
                await readyFor('actor1', 'Longsword', { trigger: 'turnEnd' });
                await combat.nextTurn();
                assert.notOk(await findDialog('.readied-prompt', { timeout: 1000 }), 'not at the start of its turn');
                await combat.nextTurn();
                const prompt = await findDialog('.readied-prompt');
                assert.include(prompt?.element.textContent ?? '', 'Orc2 ends its turn');
                await clickIn('.readied-prompt', 'hold');
            });

            it('4.3 a hostile\'s attack prompts once it has resolved', async function () {
                await testMessage('4.3', 'a hostile\'s attack prompts once it has resolved');
                this.timeout(40000);
                if (!midiActive()) this.skip();
                const combat = await startCombat('actor1', 'Orc2');
                await readyFor('actor1', 'Longsword', { trigger: 'attack' });
                await combat.nextTurn();
                const orc = doc('Orc2').actor;
                const attack = orc.items.find(i => i.system.activities?.some(a => a.type === 'attack')).system.activities.find(a => a.type === 'attack');
                await MidiQOL.completeActivityUse(attack, { midiOptions: { targetUuids: [doc('actor2').uuid], workflowOptions: { targetConfirmation: 'none' } } }, { configure: false }, {});
                const prompt = await findDialog('.readied-prompt');
                assert.include(prompt?.element.textContent ?? '', 'Orc2 attacked with');
                await clickIn('.readied-prompt', 'hold');
            });

            it('4.4 a release off-turn spends the reaction but is not an opportunity attack', async function () {
                await testMessage('4.4', 'a release off-turn spends the reaction but is not an opportunity attack');
                this.timeout(40000);
                if (!midiActive()) this.skip();
                const combat = await startCombat('actor1', 'Orc2');
                const eff = await readyFor('actor1', 'Longsword', { trigger: 'manual', confirm: 'never' });
                await combat.nextTurn();
                await api().release(eff, [doc('Orc2')]);
                await wait(2500);
                const workflow = [...MidiQOL.Workflow.workflows.values()].at(-1);
                assert.equal(workflow.item.name, 'Longsword');
                assert.isFalse(workflow.AoO, 'not an opportunity attack');
                assert.isTrue(MidiQOL.hasUsedReaction(doc('actor1').actor), 'reaction spent');
            });

            it('4.5 midi-next: a release refused (the reaction already spent) keeps the readied action', async function () {
                await testMessage('4.5', 'midi-next: a release refused (the reaction already spent) keeps the readied action');
                this.timeout(40000);
                if (!midiActive() || !MidiQOL.deferred) this.skip();
                const combat = await startCombat('actor1', 'Orc2');
                const eff = await readyFor('actor1', 'Longsword', { trigger: 'manual', confirm: 'never' });
                const id = eff.flags['readied-actions'].readied.deferredId;
                assert.ok(id, 'readied by midi');
                await combat.nextTurn();
                await MidiQOL.economy.spend(doc('actor1').actor, 'reaction');
                assert.isFalse(await api().release(eff, [doc('Orc2')]), 'refused');
                assert.ok(readied('actor1'), 'still readied');
                assert.ok(MidiQOL.deferred.list().some(use => use.id === id), 'midi still holds it');
                await api().endReadied(readied('actor1'));
                await wait(1000);
                assert.notOk(MidiQOL.deferred.list().some(use => use.id === id), 'cancelled: midi dropped it');
            });
        });
    });
}
