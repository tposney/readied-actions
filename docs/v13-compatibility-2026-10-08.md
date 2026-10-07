# v13 compatibility (Foundry v13, dnd5e 5.3.3, midi-qol-13x)

Investigated 2026-10-08 from source; nothing run. Deferred until later.

## Works unchanged
- **Core:** region behaviour registration, `TOKEN_MOVE_IN`/`TOKEN_MOVE_OUT` with `pauseMovement` and `movementAnimationPromise`, `combatTurnChange`, `renderTokenHUD` (same `.col.left`), `renderChatMessageHTML`, DialogV2 with `render`, `FormDataExtended`, `canvas.tokens.setTargets`, `viewedScene`, `game.users.activeGM`, the socket.
- **Catching an armed use:** libWrapper on `CONFIG.DND5E.activityTypes.*.documentClass.prototype.use`, and `dnd5e.preUseActivity`.
- **dnd5e 5.3.3:**
  - spell payment: `_prepareUsageConfig`, `_requiresConfigurationDialog`, `metadata.usage.dialog.create`, `_prepareUsageScaling`, `consume()` (records `data.system.deltas`), `refund(consumed)`;
  - spell data: `system.prepared` (number), `canPrepare`, `requiresSpellSlot`, `favorites`, `relativeUUID`;
  - concentration: `beginConcentrating`, `dependentOn`.
- **midi-qol-13x:**
  - `completeActivityUse` with `targetUuids`, `ignoreUserTargets`, `spellLevel` (MidiActivityMixin.ts:739), `workflowOptions.castUsesReaction` (:807) and `targetConfirmation: "none"`;
  - exports `checkActivityRange`, `hasUsedReaction`, `setReactionUsed`; the `RollComplete` hook;
  - `MidiRegionDocument` tracks `dependentOn`.

## Needs a shim

| What | v14 / dnd5e 6 | v13 / dnd5e 5.3.3 | Plan |
|---|---|---|---|
| Lapse at the next turn | `duration.expiry: "targetStart"` (dnd5e 6 `PSEUDO_EXPIRIES`) | no `duration.expiry` in core, no pseudo-expiries | GM deletes the readied effect on `combatTurnChange` when the actor's turn starts. Not DAE's `turnStart` special duration: it needs times-up and races our deletion (CLAUDE.md #20). |
| Token icon | `showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS` | no `showIcon` field or constant; only temporary effects show | Give the effect its own status (makes it temporary); guard the constant, which is undefined on v13. |
| Item context menu | `{label, icon: class, onClick, visible}` | `{name, icon: HTML, callback, condition}` | Build per `game.release.generation`. |
| Region removal | confirmed via dependents with midi on v14 | likely via midi's mixin; unknown without midi | GM fallback on `deleteActiveEffect`: delete regions with `flags.readied-actions.effectUuid`. Useful on v14 too. |

## Needs replacing: the range zone
v13 has no `RegionDocument.createTokenEmanation`, no `attachment.token`, and no emanation shape.
- **Build the region directly on the GM:**
  - one rectangle per grid square within reach of the token edge (`canvas.grid.measurePath`), so 5e grid distance is matched; shapes merge, so 5 ft = 8 squares;
  - above about 30 ft, a circle with radius distance + half the token size.
- **Follow the token:** rebuild the shapes on the readier's `moveToken` (shoves).
- **Elevation band:** set it as `createTokenEmanation` does: bottom = elevation − range, top = elevation + depth + range.

## Estimate
- **Code:** about 115 lines draft, 150–300 realistic (`compat.mjs` plus wiring).
- **Module versions:** module.json minimums Foundry 13, dnd5e 5.3.0.
- **Testing:** doubles the test matrix (v13 with and without midi).
