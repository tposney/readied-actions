import { api, doc, activity, sandbox, testMessage, findDialog, wait } from '../helpers.mjs';

export function registerArmingTests(quench) {
    quench.registerBatch('quench.readied-actions.arming', (context) => {
        const { describe, it, beforeEach, afterEach, assert } = context;
        describe('1. Arming Tests', function () {
            let sb;
            beforeEach(async function () { sb = sandbox(); await sb.setup(); });
            afterEach(async function () { this.timeout(60000); await sb.restore(); });

            it('1.1 an armed use is caught before anything is rolled or posted', async function () {
                await testMessage('1.1', 'an armed use is caught before anything is rolled or posted');
                this.timeout(20000);
                const d = doc('actor1');
                const messages = game.messages.size;
                api().arm(d.actor, d);
                const result = await activity('actor1', 'Longsword').use();
                const dlg = await findDialog('.readied-dialog');
                assert.isNotOk(result, 'use returns nothing');
                assert.equal(game.messages.size, messages, 'no chat card');
                assert.isFalse(api().isArmed(d.actor), 'disarmed once caught');
                assert.ok(dlg, 'trigger dialog opened');
                assert.include(dlg.element.querySelector('.readied-what').textContent, 'Longsword');
                assert.equal(dlg.element.querySelector('[name=distance]').value, '5', 'melee reach');
            });

            it('1.2 an unarmed use goes ahead as normal', async function () {
                await testMessage('1.2', 'an unarmed use goes ahead as normal');
                this.timeout(20000);
                const messages = game.messages.size;
                const sword = activity('actor1', 'Longsword');
                if (globalThis.MidiQOL) await MidiQOL.completeActivityUse(sword, { midiOptions: { targetUuids: [doc('Orc2').uuid], workflowOptions: { targetConfirmation: 'none' } } }, { configure: false }, {});
                else await sword.use({}, { configure: false });
                await wait(1000);
                assert.isAbove(game.messages.size, messages, 'a chat card was posted');
                assert.notOk(await findDialog('.readied-dialog', { timeout: 300 }));
            });

            it('1.3 the token HUD button arms and disarms', async function () {
                await testMessage('1.3', 'the token HUD button arms and disarms');
                this.timeout(20000);
                const d = doc('actor1');
                d.object.control({ releaseOthers: true });
                await canvas.hud.token.bind(d.object);
                await wait(500);
                canvas.hud.token.element.querySelector('.col.left .fa-hourglass-half').closest('button').click();
                await wait(500);
                assert.isTrue(api().isArmed(d.actor), 'armed');
                canvas.hud.token.element.querySelector('.col.left .fa-hourglass-start').closest('button').click();
                await wait(300);
                assert.isFalse(api().isArmed(d.actor), 'disarmed');
                canvas.hud.token.close();
                d.object.release();
            });

            it('1.4 items have a Ready entry in their context menu', async function () {
                await testMessage('1.4', 'items have a Ready entry in their context menu');
                const options = [];
                Hooks.callAll('dnd5e.getItemContextOptions', doc('actor1').actor.items.getName('Longsword'), options);
                const entry = options.find(o => o.label === 'READIED.Menu.Ready');
                assert.ok(entry, 'entry added');
                assert.isFunction(entry.onClick);
            });
        });
    });
}
