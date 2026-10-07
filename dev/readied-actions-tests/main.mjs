// Readied Actions test suite (Quench). Runs on "test scene" of the quench test world (actor1, actor2,
// actor3 on the party side, Orc1, Orc2 and Skeleton1 hostile) and restores the world after each test.
import { registerArmingTests } from './batches/01-arming.mjs';
import { registerReadyingTests } from './batches/02-readying.mjs';
import { registerMovementTests } from './batches/03-movement.mjs';
import { registerTurnTests } from './batches/04-turns.mjs';

Hooks.on('quenchReady', (quench) => {
    for (const register of [registerArmingTests, registerReadyingTests, registerMovementTests, registerTurnTests]) register(quench);
});
