/**
 * Asking whether to release, choosing the target, and releasing. Runs on the deciding user's client.
 *
 * The creature that set off the trigger is the target. When the readied action's "confirm target"
 * calls for it (always, or unless that creature is hostile), the prompt lists the creatures the
 * action can reach so a party member is not hit by mistake; midi is then told not to confirm again.
 */

import { MODULE_ID, t, esc, midiActive, readiedData, readiedEffect, reportFailure, deferredService } from './constants.mjs';
import { endReadied, announce } from './ready.mjs';
import { inRange } from './triggers.mjs';
import { hostile, needsConfirm } from './logic.mjs';
import { bypass } from './arm.mjs';

/** Does the activity choose its targets by placing an area? */
const placesArea = (activity) => !!activity?.target?.template?.type;

/** Creatures the readied action can reach, the trigger first. */
function candidates(data, readier, trigger) {
    const scene = trigger?.parent ?? readier?.parent;
    const out = [];
    for (const token of scene?.tokens ?? []) {
        if (token === readier || (token.hidden && !game.user.isGM)) continue;
        if (token !== trigger && !inRange(data, token)) continue;
        out.push(token);
    }
    return out.sort((a, b) => (b === trigger) - (a === trigger) || a.name.localeCompare(b.name));
}

/** What the prompt needs: the readied data, whether the reaction is spent, whether a target is picked. */
function promptFacts(effect, trigger) {
    const actor = effect.parent;
    const data = readiedData(effect);
    const readier = fromUuidSync(data.tokenUuid ?? '', { strict: false });
    const activity = data.activityUuid ? fromUuidSync(data.activityUuid, { strict: false }) : null;
    const used = midiActive() && MidiQOL.hasUsedReaction(actor);
    const pick = !!activity && !placesArea(activity) && needsConfirm(data, readier, trigger);
    return { actor, data, readier, activity, used, pick };
}

/**
 * The same question in midi's inbox (the hub, while it runs): Release (at each creature it can reach, when the target
 * is confirmed) or Hold. Undefined when the inbox doesn't show it (no hub, or the user chose the dialog): the
 * caller asks with its own dialog. Otherwise { targets } as confirmRelease answers, or null to hold.
 */
async function inboxRelease(request, effect, trigger, reason) {
    if (typeof request?.present !== 'function') return undefined;
    const { data, readier, activity, used, pick } = promptFacts(effect, trigger);
    const hint = [reason, used ? t('Prompt.ReactionUsed') : '', placesArea(activity) ? t('Prompt.PlaceArea') : ''].filter(Boolean).join(' ');
    const hold = { value: 'hold', label: t('Prompt.Hold') };
    const choices = pick
        ? [...candidates(data, readier, trigger).map(tok => ({
            value: tok.uuid, label: t('Prompt.ReleaseAt', { name: tok.name }), img: tok.texture.src,
            hint: [tok === trigger ? t('Prompt.Trigger') : '', hostile(readier, tok) ? '' : t('Prompt.NotHostile')].filter(Boolean).join(' ') || undefined
        })), ...(game.user.targets.size ? [{ value: 'user', label: t('Prompt.MyTargets', { count: game.user.targets.size }) }] : []), hold]
        : [{ value: 'trigger', label: t('Prompt.Release') }, hold];
    const picked = await request.present({ title: t('Prompt.Question', { action: data.label }), hint, none: false, choices });
    if (picked === undefined) return undefined;
    const choice = picked[0];
    if (!choice || choice === 'hold') return null;
    if (choice === 'user') return { targets: null };
    if (choice === 'trigger') return { targets: trigger ? [trigger] : null };
    const chosen = fromUuidSync(choice, { strict: false });
    return { targets: chosen ? [chosen] : null };
}

/**
 * Ask whether to release, and at whom. Closes as "hold" after the timeout setting.
 * @returns {Promise<{targets: TokenDocument[]|null}|null>}  null to hold; targets null for the user's own
 */
export async function confirmRelease(effect, trigger, reason) {
    const { actor, data, readier, activity, used, pick } = promptFacts(effect, trigger);
    const seconds = game.settings.get(MODULE_ID, 'promptTimeout');

    let picker = '';
    if (pick) {
        const list = candidates(data, readier, trigger);
        const own = game.user.targets.size ? `<label class="readied-target"><input type="radio" name="target" value="user"> ${t('Prompt.MyTargets', { count: game.user.targets.size })}</label>` : '';
        picker = `<fieldset class="readied-targets"><legend>${t('Prompt.Target')}</legend>
            ${list.map((tok, i) => `<label class="readied-target"><input type="radio" name="target" value="${esc(tok.uuid)}"${i === 0 ? ' checked' : ''}>
                <img src="${esc(tok.texture.src)}" alt=""> ${esc(tok.name)}${tok === trigger ? ` <span class="hint">${t('Prompt.Trigger')}</span>` : ''}
                ${hostile(readier, tok) ? '' : ` <span class="readied-friend">${t('Prompt.NotHostile')}</span>`}</label>`).join('')}
            ${own}</fieldset>`;
    } else if (placesArea(activity)) {
        picker = `<p class="hint">${t('Prompt.PlaceArea')}</p>`;
    }

    const choice = await foundry.applications.api.DialogV2.wait({
        window: { title: t('Prompt.Title', { name: actor.name }), icon: 'fa-solid fa-bolt' },
        content: `<div class="readied-prompt"><p>${esc(reason)}</p>
            <p>${t('Prompt.Question', { action: `<strong>${esc(data.label)}</strong>` })}</p>
            ${used ? `<p class="hint">${t('Prompt.ReactionUsed')}</p>` : ''}${picker}</div>`,
        buttons: [
            {
                action: 'release', label: t('Prompt.Release'), icon: 'fa-solid fa-bolt', default: true,
                callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object.target ?? 'trigger'
            },
            { action: 'hold', label: t('Prompt.Hold'), icon: 'fa-solid fa-hourglass-half' }
        ],
        render: (event, dialog) => {
            if (seconds > 0) setTimeout(() => dialog.close(), seconds * 1000);
        },
        rejectClose: false
    });
    if (!choice || choice === 'hold') return null;
    if (choice === 'user') return { targets: null };
    if (choice === 'trigger') return { targets: trigger ? [trigger] : null };
    const chosen = fromUuidSync(choice, { strict: false });
    return { targets: chosen ? [chosen] : null };
}

/** Target tokens on this client for a use, and put the user's own targets back afterwards. */
async function withTargets(tokens, fn) {
    if (!tokens) return fn();
    const previous = [...game.user.targets].map(t => t.id);
    const ids = tokens.filter(t => t.parent === canvas.scene).map(t => t.id);
    canvas.tokens.setTargets(ids);
    try {
        return await fn();
    } finally {
        canvas.tokens.setTargets(previous);
    }
}

/**
 * Release a readied action as a reaction.
 * @param {ActiveEffect} effect
 * @param {TokenDocument[]|null} [targets]  null uses the user's own targets
 */
export async function release(effect, targets = null) {
    const data = readiedData(effect);
    if (!data) return false;
    const actor = effect.parent;
    const activity = data.activityUuid ? fromUuidSync(data.activityUuid) : null;
    // midi's readied use: released with its targets (midi spends the reaction); ended only once it went, so a refused
    // release (the reaction already spent) leaves it readied
    const service = data.deferredId ? deferredService() : null;
    if (service) {
        const uuids = (targets ?? [...game.user.targets].map(token => token.document)).map(token => token.uuid);
        const problem = await service.release(data.deferredId, { targets: uuids });
        if (problem) {
            ui.notifications.warn(problem);
            return false;
        }
        // the readied effect ends when midi says it was released (module.mjs), however it was
        return true;
    }
    // the held concentration ends first, so a concentration spell can begin its own
    await endReadied(effect);
    await announce(actor, effect, 'Released');

    if (!activity) {
        // midi-next: through its ledger
        if (midiActive() && MidiQOL.economy?.spend) await MidiQOL.economy.spend(actor, 'reaction');
        else if (midiActive() && !MidiQOL.hasUsedReaction(actor)) await MidiQOL.setReactionUsed(actor);
        return true;
    }
    // a readied spell was paid for when readied
    const spell = activity.item.type === 'spell';
    const usage = spell ? { consume: false, scaling: data.scaling } : {};
    if (spell && data.slot) usage.spell = { slot: data.slot };

    if (midiActive()) {
        // not an opportunity attack, which midi would make any off-turn attack; the reaction is still spent
        const midiOptions = { workflowOptions: { castUsesReaction: true, notReaction: true } };
        if (targets) Object.assign(midiOptions, { targetUuids: targets.map(t => t.uuid), ignoreUserTargets: true });
        if (targets || data.confirm === 'never') midiOptions.workflowOptions.targetConfirmation = 'none';
        if (spell && data.spellLevel) midiOptions.spellLevel = data.spellLevel;
        await bypass(actor, () => MidiQOL.completeActivityUse(activity, { ...usage, midiOptions }, { configure: false }, {}));
    } else {
        await bypass(actor, () => withTargets(targets, () => activity.use(usage, { configure: false })));
    }
    return true;
}

/** Socket handler: ask, and release if the answer is yes. */
export async function promptHandler({ effectUuid, tokenUuid, reason }) {
    const effect = fromUuidSync(effectUuid, { strict: false });
    if (!readiedData(effect)) return false;
    const trigger = tokenUuid ? fromUuidSync(tokenUuid, { strict: false }) : null;
    const answer = await confirmRelease(effect, trigger, reason);
    if (!answer) return false;
    // concentration may have broken while the prompt was open
    if (!effect.parent.effects.has(effect.id)) return false;
    try {
        return await release(effect, answer.targets);
    } catch (err) {
        reportFailure('Release', err);
        return false;
    }
}

/**
 * midi-next asks the owner with this when it sees the trigger (MidiQOL.requests): the module's prompt and target
 * picker; midi releases at the answer's targets.
 * @returns {Promise<{release: boolean, targets?: string[]}|undefined>}
 */
export async function midiPromptHandler(data, request) {
    const effect = game.actors.contents.concat(game.scenes.contents.flatMap(s => s.tokens.contents.filter(t => !t.actorLink).map(t => t.actor)))
        .map(actor => readiedEffect(actor)).find(e => readiedData(e)?.deferredId === data.id);
    if (!effect) return { release: false };
    const trigger = data.subject ? fromUuidSync(data.subject, { strict: false }) : null;
    // worded as the module words it, from what midi saw
    // a place is midi's "enters" at a point: worded from the readied data
    const key = readiedData(effect)?.trigger === 'place' ? 'place' : { enters: 'enter', leaves: 'leave' }[data.on] ?? data.on;
    const victim = data.attacked ? fromUuidSync(data.attacked, { strict: false })?.name ?? '' : '';
    const reason = key && trigger ? t(`Reason.${key}`, { name: trigger.name, victim, distance: data.within ?? '', units: trigger.parent?.grid.units ?? '', action: data.item ?? '' }) : data.reason;
    // the hub's inbox when it shows the question, else the module's own dialog
    const inline = await inboxRelease(request, effect, trigger, reason);
    const answer = inline !== undefined ? inline : await confirmRelease(effect, trigger, reason);
    if (request.settledHow || !(await request.claim())) return undefined;
    if (!answer) return { release: false };
    const targets = (answer.targets ?? [...game.user.targets].map(token => token.document)).map(token => token.uuid);
    return { release: true, targets };
}
