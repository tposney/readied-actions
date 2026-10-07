/**
 * Asking whether to release, and releasing. Both run on the deciding user's client.
 */

import { MODULE_ID, t, esc, midiActive, readiedData } from './constants.mjs';
import { endReadied, announce } from './ready.mjs';

/**
 * Ask the user whether to release. Closes as "hold" after the timeout setting.
 * @returns {Promise<boolean>}
 */
export async function confirmRelease(effect, reason) {
    const actor = effect.parent;
    const data = readiedData(effect);
    const seconds = game.settings.get(MODULE_ID, 'promptTimeout');
    const used = midiActive() && MidiQOL.hasUsedReaction(actor);
    const choice = await foundry.applications.api.DialogV2.wait({
        window: { title: t('Prompt.Title', { name: actor.name }), icon: 'fa-solid fa-bolt' },
        content: `<p>${esc(reason)}</p>
            <p>${t('Prompt.Question', { action: `<strong>${esc(data.label)}</strong>` })}</p>
            ${used ? `<p class="hint">${t('Prompt.ReactionUsed')}</p>` : ''}`,
        buttons: [
            { action: 'release', label: t('Prompt.Release'), icon: 'fa-solid fa-bolt', default: true },
            { action: 'hold', label: t('Prompt.Hold'), icon: 'fa-solid fa-hourglass-half' }
        ],
        render: (event, dialog) => {
            if (seconds > 0) setTimeout(() => dialog.close(), seconds * 1000);
        },
        rejectClose: false
    });
    return choice === 'release';
}

/**
 * Release a readied action as a reaction. The trigger creature becomes the target; without one the
 * user's own targets are used.
 * @param {ActiveEffect} effect
 * @param {TokenDocument|null} [trigger]
 */
export async function release(effect, trigger = null) {
    const data = readiedData(effect);
    if (!data) return false;
    const actor = effect.parent;
    const activity = data.activityUuid ? fromUuidSync(data.activityUuid) : null;
    // the held concentration ends first, so a concentration spell can begin its own
    await endReadied(effect);
    await announce(actor, effect, 'Released');

    if (!activity) {
        if (midiActive() && !MidiQOL.hasUsedReaction(actor)) await MidiQOL.setReactionUsed(actor);
        return true;
    }
    if (midiActive()) {
        const midiOptions = { workflowOptions: { castUsesReaction: true } };
        if (trigger) Object.assign(midiOptions, { targetUuids: [trigger.uuid], ignoreUserTargets: true });
        if (data.spellLevel) midiOptions.spellLevel = data.spellLevel;
        await MidiQOL.completeActivityUse(activity, { consume: { spellSlot: false }, midiOptions }, { configure: false }, {});
    } else {
        if (trigger && trigger.parent === canvas.scene) canvas.tokens.setTargets([trigger.id]);
        const usage = { consume: { spellSlot: false } };
        if (data.slot) usage.spell = { slot: data.slot };
        await activity.use(usage, { configure: false });
    }
    return true;
}

/** Socket handler: ask, and release if the answer is yes. */
export async function promptHandler({ effectUuid, tokenUuid, reason }) {
    const effect = fromUuidSync(effectUuid, { strict: false });
    if (!readiedData(effect)) return false;
    if (!await confirmRelease(effect, reason)) return false;
    // concentration may have broken while the prompt was open
    if (!effect.parent.effects.has(effect.id)) return false;
    const trigger = tokenUuid ? fromUuidSync(tokenUuid, { strict: false }) : null;
    return release(effect, trigger);
}
