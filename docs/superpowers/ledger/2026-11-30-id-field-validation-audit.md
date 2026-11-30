# ID/Reference-field validation duplication audit — MapEditorPro.html

Source audit for `docs/superpowers/specs/2026-11-30-shared-id-field-validation-design.md`. File: `/Users/sergii.tyshchenko/Post Apo Map Editor/MapEditorPro.html` (26,450 lines at the time of this audit). All line numbers below are from that file as it stood on 2026-11-30.

## Reference implementation: Buildings → Build → Available Tiles

This is the Buildings module's `availableTiles` field (also reused for `availableTilesForProduce`, `canProduce`, and Actions' own `availableTiles`/`additionalConditions`). It is a **chip/tag multi-value widget**, not a plain text input.

- **Render** — `_tagsHTML(fieldName, values, disabled)`, lines 22041-22055. For each existing value it computes `bad = known && !known.has(v)` and renders `style="border:1px solid #e57373" title="Unknown id or type: check the name"` on the chip (22045-22046) — live, persistent validation on every render.
- **Known-id set** — `_refSetFor(field)` (22025-22029) + `_collectRefs(bld)` (22030-22039), rebuilt every render from `HexDB.getAll()` and `_data.buildings`, scoped to `postapoc` + the record's own package.
- **Add value (trim + validate)** — lines 22767-22783: on Enter keydown, `const val = input.value.trim()` (2771), then `if (known && !known.has(val)) UI.toast(...)` (2777) as an add-time nudge, in addition to the persistent chip border from `_tagsHTML`.
- **Remove value** — `.hexdb-tag-remove` click handler, 22789-22801.
- **Pick-from-list button + modal** — `Pick…` button rendered in `_tagsHTML` (22053-22054) only when `_TAG_LISTS[fieldName]` exists; opens `_openTagPicker(field)` (22092-22131), a searchable, **grouped** checklist modal (e.g. `[['Buildings', ids], ['Tiles', ids]]`). Apply merges checked ids back into the array while preserving unknown values already present.
- **Datalist/autocomplete** — the free-text `<input class="hexdb-tag-input">` carries `list="${_TAG_LISTS[fieldName]}"` (22049/22052), pointing at `<datalist id="blddb-tile-any-list">` etc. built at 22661-22677 from the same refs.

Buildings also has a **separate single-value Pick** for `tilesTypeValue`: `_openValuePicker` — a flat, **ungrouped** radio list, not the grouped checklist above. The two pickers differ in shape (multi-select grouped checklist vs. single-select flat radio list), not just in single/multi cardinality.

So the reference combines all 4 behaviors: trim (on Enter), validate-exists (persistent red chip border + add-time toast), Pick button + modal, and datalist.

## Per-tab inventory

| Tab / field | Line(s) | Function(s) | Trim | Validate-exists | Red border | Pick button | Datalist |
|---|---|---|---|---|---|---|---|
| **Buildings** `availableTiles` (reference) | 22041-22055, 22767-22801 | `_tagsHTML`, `_refSetFor`, tag-input keydown handler | ✅ on Enter | ✅ persistent chip border + toast | ✅ (chip `border:1px solid #e57373`) | ✅ `_openTagPicker` (grouped) | ✅ `blddb-tile-any-list` |
| Buildings `tilesTypeValue` | — | `_openValuePicker` | n/a (single-select) | n/a | n/a | ✅ flat/ungrouped radio list | n/a |
| Buildings `id` (`bld-f-id`) | 22262-22269, 23014, 23082-23088 | inline `onblur` + `_readRecord` | ✅ `onblur` rewrites DOM value AND `_readRecord` trims again | dupe-only (not "exists elsewhere") | ✅ `idEl.style.borderColor` (direct JS set) | ❌ | n/a |
| Buildings `textId`/`descIdleId`/`descBuildId` | 22272-22286, 23015-23017, 22728-22733 | `_keyHint`, `_readRecord` | ✅ trimmed into model on every input/change, **not** re-rendered into the input | ✅ via `_keyHint` → `LocalizationKeys.getEntries().find(...)` | ❌ no border — only colored hint text below field | ❌ | ✅ `loc-keys-datalist` |
| Buildings `destroyTransformTo` | 23031 | `_readRecord` (generic `iv()`) | ❌ | ❌ | ❌ | ❌ | not confirmed wired in render |
| **Hex DB** `id` (`hexdb-id`) | 20249, 20802-20829, 20831-20841 | `_readRecord` generic sweep, `_validateId` | ❌ no trim at all | dupe-only | ✅ CSS class `el.classList.toggle('error', …)` + `.hexdb-input.error{border-color:#e55!important}` (CSS line 1172) | ❌ | n/a |
| Hex DB `skinSlot` | 20287-20290, 20808 | `_readRecord` | ✅ explicit `.trim()` (20808) | ❌ (references another hex id, never checked) | ❌ | ❌ | ✅ `hexdb-id-list` |
| Hex DB `destroyTransformTo` | 20303-20309 | `_readRecord` generic sweep | ❌ | ❌ (accepts any id, including non-existent) | ❌ | ❌ | ✅ `hexdb-id-list` (autocomplete only) |
| Hex DB `buildAvailableTiles` ("Available Tiles") | 19535-19546 (`_sourceTagsHTML`), 20333-20335, 20563-20589 | `_sourceTagsHTML`, tag-input keydown | ✅ trim on Enter | ❌ no red-border check at all — a cut-down copy of the reference missing the validation half | ❌ | ❌ no Pick button, no `list=` on the input | ❌ |
| Hex DB `_actionSourceHTML` ("which Actions target this tile") | 19551 | `_actionSourceHTML` | n/a | n/a | n/a | n/a | n/a |
| **Settlements** `id` (`stt-f-id`) | 23659-23661, 23716-23754 | `_readRecord` | ❌ no trim | dupe-only | ✅ `idEl.style.borderColor` (same pattern as Buildings, independently written) | ❌ | n/a |
| Settlements `textId` | 23662-23663, 23724 | `_readRecord` | ❌ | ❌ (datalist only, no existence check) | ❌ | ❌ | ✅ `loc-keys-datalist` |
| Settlements level `transformTo` / `unlockList` / `unlockBuildings` | 23645-23650 | — | ❌ | ❌ | ❌ | ❌ | ❌ (plain text, no datalist) |
| **Actions** `id` (`act-f-id`) | 24729-24731, 24613-24617, 24815 | `_idProblem`, `onSimple` | Partial/buggy: `onSimple` trims into `a.id` on every input (24815), but the live `<input>` DOM value isn't resynced until a full re-render; `_idProblem`'s own `a.id !== a.id.trim()` branch (24614) is dead code | dupe-only, via `_idProblem` | ✅ inline `style="border-color:${idErr?'#e57373':''}"` + error text row (24731) | ❌ | n/a |
| Actions `textId` | 24732-24735, 24618-24621, 24816 | `_textIdProblem`, `onSimple` | ❌ not trimmed (24816 assigns raw `.value`) | ❌ no existence check against Keys DB — `_textIdProblem` only flags whitespace | ✅ same inline style pattern as `id` | ❌ | ✅ `loc-keys-datalist` |
| Actions `idDescription` | 24736-24738, 24817 | `onSimple` only | ❌ no trim | ❌ no validation function exists | ❌ none | ❌ | ✅ `loc-keys-datalist` |
| Actions `availableTiles` / `additionalConditions` | 24682-24695, 24838-24861 | `_tagsHTML` (Actions' own, separately written copy) | ✅ trim on Enter | ✅ persistent chip border | ✅ chip border | ❌ no Pick button (only plain "+ Add", 24897-24909) | ✅ `act-id-list` |
| Actions `forcedTransformTo` | 24761-24763, 24822 | `onSimple` | ❌ | ❌ | ❌ | ❌ | ✅ `act-hex-list` |
| **Keys DB** add-key input (`loc-new-key`) | 18343-18357 (`add`), 18737-18753 | `LocalizationKeys.add` | ✅ trims, only inside `add()` at submit time | ✅ dupe check, surfaces as a toast after rejection, not inline | ❌ no inline border | ❌ | n/a |
| **Packages** `fallbackPackage` | 15464-15472, 15535, 15544 | `openDetails`, `validateDetails` | ✅ `.trim()` only on Save click | ✅ only inside `validateDetails` (15296-15338), run on Save, shared `err` div (15503, 15536) | ❌ no per-field border | ❌ (datalist only) | ✅ `pkg-det-fallback-list` |
| Packages `dependencies` | 15474-15494, 15527-15534 | `validateDetails` | n/a (checkbox list) | ✅ format/self-dep/duplicate checks in `validateDetails` | ❌ | ✅ but a different widget (checkbox list of known packages, not chip+Pick) | n/a |
| **Upgrades** `id` (`upg-f-id`) | 24087-24089, 24297 | `_readRecord` | ✅ eager `.trim()`, same shape as Actions | dupe-only | ✅ inline `style="border-color:${...}"` | ❌ | n/a |
| Upgrades `descriptionId` | 24091-24095, 24298 | `_readRecord` | ❌ no trim | ❌ no existence check | ❌ | ❌ | ✅ `loc-keys-datalist` |
| Upgrades `trigger` (references another upgrade id) | 24121-24126, 24304 | `_readRecord` | ❌ | ❌ (never checked against `_data.upgrades`) | ❌ | ❌ | ✅ `upg-id-list` |

Note on `_actionSourceHTML` (Hex DB): this is a **read-only** display of which Actions target the current tile — no add/remove, no stored field, no Pick. It is listed here for completeness but is **not** one of the chip/tag editable-field copies; the editable chip/tag duplication on Hex DB is `buildAvailableTiles`/`_sourceTagsHTML` alone.

## Duplication evidence

**Five distinct "turn the border red" mechanisms**, all meant to say the same thing ("this id is bad"):
1. HexDB — CSS class toggle: `el.classList.toggle('error', !h.id || _isDuplicate(h, realIdx))` (20838) + `.hexdb-input.error { border-color: #e55 !important; }` (CSS line 1172).
2. Buildings `id` / Settlements `id` — direct JS property writes, independently written in two different `_readRecord`s: `idEl.style.borderColor = (!bld.id || isDupe) ? '#e57373' : '';` (23086) vs `idEl.style.borderColor = (!stt.id || isDupe) ? '#e57373' : '';` (23751) — same string, same color, copy-pasted, not shared.
3. Buildings `id` (initial render) / Actions `id`,`textId` / Upgrades `id` — inline template literal at render time: `style="border-color:${!bld.id || _isDupe(bld.id) ? '#e57373' : ''}"` (22265) vs `style="border-color:${idErr ? '#e57373' : ''}"` (24730) vs `style="border-color:${!upg.id || isDupe(upg.id) ? '#e57373' : ''}"` (24089) — three separately-typed copies of the same ternary, each computing "is this a dupe" its own way (`_isDupe`, `_idProblem`, inline `isDupe`).
4. Tag chips (Buildings' `_tagsHTML` 22046, Actions' own `_tagsHTML` 24687) — border on the `<span class="hexdb-tag">` wrapper, not the input: `style="border:1px solid #e57373"`. Buildings uses `border` (full property) here vs `border-color` everywhere else.
5. Hex DB `buildAvailableTiles` (`_sourceTagsHTML`, 19535-19546) — no red border at all, despite sharing the chip/tag shape with #4; a stripped copy that dropped the validation.

**Three distinct "trim" mechanisms**, same intent (strip whitespace from an id before saving):
- Inline `onblur` handler that rewrites the DOM value immediately: Buildings `id` only — `onblur="this.value=this.value.trim();this.dispatchEvent(new Event('change',{bubbles:true}))"` (22267).
- Eager `.trim()` baked into the per-keystroke read function, with the live `<input>` DOM value never resynced: Buildings `_readRecord` (`bld.id = iv('bld-f-id').trim()`, 23014; also `bld.textId`, `descIdleId`, `descBuildId`, 23015-23017), Actions `onSimple` (`a.id = (...).trim()`, 24815), Upgrades `_readRecord` (`upg.id = (...).trim()`, 24297).
- No trim at all, by omission: Hex DB `id` (20806, generic sweep `h[f] = el.value`), Settlements `id`/`textId` (23723-23724, generic `iv()`), Actions `textId`/`idDescription` (24816-24817), Upgrades `descriptionId`/`trigger` (24298, 24304).
- A fourth, separate pattern for tag-field values: trim happens inside the Enter-keydown handler (`input.value.trim()`), duplicated near-verbatim three times: Hex DB (20567), Buildings (22771), Actions (24842).

**Validate-exists duplication**: `_keyHint(val)` (Buildings, 21999-22008) checks `LocalizationKeys.getEntries().find(e => e.key === val)` and renders a colored hint span. It is a **three-state** function, not binary: (1) found → renders the localized English text inline (`✓ — <em>entry.en</em>`), (2) not found → invalid hint, (3) Keys data not yet loaded → a distinct "unavailable" state. Actions' `_textIdProblem` and Settlements' textId path implement none of that lookup — they either only check whitespace or do nothing.

## Gaps found → ticket mapping

The 5 filed Actions tickets map onto the code above:
1. **"ID field trim"** → `onSimple` (24815) already trims into `a.id`, but the `<input id="act-f-id">` DOM value is not rewritten (no Buildings-style `onblur` rewrite) — the field can visibly show a trailing/leading space until a full re-render. Also makes `_idProblem`'s `a.id !== a.id.trim()` check (24614) permanently unreachable.
2. **"Text ID field trim"** → confirmed missing: `onSimple` line 24816 has no `.trim()`.
3. **"Text ID validate-against-Keys"** → confirmed missing: `_textIdProblem` (24618-24621) never calls `LocalizationKeys.getEntries()` the way `_keyHint` (22002-22005) does.
4. **"ID Description field trim"** → confirmed missing: `onSimple` line 24817 has no `.trim()`.
5. **"ID Description validate-against-Keys"** → confirmed missing: no `_idDescriptionProblem`-equivalent function and no hint element in the render (24736-24738).

Un-ticketed instances of the identical gap shape found during the same pass:
- Hex DB `destroyTransformTo` (20303-20309) — accepts any id, no validation.
- Buildings `destroyTransformTo` (23031) — same gap, not just Hex DB.
- Settlements `id` — no trim at all (23723), worse than Actions.
- Settlements `textId`, per-level `transformTo`, `unlockList`, `unlockBuildings` — zero trim, zero validation; the last three have no datalist either.
- Hex DB's own `buildAvailableTiles` tag field — trims on Enter but has no red-border validation and no Pick button, despite living next to the Buildings version that has both.
- Upgrades `descriptionId` and `trigger` — same shape, same gaps.
- Packages `fallbackPackage`/`dependencies` — validated only on Save, not live; a different "pick from list" widget (checkbox list) from the chip+Pick modal pattern.
