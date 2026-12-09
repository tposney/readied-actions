export const MODULE_ID = 'readied-actions';
export const BEHAVIOR_TYPE = `${MODULE_ID}.trigger`;

export const t = (key, data) => data
    ? game.i18n.format(`READIED.${key}`, data)
    : game.i18n.localize(`READIED.${key}`);

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** Triggers by kind; `range` ones use a region (around the readied token, or around a `place` chosen on the map). */
export const TRIGGERS = {
    enter: { range: true },
    leave: { range: true },
    moves: { range: true },
    place: { range: true, place: true },
    attacked: {},
    turnStart: {},
    turnEnd: {},
    attack: {},
    cast: {},
    use: {},
    manual: {}
};

export const WHO = ['hostile', 'any', 'ally', 'target'];

/** When release asks which creature to target. */
export const CONFIRM = ['unlessHostile', 'always', 'never'];

export const midiActive = () => !!game.modules.get('midi-qol')?.active && !!globalThis.MidiQOL;

/**
 * midi's deferred-uses service (midi-next): a readied use pays now and waits, released or dropped through it. Absent
 * with an older midi or without midi: the module pays and replays the use itself.
 */
export const deferredService = () => (midiActive() && globalThis.MidiQOL?.deferred) || null;

/** Readied data on an effect, or undefined. */
export const readiedData = (effect) => effect?.flags?.[MODULE_ID]?.readied;

/** The actor's current readied effect. */
export const readiedEffect = (actor) => actor?.effects.find(e => readiedData(e));

/** Report an unexpected failure: a notice for the user, the error in the console. */
export function reportFailure(what, err) {
    console.error(`readied-actions | ${what} failed`, err);
    ui.notifications.error(t(`Notify.${what}Failed`));
}

/** midi watches a readied use's trigger and asks its owner (midi-next): the module's own watchers stand down for it */
export const midiWatchesTriggers = () => !!deferredService()?.watchesTriggers;

/** The request type midi asks the owner with when it watches the trigger: the module's own prompt */
export const PROMPT_REQUEST = `${MODULE_ID}.prompt`;
