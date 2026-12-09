import { api, doc, activity, readied, regions, sandbox, testMessage, findDialog, readyFor, until, wait } from '../helpers.mjs';

export function registerReadyingTests(quench) {
    quench.registerBatch('quench.readied-actions.readying', (context) => {
        const { describe, it, beforeEach, afterEach, assert } = context;
        describe('2. Readying Tests', function () {
            let sb;
            beforeEach(async function () { sb = sandbox(); await sb.setup(); });
            afterEach(async function () { this.timeout(60000); await sb.restore(); });

            it('2.1 readying makes the effect, the attached zone and the chat card', async function () {
                await testMessage('2.1', 'readying makes the effect, the attached zone and the chat card');
                this.timeout(20000);
                const eff = await readyFor('actor1', 'Longsword', { trigger: 'enter', distance: 5 });
                assert.equal(eff.name, 'Readied: Longsword');
                const deferredId = eff.flags['readied-actions'].readied.deferredId;
                // midi-next lapses its readied use at the next turn (the effect goes with it); otherwise dnd5e's expiry
                if (deferredId) assert.equal(MidiQOL.deferred.list().find(use => use.id === deferredId)?.options?.lapse, 'turnStart', 'midi lapses it at the start of the next turn');
                else assert.equal(eff.duration.expiry, 'targetStart', 'lapses at the start of the next turn');
                assert.equal(eff.showIcon, CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS);
                if (eff.flags['readied-actions'].readied.midiWatched) {
                    // midi-next watches the move itself: no zone
                    assert.lengthOf(regions(), 0, 'no zone: midi watches');
                } else {
                    const [region] = regions();
                    assert.ok(region, 'zone created');
                    assert.equal(region.attachment.token?.id ?? region.attachment.token, doc('actor1').id, 'attached to the token');
                    assert.equal(region.shapes[0].type, 'emanation');
                    assert.equal(region.flags.dnd5e.dependentOn, eff.uuid, 'depends on the effect');
                    assert.equal(region.visibility, CONST.REGION_VISIBILITY.GAMEMASTER);
                }
                const card = game.messages.contents.at(-1);
                assert.include(card.content, 'readies Longsword');
                assert.isNotEmpty(card.whisper, 'whispered');
            });

            it('2.2 a readied spell that is not concentration is still held with concentration', async function () {
                await testMessage('2.2', 'a readied spell that is not concentration is still held with concentration');
                this.timeout(20000);
                if (!activity('actor1', 'Cure Wounds')) this.skip();
                const eff = await readyFor('actor1', 'Cure Wounds', { trigger: 'manual' });
                const conc = [...doc('actor1').actor.concentration.effects];
                assert.lengthOf(conc, 1);
                assert.equal(conc[0].name, 'Holding Cure Wounds');
                assert.equal(eff.origin, conc[0].uuid, 'origin is the holding concentration');
                assert.equal(eff.flags.dnd5e.dependentOn, conc[0].uuid);
            });

            it('2.3 a slot spell is paid through the usage dialog and can be refunded', async function () {
                await testMessage('2.3', 'a slot spell is paid through the usage dialog and can be refunded');
                this.timeout(30000);
                const sg = activity('actor1', 'Spirit Guardians');
                if (!sg?.requiresSpellSlot) this.skip();
                const actor = doc('actor1').actor;
                const before = actor.system.spells.spell3.value;
                const readying = api().ready(actor, { activity: sg.uuid, trigger: 'manual', who: 'hostile', confirm: 'unlessHostile', token: doc('actor1') });
                const usage = await findDialog('[name="spell.slot"]');
                assert.ok(usage, 'dnd5e usage dialog shown');
                const submit = await until(() => usage.element.querySelector('button[type=submit], button[data-action="use"]'));
                assert.ok(submit, 'usage dialog has a submit button');
                submit.click();
                const eff = await readying;
                assert.equal(actor.system.spells.spell3.value, before - 1, 'slot spent');
                const data = eff.flags['readied-actions'].readied;
                if (data.deferredId) {
                    // midi-next: midi readied the use itself; its card keeps what it paid
                    assert.ok(MidiQOL.deferred.list().some(use => use.id === data.deferredId), 'readied by midi');
                } else {
                    assert.equal(data.slot, 'spell3');
                    assert.equal(data.spellLevel, 3);
                    assert.deepEqual(data.deltas.actor, [{ keyPath: 'system.spells.spell3.value', delta: -1 }]);
                }
                const card = game.messages.contents.findLast(m => m.flags['readied-actions']?.card === 'Announce');
                ui.chat.render(true);
                const refund = await until(() => document.querySelector(`[data-message-id="${card.id}"] [data-readied="refund"]`));
                assert.ok(refund, 'refund button on the card');
                refund.click();
                await wait(1500);
                assert.equal(actor.system.spells.spell3.value, before, 'slot refunded');
                assert.notOk(readied('actor1'), 'readied action ended');
            });

            it('2.4 breaking concentration ends the readied spell and its zone', async function () {
                await testMessage('2.4', 'breaking concentration ends the readied spell and its zone');
                this.timeout(20000);
                if (!activity('actor1', 'Cure Wounds')) this.skip();
                const eff = await readyFor('actor1', 'Cure Wounds', { trigger: 'enter', distance: 5 });
                assert.lengthOf(regions(), eff.flags['readied-actions'].readied.midiWatched ? 0 : 1);
                await [...doc('actor1').actor.concentration.effects][0].delete();
                await wait(1500);
                assert.notOk(readied('actor1'));
                assert.lengthOf(regions(), 0);
            });

            it('2.5 deleting the readied effect cancels it: concentration and zone go too', async function () {
                await testMessage('2.5', 'deleting the readied effect cancels it: concentration and zone go too');
                this.timeout(20000);
                if (!activity('actor1', 'Cure Wounds')) this.skip();
                const eff = await readyFor('actor1', 'Cure Wounds', { trigger: 'enter', distance: 5 });
                await eff.delete();
                await wait(1500);
                assert.equal(doc('actor1').actor.concentration.effects.size, 0);
                assert.lengthOf(regions(), 0);
            });

            it('2.6 readying again replaces the readied action', async function () {
                await testMessage('2.6', 'readying again replaces the readied action');
                this.timeout(20000);
                await readyFor('actor1', 'Longsword', { trigger: 'enter', distance: 5 });
                await readyFor('actor1', 'Shortbow', { trigger: 'manual' });
                const effects = doc('actor1').actor.effects.filter(e => e.flags['readied-actions']?.readied);
                assert.lengthOf(effects, 1);
                assert.equal(effects[0].name, 'Readied: Shortbow');
                assert.lengthOf(regions(), 0, 'the old zone went with the old effect');
            });
        });
    });
}
