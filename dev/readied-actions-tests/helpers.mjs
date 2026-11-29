// Shared helpers: module access, a per-test sandbox that restores the world, and polling for the
// module's dialogs.

export const MOD = 'readied-actions';
export const wait = (ms) => new Promise(r => setTimeout(r, ms));
const TEST_FLAG = 'readied-actions-tests';
const NAMES = ['actor1', 'actor2', 'actor3', 'Orc1', 'Orc2', 'Skeleton1'];

export const api = () => game.modules.get(MOD).api;
export const midiActive = () => !!game.modules.get('midi-qol')?.active && !!globalThis.MidiQOL;
export const doc = (name) => canvas.scene.tokens.find(t => t.name === name);
export const activity = (actorName, itemName) => doc(actorName)?.actor.items.getName(itemName)?.system.activities.contents[0] ?? null;
export const readied = (name) => api().readiedEffect(doc(name).actor);
export const regions = () => canvas.scene.regions.filter(r => r.flags?.[MOD]);

/** A chat message naming the test, kept when the sandbox restores the chat. */
export async function testMessage(id, title) {
    await ChatMessage.create({ content: `Readied Actions Test ${id}: ${title}`, flags: { [TEST_FLAG]: { marker: true } } });
}

/** Poll until `fn` returns something truthy; null after the timeout. */
export async function until(fn, { timeout = 5000 } = {}) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
        const value = fn();
        if (value) return value;
        await wait(100);
    }
    return null;
}

const dialogs = () => [...foundry.applications.instances.values()].filter(a => a.rendered && a instanceof foundry.applications.api.DialogV2);

/** Wait for an open dialog containing `selector`; null after the timeout. */
export async function findDialog(selector, { timeout = 5000 } = {}) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
        const dlg = [...foundry.applications.instances.values()].find(a => a.rendered && a.element?.querySelector?.(selector));
        if (dlg) return dlg;
        await wait(100);
    }
    return null;
}

/** Click a button of the dialog containing `selector`. */
export async function clickIn(selector, action, options) {
    const dlg = await findDialog(selector, options);
    const button = dlg?.element.querySelector(`button[data-action="${action}"]`);
    if (!button) return false;
    button.click();
    return true;
}

/** Snapshot what a test may change; `restore()` puts it back. */
export function sandbox() {
    const tokens = NAMES.map(doc).filter(Boolean).map(d => ({
        d, x: d.x, y: d.y, hp: d.actor.system.attributes.hp.value,
        effects: d.actor.effects.map(e => e.id), items: d.actor.items.map(i => i.id),
        spells: foundry.utils.deepClone(d.actor.system.toObject().spells ?? {})
    }));
    const combat = game.combat;
    const snap = {
        tokens,
        settings: Object.fromEntries(['promptTimeout', 'confirmTarget'].map(k => [k, game.settings.get(MOD, k)])),
        regions: new Set(canvas.scene.regions.map(r => r.id)),
        msgs: new Set(game.messages.map(m => m.id)),
        combat: combat ? { id: combat.id, combatants: new Set(combat.combatants.map(c => c.id)), round: combat.round, turn: combat.turn, started: combat.started } : null,
        combats: new Set(game.combats.map(c => c.id)),
        paused: game.paused,
        inbox: CONFIG.debug.midiInbox
    };
    return {
        /** Unpause (paused games refuse moves) and use a short prompt timeout. */
        async setup(settings = {}) {
            if (game.paused) game.togglePause(false, { broadcast: true });
            // midi-next's hub answers requests inline while it runs: these tests drive the module's own dialogs
            CONFIG.debug.midiInbox = false;
            for (const [k, v] of Object.entries({ promptTimeout: 30, confirmTarget: 'unlessHostile', ...settings })) await game.settings.set(MOD, k, v);
        },
        async restore() {
            for (const d of NAMES.map(doc).filter(Boolean)) api().disarm(d.actor, { quiet: true });
            for (const dlg of dialogs()) await dlg.close();
            for (const s of snap.tokens) {
                const { d } = s, a = d.actor;
                await d.object?.movementAnimationPromise;
                if (d.x !== s.x || d.y !== s.y) await d.move([{ x: s.x, y: s.y, action: 'displace' }], { showRuler: false });
                const effects = a.effects.filter(e => !s.effects.includes(e.id)).map(e => e.id);
                if (effects.length) await a.deleteEmbeddedDocuments('ActiveEffect', effects);
                const items = a.items.filter(i => !s.items.includes(i.id)).map(i => i.id);
                if (items.length) await a.deleteEmbeddedDocuments('Item', items);
                const update = {};
                if (a.system.attributes.hp.value !== s.hp) update['system.attributes.hp.value'] = s.hp;
                for (const [key, slot] of Object.entries(s.spells)) {
                    if (a.system.spells?.[key]?.value !== slot.value) update[`system.spells.${key}.value`] = slot.value;
                }
                if (!foundry.utils.isEmpty(update)) await a.update(update);
            }
            const newRegions = canvas.scene.regions.filter(r => !snap.regions.has(r.id)).map(r => r.id);
            if (newRegions.length) await canvas.scene.deleteEmbeddedDocuments('Region', newRegions);
            const newCombats = game.combats.filter(c => !snap.combats.has(c.id)).map(c => c.id);
            if (newCombats.length) await Combat.deleteDocuments(newCombats);
            const combat = snap.combat && game.combats.get(snap.combat.id);
            if (combat) {
                const extra = combat.combatants.filter(c => !snap.combat.combatants.has(c.id)).map(c => c.id);
                if (extra.length) await combat.deleteEmbeddedDocuments('Combatant', extra);
                await combat.update({ round: snap.combat.round, turn: snap.combat.turn });
            }
            for (const [k, v] of Object.entries(snap.settings)) await game.settings.set(MOD, k, v);
            if (game.paused !== snap.paused) game.togglePause(snap.paused, { broadcast: true });
            CONFIG.debug.midiInbox = snap.inbox;
            await wait(300);
            const extra = game.messages.filter(m => !snap.msgs.has(m.id) && !m.getFlag(TEST_FLAG, 'marker')).map(m => m.id);
            if (extra.length) await ChatMessage.deleteDocuments(extra);
        }
    };
}

/** A started combat of the given token names, in that order (the sandbox removes it). */
export async function startCombat(...names) {
    // always its own: a world's running combat (another scene's, or one with no scene) is left alone
    const combat = await Combat.create({ scene: canvas.scene.id, active: true });
    const data = names.map((n, i) => ({ tokenId: doc(n).id, sceneId: canvas.scene.id, actorId: doc(n).actorId, initiative: 30 - i }));
    await combat.createEmbeddedDocuments('Combatant', data);
    await combat.startCombat();
    await wait(500);
    return combat;
}

/** Ready an activity for a token, returning the readied effect. */
export async function readyFor(name, itemName, config) {
    const d = doc(name);
    const eff = await api().ready(d.actor, { activity: activity(name, itemName).uuid, who: 'hostile', confirm: 'unlessHostile', token: d, ...config });
    await wait(500);
    return eff;
}

/** Start a move without waiting: a readied trigger may pause it. */
/**
 * Move a token; resolves once it has arrived (or after 10 s). With midi-next a move crossing a readied distance is
 * refused and made again in parts after the prompt, so the first move's promise says nothing about the arrival.
 */
export function startMove(name, x, y) {
    const d = doc(name);
    return d.move([{ x, y }], { method: 'api' }).then(async () => {
        await until(() => d.x === x && d.y === y, { timeout: 10000 });
        await d.object?.movementAnimationPromise;
    });
}
