/**
 * Pure rules: no Foundry globals, so they can be unit tested with node.
 */

/**
 * How far an activity reaches: melee reach, touch, the area of a self-range activity, or normal
 * range. `source` names which, for the dialog's note.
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

/** Are two tokens on opposite sides? A neutral readier treats anyone non-neutral as hostile. */
export function hostile(readier, other) {
    const a = readier?.disposition ?? 0;
    const b = other?.disposition ?? 0;
    if (a === 0) return b !== 0;
    return a * b < 0;
}

/** Does the other token pass the readied action's "who"? */
export function matches(data, readier, other) {
    if (!other || other.uuid === readier?.uuid || (other.actor && other.actor === readier?.actor)) return false;
    if (data.who === 'target') return other.uuid === data.targetUuid;
    if (data.who === 'any') return true;
    if (data.who === 'ally') return (readier?.disposition ?? 0) !== 0 && readier.disposition === other.disposition;
    return hostile(readier, other);
}

/** Does release ask which creature to target? */
export function needsConfirm(data, readier, trigger) {
    if (data.confirm === 'always') return true;
    if (data.confirm === 'never') return false;
    return !trigger || !hostile(readier, trigger);
}
