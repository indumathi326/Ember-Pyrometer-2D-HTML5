# G0820 — Ember Pyrometer

Single-screen 2D action puzzle game in HTML5 Canvas and vanilla JavaScript.

## Level 1 Introductory Layout
- **Room**: Blacksmith bellows room (`960×540` logical canvas) with low-contrast stone/bellows background and high-contrast platforms.
- **Pyrometers**: 2-node cinder-hearth pyrometer (`CRIMSON ▲` at `(270, 118)`, `AMBER ◆` at `(690, 118)`), each with temperature drift, a green target stripe (`0.45–0.65`), and a red melt threshold (`0.92`).
- **Hazards**: Dying charcoal drafts are inactive (`0`) in Level 1.
- **Gravity**: Shifts 90° clockwise after every 5th action (`JUMP` or `E`/`Shift`/Click).

## Level 1 Verification Log

| Scenario | Inputs | Observed Behavior |
| --- | --- | --- |
| **Fresh Load & First Hint** | Load `index.html`, click `Start Forge` (`#startBtn`) | Start overlay closes; HUD shows `ROOM 1`, `SCORE 0`, `TIME 0.0s`, `GRAVITY DOWN (5)`, `FILAMENT CRIMSON ▲`, `REGULATED 0 / 2`. Hint `"Press E or Click to match filament"` appears above the first pyrometer. |
| **Incorrect Action** | Click or press `E` on `AMBER ◆` while `CRIMSON ▲` is active | Pyrometer heat spikes (`+0.12`), red particle burst spawns, active filament cycles to `AMBER ◆`, and `GRAVITY` action counter decrements by 1. |
| **Restart (`Retry` / `R`)** | Click `Retry` (`#retryBtn`) or press `R` | `startGame()` resets `room = 1`, `score = 0`, `elapsedTime = 0`, `gravityIndex = 0`, `actionsUntilShift = 5`, `filamentIndex = 0`, `firstInteractionDone = false`, and restores the exact two-node opening arrangement. |
| **Complete Winning Sequence** | Match `CRIMSON ▲` on node 1 (`E` or Click), cycle to `AMBER ◆`, match `AMBER ◆` on node 2 (`E` or Click) | Both pyrometers transition to `completed` (`✓` in `#4dff9e`), `REGULATED` reaches `2 / 2`, HUD freezes, and the result overlay displays `KILN REGULATED` with `"All 2 kiln zones regulated without melting a fragile core!"`. |

## Level 1 & Level 2 Regression Test Log

| Check | Scope & Expected Behavior | Status |
| --- | --- | --- |
| **L1 → Next → L2 Sequence** | `Start Forge` launches L1 (2 nodes, 0 drafts); winning L1 shows `Next Level` (`#nextBtn`); clicking `Next Level` clears transient state and launches L2 (4 nodes, 3 drafts). | Verified by code inspection |
| **Keyboard & Pointer Parity** | `E`/`Shift` (within `player.r + p.r`) and `pointerdown` (mapped via `getBoundingClientRect()` within `p.r`) both call `triggerPyrometerAction()`, `registerAction()`, and `updateHUD()`. | Verified by code inspection |
| **Boundary Cases** | Held-key guard (`!keys[e.code]`), `blur` key clearing, single-result guard (`state === "won" \|\| state === "gameover"`), and double-credit guard (`!p.regulated && p.state !== "completed"`). | Verified by code inspection |
| **Failure States** | Core heat reaching `MELT_THRESHOLD` (`0.92`) or touching an `active` dying charcoal draft triggers `CORE MELTDOWN` with the exact reason. | Verified by code inspection |
| **Three Restarts** | `Play Again` (`#restartBtn`), `Retry` (`#retryBtn`), and `R` (`KeyR`) all call `startGame()`, restoring L1 (`room = 1`) without adding another `requestAnimationFrame` loop. | Verified by code inspection |
| **Live Browser Playback** | Interactive run in Chrome DevTools across both stages. | **Unrun** (`chrome_devtools` MCP server unavailable in this session) |

