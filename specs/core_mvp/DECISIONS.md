# Core MVP 1.6.4 decisions and validation risks

## 1.7.1 LLM quality (2026-12-10)

- Preserve 1.7.0 rules and saved outcomes. Store calendarDate only on new CoreStore inserts; ON CONFLICT never modifies existing saves. Legacy calendar dates are unknown. The replay's injected 2026-12-09 is a test assumption, not a recovered creation timestamp; do not derive missing bases from task timestamps or today's clock.
- Never infer missing model action weights or reason quality from keywords. Original R1 omission and R3/R4 missed indirect apologies need improved future Task A output. Tests explicitly label proposed classifications/independent facts, never fabricate archived responses. Minor tangents preserve soothing intent; B06 remains exclusive with other scored actions.
- Existing semantic-only deadline settlement still follows the 1.5 engine; it is not a new reward. Unresolved/out-of-range proposals cannot be accepted or trigger final confirmation.
- Favor complete fallback over unsafe repair; repair rate is not a quality metric. Offline B replay: 11 guard-valid replies, 5 model / 2 repaired / 4 fallback. This does not prove human-perceived fluency. Failed final fallback blocks turn commit.
- Guards cover bounded known intent/claim families. Unseen indirect apologies, mixed-intent weights, complex dates and C citation entailment still need real-model/manual evaluation. The validator does not prove every semantic association.

## 1.6.4

- Preserve 1.6.3 numerical rulesVersion and LEVEL_01 values. This is a targeted classification, dialogue and public-profile correction. Existing archived turns are never recalculated; safe corrections apply to new turns.
- Task A target corrections rely on text and disclosure known at the start of the turn. Record original raw output separately from corrected semantic actions, facts and explicit reason. A legitimate Bonus survives a target correction.
- Xu's new public research profile is intentionally separate from the server's private character and S01. No verified professor age or education exists in current formal source, so neither is invented.

## 1.6.3

- Preserve the 1.5 base level version and old transition table for direct and historical sessions. Store new gate values in `narrativeBalance` and select them only when the saved session version is 1.6.3.
- Missing or malformed apologyBonus is zero with a logged issue; the remainder of a verified classification still scores. Bonus is an unweighted, one-time Anger component before rounding and is excluded from stage credits.
- N3.6 confirmation remains saved if Anger is above 40. The dialogue direction talks about unresolved emotion, not another date request. A changed or withdrawn accepted promise clears confirmation but leaves the original accepted date intact.
- Official Core background generation receives the existing public Xu projection and approved character abilities, never the secret story. Core extraction can omit unsupported categories. Old prologue extraction stays strict.

## 1.6.2

- Follow-up rule for unparseable Task A output in a new 1.6.2 character game uses a logged, zero-effect B07 clarification classification. It preserves counters and awards no event or historical score. Provider and budget failures remain retryable errors without a committed turn.
- A suspicious lodging clue alone can probe S01. A woman clue and lodging clue together can resolve NS2 immediately or on the next special answer. The existing joint-entry route also applies.

- Use one contextual output per request and convert it to existing action/fact shapes. B07 is stored without a scoring weight and does not alter counters on its own. Preserve the original provider contract for old saves.
- Treat meeting and meeting-attitude questions as one inquiry thread for the extra N1 hint. The engine can still advance normal hints on later neutral turns. Rephrasing an answered inquiry cannot farm the bonus.
- Numeric deadlines need a supported relative duration. Preserve ambiguous wording with null days instead of guessing a calendar date.
- Store real shown dialogue and an indexed memory trace. Mark reclassifications of old human turns as counterfactual or model evaluations. Do not edit the source records.

Record the entry and compatibility checks in CORE_MVP_1_6_REPORT.md. CORE_MVP_1_5_REPORT.md retains the earlier model evidence and limitations.

## Operational interpretations

- New character games use the per-ability initialization and saved Anger limit in ENGINE_RULES.md. Old character sessions and direct regression games retain their prior snapshots and cap of 100. The Pursuit ceiling remains 100.
- After weight filtering, count each retained B01–B04 strategy by canonical action/subtype on consecutive valid turns. A purely harmful or neutral base vector has no decay or additional anger that turn. It still counts as strategy use, including a B04 reasonable that resolves to rejected.
- Deadline and resolution do not split the reasonable B04 counter. Missing and infeasible deadlines may normalize to a different subtype. N2→N3 clears B04 only. N3→N3.5 clears all counters. Trace records distinguish missing strategies from story resets.
- Record all dialogue and model outputs. Task A only classifies the current message, with dialogue context for contradiction and references. No embeddings, similarity matching or extra model call is needed.
- Anger failure takes priority, and both original flags are required to remove the Pursuit floor. A legacy accepted or questioned B04 needs its original minimum weight. In 1.5 the known date can be processed independently of action weight, and N4 requires a formally accepted agreement plus later confirmation.
- New play starts a separate 1.5 game. 1.2/1.3.1/1.4 remain playable under their own rules. 1.0/1.1 remain read-only. No old counters are converted and no historical turns are rescored.
- Only the stage that resolves its event consumes a weighted action credit. N0 acknowledges responsibility without an additional award. Forecast a gate with the cumulative rounded total after a pending difference. The recorded delta subtracts raw paid contribution and never recovers clipping.
- The S01 classifier sees only the required hidden facts. The default opening, normal Task B, and normal Task C receive no secret story. The unlocked E02 story and title are controlled by the server.
- Hints use effective stays since node entry. A B-provider failure may leave already scored gameplay committed but does not count toward disclosure. Duplicate submissions and invalid A inputs do not advance disclosure. Feedback is based on historical pre/post engine states, limited to two mood changes with stable Anger, Trust, Pursuit tie-breaking. A questioned commitment without an accepted deadline does not disclose a deadline confirmation.
- Legacy provocation and irrelevance share base effects; new formal character games save the user-approved `provocationBalance` revision in their JSON state as `provocationProfile`. This allows the +8 provocation base (N3 retains +10) without changing irrelevance or existing saves. Both retain a single shared streak. Their dialogue reactions remain distinct. Emotional response uses post-turn Anger and effective B05, with N4 and NF exceptions. Neither dialogue modes nor semantic memory change scoring.
- Keep the full chronological history locally. Task B sends opening and the retained recent range with the current message separate. A deterministic topic index carries recent question and answer evidence outside that range. It remains an approximation and is not a new classification or summary call.
- Normal startup uses Real with the configured model and the existing shared ledger. Automation uses Mock or pure engine calls. An unavailable provider produces a visible error, with existing deterministic fallback for B/C when applicable.

## Risks to test

- Repeating B02 at low Trust can stall temporarily. A qualifying switch can recover, while repeating the exhausted strategy may eventually increase Anger.
- A 40% accepted promise can still leave high Pursuit in N3.5. Test long recovery by alternating effective strategies.
- Alternation can farm Trust and Pursuit down to the unresolved floor. Verify that neither story flag can be skipped.
- Model classification and dialogue vary. Inspect actual lines for latest-message grounding, emotion, answers already given, story consistency and natural language. Dialogue checks catch evident errors but cannot establish full semantic fidelity. Application estimates and reservations are distinct from the provider invoice.

