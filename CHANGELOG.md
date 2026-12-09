# Changelog

## 0.2.0 (unreleased, midi-next branch)
- With midi-next: readied through midi's deferred uses (Ready costs the action; release spends the reaction, refused and kept while it is spent; held concentration, lapse and refund by midi).
- With midi-next watching triggers: turns, uses and moves are noticed by midi (a mover stopped in the first space within the distance; no zone), the owner asked once with the module's prompt, worded as before; the readied action ends when midi releases it.
- With midi's hub running: the release question is answered in its inbox (a choice per creature in reach, Hold).
- Tests: their combat is always their own; a move waits for the token to arrive; requests kept in the module's dialogs except 4.6 (the inbox).
- New triggers: moves near you, comes to a place (clicked on the map), is attacked (released at the attacker).
- A trigger needs the readier to perceive the creature (midi's senses, else core's detection modes).
- With midi-next: pushes and teleports set off movement triggers once they land; a mover on another level is ignored. "midi-qol 15" wording corrected to midi-next (14.20).
- With midi-next: the armed use is caught at midi's use.preTargeting point (no libWrapper conflict warning), activity triggers come from midi's use.completed fact (no deprecation warnings), and midi's lapse alone ends the readied effect (no "does not exist" error from two deletes).
- Tests 3.6–3.9 (moves, place, teleport, unseen) and 4.7 (attacked).

## 0.1.0
- First version: Ready dialog, range, turn and activity triggers, held spells, release prompt.
