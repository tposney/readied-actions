import { MODULE_ID, BEHAVIOR_TYPE, CONFIRM, t, midiActive, readiedData, readiedEffect, reportFailure, deferredService, midiWatchesTriggers, PROMPT_REQUEST } from './constants.mjs';
import { initSocket, registerHandler } from './socket.mjs';
import { readyDialog, ready, createRegion, endReadied, refundReadied, holdingFor, tokenFor, announce } from './ready.mjs';
import { release, promptHandler, midiPromptHandler } from './release.mjs';
import { ReadiedTriggerBehavior, onTurnChange, registerActivityHooks } from './triggers.mjs';
import { arm, disarm, isArmed, toggleArmed, registerCapture } from './arm.mjs';

/** Ready an item: straight to the trigger dialog, or through dnd5e's activity choice. */
async function readyItem(item) {
    const actor = item.actor;
    const activities = item.system.activities;
    if (!actor || !activities?.size) return;
    if (activities.size === 1) return readyDialog(actor, { activity: activities.contents[0] });
    arm(actor, tokenFor(actor));
    const used = await item.use();
    if (isArmed(actor) && !used) disarm(actor, { quiet: true });
}

Hooks.once('init', () => {
    CONFIG.RegionBehavior.dataModels[BEHAVIOR_TYPE] = ReadiedTriggerBehavior;
    CONFIG.RegionBehavior.typeIcons[BEHAVIOR_TYPE] = 'fa-solid fa-hourglass-half';

    game.settings.register(MODULE_ID, 'promptTimeout', {
        name: 'READIED.Settings.PromptTimeout.Name',
        hint: 'READIED.Settings.PromptTimeout.Hint',
        scope: 'world', config: true, type: Number, default: 30,
        range: { min: 0, max: 300, step: 5 }
    });
    game.settings.register(MODULE_ID, 'confirmTarget', {
        name: 'READIED.Settings.ConfirmTarget.Name',
        hint: 'READIED.Settings.ConfirmTarget.Hint',
        scope: 'world', config: true, type: String, default: 'unlessHostile',
        choices: Object.fromEntries(CONFIRM.map(k => [k, `READIED.Confirm.${k}`]))
    });

    game.keybindings.register(MODULE_ID, 'arm', {
        name: 'READIED.Keybinding.Arm.Name',
        hint: 'READIED.Keybinding.Arm.Hint',
        editable: [],
        onDown: () => {
            const token = canvas.tokens?.controlled[0];
            if (!token?.actor?.isOwner) return ui.notifications.warn(t('Notify.SelectToken'));
            toggleArmed(token.actor, token.document);
            return true;
        }
    });

    game.modules.get(MODULE_ID).api = { arm, disarm, isArmed, readyDialog, readyItem, ready, release, endReadied, readiedEffect };
});

Hooks.once('ready', () => {
    initSocket();
    registerHandler('prompt', promptHandler);
    // midi-next watches triggers and asks with the module's prompt
    if (midiWatchesTriggers()) MidiQOL.requests.registerHandler(PROMPT_REQUEST, midiPromptHandler);
    registerHandler('createRegion', (data) => game.user.isGM ? createRegion(data) : null);
    registerActivityHooks();
    registerCapture();
});

Hooks.on('combatTurnChange', onTurnChange);

// midi dropped a readied use (its lapse, lost concentration, its card's Drop): the readied action ends with it. midi
// raises this on the client the use runs on (its owner's, else the GM's), which may delete the effect
Hooks.on('midi-qol.deferredDropped', (id) => {
    const owned = (effect) => readiedData(effect)?.deferredId === id && effect.isOwner;
    for (const actor of game.actors) {
        const effect = actor.effects.find(owned);
        if (effect) return effect.delete();
    }
    for (const scene of game.scenes) for (const token of scene.tokens) {
        const effect = token.actorLink ? null : token.actor?.effects.find(owned);
        if (effect) return effect.delete();
    }
});

// midi released a readied use (the module's button, or a trigger midi watched): the readied action ends, announced once,
// on the client the use runs on, by an owner of the effect
Hooks.on('midi-qol.deferredReleased', async (workflow) => {
    const id = workflow?.itemCardUuid;
    const effect = game.actors.contents.concat(game.scenes.contents.flatMap(s => s.tokens.contents.filter(t => !t.actorLink).map(t => t.actor)))
        .map(actor => readiedEffect(actor)).find(e => readiedData(e)?.deferredId === id);
    if (!effect?.isOwner) return;
    const actor = effect.parent;
    await endReadied(effect);
    await announce(actor, effect, 'Released');
});

// a readied effect deleted while midi's use still waits: the use is dropped by the client that deleted it. A readied
// spell needs nothing here: midi ends its concentration, and drops the use with it
Hooks.on('deleteActiveEffect', (effect, options, userId) => {
    const data = readiedData(effect);
    const service = deferredService();
    if (!data?.deferredId || !service || userId !== game.user.id || effect.flags?.dnd5e?.dependentOn) return;
    if (service.list().some(use => use.id === data.deferredId)) service.drop(data.deferredId);
});

// midi ends a concentration once its last dependent goes; without midi, end the held one ourselves
Hooks.on('deleteActiveEffect', (effect) => {
    if (midiActive() || !game.users.activeGM?.isSelf || !readiedData(effect)) return;
    const holding = holdingFor(effect);
    if (holding && !holding.getDependents().length) holding.delete();
});

// click arms the next use; right-click opens the list
Hooks.on('renderTokenHUD', (hud, html) => {
    const actor = hud.document?.actor;
    if (!actor?.isOwner) return;
    const readied = readiedEffect(actor);
    const armed = isArmed(actor);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `control-icon${armed || readied ? ' active' : ''}`;
    button.dataset.tooltip = armed ? t('HUD.Armed') : readied ? `${readied.name}<br>${t('HUD.Hint')}` : t('HUD.Hint');
    button.setAttribute('aria-label', t('HUD.Ready'));
    button.innerHTML = `<i class="fa-solid ${armed ? 'fa-hourglass-start' : 'fa-hourglass-half'}" inert></i>`;
    button.addEventListener('click', () => toggleArmed(actor, hud.document));
    button.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        hud.close();
        readyDialog(actor, { token: hud.document }).catch(err => reportFailure('Ready', err));
    });
    html.querySelector('.col.left')?.append(button);
});

Hooks.on('dnd5e.getItemContextOptions', (item, options) => {
    if (!item.actor?.isOwner || !item.system.activities?.size) return;
    options.push({
        label: 'READIED.Menu.Ready',
        icon: 'fa-solid fa-hourglass-half',
        onClick: () => readyItem(item).catch(err => reportFailure('Ready', err))
    });
});

Hooks.on('renderChatMessageHTML', (message, html) => {
    for (const button of html.querySelectorAll('[data-readied]')) {
        const effect = fromUuidSync(button.dataset.effect, { strict: false });
        if (!effect?.isOwner || ('gm' in button.dataset && !game.user.isGM)) {
            button.disabled = true;
            if ('gm' in button.dataset) button.hidden = !game.user.isGM;
            continue;
        }
        button.addEventListener('click', async () => {
            const live = fromUuidSync(button.dataset.effect, { strict: false });
            if (!live) return ui.notifications.info(t('Notify.Gone'));
            const action = button.dataset.readied;
            try {
                if (action === 'release') await release(live, null);
                else if (action === 'refund') await refundReadied(live);
                else await endReadied(live, 'Cancelled');
            } catch (err) {
                reportFailure(action === 'release' ? 'Release' : 'Cancel', err);
            }
        });
    }
});
