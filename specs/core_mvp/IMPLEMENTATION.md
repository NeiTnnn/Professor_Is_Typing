# Implementation and handoff 1.6.4

## 1.6.4 targeted correction

Keep the saved engine rulesVersion at 1.6.3; this patch has no numeric changes. `convertContextualClassification` corrects B01 targets from the pre-turn context before passing semantic facts to the engine. `stepFlexible` also protects direct semantic inputs in N0. Both action subtype and apology fact must agree before credits, memory, settlements or Bonus are calculated. The original Task A output remains in task logs, while the corrected semantic record contains the reason. Professor public profile is a separate projection shared by the entrance and background pipeline; private motives remain in server story data. Whole-reply validation still runs after deterministic transition ordering repair.

For new approved characters, create a 1.6.3 game snapshot and keep old snapshots and results untouched. Use the same flexible engine with a versioned `narrativeBalance` block. Task A 1.6.3 adds a validated apology quality field; Task B receives approved student identity for optional natural address. Background generation uses character Prompt 2.5.0 and the public professor projection. Its three-stage Real flow remains guarded; Core extraction may leave unsupported fact categories empty. Keep old prologue extraction and old character backgrounds intact. Test the new route with Mock and bounded simulation before scoped Real evaluation.

## Player entry

The normal homepage reuses the character setup UI and draft save API. A Core character record has `entry: "core"`. Its original seeded allocation feeds the guarded real generation, extraction and review pipeline in Real mode. Mock is explicit. Existing profiles retain their source. The approved profile offers the sole Xu entry, with a public professor projection and no hidden story fields. The production Core start API verifies approval and attributes before creating the game. The explicit debug entry keeps the original base-stat behavior.

The Core game saves a character snapshot with the approved profile, main attributes, background, grounded facts and background provider. Regular Core responses expose the linked ID and a display name (nickname, then name). The approved profile is available separately through the original profile API. Hidden attributes stay in the character store. Core Task A/B/C receive the existing gameplay context, with no additional character background, department text or model request.

The plain homepage shows the new-game controls even with an existing game in the browser. The save panel provides an explicit resume action for the browser's last game. Entering from a saved character loads its latest game in the current provider mode via SQLite. Restart creates a new game ID with the approved character and leaves the earlier game intact. Restart from a game without a character returns to character setup.

## 1.5 Core implementation sequence and priority
1. Add Task A semantic evidence and memory validation.
2. Add bounded stage transitions, a persistent differential ledger and the independent confirmation; test with the real engine.
3. Add and verify S01 turn lifecycle, lock, special ending and server-side information boundaries.
4. Connect professor guidance to current events and topic assessment, run repair and whole-reply tests.
5. Use actual engine outcomes for the three ending screens and Task C, including recovery when C fails.
6. Replay old games read-only; keep 1.5 counterfactual fixtures separately. Run ordinary Mock tests, bounded simulation, production browser and build tests, and the scoped real evaluation. Inspect original/displayed wording and report results, spend and any blocked checks. Maintain PROGRESS.md.

## Turn lifecycle
Start session with fixed opening. Player sends text → A → validation → deterministic step once → B or fixed NF message → commit and display → next turn or terminal → C. Mark busy while processing, avoid duplicate submit and stale response after restart. Classification failures leave the original state. Normal generation failures use deterministic fallback. When a probe/verification needs B and its request fails, return an error and leave the special state untouched. Terminal review failure does not undo terminal state or remove the fixed ending text. All API calls use the budget guard. Keep the key server-side and out of browser bundles, output and logs.

## UI
LINE-like chat, professor name, message bubbles, free text input, send, typing indicator, loading and errors, restart, outcome + review. Clean and usable, no art overhaul. Normal player sees no action choices, internal gate conditions, flags, correct answers or hidden narrative; optional simple Pursuit progress display. Debug panel opt-in, not primary game view. Keep terminal input disabled.

Debug shows Real/Mock, provider, configured and resolved model, node, A/T/P, flags, raw/validated A JSON, normalized actions and weights, consecutive counts and factors, reset reasons, base and adjusted effects, weighted and applied changes, directive, reply source, calls, usage and cost. Full JSON export preserves initial state, turns, result, model and prompt versions, actual replies and review. Protect credentials and keep export available even if review fails.

The debug trace shows reply mode, hint level, counted stays, direction, evidence memory, gate blockers, actual numerical effects and the fallback reason. `replyAudit` records per-line origin, issues, changes and revalidation. Raw output stays in its task log. Feedback snippets contain only rendered mood and completed event text associated with one historical turn; the browser retains the selected mode in localStorage and filters locally even after a reload.

The ordinary chat header provides a UTF-8 plain-text export of the visible professor/player messages. It excludes score traces, raw model output, hidden facts, and credentials. The full JSON export remains in the developer panel. The player chat does not expose fallback labels or diagnostic reasons; a failed connection/request receives the short retry message, while detailed failures remain available in debug data. The player's bubble is green and Xu's is gray in desktop and mobile layouts.

## Save compatibility

New 1.6.2 character games run the original story with the 1.6.1 initialization/Anger limit and optional persisted conversation memory. Existing 1.2–1.6.1 saves keep their original classification contracts and game rules. Keep all historical turns, including an existing victory without final confirmation. Preserve 1.0 and 1.1 games as read-only. The Core character snapshot, rules version, limit and new memory are in the existing JSON payload. No SQLite schema migration or historical recalculation is needed.

## Required deliverables
- Implemented MVP, shared config, pure engine, test suite, prompt files, real evaluation scripts.
- Updated README with exact Windows startup, environment variable names (no values), mock vs real settings, tests/build and evaluation commands, budget guard and known limitations.
- For 1.6.1, run the numeric simulation, Mock unit, integration, desktop/mobile and build checks. Use the original ledger to verify two real backgrounds and an E02 whose B is model or repaired and whose C succeeds.
- For 1.6.2, exercise the contextual contract, neutral turns, disclosure bump, confirmation, old saves and production desktop/mobile. Keep archival records, deterministic counterfactuals and model reruns separately labeled. Run optional paid evaluation only after free tests with the scoped cap in API_BUDGET.md.
- Record compatibility, raw model evidence, displayed results, costs and remaining model quality issues in `CORE_MVP_1_6_1_REPORT.md`. Retain all previous reports.

No Git operations changing repository state (commit/push/PR/reset), deployment, or out-of-scope features. User retains Git control. Test fixture/trace files avoid secrets; keep private debug artifacts local if not suitable for tracking. Do not depend on this chat or older sandbox scripts to recover rules.
