# Shared ID/Reference-Field Validation Component Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the 5 duplicated "red border" mechanisms, 4 duplicated "trim" mechanisms, and 3 duplicated chip/tag widgets in MapEditorPro.html with one `bindIdField`/`bindTagField` pair, and use it to close every id/reference-field validation gap the 2026-11-30 audit found (5 ticketed, several not).

**Architecture:** Two small binder functions (`bindIdField` for single-value id/reference inputs, `bindTagField` for the chip/tag multi-value shape) added to MapEditorPro.html near the fields they will replace. Each existing call site is migrated one at a time — never a big-bang rewrite — so every tab keeps working behavior throughout. `bindIdField` returns a handle with `setInvalid(bool, hint?)` so both pull-based checks (`validate()` called on blur/input, e.g. "does this id exist in Keys DB") and push-based checks a caller already computes from a full record list (e.g. "is this id a duplicate among sibling records") drive the exact same one CSS-class mechanism.

**Tech Stack:** Plain JS, single HTML file, no build step. Playwright (`npm test`) for all verification.

**Spec:** `docs/superpowers/specs/2026-11-30-shared-id-field-validation-design.md` (source audit: `docs/superpowers/ledger/2026-11-30-id-field-validation-audit.md` — all line numbers and function names below are from that file as of 2026-11-30; re-check current line numbers before editing, since earlier tasks in this plan will have shifted later ones).

## Global Constraints

- Plain JS, no build step, single HTML file (`MapEditorPro.html`) — add functions and one CSS rule block to the existing `<style>` section; no new module system.
- Never break autosave or existing keyboard shortcuts (Enter-to-add-chip, etc.).
- Test suite is Playwright (`npm test`). Extend `building-form-validation.spec.ts`, `skin-slot-field.spec.ts`, and `actions-db.spec.ts` where a task touches a field they already cover; otherwise add cases to this plan's own new file, `tests/idfield-tagfield-core.spec.ts` (created in Task 1, extended by later tasks — it is the one place that tests the shared component's own behavior, independent of which tab is using it).
- `validator-ui.spec.ts` / `validator-gate.spec.ts` (the `MapValidator` save-gate system) are out of scope. No task wires field-level validity into that gate.
- Never auto-rewrite a stored id's whitespace on load/render without the user acting on the field — trim fires on blur/Enter/commit, never on initial render of existing data.
- Trim and validation feedback must never block typing — validate on blur/Enter/debounced input, never by rejecting keystrokes.
- A field migrated onto `bindIdField`/`bindTagField` must keep every behavior its current implementation already has (Anti-goal: best of what exists today, not the lowest common denominator) — each migration task's tests assert the *old* passing behavior still passes, not only the new one.
- Out of scope for this plan (per the design's non-goals/goals): Packages' `fallbackPackage`/`dependencies` (different widget, Save-only validation is an explicit non-requirement), and Settlements' per-level `transformTo`/`unlockList`/`unlockBuildings` (found in the audit's appendix but not named in the design's Goals list — left for a follow-up pass).

## Review Focus

- **Stale validity on load:** a field holding an already-invalid or already-duplicate value when a record is first opened (not freshly typed) must show the invalid state immediately on render, not only after the user edits it — Task 1.
- **Switching records in the same session:** moving from one record to another of the same type must rebind `validate()`'s target-id universe to the new record (no stale Set/hint from the previous record) — Task 1 (plain id dupe-check) and Task 7 (tag field's `_refSetFor`-equivalent rebuild per render).
- **Target database not loaded yet:** Keys DB (or any `validate()` target) not yet available when the field first renders must show the distinct "unavailable" state, never silently "valid" or silently "invalid" — Task 3.
- **Empty multi-value field after removing the last chip:** removing every chip from a tag field must not crash the Pick modal and must not leave an orphaned invalid-border or stale chip DOM node — Task 6.
- **Cross-package id scoping:** an id that exists in the raw target database but outside the current record's package scope (Buildings' existing `_collectRefs` scopes to `postapoc` + the record's own package) must still show as not-found — Task 7, since this is the regression-sensitive migration of the already-correct reference implementation.

---

## Task 1: Core `bindIdField` (trim + invalid-state + flat Pick/datalist) — migrate Hex DB `id`

**Files:**
- Modify: `MapEditorPro.html` (new functions near the Hex DB render code, current `_validateId`/`.hexdb-input.error` at lines 20802-20841 and CSS line 1172; CSS rule block in the existing `<style>` section)
- Test: Create `tests/idfield-tagfield-core.spec.ts`

**Interfaces:**
- Produces: `bindIdField(el, opts)` → `{ setInvalid(isInvalid: boolean, hint?: string): void, destroy(): void }`.
  - `opts.trim: boolean` — on `blur` and on `Enter` keydown, rewrites `el.value` to its trimmed form and dispatches a `change` event so existing read-paths pick it up.
  - `opts.onCommit?: (trimmedValue: string) => void` — called after trim, once per blur/Enter/change, so the caller can write the trimmed value into its own record object without re-reading `el.value` itself.
  - `opts.pickFrom?: { datalistId: string, modal?: { groups: () => string[] | [string, string[]][] } }` — wires `el.setAttribute('list', datalistId)`; when `modal` is present, renders one "Pick…" button next to `el` that opens one shared modal (built this task, reused by every later task). Flat array groups render as an ungrouped list in the modal; `[label, ids[]]` pairs render as named groups.
  - Returned `setInvalid(isInvalid, hint)` toggles a single CSS class `idfield-invalid` on `el` and writes `hint` (if given) into a sibling `<span class="idfield-hint">` element `bindIdField` creates right after `el` (empty/hidden when no hint).
  - `destroy()` removes the listeners `bindIdField` attached (needed by later tasks when a record list re-renders and the old `<input>` node is replaced).
- CSS: one rule block, `.idfield-invalid { border-color: #e55 !important; } .idfield-hint { font-size: 11px; }` (color matches today's `.hexdb-input.error` and the `#e57373`/`#e55` variants the audit found — picking `#e55` since it's the one already backed by a CSS class, not an inline style).

- [ ] **Step 1: Write the failing test**

```ts
test('bindIdField trims on blur and resyncs the input value', async ({ page }) => {
  await gotoHexDbTab(page); // existing helper in tests/helpers.ts
  const input = page.locator('#hexdb-id');
  await input.fill('  Desert_9  ');
  await input.blur();
  await expect(input).toHaveValue('Desert_9');
});

test('bindIdField.setInvalid toggles the shared CSS class and hint text', async ({ page }) => {
  await gotoHexDbTab(page);
  // force a known duplicate id scenario via existing fixture, then assert:
  const input = page.locator('#hexdb-id');
  await expect(input).toHaveClass(/idfield-invalid/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts`
Expected: FAIL — `#hexdb-id` is not trimmed today (no `.trim()` anywhere in its read path, audit line 20806) and no element in the DOM carries class `idfield-invalid` (today's class is `error`, not `idfield-invalid`).

- [ ] **Step 3: Implement `bindIdField(el, opts)` in `MapEditorPro.html`**

Add the function and the CSS rule block. Wire it into Hex DB's `id` field: call `bindIdField(idEl, { trim: true, onCommit: v => h.id = v })` where the Hex DB render currently builds `#hexdb-id` (audit line 20249), and replace the existing `classList.toggle('error', …)` call (line 20838) with `handle.setInvalid(!h.id || _isDuplicate(h, realIdx))` — `_isDuplicate` is the existing dupe-check, untouched. Update the CSS selector the dupe-check relied on (`.hexdb-input.error`) to also match `.idfield-invalid`, or migrate the rule entirely to the new class name and drop `.hexdb-input.error` (prefer dropping it — nothing else may reference the old class once this task is done; grep to confirm before removing).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts`
Expected: PASS, 2/2.

- [ ] **Step 5: Add the Review Focus regression test for stale validity on load**

```ts
test('an already-duplicate id shows invalid immediately on render, before any edit', async ({ page }) => {
  // load a fixture map/hex database with two records sharing the same id, open the Hex DB tab
  // on the second record without touching its id field
  await expect(page.locator('#hexdb-id')).toHaveClass(/idfield-invalid/);
});
```

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts`
Expected: PASS, 3/3 (the render-time `setInvalid` call from Step 3 already covers this — this step is pinning it with a test, not new code).

- [ ] **Step 6: Commit**

```bash
git add MapEditorPro.html tests/idfield-tagfield-core.spec.ts
git commit -m "feat: add bindIdField, migrate Hex DB id field"
```

---

## Task 2: Batch-migrate the remaining plain `id` fields onto `bindIdField`

**Files:**
- Modify: `MapEditorPro.html` — Buildings `bld-f-id` (audit lines 22262-22269, 23014, 23082-23088), Settlements `stt-f-id` (23659-23661, 23716-23754), Actions `act-f-id` (24729-24731, 24613-24617, 24815), Upgrades `upg-f-id` (24087-24089, 24297)
- Test: Extend `tests/idfield-tagfield-core.spec.ts`; extend `building-form-validation.spec.ts` for the Buildings case specifically (it already asserts on this field today)

**Interfaces:**
- Consumes: `bindIdField(el, opts)` from Task 1, unchanged.

- [ ] **Step 1: Write the failing tests** — one per tab, same shape as Task 1's trim test, targeting `#bld-f-id`, `#stt-f-id`, `#act-f-id`, `#upg-f-id`. The Actions case is the one with a ticketed bug (ID field trim): assert specifically that after typing `"  wall  "` into `#act-f-id` and blurring, the input's visible value is `"wall"` (today it stays `"  wall  "` visually — audit confirms the model trims but the DOM value is never resynced).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts building-form-validation.spec.ts`
Expected: FAIL on all 4 new cases — Settlements and Actions have no trim at all; Buildings' own `onblur` inline handler already trims (so its *trim* assertion may already pass — the point of migrating it is to replace the bespoke `onblur`/`_isDupe` inline style with the shared mechanism, not to fix a bug there), Upgrades has the same eager-trim-no-resync bug as Actions.

- [ ] **Step 3: Replace each tab's bespoke id-field wiring with `bindIdField`**

For each of the 4 tabs: call `bindIdField(idEl, { trim: true, onCommit: v => record.id = v })` where the tab currently reads/writes its id field, and replace that tab's own border-setting code (`idEl.style.borderColor = …` for Buildings/Settlements/Upgrades, the inline `style="border-color:${idErr?...}"` template for Actions) with `handle.setInvalid(!record.id || isDupe(record.id))`, reusing each tab's existing dupe-check function unchanged. Remove the now-dead `a.id !== a.id.trim()` branch inside Actions' `_idProblem` (audit line 24614) — trim is handled by `bindIdField` itself now, so that branch can never fire.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts building-form-validation.spec.ts`
Expected: PASS, all cases including pre-existing ones in `building-form-validation.spec.ts`.

- [ ] **Step 5: Commit**

```bash
git add MapEditorPro.html tests/idfield-tagfield-core.spec.ts tests/building-form-validation.spec.ts
git commit -m "fix: migrate Buildings/Settlements/Actions/Upgrades id fields onto bindIdField"
```

---

## Task 3: Extend `bindIdField` with the 3-state `validate()` contract — migrate Buildings `textId`/`descIdleId`/`descBuildId`

**Files:**
- Modify: `MapEditorPro.html` — generalize `_keyHint` (audit lines 21999-22008) into the shared contract; migrate Buildings' 3 Keys-referencing fields (22272-22286, 23015-23017, 22728-22733)
- Test: Extend `tests/idfield-tagfield-core.spec.ts` (the contract itself) and `building-form-validation.spec.ts` (Buildings' specific fields, since it already covers them and must keep passing unchanged in substance)

**Interfaces:**
- Consumes: `bindIdField` from Task 1/2.
- Produces: `opts.validate?: () => { state: 'ok' | 'invalid' | 'unavailable', hint?: string }` on `bindIdField`. Called on blur/Enter/commit, same timing as trim. `bindIdField` maps the result onto its one invalid-state mechanism: `state: 'invalid'` → `setInvalid(true, hint)`; `state: 'ok'` → `setInvalid(false, hint)` (hint still rendered, e.g. the found key's English text, even when valid); `state: 'unavailable'` → `setInvalid(false, hint ?? 'Keys data not loaded yet')` (never flagged invalid while the source data itself isn't ready).
- A small adapter function `keysDbValidate(getValue: () => string): () => {state, hint}` wraps `LocalizationKeys.getEntries()` into this contract — this is the "small adapter" the design doc's builder-check flagged as needing a decision; decided here as its own named function so later tasks (Actions/Settlements/Upgrades `textId`/`descriptionId`) reuse `keysDbValidate` directly instead of re-deriving the Keys-DB lookup.

- [ ] **Step 1: Write the failing tests**

```ts
test('keysDbValidate returns ok with the English hint when the key exists', ...);
test('keysDbValidate returns invalid when the key does not exist', ...);
test('keysDbValidate returns unavailable when LocalizationKeys has not loaded', ...);
```
Plus, in `building-form-validation.spec.ts`: the existing textId-hint-text assertions must still pass unmodified once the field is wired through `bindIdField` + `keysDbValidate` instead of `_keyHint` directly.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts`
Expected: FAIL — `keysDbValidate` does not exist yet.

- [ ] **Step 3: Implement `keysDbValidate` and wire Buildings' `textId`, `descIdleId`, `descBuildId` through `bindIdField({ trim: true, validate: keysDbValidate(() => el.value) })`**

`keysDbValidate`'s body is exactly today's `_keyHint` logic (lines 22002-22005: `LocalizationKeys.getEntries().find(e => e.key === val)`), restructured to return the 3-state object instead of a rendered string — the implementer can read `_keyHint` once for the exact lookup and the "Keys file unavailable" condition it already distinguishes, then delete `_keyHint` once nothing calls it. Buildings' hint-rendering span can then be removed; `bindIdField`'s own `idfield-hint` element (from Task 1) takes over.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts building-form-validation.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add MapEditorPro.html tests/idfield-tagfield-core.spec.ts tests/building-form-validation.spec.ts
git commit -m "feat: add bindIdField validate() contract, migrate Buildings Keys-referencing fields"
```

---

## Task 4: Migrate Actions `textId` and `idDescription` onto `validate()` — closes the 4 remaining ticketed gaps

**Files:**
- Modify: `MapEditorPro.html` — Actions `textId` (audit lines 24732-24735, 24618-24621, 24816) and `idDescription` (24736-24738, 24817)
- Test: Extend `actions-db.spec.ts`

**Interfaces:**
- Consumes: `bindIdField` + `keysDbValidate` from Task 3.

- [ ] **Step 1: Write the failing tests** (the 4 ticketed Actions behaviors not yet covered by Task 2's `id`-field test):

```ts
test('Actions textId trims on blur', ...);          // ticket: Text ID field trim
test('Actions textId flags a non-existent key', ...); // ticket: Text ID validate-against-Keys
test('Actions idDescription trims on blur', ...);    // ticket: ID Description field trim
test('Actions idDescription flags a non-existent key', ...); // ticket: ID Description validate-against-Keys
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx playwright test tests/actions-db.spec.ts`
Expected: FAIL on all 4 — confirmed by the audit: `onSimple` never trims these two fields (lines 24816-24817), and `_textIdProblem` never calls `LocalizationKeys` (24618-24621); `idDescription` has no validation function at all.

- [ ] **Step 3: Wire both fields through `bindIdField({ trim: true, validate: keysDbValidate(() => el.value), onCommit: v => a.textId = v })`** (and the equivalent for `idDescription`), replacing `_textIdProblem` and the two raw `onSimple` assignments.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx playwright test tests/actions-db.spec.ts`
Expected: PASS, including all 5 originally-filed Actions tickets now closed across Tasks 2 and 4.

- [ ] **Step 5: Commit**

```bash
git add MapEditorPro.html tests/actions-db.spec.ts
git commit -m "fix: trim and validate Actions textId/idDescription against Keys DB"
```

---

## Task 5: Migrate Settlements `textId` and Upgrades `descriptionId` onto `validate()` (un-ticketed, same gap shape)

**Files:**
- Modify: `MapEditorPro.html` — Settlements `textId` (audit lines 23662-23663, 23724), Upgrades `descriptionId` (24091-24095, 24298)
- Test: Extend `tests/idfield-tagfield-core.spec.ts`

**Interfaces:**
- Consumes: `bindIdField` + `keysDbValidate` from Task 3.

- [ ] **Step 1: Write the failing tests** — same shape as Task 4's, targeting `#stt-f-textid`/equivalent and the Upgrades `descriptionId` field selector.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts`
Expected: FAIL — neither field has any trim or validation today (audit confirms both are read via the generic `iv()`/`_readRecord` sweep with no `.trim()` and no Keys lookup).

- [ ] **Step 3: Wire both fields through `bindIdField` + `keysDbValidate`, same pattern as Task 4.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add MapEditorPro.html tests/idfield-tagfield-core.spec.ts
git commit -m "fix: trim and validate Settlements textId and Upgrades descriptionId against Keys DB"
```

---

## Task 6: Core `bindTagField` (chip/tag trim + invalid + datalist, optional grouped Pick) — migrate Hex DB `buildAvailableTiles`

**Files:**
- Modify: `MapEditorPro.html` — new function near the chip/tag rendering code; migrate Hex DB's `_sourceTagsHTML`-based field (audit lines 19535-19546, 20333-20335, 20563-20589)
- Test: Extend `tests/idfield-tagfield-core.spec.ts`

**Interfaces:**
- Produces: `bindTagField(containerEl, opts)` → `{ destroy(): void }`.
  - `opts.values: () => string[]` / `opts.onChange: (next: string[]) => void` — current chip values and how added/removed values are written back.
  - `opts.trim: boolean` — same semantics as `bindIdField`, applied to the freetext add-input on Enter.
  - `opts.validateAgainst?: () => Set<string>` — membership check per chip; invalid chips get the shared `idfield-invalid` class (reused on the chip `<span>` wrapper, resolving the audit's `border` vs `border-color` property mismatch by using the one CSS class for both single- and multi-value fields).
  - `opts.pickFrom?: { datalistId: string, modal?: { groups: () => string[] | [string, string[]][] } }` — same shape as `bindIdField`'s, reusing the exact same shared Pick-modal implementation from Task 1 (the modal code must not be duplicated between the two binders — Task 1's modal builder takes a plain id-array/groups input and is called by both).
  - Renders the add-input, the "Pick…" button (when `pickFrom.modal` given), and one chip per current value with a remove (`×`) control, matching today's visual shape.

- [ ] **Step 1: Write the failing tests**

```ts
test('bindTagField trims a value on Enter before adding the chip', ...);
test('bindTagField marks a chip invalid when its id is not in validateAgainst()', ...);
test('Hex DB Available Tiles field now has a Pick button', ...); // currently has none
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts`
Expected: FAIL — Hex DB's `_sourceTagsHTML` field has no red-border check and no Pick button today (confirmed by audit).

- [ ] **Step 3: Implement `bindTagField` and migrate Hex DB's `buildAvailableTiles` field onto it**, reusing whatever known-id set Hex DB already computes for this field (or deriving an equivalent `validateAgainst` from the same source the reference Buildings implementation uses, scoped to Hex DB's own universe) and wiring `pickFrom` with a flat or grouped list as appropriate for what this field references.

- [ ] **Step 4: Run tests to verify they pass, and add the Review Focus empty-field regression test**

```ts
test('removing the last chip leaves no stale DOM and the Pick modal still opens', ...);
```

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts`
Expected: PASS, all cases.

- [ ] **Step 5: Commit**

```bash
git add MapEditorPro.html tests/idfield-tagfield-core.spec.ts
git commit -m "feat: add bindTagField, migrate Hex DB Available Tiles (adds validation and Pick)"
```

---

## Task 7: Migrate Buildings' reference chip fields (`availableTiles`, `availableTilesForProduce`, `canProduce`) onto `bindTagField`

**Files:**
- Modify: `MapEditorPro.html` — `_tagsHTML`/`_refSetFor`/`_collectRefs`/`_openTagPicker` (audit lines 22025-22131, 22767-22801) become callers of `bindTagField` instead of their own bespoke renderer; delete `_tagsHTML` once nothing calls it.
- Test: Extend `building-form-validation.spec.ts` (it already covers these exact fields — every existing assertion must keep passing unchanged)

**Interfaces:**
- Consumes: `bindTagField` from Task 6.

This is the regression-sensitive migration: these are the fields every other tab's implementation was compared against. No new behavior is added here — the goal is byte-for-byte parity through the shared binder.

- [ ] **Step 1: Confirm existing coverage.** Read `building-form-validation.spec.ts` in full and list which of today's behaviors (trim on Enter, red chip border, toast on add, Pick button + grouped modal, datalist, cross-package scoping via `_collectRefs`) it already asserts on. Any behavior with no existing assertion gets a new test written now, before touching the implementation — in particular the Review Focus cross-package-scoping case:

```ts
test('an id that exists in a different package is still flagged unknown', ...);
```

- [ ] **Step 2: Run the full existing + new test set to confirm current (pre-migration) behavior passes**

Run: `npx playwright test tests/building-form-validation.spec.ts`
Expected: PASS (this is the baseline — not a RED step, since the behavior already exists; it is the regression fence for Step 4).

- [ ] **Step 3: Replace `_tagsHTML`'s rendering and wiring with `bindTagField`**, passing `validateAgainst: () => _refSetFor(field)` (unchanged function) and `pickFrom: { datalistId: _TAG_LISTS[fieldName], modal: { groups: () => _openTagPicker's existing grouping logic } }`. The grouped-modal code itself (`_openTagPicker`'s search + checkbox-list rendering, lines 22092-22131) moves into the one shared modal builder introduced in Task 6 rather than staying Buildings-specific; Hex DB's Pick button from Task 6 must now be opening this same modal code path, not a second copy (Settlements is out of scope for this plan and has no Pick button; Actions' tag-field Pick button is added later, in Task 8, and already consumes this shared modal per Task 8's own Interfaces block).

- [ ] **Step 4: Run the full test set again to verify no regression**

Run: `npx playwright test tests/building-form-validation.spec.ts`
Expected: PASS, identical to Step 2's baseline — same count, same assertions, now exercising `bindTagField` underneath.

- [ ] **Step 5: Commit**

```bash
git add MapEditorPro.html tests/building-form-validation.spec.ts
git commit -m "refactor: migrate Buildings reference tag fields onto bindTagField"
```

---

## Task 8: Migrate Actions `availableTiles`/`additionalConditions` onto `bindTagField` (gains a Pick button)

**Files:**
- Modify: `MapEditorPro.html` — Actions' own `_tagsHTML` copy (audit lines 24682-24695, 24838-24909)
- Test: Extend `actions-db.spec.ts`

**Interfaces:**
- Consumes: `bindTagField` from Task 6/7 (including the now-shared Pick-modal code path).

- [ ] **Step 1: Write the failing test for the new Pick button**

```ts
test('Actions availableTiles now has a Pick button opening the shared modal', ...);
```
(Trim and chip-border behavior already exist on this field today per the audit — those get regression tests here too, same approach as Task 7 Step 1: confirm existing coverage, add what's missing before migrating.)

- [ ] **Step 2: Run tests to verify the Pick-button test fails and the trim/border tests currently pass**

Run: `npx playwright test tests/actions-db.spec.ts`
Expected: Pick-button test FAILS (today's "+ Add" button is not a Pick modal trigger, per audit lines 24897-24909); pre-existing trim/border tests PASS as baseline.

- [ ] **Step 3: Replace Actions' own `_tagsHTML` copy and its plain "+ Add" button with `bindTagField`, passing a `pickFrom.modal` wired against Actions' own `act-id-list`/known-ids source.**

- [ ] **Step 4: Run tests to verify everything passes**

Run: `npx playwright test tests/actions-db.spec.ts`
Expected: PASS, including the baseline trim/border cases unchanged.

- [ ] **Step 5: Commit**

```bash
git add MapEditorPro.html tests/actions-db.spec.ts
git commit -m "feat: migrate Actions tag fields onto bindTagField, add Pick button"
```

---

## Task 9: Close remaining un-ticketed single-value gaps — `destroyTransformTo` (Hex DB, Buildings), Upgrades `trigger`

**Files:**
- Modify: `MapEditorPro.html` — Hex DB `destroyTransformTo` (audit lines 20303-20309), Buildings `destroyTransformTo` (23031), Upgrades `trigger` (24121-24126, 24304)
- Test: Extend `tests/idfield-tagfield-core.spec.ts`

**Interfaces:**
- Consumes: `bindIdField` + `validate` contract from Tasks 1-3. Here `validate` is NOT `keysDbValidate` — each field needs its own target-id adapter: `hexDbValidate` for both `destroyTransformTo` fields (membership against `HexDB.getAll()` ids — the same universe Hex DB's own `id` field already dupe-checks against), and `upgradesValidate` for Upgrades' `trigger` (membership against `_data.upgrades` ids). Write both as small functions next to `keysDbValidate`, following its exact `() => {state, hint}` shape.

- [ ] **Step 1: Write the failing tests**

```ts
test('Hex DB destroyTransformTo flags a hex id that does not exist', ...);
test('Buildings destroyTransformTo flags a hex id that does not exist', ...);
test('Upgrades trigger flags an upgrade id that does not exist', ...);
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts`
Expected: FAIL on all 3 — the audit confirms none of these three fields validate today (they accept any typed id).

- [ ] **Step 3: Implement `hexDbValidate`/`upgradesValidate` and wire all 3 fields through `bindIdField({ trim: true, validate: ... })`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx playwright test tests/idfield-tagfield-core.spec.ts`
Expected: PASS.

- [ ] **Step 5: Run the full project test suite once**

Run: `npm test`
Expected: all tests pass — this is the last task in the plan, so this is the final whole-suite gate before the branch review.

- [ ] **Step 6: Commit**

```bash
git add MapEditorPro.html tests/idfield-tagfield-core.spec.ts
git commit -m "fix: validate destroyTransformTo (Hex DB, Buildings) and Upgrades trigger against their target databases"
```
