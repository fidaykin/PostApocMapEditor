# Shared ID/Reference-Field Validation Component — Design

## Intent and why

MapEditorPro.html edits several databases (Hex DB, Buildings, Settlements, Actions, Keys, Packages, Upgrades). Each has text fields of two recurring shapes:

- **An id field** (the record's own id): must be trimmed of stray whitespace.
- **A reference field** (a single id or a list of ids pointing into another database — a localization key, a hex/building id, a package id): must be trimmed, and should flag when the typed id doesn't exist in the target database.

Five near-duplicate tickets were filed for the Actions editor (ID field trim, Text ID trim, Text ID exists-in-Keys, ID Description trim, ID Description exists-in-Keys) — each a copy of a check that already exists, correctly, on the Buildings tab. An audit (2026-11-30) of every tab found this is not a one-off: the same four behaviors (trim, exists-check, invalid-state styling, pick-from-list) are implemented **5 different ways for "red border," 4 different ways for "trim," and 3 separately-written copies of the editable chip/tag widget** (Buildings, Actions, and Hex DB each have their own), with several tabs missing the behavior outright. Full per-field inventory, line numbers and code evidence: `docs/superpowers/ledger/2026-11-30-id-field-validation-audit.md` — this doc does not repeat it line by line; a plan derived from this design should treat that file as its source inventory.

The team is planning to grow this editor into a full game editor. Every new tab so far has either copied one of the existing (inconsistent) implementations or re-derived its own from scratch. Left alone, this compounds with every new tab. The fix is a single shared binder that every id/reference field attaches to, so a new field gets correct behavior by construction instead of by copying the right neighbor.

## Goals

- One function that binds an `<input>` (or the existing chip/tag widget) to: trim behavior, an exists-in-target-db check, a single invalid-state visual, and (for reference fields) a Pick-from-list button + shared modal.
- One multi-value (chip/tag) widget shared by every tab that currently has its own editable copy — Hex DB's `buildAvailableTiles`/`_sourceTagsHTML`, Buildings' and Actions' own `_tagsHTML` — replacing all three with one implementation. (Hex DB's read-only `_actionSourceHTML` — which Actions target this tile — has no add/remove/Pick and is out of scope: it's a derived display, not an editable field.)
- One invalid-state mechanism, reusing the existing `.hexdb-input.error` CSS class pattern (already used by Hex DB's `id` field) instead of the four ad hoc `style="border-color:..."` variants found elsewhere.
- One trim mechanism that always keeps the visible `<input>` value and the in-memory record in sync (closing the Actions "ID field trim" bug, where the model trims but the DOM value doesn't, by construction rather than by another one-off patch).
- The existing `_keyHint`-style "does this key exist in Keys DB" check generalized so Actions/Settlements/Upgrades' `textId`/`descriptionId` fields can reuse it instead of re-deriving the lookup (or, as now, not having it at all).
- Migrate every call site the audit found, not just the 5 ticketed ones — the ticketed gaps and the un-ticketed ones (Settlements `id` with no trim at all, Buildings' and Hex DB's `destroyTransformTo` accepting any id, Hex DB's own `buildAvailableTiles` tag field missing validation and Pick, Upgrades `trigger`/`descriptionId`) are the same shape and should close together.

## Non-goals

- No change to the underlying data schema (`hex_database.json`, `building_database.json`, etc.) or to what counts as a valid id — this is a UI/validation-layer refactor only.
- No rewrite of the editor's overall rendering approach (still a single-file, no-build-step, re-render-on-change architecture) — the component is a function call inside that architecture, not a framework migration.
- Packages' `dependencies` checkbox-list widget is a materially different UI (a filtered checklist, not a chip+freetext input) and is **not** forced into the chip/tag shape; only its *validation timing* (currently Save-only) is a candidate for the shared exists-check, as a stretch goal, not a requirement.
- Not migrating free-text fields that aren't id/reference-shaped (display names, numeric fields, descriptions meant as prose) — scope is strictly the id/reference field family the audit inventoried.

## Anti-goals

- Never auto-rewrite a stored id's whitespace on load/render without the user acting on the field (no silent mutation of existing saved data outside an explicit edit+save).
- Never regress the one thing each tab's current implementation already gets right even where the rest is inconsistent (e.g. Buildings' Pick modal, Hex DB's CSS-class invalid state) — the shared component's default behavior is the best of what exists today, not a lowest common denominator.
- Never block typing: trim and validation feedback must not interfere with entering a value character-by-character (validate on a value that's settling — blur/Enter/debounced input — not by rejecting keystrokes).

## Constraints

- Plain JS, no build step, single HTML file (`MapEditorPro.html`, ~26,450 lines) — the component is additional functions plus one additional CSS rule set in the existing `<style>` block, not a new module system.
- Must not break autosave or existing keyboard shortcuts (Enter-to-add-chip, etc.).
- Test suite is Playwright (`npm test`), file per feature under `tests/`; relevant existing specs to extend rather than duplicate: `building-form-validation.spec.ts` and `skin-slot-field.spec.ts` — both exercise id/reference fields in scope (`destroyTransformTo`, `availableTiles`, `canProduce`, `skinSlot`). `validator-ui.spec.ts`/`validator-gate.spec.ts` are a different system (`MapValidator`, which checks painted-map geometry and gates Save/Export/Publish) and are explicitly **not** in scope here — this design does not wire per-field validity into that save-gate; a field's own invalid-state class is the only signal it produces.

## Decided: component shape

```js
// bindIdField(el, opts) — single-value id/reference field
//   trim: boolean — on blur and on Enter, rewrite el.value AND the in-memory record field together
//   validate: () => { state: 'ok'|'invalid'|'unavailable', hint?: string } | null — replaces a bare
//     Set-membership check with _keyHint's full 3-state contract (found-with-hint-text / not-found /
//     source-data-not-loaded-yet), so textId/descriptionId-style fields keep the "✓ — <em>en text</em>"
//     hint _keyHint already renders today, not just a boolean. A plain id field (the record's own id,
//     only dupe-checked by the caller) omits this and gets no exists-check — only trim + the shared
//     invalid-state class driven by the caller's own dupe/empty check.
//   onInvalid / onValid: toggle a single CSS class (e.g. 'id-field-invalid') on el, and render
//     opts.validate's hint (if any) into one shared hint-text slot — one mechanism, replacing the
//     5 border variants and the Buildings-only hint-text rendering the audit found.
//   pickFrom: { datalistId, modal: { groups: () => [[label, ids[]]] | ids[] } } | null — wires
//     list=datalistId and, if present, renders one shared Pick button that opens one shared modal.
//     groups may be a flat id array (single implicit group, matching today's ungrouped
//     _openValuePicker) or an array of [label, ids[]] pairs (today's grouped _openTagPicker) — the
//     modal renders ungrouped when given a flat array, so single-value Pick fields keep their
//     current flat-list UX instead of being forced into named groups.

// bindTagField(container, opts) — multi-value chip/tag field (the Buildings "Available Tiles" shape)
//   Same opts as bindIdField plus the existing chip-add/chip-remove behavior, replacing the three
//   separately-written _tagsHTML/_sourceTagsHTML copies with one implementation parameterized by
//   validate/pickFrom exactly like the single-value case.
```

Both functions live together (single-value and multi-value cases share the trim/validate/invalid-style logic; only the add/remove/render shape differs), so a tab migrating a field picks one of the two entry points and passes the data it already has — the target id universe and, optionally, a Pick-modal group list — without re-implementing any of the four behaviors itself.

The invalid-state CSS class generalizes the existing `.hexdb-input.error { border-color: #e55 !important; }` rule to apply by class name regardless of which tab's input carries it, and to the chip wrapper for tag fields (replacing the `border` vs `border-color` property mismatch the audit found between Buildings' and Actions' chip styles).

## What's left to the builder

- Exact order of migration across the 7 modules (Hex DB, Buildings, Settlements, Actions, Keys, Packages, Upgrades) — recommend one module at a time, each as its own task with its own Playwright coverage extension, rather than one big-bang commit, since every call site already has (unevenly) working behavior today that must not regress mid-migration.
- Whether the Hex DB `buildAvailableTiles` and Buildings `destroyTransformTo`/Hex DB `destroyTransformTo` gaps (found during the audit, not separately ticketed) get their own ClickUp tasks before, or get folded into the migration tasks that touch those same tabs anyway — a judgment call for whoever sequences the plan.
