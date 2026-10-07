/**
 * Readying: the dialog, the readied effect on the actor, and ending it.
 *
 * The readied effect is the record. Its trigger region depends on it, so deleting the effect
 * cancels the readied action; a readied spell's effect has the holding concentration as origin and
 * dependentOn, so losing concentration ends it and midi ends the concentration once it is gone.
 * dnd5e's `targetStart` expiry ends it at the start of the actor's next turn.
 */

import { MODULE_ID, BEHAVIOR_TYPE, TRIGGERS, WHO, t, esc, readiedData, readiedEffect } from './constants.mjs';
import { call } from './socket.mjs';

/** Activities an actor can ready, by default those that take an action. */
export function readyChoices(actor, { all = false } = {}) {
    const out = [];
    for (const item of actor.items) {
        const activities = item.system.activities;
        if (!activities?.size) continue;
        for (const activity of activities) {
            if (!all && activity.activation?.type !== 'action') continue;
            out.push({ uuid: activity.uuid, label: activities.size > 1 ? `${item.name}: ${activity.name}` : item.name });
        }
    }
    return out.sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
}

/** Slots a readied spell can be cast with; empty when it needs none. */
export function slotChoices(actor, activity) {
    const item = activity?.item;
    if (item?.type !== 'spell' || !activity.requiresSpellSlot) return [];
    const out = [];
    for (const [key, slot] of Object.entries(actor.system.spells ?? {})) {
        if (!slot?.max || !(slot.value > 0) || !(slot.level >= item.system.level)) continue;
        const name = key === 'pact' ? game.i18n.localize(CONFIG.DND5E.spellcasting.pact?.label ?? 'pact') : (CONFIG.DND5E.spellLevels[slot.level] ?? key);
        out.push({ key, level: slot.level, label: `${name} (${slot.value}/${slot.max})` });
    }
    return out.sort((a, b) => a.level - b.level);
}

/**
 * How far the readied activity reaches: melee reach, touch, the area of a self-range activity, or
 * normal range. `source` names which, for the dialog's note.
 * @returns {{distance: number, long: number|null, source: string}}
 */
export function activityReach(activity) {
    if (!activity) return { distance: 5, long: null, source: 'Default' };
    const range = activity.range ?? {};
    const melee = activity.type === 'attack' && activity.attack?.type?.value === 'melee';
    if (melee) return { distance: Number(range.reach) || 5, long: null, source: 'Reach' };
    if (range.units === 'touch') return { distance: Number(range.reach) || 5, long: null, source: 'Touch' };
    if (range.units === 'self') {
        const size = Number(activity.target?.template?.size);
        return size ? { distance: size, long: null, source: 'Area' } : { distance: 5, long: null, source: 'Default' };
    }
    const normal = Number(range.value);
    if (normal) return { distance: normal, long: Number(range.long) || null, source: 'Range' };
    return { distance: 30, long: null, source: 'Default' };
}

export const defaultDistance = (activity) => activityReach(activity).distance;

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
 * Ask what to ready and when, then ready it.
 * @param {Actor5e} actor
 * @param {object} [options]
 * @param {TokenDocument} [options.token]
 */
export async function openReadyDialog(actor, { token = tokenFor(actor) } = {}) {
    if (!actor?.isOwner) return;
    const existing = readiedEffect(actor);
    let all = false;
    const target = game.user.targets.first()?.document ?? null;

    const content = () => {
        const choices = readyChoices(actor, { all });
        const triggers = Object.keys(TRIGGERS).map(k => option(k, t(`Trigger.${k}.Label`), k === 'enter')).join('');
        const who = WHO.map(k => option(k, k === 'target' ? t('Who.targetNamed', { name: target?.name ?? t('Who.noTarget') }) : t(`Who.${k}`), k === 'hostile')).join('');
        return `<div class="readied-dialog">
            ${existing ? `<p class="hint">${t('Dialog.Replaces', { name: esc(existing.name) })}</p>` : ''}
            <div class="form-group"><label>${t('Dialog.Action')}</label>
                <select name="activity">${choices.map(c => option(c.uuid, c.label)).join('')}${option('', t('Dialog.Other'))}</select></div>
            <div class="form-group"><label>${t('Dialog.ShowAll')}</label><input type="checkbox" name="all" ${all ? 'checked' : ''}></div>
            <div class="form-group" data-slot><label>${t('Dialog.Slot')}</label><select name="slot"></select></div>
            <div class="form-group"><label>${t('Dialog.Trigger')}</label><select name="trigger">${triggers}</select></div>
            <div class="form-group" data-distance><label>${t('Dialog.Distance')}</label><input type="number" name="distance" min="0" step="any">
                <p class="hint" data-range-note></p></div>
            <div class="form-group"><label>${t('Dialog.Who')}</label><select name="who">${who}</select></div>
            <div class="form-group stacked"><label>${t('Dialog.Notes')}</label><input type="text" name="description" placeholder="${esc(t('Dialog.NotesHint'))}"></div>
        </div>`;
    };

    const wire = (root) => {
        const form = root.querySelector('.readied-dialog');
        const field = (n) => form.querySelector(`[name="${n}"]`);
        const update = (resetDistance) => {
            const activity = field('activity').value ? fromUuidSync(field('activity').value) : null;
            const slots = slotChoices(actor, activity);
            field('slot').innerHTML = slots.map(s => option(s.key, s.label)).join('');
            form.querySelector('[data-slot]').hidden = !slots.length;
            form.querySelector('[data-distance]').hidden = !TRIGGERS[field('trigger').value]?.range;
            const reach = activityReach(activity);
            if (resetDistance) field('distance').value = reach.distance;
            const units = canvas.scene?.grid.units ?? '';
            const note = activity ? t(`Range.${reach.source}${reach.long ? 'Long' : ''}`, { name: activity.item.name, distance: reach.distance, long: reach.long, units }) : '';
            const beyond = activity && Number(field('distance').value) > Math.max(reach.distance, reach.long ?? 0);
            form.querySelector('[data-range-note]').textContent = beyond ? `${note} ${t('Range.Beyond')}` : note;
        };
        field('distance').addEventListener('input', () => update(false));
        field('activity').addEventListener('change', () => update(true));
        field('trigger').addEventListener('change', () => update(false));
        field('all').addEventListener('change', (ev) => {
            all = ev.target.checked;
            form.outerHTML = content();
            wire(root);
        });
        update(true);
    };

    const result = await foundry.applications.api.DialogV2.wait({
        window: { title: t('Dialog.Title', { name: actor.name }), icon: 'fa-solid fa-hourglass-half' },
        position: { width: 440 },
        content: content(),
        render: (event, dialog) => wire(dialog.element),
        buttons: [{
            action: 'ready', label: t('Dialog.Ready'), icon: 'fa-solid fa-hourglass-half', default: true,
            callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
        }, { action: 'cancel', label: t('Dialog.Cancel') }],
        rejectClose: false
    });
    if (!result || result === 'cancel') return;
    return ready(actor, { ...result, token, targetUuid: result.who === 'target' ? target?.uuid ?? null : null });
}

/**
 * Ready an action. Replaces any readied action the actor already has.
 * @param {Actor5e} actor
 * @param {object} config
 * @param {string} [config.activity]     activity uuid; empty for a described action
 * @param {string} [config.slot]         spell slot key for a readied spell
 * @param {string} config.trigger        a TRIGGERS key
 * @param {number} [config.distance]
 * @param {string} config.who            a WHO key
 * @param {string} [config.targetUuid]   the creature for who "target"
 * @param {string} [config.description]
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

    const previous = readiedEffect(actor);
    if (previous) await endReadied(previous);

    // a readied spell spends its slot now and is held with concentration
    let slot = null, spellLevel = null, holding = null;
    if (item?.type === 'spell') {
        const slots = slotChoices(actor, activity);
        if (activity.requiresSpellSlot) {
            const chosen = slots.find(s => s.key === config.slot) ?? slots[0];
            if (!chosen) return ui.notifications.warn(t('Notify.NoSlot', { name: item.name }));
            slot = chosen.key;
            spellLevel = chosen.level;
            await actor.update({ [`system.spells.${slot}.value`]: actor.system.spells[slot].value - 1 });
        }
        if (actor.concentration?.effects?.size) {
            const ok = await foundry.applications.api.DialogV2.confirm({
                window: { title: t('Dialog.Title', { name: actor.name }) },
                content: `<p>${t('Dialog.EndConcentration')}</p>`
            });
            if (!ok) return;
            await actor.endConcentration();
        }
        holding = await actor.beginConcentrating(activity, { name: t('HoldingName', { name: item.name }) });
    }

    const label = item ? (item.system.activities.size > 1 ? `${item.name}: ${activity.name}` : item.name) : config.description;
    const data = {
        activityUuid: activity?.uuid ?? null,
        label,
        description: config.description ?? '',
        trigger: config.trigger,
        distance: range ? Number(config.distance) || defaultDistance(activity) : null,
        who: config.who,
        targetUuid: config.targetUuid ?? null,
        tokenUuid: token?.uuid ?? null,
        slot, spellLevel
    };
    const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{
        name: t('EffectName', { name: label }),
        img: item?.img ?? 'icons/svg/clockwork.svg',
        origin: holding?.uuid ?? item?.uuid ?? null,
        description: `<p>${esc(describeTrigger(data))}</p>${data.description ? `<p>${esc(data.description)}</p>` : ''}`,
        duration: { expiry: 'targetStart' },
        showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS,
        flags: {
            [MODULE_ID]: { readied: data },
            ...(holding ? { dnd5e: { dependentOn: holding.uuid } } : {})
        }
    }]);

    if (range) {
        const created = await call(game.users.activeGM, 'createRegion', { effectUuid: effect.uuid, tokenUuid: token.uuid, distance: data.distance, mode: config.trigger }, 30000);
        if (!created) ui.notifications.warn(t('Notify.NoRegion'));
    }
    await announce(actor, effect, 'Announce');
    return effect;
}

/** Run on the active GM: the trigger zone, attached to the token and dependent on the effect. */
export async function createRegion({ effectUuid, tokenUuid, distance, mode }) {
    const token = await fromUuid(tokenUuid);
    const effect = await fromUuid(effectUuid);
    if (!token || !effect) return null;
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
    const holding = holdingFor(effect);
    if (holding) await holding.delete();
    else if (actor.effects.has(effect.id)) await effect.delete();
    if (reasonKey) await announce(actor, effect, reasonKey);
}

/** A chat card to the actor's owners and the GM. */
export async function announce(actor, effect, key) {
    const data = readiedData(effect);
    const live = key === 'Announce';
    const buttons = live ? `<div class="readied-buttons">
        <button type="button" data-readied="release" data-effect="${esc(effect.uuid)}"><i class="fa-solid fa-bolt"></i> ${t('Card.Release')}</button>
        <button type="button" data-readied="cancel" data-effect="${esc(effect.uuid)}"><i class="fa-solid fa-xmark"></i> ${t('Card.Cancel')}</button>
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
