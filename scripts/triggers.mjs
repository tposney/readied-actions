/**
 * Watching for triggers. Range triggers are a Region behaviour on the zone attached to the readied
 * token: core stops the mover at the boundary, the mover's client pauses the movement and waits for
 * the readied creature's user to decide. Turn triggers are watched by the active GM, activity
 * triggers by the user whose activity it was.
 */

import { MODULE_ID, BEHAVIOR_TYPE, TRIGGERS, t, midiActive, readiedData, readiedEffect } from './constants.mjs';
import { activityReach } from './ready.mjs';
import { call, deciderFor } from './socket.mjs';

/** The wait for an answer, beyond the prompt's own timeout, before movement resumes regardless. */
const ANSWER_GRACE = 120;

const pending = new Set();

const readierToken = (data) => fromUuidSync(data.tokenUuid ?? '', { strict: false });

/** Are two tokens on opposite sides? A neutral readier treats anyone non-neutral as hostile. */
export function hostile(readier, other) {
    const a = readier?.disposition ?? 0;
    const b = other?.disposition ?? 0;
    if (a === 0) return b !== 0;
    return a * b < 0;
}

/** Does the other token pass the readied action's "who"? */
export function matches(data, readier, other) {
    if (!other || other.uuid === readier?.uuid || other.actor === readier?.actor) return false;
    if (data.who === 'target') return other.uuid === data.targetUuid;
    if (data.who === 'any') return true;
    if (data.who === 'ally') return (readier?.disposition ?? 0) !== 0 && readier.disposition === other.disposition;
    return hostile(readier, other);
}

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
        if (effect) out.set(effect.uuid, effect);
    }
    return [...out.values()];
}

export class ReadiedTriggerBehavior extends foundry.data.regionBehaviors.RegionBehaviorType {
    static LOCALIZATION_PREFIXES = [`BEHAVIOR.TYPES.${BEHAVIOR_TYPE}`, 'BEHAVIOR.TYPES.base'];

    static defineSchema() {
        const { StringField } = foundry.data.fields;
        return {
            effectUuid: new StringField({ required: true, blank: false }),
            mode: new StringField({ required: true, initial: 'enter', choices: { enter: 'READIED.Trigger.enter.Label', leave: 'READIED.Trigger.leave.Label' } })
        };
    }

    static async _onMoveIn(event) {
        if (this.mode === 'enter') await this._onBoundary(event, 'enter');
    }

    static async _onMoveOut(event) {
        if (this.mode === 'leave') await this._onBoundary(event, 'leave');
    }

    static events = {
        [CONST.REGION_EVENTS.TOKEN_MOVE_IN]: this._onMoveIn,
        [CONST.REGION_EVENTS.TOKEN_MOVE_OUT]: this._onMoveOut
    };

    /** Runs on the mover's client, the only one that may pause the movement. */
    async _onBoundary(event, mode) {
        if (!event.user.isSelf) return;
        const effect = fromUuidSync(this.effectUuid, { strict: false });
        const data = readiedData(effect);
        const token = event.data.token;
        if (!data || !matches(data, readierToken(data), token)) return;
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
        if (data.trigger === 'turnEnd' && matches(data, readier, ended)) {
            requestRelease(effect, ended, t('Reason.turnEnd', { name: ended.name }));
        } else if (data.trigger === 'turnStart' && matches(data, readier, started)) {
            requestRelease(effect, started, t('Reason.turnStart', { name: started.name }));
        }
    }
}

const ACTIVITY_TRIGGERS = {
    attack: (activity) => activity.type === 'attack',
    cast: (activity) => activity.item?.type === 'spell',
    use: () => true
};

/** Activity triggers, on the client that used the activity, once it has resolved. */
export function onActivityUsed(activity, token) {
    if (!activity || !token?.parent) return;
    for (const effect of readiedOnScene(token.parent)) {
        const data = readiedData(effect);
        const test = ACTIVITY_TRIGGERS[data.trigger];
        if (!test?.(activity) || !matches(data, readierToken(data), token)) continue;
        const key = activity.type === 'attack' ? 'attack' : activity.item?.type === 'spell' ? 'cast' : 'use';
        requestRelease(effect, token, t(`Reason.${key}`, { name: token.name, action: activity.item?.name ?? activity.name }));
    }
}

export function registerActivityHooks() {
    if (midiActive()) {
        Hooks.on('midi-qol.RollComplete', (workflow) => {
            const token = workflow.token?.document ?? workflow.token;
            onActivityUsed(workflow.activity, token);
        });
    } else {
        Hooks.on('dnd5e.postUseActivity', (activity) => {
            const actor = activity.actor;
            const token = actor?.isToken ? actor.token : actor?.getActiveTokens(false, true)[0];
            onActivityUsed(activity, token);
        });
    }
}
