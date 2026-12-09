/**
 * Arm, then use: once an actor is armed, its next activity use is readied instead of used.
 *
 * With midi-next the use is caught at midi's first use point (use.preTargeting); with an older midi by wrapping each
 * activity class's `use`. Either way the use never gets to midi's target and range checks or its preTargeting macros.
 * Without midi, `dnd5e.preUseActivity` comes before the usage dialog and any spending, which is early enough.
 */

import { MODULE_ID, t, midiActive, reportFailure } from './constants.mjs';
import { readyDialog } from './ready.mjs';

/** Actor uuid → the token it was armed from. Per client: arming and using happen on one. */
const armed = new Map();

/** Actors whose readied action is being released; their uses are never caught. */
const releasing = new Set();

export const isArmed = (actor) => !!actor && armed.has(actor.uuid);

/** Run a release without it being caught as the next armed use. */
export async function bypass(actor, fn) {
    releasing.add(actor.uuid);
    try {
        return await fn();
    } finally {
        releasing.delete(actor.uuid);
    }
}

export function arm(actor, token = null) {
    armed.set(actor.uuid, token);
    ui.notifications.info(t('Notify.Armed', { name: actor.name }));
    refreshHUD();
}

export function disarm(actor, { quiet = false } = {}) {
    if (!armed.delete(actor.uuid)) return;
    if (!quiet) ui.notifications.info(t('Notify.Disarmed', { name: actor.name }));
    refreshHUD();
}

export const toggleArmed = (actor, token) => (isArmed(actor) ? disarm(actor) : arm(actor, token));

function refreshHUD() {
    if (canvas.hud?.token?.rendered) canvas.hud.token.render();
}

/** The real activity behind the clone dnd5e and midi work on. */
const realActivity = (activity) => fromUuidSync(activity.uuid, { strict: false }) ?? activity;

/** Catch an armed use. Returns true when caught. */
function capture(activity) {
    const actor = activity?.actor;
    if (!isArmed(actor) || releasing.has(actor.uuid)) return false;
    const token = armed.get(actor.uuid);
    disarm(actor, { quiet: true });
    readyDialog(actor, { activity: realActivity(activity), token: token ?? undefined }).catch(err => reportFailure('Ready', err));
    return true;
}

export function registerCapture() {
    // midi-next: the use's first point, before its targets are worked out (ahead of onUse macros); cancelled, the use never starts
    const interception = midiActive() ? globalThis.MidiQOL?.interception : null;
    if (interception?.register && interception.useOrder) {
        interception.register('use.preTargeting', `${MODULE_ID}.capture`, (point) => {
            if (capture(point.workflow?.activity)) point.cancel();
        }, { priority: interception.useOrder.onUse + 100 });
        return;
    }
    if (midiActive() && globalThis.libWrapper) {
        const seen = new Set();
        for (const [type, config] of Object.entries(CONFIG.DND5E.activityTypes)) {
            const proto = config.documentClass?.prototype;
            if (!proto?.use || seen.has(proto)) continue;
            seen.add(proto);
            libWrapper.register(MODULE_ID, `CONFIG.DND5E.activityTypes.${type}.documentClass.prototype.use`, function (wrapped, ...args) {
                if (capture(this)) return Promise.resolve(undefined);
                return wrapped(...args);
            }, 'MIXED');
        }
    } else {
        Hooks.on('dnd5e.preUseActivity', (activity) => (capture(activity) ? false : undefined));
    }
}
