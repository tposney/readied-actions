/**
 * Watching for triggers. Range triggers are a Region behaviour on the zone attached to the readied
 * token: core stops the mover at the boundary, the mover's client pauses the movement and waits for
 * the readied creature's user to decide. Turn triggers are watched by the active GM, activity
 * triggers by the user whose activity it was.
 */

import { MODULE_ID, BEHAVIOR_TYPE, TRIGGERS, t, midiActive, readiedData, readiedEffect } from './constants.mjs';
import { activityReach, hostile, matches } from './logic.mjs';
import { call, deciderFor } from './socket.mjs';

export { hostile, matches };

/** The wait for an answer, beyond the prompt's own timeout, before movement resumes regardless. */
const ANSWER_GRACE = 120;

const pending = new Set();

const readierToken = (data) => fromUuidSync(data.tokenUuid ?? '', { strict: false });

/** Edge-to-edge distance between two tokens, in scene units, without midi. */
function tokenDistance(a, b) {
    const grid = a.parent.grid;
    const ca = a.object?.center ?? { x: a.x + a.width * grid.size / 2, y: a.y + a.height * grid.size / 2 };
    const cb = b.object?.center ?? { x: b.x + b.width * grid.size / 2, y: b.y + b.height * grid.size / 2 };
    const centre = canvas.grid.measurePath([ca, cb]).distance;
    const edge = (Math.max(a.width, a.height) + Math.max(b.width, b.height) - 2) * grid.distance / 2;
    return Math.max(grid.distance, centre - edge);
}

/**
 * Can the readier perceive the creature? A readied trigger is a circumstance it perceives. With midi, midi's senses
 * (sight, the other detection modes); without, core's detection modes from the readier's vision. A readier without
 * sight, or one not drawn on this client, perceives everything.
 */
export function perceives(readier, other) {
    if (!readier || !other) return true;
    if (midiActive() && MidiQOL.canSense) {
        if (!readier.object || !other.object) return true;
        return MidiQOL.canSense(readier, other, ['all'], { forceVision: true });
    }
    const observer = readier.object, target = other.object;
    if (!observer || !target || !observer.hasSight) return true;
    try {
        const source = observer.vision ?? (() => {
            const detached = new CONFIG.Canvas.visionSourceClass({ sourceId: `${observer.sourceId}.readied`, object: observer });
            detached.initialize(observer._getVisionSourceData());
            return detached;
        })();
        const config = canvas.visibility._createVisibilityTestConfig(target.center, { tolerance: target.w / 4, object: target });
        const modes = Array.isArray(readier.detectionModes) ? readier.detectionModes : Object.entries(readier.detectionModes ?? {}).map(([id, m]) => ({ id, ...m }));
        for (const mode of [{ id: 'basicSight', enabled: true, range: readier.sight?.range ?? null }, ...modes]) {
            if (mode.enabled === false) continue;
            const detection = CONFIG.Canvas.detectionModes[mode.id];
            if (detection?.testVisibility(source, mode, config)) return true;
        }
        return false;
    } catch (err) {
        console.warn('readied-actions | perception check', err);
        return true;
    }
}

/**
 * Can the readied activity reach the trigger creature? Areas centred on the readier are not
 * checked; a described action has nothing to check.
 */
export function inRange(data, trigger) {
    const activity = data.activityUuid ? fromUuidSync(data.activityUuid, { strict: false }) : null;
    const readier = readierToken(data);
    if (!activity || !trigger || !readier || activity.range?.units === 'self') return true;
    if (midiActive()) return MidiQOL.checkActivityRange(activity, readier.object ?? readier, new Set([trigger.object ?? trigger]), false)?.result !== 'fail';
    const { distance, long } = activityReach(activity);
    return tokenDistance(readier, trigger) <= Math.max(distance, long ?? 0);
}

/**
 * Ask the readied creature's user, and wait for the answer and any release to finish. Out of
 * range, a turn or activity trigger is dropped; a range trigger still asks, with a warning, as its
 * distance was chosen.
 * @returns {Promise<boolean|null>}
 */
export async function requestRelease(effect, trigger, reason) {
    if (pending.has(effect.uuid)) return null;
    const data = readiedData(effect);
    if (data.trigger !== 'leave' && !inRange(data, trigger)) {
        if (!TRIGGERS[data.trigger]?.range) return null;
        reason = `${reason} ${t('Reason.OutOfRange', { action: data.label })}`;
    }
    pending.add(effect.uuid);
    try {
        const seconds = game.settings.get(MODULE_ID, 'promptTimeout');
        const timeout = seconds > 0 ? (seconds + ANSWER_GRACE) * 1000 : 0;
        const scene = trigger?.parent ?? readierToken(data)?.parent ?? null;
        return await call(deciderFor(effect.parent, scene), 'prompt', { effectUuid: effect.uuid, tokenUuid: trigger?.uuid ?? null, reason }, timeout);
    } finally {
        pending.delete(effect.uuid);
    }
}

/** Readied effects of the creatures on a scene. */
export function readiedOnScene(scene) {
    const out = new Map();
    for (const token of scene?.tokens ?? []) {
        const effect = readiedEffect(token.actor);
        // midi watches this one's trigger
        if (effect && !readiedData(effect)?.midiWatched) out.set(effect.uuid, effect);
    }
    return [...out.values()];
}

export class ReadiedTriggerBehavior extends foundry.data.regionBehaviors.RegionBehaviorType {
    static LOCALIZATION_PREFIXES = [`BEHAVIOR.TYPES.${BEHAVIOR_TYPE}`, 'BEHAVIOR.TYPES.base'];

    static defineSchema() {
        const { StringField } = foundry.data.fields;
        return {
            effectUuid: new StringField({ required: true, blank: false }),
            mode: new StringField({ required: true, initial: 'enter', choices: { enter: 'READIED.Trigger.enter.Label', leave: 'READIED.Trigger.leave.Label', moves: 'READIED.Trigger.moves.Label', place: 'READIED.Trigger.place.Label' } })
        };
    }

    static async _onMoveIn(event) {
        if (['enter', 'place', 'moves'].includes(this.mode)) await this._onBoundary(event, this.mode);
    }

    static async _onMoveOut(event) {
        if (this.mode === 'leave') await this._onBoundary(event, 'leave');
    }

    /** Moving inside the zone: a "moves" trigger (core raises it after each step taken inside) */
    static async _onMoveWithin(event) {
        if (this.mode === 'moves') await this._onBoundary(event, 'moves');
    }

    static events = {
        [CONST.REGION_EVENTS.TOKEN_MOVE_IN]: this._onMoveIn,
        [CONST.REGION_EVENTS.TOKEN_MOVE_OUT]: this._onMoveOut,
        [CONST.REGION_EVENTS.TOKEN_MOVE_WITHIN]: this._onMoveWithin
    };

    /** Runs on the mover's client, the only one that may pause the movement. */
    async _onBoundary(event, mode) {
        if (!event.user.isSelf) return;
        const effect = fromUuidSync(this.effectUuid, { strict: false });
        const data = readiedData(effect);
        const token = event.data.token;
        if (!data || data.midiWatched || !matches(data, readierToken(data), token) || !perceives(readierToken(data), token)) return;
        if (pending.has(effect.uuid)) return;
        const resume = event.data.movement ? token.pauseMovement() : null;
        try {
            if (token.rendered) await token.object.movementAnimationPromise;
            const reason = t(`Reason.${mode}`, { name: token.name, distance: data.distance, units: token.parent.grid.units });
            await requestRelease(effect, token, reason);
        } finally {
            await resume?.();
        }
    }
}

/** Turn triggers, on the active GM. Expiry at the readier's own turn is dnd5e's `targetStart`. */
export function onTurnChange(combat, prior, current) {
    if (!game.users.activeGM?.isSelf) return;
    const ended = combat.combatants.get(prior?.combatantId)?.token;
    const started = combat.combatants.get(current?.combatantId)?.token;
    // a combat need not be linked to a scene; its tokens are
    const scene = combat.scene ?? started?.parent ?? ended?.parent ?? null;
    for (const effect of readiedOnScene(scene)) {
        const data = readiedData(effect);
        const readier = readierToken(data);
        if (data.trigger === 'turnEnd' && matches(data, readier, ended) && perceives(readier, ended)) {
            requestRelease(effect, ended, t('Reason.turnEnd', { name: ended.name }));
        } else if (data.trigger === 'turnStart' && matches(data, readier, started) && perceives(readier, started)) {
            requestRelease(effect, started, t('Reason.turnStart', { name: started.name }));
        }
    }
}

const ACTIVITY_TRIGGERS = {
    attack: (activity) => activity.type === 'attack',
    cast: (activity) => activity.item?.type === 'spell',
    use: () => true
};

/**
 * Activity triggers, on the client that used the activity, once it has resolved. "Is attacked" matches each creature
 * attacked, and is released at the attacker.
 */
export function onActivityUsed(activity, token, targets = []) {
    if (!activity || !token?.parent) return;
    for (const effect of readiedOnScene(token.parent)) {
        const data = readiedData(effect);
        const readier = readierToken(data);
        if (data.trigger === 'attacked') {
            if (activity.type !== 'attack' || !perceives(readier, token)) continue;
            const victim = targets.find(target => matches(data, readier, target));
            if (victim) requestRelease(effect, token, t('Reason.attacked', { name: token.name, victim: victim.name, action: activity.item?.name ?? activity.name }));
            continue;
        }
        const test = ACTIVITY_TRIGGERS[data.trigger];
        if (!test?.(activity) || !matches(data, readier, token) || !perceives(readier, token)) continue;
        const key = activity.type === 'attack' ? 'attack' : activity.item?.type === 'spell' ? 'cast' : 'use';
        requestRelease(effect, token, t(`Reason.${key}`, { name: token.name, action: activity.item?.name ?? activity.name }));
    }
}

/** A token set's member as a TokenDocument (midi 14.6.9+ sets hold TokenDocuments; older ones Tokens) */
const asDocument = (member) => member instanceof TokenDocument ? member : member?.document ?? null;

export function registerActivityHooks() {
    // midi-next: the use.completed fact, on the client of the user who made the use
    if (midiActive() && MidiQOL.facts?.register) {
        MidiQOL.facts.register('use.completed', `${MODULE_ID}.activityTriggers`, (fact) => {
            // the activity as the use ran it (its workflow), else the item's own
            const activity = (fact.workflowId ? MidiQOL.Workflow.cardView?.(fact.workflowId)?.activity : null)
                ?? (fact.activityUuid ? fromUuidSync(fact.activityUuid, { strict: false }) : null);
            const token = fact.tokenUuid ? fromUuidSync(fact.tokenUuid, { strict: false }) : null;
            const targets = (fact.targets ?? []).map(uuid => fromUuidSync(uuid, { strict: false })).filter(Boolean);
            onActivityUsed(activity, token, targets);
        }, { on: 'user' });
    } else if (midiActive()) {
        Hooks.on('midi-qol.RollComplete', (workflow) => {
            const targets = [...(workflow.targets ?? [])].map(asDocument).filter(Boolean);
            onActivityUsed(workflow.activity, asDocument(workflow.token), targets);
        });
    } else {
        Hooks.on('dnd5e.postUseActivity', (activity) => {
            const actor = activity.actor;
            const token = actor?.isToken ? actor.token : actor?.getActiveTokens(false, true)[0];
            onActivityUsed(activity, token, [...game.user.targets].map(target => target.document));
        });
    }
}
