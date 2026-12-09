/**
 * Readying: the dialog, paying for a readied spell, the readied effect, and ending it.
 *
 * The readied effect is the record. Its trigger region depends on it, so deleting the effect
 * cancels the readied action; a readied spell's effect has the holding concentration as origin and
 * dependentOn, so losing concentration ends it, and midi ends the concentration once it is gone.
 * dnd5e's `targetStart` expiry ends it at the start of the actor's next turn (with midi-next, midi's lapse of the use).
 *
 * With midi's deferred-uses service (midi-next) the use itself is readied: midi pays for it (the Ready action, a
 * spell's slot), holds concentration for a spell and keeps the use waiting; the effect keeps its id (`deferredId`) with
 * the trigger. Ending the effect drops the use; midi dropping the use (its lapse, lost concentration) ends the effect.
 */

import { MODULE_ID, BEHAVIOR_TYPE, TRIGGERS, WHO, CONFIRM, t, esc, readiedData, readiedEffect, reportFailure, deferredService, midiWatchesTriggers, PROMPT_REQUEST } from './constants.mjs';
import { bypass } from './arm.mjs';
import { call } from './socket.mjs';
import { activityReach } from './logic.mjs';

const GROUPS = ['weapon', 'spell', 'feat', 'other'];
const groupOf = (item) => item.type === 'weapon' ? 'weapon' : item.type === 'spell' ? 'spell' : item.type === 'feat' ? 'feat' : 'other';

/** Is the item ready to hand: an equipped weapon, a castable spell, anything else as is. */
function usable(item) {
    if (item.type === 'weapon' || item.type === 'equipment') return item.system.equipped !== false;
    if (item.type === 'spell') return !item.system.canPrepare || item.system.prepared > 0 || item.system.level === 0;
    return true;
}

/** Activities for the fallback list, favourites first. */
export function readyChoices(actor, { all = false } = {}) {
    const favourites = new Set((actor.system.favorites ?? []).map(f => f.id));
    const out = [];
    for (const item of actor.items) {
        const activities = item.system.activities;
        if (!activities?.size || (!all && !usable(item))) continue;
        for (const activity of activities) {
            if (!all && activity.activation?.type !== 'action') continue;
            const favourite = favourites.has(item.getRelativeUUID(actor)) || favourites.has(activity.relativeUUID);
            out.push({
                uuid: activity.uuid, group: groupOf(item), favourite,
                label: activities.size > 1 ? `${item.name}: ${activity.name}` : item.name
            });
        }
    }
    return out.sort((a, b) => (b.favourite - a.favourite) || a.label.localeCompare(b.label, game.i18n.lang));
}

export { activityReach } from './logic.mjs';

export const defaultDistance = (activity) => activityReach(activity).distance;

export const activityLabel = (activity) => activity.item.system.activities.size > 1 ? `${activity.item.name}: ${activity.name}` : activity.item.name;

export function describeTrigger(data) {
    const who = t(`Who.${data.who}`);
    return t(`Trigger.${data.trigger}.Summary`, { who, distance: data.distance, units: canvas.scene?.grid.units ?? '' });
}

/** A creature's token on the current scene. */
export function tokenFor(actor) {
    return actor.isToken ? actor.token : canvas.scene?.tokens.find(t => t.actorId === actor.id && t.actorLink) ?? null;
}

const option = (value, label, selected) => `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;

/**
 * Ask when to release, then ready. Given an activity (an armed use, the item menu) only the
 * trigger is asked; without one the dialog also offers a short list to choose from.
 * @param {Actor5e} actor
 * @param {object} [options]
 * @param {Activity} [options.activity]
 * @param {TokenDocument} [options.token]
 */
export async function readyDialog(actor, { activity = null, token = tokenFor(actor) } = {}) {
    if (!actor?.isOwner) return;
    const existing = readiedEffect(actor);
    const target = game.user.targets.first()?.document ?? null;
    const confirmDefault = game.settings.get(MODULE_ID, 'confirmTarget');
    let all = false;

    const choiceList = () => {
        const choices = readyChoices(actor, { all });
        const first = GROUPS.map(g => choices.find(c => c.group === g)).find(Boolean)?.uuid;
        const groups = GROUPS.map(g => {
            const list = choices.filter(c => c.group === g);
            if (!list.length) return '';
            return `<optgroup label="${esc(t(`Group.${g}`))}">${list.map(c => option(c.uuid, c.favourite ? `★ ${c.label}` : c.label, c.uuid === first)).join('')}</optgroup>`;
        }).join('');
        return `${groups}<optgroup label="${esc(t('Group.described'))}">${option('', t('Dialog.Other'))}</optgroup>`;
    };

    const content = `<div class="readied-dialog">
        ${existing ? `<p class="hint">${t('Dialog.Replaces', { name: esc(existing.name) })}</p>` : ''}
        ${activity ? `<p class="readied-what"><img src="${esc(activity.item.img)}" alt=""> <strong>${esc(activityLabel(activity))}</strong></p>
            <input type="hidden" name="activity" value="${esc(activity.uuid)}">` : `
        <div class="form-group"><label>${t('Dialog.Action')}</label>
            <div class="form-fields"><input type="search" name="search" placeholder="${esc(t('Dialog.Search'))}"></div></div>
        <div class="form-group"><label></label><div class="form-fields"><select name="activity" size="6">${choiceList()}</select></div></div>
        <div class="form-group"><label>${t('Dialog.ShowAll')}</label><input type="checkbox" name="all"></div>`}
        <div class="form-group"><label>${t('Dialog.Trigger')}</label>
            <select name="trigger">${Object.keys(TRIGGERS).map(k => option(k, t(`Trigger.${k}.Label`), k === 'enter')).join('')}</select></div>
        <div class="form-group" data-distance><label>${t('Dialog.Distance')}</label>
            <input type="number" name="distance" min="0" step="any"><p class="hint" data-range-note></p><p class="hint" data-place-note hidden>${t('Dialog.PlaceHint')}</p></div>
        <div class="form-group"><label>${t('Dialog.Who')}</label>
            <select name="who">${WHO.map(k => option(k, k === 'target' ? t('Who.targetNamed', { name: target?.name ?? t('Who.noTarget') }) : t(`Who.${k}`), k === 'hostile')).join('')}</select></div>
        <div class="form-group"><label>${t('Dialog.Confirm')}</label>
            <select name="confirm">${CONFIRM.map(k => option(k, t(`Confirm.${k}`), k === confirmDefault)).join('')}</select></div>
        <div class="form-group stacked"><label>${t('Dialog.Notes')}</label>
            <input type="text" name="description" placeholder="${esc(t('Dialog.NotesHint'))}"></div>
    </div>`;

    const wire = (root) => {
        const form = root.querySelector('.readied-dialog');
        const field = (n) => form.querySelector(`[name="${n}"]`);
        let wasPlace = false;
        const update = (resetDistance) => {
            const chosen = field('activity').value ? fromUuidSync(field('activity').value) : null;
            const reach = activityReach(chosen);
            const place = !!TRIGGERS[field('trigger').value]?.place;
            // a place is watched from its own space; a distance from you starts at the action's reach
            if (place !== wasPlace) field('distance').value = place ? 0 : reach.distance;
            else if (resetDistance && !place) field('distance').value = reach.distance;
            wasPlace = place;
            form.querySelector('[data-distance]').hidden = !TRIGGERS[field('trigger').value]?.range;
            form.querySelector('[data-place-note]').hidden = !place;
            const units = canvas.scene?.grid.units ?? '';
            const note = chosen ? t(`Range.${reach.source}${reach.long ? 'Long' : ''}`, { name: chosen.item.name, distance: reach.distance, long: reach.long, units }) : '';
            const beyond = chosen && Number(field('distance').value) > Math.max(reach.distance, reach.long ?? 0);
            form.querySelector('[data-range-note]').textContent = beyond ? `${note} ${t('Range.Beyond')}` : note;
        };
        field('activity').addEventListener('change', () => update(true));
        field('trigger').addEventListener('change', () => update(false));
        field('distance').addEventListener('input', () => update(false));
        field('search')?.addEventListener('input', (ev) => {
            const text = ev.target.value.trim().toLowerCase();
            for (const opt of field('activity').querySelectorAll('option')) opt.hidden = !!text && !!opt.value && !opt.textContent.toLowerCase().includes(text);
        });
        field('all')?.addEventListener('change', (ev) => {
            all = ev.target.checked;
            field('activity').innerHTML = choiceList();
            update(true);
        });
        update(true);
    };

    const result = await foundry.applications.api.DialogV2.wait({
        window: { title: t('Dialog.Title', { name: actor.name }), icon: 'fa-solid fa-hourglass-half' },
        position: { width: 460 },
        content,
        render: (event, dialog) => wire(dialog.element),
        buttons: [{
            action: 'ready', label: t('Dialog.Ready'), icon: 'fa-solid fa-hourglass-half', default: true,
            callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
        }, { action: 'cancel', label: t('Dialog.Cancel') }],
        rejectClose: false
    });
    if (!result || result === 'cancel') return;
    let place = null;
    if (TRIGGERS[result.trigger]?.place) {
        place = await pickPlace(token);
        if (!place) return ui.notifications.info(t('Notify.NoPlace'));
    }
    try {
        return await ready(actor, { ...result, place, token, targetUuid: result.who === 'target' ? target?.uuid ?? null : null });
    } catch (err) {
        reportFailure('Ready', err);
    }
}

/**
 * The place a "comes to a place" trigger watches: the centre of the grid space clicked on the map, at the readier's
 * elevation and level. Right-click or Escape cancels.
 * @returns {Promise<{x: number, y: number, elevation: number, level: string|null}|null>}
 */
export function pickPlace(token) {
    if (!canvas.ready) return Promise.resolve(null);
    ui.notifications.info(t('Notify.PickPlace'));
    return new Promise(resolve => {
        const finish = (value) => {
            canvas.stage.off('pointerdown', onDown);
            canvas.stage.off('rightdown', onCancel);
            document.removeEventListener('keydown', onKey, true);
            resolve(value);
        };
        const onDown = (event) => {
            if (event.button !== 0) return;
            const point = event.getLocalPosition(canvas.stage);
            const centre = canvas.grid.getCenterPoint(point);
            finish({ x: centre.x, y: centre.y, elevation: token?.elevation ?? 0, level: token?.level ?? null });
        };
        const onCancel = () => finish(null);
        const onKey = (event) => { if (event.key === 'Escape') finish(null); };
        canvas.stage.on('pointerdown', onDown);
        canvas.stage.on('rightdown', onCancel);
        document.addEventListener('keydown', onKey, true);
    });
}

/**
 * Pay for a readied spell as dnd5e pays for a cast: its usage dialog (slot, upcasting, which costs
 * to pay), scaling, then `consume`, which applies the updates. Nothing is created or rolled.
 * @returns {Promise<{slot: string|null, scaling: number, spellLevel: number, deltas: object|null}|false>}
 */
export async function payForSpell(activity) {
    const item = activity.item.clone({}, { keepId: true });
    let clone = item.system.activities.get(activity.id);
    const usageConfig = clone._prepareUsageConfig({ create: { measuredTemplate: false } });
    if (usageConfig.concentration) usageConfig.concentration = { begin: false, end: null };
    const messageConfig = { create: false, data: { flags: {}, system: {} } };
    if (clone._requiresConfigurationDialog(usageConfig)) {
        try {
            await clone.metadata.usage.dialog.create(clone, usageConfig, {});
        } catch {
            return false;
        }
    }
    await clone._prepareUsageScaling(usageConfig, messageConfig, item);
    clone = item.system.activities.get(activity.id);
    const updates = await clone.consume(usageConfig, messageConfig);
    if (updates === false) return false;
    const scaling = usageConfig.scaling || 0;
    return {
        slot: usageConfig.spell?.slot ?? null,
        scaling,
        spellLevel: (activity.item.system.level ?? 0) + scaling,
        deltas: foundry.utils.getProperty(messageConfig, 'data.system.deltas') ?? null
    };
}

/**
 * Concentrate on holding a spell. dnd5e's `beginConcentrating` refuses a spell that is not itself
 * concentration, so the effect is built from the same status, with no duration of its own: it
 * lasts until released, lapsed or broken.
 */
async function holdConcentration(actor, activity) {
    const item = activity.item;
    const id = CONFIG.specialStatusEffects.CONCENTRATING;
    const status = (Array.isArray(CONFIG.statusEffects) ? CONFIG.statusEffects.find(s => s.id === id) : CONFIG.statusEffects[id]) ?? {};
    const { id: _id, ...base } = status;
    return ActiveEffect.implementation.create({
        ...base,
        name: t('HoldingName', { name: item.name }),
        description: `<p>${t('HoldingDescription', { name: esc(item.name) })}</p>`,
        origin: item.uuid,
        statuses: [id, ...(status.statuses ?? [])],
        flags: {
            dnd5e: {
                activity: { type: activity.type, id: activity.id, uuid: activity.uuid },
                item: { type: item.type, id: item.id, uuid: item.uuid },
                spellLevel: item.system.level
            },
            [MODULE_ID]: { holding: true }
        }
    }, { parent: actor });
}

/**
 * Ready an action. Replaces any readied action the actor already has.
 * @param {Actor5e} actor
 * @param {object} config
 * @param {string} [config.activity]     activity uuid; empty for a described action
 * @param {string} config.trigger        a TRIGGERS key
 * @param {number} [config.distance]
 * @param {string} config.who            a WHO key
 * @param {string} [config.confirm]      a CONFIRM key
 * @param {string} [config.targetUuid]   the creature for who "target"
 * @param {string} [config.description]
 * @param {{x: number, y: number, elevation?: number, level?: string|null}} [config.place]   for the "place" trigger
 * @param {TokenDocument} [config.token]
 */
export async function ready(actor, config) {
    const activity = config.activity ? fromUuidSync(config.activity) : null;
    const item = activity?.item ?? null;
    if (!activity && !config.description) return ui.notifications.warn(t('Notify.NothingReadied'));
    if (config.who === 'target' && !config.targetUuid) return ui.notifications.warn(t('Notify.NoTarget'));
    const token = config.token ?? tokenFor(actor);
    const range = TRIGGERS[config.trigger]?.range;
    if (range && !token) return ui.notifications.warn(t('Notify.NoToken'));
    const place = TRIGGERS[config.trigger]?.place ? config.place ?? null : null;
    if (TRIGGERS[config.trigger]?.place && !place) return ui.notifications.warn(t('Notify.NoPlace'));
    const distance = range ? (place ? Math.max(0, Number(config.distance) || 0) : Number(config.distance) || defaultDistance(activity)) : null;

    // a readied spell is cast now, so it is paid for now, and held with concentration
    let paid = null, holding = null, deferredId = null, midiWatched = false;
    const service = activity ? deferredService() : null;
    if (service) {
        if (item?.type === 'spell' && actor.concentration?.effects?.size) {
            const ok = await foundry.applications.api.DialogV2.confirm({
                window: { title: t('Dialog.Title', { name: actor.name }) },
                content: `<p>${t('Dialog.EndConcentration')}</p>`
            });
            if (!ok) return;
            await actor.endConcentration();
        }
        const previous = readiedEffect(actor);
        if (previous) await endReadied(previous);
        // not an opportunity attack when released; midi spends the reaction itself
        // midi watches the trigger (turns, uses, moves) and asks with the module's prompt; manual stays the card's button
        const watched = midiWatchesTriggers() && config.trigger !== 'manual';
        const on = { enter: 'enters', leave: 'leaves', place: 'enters' }[config.trigger] ?? config.trigger;
        const who = config.who === 'target' ? config.targetUuid : config.who;
        const seconds = game.settings.get(MODULE_ID, 'promptTimeout');
        const trigger = watched ? { on, who, ...(range ? { within: distance } : {}), ...(place ? { at: place } : {}) } : config.trigger;
        midiWatched = watched;
        deferredId = await bypass(actor, () => service.ready(activity, {
            trigger, prompt: PROMPT_REQUEST, timeoutMs: seconds > 0 ? seconds * 1000 : 0, lapse: 'turnStart',
            concentration: item?.type === 'spell' ? { name: t('HoldingName', { name: item.name }) } : false,
            data: { module: MODULE_ID }, midiOptions: { workflowOptions: { notReaction: true } }
        }));
        if (!deferredId) return;
        // the readied effect depends on the concentration midi holds, as on the module's own path
        const held = service.list().find(use => use.id === deferredId)?.concentration;
        holding = held ? fromUuidSync(held, { strict: false }) : null;
    } else if (item?.type === 'spell') {
        if (actor.concentration?.effects?.size) {
            const ok = await foundry.applications.api.DialogV2.confirm({
                window: { title: t('Dialog.Title', { name: actor.name }) },
                content: `<p>${t('Dialog.EndConcentration')}</p>`
            });
            if (!ok) return;
        }
        paid = await payForSpell(activity);
        if (!paid) return;
        if (actor.concentration?.effects?.size) await actor.endConcentration();
    }

    if (!service) {
        const previous = readiedEffect(actor);
        if (previous) await endReadied(previous);
        if (item?.type === 'spell') holding = await holdConcentration(actor, activity);
    }

    const label = activity ? activityLabel(activity) : config.description;
    const data = {
        activityUuid: activity?.uuid ?? null,
        label,
        description: config.description ?? '',
        trigger: config.trigger,
        distance,
        place,
        who: config.who,
        confirm: CONFIRM.includes(config.confirm) ? config.confirm : game.settings.get(MODULE_ID, 'confirmTarget'),
        targetUuid: config.targetUuid ?? null,
        tokenUuid: token?.uuid ?? null,
        slot: paid?.slot ?? null,
        scaling: paid?.scaling ?? 0,
        spellLevel: paid?.spellLevel ?? null,
        deltas: paid?.deltas ?? null,
        deferredId,
        midiWatched
    };
    const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{
        name: t('EffectName', { name: label }),
        img: item?.img ?? 'icons/svg/clockwork.svg',
        origin: holding?.uuid ?? item?.uuid ?? null,
        description: `<p>${esc(describeTrigger(data))}</p>${data.description ? `<p>${esc(data.description)}</p>` : ''}`,
        // midi lapses its readied use at the readier's turn start and the effect goes with it: no second expiry to race it
        duration: deferredId ? {} : { expiry: 'targetStart' },
        showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS,
        flags: {
            [MODULE_ID]: { readied: data },
            ...(holding ? { dnd5e: { dependentOn: holding.uuid } } : {})
        }
    }]);

    // midi watches a move itself (the mover stopped where it crosses the distance): no zone
    if (range && !midiWatched) {
        const created = await call(game.users.activeGM, 'createRegion', { effectUuid: effect.uuid, tokenUuid: token.uuid, distance: data.distance, mode: config.trigger, place }, 30000);
        if (!created) ui.notifications.warn(t('Notify.NoRegion'));
    }
    await announce(actor, effect, 'Announce');
    return effect;
}

/**
 * Run on the active GM: the trigger zone, dependent on the effect: attached to the token, or (a place) the squares
 * within the distance of the chosen space.
 */
export async function createRegion({ effectUuid, tokenUuid, distance, mode, place = null }) {
    const token = await fromUuid(tokenUuid);
    const effect = await fromUuid(effectUuid);
    if (!token || !effect) return null;
    if (place) {
        const scene = token.parent;
        const half = (Math.max(0, distance) / scene.grid.distance + 0.5) * scene.grid.size;
        const [region] = await scene.createEmbeddedDocuments('Region', [{
            name: effect.name,
            color: '#c9a227',
            visibility: CONST.REGION_VISIBILITY.GAMEMASTER,
            shapes: [{ type: 'rectangle', x: place.x - half, y: place.y - half, width: 2 * half, height: 2 * half }],
            ...(place.level ? { levels: [place.level] } : {}),
            behaviors: [{ type: BEHAVIOR_TYPE, name: effect.name, system: { effectUuid, mode } }],
            flags: { dnd5e: { dependentOn: effectUuid }, [MODULE_ID]: { effectUuid } }
        }]);
        return region?.uuid ?? null;
    }
    const region = await CONFIG.Region.documentClass.createTokenEmanation(token, distance, {
        name: effect.name,
        color: '#c9a227',
        visibility: CONST.REGION_VISIBILITY.GAMEMASTER,
        behaviors: [{ type: BEHAVIOR_TYPE, name: effect.name, system: { effectUuid, mode } }],
        flags: { dnd5e: { dependentOn: effectUuid }, [MODULE_ID]: { effectUuid } }
    }, { gridBased: true });
    return region?.uuid ?? null;
}

/** The concentration a readied spell is held with. */
export function holdingFor(effect) {
    const holding = fromUuidSync(effect.origin ?? '', { strict: false });
    return holding instanceof ActiveEffect && holding.parent === effect.parent
        && holding.statuses.has(CONFIG.specialStatusEffects.CONCENTRATING) ? holding : null;
}

/**
 * End a readied action without releasing it. A held spell ends by ending its concentration, which
 * takes the effect and its region with it; deleting the effect too would race that.
 */
export async function endReadied(effect, reasonKey = null) {
    const actor = effect.parent;
    // midi's readied use goes with it: its concentration ending (a spell), or the effect's deletion (module.mjs)
    const holding = holdingFor(effect);
    if (holding) await holding.delete();
    else if (actor.effects.has(effect.id)) await effect.delete();
    if (reasonKey) await announce(actor, effect, reasonKey);
}

/** GM only: give back what readying a spell spent, and end it. */
export async function refundReadied(effect) {
    const data = readiedData(effect);
    const service = deferredService();
    if (data?.deferredId && service) {
        if (service.list().some(use => use.id === data.deferredId)) await service.drop(data.deferredId, { refund: true });
        return endReadied(effect, 'Refunded');
    }
    const activity = data?.activityUuid ? fromUuidSync(data.activityUuid, { strict: false }) : null;
    if (data?.deltas && activity) await activity.refund(data.deltas);
    await endReadied(effect, 'Refunded');
}

/** A chat card to the actor's owners and the GM. */
export async function announce(actor, effect, key) {
    const data = readiedData(effect);
    const live = key === 'Announce';
    const buttons = live ? `<div class="readied-buttons">
        <button type="button" data-readied="release" data-effect="${esc(effect.uuid)}"><i class="fa-solid fa-bolt"></i> ${t('Card.Release')}</button>
        <button type="button" data-readied="cancel" data-effect="${esc(effect.uuid)}"><i class="fa-solid fa-xmark"></i> ${t('Card.Cancel')}</button>
        ${data.deltas || data.deferredId ? `<button type="button" data-readied="refund" data-gm data-effect="${esc(effect.uuid)}"><i class="fa-solid fa-rotate-left"></i> ${t('Card.Refund')}</button>` : ''}
    </div>` : '';
    const whisper = game.users.filter(u => u.isGM || actor.testUserPermission(u, 'OWNER')).map(u => u.id);
    return ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        whisper,
        content: `<div class="readied-card">
            <p><strong>${t(`Card.${key}`, { name: esc(actor.name), action: esc(data.label) })}</strong></p>
            ${live ? `<p>${esc(describeTrigger(data))}</p>${data.description ? `<p class="hint">${esc(data.description)}</p>` : ''}` : ''}
            ${buttons}
        </div>`,
        flags: { [MODULE_ID]: { card: key } }
    });
}
